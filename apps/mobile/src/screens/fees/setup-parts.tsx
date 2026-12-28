import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";

/** The top of a group's card: a tinted tile, what the group is, and its sum if it has one. */
export function GroupHead({ icon, tint, title, sub, children }: { icon: AppIconName; tint: { fg: string; bg: string }; title: string; sub?: string; children?: ReactNode }) {
  return (
    <View style={styles.head}>
      <View style={[styles.tile, { backgroundColor: tint.bg }]}>
        <AppIcon name={icon} size={20} color={tint.fg} />
      </View>
      <View style={styles.grow}>
        <ThemedText accessibilityRole="header" variant="name" numberOfLines={2} maxFontSizeMultiplier={1.3}>
          {title}
        </ThemedText>
        {sub ? (
          <ThemedText variant="meta" numberOfLines={2} maxFontSizeMultiplier={1.3}>
            {sub}
          </ThemedText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** A green line at the foot of a card: "+ Add a fee". */
export function CardAction({ icon = "add", label, onPress, testID }: { icon?: AppIconName; label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]} testID={testID}>
      <AppIcon name={icon} size={20} color={colors.accentDeep} />
      <ThemedText variant="bodyStrong" color={colors.accentDeep}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingLeft: 10, paddingRight: spacing.md },
  tile: { width: 42, height: 42, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0 },
  action: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.canvas },
});
