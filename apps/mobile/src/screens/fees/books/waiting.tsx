import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { CapsuleButton } from "../../../components/capsule-button";
import { Notice } from "../../../components/notice";
import { ThemedText } from "../../../components/themed-text";
import { toFriendlyError } from "../../../lib/errors";
import { feesBooksCopy } from "../../../lib/fees-books-copy";
import { formatReadableDate } from "../../../lib/format";
import { formatMoney, sumMoney } from "../../../lib/money";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";
import { StudentFace } from "../../students/list/student-face";
import { Sheet } from "../report/sheets";
import type { FeePaymentListRow } from "../types";
import { refreshAfter } from "./payment-sheets";

const words = feesBooksCopy.waiting;

/** Money taken but not in the bank yet. Orange, so it is never read as one more payment. */
export function WaitingCard({ rows, count, amount, onPress }: { rows: FeePaymentListRow[]; count: number; amount: string; onPress: () => void }) {
  const cheques = rows.every((row) => row.mode === "cheque");
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.card, pressed ? styles.dim : null]} testID="fee-payments-waiting">
      <AppIcon name="modeCheque" size={26} color={colors.waiting.fg} />
      <View style={styles.grow}>
        <ThemedText variant="name" color={colors.waiting.fg} maxFontSizeMultiplier={1.3}>
          {feesBooksCopy.payments.toClear(count, cheques)}
        </ThemedText>
        <ThemedText variant="meta" color={colors.waiting.fg} maxFontSizeMultiplier={1.3}>
          {feesBooksCopy.payments.notCounted}
        </ThemedText>
      </View>
      <ThemedText variant="name" color={colors.waiting.fg} maxFontSizeMultiplier={1.2} style={styles.figures}>
        {formatMoney(amount)}
      </ThemedText>
      <AppIcon name="chevronRight" size={18} color={colors.waiting.fg} />
    </Pressable>
  );
}

/** Each one with its bank and number, and the two things that can happen to it. */
export function WaitingSheet({
  organizationId,
  schoolId,
  rows,
  canMark,
  onOpen,
  onBounced,
  onPrint,
  onClose,
}: {
  organizationId: string;
  schoolId: string;
  rows: FeePaymentListRow[];
  canMark: boolean;
  onOpen: (id: string) => void;
  onBounced: (id: string) => void;
  onPrint: () => void;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const clear = trpc.fees.payment.clear.useMutation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const markCleared = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await clear.mutateAsync({ organizationId, schoolId, id, reason: words.reason });
    } catch (cause) {
      setError(cause);
    }
    // Also after a refusal: someone else may have marked it first.
    await refreshAfter(utils);
    setBusy(null);
  };

  return (
    <Sheet
      title={words.title}
      sub={rows.length ? words.sub(formatMoney(sumMoney(rows.map((row) => row.totalAmount)))) : undefined}
      onClose={onClose}
      footer={rows.length ? <CapsuleButton title={words.print} icon="print" variant="secondary" size="compact" onPress={onPrint} style={styles.wide} testID="fee-payments-waiting-print" /> : undefined}
      testID="fee-payments-waiting-sheet"
    >
      {error ? (
        <View style={styles.pad}>
          <Notice tone="critical" message={toFriendlyError(error).message} testID="fee-payments-waiting-error" />
        </View>
      ) : null}
      {rows.length === 0 ? (
        <ThemedText variant="body" color={colors.muted} style={styles.pad}>
          {words.none}
        </ThemedText>
      ) : null}
      {rows.map((row, index) => (
        <View key={row.id} style={index ? styles.line : null} testID={`fee-payments-waiting-${row.id}`}>
          <Pressable accessibilityRole="button" accessibilityHint={feesBooksCopy.payments.opens} onPress={() => onOpen(row.id)} style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
            <StudentFace id={row.studentId} name={row.studentName} photo={row.photo} size={38} />
            <View style={styles.grow}>
              <ThemedText variant="name" numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {row.studentName}
              </ThemedText>
              <ThemedText variant="meta" maxFontSizeMultiplier={1.3}>
                {[row.bankName, row.reference].filter(Boolean).join(" · ")}
              </ThemedText>
              <ThemedText variant="meta" maxFontSizeMultiplier={1.3}>
                {row.chequeDate ? words.dated(formatReadableDate(row.chequeDate)) : words.taken(formatReadableDate(row.paymentDate))}
              </ThemedText>
            </View>
            <ThemedText variant="name" maxFontSizeMultiplier={1.2} style={styles.figures}>
              {formatMoney(row.totalAmount)}
            </ThemedText>
          </Pressable>
          {canMark ? (
            <View style={styles.pair}>
              <CapsuleButton title={words.bounced} variant="destructive" size="compact" disabled={busy !== null} onPress={() => onBounced(row.id)} style={styles.half} testID={`fee-payments-bounced-${row.id}`} />
              <CapsuleButton title={words.cleared} size="compact" loading={busy === row.id} disabled={busy !== null} onPress={() => void markCleared(row.id)} style={styles.half} testID={`fee-payments-cleared-${row.id}`} />
            </View>
          ) : null}
        </View>
      ))}
      {!canMark && rows.length ? (
        <ThemedText variant="meta" style={styles.pad}>
          {words.noRight}
        </ThemedText>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md, marginHorizontal: spacing.lg, paddingVertical: 9, paddingLeft: spacing.lg, paddingRight: 10, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.waiting.line, backgroundColor: colors.waiting.bg },
  dim: { opacity: 0.6 },
  grow: { flex: 1, minWidth: 0 },
  figures: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingHorizontal: spacing.xl },
  pressed: { backgroundColor: colors.canvas },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pair: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: 14 },
  half: { flex: 1 },
  wide: { alignSelf: "stretch" },
  pad: { paddingVertical: spacing.lg, paddingHorizontal: spacing.xl },
});
