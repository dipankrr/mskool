import { mostlyCharged, sameDayIn, shiftDate, type TemplateDraft } from "@repo/contracts/setup-template";

import { monthsBetween } from "./fees-maths";

type Span = { startDate: string; endDate: string };

/**
 * Fees priced month by month, laid on the new session's months by name: free
 * in May stays free in May, and an exam fee in September and March stays in
 * those two, however long either session is and whenever it starts.
 */
export function moveFees(fees: TemplateDraft["fees"], from: Span, to: Span): TemplateDraft["fees"] {
  const months = (s: Span) => monthsBetween(s.startDate, s.endDate).map((m) => m.month);
  const old = months(from);
  // The place each new month had in the old session; -1 for one it didn't have.
  const was = months(to).map((m) => old.indexOf(m));
  const kept = was.flatMap((j, i) => (j < 0 || fees.months.includes(j) ? [i] : []));
  const inside = (iso: string) => (iso >= to.startDate && iso <= to.endDate ? iso : null);
  return {
    ...fees,
    months: fees.months.length === 0 || kept.length === was.length ? [] : kept,
    plans: fees.plans.map((p) => ({
      ...p,
      lines: p.lines.map((l) => {
        if (l.frequency !== "monthly") return { ...l, ...(l.dueDates ? { dueDates: l.dueDates.map((d) => d && inside(shiftDate(d, from, to))) } : {}) };
        const rest = l.periods && mostlyCharged(l.periods) ? l.amount : null;
        return {
          ...l,
          periods: l.periods ? was.map((j) => (j < 0 ? rest : (l.periods![j] ?? null))) : null,
          ...(l.dueDates ? { dueDates: was.map((j) => (j >= 0 && l.dueDates![j] ? inside(sameDayIn(l.dueDates![j]!, to)) : null)) } : {}),
        };
      }),
    })),
  };
}
