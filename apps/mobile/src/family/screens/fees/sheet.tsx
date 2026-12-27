import { StyleSheet, View } from "react-native";

import { ChequeArt, MethodIcon, WordStamp } from "../../art/fees";
import { counts, feeMonth, isPaper, isPositive, modeKey, monthBill, paymentLook, receiptLines, sumMoney } from "../../lib/fees";
import type { FeePayment, FeeSummary, MonthCell } from "../../lib/fees";
import { useFamilyTheme } from "../../theme";
import { FSkyButton, FText } from "../../ui";
import { LineRow, TotalRow } from "./parts";
import { useFeeWords } from "./use-fee-words";

/** One month opened: its heads, and the receipt when it is paid. */
export function MonthDetail({ cell, data, onPayment }: { cell: MonthCell; data: FeeSummary; onPayment: (id: string) => void }) {
  const { t, format, date, month, concession, line } = useFeeWords();
  const { sky } = useFamilyTheme();
  const bill = monthBill(cell);
  const pending = data.payments.find((p) => p.status === "pending" && p.allocations.some((a) => feeMonth(a) === cell.month));
  const words = { concession: concession(data), waiting: pending !== undefined };
  const paidSoFar = sumMoney(bill.lines.filter((l) => l.kind === "paid").map((l) => l.amount.replace("-", "")));
  const { state, dueDate } = cell;
  const sub =
    state === "paid"
      ? cell.paidOn
        ? t("month.paidOn", { date: date(cell.paidOn) })
        : t("month.paid")
      : state === "waiting"
        ? t(pending && !isPaper(pending.paymentMode) ? "month.waitingOther" : "month.waitingPaper")
        : state === "none"
          ? t("month.none")
          : dueDate === null
            ? t("month.planned")
            : isPositive(paidSoFar) && !pending
              ? t(state === "late" ? "month.partLate" : "month.part", { amount: format.money(paidSoFar), date: date(dueDate) })
              : t(state === "late" ? "month.late" : "month.due", { date: date(dueDate) });
  const closing = bill.closing === "paid" ? t("month.paid") : bill.closing === "waiting" ? t("card.waiting") : bill.closing === "left" ? t("month.left") : t("bill.total");
  // A planned month has no heads yet: the total says it all.
  const lines = cell.dues.length > 0 ? bill.lines : [];
  return (
    <View testID="fees-month-sheet">
      <FText variant="skyTitle" tint={sky.ink} accessibilityRole="header">
        {month(cell.month, cell.span)}
      </FText>
      <FText variant="skyRow" tint={state === "late" ? sky.hue.orange.fg : sky.soft}>
        {sub}
      </FText>
      <View style={styles.lines}>
        {lines.map((item, i) => (
          <LineRow key={item.key} first={i === 0} line={item} name={line(item, words)} />
        ))}
        <TotalRow label={closing} amount={bill.total} />
      </View>
      {cell.paymentId && state !== "next" ? (
        <FSkyButton
          testID="fees-month-receipt"
          label={t(pending ? "month.payment" : "month.receipt")}
          onPress={() => onPayment(cell.paymentId!)}
          style={styles.button}
        />
      ) : null}
    </View>
  );
}

export type ReceiptActions = { busy: boolean; error: boolean; share: (id: string) => void; print: (id: string) => void };

/** The stamp of a payment that stayed paid, or the cheque or method of one that didn't. */
export function PaymentMark({ payment, size }: { payment: FeePayment; size: number }) {
  const { t } = useFeeWords();
  const look = paymentLook(payment);
  if (look === "paid" || look === "partRefunded") {
    return (
      <View accessible accessibilityLabel={t("receipt.stampA11y")}>
        <WordStamp word={t("receipt.stamp")} size={size} />
      </View>
    );
  }
  return isPaper(payment.paymentMode) ? <ChequeArt width={size * 1.12} /> : <MethodIcon mode={modeKey(payment.paymentMode)} size={size * 0.72} />;
}

/** What a payment paid for, what became of it, and its receipt to share. */
export function ReceiptBody({ payment, actions }: { payment: FeePayment; actions: ReceiptActions }) {
  const { t, format, line } = useFeeWords();
  const { sky } = useFamilyTheme();
  const look = paymentLook(payment);
  const paper = isPaper(payment.paymentMode);
  const note =
    look === "paid"
      ? null
      : look === "waiting"
        ? t(paper ? "receipt.note.waitingPaper" : "receipt.note.waitingOther")
        : look === "returned"
          ? t(paper ? "receipt.note.returnedPaper" : "receipt.note.returnedOther")
          : look === "partRefunded"
            ? t("receipt.note.partRefunded", { amount: format.money(payment.refundedAmount) })
            : t(`receipt.note.${look}`);
  return (
    <>
      {note ? (
        <FText variant="skyRow" tint={sky.ink} style={styles.note} testID="fees-receipt-note">
          {note}
        </FText>
      ) : null}
      <View style={styles.lines}>
        {receiptLines(payment).map((item, i) => (
          <LineRow key={item.key} first={i === 0} line={item} name={line(item)} />
        ))}
        <TotalRow label={t(`receipt.total.${look}`)} amount={payment.totalAmount} struck={!counts(look)} />
      </View>
      {counts(look) || look === "refunded" ? (
        <View style={styles.pair}>
          <FSkyButton testID="payment-print" look="soft" label={t("receipt.print")} disabled={actions.busy} onPress={() => actions.print(payment.id)} />
          <FSkyButton testID="payment-share" icon="share" label={t("receipt.share")} loading={actions.busy} onPress={() => actions.share(payment.id)} style={styles.grow} />
        </View>
      ) : null}
      {actions.error ? (
        <FText variant="skyNote" tint={sky.hue.red.fg} align="center" style={styles.failed} accessibilityLiveRegion="polite">
          {t("documentFailed")}
        </FText>
      ) : null}
    </>
  );
}

/** One payment in the sheet: its amount and stamp, then its lines. */
export function ReceiptDetail({
  payment,
  actions,
}: {
  payment: FeePayment;
  actions: ReceiptActions;
}) {
  const { t, format, paidBy } = useFeeWords();
  const { sky } = useFamilyTheme();
  return (
    <View testID="fees-receipt-sheet">
      <View style={styles.head}>
        <View style={styles.grow}>
          <FText variant="skyFigure" tint={sky.ink} tabular numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} accessibilityRole="header">
            {format.money(payment.totalAmount)}
          </FText>
          <FText variant="skyRow" tint={sky.soft} numberOfLines={2}>
            {paidBy(payment)}
          </FText>
          <FText variant="skyRow" tint={sky.soft} numberOfLines={1}>
            {t("receipt.number", { number: payment.receiptNumber })}
          </FText>
        </View>
        <PaymentMark payment={payment} size={82} />
      </View>
      <ReceiptBody payment={payment} actions={actions} />
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  lines: { marginTop: 10 },
  button: { marginTop: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  note: { marginTop: 14 },
  pair: { flexDirection: "row", gap: 10, marginTop: 10 },
  failed: { marginTop: 10 },
});
