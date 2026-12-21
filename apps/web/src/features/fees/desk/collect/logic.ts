/**
 * THE COUNTER'S MONEY MATHS — pure, in paise, no floats.
 *
 * What's owed is laid out as groups, oldest first: last session's dues, then
 * one group per fee month. The amount received is spread over the ticked
 * groups oldest first; the last one may be part paid. A discount comes off
 * the newest ticked dues, so what's paid oldest stays paid in full.
 */

import { intlLocale } from "@/lib/i18n";

export type Item = {
  kind: "prev" | "due";
  id: string;
  name: string;
  balance: bigint;
  concession: bigint;
  paid: bigint;
  dueDate: string | null;
};

export type Group = {
  key: string;
  /** "prev" for last session; else the fee month, YYYY-MM. */
  month: string | null;
  items: Item[];
  balance: bigint;
  /** The earliest due date among its items. */
  dueDate: string | null;
  state: "overdue" | "due" | "ahead";
};

export type Allocation = { item: Item; amount: bigint; discount: bigint };

export type Cover = { group: Group; taken: bigint; full: boolean };

export function sum(values: readonly bigint[]): bigint {
  return values.reduce((acc, v) => acc + v, 0n);
}

/** The groups due by now: everything overdue or due this month. */
export function dueNowKeys(groups: readonly Group[]): string[] {
  return groups.filter((g) => g.state !== "ahead").map((g) => g.key);
}

/** Ticks the fewest groups, oldest first, that cover `amount`. */
export function keysCovering(groups: readonly Group[], amount: bigint): string[] {
  const keys: string[] = [];
  let left = amount;
  for (const group of groups) {
    if (left <= 0n) break;
    keys.push(group.key);
    left -= group.balance;
  }
  return keys;
}

/**
 * Spreads `amount` over the ticked groups' items, oldest first, then takes
 * `discount` off the newest dues that got money (never off last session's
 * carried dues, which can't take one). Returns what each item gets, what
 * each group is covered, and any amount left over that nothing ticked can take.
 */
export function allocate(
  groups: readonly Group[],
  ticked: ReadonlySet<string>,
  amount: bigint,
  discount: bigint,
): { allocations: Allocation[]; covers: Cover[]; excess: bigint; discountLeft: bigint } {
  const allocations: Allocation[] = [];
  const covers: Cover[] = [];
  let left = amount + discount;
  for (const group of groups) {
    if (!ticked.has(group.key)) continue;
    let taken = 0n;
    for (const item of group.items) {
      if (left <= 0n) break;
      const take = item.balance < left ? item.balance : left;
      if (take <= 0n) continue;
      allocations.push({ item, amount: take, discount: 0n });
      taken += take;
      left -= take;
    }
    if (taken > 0n) covers.push({ group, taken, full: taken >= group.balance });
  }
  // Whatever can't be placed is excess; it can't carry a discount either.
  const excess = left > 0n ? left : 0n;
  let discountLeft = discount;
  for (let i = allocations.length - 1; i >= 0 && discountLeft > 0n; i--) {
    const row = allocations[i]!;
    if (row.item.kind !== "due") continue;
    const off = row.amount < discountLeft ? row.amount : discountLeft;
    row.amount -= off;
    row.discount = off;
    discountLeft -= off;
  }
  return { allocations, covers, excess, discountLeft };
}

/** The quick amounts above the mode picker: Old, to <month> for each due month, All due. */
export function quickAmounts(groups: readonly Group[], limit = 4): { key: string; label: "old" | "upTo" | "all"; month: string | null; amount: bigint }[] {
  const out: { key: string; label: "old" | "upTo" | "all"; month: string | null; amount: bigint }[] = [];
  const due = groups.filter((g) => g.state !== "ahead");
  let running = 0n;
  due.forEach((group, i) => {
    running += group.balance;
    const last = i === due.length - 1;
    if (last) out.push({ key: "all", label: "all", month: null, amount: running });
    else if (group.month === null) out.push({ key: group.key, label: "old", month: null, amount: running });
    else out.push({ key: group.key, label: "upTo", month: group.month, amount: running });
  });
  // Keep the last few: the nearest choices matter most at the counter.
  return out.length > limit ? [out[0]!, ...out.slice(out.length - (limit - 1))] : out;
}

/** "1,234" or "1234.5" typed in the amount box → paise; junk → null. */
export function parseRupees(text: string): bigint | null {
  const clean = text.replace(/[,\s₹]/g, "");
  if (clean === "") return 0n;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? "0").padEnd(2, "0"));
}

/** Paise → what goes back in the amount box: "1,234" or "1,234.50". */
export function typedRupees(paise: bigint): string {
  const whole = paise / 100n;
  const part = paise % 100n;
  const grouped = new Intl.NumberFormat(intlLocale).format(whole);
  return part === 0n ? grouped : `${grouped}.${String(part).padStart(2, "0")}`;
}
