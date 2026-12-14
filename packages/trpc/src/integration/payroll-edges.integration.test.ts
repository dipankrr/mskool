import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { staff } from "@repo/db/schema";
import { payrollBooksService, payrollRunService, payrollService, staffAttendanceService, staffCalendarService, type PayActor } from "@repo/services";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser } from "./world";

/**
 * FULL PAYROLL, WHERE PAY COULD GO MISSING QUIETLY (ADR-091). Each case is
 * money that once came out wrong with nothing on screen to say so.
 */
vi.setConfig({ testTimeout: 240_000 });

const RUN = Date.now();
const [NOV, DEC, JAN] = ["2026-11", "2026-12", "2027-01"];
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}T06:00:00+05:30`));
const SIX = [false, true, true, true, true, true, true];
const CUTS = { pf: "0", esi: "0", professionalTax: "0", tds: "0" };
const ids: Record<string, string> = {};
let scope: DataScope;
let admin: PayActor;

const draft = async (m: string) => (await payrollBooksService.month(scope, admin.userId, { month: m })).draft!;
const inDraft = async (name: string, m: string) => (await draft(m)).people.find((p) => p.staffId === ids[name]);
const slipOf = async (name: string, m: string) => (await payrollBooksService.month(scope, admin.userId, { month: m })).slips.find((s) => s.staffId === ids[name]);
const salary = (name: string, amount: string, effectiveFrom: string, payKind: "monthly" | "daily" | "none" = "monthly") =>
  payrollService.setSalary(scope, admin, { staffId: ids[name]!, payKind, amount, ...CUTS, effectiveFrom });
const finalise = async (m: string) => {
  await payrollRunService.countUnmarked(scope, { month: m, on: true });
  const d = await draft(m);
  return payrollRunService.finalise(scope, admin, { month: m, people: d.ready, net: d.net });
};

beforeAll(async () => {
  const org = await findOrCreateOrganization("payroll-edges-itg", "Payroll edges ITG");
  const school = await findOrCreateSchool(org.id, `E${RUN}`, `Payroll edges ${RUN}`);
  scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  admin = { userId: (await findOrCreateUser("payroll-edges-admin")).id, isOrgAdmin: true };
  const names = ["Raised", "Held", "Left", "Guard", "Typed"];
  const rows = await db
    .insert(staff)
    .values(
      names.map((name, i) => ({
        organizationId: org.id,
        schoolId: school.id,
        employeeCode: `EDGE-${RUN}-${name}`,
        firstName: name,
        lastName: "Test",
        phone: String(RUN + i).slice(-10),
        dateOfJoining: "2022-04-01",
        teachesClasses: true,
        ...(name === "Left" ? { dateOfLeaving: "2026-11-20", status: "resigned" as const } : {}),
      })),
    )
    .returning();
  for (const r of rows) ids[r.firstName] = r.id;

  vi.useFakeTimers({ toFake: ["Date"] });
  clock("2026-12-03");
  await staffCalendarService.start(scope, admin.userId, { startsOn: "2026-11-01", weeks: { teaching: SIX, office: SIX } });
  const person = (name: string, amount: string, payKind: "monthly" | "daily" = "monthly") => ({ staffId: ids[name]!, payKind, amount, ...CUTS, advanceOwed: "0", salaryOwed: "0" });
  await payrollService.start(scope, admin, {
    firstMonth: NOV!,
    dueDay: 1,
    way: "full",
    people: [person("Raised", "30000"), person("Held", "20000"), person("Left", "30000"), person("Guard", "450", "daily"), person("Typed", "400", "daily")],
  });
  const day = await staffAttendanceService.day(scope, admin.userId, "2026-11-03");
  await staffAttendanceService.saveDay(scope, admin.userId, {
    date: "2026-11-03",
    replace: true,
    people: [{ staffId: ids.Raised!, seen: day.people.find((p) => p.staffId === ids.Raised)?.seen ?? "", mark: { kind: "absent" } }],
  });
  await payrollRunService.answer(scope, admin, { staffId: ids.Held!, month: NOV!, heldReason: "Salary being agreed" });
  await finalise(NOV!);
}, 240_000);

afterAll(() => {
  vi.useRealTimers();
});

it("arrears are exactly what the month would have paid more, whatever day was cut", async () => {
  expect((await slipOf("Raised", NOV!))!.earned).toBe("29000.00");
  // Absent on the 3rd, at the old salary. Half a month of ₹6,000 more is ₹3,000, with nothing off it.
  expect((await salary("Raised", "36000", "2026-11-16")).arrears).toEqual({ month: DEC, amount: "3000.00" });
});

it("a higher day rate in a final month is paid for the days they worked", async () => {
  const { days } = (await slipOf("Guard", NOV!))!;
  expect((await salary("Guard", "500", "2026-11-01", "daily")).arrears).toEqual({ month: DEC, amount: `${days * 50}.00` });
});

it("pay by the day, or no pay, can't start part way through a month", async () => {
  await expect(salary("Guard", "550", "2026-12-16", "daily")).rejects.toThrow(/from the 1st/);
  await expect(salary("Guard", "15000", "2026-12-16")).rejects.toThrow(/from the 1st/);
  await expect(salary("Raised", "0", "2026-12-16", "none")).rejects.toThrow(/from the 1st/);
  // Nor can a month that is already final change from one to the other.
  await expect(salary("Left", "900", "2026-11-01", "daily")).rejects.toThrow(/November/);
});

it("a correction for somebody who left is paid, though they earn nothing that month", async () => {
  await payrollRunService.addLine(scope, admin, { staffId: ids.Left!, month: DEC!, label: "Was present on 5 Nov", direction: "add", amount: "1200", forMonth: NOV });
  expect(await inDraft("Left", DEC!)).toMatchObject({ problem: null, slip: { earned: "0.00", change: "1200.00", net: "1200.00" } });
});

it("days typed as worked are not taken as days absent when the pay becomes monthly", async () => {
  await payrollService.updateSettings(scope, admin, { unpaidFrom: "typed" });
  await payrollRunService.answer(scope, admin, { staffId: ids.Typed!, month: DEC!, typedDays: 19 });
  expect((await inDraft("Typed", DEC!))!.slip!.earned).toBe("7600.00");
  await salary("Typed", "15500", "2026-12-01");
  expect((await inDraft("Typed", DEC!))!.slip!.earned).toBe("15500.00");
});

it("a raise given to somebody on hold survives the next month being finalised, once", async () => {
  expect((await salary("Held", "26000", "2026-11-01")).arrears).toBeNull();
  clock("2026-12-31");
  await payrollRunService.answer(scope, admin, { staffId: ids.Guard!, month: DEC!, typedDays: 20 });
  await finalise(DEC!);
  expect((await slipOf("Left", DEC!))!.net).toBe("1200.00");
  const owed = async () => (await inDraft("Held", JAN!))!.slip!.change;
  clock("2027-01-02");
  expect(await owed()).toBe("6000.00");

  // Doing December again doesn't add it twice.
  await payrollRunService.reopen(scope, admin, { month: DEC!, reason: "Looking again" });
  await finalise(DEC!);
  expect(await owed()).toBe("6000.00");
  await payrollRunService.finalisePerson(scope, admin, { staffId: ids.Held!, month: NOV! });
  expect(await slipOf("Held", NOV!)).toMatchObject({ held: false, net: "20000.00" });

  expect(await owed()).toBe("6000.00");
});

it("works a held month out again at the new salary and takes the arrears away", async () => {
  await payrollRunService.answer(scope, admin, { staffId: ids.Held!, month: JAN!, heldReason: "Waiting again" });
  clock("2027-01-31");
  await payrollRunService.answer(scope, admin, { staffId: ids.Guard!, month: JAN!, typedDays: 20 });
  await finalise(JAN!);
  expect(await slipOf("Held", JAN!)).toMatchObject({ held: true, net: "32000.00" });
  await salary("Held", "27000", "2027-01-01");
  clock("2027-02-28");
  await payrollRunService.answer(scope, admin, { staffId: ids.Guard!, month: "2027-02", typedDays: 20 });
  await finalise("2027-02");
  expect((await inDraft("Held", "2027-03"))!.slip!.change).toBe("1000.00");
  await payrollRunService.reopen(scope, admin, { month: "2027-02", reason: "Going back" });
  await payrollRunService.finalisePerson(scope, admin, { staffId: ids.Held!, month: JAN! });
  expect(await slipOf("Held", JAN!)).toMatchObject({ held: false, net: "33000.00" });
  await finalise("2027-02");
  expect((await inDraft("Held", "2027-03"))!.slip!.change).toBe("0.00");
});
