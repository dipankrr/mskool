import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { SwitchRow } from "../../../components/switch-row";
import { ThemedText } from "../../../components/themed-text";
import { setCollectedIncludesLateFees } from "../../../lib/fee-prefs";
import { feesBooksCopy } from "../../../lib/fees-books-copy";
import { formatMoney } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, spacing, touch } from "../../../theme/tokens";
import { Dot } from "../home/dot";
import { Sheet } from "../report/sheets";
import type { FeePaymentDay } from "../types";
import { dayTotal, money, waysOf, type Way } from "./figures";
import { cardStyle, TopPill } from "./ui";

const words = feesBooksCopy.payments;

/** Collected, how it came in, and Share. A tap on one way of paying lists only its payments. */
export function PaymentTop({ days, lateFees, lit, onWay, onCount, onShare }: { days: FeePaymentDay[]; lateFees: boolean; lit: Way | null; onWay: (way: Way) => void; onCount: () => void; onShare: () => void }) {
  const total = formatMoney(money(dayTotal(days, "cleared", lateFees)));
  const ways = waysOf(days, lateFees);
  const filled = ways.filter((way) => way.amount > 0n);
  return (
    <View style={[cardStyle, styles.card]}>
      <View style={styles.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${words.collected}, ${total}`}
          accessibilityHint={feesBooksCopy.counting.title}
          onPress={onCount}
          style={({ pressed }) => [styles.total, pressed ? styles.dim : null]}
          testID="fee-payments-total"
        >
          <ThemedText variant="meta" style={styles.label} maxFontSizeMultiplier={1.3}>
            {words.collected}
          </ThemedText>
          <View style={styles.amountRow}>
            <ThemedText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.1} style={styles.amount} testID="fee-payments-collected">
              {total}
            </ThemedText>
            <AppIcon name="chevronRight" size={18} color={colors.chevron} />
          </View>
        </Pressable>
        <TopPill label={words.share} icon="share" onPress={onShare} testID="fee-payments-share" />
      </View>
      <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {filled.length ? (
          filled.map(({ way, amount }) => <View key={way} style={[styles.part, { flex: Number(amount), backgroundColor: colors.ways[way], opacity: lit && lit !== way ? 0.3 : 1 }]} />)
        ) : (
          <View style={[styles.part, styles.none]} />
        )}
      </View>
      <View style={styles.ways}>
        {ways.map(({ way, amount }) => {
          const on = lit === way;
          return (
            <Pressable
              key={way}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${words.ways[way]}, ${formatMoney(money(amount))}`}
              accessibilityHint={words.onlyWay(words.ways[way])}
              onPress={() => onWay(way)}
              style={({ pressed }) => [styles.way, on ? { borderBottomColor: colors.ways[way] } : null, pressed ? styles.dim : null]}
              testID={`fee-payments-way-${way}`}
            >
              <View style={styles.wayLabel}>
                <Dot color={colors.ways[way]} />
                <ThemedText variant="meta" color={on ? colors.ink : colors.muted} maxFontSizeMultiplier={1.2}>
                  {words.ways[way]}
                </ThemedText>
              </View>
              <ThemedText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} style={styles.wayAmount}>
                {formatMoney(money(amount))}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** What Collected is made of, and what it leaves out. */
export function CountSheet({ days, refunded, lateFees, onClose }: { days: FeePaymentDay[]; refunded: string; lateFees: boolean; onClose: () => void }) {
  const say = feesBooksCopy.counting;
  const all = dayTotal(days, "cleared", true);
  const fees = dayTotal(days, "cleared", false);
  const line = (label: string, value: bigint, strong = false) => (
    <View style={[styles.line, strong ? styles.sum : null]}>
      <ThemedText variant={strong ? "bodyStrong" : "body"} style={styles.lineLabel}>
        {label}
      </ThemedText>
      <ThemedText variant="bodyStrong" style={styles.figures}>
        {formatMoney(money(value))}
      </ThemedText>
    </View>
  );
  return (
    <Sheet title={say.title} onClose={onClose} testID="fee-payments-count">
      <View style={styles.sheet}>
        {line(say.fees, fees)}
        {lateFees ? line(say.lateFees, all - fees) : null}
        {line(say.collected, lateFees ? all : fees, true)}
        <SwitchRow label={say.withLate} value={lateFees} onChange={setCollectedIncludesLateFees} testID="fee-payments-include-late-fees" />
        <ThemedText variant="meta" style={styles.group}>
          {say.notCounted}
        </ThemedText>
        {line(say.pending, dayTotal(days, "pending", true))}
        {line(say.undone, dayTotal(days, "undone", true))}
        {lateFees ? null : line(say.lateFees, all - fees)}
        <ThemedText variant="meta" style={styles.group}>
          {say.refundedHelp}
        </ThemedText>
        <View style={styles.line}>
          <ThemedText style={styles.lineLabel}>{say.refunded}</ThemedText>
          <ThemedText variant="bodyStrong" style={styles.figures}>
            {formatMoney(refunded)}
          </ThemedText>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.xs, paddingTop: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: 4 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  total: { flex: 1, minWidth: 0 },
  label: { fontSize: fontSize.small },
  amountRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  amount: { flexShrink: 1, fontSize: 34, lineHeight: 42, fontFamily: fontFamily.semibold, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  bar: { flexDirection: "row", gap: 2, height: 10, marginTop: 10 },
  part: { borderRadius: 3, minWidth: 3 },
  none: { flex: 1, backgroundColor: colors.field },
  ways: { flexDirection: "row", gap: spacing.sm, marginTop: 6 },
  way: { flex: 1, minWidth: 0, minHeight: touch.comfortable, justifyContent: "center", paddingVertical: 5, borderBottomWidth: 3, borderBottomColor: "transparent" },
  wayLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  wayAmount: { fontSize: fontSize.callout, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"] },
  dim: { opacity: 0.6 },
  sheet: { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
  line: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: spacing.md },
  lineLabel: { flex: 1 },
  sum: { borderTopWidth: 1, borderTopColor: colors.ink },
  figures: { fontVariant: ["tabular-nums"] },
  group: { marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});
