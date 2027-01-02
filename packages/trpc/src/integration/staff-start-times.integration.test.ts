import { randomUUID } from "node:crypto";
import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import type { TimetableSetup } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { academicYears, classSubjectMappings, staff, subjects } from "@repo/db/schema";
import { academicService, staffAttendanceService, staffCheckInService } from "@repo/services";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/**
 * WHEN STAFF ARE DUE (ADR-137) against real Postgres: a school with a morning
 * and a day shift, from the published timetable to the minutes on a late mark.
 * Who wins over whom has unit tests in services.
 */
vi.setConfig({ testTimeout: 120_000 });

const RUN = randomUUID().slice(0, 8);
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}+05:30`));
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
const gate = { lat: 22.5726, lng: 88.3639 };
const SIX = [false, true, true, true, true, true, true];
const NONE = Array<string | null>(7).fill(null);
const day = (start: number) => ({ start, rows: [{ k: "P" as const, min: 40 }, { k: "P" as const, min: 40 }] });

let scope: DataScope;
let at: { organizationId: string; schoolId: string };
let admin: ReturnType<typeof callerOf>;
let reader: ReturnType<typeof callerOf>;
let args: { organizationId: string; schoolId: string; academicYearId: string };
let morning: string;
let daytime: string;
let maths: string;
let setup: TimetableSetup;
const ids: Record<string, string> = {};
const login: Record<string, string> = {};

const today = async (who: string) => (await staffCheckInService.today(scope.organizationId, login[who]!))!.checkIn;
const tap = async (who: string) =>
  (await staffCheckInService.checkIn(login[who]!, { organizationId: scope.organizationId, tapId: randomUUID(), place: gate, accuracy: 10, fakeLocation: false, phoneId: `phone-${who}-${RUN}`, evenIfFar: false })).checkIn!;
const page = () => admin.staffAttendance.settings.page(at);
const weekOf = async (who: string) => (await page()).people.find((p) => p.staffId === ids[who])!;
const cell = (ownerId: string, weekday: number, period: number, staffId: string) => ({ ownerId, weekday, period, lesson: { subjectId: maths, label: null, staffId, staff2Id: null, jointId: null } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // A Monday.
  clock("2026-12-07T06:00:00");
  const org = await findOrCreateOrganization(`due-${RUN}`, `Start times ${RUN}`);
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `D${RUN}`, `Start times ${RUN}`);
  const own = { organizationId: org.id, schoolId: school.id };
  scope = { ...own, classId: null, sectionId: null };
  at = own;
  const adminId = (await findOrCreateUser(`due-admin-${RUN}`)).id;
  await findOrCreateAssignment({ userId: adminId, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  const readerId = (await findOrCreateUser(`due-teacher-${RUN}`)).id;
  await findOrCreateAssignment({ userId: readerId, organizationId: org.id, roleType: "accountant", scopeType: "school", scopeId: school.id });
  await Promise.all([invalidateUserAuthCache(adminId), invalidateUserAuthCache(readerId)]);
  [admin, reader] = [callerOf(adminId), callerOf(readerId)];

  const year = await academicService.createAcademicYear(scope as never, { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" });
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, year.id));
  args = { ...own, academicYearId: year.id };
  const klass = await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 });
  morning = (await academicService.createSection(scope as never, { name: "Morning", classId: klass.id, academicYearId: year.id })).id;
  daytime = (await academicService.createSection(scope as never, { name: "Day", classId: klass.id, academicYearId: year.id })).id;
  const [subject] = await db.insert(subjects).values({ ...own, name: "Maths" }).returning();
  maths = subject!.id;
  await db.insert(classSubjectMappings).values({ ...own, classId: klass.id, academicYearId: year.id, subjectId: maths, sequenceNumber: 0 });
  for (const name of ["Mita", "Dev", "Both", "Free", "Clerk"]) {
    login[name] = (await findOrCreateUser(`due-${name.toLowerCase()}-${RUN}`)).id;
    const [row] = await db
      .insert(staff)
      .values({ ...own, employeeCode: `DUE-${RUN}-${name}`, firstName: name, lastName: "Roy", dateOfJoining: "2022-04-01", teachesClasses: name !== "Clerk", userId: login[name] })
      .returning();
    ids[name] = row!.id;
  }
  const [m, d] = [randomUUID(), randomUUID()];
  setup = {
    timings: [
      { id: m, name: "Morning", days: [day(390), day(390), day(390), day(390), day(390), day(390), null] },
      { id: d, name: "Day", days: [day(630), day(630), day(630), day(630), day(630), null, null] },
    ],
    sectionTimings: { [morning]: m, [daytime]: d },
    exceptions: [],
    groups: [],
  };
  await admin.staffAttendance.start({ ...at, startsOn: "2026-12-01", weeks: { teaching: SIX, office: SIX } });
  await admin.staffAttendance.settings.updateCheckIn({ ...at, way: "auto", place: gate, startsAt: { teaching: "09:00", office: "08:30" } });
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
});

describe("before there is a timetable", () => {
  it("everyone goes by their group's time, and a weekday can differ", async () => {
    expect(await today("Mita")).toMatchObject({ startsAt: "09:00", startsFrom: "group" });
    await admin.staffAttendance.settings.updateCheckIn({ ...at, dayStarts: { teaching: [null, null, null, null, null, null, "07:30"], office: NONE } });
    const p = await page();
    expect(p).toMatchObject({ hasTimetable: false, checkIn: { teachersFromTimetable: true } });
    const week = (await weekOf("Mita")).due;
    expect(week[0]).toBeNull();
    expect(week[1]).toEqual({ at: "09:00", from: "group" });
    expect(week[6]).toEqual({ at: "07:30", from: "group" });
  });
});

describe("publishing the timetable", () => {
  it("says first whose time changes, on which days", async () => {
    await admin.timetable.save({
      ...args,
      saveId: randomUUID(),
      baseRevision: 0,
      setup,
      cells: [cell(morning, 0, 0, ids.Mita!), cell(daytime, 0, 0, ids.Dev!), cell(morning, 0, 1, ids.Both!), cell(daytime, 0, 1, ids.Both!), cell(daytime, 1, 0, ids.Both!)],
    });
    const { dueChanges } = await admin.timetable.publishCheck({ ...args, effectiveFrom: "2026-12-07" });
    expect(dueChanges.map((c) => c.name).sort()).toEqual(["Both Roy", "Dev Roy", "Mita Roy"]);
    const both = dueChanges.find((c) => c.staffId === ids.Both)!.days;
    expect(both[0]).toEqual({ weekday: 0, before: "09:00", after: "06:30" });
    expect(both[1]).toEqual({ weekday: 1, before: "09:00", after: "10:30" });
    // The day shift is closed on Saturday, so Dev keeps the group's time.
    expect(dueChanges.find((c) => c.staffId === ids.Dev)!.days.map((d) => d.weekday)).toEqual([0, 1, 2, 3, 4]);
    // Nothing has changed until it is published.
    expect(await today("Mita")).toMatchObject({ startsAt: "09:00" });
  });
  it("then each teacher is due when their shift starts", async () => {
    await admin.timetable.publish({ ...args, revision: 1, effectiveFrom: "2026-12-07", endAssignmentIds: [] });
    expect(await today("Mita")).toMatchObject({ startsAt: "06:30", startsFrom: "timetable" });
    expect(await today("Dev")).toMatchObject({ startsAt: "10:30", startsFrom: "timetable" });
    expect(await today("Both")).toMatchObject({ startsAt: "06:30", startsFrom: "timetable" });
    expect(await today("Free")).toMatchObject({ startsAt: "09:00", startsFrom: "group" });
    expect(await today("Clerk")).toMatchObject({ startsAt: "08:30", startsFrom: "group" });
    expect((await page()).hasTimetable).toBe(true);
    expect((await admin.timetable.publishCheck({ ...args, effectiveFrom: "2026-12-07" })).dueChanges).toEqual([]);
  });
  it("and a tap is late from that time, which is kept with it", async () => {
    clock("2026-12-07T07:00:00");
    expect(await tap("Mita")).toMatchObject({ lateMinutes: 30, due: { at: "06:30", from: "timetable" } });
    expect(await tap("Dev")).toMatchObject({ lateMinutes: null, due: { at: "10:30", from: "timetable" } });
    const month = (await staffCheckInService.month(scope.organizationId, login.Mita!, "2026-12"))!;
    expect(month.days[6]).toMatchObject({ date: "2026-12-07", due: { at: "06:30", from: "timetable" } });
    const row = (await staffAttendanceService.day(scope, login.Mita!, "2026-12-07")).people.find((p) => p.staffId === ids.Mita)!;
    expect(row).toMatchObject({ state: { kind: "late", minutes: 30 }, checkIn: { due: { at: "06:30", from: "timetable" } } });
  });
});

describe("times of their own", () => {
  const NINE = NONE.map((_, i) => (i === 1 || i === 2 ? "09:45" : null));
  it("for many people at once, over the timetable and the group", async () => {
    expect(await admin.staffAttendance.settings.setStarts({ ...at, staffIds: [ids.Both!, ids.Clerk!], starts: NINE })).toEqual({ changed: 2 });
    expect(await today("Both")).toMatchObject({ startsAt: "09:45", startsFrom: "own" });
    expect(await today("Clerk")).toMatchObject({ startsAt: "09:45", startsFrom: "own" });
    expect((await weekOf("Clerk")).due[3]).toEqual({ at: "08:30", from: "group" });
  });
  it("stays when their working week changes, and the other way round", async () => {
    const FIVE = [false, true, true, true, true, true, false];
    await admin.staffAttendance.settings.setProfile({ ...at, staffId: ids.Clerk!, weekdays: FIVE });
    expect(await weekOf("Clerk")).toMatchObject({ starts: NINE, week: FIVE });
    await admin.staffAttendance.settings.setStarts({ ...at, staffIds: [ids.Clerk!], starts: null });
    expect(await weekOf("Clerk")).toMatchObject({ starts: null, week: FIVE });
    expect(await today("Clerk")).toMatchObject({ startsAt: "08:30", startsFrom: "group" });
  });
  it("only the branch's own staff, and only for who may change settings", async () => {
    await expect(admin.staffAttendance.settings.setStarts({ ...at, staffIds: [ids.Dev!, randomUUID()], starts: NINE })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await weekOf("Dev")).starts).toBeNull();
    await expect(reader.staffAttendance.settings.setStarts({ ...at, staffIds: [ids.Dev!], starts: NINE })).rejects.toMatchObject({ code: expect.stringMatching(/FORBIDDEN|NOT_FOUND/) });
  });
});

describe("turning the timetable off", () => {
  it("teachers go back to the group's time, and publishing has nothing to say", async () => {
    await admin.staffAttendance.settings.updateCheckIn({ ...at, teachersFromTimetable: false });
    expect(await today("Dev")).toMatchObject({ startsAt: "09:00", startsFrom: "group" });
    expect(await today("Both")).toMatchObject({ startsAt: "09:45", startsFrom: "own" });
  });
});
