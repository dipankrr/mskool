import { randomUUID } from "node:crypto";

import { DEFAULT_ROLE_PERMISSIONS, invalidateUserAuthCache, ROLE_TYPES, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { orgRolePermissions, payrollLedgerEntries, salaryPayments, salarySlips, staff } from "@repo/db/schema";
import { payrollBooksService, payrollMoneyService, payrollService, type PayActor } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

/**
 * PAYROLL (ADR-088) against real Postgres. The people and figures are the
 * sample month in docs/design/staff-pay-rules.md, "Just tracking payments,
 * November": if the total here is not ₹3,07,840 the rules and the code have
 * parted ways.
 *
 * After every test the ledger must agree with the working rows for every
 * person. That check, not any single assertion, is what protects the money.
 *
 * Its own org, and a new school per run, so nothing here is in anyone's way.
 */
// Each test makes dozens of round trips to a cloud database. One that times out
// keeps running behind the next and spoils its figures too.
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}T06:00:00+05:30`));

let scope: DataScope;
let otherScope: DataScope;
let admin: PayActor;
let clerk: PayActor;
let adminUserId: string;
let clerkUserId: string;
const ids: Record<string, string> = {};

const PEOPLE = [
  ["Ritika", 32000, 1800, 150, 30050],
  ["Arjun", 36000, 1800, 150, 34050],
  ["Farah", 34500, 1800, 150, 32550],
  ["Kavita", 30000, 1800, 150, 29550],
  ["Sourav", 30000, 1800, 150, 28050],
  ["Mou", 21000, 1260, 130, 19610],
  ["Sunita", 27000, 1620, 150, 13230],
  ["Imran", 24000, 1440, 130, 10430],
  ["Priya", 58000, 1800, 200, 56000],
  ["Tapan", 28500, 1710, 150, 26640],
  ["Mina", 18000, 1080, 130, 16790],
  ["Bimal", 12000, 0, 110, 10890],
] as const;

const month = (m?: string) => payrollBooksService.month(scope, adminUserId, { month: m });
const slipOf = async (name: string, m = "2026-11") => {
  const slip = (await month(m)).slips.find((s) => s.staffId === ids[name]);
  if (!slip) throw new Error(`${name} has no slip for ${m}`);
  return slip;
};
const payTo = (targets: { kind: "month" | "opening"; id: string; amount: string }[], over: { batchId?: string; paidOn?: string } = {}) =>
  payrollMoneyService.record(scope, admin, { batchId: randomUUID(), paidOn: "2026-12-01", mode: "bank_transfer", targets, ...over });

async function addStaff(schoolId: string, name: string, over: Partial<typeof staff.$inferInsert> = {}) {
  const [row] = await db
    .insert(staff)
    .values({
      organizationId: scope.organizationId,
      schoolId,
      employeeCode: `PAY-${RUN}-${name}`,
      firstName: name,
      lastName: "Test",
      phone: String(RUN + Object.keys(ids).length).slice(-10),
      dateOfJoining: "2022-04-01",
      ...over,
    })
    .returning();
  ids[name] = row!.id;
}

/** The ledger against the slips, old amounts and advances, person by person. */
async function ledgerAgrees(s: DataScope) {
  const [ledger, dues, advances] = await Promise.all([
    payrollBooksService.ledgerPeople(s, adminUserId, {}),
    payrollBooksService.dues(s, adminUserId),
    payrollBooksService.advances(s, adminUserId),
  ]);
  const info = await payrollBooksService.info(s);
  const newest = info.latestMonth ? (await payrollBooksService.month(s, adminUserId, { month: info.latestMonth })).slips : [];
  const add = (into: Map<string, number>, id: string, n: string) => into.set(id, (into.get(id) ?? 0) + Number(n));
  const owed = new Map<string, number>();
  for (const d of dues.dues) add(owed, d.staffId, d.left);
  for (const x of newest) add(owed, x.staffId, x.left);
  const out = new Map<string, number>();
  for (const a of advances.advances) add(out, a.staffId, a.owed);
  for (const r of ledger.rows) {
    expect(Number(r.due), `salary due of ${r.staffId}`).toBe(owed.get(r.staffId) ?? 0);
    expect(Number(r.advance), `advance of ${r.staffId}`).toBe(out.get(r.staffId) ?? 0);
    expect(Number(r.start) + Number(r.added) - Number(r.paid)).toBe(Number(r.due));
  }
  const inLedger = new Set(ledger.rows.map((r) => r.staffId));
  for (const [id, n] of [...owed, ...out]) if (n) expect(inLedger.has(id)).toBe(true);
}

beforeAll(async () => {
  const org = await findOrCreateOrganization("payroll-itg", "Payroll ITG");
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `P${RUN}`, `Payroll ${RUN}`);
  const second = await findOrCreateSchool(org.id, `Q${RUN}`, `Payroll second ${RUN}`);
  scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  otherScope = { ...scope, schoolId: second.id };
  adminUserId = (await findOrCreateUser("payroll-admin")).id;
  clerkUserId = (await findOrCreateUser("payroll-clerk")).id;
  admin = { userId: adminUserId, isOrgAdmin: true };
  clerk = { userId: clerkUserId, isOrgAdmin: false };
  await findOrCreateAssignment({ userId: adminUserId, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  await findOrCreateAssignment({ userId: clerkUserId, organizationId: org.id, roleType: "accountant", scopeType: "school", scopeId: school.id });

  // The clerk's login can hold one current staff record in the org; free it from the last run.
  await db.update(staff).set({ userId: null }).where(and(eq(staff.organizationId, org.id), eq(staff.userId, clerkUserId)));
  for (const [name] of PEOPLE) {
    await addStaff(school.id, name, {
      ...(name === "Imran" ? { dateOfJoining: "2026-11-16" } : {}),
      ...(name === "Tapan" ? { userId: clerkUserId } : {}),
    });
  }
  await addStaff(school.id, "Neha");
  await addStaff(school.id, "Ramesh");
  await addStaff(school.id, "Owner");
  vi.useFakeTimers({ toFake: ["Date"] });
  clock("2026-11-20");
}, 180_000);

afterEach(() => ledgerAgrees(scope));
afterAll(() => {
  vi.useRealTimers();
});

describe("tracking salary payments", () => {
  it("starts once, with salaries and old balances", async () => {
    await expect(payrollService.start(scope, admin, { firstMonth: "2026-08", dueDay: 1, way: "track", people: [] })).rejects.toThrow(/last month/);
    const none = { pf: "0", esi: "0", professionalTax: "0", tds: "0", advanceOwed: "0", salaryOwed: "0" };
    const people = [
      ...PEOPLE.map(([name, amount, pf, tax]) => ({
        ...none,
        staffId: ids[name]!,
        payKind: "monthly" as const,
        amount: String(amount),
        pf: String(pf),
        professionalTax: String(tax),
        advanceOwed: name === "Sunita" || name === "Bimal" ? "3000" : "0",
        salaryOwed: name === "Tapan" ? "8500" : "0",
      })),
      { ...none, staffId: ids.Ramesh!, payKind: "daily" as const, amount: "450" },
      { ...none, staffId: ids.Owner!, payKind: "none" as const, amount: "0" },
    ];
    await payrollService.start(scope, admin, { firstMonth: "2026-11", dueDay: 1, way: "track", people });
    await expect(payrollService.start(scope, admin, { firstMonth: "2026-11", dueDay: 1, way: "track", people: [] })).rejects.toThrow(/already set up/);

    const info = await payrollBooksService.info(scope);
    expect(info).toMatchObject({ latestMonth: null, nextMonth: { month: "2026-11", dueOn: "2026-12-01" }, overdueMonths: [], duePeople: 1 });
    // November isn't added, but the page can already say what it will be.
    const soon = await month();
    expect(soon).toMatchObject({ month: "2026-11", added: false });
    expect(soon.waiting.find((w) => w.staffId === ids.Ritika)).toMatchObject({ reason: "ready", net: "30050.00" });
  });

  it("adds nothing before its day, then the whole month once", async () => {
    expect(await payrollService.addDueMonths(scope)).toEqual({ months: [], people: 0 });
    // What happened in November, after payroll was started.
    await payrollService.setSalary(scope, admin, { staffId: ids.Kavita!, payKind: "monthly", amount: "33000", pf: "1800", esi: "0", professionalTax: "150", tds: "0", effectiveFrom: "2026-11-16" });
    await db.update(staff).set({ dateOfLeaving: "2026-11-20", status: "resigned" }).where(eq(staff.id, ids.Sunita!));
    const bimal = (await payrollBooksService.advances(scope, adminUserId)).advances.find((a) => a.staffId === ids.Bimal)!;
    await payrollMoneyService.updateAdvance(scope, admin, { advanceId: bimal.id, monthly: "1000", takeBackFrom: "2026-11" });

    clock("2026-12-01");
    expect((await payrollBooksService.info(scope)).overdueMonths).toEqual(["2026-11"]);
    const both = await Promise.all([payrollService.addDueMonths(scope), payrollService.addDueMonths(scope)]);
    expect(both.map((r) => r.months.length).sort()).toEqual([0, 1]);

    const page = await month();
    for (const [name, , , , net] of PEOPLE) {
      expect(Number(page.slips.find((s) => s.staffId === ids[name])?.net), name).toBe(net);
    }
    expect(page.slips.reduce((n, s) => n + Number(s.net), 0)).toBe(307840);
    expect(page).toMatchObject({ added: true, byItself: true, isLatest: true, earlierDue: "8500.00", earlierPeople: 1 });
    expect(page.waiting.map((w) => [w.staffId, w.reason]).sort()).toEqual([[ids.Neha, "no_salary"], [ids.Ramesh, "needs_days"]].sort());
    expect(page.usual.find((u) => u.staffId === ids.Kavita)).toMatchObject({ net: "31050.00", raisedOn: "2026-11-16" });
  });

  it("people who were waiting join the month when their figure is typed", async () => {
    const neha = { staffId: ids.Neha!, payKind: "monthly" as const, pf: "0", esi: "0", professionalTax: "0", tds: "0" };
    expect(await payrollService.setSalary(scope, admin, { ...neha, amount: "22000", effectiveFrom: "2026-11-01" })).toEqual({ keptMonth: null, addedTo: "2026-11", arrears: null });
    // A later raise leaves the added month alone and says so.
    expect(await payrollService.setSalary(scope, admin, { ...neha, amount: "23000", effectiveFrom: "2026-11-01" })).toEqual({ keptMonth: "2026-11", addedTo: null, arrears: null });
    expect((await slipOf("Neha")).net).toBe("22000.00");

    const add = (days?: number) => payrollService.addToMonth(scope, admin, { staffId: ids.Ramesh!, month: "2026-11", days });
    await expect(add()).rejects.toThrow(/days worked/);
    await expect(add(30.5)).rejects.toThrow(/up to 30/);
    await add(19);
    expect((await slipOf("Ramesh")).net).toBe("8550.00");
    await expect(add(19)).rejects.toThrow(/already has/);
    expect((await month()).waiting).toEqual([]);
    // Days typed wrong are typed again.
    await payrollService.changeSlip(scope, admin, { slipId: (await slipOf("Ramesh")).id, days: 20 });
    expect(await slipOf("Ramesh")).toMatchObject({ net: "9000.00", days: 20, change: "0.00" });
  });

  it("one month's amount changes with a reason, and not below what is paid", async () => {
    const { id } = await slipOf("Arjun");
    await expect(payrollService.changeSlip(scope, admin, { slipId: id, amount: "31650" })).rejects.toThrow(/Say why/);
    await payrollService.changeSlip(scope, admin, { slipId: id, amount: "31650", reason: "2 days absent" });
    expect(await slipOf("Arjun")).toMatchObject({ net: "31650.00", change: "-2400.00", changeReason: "2 days absent" });
    await payTo([{ kind: "month", id, amount: "20000" }]);
    await expect(payrollService.changeSlip(scope, admin, { slipId: id, amount: "15000", reason: "More days" })).rejects.toThrow(/already paid/);
    await payrollService.changeSlip(scope, admin, { slipId: id, amount: "34050" });
    expect(await slipOf("Arjun")).toMatchObject({ net: "34050.00", change: "0.00", changeReason: null, left: "14050.00" });
  });

  it("an advance can be skipped for a month, or more taken, never past what is owed", async () => {
    const { id } = await slipOf("Bimal");
    await payrollService.changeSlip(scope, admin, { slipId: id, advance: "0" });
    expect(await slipOf("Bimal")).toMatchObject({ net: "11890.00", advance: "0.00" });
    await expect(payrollService.changeSlip(scope, admin, { slipId: id, advance: "3001" })).rejects.toThrow(/owes ₹3,000/);
    await payrollService.changeSlip(scope, admin, { slipId: id, advance: "1000" });
    expect((await slipOf("Bimal")).net).toBe("10890.00");
    const advance = (await payrollBooksService.advances(scope, adminUserId)).advances.find((a) => a.staffId === ids.Bimal)!;
    expect(advance.owed).toBe("2000.00");
    await expect(payrollMoneyService.returnAdvance(scope, admin, { advanceId: advance.id, amount: "2500", returnedOn: "2026-12-01" })).rejects.toThrow(/Only ₹2,000/);
    await payrollMoneyService.returnAdvance(scope, admin, { advanceId: advance.id, amount: "500", returnedOn: "2026-12-01" });
  });

  it("the same press of Save twice records one payment", async () => {
    const { id } = await slipOf("Ritika");
    const batchId = randomUUID();
    const targets = [{ kind: "month" as const, id, amount: "10000" }];
    await Promise.all([payTo(targets, { batchId, paidOn: "2026-12-01" }), payTo(targets, { batchId, paidOn: "2026-12-01" })]);
    expect((await slipOf("Ritika")).paid).toBe("10000.00");
    await expect(payTo([{ kind: "month", id, amount: "20051" }], { paidOn: "2026-12-01" })).rejects.toThrow(/₹20,050 left/);
    await expect(payTo(targets, { paidOn: "2026-12-02" })).rejects.toThrow(/future/);
  });

  it("a hold stops payment, and one bad line stops the whole batch", async () => {
    const mou = await slipOf("Mou");
    const farah = await slipOf("Farah");
    await payrollService.holdSlip(scope, admin, mou.id, "Waiting for new bank details");
    const both = [
      { kind: "month" as const, id: farah.id, amount: "32550" },
      { kind: "month" as const, id: mou.id, amount: "19610" },
    ];
    await expect(payTo(both, { paidOn: "2026-12-01" })).rejects.toThrow(/Mou Test is on hold/);
    expect((await slipOf("Farah")).paid).toBe("0.00");
    await payTo([both[0]!], { paidOn: "2026-12-01" });
    expect((await slipOf("Farah")).left).toBe("0.00");
  });

  it("a cancelled payment stays on record and is owed again", async () => {
    const { id } = await slipOf("Farah");
    const [payment] = (await month()).payments.filter((p) => p.slipId === id);
    await payrollMoneyService.cancel(scope, admin, payment!.id, "Wrong person");
    await expect(payrollMoneyService.cancel(scope, admin, payment!.id, "Again")).rejects.toThrow(/already cancelled/);
    expect((await slipOf("Farah")).left).toBe("32550.00");
    const { lines } = await payrollBooksService.ledgerLines(scope, adminUserId, { staffId: ids.Farah, show: "all", page: 1, pageSize: 50 });
    expect(lines.map((l) => [l.kind, l.due])).toEqual([["month_added", "32550.00"], ["payment", "0.00"], ["payment_cancelled", "32550.00"]]);
  });

  it("money owed from before mskool is paid, changed and closed on its own", async () => {
    const tapan = (await payrollBooksService.dues(scope, adminUserId)).dues.find((d) => d.staffId === ids.Tapan)!;
    expect(tapan).toMatchObject({ kind: "opening", left: "8500.00", month: null });
    await payrollMoneyService.changeOpeningDue(scope, admin, { openingDueId: tapan.id, amount: "9000", note: "Part of March" });
    await payTo([{ kind: "opening", id: tapan.id, amount: "4000" }], { paidOn: "2026-12-01" });
    await expect(payrollMoneyService.changeOpeningDue(scope, admin, { openingDueId: tapan.id, amount: "8500" })).rejects.toThrow(/already paid/);
    await payrollMoneyService.closeOpeningDue(scope, admin, tapan.id, "Settled in person");
    expect((await payrollBooksService.dues(scope, adminUserId)).dues.some((d) => d.staffId === ids.Tapan)).toBe(false);
  });

  it("what isn't paid moves to salary due when the next month is added", async () => {
    clock("2026-12-31");
    await expect(payrollService.addMonthNow(scope, admin, "2027-01")).rejects.toThrow(/Add December first/);
    clock("2027-01-01");
    await payrollService.runDueSweep([scope.schoolId!, otherScope.schoolId!]);
    const info = await payrollBooksService.info(scope);
    expect(info.latestMonth).toBe("2026-12");
    const { dues } = await payrollBooksService.dues(scope, adminUserId);
    expect(dues.find((d) => d.staffId === ids.Mou)).toMatchObject({ month: "2026-11", held: true, left: "19610.00", note: "Waiting for new bank details" });
    // Sunita left in November, so December has nothing for her; her November is still owed.
    const december = await month();
    expect(december.slips.some((s) => s.staffId === ids.Sunita)).toBe(false);
    expect(dues.find((d) => d.staffId === ids.Sunita)?.left).toBe("13230.00");
    expect((await slipOf("Kavita", "2026-12")).net).toBe("31050.00");
    // Her ledger starts and ends where the working rows say.
    const { opening, lines } = await payrollBooksService.ledgerLines(scope, adminUserId, { staffId: ids.Sunita, show: "all", page: 1, pageSize: 50 });
    expect(opening).toEqual({ due: "0.00", advance: "0.00" });
    expect(lines.at(-1)).toMatchObject({ due: "13230.00", advance: "0.00", dueChange: "13230.00", advanceChange: "-3000.00" });
  });

  it("pays someone's older months and this one together, each against its own month", async () => {
    const person = await payrollBooksService.person(scope, adminUserId, ids.Sourav!);
    expect(person.dues.map((d) => d.month)).toEqual(["2026-11", "2026-12"]);
    const { recorded } = await payTo(person.dues.map((d) => ({ kind: d.kind, id: d.id, amount: d.left })), { paidOn: "2027-01-01" });
    expect(recorded).toBe(2);
    expect((await payrollBooksService.person(scope, adminUserId, ids.Sourav!)).dues).toEqual([]);
  });

  it("a person who moved branch is paid once, and their advance follows them", async () => {
    await payrollMoneyService.giveAdvance(scope, admin, { staffId: ids.Mina!, amount: "2000", givenOn: "2027-01-01", monthly: "2000", takeBackFrom: "2027-01" });
    await db.update(staff).set({ schoolId: otherScope.schoolId! }).where(eq(staff.id, ids.Mina!));
    await payrollService.start(otherScope, admin, { firstMonth: "2026-12", dueDay: 1, way: "track", people: [] });
    // December is already in the first branch, so the second adds nothing for her.
    expect((await payrollBooksService.month(otherScope, adminUserId, {})).slips).toEqual([]);
    clock("2027-02-01");
    await payrollService.runDueSweep([scope.schoolId!, otherScope.schoolId!]);
    expect((await payrollBooksService.month(otherScope, adminUserId, {})).slips).toMatchObject([{ staffId: ids.Mina, advance: "2000.00", net: "14790.00" }]);
    expect((await month()).slips.some((s) => s.staffId === ids.Mina)).toBe(false);
    expect((await payrollBooksService.advances(scope, adminUserId)).advances.find((a) => a.staffId === ids.Mina)?.owed).toBe("0.00");
    await ledgerAgrees(otherScope);
  });

  it("a suspended person waits for the office to choose", async () => {
    await db.update(staff).set({ status: "suspended" }).where(eq(staff.id, ids.Ritika!));
    clock("2027-03-01");
    await payrollService.addDueMonths(scope);
    expect((await month()).waiting.find((w) => w.staffId === ids.Ritika)).toMatchObject({ reason: "suspended", net: "30050.00" });
    await payrollService.addToMonth(scope, admin, { staffId: ids.Ritika!, month: "2027-02", amount: "15025", reason: "Half pay while suspended" });
    expect((await slipOf("Ritika", "2027-02")).net).toBe("15025.00");
  });

  it("the year reads April to March", async () => {
    clock("2027-04-05");
    await payrollService.addDueMonths(scope);
    const last = await payrollBooksService.home(scope, adminUserId, { year: 2026 });
    expect(last.years).toEqual([2026, 2027]);
    // March's pay was added on 1 April and still belongs to the year it was earned in.
    expect(new Set(last.slips.map((s) => s.month))).toEqual(new Set(["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]));
    const now = await payrollBooksService.ledgerPeople(scope, adminUserId, { year: 2027 });
    const before = await payrollBooksService.ledgerPeople(scope, adminUserId, { year: 2026 });
    expect(now.totals.start).toBe(before.totals.due);
    expect(now.totals.added).toBe("0.00");
  });

  it("prints slips and a ledger", async () => {
    const slips = (await month("2026-11")).slips.map((s) => s.id);
    const doc = await payrollBooksService.printSlips(scope, adminUserId, slips);
    expect(doc.html.match(/class="slip"/g)).toHaveLength(slips.length);
    expect(doc.html).toContain("Salary slip, November 2026");
    const ledger = await payrollBooksService.printLedger(scope, adminUserId, { staffId: ids.Sunita!, year: 2026 });
    expect(ledger.html).toContain("Owed at the start");
    expect(ledger.fileName).toBe("Salary-ledger-Sunita-Test.pdf");
  });
});

describe("who may do what", () => {
  const at = () => ({ organizationId: scope.organizationId, schoolId: scope.schoolId! });
  const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
  const grant = async (permissions: ("payroll:read" | "payroll:manage" | "payroll:pay")[]) => {
    for (const permission of permissions) {
      await db.insert(orgRolePermissions).values({ organizationId: scope.organizationId, roleType: "accountant", permission }).onConflictDoNothing();
    }
    await invalidateUserAuthCache(clerkUserId);
  };
  beforeAll(async () => {
    for (const permission of ["payroll:read", "payroll:manage", "payroll:pay"] as const) {
      await db.delete(orgRolePermissions).where(and(eq(orgRolePermissions.organizationId, scope.organizationId), eq(orgRolePermissions.roleType, "accountant"), eq(orgRolePermissions.permission, permission)));
    }
    await invalidateUserAuthCache(clerkUserId);
  });

  it("only the org admin starts with salaries", () => {
    for (const role of ROLE_TYPES) {
      expect(DEFAULT_ROLE_PERMISSIONS[role].some((p) => p.startsWith("payroll:")), role).toBe(role === "org_admin" || role === "school_admin");
    }
  });

  it("without the permission nothing opens; each one opens only its part", async () => {
    const call = callerOf(clerkUserId).payroll;
    await expect(call.info(at())).rejects.toThrow(/Missing permission/);
    await grant(["payroll:read"]);
    expect((await call.info(at())).latestMonth).toBe("2027-03");
    await expect(call.holdSlip({ ...at(), slipId: randomUUID(), reason: "Testing" })).rejects.toThrow(/Missing permission/);
    await grant(["payroll:manage"]);
    await expect(call.recordPayments({ ...at(), batchId: randomUUID(), paidOn: "2027-04-01", mode: "cash", targets: [{ kind: "month", id: randomUUID(), amount: "1" }] })).rejects.toThrow(/Missing permission/);
    // Holding it at one branch opens no other.
    await expect(call.info({ ...at(), schoolId: otherScope.schoolId! })).rejects.toThrow(/not at this school/);
    expect(await call.access(at())).toContainEqual({ name: "payroll-clerk", role: "accountant", read: true, manage: true, pay: false });
  });

  it("nobody but the org admin changes their own pay", async () => {
    const own = { staffId: ids.Tapan!, payKind: "monthly" as const, amount: "90000", pf: "0", esi: "0", professionalTax: "0", tds: "0", effectiveFrom: "2027-04-01" };
    await expect(payrollService.setSalary(scope, clerk, own)).rejects.toThrow(/your own pay/);
    await expect(payrollService.changeSlip(scope, clerk, { slipId: (await slipOf("Tapan", "2027-03")).id, amount: "90000", reason: "Bonus" })).rejects.toThrow(/your own pay/);
    await expect(payrollMoneyService.giveAdvance(scope, clerk, { staffId: ids.Tapan!, amount: "100", givenOn: "2027-04-01", monthly: "100", takeBackFrom: "2027-04" })).rejects.toThrow(/your own pay/);
    await payrollService.setSalary(scope, clerk, { ...own, staffId: ids.Arjun!, amount: "37000" });
  });

  it("another branch's people and slips can't be reached by id", async () => {
    const slip = await slipOf("Arjun", "2027-03");
    await expect(payrollService.changeSlip(otherScope, admin, { slipId: slip.id, amount: "1", reason: "No" })).rejects.toThrow(/wasn't found/);
    await expect(payrollBooksService.person(otherScope, adminUserId, ids.Arjun!)).rejects.toThrow(/not found/);
    await expect(payrollBooksService.info({ ...scope, classId: randomUUID() })).rejects.toThrow(/Pick a branch/);
  });

  it("the database refuses to edit the ledger or overpay a slip", async () => {
    // Drizzle wraps the driver's error; the trigger's own words are its cause.
    const causeOf = (p: Promise<unknown>) => p.then(() => "allowed", (e: Error) => `${e.message} ${(e.cause as Error | undefined)?.message ?? ""}`);
    const mine = eq(payrollLedgerEntries.schoolId, scope.schoolId!);
    expect(await causeOf(db.update(payrollLedgerEntries).set({ note: "x" }).where(mine))).toMatch(/append-only/);
    expect(await causeOf(db.delete(payrollLedgerEntries).where(mine))).toMatch(/append-only/);
    expect(await causeOf(db.update(salarySlips).set({ paid: "9999999" }).where(eq(salarySlips.schoolId, scope.schoolId!)))).toMatch(/paid_capped/);
    const payments = await db.select().from(salaryPayments).where(eq(salaryPayments.schoolId, scope.schoolId!));
    expect(payments.filter((p) => p.cancelledAt)).toHaveLength(1);
  });
});
