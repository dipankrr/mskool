import type { DataScope } from "@repo/authz";
import type {
  PublishTimetableInput,
  SaveTimetableInput,
  TimetableBundle,
  TimetablePublishCheck,
} from "@repo/contracts";
import {
  allClashes,
  EMPTY_SETUP,
  factKey,
  dayTeachers,
  firstTeachers,
  lessonKey,
  ownersOn,
  periodCount,
  placeLessons,
  sectionsOf,
  setupProblem,
  slotAt,
  teachersOf,
  teachingIn,
  teachingPlan,
  weekdayOf,
  type AssignmentFact,
  type SetupProblem,
  type TimetableLesson,
  type TimetableSetup,
} from "@repo/contracts/timetable";
import { applyCovers } from "@repo/contracts/timetable-cover";
import { db } from "@repo/db";
import {
  classes,
  classSubjectMappings,
  schools,
  sections,
  sectionTeacherAssignments as STA,
  staff,
  subjects,
  timetableLessons as L,
  timetables as T,
  user,
} from "@repo/db/schema";
import { and, asc, eq, gt, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";

import { assignmentAccessService, assignmentIsCurrent, todayUtc } from "./assignment-access.service";
import { assignmentService } from "./assignment.service";
import { coversOn } from "./timetable-cover.service";
import { todayInIst } from "./enrollment-status";
import { refuse } from "./service-error";
import { dueChanges } from "./staff-start-times-store";
import {
  branchOf,
  deleteCells,
  draftOf,
  insertLessons,
  isDirty,
  lessonsOf,
  lockDraft,
  openDraft,
  ownedBy,
  runningOn,
  sessionOf,
  upcomingAfter,
  type Branch,
  type Executor,
  type TimetableRow,
  type Tx,
} from "./timetable-store";

/**
 * THE TIMETABLE (ADR-104): one draft a branch session, saved as patches on a
 * revision, and dated versions published from it. What a clash is, who is
 * assigned and whose grid runs on a date all come from
 * "@repo/contracts/timetable"; this file only reads, checks and writes.
 */

const CHANGED = "Someone else changed the timetable. Reload to see their changes.";

const SETUP_PROBLEMS: Record<SetupProblem, string> = {
  timing_missing: "A section follows a school timing that no longer exists. Choose its timing again.",
  group_small: "Sections sitting together need at least two different sections.",
  group_dates: "The last day of sitting together can't be before the first day.",
  group_timings: "Sections that sit together must follow the same school timing.",
  group_overlap: "A section can't sit together with two different groups on the same dates.",
  duplicate: "The same timing, day or group is in the timetable twice. Reload and try again.",
};

/** People who have left. On leave and suspended keep their classes (staff roles). */
const LEFT: readonly string[] = ["resigned", "retired", "terminated"];

const nameOf = (p: { firstName: string; lastName: string | null }) => `${p.firstName} ${p.lastName ?? ""}`.trim();
const stateOf = (draft: TimetableRow) => ({ revision: draft.revision, dirty: isDirty(draft) });

/** The one the draft was last published as, which a timetable waiting to start can be. */
const lastPublished = (versions: readonly TimetableRow[]): TimetableRow | null =>
  [...versions].sort((x, y) => y.revision - x.revision || y.publishedAt!.getTime() - x.publishedAt!.getTime())[0] ?? null;

type SectionRow = { id: string; name: string; classId: string; className: string };

export class TimetableService {
  // ── Reading ───────────────────────────────────────────────────────────────

  /**
   * Everything the timetable screens need. Someone who may not edit gets the
   * version running today and nothing of the draft or of what is coming.
   */
  async get(
    b: Branch,
    academicYearId: string,
    caller: { userId: string; mayEdit: boolean },
    version: "draft" | "running" | "published" = "draft",
  ): Promise<TimetableBundle> {
    const wantsDraft = caller.mayEdit && version === "draft";
    const today = todayInIst();
    const [session, draft, running, upcoming, sectionList, subjectList, assignmentList] = await Promise.all([
      sessionOf(db, b, academicYearId),
      caller.mayEdit ? draftOf(db, b, academicYearId) : null,
      runningOn(db, b, academicYearId, today),
      caller.mayEdit ? upcomingAfter(db, b, academicYearId, today) : [],
      this.sectionRows(db, b, academicYearId),
      this.classSubjects(db, b, academicYearId),
      db
        .select({ assignmentId: STA.id, sectionId: STA.sectionId, subjectId: STA.subjectId, staffId: STA.staffId, effectiveTo: STA.effectiveTo, role: STA.role, classTeachers: schools.classTeachersEnabled })
        .from(STA)
        .innerJoin(schools, eq(schools.id, STA.schoolId))
        .where(
          and(
            eq(STA.organizationId, b.organizationId),
            eq(STA.schoolId, b.schoolId),
            eq(STA.academicYearId, academicYearId),
            inArray(STA.role, ["subject_teacher", "class_teacher"]),
            assignmentIsCurrent(),
          ),
        )
        .orderBy(asc(STA.createdAt), asc(STA.id)),
    ]);
    const shown = wantsDraft ? draft : caller.mayEdit && version === "published" ? lastPublished([...(running ? [running] : []), ...upcoming]) : running;
    const setup: TimetableSetup = shown?.setup ?? EMPTY_SETUP;
    const active = new Set(sectionList.map((s) => s.id));
    const owners = new Set([...active, ...setup.groups.map((g) => g.id)]);
    const lessons = (await lessonsOf(db, b, shown)).filter((l) => owners.has(l.ownerId));
    const assignments = assignmentList.flatMap(({ role, classTeachers: _, ...a }) => (role === "subject_teacher" && a.subjectId && active.has(a.sectionId) ? [{ ...a, subjectId: a.subjectId }] : []));
    // A school that turned class teachers off has none, whatever was set before.
    const classTeachers = new Map(assignmentList.flatMap((a) => (a.role === "class_teacher" && a.classTeachers && active.has(a.sectionId) ? [[a.sectionId, a.staffId] as const] : [])));

    const named = [...new Set([...lessons.flatMap(teachersOf), ...assignments.map((a) => a.staffId), ...classTeachers.values()])];
    const versions = [...(running ? [running] : []), ...upcoming];
    const [people, publishers] = await Promise.all([
      db
        .select({
          id: staff.id,
          firstName: staff.firstName,
          lastName: staff.lastName,
          teachesClasses: staff.teachesClasses,
          status: staff.status,
          schoolId: staff.schoolId,
          userId: staff.userId,
        })
        .from(staff)
        .where(
          and(
            eq(staff.organizationId, b.organizationId),
            // Someone who left or moved is still named on the periods they had.
            or(and(eq(staff.schoolId, b.schoolId), eq(staff.status, "active")), inArray(staff.id, named)),
          ),
        )
        .orderBy(asc(staff.firstName), asc(staff.lastName)),
      this.publisherNames(versions),
    ]);
    const wire = (v: TimetableRow) => versionOf(v, publishers.get(v.publishedBy ?? "") ?? null);

    return {
      mode: wantsDraft ? "draft" : "live",
      revision: draft?.revision ?? 0,
      dirty: draft ? isDirty(draft) : false,
      setup,
      lessons,
      live: running ? wire(running) : null,
      upcoming: upcoming.map(wire),
      session,
      sections: sectionList.map((s) => ({ ...s, classTeacherId: classTeachers.get(s.id) ?? null })),
      subjects: subjectList,
      teachers: people.map((p) => ({
        staffId: p.id,
        name: nameOf(p),
        teachesClasses: p.teachesClasses,
        active: p.status === "active" && p.schoolId === b.schoolId,
        isMe: p.userId === caller.userId,
      })),
      assignments,
    };
  }

  /** How many periods a week an assignment's teacher has for that seat in the running timetable. */
  async usage(b: Branch, assignmentId: string): Promise<{ periods: number }> {
    const [seat] = await db
      .select({ sectionId: STA.sectionId, subjectId: STA.subjectId, staffId: STA.staffId, academicYearId: STA.academicYearId })
      .from(STA)
      .where(and(eq(STA.id, assignmentId), eq(STA.organizationId, b.organizationId), eq(STA.schoolId, b.schoolId)));
    if (!seat) throw refuse("NOT_FOUND", "Teacher assignment not found.");
    const today = todayInIst();
    const running = seat.subjectId ? await runningOn(db, b, seat.academicYearId, today) : null;
    if (!running) return { periods: 0 };
    const lessons = await lessonsOf(db, b, running, eq(L.subjectId, seat.subjectId!), ownedBy(ownersOn(running.setup, [seat.sectionId], today)));
    const placed = placeLessons(running.setup, lessons, [seat.sectionId], today);
    return { periods: placed.filter((l) => teachersOf(l).includes(seat.staffId)).length };
  }

  /**
   * Who has each section's first period on a date, from the version running
   * then: who marks attendance when the school takes that from the timetable
   * (ADR-105). `every` asks for everyone with a period that day instead.
   * Whoever covers a period for the day has it.
   */
  async firstTeachersOn(b: Branch, sectionIds: string[], date: string, every = false): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (sectionIds.length === 0) return out;
    const rows = await db
      .select({ id: sections.id, academicYearId: sections.academicYearId })
      .from(sections)
      .where(and(eq(sections.organizationId, b.organizationId), eq(sections.schoolId, b.schoolId), inArray(sections.id, sectionIds)));
    for (const yearId of new Set(rows.map((r) => r.academicYearId))) {
      const ids = rows.filter((r) => r.academicYearId === yearId).map((r) => r.id);
      const running = await runningOn(db, b, yearId, date);
      const setup = running?.setup ?? EMPTY_SETUP;
      const weekday = weekdayOf(date);
      const [plain, covers] = await Promise.all([
        lessonsOf(db, b, running, eq(L.weekday, weekday), ownedBy(ownersOn(setup, ids, date))),
        coversOn(db, b, yearId, date),
      ]);
      const lessons = applyCovers(plain, covers, weekday);
      for (const id of ids) out.set(id, (every ? dayTeachers : firstTeachers)(setup, lessons, id, date));
    }
    return out;
  }

  // ── The draft ─────────────────────────────────────────────────────────────

  /** One patch on the draft. Clashes are allowed here; publishing refuses them. */
  async save(scope: DataScope, input: SaveTimetableInput): Promise<{ revision: number; dirty: boolean }> {
    const b = branchOf(scope);
    return db.transaction(async (tx) => {
      await sessionOf(tx, b, input.academicYearId);
      const draft = await openDraft(tx, b, input.academicYearId);
      if (draft.lastSaveId === input.saveId) return stateOf(draft);
      if (draft.revision !== input.baseRevision) throw refuse("CONFLICT", CHANGED);

      const setup: TimetableSetup = input.setup ?? draft.setup;
      const cells = [...new Map(input.cells.map((c) => [lessonKey(c), c])).values()];
      const lessons = cells.flatMap((c): TimetableLesson[] =>
        c.lesson ? [{ ownerId: c.ownerId, weekday: c.weekday, period: c.period, ...c.lesson }] : [],
      );
      await this.assertOurs(tx, b, input.academicYearId, input.setup ? setup : null, setup, lessons);

      await deleteCells(tx, b, draft.id, cells);
      await insertLessons(tx, b, draft.id, setup, lessons);
      if (input.setup) {
        const groupIds = setup.groups.map((g) => g.id);
        await tx
          .delete(L)
          .where(
            and(
              eq(L.organizationId, b.organizationId),
              eq(L.schoolId, b.schoolId),
              eq(L.timetableId, draft.id),
              isNotNull(L.groupId),
              groupIds.length > 0 ? notInArray(L.groupId, groupIds) : undefined,
            ),
          );
      }
      const [saved] = await tx
        .update(T)
        .set({ setup, revision: draft.revision + 1, lastSaveId: input.saveId })
        .where(eq(T.id, draft.id))
        .returning();
      return stateOf(saved!);
    });
  }

  /** The draft goes back to what was last published. */
  async discardDraft(scope: DataScope, academicYearId: string, revision: number): Promise<{ revision: number; dirty: boolean }> {
    const b = branchOf(scope);
    return db.transaction(async (tx) => {
      const draft = await lockDraft(tx, b, academicYearId);
      const versions = await this.versionsFrom(tx, b, academicYearId);
      const last = lastPublished(versions);
      if (!draft || !last) throw refuse("CONFLICT", "No timetable is published yet, so there is nothing to go back to.");
      if (draft.revision !== revision) throw refuse("CONFLICT", CHANGED);
      const lessons = await lessonsOf(tx, b, last);
      await tx
        .delete(L)
        .where(and(eq(L.organizationId, b.organizationId), eq(L.schoolId, b.schoolId), eq(L.timetableId, draft.id)));
      await insertLessons(tx, b, draft.id, last.setup, lessons);
      const next = draft.revision + 1;
      const [saved] = await tx
        .update(T)
        .set({ setup: last.setup, revision: next, publishedRevision: next, lastSaveId: null })
        .where(eq(T.id, draft.id))
        .returning();
      await tx.update(T).set({ revision: next }).where(eq(T.id, last.id));
      return stateOf(saved!);
    });
  }

  // ── Publishing ────────────────────────────────────────────────────────────

  async publishCheck(scope: DataScope, academicYearId: string, effectiveFrom: string): Promise<TimetablePublishCheck> {
    const b = branchOf(scope);
    const session = await sessionOf(db, b, academicYearId);
    const draft = await draftOf(db, b, academicYearId);
    const { setup, lessons, active, clashes, blockers, plan } = await this.weigh(db, b, academicYearId, draft, effectiveFrom, session.endDate);
    const owners = ownersOn(setup, active, effectiveFrom);
    const placed = placeLessons(setup, lessons, active, effectiveFrom);
    const filled = new Set(placed.flatMap((l) => l.sectionIds));
    return {
      clashes,
      emptyPeriods: owners.reduce((n, id) => n + periodCount(setup, id), 0) - placed.length,
      blankSectionIds: active.filter((id) => !filled.has(id)),
      blockers,
      ...plan,
      dueChanges: draft ? await dueChanges(db, b, { academicYearId, effectiveFrom, setup, lessons }) : [],
    };
  }

  /**
   * Copies the draft into a version that runs from a date, and brings Teaching
   * in step: teachers with periods and no assignment get one, and the
   * assignments the office chose to end are closed on that date.
   */
  async publish(scope: DataScope, input: PublishTimetableInput, actorUserId: string) {
    const b = branchOf(scope);
    const { academicYearId, effectiveFrom } = input;
    const done = await db.transaction(async (tx) => {
      const session = await sessionOf(tx, b, academicYearId);
      const draft = await lockDraft(tx, b, academicYearId);
      if (!draft) throw refuse("CONFLICT", "The timetable is empty. Add some periods before publishing it.");
      if (draft.revision !== input.revision) throw refuse("CONFLICT", CHANGED);

      // The same press again after a lost reply: it was published, say so.
      if (!isDirty(draft)) {
        const before = await this.publishedAs(tx, b, draft, effectiveFrom);
        if (before) return { version: before, made: [], ended: [], again: true };
      }

      if (effectiveFrom < todayInIst()) throw refuse("BAD_REQUEST", "The start date can't be before today.");
      if (effectiveFrom < session.startDate || effectiveFrom > session.endDate) {
        throw refuse("BAD_REQUEST", "The start date must be inside this session.");
      }
      const { setup, lessons, clashes, blockers, plan } = await this.weigh(tx, b, academicYearId, draft, effectiveFrom, session.endDate);
      if (lessons.length === 0) throw refuse("CONFLICT", "The timetable is empty. Add some periods before publishing it.");
      if (clashes > 0) {
        throw refuse(
          "CONFLICT",
          clashes === 1
            ? "1 clash must be fixed first: a teacher has two lessons at the same time."
            : `${clashes} clashes must be fixed first: teachers have two lessons at the same time.`,
        );
      }
      if (blockers.length > 0) {
        const more = blockers.length - 3;
        throw refuse("CONFLICT", [...blockers.slice(0, 3), ...(more > 0 ? [`And ${more} more like this.`] : [])].join(" "));
      }
      const left = new Set(plan.left.map((a) => a.assignmentId));
      const ending = [...new Set(input.endAssignmentIds)];
      if (ending.some((id) => !left.has(id))) {
        throw refuse("CONFLICT", "Teaching changed while you were publishing. Check the list of teachers again.");
      }

      const [version] = await tx
        .insert(T)
        .values({
          ...b,
          academicYearId,
          status: "published",
          setup,
          revision: draft.revision,
          effectiveFrom,
          publishedAt: new Date(),
          publishedBy: actorUserId,
        })
        .returning();
      await insertLessons(tx, b, version!.id, setup, lessons);
      await tx.update(T).set({ publishedRevision: draft.revision }).where(eq(T.id, draft.id));

      const made = await assignmentService.insertSubjectTeachers(tx, b, academicYearId, plan.add, actorUserId, version!.id);
      // `effectiveTo` is the first day without it, so ending on the start date
      // leaves no gap. A substitute who finishes sooner still finishes sooner.
      const lastly = effectiveFrom > todayUtc() ? effectiveFrom : todayUtc();
      const ended =
        ending.length > 0
          ? await tx
              .update(STA)
              .set({ effectiveTo: sql`least(coalesce(${STA.effectiveTo}, ${lastly}::date), ${lastly}::date)` })
              .where(
                and(
                  eq(STA.organizationId, b.organizationId),
                  eq(STA.schoolId, b.schoolId),
                  inArray(STA.id, ending),
                  assignmentIsCurrent(),
                ),
              )
              .returning()
          : [];
      return { version: version!, made, ended, again: false };
    });

    // ADR-068: access follows, after commit. A repeated press does it for
    // everyone, in case the first one stopped between the commit and here.
    const touched = done.again ? await this.currentSeats(b, academicYearId) : [...done.made, ...done.ended];
    await this.syncAccess(b, touched, actorUserId);
    const publishers = await this.publisherNames([done.version]);
    return {
      version: versionOf(done.version, publishers.get(done.version.publishedBy ?? "") ?? null),
      assigned: done.made.length,
      ended: done.ended.length,
    };
  }

  /** Only a version that never ran: one that did is history. */
  async cancelUpcoming(scope: DataScope, versionId: string): Promise<void> {
    const b = branchOf(scope);
    await db.transaction(async (tx) => {
      const mine = and(eq(T.id, versionId), eq(T.organizationId, b.organizationId), eq(T.schoolId, b.schoolId), eq(T.status, "published"));
      const [found] = await tx.select({ academicYearId: T.academicYearId }).from(T).where(mine);
      const draft = found ? await lockDraft(tx, b, found.academicYearId) : null;
      // Read again under the lock: someone else may have cancelled it.
      const [version] = draft ? await tx.select().from(T).where(mine) : [];
      if (!draft || !version) throw refuse("NOT_FOUND", "That timetable isn't there any more. Reload to see what is published.");
      if (version.effectiveFrom! <= todayInIst()) {
        throw refuse("CONFLICT", "That timetable has already started, so it can't be cancelled. Publish a new one instead.");
      }
      await tx.delete(T).where(eq(T.id, version.id));
      // The draft may now match nothing that is published.
      const versions = await this.versionsFrom(tx, b, version.academicYearId);
      if (draft.publishedRevision !== null && !versions.some((v) => v.revision === draft.publishedRevision)) {
        await tx.update(T).set({ publishedRevision: null }).where(eq(T.id, draft.id));
      }
    });
  }

  // ── Inside ────────────────────────────────────────────────────────────────

  /**
   * What publishing the draft from a date would copy, run into and do to
   * Teaching. The check shows it and the publish acts on it, from this one place.
   */
  private async weigh(ex: Executor, b: Branch, academicYearId: string, draft: TimetableRow | null, effectiveFrom: string, sessionEnd: string) {
    const setup: TimetableSetup = draft?.setup ?? EMPTY_SETUP;
    const [all, sectionList, subjectList, running, held] = await Promise.all([
      lessonsOf(ex, b, draft),
      this.sectionRows(ex, b, academicYearId),
      this.classSubjects(ex, b, academicYearId),
      runningOn(ex, b, academicYearId, todayInIst()),
      // Assignments still open on the start date: one that ends sooner leaves its periods without a teacher.
      ex
        .select({ assignmentId: STA.id, sectionId: STA.sectionId, subjectId: STA.subjectId, staffId: STA.staffId })
        .from(STA)
        .where(
          and(
            eq(STA.organizationId, b.organizationId),
            eq(STA.schoolId, b.schoolId),
            eq(STA.academicYearId, academicYearId),
            eq(STA.role, "subject_teacher"),
            assignmentIsCurrent(),
            or(isNull(STA.effectiveTo), gt(STA.effectiveTo, effectiveFrom)),
          ),
        ),
    ]);
    const active = sectionList.map((s) => s.id);
    const sectionOf = new Map(sectionList.map((s) => [s.id, s]));
    // A group that ends before the start date can never run in this version.
    const over = new Set(setup.groups.filter((g) => g.to < effectiveFrom).map((g) => g.id));
    const lessons = all.filter(
      (l) =>
        !over.has(l.ownerId) &&
        sectionsOf(setup, l.ownerId).some((id) => sectionOf.has(id)) &&
        slotAt(setup, l.ownerId, l.weekday, l.period) !== null,
    );

    const assignments = held.flatMap((a): AssignmentFact[] => (a.subjectId && sectionOf.has(a.sectionId) ? [{ ...a, subjectId: a.subjectId }] : []));
    const before = running ? teachingIn(running.setup, await lessonsOf(ex, b, running), active) : new Map();
    return {
      setup,
      lessons,
      active,
      clashes: allClashes(setup, lessons, active, effectiveFrom, sessionEnd).length,
      blockers: await this.blockers(ex, b, setup, lessons, sectionOf, subjectList, assignments),
      plan: teachingPlan(teachingIn(setup, lessons, active), before, assignments),
    };
  }

  /** Lessons that can't be published as they are, one sentence each. */
  private async blockers(
    ex: Executor,
    b: Branch,
    setup: TimetableSetup,
    lessons: readonly TimetableLesson[],
    sectionOf: ReadonlyMap<string, SectionRow>,
    subjectList: readonly { classId: string; subjectId: string }[],
    assignments: readonly AssignmentFact[],
  ): Promise<string[]> {
    const staffIds = [...new Set(lessons.flatMap(teachersOf))];
    const subjectIds = [...new Set(lessons.flatMap((l) => (l.subjectId ? [l.subjectId] : [])))];
    const [people, names] = await Promise.all([
      staffIds.length > 0
        ? ex
            .select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName, status: staff.status, schoolId: staff.schoolId })
            .from(staff)
            .where(and(eq(staff.organizationId, b.organizationId), inArray(staff.id, staffIds)))
        : [],
      subjectIds.length > 0
        ? ex
            .select({ id: subjects.id, name: subjects.name })
            .from(subjects)
            .where(and(eq(subjects.organizationId, b.organizationId), eq(subjects.schoolId, b.schoolId), inArray(subjects.id, subjectIds)))
        : [],
    ]);
    const personOf = new Map(people.map((p) => [p.id, p]));
    const subjectOf = new Map(names.map((s) => [s.id, s.name]));
    const onList = new Set(subjectList.map((s) => `${s.classId}|${s.subjectId}`));
    const held = new Set(assignments.map(factKey));

    const out = new Set<string>();
    for (const l of lessons) {
      for (const sectionId of sectionsOf(setup, l.ownerId)) {
        const section = sectionOf.get(sectionId);
        if (!section) continue;
        const where = `${section.className} ${section.name}`;
        const subject = l.subjectId ? (subjectOf.get(l.subjectId) ?? "A subject") : null;
        if (subject && !onList.has(`${section.classId}|${l.subjectId}`)) {
          out.add(`${where} has periods of ${subject}, which isn't on its class's subject list. Add it to the class or take those periods out.`);
        }
        for (const staffId of teachersOf(l)) {
          const person = personOf.get(staffId);
          const who = person ? nameOf(person) : "A teacher";
          if (!person || person.schoolId !== b.schoolId || LEFT.includes(person.status)) {
            out.add(`${who} no longer works here but has periods in ${where}. Choose another teacher.`);
          } else if (person.status !== "active" && l.subjectId && !held.has(factKey({ sectionId, subjectId: l.subjectId, staffId }))) {
            // Away but already teaching this: their classes wait for them. A new class can't be given.
            const away = person.status === "on_leave" ? "on leave" : "suspended";
            out.add(`${who} is ${away}, so they can't be given ${subject} in ${where} now. Choose another teacher.`);
          }
        }
      }
    }
    return [...out];
  }

  /**
   * Every id in a save is this branch's, and this session's: a foreign key only
   * proves that a row exists somewhere.
   */
  private async assertOurs(
    tx: Tx,
    b: Branch,
    academicYearId: string,
    changed: TimetableSetup | null,
    setup: TimetableSetup,
    lessons: readonly TimetableLesson[],
  ): Promise<void> {
    const known = new Map(
      (
        await tx
          .select({ id: sections.id, status: sections.status })
          .from(sections)
          .where(and(eq(sections.organizationId, b.organizationId), eq(sections.schoolId, b.schoolId), eq(sections.academicYearId, academicYearId)))
      ).map((s) => [s.id, s.status]),
    );
    if (changed) {
      const problem = changed.groups.some((g) => known.has(g.id)) ? "duplicate" : setupProblem(changed);
      if (problem) throw refuse("BAD_REQUEST", SETUP_PROBLEMS[problem]);
      const named = [...Object.keys(changed.sectionTimings), ...changed.exceptions.map((e) => e.sectionId), ...changed.groups.flatMap((g) => g.sectionIds)];
      if (named.some((id) => !known.has(id))) throw refuse("BAD_REQUEST", "One of these sections isn't in this session. Reload and try again.");
    }

    const groups = new Set(setup.groups.map((g) => g.id));
    if (lessons.some((l) => !groups.has(l.ownerId) && known.get(l.ownerId) !== "active")) {
      throw refuse("BAD_REQUEST", "One of these sections isn't in use in this session. Reload and try again.");
    }
    const subjectIds = [...new Set(lessons.flatMap((l) => (l.subjectId ? [l.subjectId] : [])))];
    if (subjectIds.length > 0) {
      const found = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.organizationId, b.organizationId), eq(subjects.schoolId, b.schoolId), inArray(subjects.id, subjectIds)));
      if (found.length < subjectIds.length) throw refuse("BAD_REQUEST", "One of these subjects isn't in this branch. Reload and try again.");
    }
    const staffIds = [...new Set(lessons.flatMap(teachersOf))];
    if (staffIds.length > 0) {
      const found = await tx
        .select({ firstName: staff.firstName, lastName: staff.lastName, status: staff.status })
        .from(staff)
        .where(and(eq(staff.organizationId, b.organizationId), eq(staff.schoolId, b.schoolId), inArray(staff.id, staffIds)));
      if (found.length < staffIds.length) throw refuse("BAD_REQUEST", "One of these teachers isn't in this branch. Reload and try again.");
      const gone = found.find((p) => LEFT.includes(p.status));
      if (gone) throw refuse("BAD_REQUEST", `${nameOf(gone)} no longer works here. Choose another teacher.`);
    }
  }

  private async sectionRows(ex: Executor, b: Branch, academicYearId: string): Promise<SectionRow[]> {
    return ex
      .select({ id: sections.id, name: sections.name, classId: classes.id, className: classes.name })
      .from(sections)
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(
        and(
          eq(sections.organizationId, b.organizationId),
          eq(sections.schoolId, b.schoolId),
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "active"),
        ),
      )
      .orderBy(asc(classes.numericOrder), asc(sections.name));
  }

  /** The subjects on each class's list, in its order. */
  private async classSubjects(ex: Executor, b: Branch, academicYearId: string) {
    return ex
      .select({ classId: classSubjectMappings.classId, subjectId: subjects.id, name: subjects.name, shortName: subjects.shortName })
      .from(classSubjectMappings)
      .innerJoin(subjects, eq(classSubjectMappings.subjectId, subjects.id))
      .where(
        and(
          eq(classSubjectMappings.organizationId, b.organizationId),
          eq(classSubjectMappings.schoolId, b.schoolId),
          eq(classSubjectMappings.academicYearId, academicYearId),
          eq(subjects.isActive, true),
        ),
      )
      .orderBy(asc(classSubjectMappings.sequenceNumber), asc(subjects.name));
  }

  /** The running version and those waiting to start. */
  private async versionsFrom(ex: Executor, b: Branch, academicYearId: string): Promise<TimetableRow[]> {
    const today = todayInIst();
    const running = await runningOn(ex, b, academicYearId, today);
    return [...(running ? [running] : []), ...(await upcomingAfter(ex, b, academicYearId, today))];
  }

  private async publishedAs(tx: Tx, b: Branch, draft: TimetableRow, effectiveFrom: string): Promise<TimetableRow | null> {
    const [row] = await tx
      .select()
      .from(T)
      .where(
        and(
          eq(T.organizationId, b.organizationId),
          eq(T.schoolId, b.schoolId),
          eq(T.academicYearId, draft.academicYearId),
          eq(T.status, "published"),
          eq(T.revision, draft.revision),
          eq(T.effectiveFrom, effectiveFrom),
        ),
      );
    return row ?? null;
  }

  private async currentSeats(b: Branch, academicYearId: string) {
    return db
      .select({ staffId: STA.staffId, sectionId: STA.sectionId })
      .from(STA)
      .where(and(eq(STA.organizationId, b.organizationId), eq(STA.schoolId, b.schoolId), eq(STA.academicYearId, academicYearId), assignmentIsCurrent()));
  }

  private async syncAccess(b: Branch, seats: readonly { staffId: string; sectionId: string }[], actorUserId: string): Promise<void> {
    if (seats.length === 0) return;
    const people = await db
      .select({ id: staff.id, userId: staff.userId })
      .from(staff)
      .where(and(eq(staff.organizationId, b.organizationId), inArray(staff.id, [...new Set(seats.map((s) => s.staffId))])));
    const userOf = new Map(people.map((p) => [p.id, p.userId]));
    await assignmentAccessService.syncSections(
      b.organizationId,
      seats.flatMap(({ staffId, sectionId }) => {
        const userId = userOf.get(staffId);
        return userId ? [{ userId, sectionId }] : [];
      }),
      actorUserId,
    );
  }

  private async publisherNames(versions: readonly TimetableRow[]): Promise<Map<string, string>> {
    const ids = [...new Set(versions.flatMap((v) => (v.publishedBy ? [v.publishedBy] : [])))];
    if (ids.length === 0) return new Map();
    const rows = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids));
    return new Map(rows.map((r) => [r.id, r.name]));
  }
}

function versionOf(v: TimetableRow, publishedBy: string | null) {
  return { id: v.id, effectiveFrom: v.effectiveFrom!, publishedAt: v.publishedAt!, publishedBy };
}

export const timetableService = new TimetableService();
