import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "../../../components/themed-text";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../../theme/tokens";

/** A section's title with an optional green figure, and its "All N" link. */
export function SectionHead({
  title,
  amount,
  link,
}: {
  title: string;
  amount?: string;
  link?: { label: string; onPress: () => void; testID: string };
}) {
  return (
    <View style={styles.head}>
      <ThemedText
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.2}
        style={styles.title}
      >
        {title}
        {amount ? (
          <ThemedText maxFontSizeMultiplier={1.2} color={colors.accent} style={styles.title}>
            {`  ${amount}`}
          </ThemedText>
        ) : null}
      </ThemedText>
      {link ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${title}: ${link.label}`}
          hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
          onPress={link.onPress}
          style={({ pressed }) => [styles.link, pressed ? styles.dim : null]}
          testID={link.testID}
        >
          <ThemedText color={colors.accent} maxFontSizeMultiplier={1.2} style={styles.linkText}>
            {link.label}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingTop: 18,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  title: {
    flexShrink: 1,
    fontSize: 18,
    fontFamily: fontFamily.semibold,
    letterSpacing: -0.2,
    fontVariant: ["tabular-nums"],
  },
  link: { minHeight: 28, justifyContent: "center" },
  linkText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold },
  dim: { opacity: 0.6 },
});
