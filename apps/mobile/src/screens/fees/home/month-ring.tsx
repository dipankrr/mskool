import { StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { ThemedText } from "../../../components/themed-text";
import { feesHomeCopy as words } from "../../../lib/fees-home-copy";
import { formatMoney } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize } from "../../../theme/tokens";
import { Dot } from "./dot";
import { percentReceived, ringArcs } from "./figures";

const SIZE = 124;
const STROKE = 15;
const RADIUS = 54;
const ROUND = 2 * Math.PI * RADIUS;
const GAP = 3;

/** How much of this month's fees has come in. */
export function MonthRing({
  month,
  received,
  due,
  billed,
}: {
  month: string;
  received: string;
  due: string;
  billed: string;
}) {
  const percent = percentReceived(received, due);
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        percent === null
          ? words.ringEmptyLabel(month)
          : words.ringLabel(month, percent, formatMoney(received), formatMoney(billed))
      }
      testID="fees-month-ring"
    >
      <Ring received={received} due={due} color={colors.onFeesTop} muted={colors.onFeesTopMuted} />
      <View style={styles.facts}>
        <Fact label={words.received} value={formatMoney(received)} dot={colors.feesReceived} />
        <Fact label={words.outOf} value={formatMoney(billed)} />
      </View>
    </View>
  );
}

/** The ring itself, with the share received in the middle. */
export function Ring({ received, due, color, muted, word = words.receivedInline, share }: { received: string; due: string; color: string; muted: string; word?: string; /** Written in place of the rounded percent. */ share?: string }) {
  const percent = percentReceived(received, due);
  const arcs = ringArcs(received, due, ROUND, GAP);
  return (
      <View style={styles.ring}>
        <Svg width={SIZE} height={SIZE} style={styles.svg}>
          {percent === null ? <Arc color={colors.onFeesTopLine} length={ROUND} start={0} /> : null}
          {arcs.received > 0 ? (
            <Arc color={colors.feesReceived} length={arcs.received} start={0} />
          ) : null}
          {arcs.due > 0 ? (
            <Arc color={colors.feesDue} length={arcs.due} start={arcs.dueStart} />
          ) : null}
        </Svg>
        <View style={styles.middle}>
          {percent === null ? null : (
            <ThemedText
              color={color}
              maxFontSizeMultiplier={1.1}
              style={styles.percent}
            >
              {share ?? `${percent}%`}
            </ThemedText>
          )}
          <ThemedText
            variant="caption"
            color={muted}
            maxFontSizeMultiplier={1.1}
            style={styles.middleText}
          >
            {percent === null ? words.nothingBilled : word}
          </ThemedText>
        </View>
      </View>
  );
}

function Arc({ color, length, start }: { color: string; length: number; start: number }) {
  return (
    <Circle
      cx={SIZE / 2}
      cy={SIZE / 2}
      r={RADIUS}
      fill="none"
      stroke={color}
      strokeWidth={STROKE}
      strokeDasharray={length >= ROUND ? undefined : `${length} ${ROUND - length}`}
      strokeDashoffset={-start}
    />
  );
}

function Fact({ label, value, dot }: { label: string; value: string; dot?: string }) {
  return (
    <View>
      <View style={styles.factLabel}>
        {dot ? <Dot color={dot} /> : null}
        <ThemedText variant="meta" color={colors.onFeesTopMuted} maxFontSizeMultiplier={1.2}>
          {label}
        </ThemedText>
      </View>
      <ThemedText
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        maxFontSizeMultiplier={1.2}
        color={colors.onFeesTop}
        style={styles.factValue}
      >
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 22 },
  ring: { width: SIZE, height: SIZE },
  // Start the first arc at 12 o'clock.
  svg: { transform: [{ rotate: "-90deg" }] },
  middle: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: STROKE + 8,
  },
  middleText: { fontFamily: fontFamily.regular, textAlign: "center" },
  percent: {
    fontSize: 28,
    lineHeight: 30,
    fontFamily: fontFamily.semibold,
    letterSpacing: -0.5,
    fontVariant: ["tabular-nums"],
  },
  facts: { flex: 1, minWidth: 0, gap: 10 },
  factLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  factValue: {
    fontSize: fontSize.title,
    lineHeight: 25,
    fontFamily: fontFamily.semibold,
    fontVariant: ["tabular-nums"],
  },
});
