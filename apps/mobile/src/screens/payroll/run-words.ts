import { dayShort } from "../staff-days/data";
import { payrollCopy as c } from "./copy";
import type { SlipLike } from "./data";
import { ZERO, noteLine, paise, rupees, signedRupees } from "./logic";
import type { RunRow, RunState } from "./run-logic";

/** The lines the server writes for days outside the job. "Left 20 Nov" already says them. */
const OUTSIDE = ["Before joining", "After leaving"];

/** Why this month's pay is what it is, in a few words: "Left 20 Nov, advance −₹3,000". */
export function whyOf(row: RunRow & { state: RunState }, raisedOn?: string | null): string | null {
  const { slip, draft, person, state, held } = row;
  const w = c.run.why;
  if (held !== null) return w.held(held);
  if (state === "no_salary") return w.noSalary;
  if (state === "needs_days") return w.needsDays;
  if (state === "suspended") return w.suspended;
  if (state === "short") return w.short;
  if (state === "mismatch") return w.mismatch;
  if (!slip) return null;
  const inMonth = (d: string | null | undefined) => Boolean(d?.startsWith(slip.month));
  const cut = draft?.lines.filter((l) => paise(l.amount) < ZERO) ?? [];
  const parts = [
    inMonth(person.leftOn) ? c.left(dayShort(person.leftOn!)) : inMonth(person.joinedOn) && !person.joinedOn!.endsWith("-01") ? c.joined(dayShort(person.joinedOn!)) : null,
    raisedOn ? c.raised(dayShort(raisedOn)) : null,
    slip.payKind === "daily" ? c.slip.daily(slip.days, rupees(slip.salary)) : null,
    ...(slip.detail ? changesOf(slip.detail).map((l) => `${inSentence(l.label, draft)} ${signedRupees(l.amount, true)}`) : []),
    ...cut.map((l) => `${l.label} ${signedRupees(l.amount)}`),
    paise(slip.advance) > ZERO ? `${c.advances.word} ${signedRupees(-paise(slip.advance))}` : null,
    state === "unmarked" ? w.notMarked(draft!.unmarked.length) : null,
  ];
  return state === "notFinal" ? w.notFinal : (noteLine(parts) ?? w.full);
}

/** "Half day unpaid" in the middle of a sentence starts small. Words the office typed stay as typed. */
const inSentence = (label: string, draft: RunRow["draft"]) => (draft?.lines.some((l) => l.label === label) ? label : `${label[0]!.toLowerCase()}${label.slice(1)}`);

/** The earning lines after the salary itself: the salary lines come first and add up to `full`. */
export function changesOf(detail: NonNullable<SlipLike["detail"]>) {
  const full = paise(detail.full);
  let so = ZERO;
  let i = 0;
  while (i < detail.earnings.length && so < full) so += paise(detail.earnings[i++]!.amount);
  return detail.earnings.slice(i).filter((l) => !OUTSIDE.includes(l.label));
}
