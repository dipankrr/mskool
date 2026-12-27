import { ActivityIndicator, StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { Glyph } from "../art";
import type { GlyphName } from "../art";
import { useFamilyTheme } from "../theme";
import { FTap } from "./f-box";
import { FText } from "./f-text";

/**
 * The new look's button. `blue` is the one main action on a card, `soft` any
 * other, `onSky` a button on the coloured top. Full width unless `fit`.
 */
export function FSkyButton({
  label,
  onPress,
  look = "blue",
  icon,
  loading = false,
  disabled = false,
  fit = false,
  testID,
  style,
}: {
  label: string;
  onPress: () => void;
  look?: "blue" | "soft" | "onSky";
  icon?: GlyphName;
  loading?: boolean;
  disabled?: boolean;
  /** Only as wide as its label. */
  fit?: boolean;
  testID?: string;
  /** Layout only. */
  style?: StyleProp<ViewStyle>;
}) {
  const { button } = useFamilyTheme().sky;
  const paint = button[look];
  return (
    <FTap
      testID={testID}
      label={label}
      disabled={disabled || loading}
      state={{ busy: loading }}
      onPress={onPress}
      style={[
        styles.base,
        { minHeight: button.height, borderRadius: button.radius, backgroundColor: paint.bg, opacity: disabled ? 0.5 : 1 },
        fit ? styles.fit : null,
        style,
      ]}
    >
      {/* A real view, so Android does not re-parent the label when loading starts. */}
      <View collapsable={false} style={[styles.inside, loading ? styles.hidden : null]}>
        {icon ? <Glyph name={icon} size={20} weight={2.2} color={paint.fg} /> : null}
        <FText variant="skyRowStrong" tint={paint.fg} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {label}
        </FText>
      </View>
      {loading ? <ActivityIndicator color={paint.fg} style={StyleSheet.absoluteFill} /> : null}
    </FTap>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center", paddingHorizontal: 20, borderCurve: "continuous" },
  fit: { alignSelf: "center" },
  inside: { flexDirection: "row", alignItems: "center", gap: 8 },
  hidden: { opacity: 0 },
});
