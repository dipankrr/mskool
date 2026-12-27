import { useTranslation } from "react-i18next";

import { useFormat } from "../../i18n/format";
import { addMonths, isPaper, modeKey, paymentLook } from "../../lib/fees";
import type { Cover, FeePayment, FeeSummary, Line, Span } from "../../lib/fees";

const CONCESSIONS = ["sibling_discount", "staff_ward", "merit_scholarship", "need_based", "rte_waiver", "management_discount"] as const;

/** The Fees screen's names for months, lines and payments, in the current language. */
export function useFeeWords() {
  const { t } = useTranslation("fees");
  const format = useFormat();

  /** "10 January" */
  const date = (iso: string) => t("date", { day: format.day(iso), month: format.month(iso, "long") });

  /** "January", or "April to June" for a quarter. */
  const month = (from: string, span: Span | null = 1, style: "long" | "short" = "long") => {
    const first = format.month(from, style);
    if (span === null || span === 1) return first;
    return t(style === "long" ? "monthRange" : "monthRangeShort", { from: first, to: format.month(addMonths(from, span - 1), style) });
  };

  /** The one kind of concession a child has goes by its name; several are just "Concession". */
  const concession = (data: Pick<FeeSummary, "concessions">) => {
    const types = [...new Set(data.concessions.map((c) => c.concessionType))];
    const known = types.length === 1 ? CONCESSIONS.find((type) => type === types[0]) : undefined;
    return t(`concessionType.${known ?? "other"}`);
  };

  const line = (item: Line, more: { concession?: string; waiting?: boolean } = {}) => {
    if (item.kind === "head") return item.month ? t("receipt.headMonth", { head: item.name ?? "", month: format.month(item.month, "short") }) : (item.name ?? "");
    if (item.kind === "previous") return item.name ? t("bill.previousOf", { session: item.name }) : t("bill.previous");
    if (item.kind === "concession") return more.concession ?? t("line.concession");
    if (item.kind === "paid" && more.waiting) return t("line.paidWaiting");
    return t(`line.${item.kind}`);
  };

  const cover = (what: Cover | null) => {
    if (!what) return t("cover.unknown");
    if (what.kind === "previous") return t("cover.previous");
    const months = what.kind === "months" ? (what.from === what.to ? format.month(what.from, "long") : t("monthRange", { from: format.month(what.from, "long"), to: format.month(what.to, "long") })) : "";
    const title = what.kind === "named" ? what.name : what.kind === "some" ? t("cover.some", { count: what.count }) : what.part ? t("cover.part", { month: months }) : months;
    return what.previous ? t("cover.withPrevious", { title }) : title;
  };

  /** "8 January, UPI" */
  const paidBy = (p: FeePayment) => t("payments.row", { date: date(p.paymentDate), mode: t(`mode.${modeKey(p.paymentMode)}`) });

  /** The quiet line of a payment's row: how it was paid, or what became of it. */
  const outcome = (p: FeePayment) => {
    const look = paymentLook(p);
    const paper = isPaper(p.paymentMode);
    if (look === "paid") return paidBy(p);
    if (look === "waiting") return t(paper ? "payments.waitingPaper" : "payments.waitingOther");
    if (look === "returned") return t(paper ? "payments.returnedPaper" : "payments.returnedOther");
    if (look === "partRefunded") return t("payments.partRefunded", { amount: format.money(p.refundedAmount) });
    return t(`payments.${look}`);
  };

  return { t, format, date, month, concession, line, cover, paidBy, outcome };
}

export type FeeWords = ReturnType<typeof useFeeWords>;
