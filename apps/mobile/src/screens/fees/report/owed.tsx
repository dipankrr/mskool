import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { Card } from "../../../components/card";
import { ThemedText } from "../../../components/themed-text";
import { monthNameOf } from "../../../lib/fees";
import { feesReportCopy as words } from "../../../lib/fees-report-copy";
import { formatMoney, toMoneyString } from "../../../lib/money";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";
import { Dot } from "../home/dot";
import { Ring } from "../home/month-ring";
import { SectionHead } from "../home/section-head";
import type { FeeMonthReport } from "../types";
import { dayLong, lowestFirst, paise, percentLabel, plus, rupees, share, type ReportClass } from "./figures";
import { Line } from "./parts";

const PAID = "#3BA672";
/** Under three quarters paid, once the month is over. */
const BEHIND = "#E0A03A";

/** What parents still owed: how much of the month's fees was paid, how the total moved, and each class. */
export function Owed({ report, onClass }: { report: FeeMonthReport; onClass: (row: ReportClass) => void }) {
  const month = monthNameOf(report.month);
  const { fees, owed } = report;
  const feesPaid = paise(fees.billed) - paise(fees.left);
  const paid = paise(owed.paid);
  return (
    <View testID="fee-report-owed">
      <Card style={styles.first}>
        {paise(fees.billed) === 0n ? (
          <ThemedText>{words.noFees(month)}</ThemedText>
        ) : (
          <View style={styles.ringRow}>
            <Ring received={toMoneyString(feesPaid)} due={fees.left} color={colors.ink} muted={colors.muted} word={words.paid} share={percentLabel(feesPaid, paise(fees.billed))} />
            <View style={styles.facts}>
              <Fact dot={colors.feesReceived} label={words.feesPaid(month)} value={rupees(feesPaid)} />
              <Fact dot={colors.feesDue} label={words.notPaid} value={formatMoney(fees.left)} sub={words.ofStudents(fees.unpaid, fees.students)} />
            </View>
          </View>
        )}
      </Card>

      <SectionHead title={words.changed} />
      <Card padless style={styles.side}>
        <Line first label={words.owedOn(`1 ${month}`)} value={formatMoney(owed.open)} />
        <Line
          label={words.monthFees(month)}
          sub={paise(fees.discounts) > 0n ? words.afterDiscounts(formatMoney(fees.discounts)) : null}
          value={plus(paise(fees.billed))}
        />
        {paise(owed.again) > 0n ? <Line label={words.again} value={plus(paise(owed.again))} /> : null}
        {paid < 0n ? (
          <Line label={words.givenBack} value={plus(-paid)} />
        ) : (
          <Line
            label={words.parentsPaid}
            sub={paise(owed.paidBefore) > 0n ? words.paidBefore(formatMoney(owed.paidBefore), month) : null}
            value={rupees(-paid)}
          />
        )}
        <Line strong label={report.running ? words.owedToday : words.owedOn(dayLong(report.to))} value={formatMoney(owed.close)} />
      </Card>

      {report.classes.length > 0 ? <Classes report={report} onClass={onClass} /> : null}
    </View>
  );
}

function Fact({ dot, label, value, sub }: { dot: string; label: string; value: string; sub?: string }) {
  return (
    <View>
      <View style={styles.factLabel}>
        <Dot color={dot} />
        <ThemedText variant="meta" maxFontSizeMultiplier={1.2} style={styles.grow}>
          {label}
        </ThemedText>
      </View>
      <ThemedText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2} style={styles.factValue}>
        {value}
      </ThemedText>
      {sub ? (
        <ThemedText variant="meta" maxFontSizeMultiplier={1.2}>
          {sub}
        </ThemedText>
      ) : null}
    </View>
  );
}

function Classes({ report, onClass }: { report: FeeMonthReport; onClass: (row: ReportClass) => void }) {
  const [low, setLow] = useState(true);
  const rows = low ? lowestFirst(report.classes) : report.classes;
  return (
    <>
      <SectionHead
        title={words.byClass(monthNameOf(report.month))}
        link={{ label: low ? words.lowest : words.classOrder, onPress: () => setLow(!low), testID: "fee-report-sort" }}
      />
      <ThemedText variant="meta" maxFontSizeMultiplier={1.3} style={styles.hint}>
        {words.byClassHint}
      </ThemedText>
      <Card padless style={styles.side}>
        {rows.map((row, index) => {
          const fees = paise(row.fees);
          const paid = fees - paise(row.left);
          const part = share(paid, fees);
          const percent = percentLabel(paid, fees);
          const name = row.className ?? words.noClass;
          return (
            <Pressable
              key={row.classId ?? "none"}
              accessibilityRole="button"
              accessibilityLabel={words.classLabel(name, percent, formatMoney(row.left))}
              disabled={!row.classId}
              onPress={() => onClass(row)}
              style={({ pressed }) => [styles.classRow, index > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
              testID={`fee-report-class-${index}`}
            >
              <ThemedText variant="bodyStrong" numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.className}>
                {name}
              </ThemedText>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${part * 100}%`, backgroundColor: part < 0.75 && !report.running ? BEHIND : PAID }]} />
              </View>
              <ThemedText maxFontSizeMultiplier={1.2} style={styles.percent}>
                {fees > 0n ? percent : "—"}
              </ThemedText>
              <ThemedText variant="bodyStrong" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} style={styles.left}>
                {formatMoney(row.left)}
              </ThemedText>
              <AppIcon name="chevronRight" size={16} color={row.classId ? colors.chevron : "transparent"} />
            </Pressable>
          );
        })}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  first: { marginTop: 14, marginHorizontal: spacing.lg },
  side: { marginHorizontal: spacing.lg },
  ringRow: { flexDirection: "row", alignItems: "center", gap: 22 },
  facts: { flex: 1, minWidth: 0, gap: 10 },
  factLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  factValue: { fontSize: fontSize.title, lineHeight: 25, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"] },
  grow: { flex: 1 },
  hint: { marginTop: -6, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  classRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 6, paddingLeft: spacing.lg, paddingRight: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  className: { width: 78 },
  track: { flex: 1, height: 7, borderRadius: radius.full, backgroundColor: colors.field, overflow: "hidden" },
  fill: { height: "100%", borderRadius: radius.full },
  percent: { width: 40, textAlign: "right", fontSize: fontSize.small, fontVariant: ["tabular-nums"] },
  left: { width: 76, textAlign: "right", fontVariant: ["tabular-nums"] },
});
