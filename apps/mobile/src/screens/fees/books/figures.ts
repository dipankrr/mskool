import { friendlyDueName, monthShortOf } from "../../../lib/fees";
import { parseMoney, toMoneyString, type Paise } from "../../../lib/money";
import type { FeeLedgerDay, FeePaymentDay } from "../types";

/** The sums behind Payments and the Ledger. Money stays in whole paise. */
export const paise = (value: string | null | undefined): Paise => parseMoney(value) ?? 0n;
const add = <T>(rows: readonly T[], of: (row: T) => Paise): Paise => rows.reduce((sum, row) => sum + of(row), 0n);

export type Way = "upi" | "bank" | "cash";
/** What each figure at the top of Payments holds. A cheque is paid into the bank. */
export const WAY_MODES = {
  upi: ["upi"],
  bank: ["neft_rtgs", "card", "cheque", "dd", "online_portal"],
  cash: ["cash"],
} as const;
export type Mode = (typeof WAY_MODES)[Way][number];
export const MODES: readonly Mode[] = ["cash", "upi", "cheque", "neft_rtgs", "card", "dd", "online_portal"];

export const wayOf = (mode: string): Way => (mode === "cash" ? "cash" : mode === "upi" ? "upi" : "bank");
/** A row's own colour: cheques and drafts stand out from the rest of the bank's. */
export const hueOf = (mode: string): Way | "cheque" => (mode === "cheque" || mode === "dd" ? "cheque" : wayOf(mode));

/** Cleared money: with its late fees, or the fees alone. */
export const counted = (day: FeePaymentDay, lateFees: boolean): Paise =>
  paise(day.cleared) - (lateFees ? 0n : paise(day.lateFees));

export function waysOf(days: readonly FeePaymentDay[], lateFees: boolean): { way: Way; amount: Paise }[] {
  return (["upi", "bank", "cash"] as const)
    .map((way) => ({ way, amount: add(days.filter((day) => wayOf(day.mode) === way), (day) => counted(day, lateFees)) }))
    .sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));
}

export type Tab = "all" | "pending" | "cleared" | "undone";
/** A day's own total: what counts, or what is waiting, or what was undone. */
export const dayTotal = (days: readonly FeePaymentDay[], tab: Tab, lateFees: boolean): Paise =>
  add(days, (day) => (tab === "pending" ? paise(day.pending) : tab === "undone" ? paise(day.undone) : counted(day, lateFees)));

/** What a day's tile shows. With nothing counted yet, the waiting money says more than ₹0. */
export const tileOf = (days: readonly FeePaymentDay[], tab: Tab, lateFees: boolean): Tab =>
  tab !== "all" || dayTotal(days, "all", lateFees) !== 0n ? tab : dayTotal(days, "pending", lateFees) > 0n ? "pending" : dayTotal(days, "undone", lateFees) > 0n ? "undone" : tab;

/** Exactly the modes behind one figure are chosen, so it is the one lit. */
export const litWay = (modes: readonly string[]): Way | null =>
  (["upi", "bank", "cash"] as const).find(
    (way) => modes.length === WAY_MODES[way].length && WAY_MODES[way].every((mode) => modes.includes(mode)),
  ) ?? null;

export type Effect = "in" | "out" | "off" | "added";
/** Off the books, a credit is something more to pay and a debit is something let off. */
export const effectOf = (row: { cashEffect: string; direction: string }): Effect =>
  row.cashEffect === "in" ? "in" : row.cashEffect === "out" ? "out" : row.direction === "credit" ? "added" : "off";

export function ledgerSums(rows: readonly FeeLedgerDay[]): Record<Effect, Paise> {
  const sums: Record<Effect, Paise> = { in: 0n, out: 0n, off: 0n, added: 0n };
  for (const row of rows) sums[effectOf(row)] += paise(row.amount);
  return sums;
}

export type LedgerDay = { date: string; rows: FeeLedgerDay[]; sums: Record<Effect, Paise>; soFar: Paise; entries: number };
/** Newest day first, each with the net money from the first day shown up to it. */
export function ledgerDays(rows: readonly FeeLedgerDay[]): LedgerDay[] {
  const byDate = new Map<string, FeeLedgerDay[]>();
  for (const row of rows) byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  let soFar = 0n;
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, mine]) => {
      const sums = ledgerSums(mine);
      soFar += sums.in - sums.out;
      return { date, rows: mine, sums, soFar, entries: mine.reduce((n, row) => n + row.rows, 0) };
    })
    .reverse();
}

export const money = (value: Paise): string => toMoneyString(value);

/** The pages of a list that keeps scrolling, cut into days; a payment that slid onto the next page shows once. */
export function byDate<T extends { id: string }>(rows: readonly T[], dateOf: (row: T) => string): { date: string; rows: T[] }[] {
  const seen = new Set<string>();
  const days: { date: string; rows: T[] }[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const date = dateOf(row);
    const last = days[days.length - 1];
    if (last?.date === date) last.rows.push(row);
    else days.push({ date, rows: [row] });
  }
  return days;
}

/** An entry's note without the receipt number and type its row already shows; null when nothing is left. */
export function noteOf(row: { description: string | null; receiptNumber: string | null }): string | null {
  const text = row.description?.trim();
  if (!text) return null;
  const receipt = row.receiptNumber;
  if (!receipt || !text.includes(receipt)) return text;
  if (text.endsWith(` ${receipt}`)) return null;
  return text
    .replace(` (${receipt})`, "")
    .replace(`Refund against ${receipt}: `, "")
    .replace(` on ${receipt}:`, ":")
    .trim();
}

export type PaidLine = { key: string; name: string; span: string | null; amount: Paise };

/** "2026-07".."2026-12" as "Jul to Dec 2026"; across a new year, both years. */
export function spanOf(from: string, to: string): string {
  const [a, b] = [from.slice(0, 4), to.slice(0, 4)];
  if (from === to) return `${monthShortOf(from)} ${a}`;
  return a === b ? `${monthShortOf(from)} to ${monthShortOf(to)} ${b}` : `${monthShortOf(from)} ${a} to ${monthShortOf(to)} ${b}`;
}

const monthNumber = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));

/** What a receipt paid for, with one fee's months in a row joined into one line. */
export function paidLines(rows: readonly { installmentId: string; feeHeadId: string; feeHeadName: string; description: string | null; amountAllocated: string }[]): PaidLine[] {
  const months = new Map<string, { name: string; months: { key: string; amount: Paise }[] }>();
  const lines: (PaidLine & { group?: string })[] = [];
  for (const row of rows) {
    const text = row.description?.trim() || row.feeHeadName;
    const found = / — (\d{4}-(?:0[1-9]|1[0-2]))$/.exec(text);
    if (!found) {
      lines.push({ key: row.installmentId, name: friendlyDueName(text), span: null, amount: paise(row.amountAllocated) });
      continue;
    }
    const said = text.slice(0, found.index);
    // A service's due is only ever called "Optional service"; its fee type says which.
    const name = said === "Optional service" ? row.feeHeadName : said;
    const group = `${row.feeHeadId}:${name}`;
    if (!months.has(group)) {
      months.set(group, { name, months: [] });
      lines.push({ key: group, name, span: null, amount: 0n, group });
    }
    months.get(group)!.months.push({ key: found[1]!, amount: paise(row.amountAllocated) });
  }
  return lines.flatMap(({ group, ...line }) => {
    if (!group) return [line];
    const { name, months: mine } = months.get(group)!;
    const runs: { from: string; to: string; amount: Paise }[] = [];
    for (const month of [...mine].sort((a, b) => a.key.localeCompare(b.key))) {
      const last = runs[runs.length - 1];
      if (last && monthNumber(month.key) - monthNumber(last.to) <= 1) {
        last.to = month.key;
        last.amount += month.amount;
      } else runs.push({ from: month.key, to: month.key, amount: month.amount });
    }
    return runs.map((run) => ({ key: `${group}:${run.from}`, name, span: spanOf(run.from, run.to), amount: run.amount }));
  });
}
