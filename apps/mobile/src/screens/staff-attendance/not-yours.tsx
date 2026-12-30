import { StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { formatShortWeekday, todayIso } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { daysText, whoText } from "./marker-words";
import type { MarkerSectionRow } from "./use-marker-sections";

/** Someone else marks this section on this day: who, and a way to ask for it. */
export function NotYours({ row, date, onRequest }: { row: MarkerSectionRow; date: string; onRequest: () => void }) {
  const words = copy.attendance.whoMarks;
  const asked = row.request?.status === "requested" ? row.request : null;
  const declined = row.request?.status === "declined";
  return (
    <View style={styles.wrap} testID="attendance-not-yours">
      <View style={styles.row}>
        <View style={styles.icon}>
          <AppIcon name="lock" size={16} color={colors.accentDeep} />
        </View>
        <View style={styles.text}>
          <ThemedText variant="bodyStrong">{words.notYours(whoText(row), formatShortWeekday(date))}</ThemedText>
          <ThemedText variant="meta">
            {asked
              ? words.asked(daysText(asked.fromDate, asked.toDate))
              : declined
                ? words.declined
                : row.canView
                  ? words.canLook
                  : words.cantOpen}
          </ThemedText>
        </View>
      </View>
      {asked || date < todayIso() ? null : (
        <CapsuleButton
          title={declined ? copy.attendance.section.askAgain : copy.attendance.section.request}
          size="compact"
          onPress={onRequest}
          testID="attendance-request"
          style={styles.button}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentTint },
  text: { flex: 1, gap: 2 },
  button: { alignSelf: "stretch" },
});
