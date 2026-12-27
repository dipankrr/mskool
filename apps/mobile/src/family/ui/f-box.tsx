import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { AccessibilityRole, AccessibilityState, StyleProp, ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { useFamilyTheme } from "../theme";
import { FText } from "./f-text";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Anything tappable in the new look: it dips a little under the finger and
 * ticks once when the tap lands, never while the finger is only scrolling past.
 */
export function FTap({
  onPress,
  label,
  hint,
  children,
  style,
  testID,
  disabled = false,
  role = "button",
  state,
  scaleTo,
  hitSlop,
}: {
  onPress: () => void;
  label?: string;
  hint?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  disabled?: boolean;
  role?: AccessibilityRole;
  state?: AccessibilityState;
  scaleTo?: number;
  hitSlop?: number;
}) {
  const { motion } = useFamilyTheme();
  const scale = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const to = (value: number, duration: number) => scale.set(withTiming(value, { duration, reduceMotion: ReduceMotion.System }));
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, ...state }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      onPressIn={() => to(scaleTo ?? motion.pressScale, motion.quick)}
      onPressOut={() => to(1, motion.base)}
      style={[style, press]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** The white card of the new look. With `onPress` the whole card is a button. */
export function FBox({
  children,
  onPress,
  label,
  testID,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  label?: string;
  testID?: string;
  /** Layout only. */
  style?: StyleProp<ViewStyle>;
}) {
  const { card } = useFamilyTheme().sky;
  const look: ViewStyle = { borderRadius: card.radius, borderCurve: "continuous", backgroundColor: card.bg, boxShadow: card.shadow };
  if (onPress) {
    return (
      <FTap testID={testID} label={label} onPress={onPress} style={[look, style]}>
        {children}
      </FTap>
    );
  }
  return (
    <View testID={testID} style={[look, style]}>
      {children}
    </View>
  );
}

/** The heading above a card, with a short note at its end. */
export function FBoxLabel({ title, note }: { title: string; note?: string }) {
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.label}>
      <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header" numberOfLines={1} style={styles.shrink}>
        {title}
      </FText>
      {note ? (
        <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
          {note}
        </FText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 8,
    marginTop: 28,
    marginBottom: 10,
  },
  shrink: { flexShrink: 1 },
});
