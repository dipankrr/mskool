import {
  allClashes,
  lessonKey,
  sectionsOf,
  teachersOf,
  type TimetableLesson,
  type TimetableSetup,
} from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { academicYears, sections, subjects, timetableLessons as L, timetables as T } from "@repo/db/schema";
import { and, eq, gte, inArray, or, sql } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { refuse } from "./service-error";
import {
  activeSectionIds,
  isDirty,
  lessonRows,
  ownedBy,
  runningOn,
  sessionOf,
  toLesson,
  upcomingAfter,
  type Branch,
  type TimetableRow,
  type Tx,
} from "./timetable-store";

/**
 * TEACHING → TIMETABLE (ADR-104). Ending an assignment takes the teacher off
 * its periods and leaves the periods: in the draft, in the running version and
 * in those waiting to start. Imports neither the timetable service nor the
 * assignment service, which both call in here.
 */

/** Whose periods go: all of a teacher's, or one subject's in one section. */
export type TakeOff = {
  staffId: string;
  seat: { sectionId: string; subjectId: string } | null;
  /** Gets the periods they are free for. */
  successorId: string | null;
};

type Pair = Pick<TimetableLesson, "staffId" | "staff2Id">;

/**
 * The lessons that change, by key, with their new teachers. `lessons` must hold
 * every lesson of both people. A joint lesson is one lesson: all of its copies
 * change together, so a published version never says two things about it.
 */
export function takeOff(
  setup: TimetableSetup,
  lessons: readonly TimetableLesson[],
  { staffId, seat, successorId }: TakeOff,
  sectionIds: readonly string[],
  from: string,
  until?: string,
): Map<string, Pair> {
  const lost = (l: TimetableLesson) =>
    teachersOf(l).includes(staffId) &&
    (!seat || (l.subjectId === seat.subjectId && sectionsOf(setup, l.ownerId).includes(seat.sectionId)));
  const unit = (l: TimetableLesson) => l.jointId ?? lessonKey(l);
  const units = new Set(lessons.filter(lost).map(unit));

  const now = new Map(lessons.map((l) => [lessonKey(l), l]));
  const changed = new Map<string, Pair>();
  const put = (l: TimetableLesson, first: string | null, second: string | null) => {
    const pair = { staffId: first ?? second, staff2Id: first ? second : null };
    now.set(lessonKey(l), { ...l, ...pair });
    changed.set(lessonKey(l), pair);
  };

  for (const id of units) {
    const copies = lessons.filter((l) => unit(l) === id && teachersOf(l).includes(staffId));
    const swap = (to: string | null) => {
      for (const l of copies) {
        const next = teachersOf(l).includes(to ?? "") ? null : to;
        put(l, l.staffId === staffId ? next : l.staffId, l.staff2Id === staffId ? next : l.staff2Id);
      }
    };
    swap(successorId);
    if (!successorId) continue;
    const keys = new Set(copies.map(lessonKey));
    const theirs = [...now.values()].filter((l) => teachersOf(l).includes(successorId));
    const busy = allClashes(setup, theirs, sectionIds, from, until).some(
      (c) => c.staffId === successorId && (keys.has(c.first.key) || keys.has(c.second.key)),
    );
    if (busy) swap(null);
  }
  return changed;
}

/** Locks the drafts of a branch's running and coming sessions, always in the same order. */
export async function lockTimetables(tx: Tx, b: Branch): Promise<TimetableRow[]> {
  const years = tx.select({ id: academicYears.id }).from(academicYears).where(and(eq(academicYears.schoolId, b.schoolId), gte(academicYears.endDate, todayInIst())));
  return tx
    .select()
    .from(T)
    .where(and(eq(T.organizationId, b.organizationId), eq(T.schoolId, b.schoolId), eq(T.status, "draft"), inArray(T.academicYearId, years)))
    .orderBy(T.id)
    .for("update");
}

/**
 * Carries a take-off into one session's timetable. `draft` must be locked by
 * the caller. A version that started before today is history: a copy that
 * starts today carries the change instead.
 */
export async function takeOffTimetable(tx: Tx, b: Branch, draft: TimetableRow, off: TakeOff, actorUserId: string | null): Promise<void> {
  const today = todayInIst();
  const running = await runningOn(tx, b, draft.academicYearId, today);
  const versions = [...(running ? [running] : []), ...(await upcomingAfter(tx, b, draft.academicYearId, today))];
  const all = [draft, ...versions];
  const people = [off.staffId, ...(off.successorId ? [off.successorId] : [])];
  const theirs = or(inArray(L.staffId, people), inArray(L.staff2Id, people));
  const rows = await lessonRows(tx, b, all.map((t) => t.id), theirs);
  if (!rows.some((r) => r.staffId === off.staffId || r.staff2Id === off.staffId)) return;
  const sectionIds = await activeSectionIds(tx, b, draft.academicYearId);
  const { endDate } = await sessionOf(tx, b, draft.academicYearId);

  const lessonsIn = (t: TimetableRow) => rows.filter((r) => r.timetableId === t.id).map(toLesson);
  // The draft's own check starts where the version it was published as does, so an unchanged draft stays the same as it.
  const twins = isDirty(draft) ? [] : versions.filter((v) => v.revision === draft.revision);
  const startOf = (t: TimetableRow) => (t.effectiveFrom && t.effectiveFrom > today ? t.effectiveFrom : today);
  const changes = new Map(
    all.map((t) => [t.id, takeOff(t.setup, lessonsIn(t), off, sectionIds, startOf(t === draft ? (twins[0] ?? draft) : t), endDate)]),
  );

  const inDraft = changes.get(draft.id)!;
  // Clean stays clean only if the published lessons changed exactly as the draft's did.
  // (The draft may also hold lessons on periods that don't exist now; those were never published.)
  const clean =
    twins.length > 0 &&
    twins.every((v) => {
      const change = changes.get(v.id)!;
      const known = new Set(lessonsIn(v).map(lessonKey));
      const told = [...inDraft].filter(([key]) => known.has(key));
      return told.length === change.size && told.every(([key, pair]) => same(change.get(key), pair));
    });
  const revision = draft.revision + (inDraft.size > 0 ? 1 : 0);

  for (const version of versions) {
    const change = changes.get(version.id)!;
    const newRevision = clean && twins.includes(version) ? revision : version.revision;
    if (change.size === 0) {
      if (newRevision !== version.revision) await tx.update(T).set({ revision: newRevision }).where(eq(T.id, version.id));
      continue;
    }
    if (version.effectiveFrom! >= today) {
      if (newRevision !== version.revision) await tx.update(T).set({ revision: newRevision }).where(eq(T.id, version.id));
      await writeTeachers(tx, b, version.id, change);
      continue;
    }
    const [copy] = await tx
      .insert(T)
      .values({
        ...b,
        academicYearId: version.academicYearId,
        status: "published",
        setup: version.setup,
        revision: newRevision,
        effectiveFrom: today,
        publishedAt: new Date(),
        publishedBy: actorUserId,
      })
      .returning({ id: T.id });
    await tx.execute(sql`
      INSERT INTO timetable_lessons
        (organization_id, school_id, timetable_id, section_id, group_id, weekday, period, subject_id, label, staff_id, staff2_id, joint_id)
      SELECT organization_id, school_id, ${copy!.id}::uuid, section_id, group_id, weekday, period, subject_id, label, staff_id, staff2_id, joint_id
      FROM timetable_lessons
      WHERE timetable_id = ${version.id} AND organization_id = ${b.organizationId} AND school_id = ${b.schoolId}
    `);
    await writeTeachers(tx, b, copy!.id, change);
  }

  if (inDraft.size > 0) {
    await writeTeachers(tx, b, draft.id, inDraft);
    // The last save's id goes too: its retry must be told to reload, not that all is well.
    await tx
      .update(T)
      .set({ revision, lastSaveId: null, ...(clean ? { publishedRevision: revision } : {}) })
      .where(eq(T.id, draft.id));
  }
}

const same = (x: Pair | undefined, y: Pair) => x !== undefined && x.staffId === y.staffId && x.staff2Id === y.staff2Id;

/** New teachers for some cells: one statement for each different pair, and there are few. */
async function writeTeachers(tx: Tx, b: Branch, timetableId: string, change: ReadonlyMap<string, Pair>) {
  const byPair = new Map<string, { pair: Pair; keys: string[] }>();
  for (const [key, pair] of change) {
    const id = `${pair.staffId}|${pair.staff2Id}`;
    const entry = byPair.get(id);
    if (entry) entry.keys.push(key);
    else byPair.set(id, { pair, keys: [key] });
  }
  for (const { pair, keys } of byPair.values()) {
    await tx
      .update(L)
      .set(pair)
      .where(
        and(
          eq(L.organizationId, b.organizationId),
          eq(L.schoolId, b.schoolId),
          eq(L.timetableId, timetableId),
          inArray(sql`coalesce(${L.sectionId}, ${L.groupId})::text || '|' || ${L.weekday} || '|' || ${L.period}`, keys),
        ),
      );
  }
}

/**
 * A subject can't leave a class's list while the running timetable, or one
 * waiting to start, has periods of it there. The caller holds the draft lock.
 */
export async function assertNoPeriods(
  tx: Tx,
  b: Branch,
  { academicYearId, classId, subjectId }: { academicYearId: string; classId: string; subjectId: string },
): Promise<void> {
  const today = todayInIst();
  const [year] = await tx.select({ endDate: academicYears.endDate }).from(academicYears).where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, b.schoolId)));
  // A session that is over keeps its timetable as history; nobody can publish a new one.
  if (!year || year.endDate < today) return;
  const running = await runningOn(tx, b, academicYearId, today);
  const versions = [...(running ? [running] : []), ...(await upcomingAfter(tx, b, academicYearId, today))];
  if (versions.length === 0) return;
  const own = (
    await tx
      .select({ id: sections.id })
      .from(sections)
      .where(and(eq(sections.schoolId, b.schoolId), eq(sections.organizationId, b.organizationId), eq(sections.academicYearId, academicYearId), eq(sections.classId, classId), eq(sections.status, "active")))
  ).map((s) => s.id);
  if (own.length === 0) return;
  for (const version of versions) {
    const groups = version.setup.groups.filter((g) => g.to >= today && g.sectionIds.some((id) => own.includes(id)));
    const [found] = await lessonRows(tx, b, [version.id], eq(L.subjectId, subjectId), ownedBy([...own, ...groups.map((g) => g.id)]));
    if (!found) continue;
    const [subject] = await tx.select({ name: subjects.name }).from(subjects).where(and(eq(subjects.id, subjectId), eq(subjects.schoolId, b.schoolId)));
    throw refuse(
      "CONFLICT",
      `${subject?.name ?? "This subject"} has periods in this class's timetable, so it can't be taken off the list. Take those periods out and publish the timetable first.`,
    );
  }
}
