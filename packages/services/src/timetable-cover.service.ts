import type { DataScope } from "@repo/authz";
import type { CoverDay, CoverDayInput, CoverLesson, SetCoversInput, TimetableCover } from "@repo/contracts";
import {
  addDays,
  ownersOn,
  placeLessons,
  sectionsOf,
  teachersOf,
  weekdayOf,
  type PlacedLesson,
  type TimetableLesson,
  type TimetableSetup,
} from "@repo/contracts/timetable";
import { oncePerLesson } from "@repo/contracts/timetable-board";
import { applyCovers, awayThen, planCovers, type AwayPart, type Cover } from "@repo/contracts/timetable-cover";
import { db } from "@repo/db";
import {
  academicCalendar,
  classes,
  sections,
  sectionTeacherAssignments as STA,
  staff,
  staffAttendanceMarks,
  staffLeaves,
  subjects,
  timetableCovers as C,
  timetableLessons as L,
  timetables as T,
} from "@repo/db/schema";
import { and, asc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { assignmentIsCurrent } from "./assignment-access.service";
import { todayInIst } from "./enrollment-status";
import { notificationService, type EmitInput } from "./notify/notification.service";
import { refuse } from "./service-error";
import { activeSectionIds, branchOf, chunks, lessonsOf, ownedBy, runningOn, sessionOf, type Branch, type Executor } from "./timetable-store";

/**
 * ONE-DAY COVER (ADR-109): a teacher is away, so someone else takes their
 * periods for that date. Covers are rows of their own, laid over the running
 * timetable whenever a day is read; the timetable never changes.
 */

const nameOf = (p: { firstName: string; lastName: string | null }) => `${p.firstName} ${p.lastName ?? ""}`.trim();
const inBranch = (b: Branch) => and(eq(C.organizationId, b.organizationId), eq(C.schoolId, b.schoolId));

export type Away = { part: AwayPart; why: "absent" | "leave" };

/**
 * Who is away on a date. A mark speaks for its day; without one, a recorded
 * leave or a long leave on the staff profile does (staff rules L10).
 */
export async function awayOn(b: Branch, staffIds: string[], date: string): Promise<Map<string, Away>> {
  const out = new Map<string, Away>();
  if (staffIds.length === 0) return out;
  const [marks, leaves, long] = await Promise.all([
    db
      .select({ staffId: staffAttendanceMarks.staffId, status: staffAttendanceMarks.status })
      .from(staffAttendanceMarks)
      .where(and(eq(staffAttendanceMarks.organizationId, b.organizationId), eq(staffAttendanceMarks.date, date), inArray(staffAttendanceMarks.staffId, staffIds))),
    db
      .select({ staffId: staffLeaves.staffId, half: staffLeaves.half })
      .from(staffLeaves)
      .where(
        and(
          eq(staffLeaves.organizationId, b.organizationId),
          inArray(staffLeaves.staffId, staffIds),
          lte(staffLeaves.fromDate, date),
          gte(staffLeaves.toDate, date),
          isNull(staffLeaves.cancelledAt),
        ),
      ),
    db
      .select({ staffId: staff.id })
      .from(staff)
      .where(
        and(
          eq(staff.organizationId, b.organizationId),
          inArray(staff.id, staffIds),
          eq(staff.status, "on_leave"),
          // The day they are due back is a working day again.
          or(isNull(staff.statusUntil), sql`${staff.statusUntil} > ${date}`),
        ),
      ),
  ]);
  for (const l of leaves) out.set(l.staffId, { part: l.half ?? "day", why: "leave" });
  for (const l of long) out.set(l.staffId, { part: "day", why: "leave" });
  for (const m of marks) {
    if (m.status === "absent") out.set(m.staffId, { part: "day", why: "absent" });
    else if (m.status && out.get(m.staffId)?.part === "day") out.delete(m.staffId);
  }
  return out;
}

/** The covers of one date, as rules to lay over that day's lessons. */
export async function coversOn(ex: Executor, b: Branch, academicYearId: string, date: string): Promise<Cover[]> {
  return ex
    .select({ ownerId: C.ownerId, period: C.period, awayId: C.awayStaffId, staffId: C.staffId })
    .from(C)
    .where(and(inBranch(b), eq(C.academicYearId, academicYearId), eq(C.date, date)));
}

/** Dated rows go when their session closes, as attendance's do. */
export async function clearCoverDays(tx: Executor, organizationId: string, academicYearId: string): Promise<void> {
  await tx.delete(C).where(and(eq(C.organizationId, organizationId), eq(C.academicYearId, academicYearId)));
}

type Day = { setup: TimetableSetup; weekday: number; sectionIds: string[]; placed: PlacedLesson[] };

export class TimetableCoverService {
  /** The lessons the timetable has on a date, before any cover. */
  private async dayOn(ex: Executor, b: Branch, academicYearId: string, date: string, lock = false): Promise<Day | null> {
    const running = await runningOn(ex, b, academicYearId, date);
    if (!running) return null;
    // Two people giving covers at once take turns, so nobody is given two classes.
    if (lock) await ex.select({ id: T.id }).from(T).where(eq(T.id, running.id)).for("update");
    const sectionIds = await activeSectionIds(ex, b, academicYearId);
    const { setup } = running;
    const weekday = weekdayOf(date);
    const lessons = sectionIds.length ? await lessonsOf(ex, b, running, eq(L.weekday, weekday), ownedBy(ownersOn(setup, sectionIds, date))) : [];
    return { setup, weekday, sectionIds, placed: placeLessons(setup, lessons, sectionIds, date).sort((x, y) => x.a - y.a) };
  }

  /** Every cover between two dates, for the timetable and "Your day". */
  async list(b: Branch, academicYearId: string, from: string, to: string): Promise<TimetableCover[]> {
    const away = alias(staff, "away");
    const rows = await db
      .select({
        date: C.date,
        ownerId: C.ownerId,
        period: C.period,
        awayId: C.awayStaffId,
        awayFirst: away.firstName,
        awayLast: away.lastName,
        staffId: C.staffId,
        firstName: staff.firstName,
        lastName: staff.lastName,
      })
      .from(C)
      .innerJoin(staff, eq(staff.id, C.staffId))
      .innerJoin(away, eq(away.id, C.awayStaffId))
      .where(and(inBranch(b), eq(C.academicYearId, academicYearId), gte(C.date, from), lte(C.date, to)))
      .orderBy(asc(C.date), asc(C.period));
    return rows.map((r) => ({
      date: r.date,
      ownerId: r.ownerId,
      period: r.period,
      awayId: r.awayId,
      awayName: nameOf({ firstName: r.awayFirst, lastName: r.awayLast }),
      staffId: r.staffId,
      staffName: nameOf(r),
    }));
  }

  /** Who is away on a date, each of their periods, and who could take it. */
  async day(scope: DataScope, input: CoverDayInput, seesAway: boolean): Promise<CoverDay> {
    const b = branchOf(scope);
    const { academicYearId, date } = input;
    await sessionOf(db, b, academicYearId);
    const [day, covers, [calendar], people, taught, recentRows] = await Promise.all([
      this.dayOn(db, b, academicYearId, date),
      coversOn(db, b, academicYearId, date),
      db
        .select({ kind: academicCalendar.dayType, reason: academicCalendar.reason })
        .from(academicCalendar)
        .where(and(eq(academicCalendar.schoolId, b.schoolId), eq(academicCalendar.academicYearId, academicYearId), eq(academicCalendar.date, date))),
      db
        .select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName, teaches: staff.teachesClasses, status: staff.status, schoolId: staff.schoolId })
        .from(staff)
        .where(and(eq(staff.organizationId, b.organizationId), eq(staff.schoolId, b.schoolId), inArray(staff.status, ["active", "on_leave", "suspended"])))
        .orderBy(asc(staff.firstName), asc(staff.lastName)),
      db
        .selectDistinct({ staffId: STA.staffId, sectionId: STA.sectionId, subjectId: STA.subjectId })
        .from(STA)
        .where(and(eq(STA.organizationId, b.organizationId), eq(STA.schoolId, b.schoolId), eq(STA.academicYearId, academicYearId), assignmentIsCurrent(date))),
      // A lesson two sections sit in is two rows and one cover.
      db
        .select({ staffId: C.staffId, n: sql<number>`count(DISTINCT (${C.date}, ${C.period}))::int` })
        .from(C)
        .where(and(inBranch(b), gte(C.date, addDays(date, -30)), lte(C.date, addDays(date, 30)), ne(C.date, date)))
        .groupBy(C.staffId),
    ]);
    const closed = calendar?.kind === "holiday" || calendar?.kind === "weekend" ? { reason: calendar.reason } : null;
    const recent = new Map(recentRows.map((r) => [r.staffId, r.n]));
    const empty = { date, published: day !== null, closed, seesAway, people: [], teachers: [] };
    if (!day || closed) return empty;

    const names = await this.names(b, day.placed, people.map((p) => ({ id: p.id, name: nameOf(p) })), covers);
    const inTimetable = [...new Set(day.placed.flatMap(teachersOf))];
    const known = seesAway ? await awayOn(b, [...new Set([...people.map((p) => p.id), ...inTimetable])], date) : new Map<string, Away>();
    // Someone already covered for is away by the office's word, whatever the register says.
    const said = new Set([...input.alsoAway, ...covers.map((c) => c.awayId)]);
    const awayOf = (id: string) => known.get(id)?.part ?? (said.has(id) ? "day" : undefined);

    const covered = applyCovers(day.placed, covers, day.weekday);
    const now = oncePerLesson(covered);
    const load = new Map<string, number>();
    for (const l of now) for (const t of teachersOf(l)) load.set(t, (load.get(t) ?? 0) + 1);

    const awayIds = inTimetable.filter((id) => awayOf(id) !== undefined);
    const rows = awayIds.flatMap((awayId) =>
      oncePerLesson(day.placed)
        .filter((l) => teachersOf(l).includes(awayId) && awayThen(awayOf(awayId), day.setup, l))
        .map((lesson) => {
          const cover = covers.find((c) => c.ownerId === lesson.ownerId && c.period === lesson.period && c.awayId === awayId);
          const other = teachersOf(lesson).find((t) => t !== awayId && !awayThen(awayOf(t), day.setup, lesson));
          return { awayId, lesson, cover, other };
        }),
    );
    const plan = planCovers({
      // Two away teachers of one lesson are two rows; the key tells them apart.
      needs: rows.map((r) => ({ lesson: { ...r.lesson, key: `${r.lesson.key}|${r.awayId}` }, open: !r.cover && !r.other })),
      day: covered,
      staffIds: people.filter((p) => p.teaches && p.status === "active").map((p) => p.id),
      isAway: (id, l) => awayThen(awayOf(id), day.setup, l),
      knowsClass: (id, sectionId) => taught.some((t) => t.staffId === id && t.sectionId === sectionId),
      knowsSubject: (id, subjectId) => taught.some((t) => t.staffId === id && t.subjectId === subjectId),
      recent,
    });
    const planned = new Map(plan.map((p) => [p.key, p]));

    return {
      ...empty,
      people: awayIds
        .map((id) => ({
          staffId: id,
          name: names.person(id),
          part: awayOf(id)!,
          why: known.get(id)?.why ?? ("picked" as const),
          lessons: rows
            .filter((r) => r.awayId === id)
            .map(({ lesson, cover, other }): CoverLesson => {
              const p = planned.get(`${lesson.key}|${id}`)!;
              return {
                ownerId: lesson.ownerId,
                period: lesson.period,
                a: lesson.a,
                b: lesson.b,
                where: names.where(lesson),
                what: names.what(lesson),
                withName: other ? names.person(other) : null,
                cover: cover ? { staffId: cover.staffId, name: names.person(cover.staffId) } : null,
                suggest: p.suggest,
                free: p.free,
              };
            }),
        }))
        .sort((x, y) => (x.lessons[0]?.a ?? 9999) - (y.lessons[0]?.a ?? 9999) || x.name.localeCompare(y.name)),
      teachers: people
        .filter((p) => p.teaches || load.has(p.id))
        .map((p) => ({ staffId: p.id, name: nameOf(p), lessons: load.get(p.id) ?? 0, covers: recent.get(p.id) ?? 0 })),
    };
  }

  /** Gives and takes back covers on one date. All of them, or none. */
  async set(scope: DataScope, input: SetCoversInput, actorId: string): Promise<{ given: number; removed: number }> {
    const b = branchOf(scope);
    const { academicYearId, date } = input;
    if (date < todayInIst()) throw refuse("BAD_REQUEST", "That day has passed.");
    return db.transaction(async (tx) => {
      const session = await sessionOf(tx, b, academicYearId);
      if (date < session.startDate || date > session.endDate) throw refuse("BAD_REQUEST", "Choose a day inside this session.");
      const day = await this.dayOn(tx, b, academicYearId, date, true);
      if (!day) throw refuse("CONFLICT", "No timetable is running on that day. Publish one first.");

      const before = await tx.select().from(C).where(and(inBranch(b), eq(C.academicYearId, academicYearId), eq(C.date, date)));
      const keyOf = (c: { ownerId: string; period: number; awayId: string }) => `${c.ownerId}|${c.period}|${c.awayId}`;
      const after = new Map<string, Cover>(before.map((r) => [keyOf({ ...r, awayId: r.awayStaffId }), { ownerId: r.ownerId, period: r.period, awayId: r.awayStaffId, staffId: r.staffId }]));
      const wanted: { lesson: PlacedLesson; staffId: string }[] = [];
      for (const item of input.items) {
        const lesson = day.placed.find((l) => l.ownerId === item.ownerId && l.period === item.period && teachersOf(l).includes(item.awayId));
        if (!lesson) {
          // Its lesson has changed since: the old cover can still be cleared away.
          if (item.staffId === null) {
            after.delete(keyOf(item));
            continue;
          }
          throw refuse("CONFLICT", "The timetable changed. Reload to see that day again.");
        }
        // One lesson several sections sit in has one teacher, so one cover.
        const all = lesson.jointId ? day.placed.filter((l) => l.jointId === lesson.jointId && teachersOf(l).includes(item.awayId)) : [lesson];
        for (const l of all) {
          const c = { ownerId: l.ownerId, period: l.period, awayId: item.awayId };
          if (item.staffId === null) after.delete(keyOf(c));
          else after.set(keyOf(c), { ...c, staffId: item.staffId });
        }
        if (item.staffId !== null) wanted.push({ lesson, staffId: item.staffId });
      }

      const takers = [...new Set(wanted.map((w) => w.staffId))];
      const ours = takers.length
        ? await tx
            .select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName })
            .from(staff)
            .where(and(eq(staff.organizationId, b.organizationId), eq(staff.schoolId, b.schoolId), eq(staff.status, "active"), inArray(staff.id, takers)))
        : [];
      if (ours.length !== takers.length) throw refuse("NOT_FOUND", "That teacher is not in this branch.");
      const names = await this.names(b, day.placed, ours.map((p) => ({ id: p.id, name: nameOf(p) })), [...after.values()], tx);
      const result = oncePerLesson(applyCovers(day.placed, [...after.values()], day.weekday));
      for (const { lesson, staffId } of wanted) {
        if (teachersOf(lesson).includes(staffId)) throw refuse("CONFLICT", `${names.person(staffId)} already teaches that period.`);
        const id = lesson.jointId ?? lesson.key;
        const clash = result.find((l) => (l.jointId ?? l.key) !== id && teachersOf(l).includes(staffId) && l.a < lesson.b && lesson.a < l.b);
        if (clash) throw refuse("CONFLICT", `${names.person(staffId)} has ${names.where(clash)} at that time.`);
      }

      const gone = before.filter((r) => after.get(keyOf({ ...r, awayId: r.awayStaffId }))?.staffId !== r.staffId);
      const kept = new Set(before.filter((r) => !gone.includes(r)).map((r) => keyOf({ ...r, awayId: r.awayStaffId })));
      const fresh = [...after.values()].filter((c) => !kept.has(keyOf(c)));
      if (gone.length) await tx.delete(C).where(and(inBranch(b), inArray(C.id, gone.map((r) => r.id))));
      const made: (typeof C.$inferSelect)[] = [];
      for (const part of chunks(fresh)) {
        made.push(
          ...(await tx
            .insert(C)
            .values(part.map((c) => ({ ...b, academicYearId, date, ownerId: c.ownerId, period: c.period, awayStaffId: c.awayId, staffId: c.staffId, createdBy: actorId })))
            .returning()),
        );
      }
      const told = { b, date, day, names, actorId };
      await this.tell(tx, "timetable.cover_given", made, told);
      // Told nothing yet, or told of it and now told it is off: never "off" alone.
      const early = gone.filter((r) => Date.now() - r.createdAt.getTime() < COVER_DELAY_MS);
      await this.tell(tx, "timetable.cover_removed", gone.filter((r) => !early.includes(r)), told);
      return { given: made.length, removed: gone.length };
    });
  }

  private async tell(
    tx: Executor,
    kind: "timetable.cover_given" | "timetable.cover_removed",
    rows: (typeof C.$inferSelect)[],
    o: { b: Branch; date: string; day: Day; names: Awaited<ReturnType<TimetableCoverService["names"]>>; actorId: string },
  ) {
    if (rows.length === 0) return;
    const users = new Map(
      (await tx.select({ id: staff.id, userId: staff.userId }).from(staff).where(inArray(staff.id, [...new Set(rows.map((r) => r.staffId))]))).map((r) => [r.id, r.userId]),
    );
    const said = new Set<string>();
    const events = rows.flatMap((r): EmitInput[] => {
      const userId = users.get(r.staffId);
      const lesson = o.day.placed.find((l) => l.ownerId === r.ownerId && l.period === r.period);
      if (!userId || userId === o.actorId || !lesson) return [];
      // A joint lesson has a row a section and is one thing to be told.
      const one = `${r.staffId}|${lesson.jointId ?? lesson.key}`;
      if (said.has(one)) return [];
      said.add(one);
      const whole = oncePerLesson(o.day.placed).find((l) => (l.jointId ?? l.key) === (lesson.jointId ?? lesson.key)) ?? lesson;
      return [
        {
          kind,
          organizationId: o.b.organizationId,
          schoolId: o.b.schoolId,
          recipientUserId: userId,
          sourceId: r.id,
          params: { date: o.date, period: r.period + 1, section: o.names.where(whole), what: o.names.what(lesson), teacher: o.names.person(r.awayStaffId) },
          dedupeKey: `${kind}:${r.id}`,
        },
      ];
    });
    await notificationService.emitMany(tx, events);
  }

  /**
   * Who marks attendance instead of someone away: for each section, who covers
   * that person's first period there (ADR-105 asks this).
   */
  async takersOn(b: Branch, sectionIds: string[], date: string): Promise<{ sectionId: string; awayId: string; staffId: string }[]> {
    const rows = await db
      .select({ academicYearId: C.academicYearId, ownerId: C.ownerId, period: C.period, awayId: C.awayStaffId, staffId: C.staffId })
      .from(C)
      .where(and(inBranch(b), eq(C.date, date)))
      .orderBy(asc(C.period));
    if (rows.length === 0) return [];
    const out: { sectionId: string; awayId: string; staffId: string }[] = [];
    for (const yearId of new Set(rows.map((r) => r.academicYearId))) {
      const day = await this.dayOn(db, b, yearId, date);
      if (!day) continue;
      for (const r of rows.filter((x) => x.academicYearId === yearId)) {
        // A newly published timetable may have given the period to someone else.
        if (!day.placed.some((l) => l.ownerId === r.ownerId && l.period === r.period && teachersOf(l).includes(r.awayId))) continue;
        for (const sectionId of sectionsOf(day.setup, r.ownerId)) {
          if (sectionIds.includes(sectionId) && !out.some((x) => x.sectionId === sectionId && x.awayId === r.awayId)) out.push({ sectionId, awayId: r.awayId, staffId: r.staffId });
        }
      }
    }
    return out;
  }

  /** The words for a day's lessons and people. */
  private async names(b: Branch, placed: readonly PlacedLesson[], have: { id: string; name: string }[], covers: readonly Cover[], ex: Executor = db) {
    const person = new Map(have.map((p) => [p.id, p.name]));
    const missing = [...new Set([...placed.flatMap(teachersOf), ...covers.flatMap((c) => [c.awayId, c.staffId])])].filter((id) => !person.has(id));
    const sectionIds = [...new Set(placed.flatMap((l) => l.sectionIds))];
    const subjectIds = [...new Set(placed.flatMap((l) => (l.subjectId ? [l.subjectId] : [])))];
    const people = missing.length
      ? await ex.select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName }).from(staff).where(and(eq(staff.organizationId, b.organizationId), inArray(staff.id, missing)))
      : [];
    const sectionRows = sectionIds.length
      ? await ex
          .select({ id: sections.id, name: sections.name, className: classes.name })
          .from(sections)
          .innerJoin(classes, eq(classes.id, sections.classId))
          .where(and(eq(sections.organizationId, b.organizationId), eq(sections.schoolId, b.schoolId), inArray(sections.id, sectionIds)))
      : [];
    const subjectRows = subjectIds.length
      ? await ex.select({ id: subjects.id, name: subjects.name }).from(subjects).where(and(eq(subjects.organizationId, b.organizationId), inArray(subjects.id, subjectIds)))
      : [];
    for (const p of people) person.set(p.id, nameOf(p));
    const section = new Map(sectionRows.map((s) => [s.id, s]));
    const subject = new Map(subjectRows.map((s) => [s.id, s.name]));
    return {
      person: (id: string) => person.get(id) ?? "",
      what: (l: TimetableLesson) => (l.subjectId ? subject.get(l.subjectId) : l.label) ?? "",
      /** "Class 7 B", "Class 6 A + B" */
      where: (l: PlacedLesson) => {
        const byClass = new Map<string, string[]>();
        for (const id of l.sectionIds) {
          const s = section.get(id);
          if (s) byClass.set(s.className, [...(byClass.get(s.className) ?? []), s.name]);
        }
        return [...byClass].map(([className, list]) => `${className} ${list.sort().join(" + ")}`).join(", ");
      },
    };
  }
}

/** The teacher is told after a minute, so a change of mind isn't two messages. */
export const COVER_DELAY_MS = 60_000;

export const timetableCoverService = new TimetableCoverService();
