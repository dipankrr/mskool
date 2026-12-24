import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * THE TIMETABLE (ADR-104), against real Postgres and through the router.
 *
 *   - saving: patches, a retry counts once, two editors get a refusal, other
 *     schools' ids are refused;
 *   - publishing: clashes and blockers refuse it, Teaching and access follow,
 *     the same press twice makes one version, a later version waits;
 *   - who sees what: a teacher never sees a draft or a version not started;
 *   - Teaching → timetable: ending an assignment or leaving takes the teacher
 *     off the periods, and never rewrites a version that has already run.
 *
 * A branch of its own for every test, in one org per run. Nothing is deleted.
 */
vi.setConfig({ testTimeout: 60_000 });

import type { DataScope } from "@repo/authz";
import { invalidateUserAuthCache } from "@repo/authz";
import { addDays, weekdayOf, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  notificationEvents,
  roleAssignments,
  schools,
  sectionTeacherAssignments as STA,
  staff,
  subjects,
  timetableLessons,
  timetables,
} from "@repo/db/schema";
import { academicService, assignmentService, staffService, timetableService, todayInIst } from "@repo/services";
import { and, asc, eq, isNull } from "drizzle-orm";
import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = randomUUID().slice(0, 8);
const TODAY = todayInIst();
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);

let orgId: string;
let adminId: string;
let admin: ReturnType<typeof callerOf>;

const DAY = { start: 480, rows: [40, 40, 40, 40].map((min) => ({ k: "P" as const, min })) };
const WEEK = [DAY, DAY, DAY, DAY, DAY, DAY, DAY];

type Made = Awaited<ReturnType<typeof branch>>;
let count = 0;

/** A branch with 6 A, 6 B and 7 A, three subjects on both classes' lists, and three teachers. */
async function branch({ logins = false } = {}) {
  const n = ++count;
  const school = await findOrCreateSchool(orgId, `T${RUN}${n}`.slice(0, 20), `Timetable ${RUN} ${n}`);
  const scope: DataScope = { organizationId: orgId, schoolId: school.id, classId: null, sectionId: null };
  const own = { organizationId: orgId, schoolId: school.id };
  const year = await academicService.createAcademicYear(scope as never, { name: `TT ${n}`, startDate: addDays(TODAY, -90), endDate: addDays(TODAY, 200) });
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, year.id));
  const six = await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 });
  const seven = await academicService.createClass(scope as never, { name: "Class 7", numericOrder: 7 });
  const section = async (classId: string, name: string) => (await academicService.createSection(scope as never, { name, classId, academicYearId: year.id })).id;
  const a = await section(six.id, "A");
  const b = await section(six.id, "B");
  const c = await section(seven.id, "A");
  const [maths, science, english] = await db
    .insert(subjects)
    .values(["Maths", "Science", "English"].map((name) => ({ ...own, name })))
    .returning();
  await db.insert(classSubjectMappings).values(
    [six.id, seven.id].flatMap((classId) => [maths!, science!, english!].map((s, i) => ({ ...own, classId, academicYearId: year.id, subjectId: s.id, sequenceNumber: i }))),
  );
  const people: Record<string, { staffId: string; userId: string | null }> = {};
  for (const name of ["Rita", "Sen", "Tara"]) {
    const userId = logins ? (await findOrCreateUser(`tt-${RUN}-${n}-${name.toLowerCase()}`)).id : null;
    const [row] = await db
      .insert(staff)
      .values({ ...own, employeeCode: `TT-${RUN}-${n}-${name}`, firstName: name, lastName: "Roy", teachesClasses: true, userId })
      .returning();
    people[name] = { staffId: row!.id, userId };
  }
  const args = { ...own, academicYearId: year.id };
  const setup: TimetableSetup = {
    timings: [{ id: randomUUID(), name: "Senior", days: WEEK }],
    sectionTimings: {},
    exceptions: [],
    groups: [],
  };
  for (const id of [a, b, c]) setup.sectionTimings[id] = setup.timings[0]!.id;
  return {
    scope, own, args, setup, a, b, c,
    six: six.id, seven: seven.id,
    maths: maths!.id, science: science!.id, english: english!.id,
    rita: people.Rita!, sen: people.Sen!, tara: people.Tara!,
  };
}

const cell = (ownerId: string, weekday: number, period: number, subjectId: string | null, staffId: string | null, more: Partial<TimetableLesson> = {}) => ({
  ownerId,
  weekday,
  period,
  lesson: { subjectId, label: subjectId ? null : "Assembly", staffId, staff2Id: null, jointId: null, ...more },
});
type Cell = ReturnType<typeof cell>;

const save = (w: Made, baseRevision: number, cells: (Cell | { ownerId: string; weekday: number; period: number; lesson: null })[], setup?: TimetableSetup, saveId = randomUUID()) =>
  admin.timetable.save({ ...w.args, saveId, baseRevision, cells, ...(setup ? { setup } : {}) });
const publish = (w: Made, revision: number, effectiveFrom = TODAY, endAssignmentIds: string[] = []) =>
  admin.timetable.publish({ ...w.args, revision, effectiveFrom, endAssignmentIds });
const versions = (w: Made) =>
  db.select().from(timetables).where(and(eq(timetables.schoolId, w.own.schoolId), eq(timetables.status, "published"))).orderBy(asc(timetables.effectiveFrom), asc(timetables.publishedAt));
const lessonsIn = (timetableId: string) => db.select().from(timetableLessons).where(eq(timetableLessons.timetableId, timetableId));
/** "staff/staff2" at a cell of a version. */
async function at(timetableId: string, ownerId: string, weekday: number, period: number) {
  const l = (await lessonsIn(timetableId)).find((x) => (x.sectionId ?? x.groupId) === ownerId && x.weekday === weekday && x.period === period);
  return l ? [l.staffId, l.staff2Id] : null;
}
const seats = (w: Made) => db.select().from(STA).where(eq(STA.schoolId, w.own.schoolId));
const assign = (w: Made, sectionId: string, subjectId: string, staffId: string) =>
  assignmentService.createSectionTeacherAssignment(w.scope, { sectionId, subjectId, staffId, academicYearId: w.args.academicYearId, role: "subject_teacher" }, adminId);
/** As if it had been published a month ago. */
const age = (timetableId: string) =>
  db.update(timetables).set({ effectiveFrom: addDays(TODAY, -30), publishedAt: new Date(Date.now() - 30 * 86_400_000) }).where(eq(timetables.id, timetableId));
const grants = (userId: string, sectionId: string) =>
  db.select().from(roleAssignments).where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.scopeId, sectionId), isNull(roleAssignments.revokedAt)));

beforeAll(async () => {
  const org = await findOrCreateOrganization(`tt-${RUN}`, `Timetable ${RUN}`);
  orgId = org.id;
  await syncDefaultPermissions(orgId);
  adminId = (await findOrCreateUser(`tt-admin-${RUN}`)).id;
  await findOrCreateAssignment({ userId: adminId, organizationId: orgId, roleType: "org_admin", scopeType: "org", scopeId: orgId });
  await invalidateUserAuthCache(adminId);
  admin = callerOf(adminId);
});

describe("saving the draft", () => {
  it("starts empty, takes patches, counts a retry once and refuses an old revision", async () => {
    const w = await branch();
    const empty = await admin.timetable.get(w.args);
    expect(empty).toMatchObject({ mode: "draft", revision: 0, dirty: false, lessons: [], live: null, upcoming: [] });
    expect(empty.sections.map((s) => `${s.className} ${s.name}`)).toEqual(["Class 6 A", "Class 6 B", "Class 7 A"]);
    expect(empty.subjects.filter((s) => s.classId === w.six).map((s) => s.name)).toEqual(["Maths", "Science", "English"]);

    const id = randomUUID();
    const cells = [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.a, 0, 1, null, null), cell(w.a, 0, 9, w.maths, null)];
    expect(await save(w, 0, cells, w.setup, id)).toEqual({ revision: 1, dirty: true });
    expect(await save(w, 0, cells, w.setup, id)).toEqual({ revision: 1, dirty: true });
    await expect(save(w, 0, [])).rejects.toMatchObject({ code: "CONFLICT", message: /Someone else changed/ });

    // One cell rewritten, one emptied; the lesson on a period that doesn't exist is kept.
    await save(w, 1, [cell(w.a, 0, 0, w.science, w.sen.staffId), { ownerId: w.a, weekday: 0, period: 1, lesson: null }]);
    const after = await admin.timetable.get(w.args);
    expect(after.revision).toBe(2);
    expect(after.lessons.map((l) => [l.period, l.subjectId]).sort()).toEqual([[0, w.science], [9, w.maths]].sort());
  });

  it("two saves at once on the same revision: one wins, one is told", async () => {
    const w = await branch();
    const all = await Promise.allSettled([0, 1, 2].map((p) => save(w, 0, [cell(w.a, 0, p, w.maths, null)], w.setup)));
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(all.flatMap((r) => (r.status === "rejected" ? [r.reason.code] : []))).toEqual(["CONFLICT", "CONFLICT"]);
    expect((await admin.timetable.get(w.args)).lessons).toHaveLength(1);
  });

  it("refuses ids of another school, a group that breaks the rules, and someone who left", async () => {
    const w = await branch();
    const other = await branch();
    const refused = (cells: Cell[], setup = w.setup) => expect(save(w, 0, cells, setup)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await refused([cell(other.a, 0, 0, w.maths, null)]);
    await refused([cell(w.a, 0, 0, other.maths, null)]);
    await refused([cell(w.a, 0, 0, w.maths, other.rita.staffId)]);
    await refused([], other.setup);
    await refused([], { ...w.setup, groups: [{ id: randomUUID(), sectionIds: [w.a, w.b], from: TODAY, to: addDays(TODAY, -1) }] });
    await db.update(staff).set({ status: "resigned" }).where(eq(staff.id, w.tara.staffId));
    await refused([cell(w.a, 0, 0, w.maths, w.tara.staffId)]);
    await expect(admin.timetable.save({ ...w.args, academicYearId: other.args.academicYearId, saveId: randomUUID(), baseRevision: 0, cells: [] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await admin.timetable.get(w.args)).revision).toBe(0);
  });

  it("a group taken out of the setup takes its lessons with it", async () => {
    const w = await branch();
    const g = randomUUID();
    const grouped = { ...w.setup, groups: [{ id: g, sectionIds: [w.a, w.b], from: TODAY, to: addDays(TODAY, 30) }] };
    await save(w, 0, [cell(g, 0, 0, w.maths, w.rita.staffId), cell(w.a, 0, 0, w.maths, w.sen.staffId)], grouped);
    expect((await admin.timetable.get(w.args)).lessons).toHaveLength(2);
    await save(w, 1, [], w.setup);
    expect((await admin.timetable.get(w.args)).lessons.map((l) => l.ownerId)).toEqual([w.a]);
  });

  it("a whole school's timetable saves and publishes in one go", async () => {
    const w = await branch();
    const rows = Array.from({ length: 24 }, () => ({ k: "P" as const, min: 20 }));
    const long = { start: 300, rows };
    const setup = { ...w.setup, timings: [{ ...w.setup.timings[0]!, days: Array.from({ length: 7 }, () => long) }] };
    const cells = [w.a, w.b, w.c].flatMap((o) => WEEK.flatMap((_, d) => rows.map((_r, p) => cell(o, d, p, w.maths, null))));
    await save(w, 0, [...cells, ...cells], setup);
    expect((await admin.timetable.get(w.args)).lessons).toHaveLength(504);
    await publish(w, 1);
    expect(await lessonsIn((await versions(w))[0]!.id)).toHaveLength(504);
  });
});

describe("publishing", () => {
  it("refuses an empty timetable, a clash now, and one that starts when a group ends", async () => {
    const w = await branch();
    await save(w, 0, [], w.setup);
    await expect(publish(w, 1)).rejects.toMatchObject({ code: "CONFLICT", message: /empty/ });

    await save(w, 1, [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.c, 0, 0, w.maths, w.rita.staffId)]);
    await expect(publish(w, 2)).rejects.toMatchObject({ code: "CONFLICT", message: /1 clash/ });
    expect((await admin.timetable.publishCheck({ ...w.args, effectiveFrom: TODAY })).clashes).toBe(1);

    // 6 A sits with 6 B for a month, so its own Monday rests: no clash until then.
    const g = randomUUID();
    await save(w, 2, [cell(g, 1, 0, w.maths, w.rita.staffId)], { ...w.setup, groups: [{ id: g, sectionIds: [w.a, w.b], from: addDays(TODAY, -5), to: addDays(TODAY, 30) }] });
    await expect(publish(w, 3)).rejects.toMatchObject({ message: /1 clash/ });
    await save(w, 3, [cell(w.a, 0, 0, w.maths, w.sen.staffId)]);
    await expect(publish(w, 4)).resolves.toMatchObject({ assigned: 4 });
  });

  it("refuses a past date, a date outside the session, and an old revision", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, null)], w.setup);
    await expect(publish(w, 1, addDays(TODAY, -1))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(publish(w, 1, addDays(TODAY, 201))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(publish(w, 0)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("names what blocks it: a subject off the list, a teacher who left, one on leave with a new class", async () => {
    const w = await branch();
    await assign(w, w.b, w.science, w.tara.staffId);
    await save(
      w,
      0,
      [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.c, 0, 1, w.english, null), cell(w.b, 1, 0, w.science, w.tara.staffId), cell(w.b, 1, 1, w.maths, w.sen.staffId)],
      w.setup,
    );
    await db.delete(classSubjectMappings).where(and(eq(classSubjectMappings.classId, w.seven), eq(classSubjectMappings.subjectId, w.english)));
    await db.update(staff).set({ status: "resigned" }).where(eq(staff.id, w.rita.staffId));
    await db.update(staff).set({ status: "on_leave" }).where(eq(staff.id, w.sen.staffId));
    await db.update(staff).set({ status: "on_leave" }).where(eq(staff.id, w.tara.staffId));
    const { blockers } = await admin.timetable.publishCheck({ ...w.args, effectiveFrom: TODAY });
    expect(blockers).toHaveLength(3);
    const text = blockers.join("\n");
    expect(text).toContain("Class 7 A has periods of English");
    expect(text).toContain("Rita Roy no longer works here but has periods in Class 6 A");
    expect(text).toContain("Sen Roy is on leave, so they can't be given Maths in Class 6 B");
    await expect(publish(w, 1)).rejects.toMatchObject({ code: "CONFLICT", message: /no longer works here/ });
    expect(await versions(w)).toHaveLength(0);
  });

  it("assigns, gives access, tells each teacher once, and asks before ending", async () => {
    const w = await branch({ logins: true });
    await assign(w, w.c, w.english, w.tara.staffId); // idle: never had periods
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.b, 0, 1, w.maths, w.rita.staffId), cell(w.c, 0, 0, w.science, w.sen.staffId)], w.setup);
    const check = await admin.timetable.publishCheck({ ...w.args, effectiveFrom: TODAY });
    expect(check).toMatchObject({ clashes: 0, blockers: [], blankSectionIds: [], emptyPeriods: 3 * 28 - 3, left: [] });
    expect(check.add).toHaveLength(3);
    expect(check.idle.map((x) => x.staffId)).toEqual([w.tara.staffId]);

    expect(await publish(w, 1)).toMatchObject({ assigned: 3, ended: 0, version: { effectiveFrom: TODAY } });
    expect(await grants(w.rita.userId!, w.a)).toMatchObject([{ roleType: "subject_teacher", expiresAt: null }]);
    expect(await grants(w.rita.userId!, w.b)).toHaveLength(1);
    const told = await db.select().from(notificationEvents).where(and(eq(notificationEvents.recipientUserId, w.rita.userId!), eq(notificationEvents.kind, "staff.teaching")));
    expect(told).toHaveLength(1);
    expect(told[0]!.params).toMatchObject({ subject: "Maths", section: "Class 6 A and Class 6 B" });
    expect((await admin.timetable.get(w.args)).dirty).toBe(false);

    // Rita leaves 6 B from next week: asked about, then ended on that date and not before.
    const next = addDays(TODAY, 7);
    await save(w, 1, [cell(w.b, 0, 1, w.maths, w.sen.staffId)]);
    const second = await admin.timetable.publishCheck({ ...w.args, effectiveFrom: next });
    expect(second.left.map((x) => [x.staffId, x.sectionId])).toEqual([[w.rita.staffId, w.b]]);
    await expect(publish(w, 2, next, [(await seats(w)).find((s) => s.staffId === w.tara.staffId)!.id])).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await publish(w, 2, next, [second.left[0]!.assignmentId])).toMatchObject({ assigned: 1, ended: 1 });
    const closed = (await seats(w)).find((s) => s.id === second.left[0]!.assignmentId)!;
    expect(closed.effectiveTo).toBe(next);
    const [until] = await grants(w.rita.userId!, w.b);
    expect(until!.expiresAt?.toISOString().slice(0, 10)).toBe(next);
  });

  it("the same press twice, together or after a lost reply, is one version", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId)], w.setup);
    const [x, y] = await Promise.all([publish(w, 1), publish(w, 1)]);
    const z = await publish(w, 1);
    expect(new Set([x.version.id, y.version.id, z.version.id]).size).toBe(1);
    expect(await versions(w)).toHaveLength(1);
    expect(await seats(w)).toHaveLength(1);
    // Published again today after a change: a second version, and the later one runs.
    await save(w, 1, [cell(w.a, 0, 0, w.science, null)]);
    const again = await publish(w, 2);
    expect((await admin.timetable.get(w.args)).live?.id).toBe(again.version.id);
  });

  it("a later version waits for its date, can be cancelled, and the draft goes back", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId)], w.setup);
    const first = await publish(w, 1);
    await save(w, 1, [cell(w.a, 0, 0, w.science, w.sen.staffId)]);
    const next = addDays(TODAY, 10);
    const later = await publish(w, 2, next);
    let now = await admin.timetable.get(w.args);
    expect(now.live).toMatchObject({ id: first.version.id, publishedBy: `tt-admin-${RUN}` });
    expect(now.upcoming.map((v) => v.id)).toEqual([later.version.id]);

    await save(w, 2, [cell(w.a, 0, 0, w.english, null)]);
    // The phone's Home reads what is running, and its review what was last published.
    const read = async (version: "running" | "published") => (await admin.timetable.get({ ...w.args, version })).lessons.map((l) => l.subjectId);
    expect(await read("running")).toEqual([w.maths]);
    expect(await read("published")).toEqual([w.science]);
    expect(await admin.timetable.get({ ...w.args, version: "running" })).toMatchObject({ mode: "live", dirty: true, revision: 3 });

    // Discarding goes back to what was last published, not to an older one.
    await expect(admin.timetable.discardDraft({ ...w.args, revision: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await admin.timetable.discardDraft({ ...w.args, revision: 3 })).toEqual({ revision: 4, dirty: false });
    expect((await admin.timetable.get(w.args)).lessons.map((l) => l.subjectId)).toEqual([w.science]);

    await expect(admin.timetable.cancelUpcoming({ ...w.own, versionId: first.version.id })).rejects.toMatchObject({ code: "CONFLICT" });
    const other = await branch();
    await expect(admin.timetable.cancelUpcoming({ ...other.own, versionId: later.version.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await admin.timetable.cancelUpcoming({ ...w.own, versionId: later.version.id })).toEqual({ ok: true });
    now = await admin.timetable.get(w.args);
    expect(now).toMatchObject({ upcoming: [], dirty: true, live: { id: first.version.id } });
    const nothing = await branch();
    await save(nothing, 0, [], nothing.setup);
    await expect(admin.timetable.discardDraft({ ...nothing.args, revision: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("who sees what", () => {
  it("a teacher sees the whole branch's live timetable, never a draft, and can't change it", async () => {
    const w = await branch({ logins: true });
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.c, 0, 1, w.science, w.sen.staffId)], w.setup);
    await assign(w, w.a, w.maths, w.rita.staffId);
    // Class teacher of a class nobody has a lesson in yet: named all the same.
    const useClassTeachers = (on: boolean) => db.update(schools).set({ classTeachersEnabled: on }).where(eq(schools.id, w.own.schoolId));
    await useClassTeachers(true);
    await assignmentService.createSectionTeacherAssignment(w.scope, { sectionId: w.b, staffId: w.tara.staffId, academicYearId: w.args.academicYearId, role: "class_teacher" }, adminId);
    const rita = callerOf(w.rita.userId!);
    const before = await rita.timetable.get(w.args);
    expect(before.sections.map((s) => [s.id, s.classTeacherId])).toEqual([[w.a, null], [w.b, w.tara.staffId], [w.c, null]]);
    expect(before.teachers.map((t) => t.staffId)).toContain(w.tara.staffId);
    expect(before.assignments.some((a) => a.sectionId === w.b)).toBe(false);
    await useClassTeachers(false);
    expect((await rita.timetable.get(w.args)).sections.every((s) => s.classTeacherId === null)).toBe(true);
    expect(before).toMatchObject({ mode: "live", lessons: [], live: null, setup: { timings: [] } });

    await publish(w, 1);
    await save(w, 1, [cell(w.a, 0, 2, w.english, w.tara.staffId)]);
    await publish(w, 2, addDays(TODAY, 5));
    await save(w, 2, [cell(w.a, 0, 3, w.english, w.tara.staffId)]);
    const seen = await rita.timetable.get(w.args);
    expect(seen).toMatchObject({ mode: "live", revision: 0, dirty: false, upcoming: [] });
    expect(seen.lessons.map((l) => [l.ownerId, l.period]).sort()).toEqual([[w.a, 0], [w.c, 1]].sort());
    expect(seen.sections).toHaveLength(3);
    expect(seen.teachers.filter((t) => t.isMe).map((t) => t.staffId)).toEqual([w.rita.staffId]);

    await expect(rita.timetable.save({ ...w.args, saveId: randomUUID(), baseRevision: 3, cells: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(rita.timetable.publish({ ...w.args, revision: 3, effectiveFrom: TODAY, endAssignmentIds: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Asking for another version by name changes nothing for a teacher.
    for (const version of ["draft", "published"] as const) {
      const asked = await rita.timetable.get({ ...w.args, version });
      expect(asked).toMatchObject({ mode: "live", upcoming: [] });
      expect(asked.lessons).toHaveLength(2);
    }
    const other = await branch();
    await expect(rita.timetable.get(other.args)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a write addressed at one section is refused: the timetable is the branch's", async () => {
    const w = await branch();
    await expect(admin.timetable.save({ ...w.args, sectionId: w.a, saveId: randomUUID(), baseRevision: 0, cells: [] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("counts an assignment's running periods, in its own grid or the group's", async () => {
    const w = await branch();
    const g = randomUUID();
    const setup = { ...w.setup, groups: [{ id: g, sectionIds: [w.a, w.b], from: TODAY, to: addDays(TODAY, 10) }] };
    const seat = await assign(w, w.a, w.maths, w.rita.staffId);
    const usage = () => admin.timetable.usage({ ...w.own, assignmentId: seat.id });
    expect(await usage()).toEqual({ periods: 0 });
    await save(w, 0, [cell(g, 0, 0, w.maths, w.rita.staffId), cell(g, 1, 0, w.maths, w.sen.staffId, { staff2Id: w.rita.staffId }), cell(w.a, 2, 0, w.maths, w.rita.staffId)], setup);
    await publish(w, 1);
    expect(await usage()).toEqual({ periods: 2 });
    const other = await branch();
    await expect(admin.timetable.usage({ ...other.own, assignmentId: seat.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("firstTeachersOn follows the version and the grid running that day", async () => {
    const w = await branch();
    const other = await branch();
    const d = weekdayOf(TODAY);
    const g = randomUUID();
    const setup = { ...w.setup, groups: [{ id: g, sectionIds: [w.a, w.b], from: addDays(TODAY, 7), to: addDays(TODAY, 7) }] };
    await save(w, 0, [cell(w.a, d, 0, null, null), cell(w.a, d, 1, w.maths, w.rita.staffId), cell(w.c, d, 0, w.maths, w.sen.staffId, { staff2Id: w.tara.staffId }), cell(g, d, 0, w.science, w.tara.staffId), cell(w.c, d, 1, w.maths, null)], setup);
    // Tara is in 7 A and with the group in the same first period on that day: move 7 A's.
    await save(w, 1, [cell(w.c, d, 0, w.maths, w.sen.staffId, { staff2Id: w.rita.staffId })]);
    await publish(w, 2);
    const on = (date: string) => timetableService.firstTeachersOn(w.own, [w.a, w.b, w.c, other.a], date);
    const today = await on(TODAY);
    expect(today.get(w.a)).toEqual([w.rita.staffId]);
    expect(today.get(w.b)).toEqual([]);
    expect(today.get(w.c)).toEqual([w.sen.staffId, w.rita.staffId]);
    expect(today.has(other.a)).toBe(false);
    expect((await on(addDays(TODAY, 7))).get(w.b)).toEqual([w.tara.staffId]);
    expect((await on(addDays(TODAY, -1))).get(w.a)).toEqual([]);
  });
});

describe("Teaching to timetable", () => {
  it("ending an assignment empties the periods of its teacher and leaves the old version alone", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId, { staff2Id: w.sen.staffId }), cell(w.a, 0, 1, w.maths, w.rita.staffId), cell(w.b, 0, 2, w.maths, w.rita.staffId)], w.setup);
    const { version } = await publish(w, 1);
    await age(version.id);
    const seat = (await seats(w)).find((s) => s.staffId === w.rita.staffId && s.sectionId === w.a)!;
    await admin.assignment.teacherAssignment.end({ ...w.own, id: seat.id });

    const [old, copy] = await versions(w);
    expect(old!.id).toBe(version.id);
    expect(await at(old!.id, w.a, 0, 0)).toEqual([w.rita.staffId, w.sen.staffId]);
    expect(copy).toMatchObject({ effectiveFrom: TODAY, publishedBy: adminId });
    expect(await at(copy!.id, w.a, 0, 0)).toEqual([w.sen.staffId, null]);
    expect(await at(copy!.id, w.a, 0, 1)).toEqual([null, null]);
    expect(await at(copy!.id, w.b, 0, 2)).toEqual([w.rita.staffId, null]);

    const draft = await admin.timetable.get(w.args);
    expect(draft).toMatchObject({ revision: 2, dirty: false, live: { id: copy!.id } });
    expect(draft.lessons.find((l) => l.ownerId === w.a && l.period === 1)?.staffId).toBeNull();
    await expect(save(w, 1, [])).rejects.toMatchObject({ code: "CONFLICT" });

    // Ending another today changes today's copy in place: no third version.
    const second = (await seats(w)).find((s) => s.staffId === w.rita.staffId && s.sectionId === w.b)!;
    await admin.assignment.teacherAssignment.end({ ...w.own, id: second.id });
    expect(await versions(w)).toHaveLength(2);
    expect(await at(copy!.id, w.b, 0, 2)).toEqual([null, null]);
  });

  it("a successor takes the periods they are free for, never a clash; an unpublished change stays unpublished", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.a, 0, 1, w.maths, w.rita.staffId), cell(w.c, 0, 0, w.science, w.sen.staffId)], w.setup);
    const { version } = await publish(w, 1);
    // In the draft only, Sen is also busy in the second period.
    await save(w, 1, [cell(w.c, 0, 1, w.science, w.sen.staffId)]);
    const seat = (await seats(w)).find((s) => s.staffId === w.rita.staffId)!;
    await admin.assignment.teacherAssignment.end({
      ...w.own,
      id: seat.id,
      successor: { sectionId: w.a, academicYearId: w.args.academicYearId, staffId: w.sen.staffId, role: "subject_teacher", subjectId: w.maths },
    });
    // It started today, so it is changed in place.
    expect(await versions(w)).toHaveLength(1);
    expect(await at(version.id, w.a, 0, 0)).toEqual([null, null]);
    expect(await at(version.id, w.a, 0, 1)).toEqual([w.sen.staffId, null]);
    const draft = await admin.timetable.get(w.args);
    expect(draft).toMatchObject({ revision: 3, dirty: true });
    expect(draft.lessons.filter((l) => l.ownerId === w.a).map((l) => l.staffId)).toEqual([null, null]);
    expect((await admin.timetable.publishCheck({ ...w.args, effectiveFrom: TODAY })).clashes).toBe(0);
  });

  it("a joint lesson and a version not started yet change as a whole", async () => {
    const w = await branch();
    const joint = { jointId: randomUUID() };
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId, joint), cell(w.b, 0, 0, w.maths, w.rita.staffId, joint)], w.setup);
    const { version, assigned } = await publish(w, 1, addDays(TODAY, 3));
    expect(assigned).toBe(2);
    const seat = (await seats(w)).find((s) => s.sectionId === w.a)!;
    await admin.assignment.teacherAssignment.end({
      ...w.own,
      id: seat.id,
      successor: { sectionId: w.a, academicYearId: w.args.academicYearId, staffId: w.tara.staffId, role: "subject_teacher", subjectId: w.maths },
    });
    expect(await versions(w)).toHaveLength(1);
    expect(await at(version.id, w.a, 0, 0)).toEqual([w.tara.staffId, null]);
    expect(await at(version.id, w.b, 0, 0)).toEqual([w.tara.staffId, null]);
    expect((await admin.timetable.get(w.args)).dirty).toBe(false);
  });

  it("changing the same teacher's dates leaves the timetable as it is", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId)], w.setup);
    const { version } = await publish(w, 1);
    const [seat] = await seats(w);
    await admin.assignment.teacherAssignment.end({
      ...w.own,
      id: seat!.id,
      successor: { sectionId: w.a, academicYearId: w.args.academicYearId, staffId: w.rita.staffId, role: "subject_teacher", subjectId: w.maths, effectiveTo: addDays(TODAY, 20) },
    });
    expect(await at(version.id, w.a, 0, 0)).toEqual([w.rita.staffId, null]);
    expect((await admin.timetable.get(w.args)).revision).toBe(1);
  });

  it("someone leaving comes off every period, assigned or not", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId), cell(w.b, 1, 0, null, w.rita.staffId), cell(w.c, 0, 0, w.maths, w.sen.staffId)], w.setup);
    const { version } = await publish(w, 1);
    await age(version.id);
    await staffService.deactivateStaff(w.scope, w.rita.staffId, { status: "resigned" }, adminId);
    const all = await versions(w);
    expect(all).toHaveLength(2);
    expect((await lessonsIn(all[1]!.id)).map((l) => l.staffId).filter(Boolean)).toEqual([w.sen.staffId]);
    expect(await lessonsIn(all[1]!.id)).toHaveLength(3);
    expect(await at(version.id, w.a, 0, 0)).toEqual([w.rita.staffId, null]);
    const draft = await admin.timetable.get(w.args);
    expect(draft).toMatchObject({ dirty: false, revision: 2 });
    expect(draft.teachers.some((t) => t.staffId === w.rita.staffId)).toBe(false);
  });

  it("a subject with periods can't leave the class's list until they are taken out and published", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, null), cell(w.a, 0, 1, w.science, null)], w.setup);
    await publish(w, 1);
    const [mapping] = await db.select().from(classSubjectMappings).where(and(eq(classSubjectMappings.classId, w.six), eq(classSubjectMappings.subjectId, w.maths)));
    const [seventh] = await db.select().from(classSubjectMappings).where(and(eq(classSubjectMappings.classId, w.seven), eq(classSubjectMappings.subjectId, w.maths)));
    const end = (id: string) => admin.assignment.subjectMapping.end({ ...w.own, id });
    await expect(end(mapping!.id)).rejects.toMatchObject({ code: "CONFLICT", message: /Maths has periods/ });
    await expect(end(seventh!.id)).resolves.toMatchObject({ id: seventh!.id });
    await save(w, 1, [{ ownerId: w.a, weekday: 0, period: 0, lesson: null }]);
    await expect(end(mapping!.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await publish(w, 2);
    await expect(end(mapping!.id)).resolves.toMatchObject({ id: mapping!.id });
  });

  it("an ending and a publish at the same moment never leave a teacher with periods and no assignment", async () => {
    const w = await branch();
    await save(w, 0, [cell(w.a, 0, 0, w.maths, w.rita.staffId)], w.setup);
    await publish(w, 1);
    await save(w, 1, [cell(w.a, 0, 1, w.maths, w.rita.staffId)]);
    const [seat] = await seats(w);
    await Promise.allSettled([admin.assignment.teacherAssignment.end({ ...w.own, id: seat!.id }), publish(w, 2)]);
    const running = (await admin.timetable.get(w.args)).live!;
    const has = (await lessonsIn(running.id)).some((l) => l.staffId === w.rita.staffId);
    const holds = (await seats(w)).some((s) => s.effectiveTo === null);
    expect(has).toBe(holds);
  });
});
