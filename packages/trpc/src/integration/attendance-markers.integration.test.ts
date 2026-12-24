import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * WHO MARKS ATTENDANCE (ADR-105), against real Postgres and through the router:
 * the four choices, someone else for a day or a range, requests and their
 * answers, what a stand-in may read, Home, and the notifications.
 *
 * One branch, one org per run. Nothing is deleted.
 */
vi.setConfig({ testTimeout: 60_000 });

import type { DataScope } from "@repo/authz";
import { invalidateUserAuthCache } from "@repo/authz";
import { addDays, weekdayOf } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  attendanceMarkers,
  classSubjectMappings,
  dailyAttendanceStatus,
  notificationEvents,
  staff,
  studentEnrollments,
  students,
  subjects,
} from "@repo/db/schema";
import { academicService, assignmentService, attendanceMarkersService, clearMarkerDays, timetableService, todayInIst } from "@repo/services";
import { and, eq, isNull } from "drizzle-orm";
import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = randomUUID().slice(0, 8);
const TODAY = todayInIst();
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
type Caller = ReturnType<typeof callerOf>;
type Who = "section_teachers" | "timetable" | "any_teacher" | "chosen";

let own: { organizationId: string; schoolId: string };
let scope: DataScope;
let yearId: string;
let a: string; // Class 6 A: Rita teaches it
let b: string; // Class 6 B: Sen teaches it
let maths: string;
const who: Record<string, { staffId: string; userId: string; api: Caller }> = {};
const kid: Record<string, string> = {};
let admin: Caller;
let principal: Caller;

const why = async (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`,
  );
const choose = (whoMarks: Who) => admin.attendance.policy.upsert({ ...own, data: { whoMarks } });
const mark = (api: Caller, sectionId: string, date = TODAY) =>
  why(api.attendance.mark({ ...own, sectionId, date, entries: [{ studentId: kid[sectionId]!, status: "present" }] }));
const seen = async (api: Caller, sectionId: string, date = TODAY) =>
  (await api.attendance.markers.sections({ ...own, academicYearId: yearId, date })).sections.find((s) => s.sectionId === sectionId)!;
const events = (kind: string, userId?: string) =>
  db
    .select()
    .from(notificationEvents)
    .where(and(eq(notificationEvents.schoolId, own.schoolId), eq(notificationEvents.kind, kind), userId ? eq(notificationEvents.recipientUserId, userId) : undefined));

beforeAll(async () => {
  const org = await findOrCreateOrganization(`am-${RUN}`, `Markers ${RUN}`);
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `AM${RUN}`, `Markers ${RUN}`);
  own = { organizationId: org.id, schoolId: school.id };
  scope = { ...own, classId: null, sectionId: null };
  const adminUser = await findOrCreateUser(`am-${RUN}-admin`);
  await findOrCreateAssignment({ userId: adminUser.id, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  const head = await findOrCreateUser(`am-${RUN}-head`);
  await findOrCreateAssignment({ userId: head.id, organizationId: org.id, roleType: "principal", scopeType: "school", scopeId: school.id });
  admin = callerOf(adminUser.id);
  principal = callerOf(head.id);

  const year = await academicService.createAcademicYear(scope as never, { name: "AM", startDate: addDays(TODAY, -90), endDate: addDays(TODAY, 200) });
  yearId = year.id;
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, yearId));
  for (let i = -5; i <= 10; i++) {
    await db.insert(academicCalendar).values({ ...own, academicYearId: yearId, date: addDays(TODAY, i), dayType: "working" }).onConflictDoNothing();
  }
  const six = await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 });
  a = (await academicService.createSection(scope as never, { name: "A", classId: six.id, academicYearId: yearId })).id;
  b = (await academicService.createSection(scope as never, { name: "B", classId: six.id, academicYearId: yearId })).id;
  const [m] = await db.insert(subjects).values({ ...own, name: "Maths" }).returning();
  maths = m!.id;
  await db.insert(classSubjectMappings).values({ ...own, classId: six.id, academicYearId: yearId, subjectId: maths, sequenceNumber: 0 });
  for (const [sectionId, name] of [[a, "Asha"], [b, "Bina"]] as const) {
    const [s] = await db.insert(students).values({ ...own, admissionNumber: `AM-${RUN}-${name}`, firstName: name, lastName: "Das", dateOfBirth: "2014-05-01", gender: "female" } as never).returning();
    kid[sectionId] = s!.id;
    await db.insert(studentEnrollments).values({ ...own, studentId: s!.id, academicYearId: yearId, classId: six.id, sectionId, rollNumber: "1", enrollmentStatus: "studying" } as never);
  }
  for (const [name, sectionId] of [["Rita", a], ["Sen", b], ["Nobody", null]] as const) {
    const u = await findOrCreateUser(`am-${RUN}-${name.toLowerCase()}`);
    const [row] = await db
      .insert(staff)
      .values({ ...own, employeeCode: `AM-${RUN}-${name}`, firstName: name, lastName: "Roy", teachesClasses: true, userId: u.id })
      .returning();
    who[name] = { staffId: row!.id, userId: u.id, api: callerOf(u.id) };
    if (sectionId) {
      await assignmentService.createSectionTeacherAssignment(scope, { sectionId, subjectId: maths, staffId: row!.id, academicYearId: yearId, role: "subject_teacher" }, adminUser.id);
      await invalidateUserAuthCache(u.id);
    }
  }
});

describe("who marks attendance", () => {
  it("starts as before: the section's teachers and the office, and says who does", async () => {
    expect(await mark(who.Rita!.api, a)).toBe("OK");
    expect(await mark(who.Rita!.api, b)).toBe("FORBIDDEN: Sen Roy marks this section's attendance that day. Ask the office if you need to.");
    expect(await mark(principal, b)).toBe("OK");
    const view = await who.Rita!.api.attendance.markers.sections({ ...own, academicYearId: yearId, date: TODAY });
    expect(view).toMatchObject({ whoMarks: "section_teachers", office: false });
    expect(view.sections.map((s) => [s.sectionName, s.canMark, s.canView])).toEqual([["A", true, true], ["B", false, false]]);
    expect((await principal.attendance.markers.sections({ ...own, academicYearId: yearId, date: TODAY })).office).toBe(true);
  });

  it("any teacher: every teacher with a class, and nobody without one", async () => {
    await choose("any_teacher");
    expect(await mark(who.Rita!.api, b)).toBe("OK");
    expect((await seen(who.Rita!.api, b)).canMark).toBe(true);
    expect(await mark(who.Nobody!.api, b)).toMatch(/^FORBIDDEN/);
  });

  it("a list: only those picked; a section with nobody picked stays with its teachers", async () => {
    await choose("chosen");
    expect(await mark(who.Sen!.api, b)).toBe("OK");
    expect((await seen(who.Sen!.api, b)).markers.fallback).toBe(true);
    await admin.attendance.markers.setChosen({ ...own, data: { sectionId: b, staffIds: [who.Rita!.staffId] } });
    expect(await mark(who.Rita!.api, b)).toBe("OK");
    expect(await mark(who.Sen!.api, b)).toMatch(/^FORBIDDEN: Rita Roy marks/);
    // She still teaches it, so she may look.
    expect(await seen(who.Sen!.api, b)).toMatchObject({ canMark: false, canView: true });
    // The list survives another choice, and counts for nothing under it.
    await choose("section_teachers");
    expect(await mark(who.Rita!.api, b)).toMatch(/^FORBIDDEN/);
    expect((await admin.attendance.markers.overview({ ...own, academicYearId: yearId, date: TODAY })).sections.find((s) => s.sectionId === b)!.chosen).toHaveLength(1);
    await admin.attendance.markers.setChosen({ ...own, data: { sectionId: b, staffIds: [] } });
  });

  it("the timetable: whoever has the first period that day, and the teachers where it has nobody", async () => {
    await choose("timetable");
    expect(await mark(who.Sen!.api, b)).toBe("OK"); // no timetable at all yet
    const day = { start: 480, rows: [40, 40].map((min) => ({ k: "P" as const, min })) };
    const timing = randomUUID();
    const setup = { timings: [{ id: timing, name: "Day", days: Array(7).fill(day) }], sectionTimings: { [a]: timing, [b]: timing }, exceptions: [], groups: [] };
    const cell = (period: number, staffId: string) => ({
      ownerId: b, weekday: weekdayOf(TODAY), period,
      lesson: { subjectId: maths, label: null, staffId, staff2Id: null, jointId: null },
    });
    const at = { ...own, academicYearId: yearId };
    const { revision } = await admin.timetable.save({ ...at, saveId: randomUUID(), baseRevision: 0, setup, cells: [cell(1, who.Rita!.staffId), cell(2, who.Sen!.staffId)] });
    await admin.timetable.publish({ ...at, revision, effectiveFrom: TODAY, endAssignmentIds: [] });
    await invalidateUserAuthCache(who.Rita!.userId);
    expect([...(await timetableService.firstTeachersOn(own, [a, b], TODAY))]).toEqual([[a, []], [b, [who.Rita!.staffId]]]);
    expect(await mark(who.Rita!.api, b)).toBe("OK");
    expect(await mark(who.Sen!.api, b)).toMatch(/^FORBIDDEN: Rita Roy marks/);
    // Yesterday ran before this timetable: its teachers, so a late correction still works.
    expect(await mark(who.Sen!.api, b, addDays(TODAY, -1))).toBe("OK");
    // Home calls it Rita's job today, not Sen's.
    const home = async (api: Caller) => (await api.home.attendanceToday({ ...own, academicYearId: yearId, date: TODAY })).sections.find((s) => s.sectionId === b);
    expect(await home(who.Rita!.api)).toMatchObject({ mine: true, canMark: true, markers: ["Rita Roy"], covered: false });
    expect(await home(who.Sen!.api)).toMatchObject({ mine: false, canMark: false });
    expect(await attendanceMarkersService.remindUsers(own, [b], TODAY, true)).toEqual(new Map([[b, [who.Rita!.userId]]]));
  });
});

describe("someone else, for some days", () => {
  it("opens the section for those days only, and only what marking needs", async () => {
    await choose("section_teachers");
    const args = { ...own, sectionId: a, date: TODAY };
    expect(await mark(who.Sen!.api, a)).toMatch(/^FORBIDDEN/);
    expect(await why(who.Sen!.api.attendance.roster(args))).toMatch(/^FORBIDDEN/);
    expect(await why(who.Sen!.api.attendance.dayPeriods(args))).toMatch(/^FORBIDDEN/);
    const cover = await principal.attendance.markers.giveCover({ ...own, data: { sectionId: a, staffId: who.Sen!.staffId, fromDate: TODAY, toDate: addDays(TODAY, 1) } });
    expect(await mark(who.Sen!.api, a)).toBe("OK");
    expect(await mark(who.Sen!.api, a, addDays(TODAY, 2))).toMatch(/^FORBIDDEN/);
    expect(await mark(who.Sen!.api, a, addDays(TODAY, -1))).toMatch(/^FORBIDDEN/);
    expect(await mark(who.Rita!.api, a)).toBe("OK"); // the usual teacher still may
    expect(await who.Sen!.api.attendance.roster(args)).toEqual([
      { enrollment: expect.objectContaining({ rollNumber: "1" }), student: { id: kid[a], firstName: "Asha", middleName: null, lastName: "Das" } },
    ]);
    expect(await who.Sen!.api.attendance.status(args)).toHaveLength(1);
    // A school that marks by period needs the section's periods too.
    expect(await who.Sen!.api.attendance.dayPeriods(args)).toEqual(expect.any(Array));
    expect(await seen(who.Sen!.api, a)).toMatchObject({ canMark: true, canView: false, coverUntil: addDays(TODAY, 1) });
    // Nothing else of the section opens.
    expect(await why(who.Sen!.api.attendance.statusHistory({ ...own, sectionId: a, fromDate: TODAY, toDate: TODAY }))).toMatch(/^FORBIDDEN/);
    expect(await why(who.Sen!.api.attendance.summary({ ...own, sectionId: a, academicYearId: yearId } as never))).toMatch(/^FORBIDDEN/);
    // Home lists it as today's job, and the reminder goes to the stand-in.
    expect((await who.Sen!.api.home.attendanceToday({ ...own, academicYearId: yearId, date: TODAY })).sections.find((s) => s.sectionId === a)).toMatchObject({ mine: true, covered: true });
    expect((await attendanceMarkersService.remindUsers(own, [a], TODAY, true)).get(a)).toEqual([who.Sen!.userId]);
    expect(await events("attendance.cover_given", who.Sen!.userId)).toHaveLength(1);

    // More days that touch make one row, not two.
    const more = await principal.attendance.markers.giveCover({ ...own, data: { sectionId: a, staffId: who.Sen!.staffId, fromDate: addDays(TODAY, 1), toDate: addDays(TODAY, 3) } });
    expect([more.fromDate, more.toDate]).toEqual([TODAY, addDays(TODAY, 3)]);
    expect(more.id).not.toBe(cover.id);
    await principal.attendance.markers.removeCover({ ...own, coverId: more.id });
    expect(await mark(who.Sen!.api, a)).toMatch(/^FORBIDDEN/);
    expect(await events("attendance.cover_removed", who.Sen!.userId)).toHaveLength(1);
  });

  it("refuses past days, days outside the session, and people who can't use it", async () => {
    const give = (staffId: string, fromDate: string, toDate: string) => why(principal.attendance.markers.giveCover({ ...own, data: { sectionId: a, staffId, fromDate, toDate } }));
    expect(await give(who.Sen!.staffId, addDays(TODAY, -1), TODAY)).toContain("today or a later day");
    expect(await give(who.Sen!.staffId, TODAY, addDays(TODAY, 300))).toContain("inside this session");
    expect(await give(who.Sen!.staffId, addDays(TODAY, 2), TODAY)).toMatch(/^BAD_REQUEST/);
    expect(await give(who.Nobody!.staffId, TODAY, TODAY)).toContain("has no classes yet");
    expect(await give(randomUUID(), TODAY, TODAY)).toMatch(/^NOT_FOUND/);
  });

  it("is the office's to give: a teacher can't, for any section", async () => {
    for (const api of [who.Rita!.api, who.Sen!.api]) {
      expect(await why(api.attendance.markers.giveCover({ ...own, data: { sectionId: a, staffId: who.Sen!.staffId, fromDate: TODAY, toDate: TODAY } }))).toMatch(/^FORBIDDEN/);
      expect(await why(api.attendance.markers.overview({ ...own, academicYearId: yearId, date: TODAY }))).toMatch(/^FORBIDDEN/);
    }
  });
});

describe("requests", () => {
  const ask = (api: Caller, sectionId: string, fromDate = TODAY, toDate = fromDate) =>
    api.attendance.markers.request({ ...own, data: { sectionId, fromDate, toDate, note: "Rita is away" } });

  it("asking gives nothing until the office says yes; one open request a section", async () => {
    const one = await ask(who.Sen!.api, a);
    const again = await ask(who.Sen!.api, a, TODAY, addDays(TODAY, 2));
    expect(again.id).toBe(one.id);
    expect(await mark(who.Sen!.api, a)).toMatch(/^FORBIDDEN/);
    expect((await seen(who.Sen!.api, a)).request).toMatchObject({ id: one.id, toDate: addDays(TODAY, 2), status: "requested" });
    expect(await why(ask(who.Rita!.api, a))).toContain("can already mark Class 6 A");
    expect((await principal.attendance.markers.overview({ ...own, academicYearId: yearId, date: TODAY })).requests).toMatchObject([{ id: one.id, staffName: "Sen Roy", note: "Rita is away" }]);
    // Nobody answers their own, and one answer is enough.
    expect(await why(who.Sen!.api.attendance.markers.decide({ ...own, requestId: one.id, allow: true }))).toMatch(/^FORBIDDEN/);
    const both = await Promise.all([true, true].map((allow) => why(principal.attendance.markers.decide({ ...own, requestId: one.id, allow }))));
    expect(both.sort()[1]).toBe("OK");
    expect(both.sort()[0]).toContain("already answered");
    expect(await mark(who.Sen!.api, a)).toBe("OK");
    expect((await seen(who.Sen!.api, a)).request).toBeNull();
    const [told] = await events("attendance.request_answered", who.Sen!.userId);
    expect(told!.params).toMatchObject({ answer: "approved", section: "Class 6 A" });
  });

  it("a no is shown to the asker, who can clear it or ask again; taking back works", async () => {
    // Sen has A up to the day after tomorrow by now; these are later days.
    const { id } = await ask(who.Sen!.api, a, addDays(TODAY, 5));
    await principal.attendance.markers.decide({ ...own, requestId: id, allow: false });
    expect((await seen(who.Sen!.api, a)).request).toMatchObject({ status: "declined" });
    const next = await ask(who.Sen!.api, a, addDays(TODAY, 5));
    expect(await who.Rita!.api.attendance.markers.cancelRequest({ ...own, requestId: next.id })).toEqual({ removed: false });
    expect(await who.Sen!.api.attendance.markers.cancelRequest({ ...own, requestId: next.id })).toEqual({ removed: true });
    expect((await seen(who.Sen!.api, a)).request).toBeNull();
  });

  it("days go when the session closes; the picked list and the marks stay", async () => {
    await admin.attendance.markers.setChosen({ ...own, data: { sectionId: b, staffIds: [who.Rita!.staffId] } });
    await clearMarkerDays(db, own.organizationId, yearId);
    const left = await db.select().from(attendanceMarkers).where(eq(attendanceMarkers.schoolId, own.schoolId));
    expect(left).toHaveLength(1);
    expect(await db.select().from(attendanceMarkers).where(and(eq(attendanceMarkers.schoolId, own.schoolId), isNull(attendanceMarkers.fromDate)))).toHaveLength(1);
    expect((await db.select().from(dailyAttendanceStatus).where(eq(dailyAttendanceStatus.sectionId, a))).length).toBeGreaterThan(0);
  });
});
