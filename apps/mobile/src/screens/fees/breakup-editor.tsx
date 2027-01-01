import { withBlank, type BreakupRow } from "@repo/contracts/fee-breakup";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { feesCopy } from "../../lib/fees-copy";
import { sanitizeAmountInput } from "../../lib/money";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";

/**
 * A fee's printed parts (ADR-133). An empty row always waits at the end, so a long
 * list is typed straight down; empty rows are not saved.
 */
export function BreakupEditor({
  rows,
  onChange,
  onRemove,
}: {
  rows: BreakupRow[];
  onChange: (rows: BreakupRow[]) => void;
  onRemove: () => void;
}) {
  const words = feesCopy.line.breakup;
  const shown = withBlank(rows);
  const set = (index: number, patch: Partial<BreakupRow>) =>
    onChange(shown.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <View style={styles.wrap} testID="fee-breakup">
      <View style={styles.head}>
        <ThemedText variant="sectionLabel">{words.title}</ThemedText>
        <Pressable accessibilityRole="button" onPress={onRemove} hitSlop={10} testID="fee-breakup-off">
          <ThemedText variant="meta" color={colors.accentDeep}>
            {words.off}
          </ThemedText>
        </Pressable>
      </View>
      <ThemedText variant="meta">{words.hint}</ThemedText>
      {shown.map((row, index) => {
        const blank = !row.name && !row.amount;
        return (
          <View key={index} style={styles.row}>
            <TextInput
              value={row.name}
              onChangeText={(name) => set(index, { name })}
              placeholder={index === 0 ? words.partHint : words.part}
              placeholderTextColor={colors.muted}
              accessibilityLabel={`${words.part} ${index + 1}`}
              maxLength={60}
              style={[styles.input, styles.name]}
              testID={`fee-breakup-name-${index}`}
            />
            <TextInput
              value={row.amount}
              onChangeText={(next) => set(index, { amount: sanitizeAmountInput(next) })}
              placeholder="0"
              placeholderTextColor={colors.muted}
              accessibilityLabel={`${words.partAmount} ${index + 1}`}
              keyboardType="decimal-pad"
              maxLength={11}
              style={[styles.input, styles.amount]}
              testID={`fee-breakup-amount-${index}`}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={words.remove(row.name.trim())}
              disabled={blank}
              onPress={() => onChange(shown.filter((_, at) => at !== index))}
              hitSlop={6}
              style={[styles.remove, blank ? styles.hidden : null]}
              testID={`fee-breakup-remove-${index}`}
            >
              <AppIcon name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginTop: spacing.md },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  input: {
    minHeight: 48,
    minWidth: 0,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.inputLine,
    backgroundColor: colors.input,
    color: colors.ink,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.body,
  },
  name: { flex: 1 },
  amount: { width: 104, textAlign: "right" },
  remove: { width: 32, height: 48, alignItems: "center", justifyContent: "center" },
  hidden: { opacity: 0 },
});
