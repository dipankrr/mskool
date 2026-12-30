import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { GROUP_HUE, Hint, Label, Pills, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { ZERO, monthsToReturn, paise, rupees, shiftMonth } from "./logic";
import { Amount } from "./sheets";

const t = c.advances;
const hue = GROUP_HUE.office;

/** Amounts worth one tap: an advance back in six, three or two months, in round hundreds. */
export function quickAmounts(owed: bigint): string[] {
  const picks = [6n, 3n, 2n].map((n) => ((owed / n + 9999n) / 10000n) * 100n).filter((v) => v > 0n && v * 100n <= owed);
  return [...new Set(picks.map(String))];
}

/** How much comes back each month and from when, with the months drawn out (frame 39). */
export function TakeBack({ owed, monthly, setMonthly, start, setStart, nextMonth, onWhite }: { owed: bigint; monthly: string; setMonthly: (v: string) => void; start: string; setStart: (v: string) => void; nextMonth: string; onWhite?: boolean }) {
  const picks = quickAmounts(owed);
  const [typing, setTyping] = useState(Boolean(monthly) && !picks.includes(monthly));
  if (owed <= ZERO) return null;
  const each = paise(monthly);
  const tooBig = each > owed;
  const first = start < nextMonth ? nextMonth : start;
  const n = monthsToReturn(owed, each);
  const months = Array.from({ length: Math.min(n, 12) }, (_, i) => shiftMonth(first, i));
  const starts = [0, 1, 2].map((i) => shiftMonth(nextMonth, i));
  if (!starts.includes(first)) starts.push(first);
  return (
    <>
      <Label text={t.monthly} />
      <Pills
        scroll
        onWhite={onWhite}
        value={typing ? "other" : monthly || null}
        onChange={(v) => {
          setTyping(v === "other");
          setMonthly(v === "other" ? "" : v);
        }}
        options={[...picks.map((v) => ({ value: v, label: rupees(v) })), { value: "other", label: t.other }]}
        testIDPrefix="monthly"
      />
      {typing ? <Amount label={t.monthly} value={monthly} onChange={setMonthly} error={tooBig ? t.tooBig : null} testID="monthly-amount" /> : null}
      <Label text={t.first} />
      <Pills scroll onWhite={onWhite} value={first} onChange={setStart} options={starts.map((m) => ({ value: m, label: monthOnly(m) }))} testIDPrefix="start" />
      {n > 0 && !tooBig ? (
        <View style={[styles.box, onWhite ? styles.boxGrey : null]}>
          <ThemedText variant="bodyStrong">{t.months(n, monthOnly(first), monthOnly(shiftMonth(first, n - 1)))}</ThemedText>
          <View style={styles.months}>
            {months.map((m) => (
              <View key={m} style={styles.month}>
                <ThemedText variant="caption" color={hue.fg}>
                  {monthOnly(m).slice(0, 3)}
                </ThemedText>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <Hint>{t.never}</Hint>
    </>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: spacing.md, padding: spacing.lg, gap: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine },
  boxGrey: { backgroundColor: "#F4F5F8" },
  months: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  month: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: radius.sm, backgroundColor: hue.bg },
});
