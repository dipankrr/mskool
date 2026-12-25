import {
  payrollAnswers,
  payrollLines,
  staff,
  staffAdvanceReturns,
  staffAdvances,
  staffBreaks,
  staffSalaries,
  type SlipDetail,
} from "@repo/db/schema";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DayBasis } from "./payroll-full-maths";
import type { PayMonth } from "./payroll-maths";
import type { Branch, Quote, Reader } from "./payroll-store";
import type { DayState } from "./staff-attendance-maths";

/**
 * EVERY PAY IS WORKED OUT TWICE (ADR-112). This is the second time, and it
 * exists to disagree. It reads the rows itself and counts the month one day at
 * a time, and uses nothing the first sum is made of: no `fullPay`, `payFor`,
 * `daysHere`, `inForce` or `breaksOf`. Do not share code between the two to
 * tidy up. A mistake in shared code would be in both, and nobody would see it.
 *
 * Money here is plain paise in a number, on purpose: the other one is BigInt.
 */

export type CheckFacts = {
  month: PayMonth;
  joined: string | null;
  left: string | null;
  /** Both ends included. */
  away: { from: string; to: string | null }[];
  stopped: { from: string; to: string | null }[];
  /** They were moved to another branch before this month began: only waiting amounts are paid here. */
  gone: boolean;
  salaries: { from: string; kind: "monthly" | "daily" | "none"; amount: number; pf: number; esi: number; professionalTax: number; tds: number }[];
  /** Null for a month that only tracks payments: nothing is cut for days there. */
  basis: DayBasis | null;
  /** Attendance by date, or null where days are typed. */
  attendance: ReadonlyMap<string, DayState> | null;
  typedDays: number | null;
  suspendedPay: "full" | "half" | "none" | null;
  lines: number[];
  advances: { owed: number; monthly: number; from: PayMonth }[];
  typedAdvance: number | null;
  /** Unused leave paid out on leaving, in days. */
  payOutDays: number;
};

export type SecondPay = { earned: number; change: number; pf: number; esi: number; professionalTax: number; tds: number; advance: number; net: number };

const isoDay = (month: PayMonth, day: number) => `${month}-${String(day).padStart(2, "0")}`;
const covers = (spans: CheckFacts["away"], date: string) => spans.some((s) => s.from <= date && (s.to ?? "9999-12-31") >= date);

/** Null when there is nothing to say: no salary typed, or days still to be typed. */
export function secondPay(f: CheckFacts): SecondPay | null {
  const length = new Date(Date.UTC(Number(f.month.slice(0, 4)), Number(f.month.slice(5, 7)), 0)).getUTCDate();
  const dates = Array.from({ length }, (_, i) => isoDay(f.month, i + 1));
  const here = f.gone ? [] : dates.filter((d) => !(f.joined && d < f.joined) && !(f.left && d > f.left) && !covers(f.away, d));
  const started = f.salaries.filter((s) => s.from <= dates.at(-1)!).sort((x, y) => (x.from < y.from ? -1 : 1));
  const last = started.at(-1);
  // Before the first salary ever typed, that first one counts.
  const salaryOf = (date: string) => started.filter((s) => s.from <= date).at(-1) ?? started[0]!;
  let change = f.lines.reduce((n, x) => n + x, 0);

  let earned = 0;
  if (here.length && !last) return null;
  if (here.length && last && last.kind !== "none") {
    const stop = f.basis === null ? [] : here.filter((d) => covers(f.stopped, d));
    if (stop.length && !f.suspendedPay) return null;
    const lost = f.suspendedPay === "none" ? 1 : f.suspendedPay === "half" ? 0.5 : 0;

    if (last.kind === "daily") {
      if (f.typedDays === null && !f.attendance) return null;
      if (f.typedDays !== null) earned = f.typedDays * last.amount * (stop.length === here.length ? 1 - lost : 1);
      else for (const d of here) earned += workedOn(f.attendance!.get(d)) * last.amount * (stop.includes(d) ? 1 - lost : 1);
    } else {
      const payOn = (d: string) => (salaryOf(d).kind === "monthly" ? salaryOf(d).amount : 0);
      const perDay = f.basis === "fixed_26" ? 26 : f.basis === "fixed_30" ? 30 : length;
      let base = 0;
      let cut = 0;
      let extra = 0;
      let ofStopped = 0;
      for (const d of here) {
        base += payOn(d) / length;
        if (stop.includes(d)) {
          ofStopped += payOn(d) / length;
          continue;
        }
        const day = f.basis === null ? undefined : f.attendance?.get(d);
        if (!day) continue;
        cut += (unpaidOn(day) * payOn(d)) / perDay;
        if (day.kind === "worked_off" && day.choice === "pay") extra += payOn(d) / perDay;
      }
      if (f.basis !== null && f.typedDays !== null) cut = (f.typedDays * payOn(here.at(-1)!)) / perDay;
      const after = Math.max(0, base - cut);
      if (stop.length === here.length || ofStopped > after) ofStopped = after;
      earned = after - ofStopped * lost + extra + (f.payOutDays * payOn(here.at(-1)!)) / perDay;
    }
  }

  // Monthly cuts are a part of pay: with nothing earned there are none.
  const plus = f.lines.filter((x) => x > 0).reduce((n, x) => n + x, 0);
  const cutting = Boolean(here.length && last && last.kind !== "none") && (f.basis === null ? earned : earned + plus) >= 50;
  let room = f.basis === null ? earned : Number.POSITIVE_INFINITY;
  const take = (typed: number | undefined) => {
    if (!cutting || !typed) return 0;
    const n = Math.min(typed, room);
    room -= n;
    return n;
  };
  const cuts = { pf: take(last?.pf), esi: take(last?.esi), professionalTax: take(last?.professionalTax), tds: take(last?.tds) };
  // A tracked month can't go below zero: what is left of a cut moves to the month after.
  if (f.basis === null) change = Math.max(change, -(earned - cuts.pf - cuts.esi - cuts.professionalTax - cuts.tds));
  const before = Math.max(0, earned + change - cuts.pf - cuts.esi - cuts.professionalTax - cuts.tds);

  const leaving = f.left !== null && f.left.slice(0, 7) <= f.month;
  const owed = f.advances.reduce((n, a) => n + a.owed, 0);
  const wanted = f.typedAdvance !== null ? Math.min(f.typedAdvance, owed) : f.advances.reduce((n, a) => n + (leaving ? a.owed : a.from <= f.month ? Math.min(a.owed, a.monthly) : 0), 0);
  const advance = Math.min(wanted, before);
  return { earned, change, ...cuts, advance, net: before - advance };
}

/** A day's work, for someone paid by the day. A day nobody marked counts until somebody says otherwise. */
function workedOn(day: DayState | undefined): number {
  if (!day) return 0;
  if (day.kind === "leave" || day.kind === "half") return 1 - (day.days ?? 1);
  return ["present", "on_duty", "late", "unmarked", "worked_off"].includes(day.kind) ? 1 : 0;
}

function unpaidOn(day: DayState): number {
  if (day.kind === "absent") return 1;
  return day.kind === "leave" || day.kind === "half" ? (day.days ?? 1) - (day.paid ?? 0) : 0;
}

export type FirstPay = {
  staffId: string;
  earned: bigint;
  change: bigint;
  pf: bigint;
  esi: bigint;
  professionalTax: bigint;
  tds: bigint;
  advance: bigint;
  net: bigint;
  /** What will be printed. Null in a tracked month. */
  detail: SlipDetail | null;
  attendance: ReadonlyMap<string, DayState> | null;
  payOutDays: number;
};

const paise = (text: string) => Math.round(Number(text) * 100);

/** Null when both agree. Every printed line is rounded to a rupee by itself, so half a rupee a line is allowed. */
export function disagreement(first: FirstPay, second: SecondPay | null): string | null {
  if (!second) return "the second sum has no pay for them";
  const n = (x: bigint) => Number(x);
  const slack = 50 * ((first.detail?.earnings.length ?? 0) + 3);
  const far = (x: bigint, y: number) => Math.abs(n(x) - y) > slack;
  if (far(first.earned, second.earned)) return `earned ${n(first.earned) / 100} and ${(second.earned / 100).toFixed(2)}`;
  if (far(first.change, second.change)) return `one-time amounts ${n(first.change) / 100} and ${second.change / 100}`;
  for (const k of ["pf", "esi", "professionalTax", "tds"] as const) if (far(first[k], second[k])) return `${k} ${n(first[k]) / 100} and ${second[k] / 100}`;
  if (far(first.advance, second.advance)) return `advance ${n(first.advance) / 100} and ${(second.advance / 100).toFixed(2)}`;
  if (far(first.net, second.net)) return `to pay ${n(first.net) / 100} and ${(second.net / 100).toFixed(2)}`;
  // These two are the first sum against itself, so they have to be exact.
  const own = first.earned + first.change - first.pf - first.esi - first.professionalTax - first.tds - first.advance;
  if (own !== first.net) return `the figures come to ${n(own) / 100}, the pay is ${n(first.net) / 100}`;
  if (first.detail) {
    const add = (lines: readonly { amount: string }[]) => lines.reduce((s, l) => s + paise(l.amount), 0);
    const printed = add(first.detail.earnings) - add(first.detail.deductions);
    if (printed !== n(first.net)) return `the printed lines come to ${printed / 100}, the pay is ${n(first.net) / 100}`;
  }
  return null;
}

/**
 * Check these people's pay for a month. Returns whoever the two sums disagree
 * about, with what the second one makes it. They can't be finalised until it is
 * settled; everybody else can.
 */
export async function checkPay(
  tx: Reader,
  b: Branch,
  month: PayMonth,
  basis: DayBasis | null,
  firsts: readonly FirstPay[],
  /** Days worked typed with this very save, for a tracked month. */
  daysWorked: number | null = null,
): Promise<Map<string, { net: string | null; why: string }>> {
  const out = new Map<string, { net: string | null; why: string }>();
  const ids = firsts.map((f) => f.staffId);
  if (!ids.length) return out;
  const org = b.organizationId;
  const [people, breaks, salaries, answers, lines, advances] = await Promise.all([
    tx.select({ id: staff.id, schoolId: staff.schoolId, joined: staff.dateOfJoining, left: staff.dateOfLeaving, status: staff.status }).from(staff).where(and(eq(staff.organizationId, org), inArray(staff.id, ids))),
    tx.select().from(staffBreaks).where(and(eq(staffBreaks.organizationId, org), inArray(staffBreaks.staffId, ids))),
    tx.select().from(staffSalaries).where(and(eq(staffSalaries.organizationId, org), inArray(staffSalaries.staffId, ids), isNull(staffSalaries.replacedAt))),
    basis === null ? [] : tx.select().from(payrollAnswers).where(and(eq(payrollAnswers.organizationId, org), eq(payrollAnswers.month, month), inArray(payrollAnswers.staffId, ids))),
    tx.select().from(payrollLines).where(and(eq(payrollLines.organizationId, org), eq(payrollLines.month, month), inArray(payrollLines.staffId, ids), isNull(payrollLines.removedAt))),
    tx
      .select({
        staffId: staffAdvances.staffId,
        monthly: staffAdvances.monthly,
        from: staffAdvances.takeBackFrom,
        owed: sql<string>`(${staffAdvances.amount} - coalesce((select sum(r.amount) from ${staffAdvanceReturns} r where r.advance_id = "staff_advances"."id"), 0))::text`,
      })
      .from(staffAdvances)
      .where(and(eq(staffAdvances.organizationId, org), inArray(staffAdvances.staffId, ids), isNull(staffAdvances.closedAt))),
  ]);

  for (const first of firsts) {
    const id = first.staffId;
    let second: SecondPay | null = null;
    let why: string | null;
    try {
      const person = people.find((p) => p.id === id)!;
      const own = breaks.filter((x) => x.staffId === id);
      const stopped = own.filter((x) => x.kind === "suspended").map((x) => ({ from: x.fromDate, to: x.toDate }));
      if (person.status === "suspended" && stopped.every((s) => s.to !== null)) stopped.push({ from: "0001-01-01", to: null });
      const answer = answers.find((a) => a.staffId === id);
      const typed = basis === null ? daysWorked : answer?.typedDays == null ? null : Number(answer.typedDays);
      second = secondPay({
        month,
        joined: person.joined,
        left: person.left,
        away: own.filter((x) => x.kind === "away").map((x) => ({ from: x.fromDate, to: x.toDate })),
        stopped,
        gone: person.schoolId !== b.schoolId && !own.some((x) => x.kind === "moved" && x.schoolId === b.schoolId && x.fromDate > `${month}-01`),
        salaries: salaries
          .filter((s) => s.staffId === id)
          .map((s) => ({ from: s.effectiveFrom, kind: s.payKind, amount: paise(s.amount), pf: paise(s.pf), esi: paise(s.esi), professionalTax: paise(s.professionalTax), tds: paise(s.tds) })),
        basis,
        attendance: first.attendance,
        // Typed days only count where attendance doesn't say.
        typedDays: first.attendance ? null : typed,
        suspendedPay: answer?.suspendedPay ?? null,
        lines: lines.filter((l) => l.staffId === id).map((l) => paise(l.amount)),
        advances: advances.filter((a) => a.staffId === id).map((a) => ({ owed: paise(a.owed), monthly: paise(a.monthly), from: a.from })),
        typedAdvance: answer?.advance == null ? null : paise(answer.advance),
        payOutDays: first.payOutDays,
      });
      why = disagreement(first, second);
    } catch (e) {
      // It couldn't be checked, which is not the same as being right.
      why = `the second sum failed: ${e instanceof Error ? e.message : String(e)}`;
    }
    if (why) {
      console.error(`[payroll] two sums disagree: school ${b.schoolId} staff ${id} month ${month}: ${why}`);
      out.set(id, { net: second && Number.isFinite(second.net) ? (Math.round(second.net / 100)).toFixed(2) : null, why });
    }
  }
  return out;
}

/** The same for a tracked month, which cuts nothing for days. Returns who can't be added until it is settled. */
export const checkQuotes = (tx: Reader, b: Branch, month: PayMonth, quotes: readonly Quote[], daysWorked?: number) =>
  checkPay(
    tx,
    b,
    month,
    null,
    quotes.flatMap(({ person, pay }) =>
      pay ? [{ staffId: person.staffId, ...pay.figures, change: pay.change, advance: pay.advance, net: pay.net, detail: null, attendance: null, payOutDays: 0 }] : [],
    ),
    daysWorked ?? null,
  );
