import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import type { StaffMarkInput } from "@repo/contracts";
import { db } from "@repo/db";
import { academicCalendar, academicYears, staff, staffAttendanceHistory } from "@repo/db/schema";
import { staffAttendanceService, staffCalendarService, staffLeaveService } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/**
 * STAFF ATTENDANCE (ADR-089) against real Postgres. The day arithmetic has its
 * own unit tests (staff-attendance-maths.test.ts); this is what only a database
 * shows: what is written, what is kept, who may do it, and two people saving
 * the same day.
 *
 * Its own org, and new schools per run.
 */
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}T06:00:00+05:30`));
const SIX = [false, true, true, true, true, true, true];

let scope: DataScope;
let otherScope: DataScope;
let office: string;
let second: string;
let teacher: string;
let typeId: Record<string, string> = {};
const ids: Record<string, string> = {};

async function addStaff(schoolId: string, name: string, over: Partial<typeof staff.$inferInsert> = {}) {
  const [row] = await db
    .insert(staff)
    .values({
      organizationId: scope.organizationId,
      schoolId,
      employeeCode: `ATT-${RUN}-${name}`,
      firstName: name,
      lastName: "Test",
      phone: String(RUN + Object.keys(ids).length).slice(-10),
      dateOfJoining: "2022-04-01",
      ...over,
    })
    .returning();
  ids[name] = row!.id;
}

const day = (date: string, s = scope) => staffAttendanceService.day(s, office, date);
const of = async (name: string, date: string) => {
  const person = (await day(date)).people.find((p) => p.staffId === ids[name]);
  if (!person) throw new Error(`${name} isn't on the list for ${date}`);
  return person;
};
const stateOf = async (name: string, date: string) => (await staffAttendanceService.cell(scope, office, ids[name]!, date)).state;
const save = async (date: string, marks: Record<string, StaffMarkInput>, over: { by?: string; replace?: boolean; seen?: string } = {}) => {
  const now = await day(date);
  return staffAttendanceService.saveDay(scope, over.by ?? office, {
    date,
    replace: over.replace ?? false,
    people: Object.entries(marks).map(([name, mark]) => ({
      staffId: ids[name]!,
      seen: over.seen ?? now.people.find((p) => p.staffId === ids[name])!.seen,
      mark,
    })),
  });
};
const leave = (name: string, type: string, from: string, to = from, over: { half?: "first" | "second"; leaveId?: string } = {}) => ({
  staffId: ids[name]!,
  typeId: typeId[type]!,
  from,
  to,
  half: over.half ?? null,
  ...(over.leaveId ? { leaveId: over.leaveId } : {}),
});
const record = (...args: Parameters<typeof leave>) => staffLeaveService.save(scope, office, leave(...args));
const preview = (...args: Parameters<typeof leave>) => staffLeaveService.preview(scope, office, leave(...args));
const left = async (name: string, type: string) => {
  const page = await staffLeaveService.page(scope, office, {});
  return page.balances.find((b) => b.staffId === ids[name] && b.typeId === typeId[type])!;
};
const leavesOf = async (name: string) => (await staffLeaveService.page(scope, office, {})).leaves.filter((l) => l.staffId === ids[name]);

beforeAll(async () => {
  const org = await findOrCreateOrganization("staff-attendance-itg", "Staff attendance ITG");
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `A${RUN}`, `Attendance ${RUN}`);
  const other = await findOrCreateSchool(org.id, `B${RUN}`, `Attendance second ${RUN}`);
  scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  otherScope = { ...scope, schoolId: other.id };
  office = (await findOrCreateUser("staff-att-office")).id;
  second = (await findOrCreateUser("staff-att-second")).id;
  teacher = (await findOrCreateUser("staff-att-teacher")).id;
  await findOrCreateAssignment({ userId: office, organizationId: org.id, roleType: "principal", scopeType: "school", scopeId: school.id });
  await findOrCreateAssignment({ userId: teacher, organizationId: org.id, roleType: "subject_teacher", scopeType: "school", scopeId: school.id });

  const [year] = await db
    .insert(academicYears)
    .values({ organizationId: org.id, schoolId: school.id, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true })
    .returning();
  await db.insert(academicCalendar).values(
    ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"].map((date) => ({
      organizationId: org.id,
      schoolId: school.id,
      academicYearId: year!.id,
      date,
      dayType: "holiday" as const,
      reason: "Diwali break",
    })),
  );

  for (const name of ["Ritika", "Arjun", "Farah", "Kavita"]) await addStaff(school.id, name, { teachesClasses: true });
  for (const name of ["Tapan", "Mina", "Bimal"]) await addStaff(school.id, name, { teachesClasses: false });
  await addStaff(school.id, "Imran", { teachesClasses: true, dateOfJoining: "2026-11-16" });
  await addStaff(school.id, "Gone", { teachesClasses: true, status: "resigned", dateOfLeaving: "2026-11-20" });
  await addStaff(school.id, "Held", { teachesClasses: false, status: "suspended" });
  await addStaff(other.id, "Elsewhere");

  vi.useFakeTimers({ toFake: ["Date"] });
  clock("2026-12-03");
  await staffCalendarService.start(scope, office, { startsOn: "2026-11-02", weeks: { teaching: SIX, office: SIX } });
  typeId = Object.fromEntries((await staffLeaveService.page(scope, office, {})).types.map((t) => [t.name, t.id]));
}, 120_000);

afterAll(() => {
  vi.useRealTimers();
});

describe("starting", () => {
  it("starts once, with five leave types and a blank past", async () => {
    await expect(staffCalendarService.start(scope, office, { startsOn: "2026-11-02", weeks: { teaching: SIX, office: SIX } })).rejects.toThrow(/already started/);
    expect(Object.keys(typeId).sort()).toEqual(["Casual", "Day off earned", "Maternity", "Sick", "Unpaid"]);
    const info = await staffAttendanceService.info(scope, office);
    expect(info.settings?.startsOn).toBe("2026-11-02");
    expect(info.unmarkedDays).toBe(21);
  });
  it("another branch isn't started, and says so", async () => {
    expect((await staffAttendanceService.info(otherScope, office)).settings).toBeNull();
    await expect(day("2026-12-03", otherScope)).rejects.toThrow(/isn't started/);
  });
});

describe("a day", () => {
  it("lists who worked here that day: not yet joined, left and suspended people aren't on it", async () => {
    const names = async (date: string) => (await day(date)).people.map((p) => p.name.split(" ")[0]);
    expect(await names("2026-11-05")).toEqual(["Arjun", "Bimal", "Farah", "Gone", "Kavita", "Mina", "Ritika", "Tapan"]);
    expect(await names("2026-12-03")).toEqual(["Arjun", "Bimal", "Farah", "Imran", "Kavita", "Mina", "Ritika", "Tapan"]);
  });

  it("saves the whole day, and saving it again writes nothing more", async () => {
    const marks = {
      Ritika: { kind: "present" },
      Arjun: { kind: "late", minutes: 15 },
      Farah: { kind: "leave", typeId: typeId.Casual! },
      Kavita: { kind: "half", typeId: typeId.Sick!, half: "second" },
      Tapan: { kind: "on_duty" },
      Mina: { kind: "absent" },
    } satisfies Record<string, StaffMarkInput>;
    expect(await save("2026-11-25", marks)).toEqual({ saved: 6, conflicts: [] });
    const states = Object.fromEntries((await day("2026-11-25")).people.map((p) => [p.name.split(" ")[0], p.state]));
    expect(states).toMatchObject({
      Ritika: { kind: "present" },
      Arjun: { kind: "late", minutes: 15 },
      Farah: { kind: "leave", paid: 1 },
      Kavita: { kind: "half", half: "second", days: 0.5, paid: 0.5 },
      Tapan: { kind: "on_duty" },
      Mina: { kind: "absent" },
      Bimal: { kind: "unmarked" },
    });
    const rows = () => db.$count(staffAttendanceHistory, eq(staffAttendanceHistory.schoolId, scope.schoolId!));
    const before = await rows();
    await save("2026-11-25", marks);
    expect(await rows()).toBe(before);
    expect(await leavesOf("Farah")).toHaveLength(1);
  });

  it("a correction keeps what was there before, and names who made it (A9)", async () => {
    await save("2026-11-25", { Mina: { kind: "present" } }, { by: second });
    const cell = await staffAttendanceService.cell(scope, office, ids.Mina!, "2026-11-25");
    expect(cell.history.map((h) => [h.entry.kind === "mark" && h.entry.status, h.self])).toEqual([["present", false], ["absent", false]]);
    expect(cell.history[0]!.by).not.toBe(cell.history[1]!.by);
  });

  it("two people saving the same day: nothing is saved until the second one has seen it (A10)", async () => {
    const stale = (await of("Bimal", "2026-11-26")).seen;
    await save("2026-11-26", { Bimal: { kind: "absent" } }, { by: second });
    const result = await save("2026-11-26", { Bimal: { kind: "present" }, Ritika: { kind: "present" } }, { seen: stale });
    expect(result).toMatchObject({ saved: 0, conflicts: [{ staffId: ids.Bimal, state: { kind: "absent" } }] });
    expect((await of("Ritika", "2026-11-26")).state.kind).toBe("unmarked");
    await save("2026-11-26", { Bimal: { kind: "present" }, Ritika: { kind: "present" } }, { seen: stale, replace: true });
    expect((await of("Bimal", "2026-11-26")).state.kind).toBe("present");
  });

  it("two saves at the same moment: one wins, the other is told", async () => {
    const seen = (await of("Tapan", "2026-11-27")).seen;
    const one = (kind: "present" | "absent", by: string) =>
      staffAttendanceService.saveDay(scope, by, { date: "2026-11-27", replace: false, people: [{ staffId: ids.Tapan!, seen, mark: { kind } }] });
    const results = await Promise.all([one("present", office), one("absent", second)]);
    expect(results.map((r) => r.conflicts.length).sort()).toEqual([0, 1]);
  });

  it("refuses what can't be true", async () => {
    await expect(save("2026-12-04", { Ritika: { kind: "present" } })).rejects.toThrow(/hasn't come yet/);
    await expect(save("2026-11-10", { Ritika: { kind: "present" } })).rejects.toThrow(/a day off for Ritika/);
    await expect(save("2026-11-25", { Ritika: { kind: "worked_off", choice: "pay" } })).rejects.toThrow(/a working day for Ritika/);
    await expect(save("2026-11-25", { Ritika: { kind: "leave", typeId: typeId.Maternity! } })).rejects.toThrow(/on the Leave page/);
    await expect(
      staffAttendanceService.saveDay(scope, office, { date: "2026-11-25", replace: true, people: [{ staffId: ids.Elsewhere!, seen: "", mark: { kind: "present" } }] }),
    ).rejects.toThrow(/isn't on this branch's staff/);
    await expect(
      staffAttendanceService.saveDay(scope, office, { date: "2026-11-05", replace: true, people: [{ staffId: ids.Imran!, seen: "", mark: { kind: "absent" } }] }),
    ).rejects.toThrow(/wasn't working here/);
  });

  it("work on a day off can give a day off back, and taking it back takes that too (A7)", async () => {
    await save("2026-11-15", { Bimal: { kind: "worked_off", choice: "off" } });
    expect((await left("Bimal", "Day off earned")).left).toBe(1);
    await save("2026-11-15", { Bimal: { kind: "clear" } });
    expect((await stateOf("Bimal", "2026-11-15")).kind).toBe("off");
    expect((await left("Bimal", "Day off earned")).left).toBe(0);
  });
});

it("catching up marks only who has no mark, and never a day off", async () => {
  const dates = ["2026-11-25", "2026-11-28", "2026-11-29"];
  const before = (await day("2026-11-25")).people.filter((p) => p.state.kind === "unmarked").length;
  // The 25th has some marks already, the 28th has none, the 29th is a Sunday.
  expect(await staffAttendanceService.fillDays(scope, office, dates)).toEqual({ marks: before + 8 });
  expect((await stateOf("Arjun", "2026-11-25")).kind).toBe("late");
  expect((await stateOf("Farah", "2026-11-25")).kind).toBe("leave");
  expect((await stateOf("Bimal", "2026-11-29")).kind).toBe("off");
  expect(await staffAttendanceService.fillDays(scope, office, dates)).toEqual({ marks: 0 });
});

describe("leave", () => {
  it("shows the paid and unpaid split before saving, and saves the same (L2, G5)", async () => {
    await staffLeaveService.saveBalances(scope, office, { year: 2026, rows: [{ staffId: ids.Arjun!, typeId: typeId.Casual!, takenBefore: 8 }] });
    const look = await preview("Arjun", "Casual", "2026-12-07", "2026-12-10");
    expect(look).toMatchObject({ problem: null, paid: 2, unpaid: 2, leftAfter: 0 });
    expect(look.days.map((d) => d.paid)).toEqual([1, 1, 0, 0]);
    expect(await record("Arjun", "Casual", "2026-12-07", "2026-12-10")).toEqual({ paid: 2, unpaid: 2 });
    expect(await left("Arjun", "Casual")).toEqual({ staffId: ids.Arjun, typeId: typeId.Casual, total: 10, used: 10, left: 0, unpaid: 2 });
  });

  it("names the leave it runs into, and a change of that leave isn't a clash with itself (L7)", async () => {
    const [first] = await leavesOf("Arjun");
    const clash = await preview("Arjun", "Sick", "2026-12-09", "2026-12-12");
    expect(clash.problem).toMatch(/already has casual leave/);
    expect(clash.clashId).toBe(first!.id);
    await record("Arjun", "Casual", "2026-12-07", "2026-12-08", { leaveId: first!.id });
    expect((await leavesOf("Arjun")).map((l) => [l.from, l.to, l.unpaid])).toEqual([["2026-12-07", "2026-12-08", 0]]);
    await staffLeaveService.cancel(scope, office, (await leavesOf("Arjun"))[0]!.id);
    expect(await leavesOf("Arjun")).toHaveLength(0);
  });

  it("recorded after the days: absent becomes leave (L10)", async () => {
    await save("2026-11-18", { Ritika: { kind: "absent" } });
    expect(await preview("Ritika", "Sick", "2026-11-17", "2026-11-18")).toMatchObject({ replacesAbsent: 1, replacesPresent: 0, paid: 2 });
    await record("Ritika", "Sick", "2026-11-17", "2026-11-18");
    expect((await stateOf("Ritika", "2026-11-18")).kind).toBe("leave");
  });

  it("came to work in the middle of a leave: that day comes back, the rest stays (A4)", async () => {
    await record("Farah", "Sick", "2026-11-16", "2026-11-19");
    await save("2026-11-18", { Farah: { kind: "present" } });
    expect((await left("Farah", "Sick")).left).toBe(5);
    await save("2026-11-17", { Farah: { kind: "leave", typeId: typeId.Casual! } });
    const mine = (await leavesOf("Farah")).filter((l) => l.from < "2026-11-20").map((l) => [l.from, l.to]).sort();
    expect(mine).toEqual([["2026-11-16", "2026-11-16"], ["2026-11-17", "2026-11-17"], ["2026-11-18", "2026-11-19"]]);
    expect(await Promise.all(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"].map(async (d) => (await stateOf("Farah", d)).kind))).toEqual(["leave", "leave", "present", "leave"]);
  });

  it("maternity counts every day; other leave skips days off unless the school counts those inside (L3, L9)", async () => {
    expect((await preview("Kavita", "Maternity", "2026-12-12", "2026-12-14")).days).toHaveLength(3);
    expect((await preview("Kavita", "Casual", "2026-12-12", "2026-12-14")).days).toHaveLength(2);
    await staffCalendarService.updateSettings(scope, { countDaysOffInLeave: true });
    expect((await preview("Kavita", "Casual", "2026-12-12", "2026-12-14")).days).toHaveLength(3);
    await staffCalendarService.updateSettings(scope, { countDaysOffInLeave: false });
  });

  it("someone who joined part-way has fewer days (L6)", async () => {
    expect((await left("Imran", "Casual")).total).toBe(4);
    await staffLeaveService.saveBalances(scope, office, { year: 2026, rows: [{ staffId: ids.Imran!, typeId: typeId.Casual!, takenBefore: 0, allowance: 6 }] });
    expect((await left("Imran", "Casual")).total).toBe(6);
  });

  it("refuses leave that isn't needed or isn't possible", async () => {
    expect((await preview("Kavita", "Casual", "2026-11-10", "2026-11-11")).problem).toMatch(/all days off/);
    expect((await preview("Imran", "Casual", "2026-11-05")).problem).toMatch(/wasn't working here/);
    expect((await preview("Kavita", "Casual", "2026-10-05")).problem).toMatch(/starts on/);
    await expect(record("Kavita", "Casual", "2026-12-12", "2026-12-11")).rejects.toThrow(/before the first day/);
    await expect(record("Elsewhere", "Casual", "2026-12-12")).rejects.toThrow(/not found/i);
  });
});

describe("the staff calendar", () => {
  it("office comes in during the break, except on the Sunday; teachers stay off", async () => {
    const dates = { from: "2026-11-12", to: "2026-11-15" };
    expect(await staffCalendarService.preview(scope, office, { ...dates, groups: { teaching: false, office: true } })).toEqual({ marksHidden: 0, leaveBack: 0, toMark: 9 });
    expect(await staffCalendarService.setDays(scope, office, { ...dates, groups: { teaching: false, office: true } })).toEqual({ changed: 3 });
    const cal = await staffCalendarService.month(scope, "2026-11");
    const row = (d: string) => cal.days.find((x) => x.date === d)!;
    expect(row("2026-11-12")).toMatchObject({ students: "off", name: "Diwali break", groups: { teaching: { in: false }, office: { in: true, why: "change" } } });
    expect(row("2026-11-15").groups.office).toEqual({ in: false, why: "group_week" });
    expect((await stateOf("Bimal", "2026-11-12")).kind).toBe("unmarked");
  });

  it("closing a marked day hides its marks and gives leave back; opening it again brings them back (C8, C9)", async () => {
    const before = (await left("Farah", "Casual")).left!;
    const closed = { from: "2026-11-25", to: "2026-11-25", groups: { teaching: false, office: false } };
    // Marked: everyone but Farah and Kavita. On leave: Farah one day, Kavita half.
    expect(await staffCalendarService.preview(scope, office, closed)).toEqual({ marksHidden: 6, leaveBack: 1.5, toMark: 0 });
    await staffCalendarService.setDays(scope, office, { ...closed, name: "Rain holiday" });
    expect((await stateOf("Arjun", "2026-11-25")).kind).toBe("off");
    expect((await left("Farah", "Casual")).left).toBe(before + 1);
    await staffCalendarService.clearDays(scope, { from: closed.from, to: closed.to });
    expect(await stateOf("Arjun", "2026-11-25")).toEqual({ kind: "late", minutes: 15 });
    expect((await left("Farah", "Casual")).left).toBe(before);
  });

  it("says when there is nothing to change, and leaves the school calendar alone", async () => {
    await expect(staffCalendarService.setDays(scope, office, { from: "2026-12-01", to: "2026-12-01", groups: { teaching: true, office: true } })).rejects.toThrow(/nothing to change/);
    const [row] = await db.select().from(academicCalendar).where(and(eq(academicCalendar.schoolId, scope.schoolId!), eq(academicCalendar.date, "2026-11-12")));
    expect(row?.dayType).toBe("holiday");
  });

  it("a new working week counts from today; the days before keep the old one", async () => {
    await staffCalendarService.setGroupWeek(scope, office, "office", [false, true, true, true, true, true, false]);
    expect((await stateOf("Bimal", "2026-11-21")).kind).toBe("unmarked");
    expect((await stateOf("Bimal", "2026-12-05")).kind).toBe("off");
    await staffCalendarService.setProfile(scope, office, { staffId: ids.Bimal!, weekdays: [true, true, true, false, true, true, true] });
    expect((await stateOf("Bimal", "2026-12-06")).kind).toBe("future");
    const page = await staffCalendarService.settings(scope, office);
    expect(page.weeks.office[6]).toBe(false);
    expect(page.people.find((p) => p.staffId === ids.Bimal)?.week?.[3]).toBe(false);
  });
});

describe("the register and settings", () => {
  it("adds up, and includes the person who left", async () => {
    const reg = await staffAttendanceService.register(scope, office, "2026-11");
    const row = (name: string) => reg.rows.find((r) => r.person.staffId === ids[name])!;
    // Present on the 25th, 26th and 28th, two days sick.
    expect(row("Ritika").totals).toMatchObject({ worked: 3, leave: 2, unpaid: 0 });
    expect(row("Gone").states[20]).toEqual({ kind: "out" });
    expect(reg.off.teaching.filter((x) => !x)).toHaveLength(19);
    expect(reg.off.office.filter((x) => !x)).toHaveLength(22);
  });

  it("attendance can start earlier, never after a marked day", async () => {
    await expect(staffCalendarService.updateSettings(scope, { startsOn: "2026-11-30" })).rejects.toThrow(/only move earlier/);
    await staffCalendarService.updateSettings(scope, { startsOn: "2026-10-26" });
    expect((await staffCalendarService.settings(scope, office)).startsOn).toBe("2026-10-26");
  });

  it("leave types: no two alike, the needed ones stay, one in use ahead stays", async () => {
    const type = { paid: true, daysPerYear: 3, halfDays: true, everyDay: false, carryLimit: 0 };
    await expect(staffCalendarService.saveType(scope, { ...type, name: "casual" })).rejects.toThrow(/already a leave type/);
    await staffCalendarService.saveType(scope, { ...type, name: "Festival" });
    const page = await staffLeaveService.page(scope, office, {});
    const festival = page.types.find((t) => t.name === "Festival")!;
    typeId.Festival = festival.id;
    await record("Kavita", "Festival", "2026-12-24");
    await expect(staffCalendarService.archiveType(scope, festival.id)).rejects.toThrow(/planned/);
    await expect(staffCalendarService.archiveType(scope, typeId.Unpaid!)).rejects.toThrow(/needed/);
  });
});

describe("who may", () => {
  const call = async (userId: string) => {
    await invalidateUserAuthCache(userId);
    return appRouter.createCaller({ session: { user: { id: userId } } } as never);
  };
  it("the principal can; a teacher can't see anyone's attendance or leave", async () => {
    const at = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    expect((await (await call(office)).staffAttendance.info(at)).settings).not.toBeNull();
    const api = await call(teacher);
    await expect(api.staffAttendance.register({ ...at, month: "2026-11" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.staffAttendance.leave.page(at)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect((await call(office)).staffAttendance.info({ ...at, schoolId: otherScope.schoolId! })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("a class-scoped grant opens nothing", async () => {
    await expect(staffAttendanceService.day({ ...scope, classId: ids.Ritika! }, office, "2026-12-03")).rejects.toThrow(/Pick a branch/);
  });
});
