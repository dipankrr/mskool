import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { Card } from "../../../components/card";
import { SegmentBar } from "../../../components/segment-bar";
import { ThemedText } from "../../../components/themed-text";
import { monthNameOf, monthShortOf, paymentModeLabel } from "../../../lib/fees";
import { feesReportCopy as words } from "../../../lib/fees-report-copy";
import { formatMoney } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../../theme/tokens";
import { SectionHead } from "../home/section-head";
import type { FeeMonthReport } from "../types";
import { bestDay, byWay, dayLong, daysIn, dayTaken, nearestDay, paise, rupees, share, wayColor, type ReportDay } from "./figures";
import { Line } from "./parts";

const CHART = 120;
const FEW = 5;

/** The money that came in: day by day, how, for what, what went back, and who took it. */
export function Received({ report, onDay }: { report: FeeMonthReport; onDay?: (day: ReportDay) => void }) {
  const month = monthNameOf(report.month);
  const [by, setBy] = useState<"month" | "fee">("month");
  const [all, setAll] = useState(false);
  const { back, ways, waiting } = report.received;
  const paidFor = report.paidFor;
  const reasons = (
    by === "month"
      ? [
          [words.monthFees(month), paidFor.thisMonth],
          [words.older, paidFor.older],
          [words.lastSession, paidFor.lastSession],
          [words.ahead, paidFor.ahead],
          [words.lateFees, paidFor.lateFees],
        ]
      : [...paidFor.heads.map((head) => [head.name, head.amount]), [words.lastSession, paidFor.lastSession], [words.lateFees, paidFor.lateFees]]
  ).filter(([, amount]) => paise(amount) > 0n) as [string, string][];
  const wentBack = paise(back) > 0n;
  const changes = all ? report.corrections : report.corrections.slice(0, FEW);
  const letOff = (
    [
      [words.letOffLate, report.letOff.lateFees],
      [words.letOffFees, report.letOff.fees],
      [words.letOffDiscounts, report.letOff.discounts],
    ] as const
  ).filter(([, amount]) => paise(amount) !== 0n);

  return (
    <View testID="fee-report-received">
      <Days report={report} onDay={onDay} />

      {ways.length > 0 || wentBack ? (
        <>
          <SectionHead title={words.how} />
          <Card padless style={styles.side}>
            {byWay(ways).map((way, index) => (
              <Line key={way.mode} first={index === 0} dot={wayColor(way.mode)} label={paymentModeLabel(way.mode)} value={formatMoney(way.amount)} />
            ))}
            {wentBack ? <Line first={ways.length === 0} dot={null} label={words.back} value={rupees(-paise(back))} tone="critical" /> : null}
          </Card>
        </>
      ) : null}
      {waiting.count > 0 ? (
        <ThemedText variant="meta" color={colors.tone.caution.fg} maxFontSizeMultiplier={1.3} style={styles.note}>
          {words.waiting(formatMoney(waiting.amount))}
        </ThemedText>
      ) : null}

      {reasons.length > 0 ? (
        <>
          <SectionHead title={words.what} />
          <View style={styles.switch}>
            <SegmentBar
              label={words.what}
              value={by}
              onChange={setBy}
              options={[
                { value: "month", label: words.byMonth, testID: "fee-report-by-month" },
                { value: "fee", label: words.byFee, testID: "fee-report-by-fee" },
              ]}
            />
          </View>
          <Card padless style={styles.side}>
            {reasons.map(([label, amount], index) => (
              <Line key={label} first={index === 0} label={label} value={formatMoney(amount)} />
            ))}
            {wentBack ? <Line label={words.back} value={rupees(-paise(back))} tone="critical" /> : null}
          </Card>
        </>
      ) : null}

      <SectionHead title={words.changes} />
      <Card padless style={styles.side}>
        {changes.map((row, index) => (
          <Line
            key={`${row.paymentId}-${row.kind}-${index}`}
            first={index === 0}
            strong
            label={[row.studentName, [row.className, row.sectionName].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
            sub={`${words.kind[row.kind]}: ${row.reason || words.noReason}`}
            value={row.counted ? rupees(-paise(row.amount)) : formatMoney(row.amount)}
            tone={row.counted ? undefined : "muted"}
            valueSub={row.counted ? `${Number(row.date.slice(8, 10))} ${monthShortOf(row.date)}` : words.notCounted}
          />
        ))}
        {report.corrections.length > changes.length ? (
          <Line label={words.showAll(report.corrections.length)} strong onPress={() => setAll(true)} testID="fee-report-all-changes" />
        ) : null}
        {letOff.map(([label, amount], index) => (
          <Line key={label} first={index === 0 && changes.length === 0} label={label} value={formatMoney(amount)} />
        ))}
        {changes.length === 0 && letOff.length === 0 ? <Line first label={words.noChanges(month)} /> : null}
      </Card>

      {report.who.length > 0 ? (
        <>
          <SectionHead title={words.who} />
          <Card padless style={styles.side}>
            {report.who.map((row, index) => (
              <Line
                key={index}
                first={index === 0}
                strong
                label={row.name ?? words.unknown}
                sub={words.receipts(row.receipts)}
                value={rupees(paise(row.cash) + paise(row.other))}
                valueSub={words.inCash(formatMoney(row.cash))}
              />
            ))}
          </Card>
        </>
      ) : null}
    </View>
  );
}

/** A bar for each day; a tap anywhere picks the nearest day with money. */
function Days({ report, onDay }: { report: FeeMonthReport; onDay?: (day: ReportDay) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const best = bestDay(report.days);
  const day = report.days.find((row) => row.date === picked) ?? best;
  if (!best || !day) {
    return (
      <Card style={styles.first}>
        <ThemedText>{words.noMoney(monthNameOf(report.month))}</ThemedText>
      </Card>
    );
  }
  const count = daysIn(report.month);
  const most = dayTaken(best);
  const at = report.days.indexOf(day);
  const on = Number(day.date.slice(8, 10));
  const byDate = new Map(report.days.map((row) => [Number(row.date.slice(8, 10)), row]));
  const step = (by: number) => setPicked(report.days[Math.min(report.days.length - 1, Math.max(0, at + by))]!.date);
  return (
    <Card padless style={styles.first}>
      <View style={styles.dayHead}>
        <ThemedText maxFontSizeMultiplier={1.3}>{dayLong(day.date)}</ThemedText>
        <ThemedText maxFontSizeMultiplier={1.2} style={styles.dayAmount}>
          {rupees(dayTaken(day))}
        </ThemedText>
      </View>
      <Pressable
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={words.dayChart}
        accessibilityValue={{ text: words.dayChartValue(dayLong(day.date), rupees(dayTaken(day)), day.receipts) }}
        accessibilityActions={[
          { name: "increment", label: words.nextDay },
          { name: "decrement", label: words.previousDay },
        ]}
        onAccessibilityAction={(event) => step(event.nativeEvent.actionName === "increment" ? 1 : -1)}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onPress={(event) => {
          if (width === 0) return;
          const near = nearestDay(report.days, event.nativeEvent.locationX / width, count);
          if (near) setPicked(near.date);
        }}
        style={styles.chart}
        testID="fee-report-days"
      >
        {/* The bars never take the touch, so its position is always the chart's own. */}
        <View style={styles.bars} pointerEvents="none">
          {Array.from({ length: count }, (_, index) => {
            const ways = byWay(byDate.get(index + 1)?.ways ?? []);
            return (
              <View key={index} style={[styles.bar, index + 1 === on ? null : styles.dim]}>
                {ways.map((way, place) => (
                  <View
                    key={way.mode}
                    style={[
                      place === ways.length - 1 ? styles.cap : null,
                      { height: Math.max(2, share(paise(way.amount), most) * CHART), backgroundColor: wayColor(way.mode) },
                    ]}
                  />
                ))}
              </View>
            );
          })}
        </View>
        <View style={styles.axis} pointerEvents="none">
          {Array.from({ length: count }, (_, index) => {
            const date = index + 1;
            const shown = date === on || (date % 7 === 1 && Math.abs(date - on) > 1);
            return (
              <View key={index} style={styles.tick}>
                {shown ? (
                  <ThemedText
                    maxFontSizeMultiplier={1}
                    color={date === on ? colors.ink : colors.muted}
                    style={[styles.tickText, date === on ? styles.tickOn : null]}
                  >
                    {date}
                  </ThemedText>
                ) : null}
              </View>
            );
          })}
        </View>
      </Pressable>
      <Line
        label={words.receipts(day.receipts)}
        onPress={onDay ? () => onDay(day) : undefined}
        after={onDay ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : null}
        testID="fee-report-day-receipts"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  side: { marginHorizontal: spacing.lg },
  first: { marginTop: 14, marginHorizontal: spacing.lg },
  note: { paddingTop: spacing.sm, paddingHorizontal: spacing.xl },
  switch: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  dayHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing.md, paddingTop: 14, paddingHorizontal: spacing.lg },
  dayAmount: { fontSize: fontSize.title, fontFamily: fontFamily.semibold, letterSpacing: -0.3, fontVariant: ["tabular-nums"] },
  chart: { marginHorizontal: 14, paddingTop: spacing.md },
  bars: { height: CHART, flexDirection: "row", alignItems: "flex-end", gap: 2 },
  bar: { flex: 1, flexDirection: "column-reverse", gap: 1 },
  dim: { opacity: 0.42 },
  cap: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  axis: { flexDirection: "row", gap: 2, paddingTop: 5, paddingBottom: spacing.sm },
  tick: { flex: 1, height: 15, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  // Wider than one day's slot, so "29" isn't cut.
  tickText: { width: 20, flexShrink: 0, textAlign: "center", fontSize: fontSize.micro, lineHeight: 15, fontVariant: ["tabular-nums"] },
  tickOn: { fontFamily: fontFamily.semibold },
});
