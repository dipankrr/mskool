import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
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
const UNDER_CARD = 34;
const OVER_TOP = 400;

/**
 * The frame of a new-look screen: a coloured sky holding the header and the
 * one main fact (`top`), then white cards that overlap its foot. The sky
 * changes colour smoothly, and the band behind the clock follows the scroll.
 */
export function FSkyScreen({
  hue,
  top,
  children,
  onRefresh,
  refreshing = false,
  bottomSpace = 0,
  testID,
}: {
  hue: SkyHue;
  top: ReactNode;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomSpace?: number;
  testID?: string;
}) {
  const { sky, motion } = useFamilyTheme();
  const insets = useSafeAreaInsets();
  const [foot, setFoot] = useState(260);
  const footY = useSharedValue(260);
  const scrollY = useSharedValue(0);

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

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      const limit = footY.value - insets.top;
      const before = scrollY.value > limit;
      scrollY.value = event.contentOffset.y;
      const now = scrollY.value > limit;
      if (now !== before) runOnJS(setDarkClock)(now);
    },
  });

  const skyStyle = useAnimatedStyle(() => ({ backgroundColor: color.value }));
  const band = useAnimatedStyle(() => {
    const past = scrollY.value > footY.value - insets.top;
    return { backgroundColor: past ? sky.ground : color.value, opacity: scrollY.value > 4 ? 1 : 0 };
  });

  return (
    <View testID={testID} style={[styles.fill, { backgroundColor: sky.ground }]}>
      {focused ? <StatusBar style={darkClock ? "dark" : "light"} /> : null}
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + bottomSpace + 28 }}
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
        <Animated.View pointerEvents="none" style={[styles.sky, { height: OVER_TOP + foot + UNDER_CARD }, skyStyle]}>
          <Clouds />
        </Animated.View>
        <View
          style={{ paddingTop: insets.top + 6, paddingHorizontal: 16 }}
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
      <Animated.View pointerEvents="none" style={[styles.band, { height: insets.top }, band]} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sky: { position: "absolute", left: 0, right: 0, top: -OVER_TOP, justifyContent: "flex-end", overflow: "hidden" },
  cards: { paddingHorizontal: 16 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  band: { position: "absolute", left: 0, right: 0, top: 0 },
});
