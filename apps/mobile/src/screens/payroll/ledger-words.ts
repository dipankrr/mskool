import { payrollCopy as c } from "./copy";
import { monthAndYear } from "./data";
import type { LedgerLine } from "./data";
import { ZERO, paise, rupees } from "./logic";

const t = c.ledger;

/** How much of one person's pay is paid. What is due stands beside it, so it isn't said again. */
export function rowWords(r: { start: string; added: string; paid: string }): string {
  const owed = paise(r.start) + paise(r.added);
  const paid = paise(r.paid);
  if (paid === ZERO) return owed === ZERO ? t.noPay : t.nonePaid;
  return paid === owed ? t.allPaid(rupees(paid)) : t.partPaid(rupees(paid), rupees(owed));
}

/** What one ledger line is, in words. */
export function lineLabel(l: Pick<LedgerLine, "kind" | "month">): string {
  const month = l.month ? monthAndYear(l.month) : "";
  if (l.kind === "month_added") return t.monthPay(month);
  if (l.kind === "month_changed") return t.monthChanged(month);
  if (l.kind === "month_reopened") return t.monthReopened(month);
  if (l.kind === "payment") return month ? t.paidFor(month) : t.paidOld;
  return t.kinds[l.kind] ?? l.kind;
}

/** Its figure: what it did to salary due, or the advance when it only touched that. */
export function lineAmount(l: Pick<LedgerLine, "dueChange" | "advanceChange">): { text: string; word: string | null } {
  const due = paise(l.dueChange);
  const value = due !== ZERO ? due : paise(l.advanceChange);
  const text = value < ZERO ? `−${rupees(-value)}` : `+${rupees(value)}`;
  return { text, word: due !== ZERO ? null : t.advanceWord };
}
