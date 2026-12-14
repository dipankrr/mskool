import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { feesHomeCopy as words } from "../../../lib/fees-home-copy";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../../theme/tokens";

const HEIGHT = 56;

/**
 * The daily job: taking money. It floats half over the mint's edge and stays at
 * the top while the page scrolls, with the mint behind its upper half.
 */
export function PayField({ onFind, onCollect }: { onFind: () => void; onCollect: () => void }) {
  return (
    <View style={styles.strip}>
      <View style={styles.mint} pointerEvents="none" />
      <View style={styles.field}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.whoIsPaying}
          accessibilityHint={words.findHint}
          onPress={onFind}
          style={({ pressed }) => [styles.find, pressed ? styles.dim : null]}
          testID="fees-find"
        >
          <AppIcon name="search" size={20} color={colors.muted} />
          <ThemedText
            color={colors.muted}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={styles.prompt}
          >
            {words.whoIsPaying}
          </ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.collect}
          accessibilityHint={words.collectHint}
          hitSlop={{ top: 7, bottom: 7, right: 7 }}
          onPress={onCollect}
          style={({ pressed }) => [styles.collect, pressed ? styles.dim : null]}
          testID="fees-collect"
        >
          <ThemedText
            color={colors.onAccent}
            maxFontSizeMultiplier={1.2}
            style={styles.collectText}
          >
            {words.collect}
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { paddingHorizontal: spacing.lg, backgroundColor: colors.canvas },
  // One point higher than the strip, so no hairline shows between the two mints.
  mint: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -1,
    height: HEIGHT / 2 + 1,
    backgroundColor: colors.feesTop,
  },
  field: {
    height: HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 7,
    borderRadius: 18,
    backgroundColor: colors.surface,
    boxShadow: "0 3px 12px rgba(16, 24, 40, 0.10)",
  },
  find: {
    flex: 1,
    minWidth: 0,
    height: HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: spacing.lg,
  },
  prompt: { flex: 1, fontSize: fontSize.callout },
  collect: {
    height: 42,
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
    borderRadius: 13,
    backgroundColor: colors.accent,
  },
  collectText: { fontSize: fontSize.callout, fontFamily: fontFamily.semibold },
  dim: { opacity: 0.7 },
});
