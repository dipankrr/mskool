import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ONE-DAY COVER (ADR-109), against real Postgres and through the router:
 *
 *   - the office sees who is away, their periods and who is free;
 *   - giving, changing and taking back; nobody gets two classes at once;
 *   - Home, the timetable and attendance follow the cover;
 *   - a teacher may read covers and not give them; another school neither;
 *   - the rows go when the session closes.
 *
 * Nothing is deleted. One branch per run.
 */
vi.setConfig({ testTimeout: 60_000 });

import type { DataScope } from "@repo/authz";
import { invalidateUserAuthCache } from "@repo/authz";
import { addDays, weekdayOf, type TimetableSetup } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  classSubjectMappings,
  notificationEvents,
  notifications,
  schools,
  staff,
  staffAttendanceMarks,
  staffLeaves,
  staffLeaveTypes,
  subjects,
  timetableCovers,
} from "@repo/db/schema";
import { academicService, assignmentService, attendanceMarkersService, clearCoverDays, notificationService, timetableService, todayInIst } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = randomUUID().slice(0, 8);
const TODAY = todayInIst();
const DAY = weekdayOf(TODAY);
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
type Caller = ReturnType<typeof callerOf>;

let admin: Caller;
let stranger: Caller;
let adminId: string;
let own: { organizationId: string; schoolId: string };
let args: { organizationId: string; schoolId: string; academicYearId: string };
let a: string;
let b: string;
let c: string;
let leaveTypeId: string;
const who = {} as Record<"Rita" | "Sen" | "Tara" | "Uma", { staffId: string; userId: string; api: Caller }>;

const why = (p: Promise<unknown>) => p.then(() => "OK", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);
const day = (date = TODAY, alsoAway: string[] = []) => admin.timetable.coverDay({ ...args, date, alsoAway });
const give = (ownerId: string, period: number, away: keyof typeof who, taker: keyof typeof who | null, date = TODAY, api = admin) =>
  api.timetable.setCovers({ ...args, date, items: [{ ownerId, period, awayId: who[away].staffId, staffId: taker && who[taker].staffId }] });
const covers = (api: Caller = admin) => api.timetable.covers({ ...args, from: TODAY, to: addDays(TODAY, 7) });
const events = (kind: string, name: keyof typeof who) =>
  db.select().from(notificationEvents).where(and(eq(notificationEvents.schoolId, own.schoolId), eq(notificationEvents.kind, kind), eq(notificationEvents.recipientUserId, who[name].userId)));

beforeAll(async () => {
  const org = await findOrCreateOrganization(`tc-${RUN}`, `Cover ${RUN}`);
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `TC${RUN}`, `Cover ${RUN}`);
  const other = await findOrCreateSchool(org.id, `TO${RUN}`, `Cover other ${RUN}`);
  own = { organizationId: org.id, schoolId: school.id };
  const scope: DataScope = { ...own, classId: null, sectionId: null };
  const adminUser = await findOrCreateUser(`tc-${RUN}-admin`);
  adminId = adminUser.id;
  await findOrCreateAssignment({ userId: adminId, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  admin = callerOf(adminId);
  const head = await findOrCreateUser(`tc-${RUN}-other`);
  await findOrCreateAssignment({ userId: head.id, organizationId: org.id, roleType: "principal", scopeType: "school", scopeId: other.id });
  stranger = callerOf(head.id);

  const year = await academicService.createAcademicYear(scope as never, { name: "TC", startDate: addDays(TODAY, -90), endDate: addDays(TODAY, 200) });
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, year.id));
  args = { ...own, academicYearId: year.id };
  const six = await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 });
  const seven = await academicService.createClass(scope as never, { name: "Class 7", numericOrder: 7 });
  a = (await academicService.createSection(scope as never, { name: "A", classId: six.id, academicYearId: year.id })).id;
  b = (await academicService.createSection(scope as never, { name: "B", classId: six.id, academicYearId: year.id })).id;
  c = (await academicService.createSection(scope as never, { name: "A", classId: seven.id, academicYearId: year.id })).id;
  const [maths, science] = await db.insert(subjects).values(["Maths", "Science"].map((name) => ({ ...own, name }))).returning();
  await db.insert(classSubjectMappings).values([six.id, seven.id].flatMap((classId) => [maths!, science!].map((s, i) => ({ ...own, classId, academicYearId: year.id, subjectId: s.id, sequenceNumber: i }))));
  for (const name of ["Rita", "Sen", "Tara", "Uma"] as const) {
    const u = await findOrCreateUser(`tc-${RUN}-${name.toLowerCase()}`);
    const [row] = await db.insert(staff).values({ ...own, employeeCode: `TC-${RUN}-${name}`, firstName: name, lastName: "Roy", teachesClasses: true, userId: u.id }).returning();
    who[name] = { staffId: row!.id, userId: u.id, api: callerOf(u.id) };
  }
  // Rita is class teacher of 6 A.
  await db.update(schools).set({ classTeachersEnabled: true }).where(eq(schools.id, school.id));
  await assignmentService.createSectionTeacherAssignment(scope, { sectionId: a, subjectId: null, staffId: who.Rita.staffId, academicYearId: year.id, role: "class_teacher" } as never, adminId);
  // Uma teaches another class, so she has the app and nothing of 6 A.
  await assignmentService.createSectionTeacherAssignment(scope, { sectionId: c, subjectId: maths!.id, staffId: who.Uma.staffId, academicYearId: year.id, role: "subject_teacher" }, adminId);
  const [type] = await db.insert(staffLeaveTypes).values({ ...own, name: "Casual", daysPerYear: "12" } as never).returning();
  leaveTypeId = type!.id;

  // P1 6A Rita, 6B Sen, 7A Tara. P2 6A Sen. P3 6A + 6B Rita (joint). P4 7A Rita with Tara; 6A Sen.
  const timing = randomUUID();
  const P = { k: "P" as const, min: 40 };
  const setup: TimetableSetup = {
    timings: [{ id: timing, name: "Day", days: Array.from({ length: 7 }, () => ({ start: 480, rows: [P, P, P, P] })) }],
    sectionTimings: { [a]: timing, [b]: timing, [c]: timing },
    exceptions: [],
    groups: [],
  };
  const joint = randomUUID();
  const cell = (ownerId: string, period: number, subjectId: string, staffId: string, more: { staff2Id?: string; jointId?: string } = {}) =>
    [DAY, weekdayOf(addDays(TODAY, 1))].map((weekday) => ({ ownerId, weekday, period, lesson: { subjectId, label: null, staffId, staff2Id: null, jointId: null, ...more } }));
  const { revision } = await admin.timetable.save({
    ...args,
    saveId: randomUUID(),
    baseRevision: 0,
    setup,
    cells: [
      cell(a, 0, maths!.id, who.Rita.staffId),
      cell(b, 0, science!.id, who.Sen.staffId),
      cell(c, 0, science!.id, who.Tara.staffId),
      cell(a, 1, science!.id, who.Sen.staffId),
      cell(a, 2, maths!.id, who.Rita.staffId, { jointId: joint }).map((x, i) => ({ ...x, lesson: { ...x.lesson, jointId: i ? `${joint.slice(0, -1)}${joint.endsWith("0") ? "1" : "0"}` : joint } })),
      cell(b, 2, maths!.id, who.Rita.staffId, { jointId: joint }).map((x, i) => ({ ...x, lesson: { ...x.lesson, jointId: i ? `${joint.slice(0, -1)}${joint.endsWith("0") ? "1" : "0"}` : joint } })),
      cell(c, 3, maths!.id, who.Rita.staffId, { staff2Id: who.Tara.staffId }),
      cell(a, 3, science!.id, who.Sen.staffId),
    ].flat(),
  });
  await admin.timetable.publish({ ...args, revision, effectiveFrom: TODAY, endAssignmentIds: [] });
  for (const p of Object.values(who)) await invalidateUserAuthCache(p.userId);
});

beforeEach(async () => {
  await db.delete(timetableCovers).where(eq(timetableCovers.schoolId, own.schoolId));
  await db.delete(notificationEvents).where(eq(notificationEvents.schoolId, own.schoolId));
  await db.delete(staffAttendanceMarks).where(eq(staffAttendanceMarks.schoolId, own.schoolId));
});

const absent = (name: keyof typeof who, date = TODAY) => db.insert(staffAttendanceMarks).values({ ...own, staffId: who[name].staffId, date, status: "absent" } as never);

describe("the office's page", () => {
  it("lists who is away, each period once, and only people free then", async () => {
    expect((await day()).people).toEqual([]);
    await absent("Rita");
    const out = await day();
    expect(out).toMatchObject({ published: true, closed: null, seesAway: true });
    expect(out.people.map((p) => [p.name, p.part, p.why])).toEqual([["Rita Roy", "day", "absent"]]);
    const [p1, p3, p4] = out.people[0]!.lessons;
    expect(out.people[0]!.lessons).toHaveLength(3); // the joint lesson is one
    expect(p1).toMatchObject({ ownerId: a, period: 0, where: "Class 6 A", what: "Maths", withName: null, cover: null });
    expect(p3!.where).toBe("Class 6 A + B");
    // Sen and Tara teach in P1, so only Uma is free. In P3 Sen is at school and knows the class.
    expect(p1!.free.map((f) => f.staffId)).toEqual([who.Uma.staffId]);
    expect(p1!.suggest).toBe(who.Uma.staffId);
    expect(p3!.free.map((f) => f.staffId)).toContain(who.Tara.staffId);
    expect(p3!.free[0]).toMatchObject({ staffId: who.Sen.staffId, between: true, knowsClass: true });
    // Tara is there for the shared one: nobody else is needed.
    expect(p4).toMatchObject({ withName: "Tara Roy", suggest: null });
  });

  it("someone the office names, a half day, and a closed day", async () => {
    const said = await day(TODAY, [who.Sen.staffId]);
    expect(said.people.map((p) => [p.name, p.why, p.lessons.map((l) => l.period)])).toEqual([["Sen Roy", "picked", [0, 1, 3]]]);
    const [leave] = await db.insert(staffLeaves).values({ ...own, staffId: who.Rita.staffId, typeId: leaveTypeId, fromDate: addDays(TODAY, 1), toDate: addDays(TODAY, 1), half: "first" }).returning();
    const tomorrow = await day(addDays(TODAY, 1));
    expect(tomorrow.people[0]).toMatchObject({ name: "Rita Roy", part: "first", why: "leave" });
    expect(tomorrow.people[0]!.lessons.map((l) => l.period)).toEqual([0]);
    // A cover given for a half day doesn't make it a whole one.
    await give(a, 0, "Rita", "Uma", addDays(TODAY, 1));
    expect((await day(addDays(TODAY, 1))).people[0]!.lessons.map((l) => [l.period, l.cover?.name])).toEqual([[0, "Uma Roy"]]);
    await db.delete(staffLeaves).where(eq(staffLeaves.id, leave!.id));
    await db.insert(academicCalendar).values({ ...args, date: addDays(TODAY, 7), dayType: "holiday", reason: "Puja" }).onConflictDoUpdate({ target: [academicCalendar.schoolId, academicCalendar.academicYearId, academicCalendar.date], set: { dayType: "holiday", reason: "Puja" } });
    expect(await day(addDays(TODAY, 7), [who.Rita.staffId])).toMatchObject({ closed: { reason: "Puja" }, people: [] });
  });

  it("suggestions never put one person in two places", async () => {
    const out = await day(TODAY, [who.Rita.staffId, who.Sen.staffId]);
    const all = out.people.flatMap((p) => p.lessons.filter((l) => l.suggest).map((l) => `${l.a}|${l.suggest}`));
    expect(all.length).toBeGreaterThan(2);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("giving a period", () => {
  it("shows in the timetable and on Home, tells the teacher once, and can be taken back", async () => {
    await absent("Rita");
    expect(await give(a, 2, "Rita", "Sen")).toEqual({ given: 2, removed: 0 }); // both sections of the joint lesson
    expect((await covers(who.Uma.api)).map((x) => [x.period, x.awayName, x.staffName])).toEqual([[2, "Rita Roy", "Sen Roy"], [2, "Rita Roy", "Sen Roy"]]);
    expect(await events("timetable.cover_given", "Sen")).toHaveLength(1);
    expect((await events("timetable.cover_given", "Sen"))[0]!.params).toMatchObject({ period: 3, section: "Class 6 A + B", what: "Maths", teacher: "Rita Roy" });
    const home = await admin.home.timetable({ ...args, date: TODAY });
    const at = (sectionId: string, period: number) => home.sections.find((s) => s.sectionId === sectionId)!.lessons[period]!.teachers;
    expect(at(b, 2)).toEqual([expect.objectContaining({ name: "Sen Roy", away: false, coverFor: "Rita Roy" })]);
    expect(at(a, 0)).toEqual([expect.objectContaining({ name: "Rita Roy", away: true, coverFor: null })]);
    expect((await day()).people[0]!.lessons[1]).toMatchObject({ cover: { name: "Sen Roy" }, suggest: null });
    // The same again changes nothing.
    expect(await give(a, 2, "Rita", "Sen")).toEqual({ given: 0, removed: 0 });
    expect(await give(b, 2, "Rita", null)).toEqual({ given: 0, removed: 2 }); // from either section
    expect(await covers()).toEqual([]);
    // Taken back inside the minute: neither message goes out.
    expect(await events("timetable.cover_removed", "Sen")).toHaveLength(0);
  });

  it("told a minute later, several together, and told when one is taken back after that", async () => {
    const sent = async () => {
      await db.update(notificationEvents).set({ sendAfter: new Date(Date.now() - 1000) }).where(eq(notificationEvents.schoolId, own.schoolId));
      await notificationService.tick();
      return db.select().from(notifications).where(eq(notifications.userId, who.Uma.userId));
    };
    await give(a, 0, "Rita", "Uma");
    await give(a, 2, "Rita", "Uma");
    const rows = await sent();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toMatch(/^Please take 2 more periods/);
    await db.update(timetableCovers).set({ createdAt: new Date(Date.now() - 120_000) }).where(eq(timetableCovers.schoolId, own.schoolId));
    await give(a, 0, "Rita", null);
    expect(await events("timetable.cover_removed", "Uma")).toHaveLength(1);
  });

  it("refuses someone who has a class then, a past day, and what the timetable doesn't have", async () => {
    expect(await why(give(a, 0, "Rita", "Sen"))).toBe("CONFLICT: Sen Roy has Class 6 B at that time.");
    await give(a, 2, "Rita", "Uma");
    // Uma is busy by a cover, not by the timetable; two in one save are checked together too.
    expect(await why(admin.timetable.setCovers({ ...args, date: TODAY, items: [{ ownerId: a, period: 0, awayId: who.Rita.staffId, staffId: who.Uma.staffId }, { ownerId: b, period: 0, awayId: who.Sen.staffId, staffId: who.Uma.staffId }] }))).toMatch(/^CONFLICT: Uma Roy has/);
    expect(await covers()).toHaveLength(2); // nothing of the refused save stayed
    expect(await why(give(c, 3, "Rita", "Tara"))).toMatch(/already teaches that period/);
    expect(await why(give(a, 0, "Rita", "Uma", addDays(TODAY, -1)))).toMatch(/has passed/);
    expect(await why(give(a, 1, "Rita", "Uma"))).toMatch(/^CONFLICT: The timetable changed/);
    expect(await why(give(a, 0, "Rita", "Uma", addDays(TODAY, 300)))).toMatch(/inside this session/);
  });

  it("two people at once can't give one teacher two classes", async () => {
    const both = await Promise.all([why(give(a, 0, "Rita", "Uma")), why(give(b, 0, "Sen", "Uma"))]);
    expect(both.filter((x) => x === "OK")).toHaveLength(1);
  });

  it("teachers may see covers and not give them; another school neither", async () => {
    expect(await why(give(a, 0, "Rita", "Uma", TODAY, who.Rita.api))).toMatch(/^FORBIDDEN/);
    expect(await why(who.Rita.api.timetable.coverDay({ ...args, date: TODAY }))).toMatch(/^FORBIDDEN/);
    expect(await why(give(a, 0, "Rita", "Uma", TODAY, stranger))).toMatch(/^FORBIDDEN/);
    expect(await why(covers(stranger))).toMatch(/^FORBIDDEN/);
  });
});

describe("attendance follows", () => {
  const marksFor = async (sectionId: string) => (await attendanceMarkersService.markersOn(own, [sectionId], TODAY)).get(sectionId)!;

  it("the class teacher is away: whoever covers them there marks, and is reminded", async () => {
    await admin.attendance.policy.upsert({ ...own, data: { whoMarks: "section_teachers" } });
    expect((await marksFor(a)).covers).toEqual([]);
    await give(a, 0, "Rita", "Uma");
    expect((await marksFor(a)).covers.map((p) => p.name)).toEqual(["Uma Roy"]);
    expect((await marksFor(b)).covers).toEqual([]);
    expect((await attendanceMarkersService.remindUsers(own, [a], TODAY, true)).get(a)).toEqual([who.Uma.userId]);
    const mine = (await who.Uma.api.attendance.markers.sections({ ...args, date: TODAY })).sections.find((s) => s.sectionId === a);
    expect(mine).toMatchObject({ canMark: true });
  });

  it("a school that takes it from the timetable: the cover has the first period", async () => {
    await admin.attendance.policy.upsert({ ...own, data: { whoMarks: "timetable" } });
    await give(a, 0, "Rita", "Uma");
    expect((await timetableService.firstTeachersOn(own, [a], TODAY)).get(a)).toEqual([who.Uma.staffId]);
    expect((await marksFor(a)).usual.map((p) => p.name)).toEqual(["Uma Roy"]);
  });
});

it("the days go when the session closes", async () => {
  await give(a, 0, "Rita", "Uma");
  await clearCoverDays(db, own.organizationId, args.academicYearId);
  expect(await covers()).toEqual([]);
});
