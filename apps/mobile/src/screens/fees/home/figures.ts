import { formatMoney, parseMoney, toMoneyString, type Paise } from "../../../lib/money";

/**
 * The sums behind the Fees tab's ring and bars. Money stays in whole paise; a
 * plain number appears only for a percent or a height on screen.
 */

/** Dues carried in from last session, as the list read names them. */
export const PREVIOUS = "previous";

export type MonthBar = {
  /** "YYYY-MM", or `previous`. */
  key: string;
  paid: Paise;
  owed: Paise;
};

const paise = (value: string | null | undefined): Paise => {
  const parsed = parseMoney(value) ?? 0n;
  return parsed > 0n ? parsed : 0n;
};

export const rupees = (value: Paise): string => formatMoney(toMoneyString(value));

/**
 * One bar for each month up to now that has any money in it, with last session's
 * dues first. A month with no fees would be an empty slot, so it's left out, as
 * in the year view.
 */
export function monthBars(
  desk: {
    byMonth: { month: string; paid: string; owed: string }[];
    previous: { amount: string; paid?: string };
  },
  currentMonth: string,
): MonthBar[] {
  return [
    { key: PREVIOUS, paid: paise(desk.previous.paid), owed: paise(desk.previous.amount) },
    ...desk.byMonth
      .filter((row) => row.month <= currentMonth)
      .map((row) => ({ key: row.month, paid: paise(row.paid), owed: paise(row.owed) })),
  ].filter((bar) => bar.paid + bar.owed > 0n);
}

/** The total line. "Out of" is received plus due, so the figures always add up. */
export function totals(bars: MonthBar[], allTimeDue: string): { received: Paise; outOf: Paise } {
  const received = bars.reduce((sum, bar) => sum + bar.paid, 0n);
  return { received, outOf: received + paise(allTimeDue) };
}

/**
 * Percent received, or null when there is nothing to receive. Never 100 while
 * something is due, and never 0 once something has come in.
 */
export function percentReceived(received: string, due: string): number | null {
  const paid = paise(received);
  const owed = paise(due);
  if (paid + owed === 0n) return null;
  if (owed === 0n) return 100;
  if (paid === 0n) return 0;
  const percent = Number((paid * 100n + (paid + owed) / 2n) / (paid + owed));
  return Math.min(99, Math.max(1, percent));
}

/**
 * Lengths of the ring's two arcs, received then due, with a gap at each join.
 * A sliver keeps a visible length; a whole ring has no gap.
 */
export function ringArcs(
  received: string,
  due: string,
  circumference: number,
  gap: number,
): { received: number; due: number; dueStart: number } {
  const paid = paise(received);
  const owed = paise(due);
  if (paid + owed === 0n) return { received: 0, due: 0, dueStart: 0 };
  if (owed === 0n) return { received: circumference, due: 0, dueStart: 0 };
  if (paid === 0n) return { received: 0, due: circumference, dueStart: 0 };
  const least = gap * 2;
  const share = (circumference * Number((paid * 10_000n) / (paid + owed))) / 10_000;
  const split = Math.min(circumference - least, Math.max(least, share));
  return { received: split - gap, due: circumference - split - gap, dueStart: split };
}

const BAR_GAP = 2;
const LEAST_PART = 3;

/** Heights of one bar's two parts. Together with the gap they never pass `height`. */
export function barHeights(
  bar: MonthBar,
  tallest: Paise,
  height: number,
): { paid: number; owed: number } {
  const total = bar.paid + bar.owed;
  if (total === 0n || tallest === 0n) return { paid: 0, owed: 0 };
  const whole = (Number((total * 10_000n) / tallest) / 10_000) * height;
  if (bar.owed === 0n) return { paid: Math.max(LEAST_PART, whole), owed: 0 };
  if (bar.paid === 0n) return { paid: 0, owed: Math.max(LEAST_PART, whole) };
  const room = Math.max(LEAST_PART * 2, whole - BAR_GAP);
  const share = room * (Number((bar.owed * 10_000n) / total) / 10_000);
  const owed = Math.min(room - LEAST_PART, Math.max(LEAST_PART, share));
  return { paid: room - owed, owed };
}

export function tallest(bars: MonthBar[]): Paise {
  return bars.reduce((most, bar) => (bar.paid + bar.owed > most ? bar.paid + bar.owed : most), 0n);
}
