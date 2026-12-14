import { colors } from "../../theme/brand-admin";
import { payrollCopy as c } from "./copy";
import { monthAndYear } from "./data";
import type { LedgerLine } from "./data";
import { ZERO, paise, rupees } from "./logic";

const t = c.ledger;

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
export function lineAmount(l: Pick<LedgerLine, "dueChange" | "advanceChange">): { text: string; tone: string; word: string | null; amountTone: string | undefined } {
  const due = paise(l.dueChange);
  const value = due !== ZERO ? due : paise(l.advanceChange);
  const text = value < ZERO ? `−${rupees(-value)}` : `+${rupees(value)}`;
  const amountTone = due > ZERO ? colors.accentDeep : undefined;
  return due !== ZERO ? { text, tone: colors.muted, word: null, amountTone } : { text, tone: colors.tone.caution.fg, word: t.advanceWord, amountTone: undefined };
}
