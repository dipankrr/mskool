import { paise } from "./books/figures";

type PeriodLike = { startDate: string; amount: string };
type LineLike<P extends PeriodLike> = { id: string; whoPays: string; periods: readonly P[] };
export type MonthOf<L, P> = { key: string; total: bigint; fees: { line: L; period: P }[] };

/** What a student is charged in each month, for a returning student or a new one. */
export function monthGrid<P extends PeriodLike, L extends LineLike<P> & { periods: readonly P[] }>(lines: readonly L[], fresh: boolean): MonthOf<L, L["periods"][number]>[] {
  const months = new Map<string, MonthOf<L, L["periods"][number]>>();
  for (const line of lines)
    for (const period of line.periods) {
      const key = period.startDate.slice(0, 7);
      const month = months.get(key) ?? { key, total: 0n, fees: [] };
      months.set(key, month);
      // A month only new students pay in still shows, at ₹0, for the others.
      if (!fresh && line.whoPays === "new_students") continue;
      month.total += paise(period.amount);
      month.fees.push({ line, period });
    }
  return [...months.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** The month most like the others: its total, and the fees every such month has. Null when no two months match. */
export function usualOf<L extends { id: string }, P extends PeriodLike>(grid: readonly MonthOf<L, P>[]): { total: bigint; lines: Set<string> } | null {
  const seen = new Map<bigint, MonthOf<L, P>[]>();
  for (const month of grid) seen.set(month.total, [...(seen.get(month.total) ?? []), month]);
  const [best] = [...seen.values()].sort((a, b) => b.length - a.length);
  const first = best?.[0];
  if (!first || best.length < 2) return null;
  return { total: first.total, lines: new Set(first.fees.filter((fee) => paise(fee.period.amount) > 0n).map((fee) => fee.line.id)) };
}

/** Why a month differs: the fees it has on top of a usual month, and the usual ones it charges nothing for. */
export function oddFees<L extends { id: string }, P extends PeriodLike>(month: MonthOf<L, P>, usual: { lines: Set<string> }): { added: L[]; missing: string[] } {
  const paid = month.fees.filter((fee) => paise(fee.period.amount) > 0n);
  const ids = new Set(paid.map((fee) => fee.line.id));
  return { added: paid.filter((fee) => !usual.lines.has(fee.line.id)).map((fee) => fee.line), missing: [...usual.lines].filter((id) => !ids.has(id)) };
}
