import { StyleSheet, View } from "react-native";

import { DateField } from "../../components/date-field";
import { SegmentBar } from "../../components/segment-bar";
import { copy } from "../../lib/copy";
import { spacing } from "../../theme/tokens";
import { shiftIsoDays } from "./calendar-month";

export type DaysMode = "today" | "tomorrow" | "dates";
export type Days = { mode: DaysMode; from: string; to: string };

/** The first and last day a choice means. */
export function daysOf(value: Days, today: string): { fromDate: string; toDate: string } {
  if (value.mode === "today") return { fromDate: today, toDate: today };
  if (value.mode === "tomorrow") {
    const next = shiftIsoDays(today, 1);
    return { fromDate: next, toDate: next };
  }
  return { fromDate: value.from, toDate: value.to };
}

/** Today, tomorrow, or a first and last day. */
export function DaysField({
  value,
  onChange,
  today,
  lastDay,
}: {
  value: Days;
  onChange: (next: Days) => void;
  today: string;
  /** The session's last day. */
  lastDay?: string;
}) {
  const words = copy.attendance.whoMarks.days;
  return (
    <View style={styles.wrap}>
      <SegmentBar
        label={words.label}
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
        options={[
          { value: "today", label: words.today, testID: "days-today" },
          { value: "tomorrow", label: words.tomorrow, testID: "days-tomorrow" },
          { value: "dates", label: words.dates, testID: "days-dates" },
        ]}
      />
      {value.mode === "dates" ? (
        <View style={styles.row}>
          <View style={styles.half}>
            <DateField
              label={words.from}
              value={value.from}
              onChange={(from) => onChange({ ...value, from, to: value.to < from ? from : value.to })}
              minimumDate={today}
              maximumDate={lastDay}
              testID="days-from"
            />
          </View>
          <View style={styles.half}>
            <DateField
              label={words.to}
              value={value.to}
              onChange={(to) => onChange({ ...value, to })}
              minimumDate={value.from}
              maximumDate={lastDay}
              testID="days-to"
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.md },
  half: { flex: 1 },
});
