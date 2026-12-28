import { useEffect } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { Easing, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { Clouds } from "../../art";
import { useFamilyTheme } from "../../theme";
import { FSkyHead, UNDER_CARD } from "../../ui";
import { PaperFace, paperRoom } from "./board";
import type { Lifted } from "./board";
import { NoticeHead, WhoseNotices } from "./parts";
import type { Who } from "./parts";

/** What stands above the first card of a notice's page: its head and the gap under it. */
export const HEAD = { top: 6, bar: 48, gap: 14 } as const;
/** Round the words of that card. */
export const PAPER_ROOM = { paddingHorizontal: 20, paddingTop: 20 } as const;
const SIDE = 16;

/**
 * A paper leaving the board: it grows into the white card of the notice's
 * page while that page's sky covers the board. The real page then opens in
 * the same place without a slide. It lies over the whole screen.
 */
export function Lift({ paper, who, day, when, onDone }: { paper: Lifted; who: Who | null; day: string; when: string; onDone: () => void }) {
  const { t } = useTranslation("notices");
  const { sky, motion } = useFamilyTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { from, row, small, tilt } = paper;
  const go = useSharedValue(0);
  const top = insets.top + HEAD.top + HEAD.bar + HEAD.gap;
  useEffect(() => {
    go.set(
      withTiming(1, { duration: motion.slow, easing: Easing.inOut(Easing.cubic) }, (done) => {
        if (done) runOnJS(onDone)();
      }),
    );
    // Once: this is drawn anew for each paper.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const page = useAnimatedStyle(() => ({ opacity: interpolate(go.value, [0.1, 0.8], [0, 1], "clamp") }));
  const sheet = useAnimatedStyle(() => ({
    left: interpolate(go.value, [0, 1], [from.x, SIDE]),
    top: interpolate(go.value, [0, 1], [from.y, top]),
    width: interpolate(go.value, [0, 1], [from.width, width - SIDE * 2]),
    height: interpolate(go.value, [0, 1], [from.height, height - top + sky.card.radius]),
    borderRadius: interpolate(go.value, [0, 1], [sky.notices.paper.radius, sky.card.radius]),
    transform: [{ rotate: `${tilt * (1 - go.value)}deg` }],
  }));
  const before = useAnimatedStyle(() => ({ opacity: interpolate(go.value, [0, 0.4], [1, 0], "clamp") }));
  const after = useAnimatedStyle(() => ({ opacity: interpolate(go.value, [0.45, 0.95], [0, 1], "clamp") }));
  return (
    <View testID="notice-lift" style={[StyleSheet.absoluteFill, styles.over]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: sky.ground }, page]}>
        <View style={[styles.sky, { height: top + UNDER_CARD, backgroundColor: sky.hue.blue.top }]}>
          <Clouds />
        </View>
        <View style={[styles.head, { top: insets.top + HEAD.top }]}>
          <FSkyHead title={t("one")} onBack={() => undefined} end={who ? <WhoseNotices who={who} /> : null} />
        </View>
      </Animated.View>
      <Animated.View style={[styles.sheet, { backgroundColor: sky.card.bg, boxShadow: sky.card.shadow }, sheet]}>
        {/* Both texts keep their own width, so no line breaks anew while the paper grows. */}
        <Animated.View style={[paperRoom(small), styles.face, { width: from.width, height: from.height }, before]}>
          <PaperFace row={row} small={small} date={day} />
        </Animated.View>
        <Animated.View style={[PAPER_ROOM, styles.face, { width: width - SIDE * 2 }, after]}>
          <NoticeHead row={row} date={when} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  over: { zIndex: 2, overflow: "hidden" },
  sky: { justifyContent: "flex-end", overflow: "hidden" },
  head: { position: "absolute", left: SIDE, right: SIDE },
  sheet: { position: "absolute", overflow: "hidden", borderCurve: "continuous" },
  face: { position: "absolute", left: 0, top: 0 },
});
