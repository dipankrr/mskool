import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { Easing, ReduceMotion, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

import { Glyph } from "../../art";
import { useFormat } from "../../i18n/format";
import { dayLook, monthGrid } from "../../lib/attendance";
import type { DayLook, MonthDay } from "../../lib/attendance";
import { gradient } from "../../../theme/gradient";
import { useFamilyTheme } from "../../theme";
import { FText } from "../../ui";

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
/** The looks that carry a word under the number. */
const WORD: Partial<Record<DayLook, "late" | "halfDay" | "absent" | "leave">> = {
  late: "late",
  halfDay: "halfDay",
  absent: "absent",
  leave: "leave",
};

/**
 * The month as a wall calendar. Tap a day to read about it below; swipe
 * sideways for the month before or after.
 */
export function AttendanceCalendar({
  month,
  days,
  today,
  selected,
  onSelect,
  onStep,
  canPrev,
  canNext,
}: {
  month: string;
  days: readonly MonthDay[];
  today: string;
  selected: string | null;
  onSelect: (iso: string) => void;
  onStep: (by: 1 | -1) => void;
  canPrev: boolean;
  canNext: boolean;
}) {
  const { t } = useTranslation("attendance");
  const format = useFormat();
  const { sky, motion, radius } = useFamilyTheme();
  const k = sky.calendar;

  // A new month arrives from the side it was asked for.
  const x = useSharedValue(0);
  const seen = useSharedValue(1);
  const last = useRef(month);
  useEffect(() => {
    if (last.current === month) return;
    const side = month > last.current ? 1 : -1;
    last.current = month;
    const config = { duration: motion.base, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System };
    x.set(side * 36);
    seen.set(0);
    x.set(withTiming(0, config));
    seen.set(withTiming(1, config));
  }, [month, motion.base, x, seen]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], opacity: seen.value }));

  const swipe = Gesture.Pan()
    .activeOffsetX([-18, 18])
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      const free = e.translationX > 0 ? canPrev : canNext;
      x.set(e.translationX * (free ? 0.4 : 0.12));
    })
    .onEnd((e) => {
      const far = Math.abs(e.translationX) > 56 || Math.abs(e.velocityX) > 700;
      const back = e.translationX > 0;
      if (far && (back ? canPrev : canNext)) runOnJS(onStep)(back ? -1 : 1);
      else x.set(withSpring(0, motion.spring));
    });

  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={swipe}>
        <View collapsable={false}>
          <View style={styles.week}>
            {WEEKDAYS.map((key) => (
              <FText key={key} variant="skySmall" tint={sky.soft} align="center" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.head}>
                {t(`calendar.weekdays.${key}`)}
              </FText>
            ))}
          </View>
          <View style={[styles.clip, { backgroundColor: k.grid }]}>
            <Animated.View style={[styles.weeks, slide]}>
              {monthGrid(month, days).map((week, row) => (
                <View key={row} style={styles.row}>
                  {week.map((cell, column) => {
                    if (cell.kind === "blank") return <View key={column} style={[styles.cell, { height: k.cellHeight, backgroundColor: sky.white }]} />;
                    const iso = `${month}-${String(cell.day).padStart(2, "0")}`;
                    const look = dayLook(cell.info, iso, today);
                    const paint = sky.day[look];
                    const isToday = iso === today;
                    const on = iso === selected;
                    const word = WORD[look];
                    const onAbsent = isToday && look === "absent";
                    return (
                      <Pressable
                        key={column}
                        testID={`attendance-day-${iso}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={t("calendar.dayA11y", { date: format.fullDay(iso), status: t(`look.${look}`) })}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          onSelect(iso);
                        }}
                        style={({ pressed }) => [styles.cell, styles.day, { height: k.cellHeight, backgroundColor: paint.fill, opacity: pressed ? 0.7 : 1 }]}
                      >
                        <View
                          style={[
                            styles.number,
                            { borderRadius: sky.round.dateTile },
                            isToday ? { backgroundColor: onAbsent ? k.todayBgAbsent : k.todayBg } : null,
                          ]}
                        >
                          <FText
                            variant="skyRowStrong"
                            tint={isToday ? (onAbsent ? k.todayFgAbsent : sky.white) : paint.on}
                            maxFontSizeMultiplier={1.15}
                          >
                            {format.day(iso)}
                          </FText>
                        </View>
                        {word ? (
                          <FText variant="skyTiny" tint={paint.on} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}>
                            {t(`calendar.mark.${word}`)}
                          </FText>
                        ) : look === "present" ? (
                          <View style={[styles.tick, { borderRadius: radius.full, backgroundColor: paint.dot }]}>
                            <Glyph name="tick" size={12} weight={4} color={sky.white} />
                          </View>
                        ) : look === "notMarked" ? (
                          <View style={[styles.dash, { borderRadius: radius.full, backgroundColor: paint.dot }]} />
                        ) : null}
                        {on ? <View pointerEvents="none" style={[styles.ring, { borderColor: sky.ink, borderRadius: radius.xs / 2 }]} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </Animated.View>
          </View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

/** The two metal rings that hang the calendar from the sky. */
export function CalendarRings() {
  const { sky, radius } = useFamilyTheme();
  const { ring } = sky.calendar;
  return (
    <View pointerEvents="none" style={styles.rings}>
      {[0, 1].map((i) => (
        <View key={i} style={styles.ringSlot}>
          <View style={[styles.hole, { backgroundColor: ring.hole, borderRadius: radius.full }]} />
          <View
            style={[
              styles.metal,
              { borderRadius: radius.full, backgroundColor: ring.mid },
              gradient(`linear-gradient(90deg, ${ring.mid} 0%, ${ring.light} 45%, ${ring.dark} 100%)`),
            ]}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: "row", paddingTop: 26, paddingBottom: 8 },
  head: { flex: 1 },
  clip: { overflow: "hidden", paddingVertical: 1 },
  weeks: { gap: 1 },
  row: { flexDirection: "row", gap: 1 },
  cell: { flex: 1 },
  day: { alignItems: "center", paddingTop: 5, gap: 2 },
  number: { minWidth: 28, height: 24, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  tick: { width: 17, height: 17, alignItems: "center", justifyContent: "center" },
  dash: { width: 12, height: 3, marginTop: 7 },
  ring: { ...StyleSheet.absoluteFill, borderWidth: 2.5 },
  rings: { position: "absolute", zIndex: 2, left: 0, right: 0, top: -11, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 72 },
  ringSlot: { width: 17, height: 31, alignItems: "center" },
  hole: { position: "absolute", bottom: 0, width: 17, height: 17 },
  metal: { width: 9, height: 27 },
});
