import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { arrearsFor, daysName, fullPay, payDay, unusedLeave, type FullInput, type PayDay } from "./payroll-full-maths";
import { takeBack, type SalaryRow } from "./payroll-maths";
import type { DayState } from "./staff-attendance-maths";

const rs = (n: number) => BigInt(n) * 100n;
const salary = (amount: number, over: Partial<Omit<SalaryRow, "amount">> = {}): SalaryRow => ({
  payKind: "monthly",
  pf: 0n,
  esi: 0n,
  professionalTax: 0n,
  tds: 0n,
  effectiveFrom: "2026-04-01",
  ...over,
  amount: rs(amount),
});
const cuts = (pf: number, pt: number) => ({ pf: rs(pf), professionalTax: rs(pt) });
const day = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
/** November with everyone present, apart from the days given. */
const november = (marks: Record<number, DayState> = {}, from = 1, to = 30): PayDay[] =>
  Array.from({ length: 30 }, (_, i) => payDay(day(i + 1), i + 1 < from || i + 1 > to ? { kind: "out" } : (marks[i + 1] ?? { kind: "present" })));
const ask = (over: Partial<FullInput>): FullInput => ({
  month: "2026-11",
  joinedOn: null,
  leftOn: null,
  salaries: [],
  basis: "month",
  days: november(),
  typedDays: null,
  suspended: [],
  suspendedPay: null,
  lines: [],
  payOut: null,
  ...over,
});
const pay = (over: Partial<FullInput>) => {
  const r = fullPay(ask(over));
  if (r.state !== "ready") throw new Error(`expected ready, got ${r.state}`);
  return r.pay;
};
const absent: DayState = { kind: "absent" };
const unpaidLeave: DayState = { kind: "leave", days: 1, paid: 0 };

describe("the sample month of the rules", () => {
  type Case = { over: Partial<FullInput>; added: number; advance?: number; net: number };
  const people: Record<string, Case> = {
    Ritika: { over: { salaries: [salary(32000, cuts(1800, 150))] }, added: 0, net: 30050 },
    Arjun: { over: { salaries: [salary(36000, cuts(1800, 150))], days: november({ 17: absent, 18: absent, 3: { kind: "late", minutes: 5 } }) }, added: -2400, net: 31650 },
    Farah: {
      over: { salaries: [salary(34500, cuts(1800, 150))], days: november({ 23: { kind: "leave", days: 1, paid: 1 }, 25: { kind: "leave", days: 1, paid: 1 }, 26: unpaidLeave }) },
      added: -1150,
      net: 31400,
    },
    Kavita: {
      over: { salaries: [salary(30000, cuts(1800, 150)), salary(33000, { ...cuts(1800, 150), effectiveFrom: day(16) })], days: november({ 19: { kind: "half", days: 0.5, paid: 0 } }) },
      added: -550,
      net: 29000,
    },
    Sourav: { over: { salaries: [salary(30000, cuts(1800, 150))] }, added: 0, net: 28050 },
    Mou: { over: { salaries: [salary(21000, cuts(1260, 130))] }, added: 0, net: 19610 },
    Sunita: { over: { salaries: [salary(27000, cuts(1620, 150))], leftOn: day(20), days: november({}, 1, 20) }, added: -9000, advance: 3000, net: 13230 },
    Imran: { over: { salaries: [salary(24000, cuts(1440, 130))], joinedOn: day(16), days: november({}, 16) }, added: -12000, net: 10430 },
    Priya: { over: { salaries: [salary(58000, cuts(1800, 200))] }, added: 0, net: 56000 },
    Tapan: { over: { salaries: [salary(28500, cuts(1710, 150))], days: november({ 20: { kind: "unmarked" } }) }, added: 0, net: 26640 },
    Mina: { over: { salaries: [salary(18000, cuts(1080, 130))], days: november({ 18: { kind: "half", days: 0.5, paid: 0.5 } }) }, added: 0, net: 16790 },
    Bimal: {
      over: { salaries: [salary(12000, cuts(0, 110))], days: november({ 9: { kind: "worked_off", choice: "pay" }, 15: { kind: "worked_off", choice: "pay" } }) },
      added: 800,
      advance: 1000,
      net: 11690,
    },
    Ramesh: { over: { salaries: [salary(450, { payKind: "daily" })], days: november(Object.fromEntries([1, 5, 6, 7, 8, 9, 10, 11, 15, 22, 29].map((d) => [d, { kind: "off" } as DayState]))) }, added: 0, net: 8550 },
  };

  it.each(Object.entries(people))("%s", (_name, c) => {
    const p = pay(c.over);
    expect(p.earned - p.full).toBe(rs(c.added));
    expect(p.beforeAdvance - rs(c.advance ?? 0)).toBe(rs(c.net));
  });

  it("adds up to what both mockups show", () => {
    const all = Object.values(people).map((c) => ({ p: pay(c.over), c }));
    expect(all.reduce((n, { p }) => n + p.earned, 0n)).toBe(rs(336750));
    expect(all.reduce((n, { c }) => n + c.net, 0)).toBe(313090);
  });

  it("says where each amount comes from", () => {
    expect(pay(people.Arjun!.over).earnings).toEqual([
      { label: "Monthly salary", note: null, amount: rs(36000) },
      { label: "Absent 2 days", note: "17 Nov, 18 Nov · ₹36,000 ÷ 30 × 2", amount: rs(-2400) },
    ]);
    expect(pay(people.Kavita!.over).earnings.map((l) => [l.label, l.note])).toEqual([
      ["Salary ₹30,000", "15 of 30 days"],
      ["Salary ₹33,000", "15 of 30 days"],
      ["Half day unpaid", "19 Nov · ₹33,000 ÷ 30 × ½"],
    ]);
    expect(pay(people.Sunita!.over).earnings[1]).toEqual({ label: "After leaving", note: "10 days, left 20 Nov", amount: rs(-9000) });
    expect(pay(people.Bimal!.over).earnings[1]).toEqual({ label: "Extra 2 days worked", note: "9 Nov, 15 Nov · days off", amount: rs(800) });
  });
});

describe("edge cases", () => {
  it("a fixed 26 costs more a day, and never more than the salary (P1)", () => {
    const s = [salary(26000)];
    expect(pay({ salaries: s, basis: "fixed_26", days: november({ 4: absent }) }).earned).toBe(rs(25000));
    const gone = november(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, absent])));
    expect(pay({ salaries: s, basis: "fixed_26", days: gone }).earned).toBe(0n);
  });

  it("someone who joins part-way is paid by calendar days whatever the setting (P1)", () => {
    expect(pay({ salaries: [salary(30000)], basis: "fixed_26", joinedOn: day(16), days: november({}, 16) }).earned).toBe(rs(15000));
  });

  it("joined and left in the same month", () => {
    const p = pay({ salaries: [salary(30000)], joinedOn: day(11), leftOn: day(20), days: november({}, 11, 20) });
    expect(p.earnings.map((l) => l.amount)).toEqual([rs(30000), rs(-10000), rs(-10000)]);
    expect(p.notEmployed).toBe(20);
  });

  it("no attendance: the typed days are cut (P12)", () => {
    const p = pay({ salaries: [salary(30000)], days: null, typedDays: 1.5 });
    expect(p.earned).toBe(rs(28500));
    expect(p.strip).toBeNull();
    expect(pay({ salaries: [salary(30000)], days: null }).earned).toBe(rs(30000));
  });

  it("paid by the day waits for days when there is no attendance", () => {
    const s = [salary(450, { payKind: "daily" })];
    expect(fullPay(ask({ salaries: s, days: null }))).toEqual({ state: "needs_days", rate: rs(450), maxDays: 30 });
    expect(pay({ salaries: s, days: null, typedDays: 18.5 }).earned).toBe(rs(8325));
  });

  it("deductions above the pay stop it, but a month with no pay has none (S9)", () => {
    const gone = november(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, absent])));
    const nothing = pay({ salaries: [salary(30000, cuts(1800, 150))], days: gone });
    expect([nothing.pf, nothing.short, nothing.beforeAdvance]).toEqual([0n, 0n, 0n]);
    const p = pay({ salaries: [salary(3000, cuts(1800, 150))], lines: [{ kind: "one_time", label: "Uniform", note: null, amount: rs(-1500) }] });
    expect([p.short, p.beforeAdvance]).toEqual([rs(450), 0n]);
  });

  it("suspended waits for an answer, then pays full, half or nothing (A14)", () => {
    const over = { salaries: [salary(30000, cuts(1800, 0))], suspended: [{ from: "2022-01-01", to: null }] };
    expect(fullPay(ask(over)).state).toBe("suspended");
    expect(pay({ ...over, suspendedPay: "full" }).beforeAdvance).toBe(rs(28200));
    expect(pay({ ...over, suspendedPay: "half" }).earned).toBe(rs(15000));
    expect(pay({ ...over, suspendedPay: "none" }).beforeAdvance).toBe(0n);
  });

  it("one-time amounts sit on their own side of the slip (S7)", () => {
    const p = pay({
      salaries: [salary(30000)],
      lines: [
        { kind: "one_time", label: "Festival bonus", note: null, amount: rs(2000) },
        { kind: "correction", label: "Was present on 18 Nov", note: "From November", amount: rs(1000) },
        { kind: "one_time", label: "Uniform", note: null, amount: rs(-500) },
      ],
    });
    expect([p.earned, p.change, p.beforeAdvance]).toEqual([rs(30000), rs(2500), rs(32500)]);
    expect(p.deductions).toEqual([{ label: "Uniform", note: "One time", amount: rs(500) }]);
  });

  it("unused leave is paid out to the half day (S11)", () => {
    expect(unusedLeave(10, 3, null, "2026-11-20")).toBe(3.5);
    expect(unusedLeave(10, 9, null, "2026-11-20")).toBe(0);
    expect(unusedLeave(12, 0, "2026-09-10", "2027-01-05")).toBe(5);
    expect(pay({ salaries: [salary(30000)], leftOn: day(20), days: november({}, 1, 20), payOut: { name: "Casual", days: 3.5 } }).earnings.at(-1)).toEqual({
      label: "Unused casual leave",
      note: "3½ days × ₹1,000",
      amount: rs(3500),
    });
  });

  it("arrears follow what the old month really paid (S3)", () => {
    const whole = { earned: rs(30000), employed: rs(30000) };
    expect(arrearsFor(whole, rs(30000), rs(33000))).toBe(rs(3000));
    expect(arrearsFor({ earned: rs(27000), employed: rs(30000) }, rs(30000), rs(33000))).toBe(rs(2700));
    expect(arrearsFor(whole, rs(33000), rs(30000))).toBe(rs(-3000));
  });

  it("names days the way people say them", () => {
    expect([0.5, 1, 1.5, 2].map(daysName)).toEqual(["half a day", "1 day", "1½ days", "2 days"]);
  });
});

const states = fc.constantFrom<DayState>(
  { kind: "present" },
  absent,
  unpaidLeave,
  { kind: "half", days: 0.5, paid: 0 },
  { kind: "half", days: 0.5, paid: 0.5 },
  { kind: "off" },
  { kind: "unmarked" },
  { kind: "worked_off", choice: "pay" },
);

describe("always true", () => {
  it("the lines add up, in whole rupees, and nobody's pay goes below zero", () => {
    fc.assert(
      fc.property(
        fc.array(states, { minLength: 30, maxLength: 30 }),
        fc.record({ first: fc.integer({ min: 1, max: 90000 }), second: fc.integer({ min: 1, max: 90000 }), raise: fc.integer({ min: 2, max: 30 }), pf: fc.integer({ min: 0, max: 2000 }) }),
        fc.record({ from: fc.integer({ min: 1, max: 15 }), to: fc.integer({ min: 15, max: 30 }) }),
        fc.constantFrom<FullInput["basis"]>("month", "fixed_30", "fixed_26"),
        fc.integer({ min: -3000, max: 3000 }).filter((n) => n !== 0),
        fc.integer({ min: 1, max: 20000 }),
        (marks, s, stay, basis, line, owed) => {
          const days = november(Object.fromEntries(marks.map((m, i) => [i + 1, m])), stay.from, stay.to);
          const p = pay({
            salaries: [salary(s.first, { pf: rs(s.pf) }), salary(s.second, { pf: rs(s.pf), effectiveFrom: day(s.raise) })],
            joinedOn: day(stay.from),
            leftOn: day(stay.to),
            basis,
            days,
            lines: [{ kind: "one_time", label: "Line", note: null, amount: rs(line) }],
          });
          const added = p.earnings.reduce((n, l) => n + l.amount, 0n);
          const taken = p.deductions.reduce((n, l) => n + l.amount, 0n);
          expect(added - taken).toBe(p.beforeAdvance - p.short);
          expect(p.earned - p.pf - p.esi - p.professionalTax - p.tds + p.change).toBe(p.beforeAdvance - p.short);
          expect(p.earned >= 0n).toBe(true);
          expect([...p.earnings, ...p.deductions].every((l) => l.amount % 100n === 0n)).toBe(true);
          const back = takeBack([{ id: "a", owed: rs(owed), monthly: rs(owed), takeBackFrom: "2026-01" }], "2026-11", p.beforeAdvance, false);
          expect(back.reduce((n, x) => n + x.amount, 0n) <= p.beforeAdvance).toBe(true);
        },
      ),
    );
  });
});
