import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";

/** A row to tick in a sheet's card: a name, a quiet line, and its amount. */
export function TickRow({
  label,
  detail,
  amount,
  checked,
  first,
  disabled = false,
  onPress,
  testID,
}: {
  label: string;
  detail?: string;
  amount: string;
  checked: boolean;
  first: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={[label, detail, amount].filter(Boolean).join(", ")}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        first ? null : styles.divider,
        pressed ? styles.pressed : null,
      ]}
      testID={testID}
    >
      <View style={[styles.box, checked ? styles.boxOn : null]}>
        {checked ? <AppIcon name="check" size={14} color={colors.onAccent} /> : null}
      </View>
      <View style={styles.text}>
        <ThemedText variant="bodyStrong" numberOfLines={2}>
          {label}
        </ThemedText>
        {detail ? <ThemedText variant="meta">{detail}</ThemedText> : null}
      </View>
      <ThemedText variant="body" maxFontSizeMultiplier={1.2} style={styles.amount}>
        {amount}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: {
    backgroundColor: colors.field,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.grabber,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xxs,
  },
  amount: {
    flexShrink: 1,
    textAlign: "right",
  },
});
