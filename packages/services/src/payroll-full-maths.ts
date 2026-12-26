import type { DayState } from "./staff-attendance-maths";
import { dateIn, daysHere, inForce, inSpan, lengthOf, monthStart, rs, toRupee, type Deductions, type PayKind, type PayMonth, type SalaryRow, type Span } from "./payroll-maths";

/**
 * FULL PAYROLL, THE SUMS (ADR-091). Pure: facts in, one person's month out,
 * line by line. Numbers like S4 or P1 are rows of docs/design/staff-pay-rules.md.
 * Every line is rounded to the rupee by itself, so a slip always adds up (P13).
 */

export type DayBasis = "month" | "fixed_30" | "fixed_26";
export type SuspendedPay = "full" | "half" | "none";
export type Line = { label: string; note: string | null; amount: bigint };
export type ExtraLine = { kind: "one_time" | "arrears" | "correction" | "days"; label: string; note: string | null; amount: bigint };

/** What one day of attendance means for pay. */
export type PayDay = {
  date: string;
  worked: number;
  /** Paid leave. */
  leave: number;
  unpaid: number;
  why: "absent" | "leave" | "half" | null;
  /** Worked on a day off, and paid one more day for it (A7). */
  extra: boolean;
  late: boolean;
  unmarked: boolean;
  /** One letter for the strip: P T D X A V v H h O U F N, or - when not employed. */
  code: string;
};

const CODES: Partial<Record<DayState["kind"], string>> = { out: "-", off: "O", future: "F", unmarked: "U", present: "P", late: "T", absent: "A", on_duty: "D", worked_off: "X" };

export function payDay(date: string, s: DayState): PayDay {
  const day: PayDay = { date, worked: 0, leave: 0, unpaid: 0, why: null, extra: false, late: false, unmarked: false, code: CODES[s.kind] ?? "O" };
  switch (s.kind) {
    case "present":
    case "on_duty":
      return { ...day, worked: 1 };
    case "late":
      return { ...day, worked: 1, late: true };
    case "unmarked":
      // Counted as worked until somebody says otherwise (P3).
      return { ...day, worked: 1, unmarked: true };
    case "worked_off":
      return { ...day, worked: 1, extra: s.choice === "pay" };
    case "absent":
      return { ...day, unpaid: 1, why: "absent" };
    case "leave":
    case "half": {
      const days = s.days ?? 1;
      const unpaid = days - (s.paid ?? 0);
      const code = s.kind === "half" ? "H" : "V";
      return { ...day, worked: 1 - days, leave: days - unpaid, unpaid, why: unpaid ? (s.kind === "half" ? "half" : "leave") : null, code: unpaid ? code.toLowerCase() : code };
    }
    default:
      return day;
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayName = (date: string): string => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
/** 2 → "2 days", 1.5 → "1½ days", 0.5 → "half a day". */
export function daysName(n: number): string {
  if (n === 0.5) return "half a day";
  return `${half(n)} ${n === 1 ? "day" : "days"}`;
}
const half = (n: number) => (Number.isInteger(n) ? String(n) : `${Math.floor(n) || ""}½`);
const listed = (dates: readonly string[]) => (dates.length > 6 ? `${dates.slice(0, 5).map(dayName).join(", ")} and ${dates.length - 5} more` : dates.map(dayName).join(", "));
const sum = (lines: readonly { amount: bigint }[]) => lines.reduce((n, l) => n + l.amount, 0n);

/** A salary for `n` days, in halves: salary x n / basis. */
export function payForDays(salary: bigint, n: number, basisDays: number): bigint {
  return toRupee(salary * BigInt(Math.round(n * 2)), BigInt(basisDays * 2));
}

export const basisDaysOf = (basis: DayBasis, month: PayMonth): number => (basis === "month" ? lengthOf(month) : basis === "fixed_30" ? 30 : 26);

export type FullPay = Deductions & {
  payKind: PayKind;
  salary: bigint;
  days: number;
  daysInMonth: number;
  /** The month's salary before any cut, and the part of it for the days employed. */
  full: bigint;
  employed: bigint;
  /** After joining, leaving, unpaid and extra days. One-time amounts are in `change`. */
  earned: bigint;
  change: bigint;
  changeReason: string | null;
  earnings: Line[];
  deductions: Line[];
  beforeAdvance: bigint;
  /** How much the typed deductions are more than the pay. Stops the finalise (S9). */
  short: bigint;
  worked: number | null;
  paidLeave: number | null;
  late: number | null;
  unpaid: number;
  notEmployed: number;
  unmarked: string[];
  strip: string | null;
};

export type FullResult =
  | { state: "ready"; pay: FullPay }
  | { state: "no_salary" | "not_paid" | "not_employed" | "suspended" }
  | { state: "needs_days"; rate: bigint; maxDays: number };

export type FullInput = {
  month: PayMonth;
  joinedOn: string | null;
  leftOn: string | null;
  /** Between leaving once and coming back. */
  away?: readonly Span[];
  salaries: readonly SalaryRow[];
  basis: DayBasis;
  /** Every day of the month from attendance. Null where the office types the days (P12). */
  days: readonly PayDay[] | null;
  /** Unpaid days, or days worked for someone paid by the day. */
  typedDays: number | null;
  /** The suspended stretches. The office decides what those days pay, and only those (A14). */
  suspended: readonly Span[];
  suspendedPay: SuspendedPay | null;
  lines: readonly ExtraLine[];
  /** Days of leave paid out because they left (S11). */
  payOut: { name: string; days: number } | null;
};

export function fullPay(input: FullInput): FullResult {
  const { month } = input;
  const [start, total] = [monthStart(month), lengthOf(month)];
  const here = daysHere(input);
  const rows = inForce(input.salaries, month);
  const last = rows.at(-1);
  // Amounts typed for a month with no pay of its own are still paid: a correction for somebody who left.
  if (!here.length) return input.lines.length ? { state: "ready", pay: linesOnly(input, last) } : { state: "not_employed" };
  if (!last) return { state: "no_salary" };
  if (last.payKind === "none") return input.lines.length ? { state: "ready", pay: linesOnly(input, last) } : { state: "not_paid" };
  const [firstDay, lastDay, employedDays] = [here[0]!, here.at(-1)!, here.length];
  const stopped = here.filter((d) => inSpan(input.suspended, dateIn(month, d)));
  const daily = last.payKind === "daily";
  if (daily && input.days === null && input.typedDays === null) return { state: "needs_days", rate: last.amount, maxDays: employedDays };
  if (stopped.length && !input.suspendedPay) return { state: "suspended" };

  // Nobody marks a suspended day (A14). What it pays is the office's answer, so attendance has no say in it.
  const isStopped = (d: PayDay) => stopped.includes(Number(d.date.slice(8, 10)));
  const days = (input.days ?? []).map((d) => (isStopped(d) ? { ...d, worked: daily ? d.worked : 0, leave: 0, unpaid: 0, extra: false, late: false, unmarked: false } : d));
  const count = (key: "worked" | "leave" | "unpaid") => days.reduce((n, d) => n + d[key], 0);
  const earnings: Line[] = [];
  let full: bigint;
  let employed: bigint;
  let unpaid = count("unpaid");
  let worked: number | null = input.days ? count("worked") : null;
  /** The pay of the suspended days, for the office's answer to take from. */
  let ofStopped = 0n;

  if (daily) {
    worked = input.typedDays ?? worked ?? 0;
    unpaid = 0;
    full = employed = payForDays(last.amount, worked, 1);
    // Typed days don't say which day they were, so they are only suspended ones when the whole month was.
    const suspendedDays = input.typedDays === null ? days.filter(isStopped).reduce((n, d) => n + d.worked, 0) : stopped.length === here.length ? worked : 0;
    ofStopped = payForDays(last.amount, suspendedDays, 1);
    earnings.push({ label: `${daysName(worked)} worked`, note: `${rs(last.amount)} a day`, amount: full });
  } else {
    // One stretch per salary in the month. The last one takes the rounding, so they add up to the whole.
    const stretches = rows.flatMap((row, i) => {
      const starts = i === 0 || row.effectiveFrom <= start ? 1 : Number(row.effectiveFrom.slice(8, 10));
      const next = rows[i + 1];
      const ends = next ? Number(next.effectiveFrom.slice(8, 10)) - 1 : total;
      return ends >= starts && row.payKind === "monthly" ? [{ amount: row.amount, starts, ends }] : [];
    });
    const salaryOn = (day: number) => stretches.find((s) => day >= s.starts && day <= s.ends)?.amount ?? 0n;
    const all = Array.from({ length: total }, (_, i) => i + 1);
    const payOf = (list: readonly number[]) => toRupee(list.reduce((n, d) => n + salaryOn(d), 0n), BigInt(total));
    full = payOf(all);
    employed = payOf(here);
    let shown = 0n;
    stretches.forEach((s, i) => {
      const n = s.ends - s.starts + 1;
      const amount = i === stretches.length - 1 ? full - shown : toRupee(s.amount * BigInt(n), BigInt(total));
      shown += amount;
      earnings.push(stretches.length === 1 ? { label: "Monthly salary", note: null, amount } : { label: `Salary ${rs(s.amount)}`, note: `${n} of ${total} days`, amount });
    });

    const on = (day: number) => dayName(dateIn(month, day));
    const joined = input.joinedOn === dateIn(month, firstDay);
    const between = all.filter((d) => d > firstDay && d < lastDay && !here.includes(d));
    const outside = [
      { days: all.slice(0, firstDay - 1), label: joined ? "Before joining" : "Before coming back", why: `${joined ? "joined" : "back"} ${on(firstDay)}` },
      { days: between, label: "Away", why: between.length ? `back ${on(between.at(-1)! + 1)}` : "" },
      { days: all.slice(lastDay), label: "After leaving", why: `left ${on(lastDay)}` },
    ].filter((p) => p.days.length);
    // The last of these takes the rounding too.
    let off = 0n;
    outside.forEach((p, i) => {
      const amount = i === outside.length - 1 ? full - employed - off : payOf(p.days);
      off += amount;
      earnings.push({ label: p.label, note: `${daysName(p.days.length)}, ${p.why}`, amount: -amount });
    });

    // Unpaid days can take all of the pay, and never more than that (P1).
    let room = employed;
    const basis = basisDaysOf(input.basis, month);
    const cut = (label: string, note: string, wanted: bigint) => {
      const amount = wanted < room ? wanted : room;
      room -= amount;
      earnings.push({ label, note, amount: -amount });
    };
    if (input.typedDays !== null) {
      unpaid = input.typedDays;
      if (unpaid) cut(`${sentence(daysName(unpaid))} unpaid`, "Typed by the office", payForDays(salaryOn(lastDay), unpaid, basis));
    } else {
      for (const g of grouped(days.filter((d) => d.unpaid > 0), salaryOn)) {
        const label = g.why === "absent" ? `Absent ${daysName(g.n)}` : g.why === "half" ? (g.n === 0.5 ? "Half day unpaid" : `Half days unpaid, ${daysName(g.n)}`) : `Unpaid leave, ${daysName(g.n)}`;
        cut(label, `${listed(g.dates)} · ${rs(g.salary)} ÷ ${basis}${g.n === 1 ? "" : ` × ${half(g.n)}`}`, payForDays(g.salary, g.n, basis));
      }
      for (const g of grouped(days.filter((d) => d.extra).map((d) => ({ ...d, unpaid: 1 })), salaryOn)) {
        earnings.push({ label: `Extra ${daysName(g.n)} worked`, note: `${listed(g.dates)} · ${g.n === 1 ? "a day off" : "days off"}`, amount: payForDays(g.salary, g.n, basis) });
      }
    }
    const share = payOf(stopped);
    ofStopped = stopped.length === here.length || share > room ? room : share;
    if (input.payOut && input.payOut.days > 0) {
      const each = salaryOn(lastDay);
      earnings.push({
        label: `Unused ${input.payOut.name.toLowerCase()} leave`,
        note: `${daysName(input.payOut.days)} × ${rs(payForDays(each, 1, basis))}`,
        amount: payForDays(each, input.payOut.days, basis),
      });
    }
  }

  if (stopped.length && input.suspendedPay !== "full") {
    const off = input.suspendedPay === "half" ? ofStopped - toRupee(ofStopped, 2n) : ofStopped;
    if (off > 0n) {
      earnings.push({
        label: input.suspendedPay === "half" ? "Suspended, half pay" : "Suspended, no pay",
        note: stopped.length === here.length ? null : `${daysName(stopped.length)}, from ${dayName(dateIn(month, stopped[0]!))}`,
        amount: -off,
      });
    }
  }

  const earned = sum(earnings);
  const deductions: Line[] = [];
  for (const l of input.lines) {
    if (l.amount > 0n) earnings.push({ label: l.label, note: l.note ?? "One time", amount: l.amount });
  }
  const gross = sum(earnings);
  // Monthly cuts are a part of pay, so a month with no pay has none.
  const typed = (amount: bigint, label: string) => {
    if (gross <= 0n || amount <= 0n) return 0n;
    deductions.push({ label, note: null, amount });
    return amount;
  };
  const pf = typed(last.pf, "PF");
  const esi = typed(last.esi, "ESI");
  const professionalTax = typed(last.professionalTax, "Professional tax");
  const tds = typed(last.tds, "TDS");
  for (const l of input.lines) {
    if (l.amount < 0n) deductions.push({ label: l.label, note: l.note ?? "One time", amount: -l.amount });
  }
  const left = gross - sum(deductions);
  const reason = input.lines.map((l) => l.label).join(", ");

  return {
    state: "ready",
    pay: {
      payKind: last.payKind,
      salary: last.amount,
      days: daily ? worked! : employedDays,
      daysInMonth: total,
      full,
      employed,
      earned,
      change: sum(input.lines),
      changeReason: reason ? reason.slice(0, 255) : null,
      earnings,
      deductions,
      pf,
      esi,
      professionalTax,
      tds,
      beforeAdvance: left > 0n ? left : 0n,
      short: left < 0n ? -left : 0n,
      worked,
      paidLeave: input.days ? count("leave") : null,
      late: input.days ? days.filter((d) => d.late).length : null,
      unpaid,
      notEmployed: total - employedDays,
      unmarked: days.filter((d) => d.unmarked).map((d) => d.date),
      strip: input.days ? days.map((d) => d.code).join("") : null,
    },
  };
}

/** A month that is nothing but the amounts typed on it. */
function linesOnly(input: FullInput, last: SalaryRow | undefined): FullPay {
  const money = (l: ExtraLine): Line => ({ label: l.label, note: l.note ?? "One time", amount: l.amount < 0n ? -l.amount : l.amount });
  const earnings = input.lines.filter((l) => l.amount > 0n).map(money);
  const deductions = input.lines.filter((l) => l.amount < 0n).map(money);
  const left = sum(input.lines);
  return {
    payKind: last?.payKind ?? "monthly",
    salary: last?.amount ?? 0n,
    days: 0,
    daysInMonth: lengthOf(input.month),
    full: 0n,
    employed: 0n,
    earned: 0n,
    change: left,
    changeReason: input.lines.map((l) => l.label).join(", ").slice(0, 255),
    earnings,
    deductions,
    pf: 0n,
    esi: 0n,
    professionalTax: 0n,
    tds: 0n,
    beforeAdvance: left > 0n ? left : 0n,
    short: left < 0n ? -left : 0n,
    worked: null,
    paidLeave: null,
    late: null,
    unpaid: 0,
    notEmployed: lengthOf(input.month),
    unmarked: [],
    strip: null,
  };
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Days with the same reason and the same salary share a line. */
function grouped(days: readonly PayDay[], salaryOn: (day: number) => bigint) {
  const out: { why: PayDay["why"]; salary: bigint; n: number; dates: string[] }[] = [];
  for (const d of days) {
    const salary = salaryOn(Number(d.date.slice(8, 10)));
    const g = out.find((x) => x.why === d.why && x.salary === salary);
    if (g) {
      g.n += d.unpaid;
      g.dates.push(d.date);
    } else out.push({ why: d.why, salary, n: d.unpaid, dates: [d.date] });
  }
  return out;
}

/**
 * Leave to pay out when someone leaves (S11): a year's days for the months
 * worked of it, to a half day, less what was taken.
 */
export function unusedLeave(daysPerYear: number, taken: number, joinedOn: string | null, leftOn: string): number {
  const monthNo = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const year = Number(leftOn.slice(0, 4)) - (leftOn.slice(5) < "04-01" ? 1 : 0);
  const opened = `${year}-04-01`;
  const from = joinedOn && joinedOn > opened ? joinedOn : opened;
  const earned = Math.round(((daysPerYear * (monthNo(leftOn) - monthNo(from) + 1)) / 12) * 2) / 2;
  return Math.max(0, earned - taken);
}

/**
 * What a finalised month would have paid more (or less) at a new salary (S3).
 * A day cut from the old pay is cut from the raise too: both scale together.
 */
export function arrearsFor(month: { earned: bigint; employed: bigint }, before: bigint, after: bigint): bigint {
  if (month.employed <= 0n) return after - before;
  const more = after - before;
  const size = more < 0n ? -more : more;
  const share = toRupee(size * month.earned, month.employed);
  return more < 0n ? -share : share;
}
