import { useEffect, useState } from "react";
import type { ComponentProps } from "react";
import { Keyboard, useWindowDimensions } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { motion } from "../theme/tokens";
import { BottomSheetScrollView } from "./bottom-sheet";

/** The grabber and the space around it, which the platform draws above the content. */
const HANDLE = 48;
/** Less than this is a finger resting, not a scroll. */
const SCROLL_STARTS = 4;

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
 */
export function SheetScrollView({
  opensAt,
  below = 0,
  onScroll,
  onContentSizeChange,
  ...scroll
}: ComponentProps<typeof BottomSheetScrollView> & {
  /** Share of the screen's height, 0 to 1. */
  opensAt: number;
  /** Space the sheet keeps under this view, such as its own bottom padding. */
  below?: number;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // What the sheet shows above this view, such as a fixed title.
  const [above, setAbove] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const risen = useSharedValue(0);

  const full = Math.round(height - insets.top - insets.bottom - keyboard - HANDLE - above - below);
  // Never past the room there is, or the end of the content would sit off the screen.
  const opened = Math.min(Math.round(height * opensAt), full);
  // Stopping at the content's own height keeps the whole rise visible, not just its start.
  const top = Math.max(opened, Math.min(full, Math.ceil(contentHeight)));
  const cap = useAnimatedStyle(() => ({ maxHeight: opened + (top - opened) * risen.value }));

  return (
    <Animated.View style={cap} onLayout={(event) => setAbove(event.nativeEvent.layout.y)}>
      <BottomSheetScrollView
        {...scroll}
        onContentSizeChange={(width, size) => {
          setContentHeight(size);
          onContentSizeChange?.(width, size);
        }}
        scrollEventThrottle={16}
        onScroll={(event) => {
          if (risen.value === 0 && event.nativeEvent.contentOffset.y > SCROLL_STARTS) {
            risen.value = withTiming(1, { duration: motion.slow, easing: Easing.inOut(Easing.quad) });
          }
          onScroll?.(event);
        }}
      />
    </Animated.View>
  );
}
