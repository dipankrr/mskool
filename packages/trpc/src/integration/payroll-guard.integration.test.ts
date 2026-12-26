import { randomUUID } from "node:crypto";

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { salarySlips, staff, staffAdvanceReturns } from "@repo/db/schema";
import { payrollBooksService, payrollMoneyService, payrollRunService, payrollService, staffCalendarService, staffService, type PayActor } from "@repo/services";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser } from "./world";

/**
 * PAYROLL AGAINST REAL LIFE: the same press sent twice, two people pressing at
 * once, a last day typed late, and a pay kind that changes next month. A fresh
 * school each time.
 */
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const NOV = "2026-11";
const DEC = "2026-12";
const SIX = [false, true, true, true, true, true, true];
const CUTS = { pf: "0", esi: "0", professionalTax: "0", tds: "0" };
const clock = (iso: string) => vi.setSystemTime(new Date(`${iso}T06:00:00+05:30`));
let orgId: string;
let admin: PayActor;
let scope: DataScope;
let n = 0;

const newSchool = async (): Promise<DataScope> => {
  n += 1;
  const school = await findOrCreateSchool(orgId, `G${RUN}${n}`.slice(-20), `Payroll guard ${RUN} ${n}`);
  return { organizationId: orgId, schoolId: school.id, classId: null, sectionId: null };
};
const hire = async (name: string, over: Partial<typeof staff.$inferInsert> = {}, at = scope) => {
  n += 1;
  const [row] = await db
    .insert(staff)
    .values({ organizationId: orgId, schoolId: at.schoolId!, employeeCode: `G${RUN}-${n}`, firstName: name, lastName: "Guard", phone: String(RUN + n).slice(-10), dateOfJoining: "2022-04-01", teachesClasses: true, ...over })
    .returning();
  return row!.id;
};
type Start = { way?: "full" | "track"; at?: DataScope };
const start = (people: { staffId: string; amount: string; payKind?: "monthly" | "daily"; advanceOwed?: string }[], { way = "full", at = scope }: Start = {}) =>
  payrollService.start(at, admin, { firstMonth: NOV, dueDay: 1, way, people: people.map((p) => ({ payKind: "monthly" as const, advanceOwed: "0", salaryOwed: "0", ...CUTS, ...p })) });
const view = (m: string, at = scope) => payrollBooksService.month(at, admin.userId, { month: m });
const finalise = async (m: string, at = scope) => {
  await payrollRunService.countUnmarked(at, { month: m, on: true });
  const d = (await view(m, at)).draft!;
  return payrollRunService.finalise(at, admin, { month: m, people: d.ready, net: d.net });
};
const slipOf = async (staffId: string, m: string) => (await view(m)).slips.find((s) => s.staffId === staffId);
const draftOf = async (staffId: string, m: string) => (await view(m)).draft?.people.find((p) => p.staffId === staffId);

beforeAll(async () => {
  orgId = (await findOrCreateOrganization("payroll-guard-itg", "Payroll guard ITG")).id;
  admin = { userId: (await findOrCreateUser("payroll-guard-admin")).id, isOrgAdmin: true };
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120_000);
beforeEach(async () => {
  clock("2026-11-24");
  scope = await newSchool();
});
afterAll(() => {
  vi.useRealTimers();
});

describe("the same press sent twice, after a reply was lost", () => {
  it("records an advance, cash back, a bonus and an old amount once each", async () => {
    const id = await hire("Asha");
    await start([{ staffId: id, amount: "30000" }]);
    const give = { id: randomUUID(), staffId: id, amount: "5000", givenOn: "2026-11-24", monthly: "1000", takeBackFrom: NOV };
    await payrollMoneyService.giveAdvance(scope, admin, give);
    await payrollMoneyService.giveAdvance(scope, admin, give);
    const { advances } = await payrollBooksService.advances(scope, admin.userId);
    expect(advances).toHaveLength(1);
    const back = { id: randomUUID(), advanceId: advances[0]!.id, amount: "2000", returnedOn: "2026-11-24" };
    await payrollMoneyService.returnAdvance(scope, admin, back);
    await payrollMoneyService.returnAdvance(scope, admin, back);
    const line = { id: randomUUID(), staffId: id, month: NOV, label: "Bonus", direction: "add" as const, amount: "1500" };
    await payrollRunService.addLine(scope, admin, line);
    await payrollRunService.addLine(scope, admin, line);
    const due = { id: randomUUID(), staffId: id, amount: "700" };
    await payrollMoneyService.addOpeningDue(scope, admin, due);
    await payrollMoneyService.addOpeningDue(scope, admin, due);

    expect((await payrollBooksService.advances(scope, admin.userId)).advances[0]!.owed).toBe("3000.00");
    expect((await draftOf(id, NOV))!.slip!.change).toBe("1500.00");
    const ledger = await payrollBooksService.ledgerPeople(scope, admin.userId, {});
    expect(ledger.totals).toMatchObject({ due: "700.00", advance: "3000.00" });
  });

  it("says so when the figure was changed before pressing again", async () => {
    const id = await hire("Bela");
    await start([{ staffId: id, amount: "30000" }]);
    const give = { id: randomUUID(), staffId: id, amount: "5000", givenOn: "2026-11-24", monthly: "1000", takeBackFrom: NOV };
    await payrollMoneyService.giveAdvance(scope, admin, give);
    await expect(payrollMoneyService.giveAdvance(scope, admin, { ...give, amount: "6000" })).rejects.toThrow(/already saved as ₹5,000/);
    clock("2026-12-01");
    await finalise(NOV);
    const slip = await slipOf(id, NOV);
    const pay = (amount: string) => ({ batchId: "0d1f7c0e-8f0a-4a4e-9a38-6f2f1b0c9d11".replace("0d1f7c0e", String(RUN).slice(-8)), paidOn: "2026-12-01", mode: "cash" as const, targets: [{ kind: "month" as const, id: slip!.id, amount }] });
    await payrollMoneyService.record(scope, admin, pay("10000"));
    expect(await payrollMoneyService.record(scope, admin, pay("10000"))).toEqual({ recorded: 1 });
    await expect(payrollMoneyService.record(scope, admin, pay("12000"))).rejects.toThrow(/already saved/);
    expect((await slipOf(id, NOV))!.paid).toBe("10000.00");
  });
});

describe("two people pressing at once", () => {
  it("finalises once, and pays once", async () => {
    const id = await hire("Chitra");
    await start([{ staffId: id, amount: "30000" }]);
    clock("2026-12-01");
    const done = await Promise.allSettled([finalise(NOV), finalise(NOV), finalise(NOV)]);
    expect(done.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    const slip = await slipOf(id, NOV);
    const pay = () => payrollMoneyService.record(scope, admin, { batchId: randomUUID(), paidOn: "2026-12-01", mode: "cash", targets: [{ kind: "month", id: slip!.id, amount: "30000" }] });
    const paid = await Promise.allSettled([pay(), pay(), pay()]);
    expect(paid.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    expect((await slipOf(id, NOV))!.paid).toBe("30000.00");
  });

  it("two branches finalising together never take one advance back twice", async () => {
    const other = await newSchool();
    const id = await hire("Deepa");
    const stays = await hire("Esha");
    const there = await hire("Farida", {}, other);
    await start([{ staffId: id, amount: "30000", advanceOwed: "4000" }, { staffId: stays, amount: "20000" }]);
    await start([{ staffId: there, amount: "20000" }], { at: other });
    clock("2026-12-01");
    await finalise(NOV);
    await db.update(staff).set({ schoolId: other.schoolId! }).where(eq(staff.id, id));
    await finalise(NOV, other);
    const slips = await db.select().from(salarySlips).where(and(eq(salarySlips.staffId, id), isNull(salarySlips.voidedAt)));
    expect(slips.map((s) => [s.month, s.net])).toEqual([[NOV, "26000.00"]]);
    const back = await db.select().from(staffAdvanceReturns).innerJoin(salarySlips, eq(salarySlips.id, staffAdvanceReturns.slipId)).where(eq(salarySlips.staffId, id));
    expect(back.map((x) => x.staff_advance_returns.amount)).toEqual(["4000.00"]);
  });
});

describe("how they are paid changes next month", () => {
  it("this month still follows the pay it has now", async () => {
    const guard = await hire("Guard", { teachesClasses: false });
    const teacher = await hire("Teacher");
    await staffCalendarService.start(scope, admin.userId, { startsOn: "2026-11-10", weeks: { teaching: SIX, office: SIX } });
    await start([{ staffId: guard, amount: "500", payKind: "daily" }, { staffId: teacher, amount: "30000" }]);
    await payrollService.setSalary(scope, admin, { staffId: guard, payKind: "monthly", amount: "12000", ...CUTS, effectiveFrom: "2026-12-01" });
    await payrollService.setSalary(scope, admin, { staffId: teacher, payKind: "daily", amount: "900", ...CUTS, effectiveFrom: "2026-12-01" });
    clock("2026-12-01");
    // Attendance began on the 10th, so the guard's days before it are nobody's guess: they are asked for.
    expect((await draftOf(guard, NOV))!.problem).toBe("needs_days");
    expect((await draftOf(teacher, NOV))!.slip).toMatchObject({ payKind: "monthly", earned: "30000.00" });
    expect((await draftOf(teacher, NOV))!.slip!.detail!.strip).not.toBeNull();
  });
});

describe("somebody left, and the office records it later", () => {
  it("is paid to the last day they worked, not to the day it was typed", async () => {
    const id = await hire("Gita");
    const stays = await hire("Hema");
    await start([{ staffId: id, amount: "30000" }, { staffId: stays, amount: "20000" }]);
    clock("2026-12-03");
    await staffService.deactivateStaff(scope, id, { status: "resigned", lastDay: "2026-11-20" }, admin.userId);
    expect((await draftOf(id, NOV))!.slip!.earned).toBe("20000.00");
    await expect(staffService.deactivateStaff(scope, stays, { status: "resigned", lastDay: "2026-12-09" }, admin.userId)).rejects.toThrow(/after today/);
    await expect(staffService.deactivateStaff(scope, stays, { status: "resigned", lastDay: "2021-12-09" }, admin.userId)).rejects.toThrow(/before they joined/);
  });

  it("offers the difference when the month is already final, once", async () => {
    const id = await hire("Indu");
    const stays = await hire("Jaya");
    await start([{ staffId: id, amount: "30000" }, { staffId: stays, amount: "20000" }]);
    clock("2026-12-03");
    await finalise(NOV);
    expect((await view(DEC)).changed).toEqual([]);
    await staffService.deactivateStaff(scope, id, { status: "resigned", lastDay: "2026-11-20" }, admin.userId);
    expect((await view(DEC)).changed).toEqual([{ staffId: id, month: NOV, slipId: expect.any(String), was: "30000.00", now: "20000.00", amount: "-10000.00", fix: "again" }]);
    // November's own page says so too, before anybody pays it.
    expect((await view(NOV)).changed).toEqual((await view(DEC)).changed);
    // There is no December pay to cut it from, so the unpaid slip itself is worked out again.
    await payrollRunService.finalisePerson(scope, admin, { staffId: id, month: NOV, again: true });
    expect((await slipOf(id, NOV))).toMatchObject({ net: "20000.00", left: "20000.00" });
    expect((await view(DEC)).changed).toEqual([]);
    await expect(payrollRunService.finalisePerson(scope, admin, { staffId: stays, month: NOV, again: true })).rejects.toThrow(/already finalised/);
  });

  it("isn't offered again when an advance the month took back from was closed since", async () => {
    const id = await hire("Oli");
    await start([{ staffId: id, amount: "30000" }]);
    await payrollMoneyService.giveAdvance(scope, admin, { id: randomUUID(), staffId: id, amount: "8000", givenOn: "2026-11-10", monthly: "5000", takeBackFrom: NOV });
    clock("2026-12-03");
    await finalise(NOV);
    const [advance] = (await payrollBooksService.advances(scope, admin.userId)).advances;
    await payrollMoneyService.closeAdvance(scope, admin, advance!.id, "Let go");
    await staffService.deactivateStaff(scope, id, { status: "resigned", lastDay: "2026-11-20" }, admin.userId);
    expect((await view(DEC)).changed).toMatchObject([{ staffId: id, amount: "-10000.00", fix: "settle" }]);
    // The settlement would have them paid in full, so it says so too, also on paper.
    expect((await payrollBooksService.printSettlement(scope, admin.userId, id)).html).toContain("It should be ₹10,000 less");
    expect((await payrollBooksService.settlement(scope, admin.userId, id)).changed).toEqual([{ month: NOV, amount: "-10000.00" }]);
  });

  it("is left to settle by hand once they have the money, and the slip goes when they left before the month", async () => {
    const paid = await hire("Lata");
    const never = await hire("Mina");
    await start([{ staffId: paid, amount: "30000" }, { staffId: never, amount: "20000" }]);
    clock("2026-12-03");
    await finalise(NOV);
    const slip = await slipOf(paid, NOV);
    await payrollMoneyService.record(scope, admin, { batchId: randomUUID(), paidOn: "2026-12-02", mode: "cash", targets: [{ kind: "month", id: slip!.id, amount: "30000" }] });
    await staffService.deactivateStaff(scope, paid, { status: "resigned", lastDay: "2026-11-20" }, admin.userId);
    await staffService.deactivateStaff(scope, never, { status: "resigned", lastDay: "2026-10-20" }, admin.userId);
    const { changed } = await view(DEC);
    expect(changed.map((x) => [x.staffId, x.now, x.fix]).sort()).toEqual([[paid, "20000.00", "settle"], [never, "0.00", "again"]].sort());
    await expect(payrollRunService.finalisePerson(scope, admin, { staffId: paid, month: NOV, again: true })).rejects.toThrow(/has been paid/);
    await payrollRunService.finalisePerson(scope, admin, { staffId: never, month: NOV, again: true });
    expect(await slipOf(never, NOV)).toBeUndefined();
    expect((await payrollBooksService.ledgerPeople(scope, admin.userId, {})).totals.due).toBe("0.00");
  });

  it("adds a line to the next month for someone still working", async () => {
    const id = await hire("Nila", { dateOfJoining: "2026-11-11" });
    await start([{ staffId: id, amount: "30000" }]);
    clock("2026-12-03");
    await finalise(NOV);
    await db.update(staff).set({ dateOfJoining: "2026-11-01" }).where(eq(staff.id, id));
    expect((await view(DEC)).changed).toMatchObject([{ was: "20000.00", now: "30000.00", amount: "10000.00", fix: "line" }]);
    await payrollRunService.addLine(scope, admin, { staffId: id, month: DEC, label: "Joined 1 Nov", direction: "add", amount: "10000", forMonth: NOV });
    expect((await view(DEC)).changed).toEqual([]);
  });

  it("shows it on the month itself when the school only tracks", async () => {
    const id = await hire("Kavya");
    await start([{ staffId: id, amount: "30000" }], { way: "track" });
    clock("2026-12-03");
    await payrollService.addDueMonths(scope);
    await staffService.deactivateStaff(scope, id, { status: "resigned", lastDay: "2026-11-20" }, admin.userId);
    const { changed, slips } = await view(NOV);
    expect(changed).toEqual([{ staffId: id, month: NOV, slipId: slips[0]!.id, was: "30000.00", now: "20000.00", amount: "-10000.00", fix: "slip" }]);
    expect((await payrollBooksService.settlement(scope, admin.userId, id)).changed).toEqual([{ month: NOV, amount: "-10000.00" }]);
    await payrollService.changeSlip(scope, admin, { slipId: slips[0]!.id, amount: "20000", reason: "Left 20 Nov" });
    expect((await view(NOV)).changed).toEqual([]);
  });
});
