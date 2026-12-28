import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, RefreshControl, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  ReduceMotion,
  interpolateColor,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { gradient } from "../../theme/gradient";
import { Clouds } from "../art";
import { useFamilyTheme } from "../theme";
import type { SkyHue } from "../theme";

/** How far the sky reaches under the first card, and above the top when the page is pulled down. */
export const UNDER_CARD = 34;
const OVER_TOP = 400;
/** More is asked for this long before the end shows. */
const NEAR_END = 600;

/**
 * The frame of a new-look screen: a coloured sky holding the header and the
 * one main fact (`top`), then white cards that overlap its foot. The sky
 * changes colour smoothly, and the band behind the clock follows the scroll.
 */
export function FSkyScreen({
  hue,
  top,
  backdrop,
  topHeight,
  under = UNDER_CARD,
  children,
  onRefresh,
  refreshing = false,
  onEndReached,
  bottomSpace = 0,
  dock,
  atEnd = false,
  testID,
}: {
  hue: SkyHue;
  top: ReactNode;
  /** Drawn along the foot of the sky in place of the clouds. */
  backdrop?: ReactNode;
  /** How tall `top` will be under the clock, when the first frame has to be right. */
  topHeight?: number;
  /** How far the sky goes on past `top`; less than nothing when no card stands there to cover it. */
  under?: number;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Called while the end is near: a list that loads more. */
  onEndReached?: () => void;
  bottomSpace?: number;
  /** The page's main action, fixed at the foot and lifted by the keyboard. */
  dock?: ReactNode;
  /** Opens at its end and stays there as it grows: a conversation. Turned on later, it moves to the end. */
  atEnd?: boolean;
  testID?: string;
}) {
  const { sky, motion } = useFamilyTheme();
  const insets = useSafeAreaInsets();
  const scroll = useRef<Animated.ScrollView>(null);
  const guess = topHeight === undefined ? 260 : insets.top + topHeight;
  const [foot, setFoot] = useState(guess);
  const footY = useSharedValue(guess);
  const scrollY = useSharedValue(0);

  const wasAtEnd = useRef(atEnd);
  useEffect(() => {
    if (atEnd && !wasAtEnd.current) scroll.current?.scrollToEnd({ animated: true });
    wasAtEnd.current = atEnd;
  }, [atEnd]);

  const target = sky.hue[hue].top;
  const from = useSharedValue<string>(target);
  const to = useSharedValue<string>(target);
  const mix = useSharedValue(1);
  const last = useRef<string>(target);
  useEffect(() => {
    if (last.current === target) return;
    from.set(last.current);
    to.set(target);
    last.current = target;
    mix.set(0);
    mix.set(withTiming(1, { duration: motion.slow, reduceMotion: ReduceMotion.System }));
  }, [target, from, to, mix, motion.slow]);
  const color = useDerivedValue(() => interpolateColor(mix.value, [0, 1], [from.value, to.value]));

  // White clock on the sky, dark once the cards are under it.
  const [darkClock, setDarkClock] = useState(false);
  const focused = useIsFocused();

  const nearEnd = useSharedValue(false);
  const endless = onEndReached !== undefined;
  const reachEnd = () => onEndReached?.();

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      const limit = footY.value - insets.top;
      const before = scrollY.value > limit;
      scrollY.value = event.contentOffset.y;
      const now = scrollY.value > limit;
      if (now !== before) runOnJS(setDarkClock)(now);
      if (!endless) return;
      const near = event.layoutMeasurement.height + event.contentOffset.y >= event.contentSize.height - NEAR_END;
      if (near && !nearEnd.value) runOnJS(reachEnd)();
      nearEnd.value = near;
    },
  });

  const skyStyle = useAnimatedStyle(() => ({ backgroundColor: color.value }));
  const band = useAnimatedStyle(() => {
    const past = scrollY.value > footY.value - insets.top;
    return { backgroundColor: past ? sky.ground : color.value, opacity: scrollY.value > 4 ? 1 : 0 };
  });

  return (
    <KeyboardAvoidingView testID={testID} behavior="padding" style={[styles.fill, { backgroundColor: sky.ground }]}>
      {/* The keyboard pads the outer view; the foot stands at the end of this one. */}
      <View style={styles.fill}>
      {focused ? <StatusBar style={darkClock ? "dark" : "light"} /> : null}
      <Animated.ScrollView
        ref={scroll}
        onContentSizeChange={() => {
          if (atEnd) scroll.current?.scrollToEnd({ animated: false });
        }}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + bottomSpace + (dock ? 104 : 28) }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={sky.white}
              colors={[sky.ink]}
              progressViewOffset={insets.top}
            />
          ) : undefined
        }
      >
        <Animated.View pointerEvents="none" style={[styles.sky, { height: OVER_TOP + foot + under }, skyStyle]}>
          {backdrop ?? <Clouds />}
        </Animated.View>
        <View
          // Above the cards, so a drawing may hang over the first one.
          style={[styles.top, { paddingTop: insets.top + 6 }]}
          onLayout={(e) => {
            const height = e.nativeEvent.layout.height;
            footY.set(height);
            setFoot(height);
          }}
        >
          {top}
        </View>
        <View style={styles.cards}>{children}</View>
      </Animated.ScrollView>
      {bottomSpace > 0 ? (
        <View
          pointerEvents="none"
          style={[styles.fade, { height: insets.bottom + bottomSpace }, gradient(`linear-gradient(180deg, ${sky.groundClear} 0%, ${sky.ground} 62%)`)]}
        />
      ) : null}
      {dock ? (
        <View
          pointerEvents="box-none"
          style={[styles.dock, { paddingBottom: Math.max(insets.bottom, 8) + 10 }, gradient(`linear-gradient(180deg, ${sky.groundClear} 0%, ${sky.ground} 34%)`)]}
        >
          {dock}
        </View>
      ) : null}
      <Animated.View pointerEvents="none" style={[styles.band, { height: insets.top }, band]} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sky: { position: "absolute", left: 0, right: 0, top: -OVER_TOP, justifyContent: "flex-end", overflow: "hidden" },
  top: { paddingHorizontal: 16, zIndex: 1 },
  cards: { paddingHorizontal: 16 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  dock: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 24, flexDirection: "row", alignItems: "center", gap: 10 },
  band: { position: "absolute", left: 0, right: 0, top: 0 },
});
