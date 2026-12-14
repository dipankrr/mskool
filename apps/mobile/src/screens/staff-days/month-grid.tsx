import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { dayName, weekdayOf } from "./data";
import type { LeaveType, StaffDayState } from "./data";
import { describe, toneOf } from "./logic";
import type { DayTone } from "./logic";
import { CardBox } from "./ui";

export type GridDay = { date: string; state: StaffDayState; off?: boolean; name?: string | null };

const LOOK: Record<DayTone, { fg: string; bg: string }> = {
  in: colors.tone.positive,
  part: colors.tone.caution,
  absent: colors.tone.critical,
  leave: { fg: colors.tone.neutral.fg, bg: "#E9ECF2" },
  worked: colors.area.students,
  unmarked: { fg: colors.tone.caution.fg, bg: colors.surface },
  off: { fg: colors.muted, bg: "transparent" },
  none: { fg: colors.chevron, bg: "transparent" },
};

/** The one word under a date. Plain working days stay bare, so the odd ones are found at once. */
function wordFor(d: GridDay, types: readonly LeaveType[]): string | null {
  const s = d.state;
  const type = types.find((x) => x.id === s.typeId);
  if (s.kind === "leave") return toneOf(s, types) === "absent" ? c.person.cell.unpaid : (type?.name ?? c.status.leave);
  if (s.kind === "half") return c.person.cell.half;
  if (s.kind === "late") return c.person.cell.late;
  if (s.kind === "on_duty") return c.person.cell.duty;
  if (s.kind === "worked_off") return c.person.cell.worked;
  if (s.kind === "absent") return c.status.absent;
  return s.kind === "off" ? (d.name ?? null) : null;
}

/** One person's month as a calendar, for the office and for themselves (frames 21 and 57). */
export function MonthGrid({ days, types, today, onDay }: { days: readonly GridDay[]; types: readonly LeaveType[]; today: string; onDay?: (day: GridDay) => void }) {
  const lead = weekdayOf(days[0]!.date);
  const cells: (GridDay | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  return (
    <CardBox style={styles.grid}>
      <View style={styles.week}>
        {c.letters.map((l, i) => (
          <ThemedText key={i} variant="caption" color={colors.muted} style={styles.letter} maxFontSizeMultiplier={1.2}>
            {l}
          </ThemedText>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={w} style={styles.week}>
          {week.map((d, i) => {
            if (!d) return <View key={i} style={styles.cell} />;
            const tone = toneOf(d.state, types);
            const look = LOOK[tone];
            const word = wordFor(d, types);
            const inner = (
              <>
                <ThemedText style={styles.number} color={look.fg} maxFontSizeMultiplier={1.2}>
                  {Number(d.date.slice(8))}
                </ThemedText>
                {word ? (
                  <ThemedText style={styles.word} color={look.fg} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {word}
                  </ThemedText>
                ) : null}
              </>
            );
            const style = [styles.cell, { backgroundColor: look.bg }, tone === "unmarked" ? styles.gap : null, d.date === today ? styles.today : null];
            return onDay && d.state.kind !== "out" ? (
              <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${dayName(d.date)}, ${d.name ?? describe(d.state, types)}`} onPress={() => onDay(d)} style={({ pressed }) => [...style, pressed ? styles.dim : null]} testID={`day-${d.date}`}>
                {inner}
              </Pressable>
            ) : (
              <View key={i} style={style} accessible accessibilityLabel={`${dayName(d.date)}, ${d.name ?? describe(d.state, types)}`}>
                {inner}
              </View>
            );
          })}
        </View>
      ))}
    </CardBox>
  );
}

const styles = StyleSheet.create({
  grid: { marginTop: spacing.md, padding: spacing.md, gap: 4 },
  week: { flexDirection: "row", gap: 4 },
  letter: { flex: 1, textAlign: "center", marginBottom: 2 },
  cell: { flex: 1, minHeight: 46, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 1 },
  number: { fontSize: 14, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"] },
  word: { fontSize: 9, fontFamily: fontFamily.semibold, marginTop: -1 },
  gap: { borderWidth: 1.5, borderColor: colors.tone.caution.fg },
  today: { borderWidth: 1.5, borderColor: colors.ink },
  dim: { opacity: 0.6 },
});
