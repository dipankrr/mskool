import { monthNameOf } from "../../../lib/fees";
import { formatMoney, parseMoney, toMoneyString, type Paise } from "../../../lib/money";
import { feesReportCopy as words } from "../../../lib/fees-report-copy";
import type { FeeMonthReport } from "../types";

/** The sums behind the monthly report. Money stays in whole paise until it is a width or a height. */

export const paise = (value: string | null | undefined): Paise => parseMoney(value) ?? 0n;
export const rupees = (value: Paise): string => formatMoney(toMoneyString(value));
export const plus = (value: Paise): string => (value > 0n ? `+${rupees(value)}` : rupees(value));

/** "7 November" */
export const dayLong = (iso: string): string => `${Number(iso.slice(8, 10))} ${monthNameOf(iso)}`;

/** One colour a way of paying, the same in the day bars, the list and a day's receipts. */
const WAY: Record<string, string> = {
  cash: "#3BA672",
  upi: "#1D63C7",
  cheque: "#8B6FD1",
  neft_rtgs: "#E0A03A",
  card: "#D9679A",
  online_portal: "#35A7B8",
};
const ORDER = ["cash", "upi", "cheque", "neft_rtgs", "card", "online_portal", "dd"];
export const wayColor = (mode: string): string => WAY[mode] ?? "#7C8798";
export const byWay = <T extends { mode: string }>(ways: readonly T[]): T[] =>
  [...ways].sort((a, b) => ORDER.indexOf(a.mode) - ORDER.indexOf(b.mode));

export type ReportDay = FeeMonthReport["days"][number];
export const dayTaken = (day: ReportDay): Paise => day.ways.reduce((sum, way) => sum + paise(way.amount), 0n);

/** The day with the most money: the one the chart opens on. */
export const bestDay = (days: readonly ReportDay[]): ReportDay | null =>
  days.reduce<ReportDay | null>((best, day) => (!best || dayTaken(day) > dayTaken(best) ? day : best), null);

export const daysIn = (month: string): number =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** The day with money nearest to where the finger is, 0 to 1 across the chart. */
export function nearestDay(days: readonly ReportDay[], across: number, count: number): ReportDay | null {
  const at = across * count + 0.5;
  const away = (day: ReportDay) => Math.abs(Number(day.date.slice(8, 10)) - at);
  return days.reduce<ReportDay | null>((near, day) => (!near || away(day) < away(near) ? day : near), null);
}

/** 0 to 1, for widths and heights only. */
export const share = (part: Paise, whole: Paise): number =>
  part <= 0n || whole <= 0n ? 0 : Math.min(1, Number((part * 10_000n) / whole) / 10_000);

/** Never 100 until all of it is paid, never 0 once something is. */
export function percentLabel(part: Paise, whole: Paise): string {
  const percent = whole > 0n ? Number((part * 100n) / whole) : 0;
  return percent === 0 && part > 0n ? "<1%" : `${percent}%`;
}

export function against(now: Paise, then: Paise, than: string): string {
  if (now === then) return words.same(than);
  return now > then ? words.more(rupees(now - then), than) : words.less(rupees(then - now), than);
}

export type ReportClass = FeeMonthReport["classes"][number];
/** Least paid first; a class with nothing to pay goes last. */
export function lowestFirst(classes: readonly ReportClass[]): ReportClass[] {
  const paid = (row: ReportClass) => (paise(row.fees) > 0n ? share(paise(row.fees) - paise(row.left), paise(row.fees)) : 2);
  return classes
    .map((row, at) => ({ row, at }))
    .sort((a, b) => paid(a.row) - paid(b.row) || a.at - b.at)
    .map(({ row }) => row);
}
