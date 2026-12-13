import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { dueDateOf, monthsDue, payFor, shiftMonth, spreadAcross, takeBack, usualPay, yearOf, type SalaryRow } from "./payroll-maths";

const rs = (n: number) => BigInt(n) * 100n;
const salary = (over: Partial<Omit<SalaryRow, "amount">> & { amount: number }): SalaryRow => ({
  payKind: "monthly",
  pf: 0n,
  esi: 0n,
  professionalTax: 0n,
  tds: 0n,
  effectiveFrom: "2026-04-01",
  ...over,
  amount: rs(over.amount),
});
const november = { month: "2026-11", joinedOn: "2020-04-01", leftOn: null };
const ready = (r: ReturnType<typeof payFor>) => {
  if (r.state !== "ready") throw new Error(`expected ready, got ${r.state}`);
  return r.figures;
};

describe("pay months", () => {
  it("steps across years both ways", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-04", 11)).toBe("2027-03");
  });

  it("a month is due on the chosen day of the next one", () => {
    expect(dueDateOf("2026-12", 1)).toBe("2027-01-01");
    expect(monthsDue("2026-10", 1, "2026-11-30")).toEqual(["2026-10"]);
    expect(monthsDue("2026-10", 1, "2026-12-01")).toEqual(["2026-10", "2026-11"]);
    expect(monthsDue("2026-10", 7, "2026-12-01")).toEqual(["2026-10"]);
    expect(monthsDue("2027-01", 1, "2026-12-13")).toEqual([]);
  });

  it("the financial year runs April to March", () => {
    expect([yearOf("2026-03"), yearOf("2026-04"), yearOf("2027-03")]).toEqual([2025, 2026, 2026]);
  });
});

// The people of docs/design/staff-pay-rules.md, "Just tracking payments, November".
describe("what a month pays", () => {
  it("a full month is the salary less the typed cuts", () => {
    const f = ready(payFor({ ...november, salaries: [salary({ amount: 36000, pf: rs(1800), professionalTax: rs(150) })] }));
    expect(f.beforeAdvance).toBe(rs(34050));
    expect(f.days).toBe(30);
  });

  it("a raise inside the month pays each part at its own salary", () => {
    const salaries = [salary({ amount: 33000, effectiveFrom: "2026-11-16" }), salary({ amount: 30000 })];
    expect(ready(payFor({ ...november, salaries })).earned).toBe(rs(31500));
    // October, before the raise, keeps the old one.
    expect(ready(payFor({ ...november, month: "2026-10", salaries })).earned).toBe(rs(30000));
  });

  it("joining and leaving part way count calendar days, both ends included", () => {
    const salaries = [salary({ amount: 24000 })];
    expect(ready(payFor({ ...november, joinedOn: "2026-11-16", salaries })).earned).toBe(rs(12000));
    expect(ready(payFor({ ...november, leftOn: "2026-11-20", salaries: [salary({ amount: 27000 })] })).earned).toBe(rs(18000));
    expect(payFor({ ...november, joinedOn: "2026-12-01", salaries }).state).toBe("not_employed");
    expect(payFor({ ...november, leftOn: "2026-10-31", salaries }).state).toBe("not_employed");
  });

  it("a first salary that starts mid-month still covers the whole month", () => {
    expect(ready(payFor({ ...november, salaries: [salary({ amount: 30000, effectiveFrom: "2026-11-10" })] })).earned).toBe(rs(30000));
    expect(payFor({ ...november, salaries: [salary({ amount: 30000, effectiveFrom: "2026-12-01" })] }).state).toBe("no_salary");
  });

  it("paid by the day waits for the days, then multiplies, half days too", () => {
    const salaries = [salary({ amount: 450, payKind: "daily" })];
    expect(payFor({ ...november, salaries })).toEqual({ state: "needs_days", rate: rs(450), maxDays: 30 });
    expect(ready(payFor({ ...november, salaries, daysWorked: 19 })).earned).toBe(rs(8550));
    expect(ready(payFor({ ...november, salaries, daysWorked: 18.5 })).earned).toBe(rs(8325));
    expect(ready(payFor({ ...november, salaries, daysWorked: 0 })).earned).toBe(0n);
  });

  it("someone the school doesn't pay is left out, until a salary is typed", () => {
    expect(payFor({ ...november, salaries: [salary({ amount: 0, payKind: "none" })] }).state).toBe("not_paid");
  });

  it("cuts never take the pay below zero", () => {
    const f = ready(payFor({ ...november, joinedOn: "2026-11-30", salaries: [salary({ amount: 30000, pf: rs(1800), tds: rs(500) })] }));
    expect([f.earned, f.pf, f.tds, f.beforeAdvance]).toEqual([rs(1000), rs(1000), 0n, 0n]);
  });

  it("always whole rupees, never more than the highest salary, never below zero", () => {
    const day = fc.integer({ min: 1, max: 30 }).map((d) => `2026-11-${String(d).padStart(2, "0")}`);
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.record({ amount: fc.integer({ min: 1, max: 500000 }), from: day }), { minLength: 1, maxLength: 4, selector: (x) => x.from }),
        fc.option(day),
        fc.option(day),
        fc.integer({ min: 0, max: 60000 }),
        (rows, joinedOn, leftOn, pf) => {
          const salaries = rows.map((r) => salary({ amount: r.amount, effectiveFrom: r.from, pf: rs(pf) }));
          const r = payFor({ month: "2026-11", joinedOn, leftOn, salaries });
          if (r.state !== "ready") return r.state === "not_employed";
          const f = r.figures;
          const max = salaries.reduce((m, s) => (s.amount > m ? s.amount : m), 0n);
          return f.earned % 100n === 0n && f.earned >= 0n && f.earned <= max && f.beforeAdvance >= 0n && f.earned - f.pf === f.beforeAdvance;
        },
      ),
      { numRuns: 500 },
    );
  });
});

it("usual pay is what a normal month gives", () => {
  expect(usualPay(salary({ amount: 32000, pf: rs(1800), professionalTax: rs(150) }))).toBe(rs(30050));
  expect(usualPay(salary({ amount: 450, payKind: "daily" }))).toBeNull();
  expect(usualPay(null)).toBeNull();
});

describe("taking an advance back", () => {
  const plan = (id: string, owed: number, monthly: number, takeBackFrom = "2026-09") => ({ id, owed: rs(owed), monthly: rs(monthly), takeBackFrom });

  it("takes the monthly amount, from the month it starts", () => {
    expect(takeBack([plan("a", 3000, 1000)], "2026-11", rs(11890), false)).toEqual([{ id: "a", amount: rs(1000) }]);
    expect(takeBack([plan("a", 3000, 1000, "2026-12")], "2026-11", rs(11890), false)).toEqual([]);
  });

  it("never more than is owed, or than the pay", () => {
    expect(takeBack([plan("a", 400, 1000)], "2026-11", rs(9000), false)).toEqual([{ id: "a", amount: rs(400) }]);
    expect(takeBack([plan("a", 5000, 1000), plan("b", 5000, 1000)], "2026-11", rs(1500), false)).toEqual([
      { id: "a", amount: rs(1000) },
      { id: "b", amount: rs(500) },
    ]);
  });

  it("the last month takes the whole balance", () => {
    expect(takeBack([plan("a", 3000, 1000, "2027-01")], "2026-11", rs(16230), true)).toEqual([{ id: "a", amount: rs(3000) }]);
  });

  it("a typed amount is shared oldest first, and refused above what is owed", () => {
    const owed = [plan("a", 500, 1), plan("b", 800, 1)];
    expect(spreadAcross(owed, rs(700))).toEqual([{ id: "a", amount: rs(500) }, { id: "b", amount: rs(200) }]);
    expect(spreadAcross(owed, rs(1301))).toBeNull();
    expect(spreadAcross(owed, 0n)).toEqual([]);
  });
});
