import { daysInMonth, isoOf, toCents } from "./fees-maths";

/**
 * PAYROLL MATHS (ADR-088). Pure: no database, no clock. Dates are ISO strings,
 * a pay month is "2026-11", money is BigInt paise and always whole rupees.
 */

export type PayMonth = string;
export type PayKind = "monthly" | "daily" | "none";

/** "27000.00" → "₹27,000". Only for the sentences the server writes. */
export function rs(amount: string | bigint): string {
  const cents = typeof amount === "bigint" ? amount : toCents(amount);
  const digits = ((cents < 0n ? -cents : cents) / 100n).toString();
  const rest = digits.slice(0, -3);
  return `${cents < 0n ? "-" : ""}₹${rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},` : ""}${digits.slice(-3)}`;
}

export function shiftMonth(month: PayMonth, by: number): PayMonth {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function monthStart(month: PayMonth): string {
  return `${month}-01`;
}

export function lengthOf(month: PayMonth): number {
  return daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
}

export function monthEnd(month: PayMonth): string {
  return `${month}-${String(lengthOf(month)).padStart(2, "0")}`;
}

/** The day a month's pay becomes due: `dueDay` of the month after. */
export function dueDateOf(month: PayMonth, dueDay: number): string {
  const next = shiftMonth(month, 1);
  return isoOf(Number(next.slice(0, 4)), Number(next.slice(5, 7)), dueDay);
}

/** Every month from `first` whose pay is due by `today`, oldest first. */
export function monthsDue(first: PayMonth, dueDay: number, today: string): PayMonth[] {
  const out: PayMonth[] = [];
  for (let m = first; dueDateOf(m, dueDay) <= today; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/** The financial year a month falls in, by its first calendar year: "2027-02" is 2026. */
export function yearOf(month: PayMonth): number {
  const year = Number(month.slice(0, 4));
  return Number(month.slice(5, 7)) >= 4 ? year : year - 1;
}

export type SalaryRow = {
  payKind: PayKind;
  amount: bigint;
  pf: bigint;
  esi: bigint;
  professionalTax: bigint;
  tds: bigint;
  effectiveFrom: string;
};

export type Deductions = Pick<SalaryRow, "pf" | "esi" | "professionalTax" | "tds">;

export type PayFigures = Deductions & {
  payKind: PayKind;
  salary: bigint;
  /** Days employed, or days worked when paid by the day. */
  days: number;
  daysInMonth: number;
  earned: bigint;
  /** Earned less the typed deductions, before any advance is taken back. */
  beforeAdvance: bigint;
};

export type PayResult =
  | { state: "ready"; figures: PayFigures }
  | { state: "no_salary" }
  | { state: "needs_days"; rate: bigint; maxDays: number }
  | { state: "not_paid" }
  | { state: "not_employed" };

/** Paise to the nearest whole rupee, halves up. `num / den` is an amount in paise. */
export function toRupee(num: bigint, den: bigint): bigint {
  const unit = den * 100n;
  return ((num * 2n + unit) / (unit * 2n)) * 100n;
}

/** The salaries that count in a month, oldest first. */
export function inForce(salaries: readonly SalaryRow[], month: PayMonth): SalaryRow[] {
  const end = monthEnd(month);
  const start = monthStart(month);
  const upTo = salaries
    .filter((s) => s.effectiveFrom <= end)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  // The one already running on the 1st, and any raise after it.
  const running = upTo.filter((s) => s.effectiveFrom <= start).length;
  return upTo.slice(Math.max(0, running - 1));
}

/** A stretch of days, both ends included. No `to` means it still goes on. */
export type Span = { from: string; to: string | null };
export const inSpan = (spans: readonly Span[], date: string): boolean => spans.some((s) => date >= s.from && (s.to === null || date <= s.to));
export const dateIn = (month: PayMonth, day: number): string => `${month}-${String(day).padStart(2, "0")}`;

/** The days of a month somebody was employed: from joining to leaving, less the time between leaving once and coming back (C14). */
export function daysHere(input: { month: PayMonth; joinedOn: string | null; leftOn: string | null; away?: readonly Span[] }): number[] {
  return Array.from({ length: lengthOf(input.month) }, (_, i) => i + 1).filter((d) => {
    const date = dateIn(input.month, d);
    return (!input.joinedOn || date >= input.joinedOn) && (!input.leftOn || date <= input.leftOn) && !inSpan(input.away ?? [], date);
  });
}

/** Whether any day they were here in the month was a suspended one, so the office says what those days pay (A14). */
export const suspendedIn = (person: { joinedOn: string | null; leftOn: string | null; away: readonly Span[]; suspensions: readonly Span[] }, month: PayMonth): boolean =>
  daysHere({ ...person, month }).some((d) => inSpan(person.suspensions, dateIn(month, d)));

/**
 * What one person earns in a month (rules S2, S4, T2, T5):
 *
 * - by the month: the salary, by calendar days when they joined or left part
 *   way, and each part at its own salary when a raise falls inside the month.
 *   A first salary typed with a start inside the month covers the days before
 *   it too, or a late-typed date would quietly lose someone part of their pay;
 * - by the day: rate x days worked, so it waits until the days are typed.
 *
 * Typed deductions are cut in full and never push the pay below zero.
 */
export function payFor(input: {
  month: PayMonth;
  joinedOn: string | null;
  leftOn: string | null;
  away?: readonly Span[];
  salaries: readonly SalaryRow[];
  daysWorked?: number | null;
}): PayResult {
  const { month } = input;
  const total = lengthOf(month);
  const here = daysHere(input);
  if (!here.length) return { state: "not_employed" };

  const rows = inForce(input.salaries, month);
  const last = rows.at(-1);
  if (!last) return { state: "no_salary" };
  if (last.payKind === "none") return { state: "not_paid" };

  const employed = here.length;

  let earned: bigint;
  let days: number;
  if (last.payKind === "daily") {
    if (input.daysWorked == null) return { state: "needs_days", rate: last.amount, maxDays: employed };
    days = input.daysWorked;
    earned = toRupee(last.amount * BigInt(Math.round(days * 2)), 2n);
  } else {
    days = employed;
    // Paise x days, one part per salary, divided once at the end so the parts
    // can never round away from the whole.
    let weighted = 0n;
    rows.forEach((row, i) => {
      const starts = i === 0 || row.effectiveFrom < monthStart(month) ? 1 : Number(row.effectiveFrom.slice(8, 10));
      const next = rows[i + 1];
      const ends = next ? Number(next.effectiveFrom.slice(8, 10)) - 1 : total;
      const n = here.filter((d) => d >= starts && d <= ends).length;
      if (row.payKind === "monthly") weighted += row.amount * BigInt(n);
    });
    earned = toRupee(weighted, BigInt(total));
  }

  let left = earned;
  const cut = (typed: bigint) => {
    const taken = typed < left ? typed : left;
    left -= taken;
    return taken;
  };
  const pf = cut(last.pf);
  const esi = cut(last.esi);
  const professionalTax = cut(last.professionalTax);
  const tds = cut(last.tds);

  return {
    state: "ready",
    figures: { payKind: last.payKind, salary: last.amount, days, daysInMonth: total, earned, pf, esi, professionalTax, tds, beforeAdvance: left },
  };
}

/** What a normal month pays: the salary less the typed deductions. Null when paid by the day. */
export function usualPay(salary: SalaryRow | null | undefined): bigint | null {
  if (!salary || salary.payKind !== "monthly") return null;
  const net = salary.amount - salary.pf - salary.esi - salary.professionalTax - salary.tds;
  return net > 0n ? net : 0n;
}

export type AdvancePlan = { id: string; owed: bigint; monthly: bigint; takeBackFrom: PayMonth };

/**
 * How much of each advance a month takes back (rules S8 to S10): the monthly
 * amount, oldest advance first, never more than is owed or than the pay left.
 * In someone's last month the whole balance comes out, as far as the pay goes.
 */
export function takeBack(advances: readonly AdvancePlan[], month: PayMonth, room: bigint, lastMonth: boolean): { id: string; amount: bigint }[] {
  const out: { id: string; amount: bigint }[] = [];
  let left = room;
  for (const a of advances) {
    if (left <= 0n) break;
    if (a.owed <= 0n || (!lastMonth && a.takeBackFrom > month)) continue;
    const wanted = lastMonth || a.monthly > a.owed ? a.owed : a.monthly;
    const amount = wanted < left ? wanted : left;
    out.push({ id: a.id, amount });
    left -= amount;
  }
  return out;
}

/** Share a typed total across advances, oldest first. Refuses more than is owed. */
export function spreadAcross(advances: readonly { id: string; owed: bigint }[], total: bigint): { id: string; amount: bigint }[] | null {
  let left = total;
  const out: { id: string; amount: bigint }[] = [];
  for (const a of advances) {
    const amount = a.owed < left ? a.owed : left;
    if (amount > 0n) out.push({ id: a.id, amount });
    left -= amount;
  }
  return left > 0n ? null : out;
}
