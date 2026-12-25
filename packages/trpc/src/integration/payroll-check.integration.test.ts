import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { payrollLedgerEntries, payrollMonths, salarySlips, staff } from "@repo/db/schema";
import { payrollBooksService, payrollMoneyService, payrollRunService, payrollService, type PayActor } from "@repo/services";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser } from "./world";

/**
 * PAYROLL BROKEN ON PURPOSE (ADR-112). Each test puts a mistake into the app or
 * the database and expects the app to notice by itself: nobody gets a wrong
 * slip, nothing half-done is kept, and everybody else can still be paid.
 */
type Money = { salary: bigint; earned: bigint; beforeAdvance: bigint };
type Line = { label: string; note: string | null; amount: bigint };
const broken = vi.hoisted(() => ({ full: 0n, track: 0n, salary: 0n }));
vi.mock("../../../services/src/payroll-full-maths", async (load) => {
  const real = await load<{ fullPay: (input: unknown) => { state: "ready"; pay: Money & { earnings: Line[] } } | { state: "other" } }>();
  return {
    ...real,
    // A sum that is wrong all the way through, so it still agrees with itself.
    fullPay: (input: unknown) => {
      const got = real.fullPay(input);
      if (!broken.full || got.state !== "ready" || got.pay.salary !== broken.salary) return got;
      const add = broken.full;
      return { ...got, pay: { ...got.pay, earned: got.pay.earned + add, beforeAdvance: got.pay.beforeAdvance + add, earnings: [...got.pay.earnings, { label: "Mistake", note: null, amount: add }] } };
    },
  };
});
vi.mock("../../../services/src/payroll-maths", async (load) => {
  const real = await load<{ payFor: (input: unknown) => { state: "ready"; figures: Money } | { state: "other" } }>();
  return {
    ...real,
    payFor: (input: unknown) => {
      const got = real.payFor(input);
      if (!broken.track || got.state !== "ready" || got.figures.salary !== broken.salary) return got;
      return { ...got, figures: { ...got.figures, earned: got.figures.earned + broken.track, beforeAdvance: got.figures.beforeAdvance + broken.track } };
    },
  };
});
vi.setConfig({ testTimeout: 120_000 });

const RUN = Date.now();
const NOV = "2026-11";
const CUTS = { pf: "0", esi: "0", professionalTax: "0", tds: "0" };
let orgId: string;
let admin: PayActor;
let scope: DataScope;
let asha: string;
let bela: string;
let n = 0;

const hire = async (name: string) => {
  n += 1;
  const [row] = await db
    .insert(staff)
    .values({ organizationId: orgId, schoolId: scope.schoolId!, employeeCode: `K${RUN}-${n}`, firstName: name, lastName: "Check", phone: String(RUN + n).slice(-10), dateOfJoining: "2022-04-01", teachesClasses: true })
    .returning();
  return row!.id;
};
const start = (way: "full" | "track") =>
  payrollService.start(scope, admin, {
    firstMonth: NOV,
    dueDay: 1,
    way,
    people: [
      { staffId: asha, payKind: "monthly", amount: "31000", advanceOwed: "0", salaryOwed: "0", ...CUTS },
      { staffId: bela, payKind: "monthly", amount: "20000", advanceOwed: "0", salaryOwed: "0", ...CUTS },
    ],
  });
const view = () => payrollBooksService.month(scope, admin.userId, { month: NOV });
const finalise = async () => {
  const d = (await view()).draft!;
  return payrollRunService.finalise(scope, admin, { month: NOV, people: d.ready, net: d.net });
};
const slips = () => db.select().from(salarySlips).where(eq(salarySlips.schoolId, scope.schoolId!));
const ledger = () => db.select().from(payrollLedgerEntries).where(eq(payrollLedgerEntries.schoolId, scope.schoolId!));
const monthsKept = () => db.select().from(payrollMonths).where(eq(payrollMonths.schoolId, scope.schoolId!));

/** The database itself changes what is saved for Asha, as a bug in a later version might. */
const tamper = async (table: string, change: string, when = "insert") => {
  await db.execute(sql.raw(`create or replace function pay_tamper() returns trigger language plpgsql as $$ begin if new.staff_id = '${asha}' then ${change} end if; return new; end $$`));
  await db.execute(sql.raw(`create trigger pay_tamper before ${when} on ${table} for each row execute function pay_tamper()`));
};
const TABLES = ["salary_slips", "payroll_ledger_entries", "salary_payments"];

beforeAll(async () => {
  orgId = (await findOrCreateOrganization("payroll-check-itg", "Payroll check ITG")).id;
  admin = { userId: (await findOrCreateUser("payroll-check-admin")).id, isOrgAdmin: true };
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120_000);
beforeEach(async () => {
  vi.setSystemTime(new Date("2026-11-24T06:00:00+05:30"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  n += 1;
  const school = await findOrCreateSchool(orgId, `K${RUN}${n}`.slice(-20), `Payroll check ${RUN} ${n}`);
  scope = { organizationId: orgId, schoolId: school.id, classId: null, sectionId: null };
  [asha, bela] = [await hire("Asha"), await hire("Bela")];
  broken.salary = 3_100_000n;
});
afterEach(async () => {
  broken.full = broken.track = 0n;
  vi.restoreAllMocks();
  for (const t of TABLES) await db.execute(sql.raw(`drop trigger if exists pay_tamper on ${t}`));
});
afterAll(() => {
  vi.useRealTimers();
});

describe("a mistake in how pay is worked out", () => {
  it("stops that person, with both amounts, and lets everybody else be paid", async () => {
    await start("full");
    vi.setSystemTime(new Date("2026-12-01T06:00:00+05:30"));
    broken.full = 50_000n;
    const { draft } = await view();
    const row = draft!.people.find((p) => p.staffId === asha)!;
    expect(row).toMatchObject({ problem: "mismatch", second: "31000.00" });
    expect(row.slip!.net).toBe("31500.00");
    expect(draft).toMatchObject({ toFix: 1, ready: 1, net: "20000.00" });
    expect(console.error).toHaveBeenCalled();
    await expect(finalise()).rejects.toThrow(/needs fixing/);
    expect(await slips()).toEqual([]);

    await payrollRunService.answer(scope, admin, { staffId: asha, month: NOV, heldReason: "Pay needs checking" });
    await finalise();
    expect((await slips()).map((s) => [s.staffId, s.net])).toEqual([[bela, "20000.00"]]);
    await expect(payrollRunService.finalisePerson(scope, admin, { staffId: asha, month: NOV })).rejects.toThrow(/worked out twice/);
    // Fixed in the app: they are paid like anyone else.
    broken.full = 0n;
    await payrollRunService.finalisePerson(scope, admin, { staffId: asha, month: NOV });
    expect((await slips()).find((s) => s.staffId === asha)!.net).toBe("31000.00");
  });

  it("is caught for a loss as well as a gain, and small rounding isn't", async () => {
    await start("full");
    vi.setSystemTime(new Date("2026-12-01T06:00:00+05:30"));
    broken.full = -50_000n;
    expect((await view()).draft!.toFix).toBe(1);
    broken.full = 0n;
    expect((await view()).draft!.toFix).toBe(0);
  });

  it("keeps them out of a month that only tracks payments", async () => {
    await start("track");
    broken.track = 50_000n;
    vi.setSystemTime(new Date("2026-12-01T06:00:00+05:30"));
    await payrollService.addDueMonths(scope);
    expect((await slips()).map((s) => s.staffId)).toEqual([bela]);
    expect((await view()).waiting).toMatchObject([{ staffId: asha, reason: "mismatch" }]);
    await expect(payrollService.addToMonth(scope, admin, { staffId: asha, month: NOV })).rejects.toThrow(/worked out twice/);
    broken.track = 0n;
    await payrollService.addToMonth(scope, admin, { staffId: asha, month: NOV });
    expect((await slips()).find((s) => s.staffId === asha)!.net).toBe("31000.00");
  });
});

describe("a mistake in what gets saved", () => {
  const cases: [string, string, string][] = [
    ["a slip changed so that it still adds up", "salary_slips", "new.net := new.net + 100; new.earned := new.earned + 100;"],
    ["a ledger line with another amount", "payroll_ledger_entries", "new.due_change := new.due_change + 100;"],
    ["a ledger line for another person's money", "payroll_ledger_entries", "new.advance_change := new.advance_change - 1;"],
  ];
  it.each(cases)("undoes the whole month for %s", async (_name, table, change) => {
    await start("full");
    vi.setSystemTime(new Date("2026-12-01T06:00:00+05:30"));
    const before = (await ledger()).length;
    await tamper(table, change);
    await expect(finalise()).rejects.toThrow(/nothing was saved/);
    expect([await slips(), await monthsKept(), (await ledger()).length]).toEqual([[], [], before]);
    await db.execute(sql.raw(`drop trigger pay_tamper on ${table}`));
    await finalise();
    expect((await slips()).map((s) => s.net).sort()).toEqual(["20000.00", "31000.00"]);
  });

  it("undoes a payment that was saved as less than what was paid", async () => {
    await start("full");
    vi.setSystemTime(new Date("2026-12-01T06:00:00+05:30"));
    await finalise();
    const slip = (await slips()).find((s) => s.staffId === asha)!;
    const pay = () => payrollMoneyService.record(scope, admin, { batchId: crypto.randomUUID(), paidOn: "2026-12-01", mode: "cash", targets: [{ kind: "month", id: slip.id, amount: "31000" }] });
    await tamper("salary_payments", "new.amount := new.amount - 1;");
    await expect(pay()).rejects.toThrow(/nothing was saved/);
    expect((await slips()).find((s) => s.staffId === asha)!.paid).toBe("0.00");
    await db.execute(sql.raw("drop trigger pay_tamper on salary_payments"));
    await pay();
    expect((await slips()).find((s) => s.staffId === asha)!.paid).toBe("31000.00");
  });

  it("doesn't stop the school for something that was wrong before", async () => {
    await start("full");
    vi.setSystemTime(new Date("2026-12-01T06:00:00+05:30"));
    await db.insert(payrollLedgerEntries).values({ organizationId: orgId, schoolId: scope.schoolId!, staffId: bela, kind: "opening_due", dueChange: "5.00", advanceChange: "0", entryDate: "2026-11-24" });
    await payrollRunService.answer(scope, admin, { staffId: asha, month: NOV, typedDays: 1 });
    await finalise();
    expect(await slips()).toHaveLength(2);
    expect(console.error).toHaveBeenCalled();
  });
});
