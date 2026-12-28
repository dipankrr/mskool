import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "../../../components/themed-text";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, spacing } from "../../../theme/tokens";
import { Dot } from "../home/dot";

/** One line of a list: a name (and a quiet line under it), then an amount. */
export function Line({
  label,
  sub,
  value,
  valueSub,
  dot,
  strong,
  tone,
  first,
  after,
  onPress,
  hint,
  testID,
}: {
  label: string;
  sub?: string | null;
  value?: string;
  valueSub?: ReactNode;
  /** A colour, or null to keep the space so amounts under coloured lines line up. */
  dot?: string | null;
  /** The label is a person or a total, not a plain word. */
  strong?: boolean;
  tone?: "critical" | "muted";
  first?: boolean;
  after?: ReactNode;
  onPress?: () => void;
  hint?: string;
  testID?: string;
}) {
  const color = tone === "critical" ? colors.tone.critical.fg : tone === "muted" ? colors.muted : colors.ink;
  const body = (
    <>
      {dot === undefined ? null : <Dot color={dot ?? "transparent"} />}
      <View style={styles.grow}>
        <ThemedText variant={strong ? "bodyStrong" : "body"} numberOfLines={2} maxFontSizeMultiplier={1.3}>
          {label}
        </ThemedText>
        {sub ? (
          <ThemedText variant="meta" numberOfLines={2} maxFontSizeMultiplier={1.3}>
            {sub}
          </ThemedText>
        ) : null}
      </View>
      {value === undefined ? null : (
        <View style={styles.end}>
          <ThemedText variant="bodyStrong" color={color} maxFontSizeMultiplier={1.2} style={[styles.figures, tone === "muted" ? styles.plain : null]}>
            {value}
          </ThemedText>
          {typeof valueSub === "string" ? (
            <ThemedText variant="meta" maxFontSizeMultiplier={1.2}>
              {valueSub}
            </ThemedText>
          ) : (
            valueSub
          )}
        </View>
      )}
      {after}
    </>
  );
  const divider = first ? null : styles.divider;
  if (!onPress)
    return (
      <View style={[styles.row, divider]} testID={testID}>
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider, pressed ? styles.pressed : null]}
      testID={testID}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 6, paddingHorizontal: spacing.lg },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  grow: { flex: 1, minWidth: 0 },
  end: { alignItems: "flex-end" },
  figures: { fontVariant: ["tabular-nums"] },
  plain: { fontFamily: fontFamily.regular },
});
