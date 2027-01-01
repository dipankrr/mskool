import { Pressable, StyleSheet, View } from "react-native";
import type { ThermalPaper } from "@repo/contracts";

import { ThemedText } from "../../components/themed-text";
import { feesCopy } from "../../lib/fees-copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";

const words = feesCopy.print;

export type RollPaper = "a4" | ThermalPaper;

/** A4 or a receipt roll, and what each one prints. */
export function RollPaperPick({ value, help, onChange, testID }: { value: RollPaper; help: { a4: string; roll: string }; onChange: (paper: RollPaper) => void; testID: string }) {
  return (
    <View style={styles.group}>
      <ThemedText variant="bodyStrong">{words.paperLabel}</ThemedText>
      <View style={styles.segment} accessibilityRole="radiogroup">
        {(["a4", "thermal_58", "thermal_80"] as const).map((paper) => {
          const on = paper === value;
          return (
            <Pressable
              key={paper}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(paper)}
              style={[styles.item, on ? styles.on : null]}
              testID={`${testID}-${paper}`}
            >
              <ThemedText variant="bodyStrong" color={on ? colors.accentDeep : colors.muted}>
                {words.rollPaper[paper]}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      <ThemedText variant="meta">{value === "a4" ? help.a4 : help.roll}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  segment: { flexDirection: "row", gap: spacing.xs, padding: 3, borderRadius: radius.full, backgroundColor: colors.field },
  item: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  on: { backgroundColor: colors.surface },
});
