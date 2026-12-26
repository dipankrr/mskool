import { describe, expect, it } from "vitest";

import { disagreement, secondPay, type CheckFacts, type FirstPay } from "./payroll-check";
import { fullPay, payDay, type FullInput } from "./payroll-full-maths";
import { monthEnd, payFor, takeBack } from "./payroll-maths";
import type { DayState } from "./staff-attendance-maths";

/**
 * Both sums over thousands of made-up months. They share no code, so the only
 * way they agree is by both being right about the rules.
 */
function dice(seed: number) {
  let a = seed >>> 0;
  const roll = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(roll() * (hi - lo + 1));
  return { int, chance: (p: number) => roll() < p, pick: <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]! };
}

const MONTHS = ["2026-11", "2026-12", "2027-02", "2028-02"];
const big = (n: number) => BigInt(n);

function made(seed: number): { facts: CheckFacts; input: FullInput } {
  const r = dice(seed);
  const month = r.pick(MONTHS);
  const length = Number(monthEnd(month).slice(8));
  const at = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
  const joined = r.pick([null, "2022-04-01", "2022-04-01", at(r.int(1, 14))]);
  const left = r.chance(0.25) ? at(r.int(15, length)) : null;
  const span = () => {
    const from = r.int(2, length - 1);
    return { from: at(from), to: r.chance(0.7) ? at(r.int(from, length)) : null };
  };
  const away = r.chance(0.2) ? [{ from: at(r.int(3, 8)), to: at(r.int(9, 14)) }] : [];
  const stopped = r.chance(0.3) ? [span()] : [];
  const kind = r.chance(0.75) ? ("monthly" as const) : ("daily" as const);
  const salary = (from: string, k: "monthly" | "daily" | "none") => {
    const cut = (most: number) => (k === "monthly" && r.chance(0.4) ? r.int(1, most) * 100 * 100 : 0);
    return { from, kind: k, amount: (k === "daily" ? r.int(300, 1500) : k === "monthly" ? r.int(4000, 90000) : 0) * 100, pf: cut(18), esi: cut(3), professionalTax: cut(2), tds: cut(20) };
  };
  const salaries = [salary("2022-04-01", r.chance(0.95) ? kind : "none")];
  if (r.chance(0.35)) salaries.push(salary(kind === "daily" ? at(1) : at(r.int(1, length)), kind));
  const state = (): DayState =>
    r.pick<DayState>([
      { kind: "present" }, { kind: "present" }, { kind: "present" }, { kind: "present" }, { kind: "late", minutes: 9 }, { kind: "on_duty" }, { kind: "unmarked" }, { kind: "absent" }, { kind: "off" }, { kind: "off" },
      { kind: "worked_off", choice: "pay" }, { kind: "worked_off", choice: "note" }, { kind: "leave", days: 1, paid: r.pick([0, 0.5, 1]) }, { kind: "half", days: 0.5, paid: r.pick([0, 0.5]) },
    ]);
  const attendance = r.chance(0.6) ? new Map(Array.from({ length }, (_, i) => [at(i + 1), state()])) : null;
  const typedDays = attendance ? null : kind === "daily" ? r.int(0, 40) / 2 : r.chance(0.5) ? r.int(0, 16) / 2 : null;
  const lines = Array.from({ length: r.pick([0, 0, 1, 2]) }, () => r.int(-20, 60) * 10_000).filter(Boolean);
  const suspendedPay = r.pick(["full", "half", "none"] as const);
  const basis = r.pick(["month", "fixed_30", "fixed_26"] as const);
  const payOutDays = left && kind === "monthly" && r.chance(0.5) ? r.int(1, 20) / 2 : 0;
  return {
    facts: { month, joined, left, away, stopped, gone: false, salaries, basis, attendance, typedDays, suspendedPay, lines, advances: [{ owed: r.int(1, 90) * 10_000, monthly: r.int(1, 30) * 10_000, from: r.pick([month, "2026-10", "2029-01"]) }], typedAdvance: r.chance(0.2) ? r.int(0, 50) * 10_000 : null, payOutDays },
    input: {
      month,
      joinedOn: joined,
      leftOn: left,
      away,
      salaries: salaries.map((s) => ({ payKind: s.kind, amount: big(s.amount), pf: big(s.pf), esi: big(s.esi), professionalTax: big(s.professionalTax), tds: big(s.tds), effectiveFrom: s.from })),
      basis,
      // Days outside the job never reach the first sum as anything but "out".
      days: attendance ? [...attendance].map(([date, s]) => payDay(date, outside(date, joined, left, away) ? { kind: "out" } : s)) : null,
      typedDays,
      suspended: stopped,
      suspendedPay,
      lines: lines.map((amount) => ({ kind: "one_time" as const, label: "Line", note: null, amount: big(amount) })),
      payOut: payOutDays ? { name: "Casual", days: payOutDays } : null,
    },
  };
}
const outside = (d: string, joined: string | null, left: string | null, away: { from: string; to: string | null }[]) => (joined !== null && d < joined) || (left !== null && d > left) || away.some((a) => d >= a.from && d <= a.to!);

function first({ facts, input }: ReturnType<typeof made>): FirstPay | null {
  const got = fullPay(input);
  if (got.state !== "ready" || got.pay.short > 0n) return null;
  const p = got.pay;
  const plans = facts.advances.map((a, i) => ({ id: String(i), owed: big(a.owed), monthly: big(a.monthly), takeBackFrom: a.from }));
  const owed = plans.reduce((n, a) => n + a.owed, 0n);
  const least = (...xs: bigint[]) => xs.reduce((a, b) => (a < b ? a : b));
  const advance = facts.typedAdvance !== null ? least(big(facts.typedAdvance), owed, p.beforeAdvance) : takeBack(plans, facts.month, p.beforeAdvance, facts.left !== null).reduce((n, x) => n + x.amount, 0n);
  const text = (l: { label: string; note: string | null; amount: bigint }) => ({ label: l.label, note: l.note, amount: String(Number(l.amount) / 100) });
  const detail = { full: "0", employed: "0", earnings: p.earnings.map(text), deductions: [...p.deductions.map(text), { label: "Advance", note: null, amount: String(Number(advance) / 100) }], worked: null, paidLeave: null, late: null, unpaid: 0, notEmployed: 0, strip: null };
  return { staffId: "x", ...p, advance, net: p.beforeAdvance - advance, detail, attendance: facts.attendance, payOutDays: facts.payOutDays };
}

describe("every pay is worked out twice", () => {
  it("both sums agree over 20,000 made-up months", () => {
    let compared = 0;
    for (let seed = 1; seed <= 20_000; seed++) {
      const m = made(seed);
      const one = first(m);
      if (!one) continue;
      compared += 1;
      const why = disagreement(one, secondPay(m.facts));
      if (why) throw new Error(`seed ${seed}: ${why}\n${JSON.stringify({ ...m.facts, attendance: [...(m.facts.attendance ?? [])].map(([d, s]) => `${d.slice(8)}${s.kind}${s.paid ?? ""}`) })}`);
    }
    expect(compared).toBeGreaterThan(15_000);
  });

  it("agrees for months that only track payments", () => {
    for (let seed = 1; seed <= 5_000; seed++) {
      const { facts, input } = made(seed);
      const got = payFor({ month: input.month, joinedOn: input.joinedOn, leftOn: input.leftOn, away: input.away, salaries: input.salaries, daysWorked: input.typedDays });
      if (got.state !== "ready") continue;
      const f = got.figures;
      const one: FirstPay = { staffId: "x", ...f, change: 0n, advance: 0n, net: f.beforeAdvance, detail: null, attendance: null, payOutDays: 0 };
      const why = disagreement(one, secondPay({ ...facts, basis: null, attendance: null, lines: [], advances: [], typedAdvance: null, payOutDays: 0 }));
      if (why) throw new Error(`seed ${seed}: ${why}`);
    }
  });

  it("sees a mistake in any part of the first sum", () => {
    let seen = 0;
    for (let seed = 1; seed <= 2_000; seed++) {
      const m = made(seed);
      const one = first(m);
      if (!one) continue;
      const second = secondPay(m.facts);
      // One rupee off in a total that no longer matches its lines, and more than rounding anywhere else.
      expect(disagreement({ ...one, net: one.net + 100n }, second)).not.toBeNull();
      const lot = 50n * BigInt(one.detail!.earnings.length + 4);
      for (const k of ["earned", "change", "pf", "esi", "professionalTax", "tds", "advance"] as const) expect(disagreement({ ...one, [k]: one[k] + lot }, second), `${seed} ${k}`).not.toBeNull();
      seen += 1;
    }
    expect(seen).toBeGreaterThan(1_000);
  });

  it("does not take a check that couldn't run for a pass", () => {
    const m = made(3);
    expect(disagreement(first(m) ?? ({ earned: 1n } as FirstPay), null)).not.toBeNull();
  });
});
