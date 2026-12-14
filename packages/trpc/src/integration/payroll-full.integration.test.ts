import { randomUUID } from "node:crypto";

import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import type { StaffMarkInput } from "@repo/contracts";
import { db } from "@repo/db";
import { orgRolePermissions, payrollLedgerEntries, salarySlips, staff } from "@repo/db/schema";
import { payrollBooksService, payrollMoneyService, payrollRunService, payrollService, staffAttendanceService, staffCalendarService, staffLeaveService, type PayActor } from "@repo/services";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/**
 * FULL PAYROLL (ADR-091) against real Postgres. The sums have their own tests
 * on the sample month of the rules (payroll-full-maths.test.ts). This is what
 * only a database shows: the draft following attendance, what finalising
 * locks, and that going back leaves the books exactly where they were.
 *
 * After every test the ledger must agree with the slips, old amounts and
 * advances of every person, as it must for a school that only tracks.
 */
vi.setConfig({ testTimeout: 180_000 });

const RUN = Date.now();
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}T06:00:00+05:30`));
const SIX = [false, true, true, true, true, true, true];
const NONE = { pf: "0", esi: "0", professionalTax: "0", tds: "0", advanceOwed: "0", salaryOwed: "0" };
const NOV = "2026-11";
const DEC = "2026-12";

let scope: DataScope;
let admin: PayActor;
let clerk: PayActor;
let clerkUserId: string;
let casual: string;
const ids: Record<string, string> = {};

async function addStaff(name: string, over: Partial<typeof staff.$inferInsert> = {}) {
  const [row] = await db
    .insert(staff)
    .values({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId!,
      employeeCode: `FULL-${RUN}-${name}`,
      firstName: name,
      lastName: "Test",
      phone: String(RUN + Object.keys(ids).length).slice(-10),
      dateOfJoining: "2022-04-01",
      teachesClasses: true,
      ...over,
    })
    .returning();
  ids[name] = row!.id;
}

const month = (m?: string) => payrollBooksService.month(scope, admin.userId, { month: m });
const draft = async (m?: string) => (await month(m)).draft!;
const inDraft = async (name: string, m?: string) => (await draft(m)).people.find((p) => p.staffId === ids[name]);
const slipOf = async (name: string, m = NOV) => (await month(m)).slips.find((s) => s.staffId === ids[name]);
const ledgerOf = async (name: string) => (await payrollBooksService.ledgerPeople(scope, admin.userId, {})).rows.find((r) => r.staffId === ids[name]);
const salary = (name: string, amount: string, effectiveFrom: string, over: Record<string, string> = {}) =>
  ({ staffId: ids[name]!, payKind: "monthly" as const, amount, pf: "0", esi: "0", professionalTax: "0", tds: "0", effectiveFrom, ...over });
const finalise = async (m: string, actor = admin) => {
  const d = await draft(m);
  return payrollRunService.finalise(scope, actor, { month: m, people: d.ready, net: d.net });
};
const mark = async (date: string, name: string, to: StaffMarkInput) => {
  const day = await staffAttendanceService.day(scope, admin.userId, date);
  return staffAttendanceService.saveDay(scope, admin.userId, { date, replace: true, people: [{ staffId: ids[name]!, seen: day.people.find((p) => p.staffId === ids[name])?.seen ?? "", mark: to }] });
};
const datesOf = (m: string, upTo = 31) =>
  Array.from({ length: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate() }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`).filter((d) => Number(d.slice(8)) <= upTo);

async function ledgerAgrees() {
  const info = await payrollBooksService.info(scope);
  const [ledger, dues, advances] = await Promise.all([
    payrollBooksService.ledgerPeople(scope, admin.userId, {}),
    payrollBooksService.dues(scope, admin.userId),
    payrollBooksService.advances(scope, admin.userId),
  ]);
  const owed = new Map<string, number>();
  const out = new Map<string, number>();
  const add = (into: Map<string, number>, id: string, n: string) => into.set(id, (into.get(id) ?? 0) + Number(n));
  const inDues = new Set(dues.dues.map((d) => d.id));
  for (const d of dues.dues) add(owed, d.staffId, d.left);
  if (info.latestMonth) for (const x of (await month(info.latestMonth)).slips) if (!inDues.has(x.id)) add(owed, x.staffId, x.left);
  for (const a of advances.advances) add(out, a.staffId, a.owed);
  for (const r of ledger.rows) {
    expect(Number(r.due), `salary due of ${r.staffId}`).toBe(owed.get(r.staffId) ?? 0);
    expect(Number(r.advance), `advance of ${r.staffId}`).toBe(out.get(r.staffId) ?? 0);
    expect(Number(r.start) + Number(r.added) - Number(r.paid)).toBe(Number(r.due));
  }
}

beforeAll(async () => {
  const org = await findOrCreateOrganization("payroll-full-itg", "Full payroll ITG");
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `F${RUN}`, `Full payroll ${RUN}`);
  scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  admin = { userId: (await findOrCreateUser("payroll-full-admin")).id, isOrgAdmin: true };
  clerkUserId = (await findOrCreateUser("payroll-full-clerk")).id;
  clerk = { userId: clerkUserId, isOrgAdmin: false };
  await findOrCreateAssignment({ userId: admin.userId, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  await findOrCreateAssignment({ userId: clerkUserId, organizationId: org.id, roleType: "accountant", scopeType: "school", scopeId: school.id });
  await db.update(staff).set({ userId: null }).where(and(eq(staff.organizationId, org.id), eq(staff.userId, clerkUserId)));

  await addStaff("Arjun");
  await addStaff("Bimal", { teachesClasses: false });
  await addStaff("Mou");
  await addStaff("Neha");
  await addStaff("Ramesh", { teachesClasses: false });
  await addStaff("Sunita");
  await addStaff("Susan", { status: "suspended" });
  await addStaff("Tapan", { teachesClasses: false, userId: clerkUserId });

  vi.useFakeTimers({ toFake: ["Date"] });
  clock("2026-11-20");
  await staffCalendarService.start(scope, admin.userId, { startsOn: "2026-11-01", weeks: { teaching: SIX, office: SIX } });
  casual = (await staffLeaveService.page(scope, admin.userId, {})).types.find((t) => t.name === "Casual")!.id;
}, 180_000);

afterEach(ledgerAgrees);
afterAll(() => {
  vi.useRealTimers();
});

describe("the draft", () => {
  it("starts with the first month, and nothing is added by itself", async () => {
    const monthly = (name: string, amount: string, pf = "0", tax = "0", advance = "0") => ({ ...NONE, staffId: ids[name]!, payKind: "monthly" as const, amount, pf, professionalTax: tax, advanceOwed: advance });
    await payrollService.start(scope, admin, {
      firstMonth: NOV,
      dueDay: 1,
      way: "full",
      people: [
        monthly("Arjun", "36000", "1800", "150"),
        { ...monthly("Bimal", "12000", "0", "110", "3000"), advanceMonthly: "1000" },
        monthly("Mou", "21000", "1260", "130"),
        monthly("Sunita", "27000", "1620", "150", "3000"),
        monthly("Susan", "30000"),
        monthly("Tapan", "28500", "1710", "150"),
        { ...NONE, staffId: ids.Ramesh!, payKind: "daily", amount: "450" },
      ],
    });
    const info = await payrollBooksService.info(scope);
    expect(info).toMatchObject({ settings: { way: "full", nextWay: null, unpaidFrom: "attendance", dayBasis: "month" }, latestMonth: null, nextMonth: { month: NOV, way: "full", dueOn: "2026-11-30" }, attendanceOn: true });
    expect(await payrollService.addDueMonths(scope)).toEqual({ months: [], people: 0 });
    await expect(payrollService.addMonthNow(scope, admin, NOV)).rejects.toThrow(/finalised instead/);
  });

  it("follows attendance, leave and leaving dates by itself (P2)", async () => {
    await staffAttendanceService.fillDays(scope, admin.userId, datesOf(NOV, 18));
    expect(await inDraft("Arjun")).toMatchObject({ problem: null, slip: { earned: "36000.00", net: "34050.00" } });
    await mark("2026-11-17", "Arjun", { kind: "absent" });
    await mark("2026-11-18", "Arjun", { kind: "absent" });
    expect(await inDraft("Arjun")).toMatchObject({ slip: { earned: "33600.00", net: "31650.00", detail: { unpaid: 2 } } });
    await mark("2026-11-15", "Bimal", { kind: "worked_off", choice: "pay" });
    expect((await inDraft("Bimal"))!.slip).toMatchObject({ earned: "12400.00", advance: "1000.00", net: "11290.00" });

    await db.update(staff).set({ dateOfLeaving: "2026-11-20", status: "resigned" }).where(eq(staff.id, ids.Sunita!));
    const left = (await inDraft("Sunita"))!.slip!;
    expect(left).toMatchObject({ earned: "18000.00", advance: "3000.00", net: "13230.00" });
    expect(left.detail!.deductions.at(-1)).toEqual({ label: "Advance taken back", note: "All of it is back now", amount: "3000.00" });

    const page = await month();
    expect(page).toMatchObject({ added: false, way: "full", reopen: null, draft: { open: false, unpaidFrom: "attendance" } });
    // Today and yesterday are still to mark. Neha has no salary, and somebody has to decide about Susan.
    expect(page.draft!.unmarked.map((u) => u.date)).toEqual(["2026-11-19", "2026-11-20"]);
    expect(page.draft!.people.filter((p) => p.problem).map((p) => [p.staffId, p.problem])).toEqual([[ids.Neha, "no_salary"], [ids.Susan, "suspended"]]);
    expect(page.draft!.toFix).toBe(4);
    // A draft is not money yet (B4).
    expect((await ledgerOf("Arjun"))).toBeUndefined();
  });

  it("waits for the last day, then for everything to be fixed", async () => {
    await expect(finalise(NOV)).rejects.toThrow(/from 30 November/);
    clock("2026-12-03");
    await expect(finalise(NOV)).rejects.toThrow(/need fixing/);
    expect((await payrollBooksService.info(scope)).waiting).toBeGreaterThan(2);
  });

  it("takes what the office types: hold, suspended pay, one-time lines, advance", async () => {
    const at = (name: string) => ({ staffId: ids[name]!, month: NOV });
    await payrollRunService.answer(scope, admin, { ...at("Neha"), heldReason: "Salary not agreed yet" });
    await payrollRunService.answer(scope, admin, { ...at("Mou"), heldReason: "New bank account" });
    await payrollRunService.answer(scope, admin, { ...at("Susan"), suspendedPay: "half" });
    expect((await inDraft("Susan"))!.slip).toMatchObject({ earned: "15000.00", net: "15000.00" });
    await payrollRunService.addLine(scope, admin, { ...at("Arjun"), label: "Festival bonus", direction: "add", amount: "2000" });
    await payrollRunService.addLine(scope, admin, { ...at("Arjun"), label: "Uniform", direction: "cut", amount: "500" });
    expect((await inDraft("Arjun"))!.slip).toMatchObject({ earned: "33600.00", change: "1500.00", net: "33150.00" });
    const uniform = (await inDraft("Arjun"))!.lines.find((l) => l.label === "Uniform")!;
    await payrollRunService.removeLine(scope, admin, uniform.id);
    expect((await inDraft("Arjun"))!.slip!.net).toBe("33650.00");

    await payrollRunService.answer(scope, admin, { ...at("Bimal"), advance: "0" });
    expect((await inDraft("Bimal"))!.slip).toMatchObject({ advance: "0.00", net: "12290.00" });
    await payrollRunService.answer(scope, admin, { ...at("Bimal"), advance: null });

    // More cut than earned stops the finalise (S9).
    await payrollRunService.addLine(scope, admin, { ...at("Bimal"), label: "Lost keys", direction: "cut", amount: "20000" });
    expect(await inDraft("Bimal")).toMatchObject({ problem: "short", short: "7710.00" });
    await payrollRunService.removeLine(scope, admin, (await inDraft("Bimal"))!.lines[0]!.id);

    await expect(payrollRunService.answer(scope, clerk, { ...at("Tapan"), heldReason: "Testing" })).rejects.toThrow(/your own pay/);
    await expect(payrollRunService.addLine(scope, admin, { staffId: ids.Arjun!, month: DEC, label: "Too early", direction: "add", amount: "1" })).rejects.toThrow(/isn't open yet/);
  });
});

describe("finalising", () => {
  it("counts unmarked days as worked only when somebody says so (P3)", async () => {
    expect((await draft()).unmarked.length).toBeGreaterThan(5);
    await staffAttendanceService.fillDays(scope, admin.userId, datesOf(NOV, 28));
    expect((await draft())).toMatchObject({ unmarked: [{ date: "2026-11-30" }], toFix: 1 });
    await payrollRunService.countUnmarked(scope, { month: NOV, on: true });
    expect((await draft()).toFix).toBe(0);
  });

  it("refuses a total nobody looked at", async () => {
    const d = await draft();
    await expect(payrollRunService.finalise(scope, admin, { month: NOV, people: d.ready, net: "1.00" })).rejects.toThrow(/draft changed/);
  });

  it("saves the slips, locks attendance, and puts the month in the ledger (P5)", async () => {
    const d = await draft();
    expect(await finalise(NOV)).toEqual({ people: d.ready, net: d.net });
    const now = await month(NOV);
    expect(now).toMatchObject({ added: true, way: "full", reopen: "yes", isLatest: true, next: { month: DEC, lines: [] } });
    expect(now.slips).toHaveLength(d.ready + 1);
    // Held with a salary: owed and in the books. Held without one: still no slip (B5, S5).
    expect(await slipOf("Mou")).toMatchObject({ held: true, net: "19610.00" });
    expect(now.draft!.people.map((p) => p.staffId)).toEqual([ids.Neha]);
    expect(await ledgerOf("Sunita")).toMatchObject({ due: "13230.00", advance: "0.00" });

    await expect(mark("2026-11-17", "Arjun", { kind: "present" })).rejects.toThrow(/November's pay is final/);
    const leave = { staffId: ids.Arjun!, typeId: casual, half: null };
    await expect(staffLeaveService.save(scope, admin.userId, { ...leave, from: "2026-11-28", to: "2026-12-02" })).rejects.toThrow(/November's pay is final/);
    await staffLeaveService.save(scope, admin.userId, { ...leave, from: "2026-12-01", to: "2026-12-02" });
    expect((await staffAttendanceService.day(scope, admin.userId, "2026-11-17")).closed).toBe(true);
    expect((await staffAttendanceService.day(scope, admin.userId, "2026-12-03")).gaps.every((g) => g.date.startsWith(DEC))).toBe(true);

    const slip = (await slipOf("Arjun"))!;
    await expect(payrollService.changeSlip(scope, admin, { slipId: slip.id, amount: "1", reason: "No" })).rejects.toThrow(/is finalised/);
    await expect(payrollRunService.addLine(scope, admin, { staffId: ids.Arjun!, month: NOV, label: "Late", direction: "add", amount: "1" })).rejects.toThrow(/is finalised/);
    await expect(finalise(NOV)).rejects.toThrow();
  });

  it("goes back to a draft as if it never happened, and the old slips are kept (P6, B7)", async () => {
    const old = (await slipOf("Arjun"))!;
    await payrollRunService.reopen(scope, admin, { month: NOV, reason: "Wrong leave for one person" });
    expect(await month()).toMatchObject({ month: NOV, added: false, slips: [] });
    expect(await ledgerOf("Arjun")).toMatchObject({ added: "0.00", due: "0.00" });
    expect(await ledgerOf("Sunita")).toMatchObject({ due: "0.00", advance: "3000.00" });
    const [kept] = await db.select().from(salarySlips).where(eq(salarySlips.id, old.id));
    expect(kept!.voidedAt).not.toBeNull();
    await expect(payrollMoneyService.record(scope, admin, { batchId: randomUUID(), paidOn: "2026-12-03", mode: "cash", targets: [{ kind: "month", id: old.id, amount: "1" }] })).rejects.toThrow(/wasn't found/);

    await mark("2026-11-18", "Arjun", { kind: "present" });
    await finalise(NOV);
    expect(await slipOf("Arjun")).toMatchObject({ earned: "34800.00", net: "34850.00" });
    const lines = await db.select({ kind: payrollLedgerEntries.kind }).from(payrollLedgerEntries).where(and(eq(payrollLedgerEntries.schoolId, scope.schoolId!), eq(payrollLedgerEntries.staffId, ids.Arjun!))).orderBy(asc(payrollLedgerEntries.createdAt), asc(payrollLedgerEntries.id));
    expect(lines.map((l) => l.kind)).toEqual(["month_added", "month_reopened", "month_added"]);
  });

  it("finalises someone it left out once their salary is typed, and lets go of a hold (P4)", async () => {
    await expect(payrollRunService.finalisePerson(scope, admin, { staffId: ids.Neha!, month: NOV })).rejects.toThrow(/salary first/);
    await payrollService.setSalary(scope, admin, salary("Neha", "20000", "2026-11-01"));
    await payrollRunService.finalisePerson(scope, admin, { staffId: ids.Neha!, month: NOV });
    expect(await slipOf("Neha")).toMatchObject({ net: "20000.00", held: false });

    // Held because the salary was wrong. Putting it right changes this month, not the next one.
    const { arrears } = await payrollService.setSalary(scope, admin, salary("Mou", "22000", "2026-11-01", { pf: "1260", professionalTax: "130" }));
    expect(arrears).toBeNull();
    await payrollRunService.finalisePerson(scope, admin, { staffId: ids.Mou!, month: NOV });
    expect(await slipOf("Mou")).toMatchObject({ net: "20610.00", held: false });
    expect(await ledgerOf("Mou")).toMatchObject({ due: "20610.00" });
  });
});

describe("after it is final", () => {
  it("once someone is paid it stays, and corrections go to the next month (P7)", async () => {
    const slip = (await slipOf("Arjun"))!;
    await payrollMoneyService.record(scope, admin, { batchId: randomUUID(), paidOn: "2026-12-03", mode: "bank_transfer", targets: [{ kind: "month", id: slip.id, amount: slip.left }] });
    expect((await month(NOV)).reopen).toBe("paid");
    await expect(payrollRunService.reopen(scope, admin, { month: NOV, reason: "Too late" })).rejects.toThrow(/already paid/);
    await payrollRunService.addLine(scope, admin, { staffId: ids.Arjun!, month: DEC, label: "Was present on 17 Nov", direction: "add", amount: "1200", forMonth: NOV });
    expect((await month(NOV)).next!.lines).toMatchObject([{ label: "Was present on 17 Nov", note: "For November", amount: "1200.00", kind: "correction" }]);
    expect((await inDraft("Arjun", DEC))!.slip!.change).toBe("1200.00");
  });

  it("a raise dated in a final month comes as arrears, less what that month had cut (S3)", async () => {
    const raise = salary("Arjun", "39000", "2026-11-01", { pf: "1800", professionalTax: "150" });
    // ₹3,000 more, less one absent day of it.
    const seen = await payrollService.previewSalary(scope, admin, raise);
    expect(seen.arrears).toEqual({ month: DEC, amount: "2900.00" });
    expect((await payrollService.setSalary(scope, admin, raise)).arrears).toEqual({ month: DEC, amount: "2900.00" });
    const now = (await inDraft("Arjun", DEC))!.slip!;
    expect(now).toMatchObject({ salary: "39000.00", change: "4100.00", net: seen.draft!.after });
    expect((await slipOf("Arjun"))!.net).toBe("34850.00");
  });

  it("settles someone who left on one page (D7)", async () => {
    const page = await payrollBooksService.settlement(scope, admin.userId, ids.Sunita!);
    expect(page).toMatchObject({ month: NOV, finalised: true, advanceOwed: "0.00", total: "13230.00", dues: [] });
    expect((await payrollBooksService.home(scope, admin.userId, {})).leavers).toEqual([{ staffId: ids.Sunita, toPay: "13230.00" }]);
    expect((await payrollBooksService.printSettlement(scope, admin.userId, ids.Sunita!)).html).toContain("To pay in full");
    await expect(payrollBooksService.settlement(scope, admin.userId, ids.Arjun!)).rejects.toThrow(/hasn't left/);
  });

  it("moves to salary due on the last day of the next month, and counts in the year only when final (D1, D11)", async () => {
    expect((await payrollBooksService.info(scope)).duePeople).toBe(0);
    const home = await payrollBooksService.home(scope, admin.userId, {});
    expect(home).toMatchObject({ currentMonth: NOV, draft: { month: DEC, open: false }, latest: { way: "full", held: 0, leftOut: 0 } });
    clock("2026-12-31");
    expect((await payrollBooksService.info(scope)).duePeople).toBeGreaterThan(3);
    expect((await payrollBooksService.home(scope, admin.userId, {})).currentMonth).toBe(DEC);
    expect((await month()).month).toBe(DEC);
  });

  it("switches only from a month that hasn't started (T11)", async () => {
    await payrollService.updateSettings(scope, admin, { way: "track" });
    expect((await payrollBooksService.info(scope)).settings).toMatchObject({ way: "full", nextWay: { way: "track", month: "2027-01" } });
    await payrollService.updateSettings(scope, admin, { way: "full" });
    expect((await payrollBooksService.info(scope)).settings!.nextWay).toBeNull();

    // December by typed days, then January is only tracked: added by itself, whole salary, absent or not.
    await payrollService.updateSettings(scope, admin, { way: "track", unpaidFrom: "typed", dayBasis: "fixed_26" });
    expect(await inDraft("Ramesh", DEC)).toMatchObject({ problem: "needs_days", maxDays: 31 });
    await payrollRunService.answer(scope, admin, { staffId: ids.Ramesh!, month: DEC, typedDays: 20.5 });
    await payrollRunService.answer(scope, admin, { staffId: ids.Tapan!, month: DEC, typedDays: 2 });
    await expect(payrollRunService.answer(scope, admin, { staffId: ids.Tapan!, month: DEC, typedDays: 31.5 })).rejects.toThrow();
    expect((await inDraft("Tapan", DEC))!.slip!.earned).toBe("26308.00");
    await payrollRunService.answer(scope, admin, { staffId: ids.Susan!, month: DEC, suspendedPay: "none" });
    await finalise(DEC);
    expect(await slipOf("Ramesh", DEC)).toMatchObject({ days: 20.5, net: "9225.00" });
    expect(await slipOf("Susan", DEC)).toMatchObject({ net: "0.00" });
    expect((await month(NOV)).reopen).toBe("later");

    clock("2027-02-01");
    expect(await payrollService.addDueMonths(scope)).toMatchObject({ months: ["2027-01"] });
    expect(await month("2027-01")).toMatchObject({ way: "track", reopen: null, next: null });
    expect((await slipOf("Arjun", "2027-01"))).toMatchObject({ net: "37050.00", detail: null });
    await expect(payrollRunService.reopen(scope, admin, { month: DEC, reason: "Nobody is paid" })).rejects.toThrow(/already in the books/);
  });

  it("prints every line of a full slip", async () => {
    const doc = await payrollBooksService.printSlips(scope, admin.userId, [(await slipOf("Arjun"))!.id]);
    expect(doc.html).toContain("Absent 1 day");
    expect(doc.html).toContain("Festival bonus");
  });
});

describe("who may do what", () => {
  it("preparing doesn't let you finalise (W3)", async () => {
    const at = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    await db.delete(orgRolePermissions).where(and(eq(orgRolePermissions.organizationId, at.organizationId), eq(orgRolePermissions.roleType, "accountant"), eq(orgRolePermissions.permission, "payroll:pay")));
    for (const permission of ["payroll:read", "payroll:manage"] as const) await db.insert(orgRolePermissions).values({ organizationId: at.organizationId, roleType: "accountant", permission }).onConflictDoNothing();
    await invalidateUserAuthCache(clerkUserId);
    const call = appRouter.createCaller({ session: { user: { id: clerkUserId } } } as never).payroll;
    expect((await call.month({ ...at, month: DEC })).way).toBe("full");
    await expect(call.draft.finalise({ ...at, month: "2027-02", people: 1, net: "1" })).rejects.toThrow(/Missing permission/);
    await expect(call.draft.reopen({ ...at, month: DEC, reason: "Testing" })).rejects.toThrow(/Missing permission/);
    await expect(call.draft.countUnmarked({ ...at, month: DEC, on: true })).rejects.toThrow(/already finalised/);
  });

  it("people see their own final slips, and only those (W5)", async () => {
    const mine = await payrollBooksService.mine(scope.organizationId, clerkUserId);
    expect(mine!.months.map((m) => m.month)).toEqual(["2027-01", DEC, NOV]);
    expect(mine!.months.every((m) => m.slip?.staffId === ids.Tapan)).toBe(true);
  });
});
