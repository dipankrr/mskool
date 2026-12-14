import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon, type AppIconName } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../../theme/tokens";

export type UrgentItem = {
  key: string;
  icon: AppIconName;
  title: string;
  body: string;
  onPress: () => void;
};

const FG = colors.missing.urgentFg;

/**
 * Things that lose the school money while they wait, so they are solid red and
 * can't be missed (owner, 2026-12-14). Takes no room when nothing is wrong.
 */
export function UrgentBlock({ items }: { items: UrgentItem[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.block} testID="fees-urgent">
      {items.map((item, index) => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}. ${item.body}`}
          onPress={item.onPress}
          style={({ pressed }) => [
            styles.row,
            index > 0 ? styles.divider : null,
            pressed ? styles.pressed : null,
          ]}
          testID={`fees-urgent-${item.key}`}
        >
          <AppIcon name={item.icon} size={22} color={FG} />
          <View style={styles.text}>
            <ThemedText
              numberOfLines={2}
              maxFontSizeMultiplier={1.3}
              color={FG}
              style={styles.title}
            >
              {item.title}
            </ThemedText>
            <ThemedText variant="meta" numberOfLines={2} maxFontSizeMultiplier={1.2} color={FG}>
              {item.body}
            </ThemedText>
          </View>
          <AppIcon name="chevronRight" size={20} color={FG} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    marginTop: 14,
    marginHorizontal: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.missing.urgentBg,
    overflow: "hidden",
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingLeft: 14,
    paddingRight: 10,
    paddingVertical: 9,
  },
  divider: { borderTopWidth: 1, borderTopColor: "rgba(255, 255, 255, 0.28)" },
  pressed: { backgroundColor: "rgba(0, 0, 0, 0.12)" },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: fontFamily.bold, lineHeight: 20 },
});
