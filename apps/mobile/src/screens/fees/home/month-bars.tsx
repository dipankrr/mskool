import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { ThemedText } from "../../../components/themed-text";
import { monthNameOf, monthShortOf } from "../../../lib/fees";
import { feesHomeCopy as words } from "../../../lib/fees-home-copy";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, motion, spacing } from "../../../theme/tokens";
import { Dot } from "./dot";
import { barHeights, PREVIOUS, rupees, tallest, totals, type MonthBar } from "./figures";

const STACK = 88;
/** The top's side padding and the hero's own, both sides. */
const SIDES = (spacing.lg + spacing.xs) * 2;
/** Narrower than this and "May" would touch "Jun"; one letter each, as in the year view. */
const SHORT_NAME_WIDTH = 28;
/** So two bars in April don't become two blocks. */
const WIDEST = 52;

/**
 * Everything owed, month by month: received at the foot of each bar, due on top.
 * Tapping a bar asks about that month; tapping it again goes back to all of them.
 */
export function MonthBars({
  bars,
  allTimeDue,
  currentMonth,
  selected,
  onSelect,
}: {
  bars: MonthBar[];
  allTimeDue: string;
  currentMonth: string;
  selected: string | null;
  onSelect: (key: string | null) => void;
}) {
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const most = tallest(bars);
  const picked = bars.find((bar) => bar.key === selected) ?? null;
  const all = totals(bars, allTimeDue);
  const shortNames = (width - SIDES) / Math.max(1, bars.length) >= SHORT_NAME_WIDTH;
  /** Half the gap between bars, on each side of one. */
  const inset = shortNames ? 3.5 : 2;

  return (
    <View testID="fees-month-bars">
      <View style={styles.line} accessible accessibilityLiveRegion="polite">
        <Amount
          dot={colors.feesReceived}
          value={rupees(picked ? picked.paid : all.received)}
          after={words.receivedInline}
        />
        {picked ? (
          <Amount dot={colors.feesDue} value={rupees(picked.owed)} after={words.dueInline} />
        ) : (
          <ThemedText
            variant="meta"
            color={colors.onFeesTopMuted}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={1.15}
            style={styles.shrink}
          >
            {words.outOfAmount(rupees(all.outOf))}
          </ThemedText>
        )}
      </View>
      <View style={[styles.bars, { marginHorizontal: -inset }]}>
        {bars.map((bar) => {
          const heights = barHeights(bar, most, STACK);
          const on = bar.key === selected;
          const strong = picked ? on : bar.key === currentMonth;
          const name = bar.key === PREVIOUS ? words.lastYear : monthNameOf(bar.key);
          const short = bar.key === PREVIOUS ? words.old : monthShortOf(bar.key);
          return (
            <Pressable
              key={bar.key}
              accessibilityRole="button"
              accessibilityLabel={words.barLabel(name, rupees(bar.paid), rupees(bar.owed))}
              accessibilityHint={on ? words.barOnHint : words.barHint}
              accessibilityState={{ selected: on }}
              onPress={() => onSelect(on ? null : bar.key)}
              style={styles.slot}
              testID={`fees-bar-${bar.key}`}
            >
              <Animated.View
                style={[
                  styles.stack,
                  {
                    marginHorizontal: inset,
                    opacity: picked && !on ? 0.35 : 1,
                    transitionProperty: "opacity",
                    transitionDuration: still ? 0 : motion.base,
                  },
                ]}
              >
                {heights.owed > 0 ? (
                  <View
                    style={[
                      styles.due,
                      { height: heights.owed },
                      heights.paid > 0 ? null : styles.alone,
                    ]}
                  />
                ) : null}
                {heights.paid > 0 ? (
                  <View
                    style={[
                      styles.received,
                      { height: heights.paid },
                      heights.owed > 0 ? null : styles.alone,
                    ]}
                  />
                ) : null}
              </Animated.View>
              <ThemedText
                variant="caption"
                numberOfLines={1}
                ellipsizeMode="clip"
                maxFontSizeMultiplier={1.05}
                color={strong ? colors.onFeesTop : colors.onFeesTopMuted}
                style={[styles.label, strong ? styles.labelStrong : null]}
              >
                {shortNames || bar.key === PREVIOUS ? short : short.slice(0, 1)}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Amount({ dot, value, after }: { dot: string; value: string; after: string }) {
  return (
    <View style={styles.amount}>
      <Dot color={dot} />
      <ThemedText
        variant="meta"
        color={colors.onFeesTopMuted}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.15}
        style={styles.shrink}
      >
        <ThemedText variant="chip" maxFontSizeMultiplier={1.15} color={colors.onFeesTop}>
          {value}
        </ThemedText>
        {` ${after}`}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    minHeight: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  amount: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  shrink: { flexShrink: 1, fontVariant: ["tabular-nums"] },
  bars: { minHeight: 110, marginTop: 6, flexDirection: "row" },
  // The whole column takes the tap, not only the painted bar.
  slot: { flex: 1, minWidth: 0, maxWidth: WIDEST, justifyContent: "flex-end" },
  stack: { gap: 2 },
  due: {
    backgroundColor: colors.feesDue,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  received: {
    backgroundColor: colors.feesReceived,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
  },
  alone: {
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
  },
  label: {
    marginTop: 5,
    lineHeight: 15,
    textAlign: "center",
    fontFamily: fontFamily.regular,
  },
  labelStrong: { fontFamily: fontFamily.semibold },
});
