import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "../../../components/themed-text";
import { feesBooksCopy } from "../../../lib/fees-books-copy";
import { paymentModeLabel } from "../../../lib/fees";
import { formatReadableDate } from "../../../lib/format";
import { formatMoney, isPositiveMoney } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../../theme/tokens";
import { StudentFace } from "../../students/list/student-face";
import type { FeePaymentDay, FeePaymentListRow } from "../types";
import { dayTotal, hueOf, money, tileOf, waysOf, type Tab } from "./figures";
import { cardStyle, DateTile, dayBar, MoneyTile, ReceiptChip } from "./ui";

const words = feesBooksCopy.payments;
const TILE = { all: "in", cleared: "in", pending: "added", undone: "none" } as const;

/** One day's payments: its date, how the money came, the day's total, then each payment. */
export const PaymentDay = memo(function PaymentDay({
  date,
  today,
  rows,
  days,
  tab,
  lateFees,
  narrowed,
  onOpen,
}: {
  date: string;
  today: boolean;
  rows: FeePaymentListRow[];
  days: FeePaymentDay[];
  tab: Tab;
  lateFees: boolean;
  /** Filtered to some ways of paying, so splitting the total by way says nothing new. */
  narrowed: boolean;
  onOpen: (id: string) => void;
}) {
  const ways = tab === "pending" || tab === "undone" || narrowed ? [] : waysOf(days, lateFees).filter((way) => way.amount > 0n);
  const tile = tileOf(days, tab, lateFees);
  return (
    <View style={cardStyle} testID={`fee-payments-day-${date}`}>
      <View style={[dayBar, styles.head]} accessible accessibilityRole="header">
        <DateTile date={date} plain />
        <View style={styles.grow}>
          {today ? (
            <ThemedText variant="name" numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {feesBooksCopy.today}
            </ThemedText>
          ) : null}
          {ways.length ? (
            <View style={styles.ways}>
              {ways.map(({ way, amount }) => (
                <ThemedText key={way} variant="meta" maxFontSizeMultiplier={1.2}>
                  <ThemedText variant="meta" color={colors.ways[way]} style={styles.way}>
                    {words.ways[way]}
                  </ThemedText>
                  {/* One way only: its amount is the day total beside it. */}
                  {ways.length > 1 ? ` ${formatMoney(money(amount))}` : null}
                </ThemedText>
              ))}
            </View>
          ) : null}
        </View>
        <MoneyTile tone={TILE[tile]} big plain testID={`fee-payments-day-total-${date}`}>
          {formatMoney(money(dayTotal(days, tile, lateFees)))}
        </MoneyTile>
      </View>
      {rows.map((row) => (
        <Row key={row.id} row={row} onOpen={onOpen} />
      ))}
    </View>
  );
});

function Row({ row, onOpen }: { row: FeePaymentListRow; onOpen: (id: string) => void }) {
  const undone = row.status !== "cleared" && row.status !== "pending";
  const status = words.status[row.status];
  const mode = paymentModeLabel(row.mode);
  const notes = [
    isPositiveMoney(row.lateFeeAmount) ? words.lateFee(formatMoney(row.lateFeeAmount)) : null,
    isPositiveMoney(row.refundedAmount) ? words.refunded(formatMoney(row.refundedAmount)) : null,
  ].filter((note) => note !== null);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[row.studentName, formatMoney(row.totalAmount), [mode, status].filter(Boolean).join(" "), row.receiptNumber, formatReadableDate(row.paymentDate), ...notes].join(", ")}
      accessibilityHint={words.opens}
      onPress={() => onOpen(row.id)}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      testID={`fee-payment-row-${row.id}`}
    >
      <StudentFace id={row.studentId} name={row.studentName} photo={row.photo} size={38} />
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={1} maxFontSizeMultiplier={1.4}>
          {row.studentName}
        </ThemedText>
        <ReceiptChip>{row.receiptNumber}</ReceiptChip>
        {notes.map((note) => (
          <ThemedText key={note} variant="meta" color={colors.tone.caution.fg} maxFontSizeMultiplier={1.3} style={styles.note}>
            {note}
          </ThemedText>
        ))}
      </View>
      <View style={styles.end}>
        <ThemedText numberOfLines={1} maxFontSizeMultiplier={1.2} color={undone ? colors.muted : colors.ink} style={[styles.amount, undone ? styles.struck : null]}>
          {formatMoney(row.totalAmount)}
        </ThemedText>
        <ThemedText
          variant="meta"
          color={undone ? colors.tone.critical.fg : status ? colors.tone.caution.fg : colors.ways[hueOf(row.mode)]}
          maxFontSizeMultiplier={1.2}
          style={status ? null : styles.soft}
        >
          {status ? `${mode} ${status}` : mode}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingLeft: 10, paddingRight: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  ways: { flexDirection: "row", flexWrap: "wrap", columnGap: 10 },
  way: { fontFamily: fontFamily.semibold },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.canvas },
  note: { marginTop: 2 },
  end: { alignItems: "flex-end", flexShrink: 0, maxWidth: "46%" },
  amount: { fontSize: fontSize.callout, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"] },
  struck: { fontFamily: fontFamily.medium, textDecorationLine: "line-through" },
  soft: { fontFamily: fontFamily.medium, opacity: 0.85 },
});
