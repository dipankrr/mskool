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

const RED = colors.missing.urgentBg;
const { fg: DEEP, bg: TINT } = colors.tone.critical;

/**
 * Things that lose the school money while they wait. They must not be missed
 * (owner, 2026-12-14), but a full red slab looked bad (owner, 2026-12-19): so a
 * pale red card with a red edge, a solid red badge and a red title, which still
 * reads as danger. Takes no room when nothing is wrong.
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
          <View style={styles.badge}>
            <AppIcon name={item.icon} size={18} color={colors.missing.urgentFg} />
          </View>
          <View style={styles.text}>
            <ThemedText
              numberOfLines={2}
              maxFontSizeMultiplier={1.3}
              color={DEEP}
              style={styles.title}
            >
              {item.title}
            </ThemedText>
            <ThemedText
              variant="meta"
              numberOfLines={2}
              maxFontSizeMultiplier={1.2}
              color={colors.ink}
            >
              {item.body}
            </ThemedText>
          </View>
          <AppIcon name="chevronRight" size={20} color={DEEP} />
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
    borderWidth: 1,
    borderColor: "rgba(217, 45, 32, 0.35)",
    borderLeftWidth: 5,
    borderLeftColor: RED,
    backgroundColor: TINT,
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
  badge: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: RED,
  },
  divider: { borderTopWidth: 1, borderTopColor: "rgba(217, 45, 32, 0.18)" },
  pressed: { backgroundColor: "rgba(217, 45, 32, 0.08)" },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: fontFamily.bold, lineHeight: 20 },
});
