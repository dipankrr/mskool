import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { staff, staffAttendanceMarks } from "@repo/db/schema";
import { staffAttendanceService, staffCalendarService, staffCheckInService, staffLeaveService } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/**
 * CHECKING IN ON A PHONE (ADR-090) against real Postgres: what counts by
 * itself, what waits, who answers it, and that a person only ever reaches
 * their own record. Distances and lateness have unit tests of their own.
 */
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const SIX = [false, true, true, true, true, true, true];
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}+05:30`));
const gate = { lat: 22.5726, lng: 88.3639 };
/** About 640 m north. */
const ground = { lat: gate.lat + 0.00576, lng: gate.lng };

let scope: DataScope;
let office: string;
let outsider: string;
let casual: string;
const ids: Record<string, string> = {};
const login: Record<string, string> = {};

const send = (who: string, over: Partial<Parameters<typeof staffCheckInService.checkIn>[1]> = {}) =>
  staffCheckInService.checkIn(login[who]!, {
    organizationId: scope.organizationId,
    tapId: randomUUID(),
    place: gate,
    accuracy: 12,
    fakeLocation: false,
    phoneId: `phone-of-${who}-${RUN}`,
    phoneName: "Redmi 9",
    evenIfFar: true,
    ...over,
  });
const tap = async (...args: Parameters<typeof send>) => (await send(...args)).checkIn!;
const on = async (who: string, date: string) => (await staffAttendanceService.day(scope, office, date)).people.find((p) => p.staffId === ids[who])!;
const today = (who: string) => staffCheckInService.today(scope.organizationId, login[who]!);

beforeAll(async () => {
  const org = await findOrCreateOrganization("staff-check-in-itg", "Staff check-in ITG");
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `C${RUN}`, `Check-in ${RUN}`);
  scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  office = (await findOrCreateUser("check-in-office")).id;
  outsider = (await findOrCreateUser("check-in-outsider")).id;
  await findOrCreateAssignment({ userId: office, organizationId: org.id, roleType: "principal", scopeType: "school", scopeId: school.id });
  for (const [i, name] of ["Ritika", "Kavita", "Imran", "Neha", "Bimal", "Farah"].entries()) {
    // New logins each run: one login has one staff record per organisation.
    login[name] = (await findOrCreateUser(`check-in-${name.toLowerCase()}-${RUN}`)).id;
    const [row] = await db
      .insert(staff)
      .values({ ...scopeIds(), employeeCode: `CHK-${RUN}-${name}`, firstName: name, lastName: "Test", phone: String(RUN + i).slice(-10), dateOfJoining: "2022-04-01", teachesClasses: name !== "Bimal", userId: login[name] })
      .returning();
    ids[name] = row!.id;
  }
  vi.useFakeTimers({ toFake: ["Date"] });
  clock("2026-12-03T08:41:00");
  await staffCalendarService.start(scope, office, { startsOn: "2026-11-30", weeks: { teaching: SIX, office: SIX } });
  casual = (await staffLeaveService.page(scope, office, {})).types.find((t) => t.name === "Casual")!.id;
}, 120_000);

const scopeIds = () => ({ organizationId: scope.organizationId, schoolId: scope.schoolId! });
afterAll(() => {
  vi.useRealTimers();
});

describe("turning it on", () => {
  it("off at first, and needs to know where the school is (K1)", async () => {
    expect((await today("Ritika"))!.checkIn).toBeNull();
    await expect(tap("Ritika")).rejects.toThrow(/marks attendance itself/);
    await expect(staffCheckInService.updateSettings(scope, { way: "auto" })).rejects.toThrow(/where the school is/);
    await staffCheckInService.updateSettings(scope, { way: "auto", place: gate, startsAt: { teaching: "09:00", office: "08:00" } });
    expect((await today("Ritika"))!.checkIn).toEqual({ way: "auto", startsAt: "09:00", startsFrom: "group", spareMinutes: 10 });
    expect((await staffAttendanceService.info(scope, office)).checkInWay).toBe("auto");
  });
  it("days before it was turned on stay the office's", async () => {
    expect((await staffAttendanceService.day(scope, office, "2026-12-02")).checkIn).toBeNull();
    expect((await staffAttendanceService.day(scope, office, "2026-12-03")).checkIn).toEqual({ way: "auto" });
  });
});

describe("counts by itself", () => {
  it("present at once, and twice is once (K2)", async () => {
    const tapId = randomUUID();
    const first = await tap("Ritika", { tapId });
    expect(first).toMatchObject({ state: "counted", distance: 0, reasons: [], lateMinutes: null });
    expect((await tap("Ritika", { tapId })).id).toBe(first.id);
    expect((await tap("Ritika")).id).toBe(first.id);
    expect((await on("Ritika", "2026-12-03")).state.kind).toBe("present");
    expect((await today("Ritika"))!.latest).toMatchObject({ state: "counted" });
  });
  it("late from its own group's start (K10)", async () => {
    clock("2026-12-03T08:55:00");
    expect(await tap("Bimal")).toMatchObject({ state: "counted", lateMinutes: 55 });
    expect((await on("Bimal", "2026-12-03")).state).toMatchObject({ kind: "late", minutes: 55 });
  });
  it("too far asks first, and saves nothing until they say so (K4)", async () => {
    const asked = await send("Imran", { place: ground, evenIfFar: false });
    expect(asked.checkIn).toBeNull();
    expect(asked.distance).toBeGreaterThan(600);
    expect((await today("Imran"))!.latest).toBeNull();
  });
  it("too far, or another person's phone, waits and counts for nothing (K4 to K6)", async () => {
    expect(await tap("Imran", { place: ground, note: "At the sports ground" })).toMatchObject({ state: "waiting", reasons: ["far"], note: "At the sports ground" });
    expect(await tap("Neha", { phoneId: `phone-of-Ritika-${RUN}` })).toMatchObject({ state: "waiting", reasons: ["shared_phone"] });
    const row = await on("Neha", "2026-12-03");
    expect(row.state.kind).toBe("unmarked");
    expect(row.checkIn!.phoneOwner).toBe("Ritika Test");
    expect((await staffAttendanceService.info(scope, office)).toCheck).toBe(2);
  });
  it("a phone that doesn't know where it is sends nothing (K9)", async () => {
    await expect(tap("Kavita", { accuracy: 900 })).rejects.toThrow(/isn't sure where it is/);
    expect((await today("Kavita"))!.latest).toBeNull();
  });
  it("the office's mark stays, with the time beside it (K12)", async () => {
    const row = await on("Kavita", "2026-12-03");
    await staffAttendanceService.saveDay(scope, office, { date: "2026-12-03", replace: false, people: [{ staffId: ids.Kavita!, seen: row.seen, mark: { kind: "on_duty" } }] });
    expect((await tap("Kavita")).state).toBe("noted");
    expect((await on("Kavita", "2026-12-03")).state.kind).toBe("on_duty");
  });
});

describe("the office answers", () => {
  it("no, with a reason; they can try again (K14)", async () => {
    const asked = (await on("Neha", "2026-12-03")).checkIn!;
    await staffCheckInService.refuse(scope, office, { id: asked.id, reason: "Use your own phone" });
    expect((await today("Neha"))!).toMatchObject({ state: { kind: "unmarked" }, latest: { state: "refused", refusal: "Use your own phone" } });
    await expect(staffCheckInService.refuse(scope, office, { id: asked.id, reason: "Again" })).rejects.toThrow(/already answered/);
    expect((await tap("Neha")).state).toBe("counted");
  });
  it("yes makes it an ordinary mark", async () => {
    const asked = (await on("Imran", "2026-12-03")).checkIn!;
    await staffCheckInService.approve(scope, office, { ids: [asked.id] });
    expect((await on("Imran", "2026-12-03")).state.kind).toBe("present");
    await expect(staffCheckInService.approve(scope, office, { ids: [asked.id] })).rejects.toThrow(/already answered/);
  });
  it("marking someone by hand answers their check-in too", async () => {
    clock("2026-12-04T08:40:00");
    await tap("Imran", { place: ground });
    const row = await on("Imran", "2026-12-04");
    await staffAttendanceService.saveDay(scope, office, { date: "2026-12-04", replace: false, people: [{ staffId: ids.Imran!, seen: row.seen, mark: { kind: "absent" } }] });
    expect((await on("Imran", "2026-12-04")).checkIn!.state).toBe("noted");
  });
  it("changing how near counts from the next tap, and leaves the ones already sent (K4)", async () => {
    const away = { place: ground, evenIfFar: false };
    expect((await send("Farah", away)).checkIn).toBeNull();
    await staffCheckInService.updateSettings(scope, { radius: 1000 });
    expect((await staffCalendarService.settings(scope, office)).checkIn).toMatchObject({ radius: 1000, way: "auto", place: gate });
    expect(await tap("Farah", away)).toMatchObject({ state: "counted", reasons: [] });
    await staffCheckInService.updateSettings(scope, { radius: 100 });
    expect((await send("Kavita", away)).checkIn).toBeNull();
    expect((await on("Farah", "2026-12-04")).checkIn!.state).toBe("counted");
    await staffCheckInService.updateSettings(scope, { radius: 150 });
  });
  it("a new phone waits once, then is theirs (K6)", async () => {
    const asked = await tap("Ritika", { phoneId: `ritika-new-phone-${RUN}` });
    expect(asked.reasons).toEqual(["new_phone"]);
    await staffCheckInService.approve(scope, office, { ids: [asked.id] });
    clock("2026-12-05T08:40:00");
    expect((await tap("Ritika", { phoneId: `ritika-new-phone-${RUN}` })).state).toBe("counted");
    // Her old phone is nobody's now, so it is only a new phone for Neha.
    expect((await tap("Neha", { phoneId: `phone-of-Ritika-${RUN}` })).reasons).toEqual(["new_phone"]);
  });
  it("on leave: the day is given back. On a day off: worked on a day off (K13)", async () => {
    await staffLeaveService.save(scope, office, { staffId: ids.Farah!, typeId: casual, from: "2026-12-05", to: "2026-12-05", half: null });
    const onLeave = await tap("Farah");
    expect(onLeave.reasons).toEqual(["on_leave"]);
    await staffCheckInService.approve(scope, office, { ids: [onLeave.id] });
    expect((await on("Farah", "2026-12-05")).state.kind).toBe("present");
    expect((await staffLeaveService.page(scope, office, {})).balances.find((x) => x.staffId === ids.Farah && x.typeId === casual)!.used).toBe(0);
    clock("2026-12-06T10:30:00");
    const sunday = await tap("Farah");
    expect(sunday).toMatchObject({ reasons: ["day_off"], lateMinutes: null });
    await staffCheckInService.approve(scope, office, { ids: [sunday.id], dayOffChoice: "off" });
    expect((await on("Farah", "2026-12-06")).state).toMatchObject({ kind: "worked_off", choice: "off" });
  });
});

describe("the office checks first, and no network", () => {
  it("everyone waits, with nothing odd about them (K3)", async () => {
    await staffCheckInService.updateSettings(scope, { way: "office" });
    clock("2026-12-07T08:40:00");
    expect(await tap("Ritika", { phoneId: `ritika-new-phone-${RUN}` })).toMatchObject({ state: "waiting", reasons: [] });
  });
  it("a tap kept on the phone has its own time, and always waits (K8)", async () => {
    await staffCheckInService.updateSettings(scope, { way: "auto" });
    clock("2026-12-08T13:00:00");
    const late = await tap("Bimal", { tappedAt: new Date("2026-12-08T07:55:00+05:30").toISOString() });
    expect(late).toMatchObject({ state: "waiting", reasons: ["sent_later"], lateMinutes: null });
    await expect(tap("Farah", { tappedAt: new Date("2026-11-30T08:55:00+05:30").toISOString() })).rejects.toThrow(/too old/);
  });
  it("catching up leaves a waiting check-in alone; turning it off keeps it (K17)", async () => {
    await staffAttendanceService.fillDays(scope, office, ["2026-12-07"]);
    expect((await on("Ritika", "2026-12-07")).state.kind).toBe("unmarked");
    expect((await on("Kavita", "2026-12-07")).state.kind).toBe("present");
    await staffCheckInService.updateSettings(scope, { way: "off" });
    expect((await staffAttendanceService.day(scope, office, "2026-12-08")).waiting).toEqual([
      { date: "2026-12-07", count: 1, staffIds: [ids.Ritika] },
      // Neha, on the phone Ritika gave up. Nobody has answered yet.
      { date: "2026-12-05", count: 1, staffIds: [ids.Neha] },
    ]);
    expect((await staffAttendanceService.info(scope, office)).toCheck).toBe(3);
    await expect(tap("Farah")).rejects.toThrow(/marks attendance itself/);
  });
});

describe("your own, and nobody else's (W5)", () => {
  const call = async (userId: string) => {
    await invalidateUserAuthCache(userId);
    return appRouter.createCaller({ session: { user: { id: userId } } } as never);
  };
  const org = () => ({ organizationId: scope.organizationId });

  it("a staff member with no role sees their month and leave", async () => {
    const api = await call(login.Farah!);
    const month = (await api.staffAttendance.my.month({ ...org(), month: "2026-12" }))!;
    expect(month.days.find((d) => d.date === "2026-12-05")).toMatchObject({ state: { kind: "present" } });
    expect(month.days.find((d) => d.date === "2026-12-05")!.checkedInAt).not.toBeNull();
    expect(month.balances.every((x) => x.staffId === ids.Farah)).toBe(true);
    await expect(api.staffAttendance.day({ ...org(), schoolId: scope.schoolId!, date: "2026-12-05" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.staffAttendance.checkIns.approve({ ...org(), schoolId: scope.schoolId!, ids: [randomUUID()] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await api.payroll.my.slips(org())).toBeNull();
  });
  it("someone who isn't on the staff gets nothing", async () => {
    const api = await call(outsider);
    expect(await api.staffAttendance.my.today(org())).toBeNull();
    await expect(staffCheckInService.checkIn(outsider, { ...org(), tapId: randomUUID(), place: gate, accuracy: 5, fakeLocation: false, phoneId: "phone-outside", evenIfFar: false })).rejects.toThrow(/staff list/);
  });
  it("one mark per person per day, whatever happened above", async () => {
    const rows = await db.select().from(staffAttendanceMarks).where(and(eq(staffAttendanceMarks.schoolId, scope.schoolId!), eq(staffAttendanceMarks.date, "2026-12-03")));
    expect(new Set(rows.map((r) => r.staffId)).size).toBe(rows.length);
  });
});
