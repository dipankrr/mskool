import type { ReactNode, Ref } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon, type AppIconName } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { copy } from "../../../lib/copy";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";

/**
 * The mint top: the round buttons, then whatever figures fit the state. No
 * "Fees" title or branch line: the tab bar already says where you are, and the
 * figures read cleaner without them (owner, 2026-12-19).
 */
export function FeesTop({
  title,
  onBack,
  actions,
  overlapped,
  children,
}: {
  /** For a screen opened from the tab; the tab itself has none. */
  title?: string;
  onBack?: () => void;
  actions: ReactNode;
  /** The Collect field sits half over the edge, and brings its own mint. */
  overlapped: boolean;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.top, overlapped ? null : styles.plainEdge]}>
      {/* Pulling down on iOS shows what is above the top; keep it mint. */}
      <View style={styles.above} pointerEvents="none" />
      <View style={styles.titleRow}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.common.back}
            onPress={onBack}
            style={styles.back}
            testID="screen-back"
          >
            <AppIcon name="chevronLeft" size={24} color={colors.onFeesTop} />
          </Pressable>
        ) : null}
        {title ? (
          <ThemedText accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} color={colors.onFeesTop} style={styles.title}>
            {title}
          </ThemedText>
        ) : (
          <View style={styles.spacer} />
        )}
        {actions}
      </View>
      {children}
    </View>
  );
}

export function TopButton({
  icon,
  label,
  attach,
  onPress,
  testID,
}: {
  icon: AppIconName;
  label: string;
  attach?: Ref<View>;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      ref={attach}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.round, pressed ? styles.dim : null]}
      testID={testID}
    >
      <AppIcon name={icon} size={20} color={colors.onFeesTop} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: {
    backgroundColor: colors.feesTop,
    paddingTop: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  plainEdge: { paddingBottom: spacing.xs },
  above: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -600,
    height: 600,
    backgroundColor: colors.feesTop,
  },
  titleRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  back: {
    width: 44,
    height: 44,
    marginLeft: -spacing.md,
    alignItems: "center",
    justifyContent: "center",
  },
  spacer: { flex: 1 },
  title: { flex: 1, fontSize: fontSize.title, fontFamily: fontFamily.semibold, letterSpacing: -0.3 },
  round: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.onFeesTopWash,
  },
  dim: { opacity: 0.6 },
});
