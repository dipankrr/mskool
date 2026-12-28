import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../../components/capsule-button";
import { ChoicePills } from "../../../components/choice-pills";
import { DateField } from "../../../components/date-field";
import { FormField } from "../../../components/form-field";
import { FormSheet } from "../../../components/form-sheet";
import { Notice } from "../../../components/notice";
import { useSessionOpen } from "../../../hooks/use-session-open";
import { copy } from "../../../lib/copy";
import { isConflict, toFriendlyError } from "../../../lib/errors";
import { referenceFields, REFUND_MODES, REFUND_MODE_LABEL } from "../../../lib/fees";
import type { PaymentActionSpec, PaymentMode } from "../../../lib/fees";
import { todayIso } from "../../../lib/format";
import { formatMoney, parseMoney, sanitizeAmountInput, toInputAmount, toMoneyString } from "../../../lib/money";
import { trpc } from "../../../lib/trpc";
import { spacing } from "../../../theme/tokens";

/** Every screen that shows money: after a payment changes, none of them may keep the old figure. */
export const refreshAfter = (utils: ReturnType<typeof trpc.useUtils>) =>
  Promise.all([
    utils.fees.payment.list.invalidate(),
    utils.fees.payment.detail.invalidate(),
    utils.fees.installment.dues.invalidate(),
    utils.fees.matrix.list.invalidate(),
    utils.fees.matrix.cell.invalidate(),
    utils.fees.ledger.list.invalidate(),
    utils.fees.assignment.byStudent.invalidate(),
    utils.fees.dashboard.invalidate(),
  ]);

/**
 * A status transition (clear / cancel / bounce / reverse). The server requires
 * a reason on every one, so the sheet cannot submit without it.
 */
export function TransitionSheet({
  organizationId,
  schoolId,
  spec,
  paymentId,
  onClose,
  onDone,
}: {
  organizationId: string;
  schoolId: string;
  spec: PaymentActionSpec;
  paymentId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const clear = trpc.fees.payment.clear.useMutation();
  const cancel = trpc.fees.payment.cancel.useMutation();
  const bounce = trpc.fees.payment.bounce.useMutation();
  const reverse = trpc.fees.payment.reverse.useMutation();
  const utils = trpc.useUtils();

  const pending =
    clear.isPending ||
    cancel.isPending ||
    bounce.isPending ||
    reverse.isPending;

  const reasonError =
    submitted && reason.trim().length === 0
      ? copy.fees.payment.reasonRequired
      : undefined;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (reason.trim().length === 0) return;

    const payload = {
      organizationId,
      schoolId,
      id: paymentId,
      reason: reason.trim(),
    };

    try {
      if (spec.action === "clear") await clear.mutateAsync(payload);
      else if (spec.action === "cancel") await cancel.mutateAsync(payload);
      else if (spec.action === "bounce") await bounce.mutateAsync(payload);
      else if (spec.action === "reverse") await reverse.mutateAsync(payload);
      else return;

      await refreshAfter(utils);

      onDone(copy.fees.payment.done(spec.label));
    } catch (cause) {
      setError(cause);
      // Already done, by an earlier press or someone else: show it behind the sheet.
      if (isConflict(cause)) {
        void utils.fees.payment.invalidate();
        void utils.fees.ledger.list.invalidate();
      }
    }
  };

  return (
    <FormSheet
      title={copy.fees.payment.confirmTitle(spec.label)}
      onClose={onClose}
      testIDPrefix="fee-payment-transition"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={copy.common.cancel}
            variant="secondary"
            size="compact"
            onPress={onClose}
            testID="fee-payment-transition-cancel"
          />
          <CapsuleButton
            title={
              pending
                ? copy.fees.payment.working
                : copy.fees.payment.confirmAction
            }
            variant={spec.destructive ? "destructive" : "primary"}
            size="compact"
            loading={pending}
            onPress={() => void submit()}
            testID="fee-payment-transition-confirm"
          />
        </View>
      }
    >
      <Notice
        tone={spec.destructive ? "critical" : "neutral"}
        message={spec.warning}
        testID="fee-payment-transition-warning"
      />

      <FormField
        label={copy.fees.payment.reasonLabel}
        value={reason}
        onChangeText={setReason}
        placeholder={copy.fees.payment.reasonPlaceholder}
        help={copy.fees.payment.reasonHelp}
        error={reasonError}
        multiline
        numberOfLines={3}
        maxLength={255}
        testID="fee-payment-transition-reason"
      />

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-payment-transition-error"
        />
      ) : null}
    </FormSheet>
  );
}

/**
 * A payment's refunds in the ledger. A refund's row references the refund, not
 * the payment; it carries the payment's receipt number. A reversal also writes
 * `fee_refund` but references the payment itself, so the table tells the two apart.
 */
export function refundsOn<Row extends { transactionType: string; referenceTable: string | null; receiptNumber: string | null }>(
  rows: readonly Row[],
  payment: { receiptNumber: string } | null,
): Row[] {
  return rows.filter(
    (row) =>
      row.transactionType === "fee_refund" &&
      row.referenceTable === "fee_refunds" &&
      payment !== null &&
      row.receiptNumber === payment.receiptNumber,
  );
}

/**
 * A refund against this payment. The amount cannot exceed what the payment
 * still holds; the reference is required for every non-cash mode, matching the
 * server's refund contract.
 */
export function RefundSheet({
  organizationId,
  schoolId,
  paymentId,
  maxAmount,
  alreadyRefunded,
  reloadRefunded,
  onClose,
  onDone,
}: {
  organizationId: string;
  schoolId: string;
  paymentId: string;
  maxAmount: string;
  /** Null when this login can't read the ledger, so the screen doesn't know. */
  alreadyRefunded: string | null;
  reloadRefunded: () => Promise<string | null>;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [amount, setAmount] = useState(toInputAmount(maxAmount));
  const [date, setDate] = useState(todayIso());
  const [mode, setMode] = useState<(typeof REFUND_MODES)[number]>("cash");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  // Only a closed session asks (decision 11); an open one always reopens dues.
  const sessionOpen = useSessionOpen();
  const [owedAgain, setOwedAgain] = useState<"again" | "back">("again");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const refund = trpc.fees.payment.refund.useMutation();
  // What had gone back when this sheet opened. Pressed again after a lost reply,
  // the server sees more has gone back since and refuses a second refund.
  const seenRefunded = useRef(alreadyRefunded);
  const utils = trpc.useUtils();

  const fields = referenceFields(mode as PaymentMode);
  const today = todayIso();

  const parsed = parseMoney(amount);
  const limit = parseMoney(maxAmount) ?? 0n;
  const amountError =
    submitted && (parsed === null || parsed <= 0n || parsed > limit)
      ? copy.fees.payment.refundAmountError(maxAmount)
      : undefined;
  const referenceError =
    submitted && fields.reference && reference.trim().length === 0
      ? copy.fees.payment.refundReferenceRequired
      : undefined;
  const reasonError =
    submitted && reason.trim().length === 0
      ? copy.fees.payment.refundReasonRequired
      : undefined;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (parsed === null || parsed <= 0n || parsed > limit) return;
    if (fields.reference && reference.trim().length === 0) return;
    if (reason.trim().length === 0) return;

    try {
      await refund.mutateAsync({
        organizationId,
        schoolId,
        data: {
          originalPaymentId: paymentId,
          refundAmount: toMoneyString(parsed),
          refundDate: date,
          refundMode: mode,
          transactionReference: fields.reference ? reference.trim() : null,
          reason: reason.trim(),
          alreadyRefunded: seenRefunded.current,
          ...(sessionOpen ? {} : { reopensDues: owedAgain === "again" }),
        },
      });

      await refreshAfter(utils);

      onDone(copy.fees.payment.refundDone(formatMoney(toMoneyString(parsed))));
    } catch (cause) {
      setError(cause);
      // Staff have now been told; load what is true so the next press is deliberate.
      if (isConflict(cause)) seenRefunded.current = await reloadRefunded();
    }
  };

  return (
    <FormSheet
      title={copy.fees.payment.refundTitle}
      onClose={onClose}
      testIDPrefix="fee-payment-refund"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={copy.common.cancel}
            variant="secondary"
            size="compact"
            onPress={onClose}
            testID="fee-payment-refund-cancel"
          />
          <CapsuleButton
            title={
              refund.isPending
                ? copy.fees.payment.refunding
                : copy.fees.payment.refundSubmit
            }
            variant="destructive"
            size="compact"
            loading={refund.isPending}
            onPress={() => void submit()}
            testID="fee-payment-refund-confirm"
          />
        </View>
      }
    >
      <Notice
        tone="critical"
        message={copy.fees.payment.refundIntro}
        testID="fee-payment-refund-intro"
      />

      <FormField
        label={copy.fees.payment.refundAmountLabel}
        value={amount}
        onChangeText={(next) => setAmount(sanitizeAmountInput(next))}
        keyboardType="decimal-pad"
        suffix="₹"
        help={copy.fees.payment.refundAmountHelp(formatMoney(maxAmount))}
        error={amountError}
        maxLength={12}
        testID="fee-payment-refund-amount"
      />

      <DateField
        label={copy.fees.payment.refundDateLabel}
        value={date}
        onChange={setDate}
        maximumDate={today}
        testID="fee-payment-refund-date"
      />

      <ChoicePills
        label={copy.fees.payment.refundModeLabel}
        value={mode}
        options={REFUND_MODES.map((option) => ({
          value: option,
          label: REFUND_MODE_LABEL[option],
        }))}
        onChange={setMode}
        testIDPrefix="fee-payment-refund-mode"
      />

      {sessionOpen ? null : (
        <ChoicePills
          label={copy.fees.payment.refundOwedLabel}
          value={owedAgain}
          options={[
            { value: "again" as const, label: copy.fees.payment.refundOwedAgain },
            { value: "back" as const, label: copy.fees.payment.refundMoneyBack },
          ]}
          help={
            owedAgain === "again"
              ? copy.fees.payment.refundOwedAgainHelp
              : copy.fees.payment.refundMoneyBackHelp
          }
          onChange={setOwedAgain}
          testIDPrefix="fee-payment-refund-owed"
        />
      )}

      {fields.reference ? (
        <FormField
          label={copy.fees.payment.refundReferenceLabel}
          value={reference}
          onChangeText={setReference}
          placeholder={fields.placeholder}
          help={fields.hint ?? undefined}
          error={referenceError}
          autoCapitalize="characters"
          maxLength={150}
          testID="fee-payment-refund-reference"
        />
      ) : null}

      <FormField
        label={copy.fees.payment.refundReasonLabel}
        value={reason}
        onChangeText={setReason}
        placeholder={copy.fees.payment.refundReasonPlaceholder}
        error={reasonError}
        multiline
        numberOfLines={3}
        maxLength={500}
        testID="fee-payment-refund-reason"
      />

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-payment-refund-error"
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  sheetFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
});
