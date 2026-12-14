import { useEffect, useState } from "react";
import type { ComponentProps } from "react";
import { Keyboard, StyleSheet, useWindowDimensions } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "../theme/brand-admin";
import { gradient } from "../theme/gradient";
import { motion } from "../theme/tokens";
import { AppIcon } from "./app-icon";
import { BottomSheetScrollView } from "./bottom-sheet";

/** The grabber and the space around it, which the platform draws above the content. */
const HANDLE = 48;
/** Less than this is a finger resting, not a scroll. */
const SCROLL_STARTS = 4;
/** Height of the fade that says there is more below. */
const FADE = 64;
/** The fade leaves over this much scrolling, so it is gone by the end. */
const FADE_LEAVES = 32;

/** How much of the screen the keyboard covers; 0 while it is away. */
function useKeyboardHeight() {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (event) => setCovered(event.endCoordinates.height));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setCovered(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return covered;
}

/**
 * The scrolling part of a bottom sheet. The sheet opens no taller than `opensAt` of
 * the screen; once its content is scrolled it rises to just under the status bar.
 * Content that already fits never scrolls, so a short sheet stays short.
 * While there is more below, the bottom edge fades out under a small down arrow.
 */
export function SheetScrollView({
  opensAt,
  below = 0,
  sheetColor = colors.surface,
  onLayout,
  onScroll,
  onContentSizeChange,
  ...scroll
}: ComponentProps<typeof BottomSheetScrollView> & {
  /** Share of the screen's height, 0 to 1. */
  opensAt: number;
  /** Space the sheet keeps under this view, such as its own bottom padding. */
  below?: number;
  /** The sheet's own background, as a six-digit hex, for the fade to end in. */
  sheetColor?: string;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // What the sheet shows above this view, such as a fixed title.
  const [above, setAbove] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const risen = useSharedValue(0);
  const offset = useSharedValue(0);
  const shown = useSharedValue(0);

  const full = Math.round(height - insets.top - insets.bottom - keyboard - HANDLE - above - below);
  // Never past the room there is, or the end of the content would sit off the screen.
  const opened = Math.min(Math.round(height * opensAt), full);
  // Stopping at the content's own height keeps the whole rise visible, not just its start.
  const top = Math.max(opened, Math.min(full, Math.ceil(contentHeight)));
  const cap = useAnimatedStyle(() => ({ maxHeight: opened + (top - opened) * risen.value }));

  // Nothing to say until both heights are known.
  const fade = useAnimatedStyle(() => {
    const left = shown.value > 0 ? contentHeight - shown.value - offset.value : 0;
    return { opacity: Math.min(1, Math.max(0, left / FADE_LEAVES)) };
  });

  return (
    <Animated.View style={cap} onLayout={(event) => setAbove(event.nativeEvent.layout.y)}>
      <BottomSheetScrollView
        {...scroll}
        onLayout={(event) => {
          shown.value = event.nativeEvent.layout.height;
          onLayout?.(event);
        }}
        onContentSizeChange={(width, size) => {
          setContentHeight(size);
          onContentSizeChange?.(width, size);
        }}
        scrollEventThrottle={16}
        onScroll={(event) => {
          offset.value = event.nativeEvent.contentOffset.y;
          if (risen.value === 0 && event.nativeEvent.contentOffset.y > SCROLL_STARTS) {
            risen.value = withTiming(1, { duration: motion.slow, easing: Easing.inOut(Easing.quad) });
          }
          onScroll?.(event);
        }}
      />
      {/* Solid well before the edge, so no sliver of the next line shows under the arrow. */}
      <Animated.View
        style={[styles.fade, gradient(`linear-gradient(180deg, ${sheetColor}00, ${sheetColor} 60%)`), fade]}
      >
        <AppIcon name="chevronDown" size={22} color={colors.muted} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: FADE,
    alignItems: "center",
    justifyContent: "flex-end",
    // Touches go to the row underneath.
    pointerEvents: "none",
  },
});
