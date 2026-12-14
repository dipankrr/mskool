import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { monthNameOf } from "../../../lib/fees";
import { feesHomeCopy as words } from "../../../lib/fees-home-copy";
import { formatMoney } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, motion, spacing } from "../../../theme/tokens";
import type { FeesOverview } from "../types";
import { Dot } from "./dot";
import type { MonthBar } from "./figures";
import { MonthBars } from "./month-bars";
import { MonthRing } from "./month-ring";

export type DueView = "month" | "total";

/**
 * The two due figures, which are also the switch: this month as a ring, or
 * everything owed as one bar per month.
 */
export function DueHero({
  overview,
  bars,
  barsFailed,
  view,
  selected,
  onView,
  onSelect,
}: {
  overview: FeesOverview;
  /** Null until the months have loaded. */
  bars: MonthBar[] | null;
  barsFailed: boolean;
  view: DueView;
  selected: string | null;
  onView: (view: DueView) => void;
  onSelect: (key: string | null) => void;
}) {
  const month = monthNameOf(overview.month);
  return (
    <View style={styles.hero}>
      <View style={styles.duo} accessibilityRole="tablist">
        <Figure
          label={words.monthDue(month)}
          amount={overview.dueThisMonth}
          on={view === "month"}
          onPress={() => onView("month")}
          testID="fees-month-due"
        />
        <Figure
          label={words.totalDue}
          amount={overview.allTimeDue}
          on={view === "total"}
          onPress={() => onView("total")}
          testID="fees-all-time-due"
        />
      </View>
      <View style={styles.picture}>
        {view === "month" ? (
          <Animated.View key="month" entering={FadeIn.duration(motion.base)}>
            <MonthRing
              month={month}
              received={overview.paidOnThisMonth}
              due={overview.dueThisMonth}
              billed={overview.billedThisMonth}
            />
          </Animated.View>
        ) : bars ? (
          <Animated.View key="total" entering={FadeIn.duration(motion.base)}>
            <MonthBars
              bars={bars}
              allTimeDue={overview.allTimeDue}
              currentMonth={overview.month}
              selected={selected}
              onSelect={onSelect}
            />
          </Animated.View>
        ) : barsFailed ? (
          <ThemedText variant="meta" color={colors.onFeesTopMuted} testID="fees-months-failed">
            {words.monthsFailed}
          </ThemedText>
        ) : (
          <Skeleton height={134} style={styles.wash} />
        )}
      </View>
    </View>
  );
}

export function DueHeroSkeleton() {
  return (
    <View style={styles.hero}>
      <View style={styles.duo}>
        <Skeleton height={60} style={[styles.figure, styles.wash]} />
        <Skeleton height={60} style={[styles.figure, styles.wash]} />
      </View>
      <View style={styles.picture}>
        <Skeleton height={134} style={styles.wash} />
      </View>
    </View>
  );
}

function Figure({
  label,
  amount,
  on,
  onPress,
  testID,
}: {
  label: string;
  amount: string;
  on: boolean;
  onPress: () => void;
  testID: string;
}) {
  const color = on ? colors.onFeesTop : colors.onFeesTopMuted;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={`${label}: ${formatMoney(amount)}`}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.figure,
        styles.underline,
        on ? styles.underlineOn : null,
        pressed ? styles.dim : null,
      ]}
      testID={testID}
    >
      <View style={styles.label}>
        <Dot color={colors.feesDue} />
        <ThemedText
          variant="meta"
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
          color={color}
          style={styles.labelText}
        >
          {label}
        </ThemedText>
      </View>
      <ThemedText
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        maxFontSizeMultiplier={1.15}
        color={color}
        style={[styles.amount, on ? styles.amountOn : null]}
      >
        {formatMoney(amount)}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.xs,
    paddingBottom: 18,
  },
  wash: { backgroundColor: colors.onFeesTopWash },
  duo: { flexDirection: "row", gap: spacing.lg },
  figure: { flex: 1, minWidth: 0 },
  underline: {
    paddingBottom: 9,
    borderBottomWidth: 2,
    borderBottomColor: colors.onFeesTopLine,
  },
  underlineOn: { borderBottomColor: colors.onFeesTop },
  dim: { opacity: 0.6 },
  label: { flexDirection: "row", alignItems: "center", gap: 6 },
  labelText: { flexShrink: 1 },
  amount: {
    fontSize: 24,
    lineHeight: 32,
    fontFamily: fontFamily.semibold,
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
  },
  amountOn: { fontSize: 28 },
  // The same height for the ring and the bars, so switching moves nothing below.
  picture: { minHeight: 148, paddingTop: 14, justifyContent: "center" },
});
