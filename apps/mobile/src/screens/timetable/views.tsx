import { Fragment, useMemo, type ReactNode } from "react";
import { PanResponder, Pressable, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";

import { teachersOf } from "@repo/contracts/timetable";
import { freeTeachers, keyOf, parseKey } from "@repo/contracts/timetable-board";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { colors } from "../../theme/brand-admin";
import { fontFamily } from "../../theme/tokens";
import { StaffAvatar } from "../staff/staff-photo";
import {
  clock,
  noTeacher,
  schoolAt,
  sectionDay,
  sectionWeek,
  shiftsOf,
  stateOf,
  subjectCounts,
  teacherDay,
  teacherWeek,
  type DayItem,
  type WeekPart,
} from "./logic";
import { timetableCopy as c } from "./timetable-copy";
import { BLUE, INDIGO, INDIGO_TINT, LINE, PRESSED, RED, RED_TINT, type LessonTone } from "./tones";
import type { Model } from "./use-model";

const tick = () => void Haptics.selectionAsync();
const EDGE = 16;

// ── Days ───────────────────────────────────────────────────────────────────

/** The week's days: today's number is green, the one being read is black. */
export function DayStrip({ days, dates, today, value, onChange }: { days: readonly number[]; dates: ReadonlyMap<number, string>; today: string; value: number; onChange: (weekday: number) => void }) {
  return (
    <View style={styles.strip} accessibilityRole="tablist">
      {days.map((d) => {
        const on = d === value;
        const date = dates.get(d)!;
        return (
          <Pressable
            key={d}
            testID={`tt-day-${d}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${c.DAYS_LONG[d]} ${Number(date.slice(8))}`}
            onPress={() => {
              tick();
              onChange(d);
            }}
            style={[styles.stripDay, on ? styles.stripOn : null]}
          >
            <ThemedText style={[styles.stripName, on ? styles.stripNameOn : null]} maxFontSizeMultiplier={1.2}>
              {c.DAYS[d]}
            </ThemedText>
            <ThemedText style={[styles.stripNum, date === today ? { color: colors.accent } : null, on ? styles.stripNumOn : null]} maxFontSizeMultiplier={1.2}>
              {Number(date.slice(8))}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A sideways swipe anywhere on the page goes to the next or the previous day. */
export function SwipeDays({ onSwipe, children }: { onSwipe: (step: 1 | -1) => void; children: ReactNode }) {
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) > 50) onSwipe(g.dx < 0 ? 1 : -1);
        },
      }),
    [onSwipe],
  );
  return <View {...pan.panHandlers}>{children}</View>;
}

// ── One day ────────────────────────────────────────────────────────────────

export type Subject = { kind: "section" | "teacher"; id: string };

export function DayList({
  model,
  who,
  date,
  weekday,
  now,
  pop,
  covers,
  onOpen,
  onNowAt,
}: {
  model: Model;
  /** Lesson key and teacher → whom they take it for that day. */
  covers: ReadonlyMap<string, { awayId: string }>;
  who: Subject;
  date: string;
  weekday: number;
  /** The minute, only when this day is today. */
  now: number | null;
  pop: ReadonlySet<string>;
  onOpen: (key: string) => void;
  /** How far down the period going on now is, to scroll to it. */
  onNowAt: (y: number) => void;
}) {
  const { board, words } = model;
  const cls = who.kind === "section";
  const items = useMemo(() => (cls ? sectionDay(board, date, who.id, weekday) : teacherDay(board, date, who.id, weekday, now)), [board, cls, date, who.id, weekday, now]);
  const tones = useMemo(() => (cls ? null : words.classTones(board, who.id)), [words, board, cls, who.id]);

  if (!items.length) {
    return (
      <View style={styles.none}>
        <AppIcon name="shiftDay" size={26} color={INDIGO} />
        <ThemedText style={styles.noneText}>{cls ? c.noSchool : c.noLessons}</ThemedText>
      </View>
    );
  }
  return (
    <Animated.View entering={FadeIn.duration(160)} style={styles.day}>
      {items.map((item) => (
        <Fragment key={`${item.kind}${item.a}${item.kind === "lesson" ? item.lesson.key : ""}`}>{dayRow(item)}</Fragment>
      ))}
    </Animated.View>
  );

  function dayRow(item: DayItem) {
    const state = stateOf(item, now);
    const on = state === "now";
    const left = on && now !== null ? item.b - now : 0;
    if (item.kind === "break") {
      return (
        <View style={styles.row}>
          <View style={styles.time} />
          <View style={styles.rest}>
            <ThemedText style={[styles.restText, on ? styles.restOn : null]}>
              {item.name}, {on ? c.minLeft(left) : c.min(item.b - item.a)}
            </ThemedText>
            <View style={styles.restLine} />
          </View>
        </View>
      );
    }
    const time = (
      <View style={[styles.time, state === "past" ? styles.pastTime : null]}>
        <ThemedText style={styles.timeA}>{clock(item.a)}</ThemedText>
        <ThemedText style={styles.timeB}>{clock(item.b)}</ThemedText>
      </View>
    );
    if (item.kind === "free") {
      const adds = item.key !== null && model.canEdit;
      const isNew = item.key !== null && model.changed.has(item.key);
      return (
        <View style={styles.row} onLayout={on ? (e) => onNowAt(e.nativeEvent.layout.y) : undefined}>
          {time}
          <Pressable
            disabled={!adds}
            testID={item.key ? `tt-${item.key}` : undefined}
            accessibilityRole={adds ? "button" : undefined}
            onPress={() => onOpen(item.key!)}
            style={({ pressed }) => [styles.free, on ? styles.freeOn : null, state === "past" ? styles.past : null, pressed ? PRESSED : null]}
          >
            {on ? <AppIcon name="shiftDay" size={18} color={colors.accent} /> : null}
            <ThemedText style={[styles.freeText, on ? styles.freeTextOn : null]}>{on ? c.freeNow(left) : cls ? c.freePeriod : item.count > 1 ? c.freePeriods(item.count) : c.free}</ThemedText>
            {adds ? <ThemedText style={styles.freeAdd}>{c.add}</ThemedText> : null}
            {isNew ? <Dot /> : null}
          </Pressable>
        </View>
      );
    }
    const l = item.lesson;
    const gap = noTeacher(l);
    const tone = cls ? words.tone(l) : (tones?.get(l.sectionIds[0]!) ?? words.tone(l));
    const name = cls ? words.what(l) : words.title(l.sectionIds);
    const cover = teachersOf(l).map((id) => covers.get(`${l.key}|${id}`)).find(Boolean);
    const line = cls ? (gap ? c.noTeacher : words.staff(l)) : words.what(l);
    const under = cover ? `${line}, ${c.forTeacher(words.first(cover.awayId))}` : line;
    const popped = pop.has(l.key);
    return (
      <View style={styles.row} onLayout={on ? (e) => onNowAt(e.nativeEvent.layout.y) : undefined}>
        {time}
        <Animated.View key={popped ? "pop" : "still"} entering={popped ? ZoomIn.springify().damping(14) : undefined} style={styles.grow}>
          <Pressable
            testID={`tt-${l.key}`}
            accessibilityRole="button"
            accessibilityLabel={`${c.dayPeriod(l.weekday, l.period)}, ${name}${under ? `, ${under}` : ""}${on ? `, ${c.minLeft(left)}` : ""}`}
            onPress={() => {
              tick();
              onOpen(l.key);
            }}
            style={({ pressed }) => [
              styles.block,
              { backgroundColor: gap ? RED_TINT : tone.bg },
              on ? [styles.blockOn, { borderColor: gap ? RED : tone.strong }] : null,
              state === "past" ? styles.past : null,
              pressed ? PRESSED : null,
            ]}
          >
            {on ? (
              <>
                <View style={styles.nowLine}>
                  <View style={styles.grow}>
                    <ThemedText style={[styles.name, { color: gap ? RED : tone.fg }]} numberOfLines={2}>{name}</ThemedText>
                    {under ? <ThemedText style={[styles.under, { color: gap ? RED : tone.fg }]} numberOfLines={1}>{under}</ThemedText> : null}
                  </View>
                  <View style={styles.nowSide}>
                    <ThemedText style={[styles.nowText, { color: gap ? RED : tone.fg }]}>{c.home.now}</ThemedText>
                    <ThemedText style={[styles.nowLeft, { color: gap ? RED : tone.fg }]}>{c.minLeft(left)}</ThemedText>
                  </View>
                </View>
                <Bar value={(now! - item.a) / (item.b - item.a)} color={gap ? RED : tone.strong} />
              </>
            ) : (
              <>
                <View style={styles.grow}>
                  <ThemedText style={[styles.name, { color: gap ? RED : tone.fg }]} numberOfLines={1}>{name}</ThemedText>
                  {under ? <ThemedText style={[styles.under, { color: gap ? RED : tone.fg }]} numberOfLines={1}>{under}</ThemedText> : null}
                </View>
                <ThemedText style={[styles.p, { color: gap ? RED : tone.fg }]}>P{l.period + 1}</ThemedText>
              </>
            )}
            {model.changed.has(l.key) ? <Dot /> : null}
          </Pressable>
        </Animated.View>
      </View>
    );
  }
}

/** Blue corner dot: changed, and not published yet. */
function Dot({ small }: { small?: boolean }) {
  return <View style={small ? styles.dotSmall : styles.dot} pointerEvents="none" />;
}

/** How much of the period has gone, in the lesson's own colour. */
export function Bar({ value, color, style }: { value: number; color: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.bar, style]}>
      <View style={[styles.barFill, { backgroundColor: color, width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }]} />
    </View>
  );
}

// ── One week ───────────────────────────────────────────────────────────────

export type SwapView = { from: string; verdict: (key: string) => "self" | "fits" | "no" };

export function WeekGrid({
  model,
  who,
  date,
  days,
  today,
  now,
  pop,
  swap,
  onOpen,
}: {
  model: Model;
  who: Subject;
  date: string;
  days: readonly number[];
  /** Today's weekday; null outside the session. */
  today: number | null;
  now: number | null;
  pop: ReadonlySet<string>;
  swap: SwapView | null;
  onOpen: (key: string) => void;
}) {
  const { board, words } = model;
  const cls = who.kind === "section";
  const parts: WeekPart[] = useMemo(() => (cls ? sectionWeek(board, date, who.id, days) : teacherWeek(board, date, who.id, days)), [board, cls, date, who.id, days]);
  const tones = useMemo(() => (cls ? null : words.classTones(board, who.id)), [words, board, cls, who.id]);
  // Someone who teaches two subjects needs to know which one this is.
  const several = useMemo(() => !cls && new Set(parts.flatMap((p) => p.rows.flatMap((r) => r.cells.flatMap((x) => x?.lessons.map((l) => l.subjectId ?? l.label) ?? [])))).size > 1, [cls, parts]);
  const isNow = (key: string) => {
    if (now === null || today === null) return false;
    const { ownerId, weekday, period } = parseKey(key);
    const s = board.slots(ownerId, weekday)[period];
    return weekday === today && Boolean(s) && s!.a <= now && now < s!.b;
  };

  return (
    <View style={styles.week}>
      <View style={styles.weekRow}>
        <View style={styles.weekSide} />
        {days.map((d) => (
          <View key={d} style={[styles.weekHead, d === today ? styles.weekHeadOn : null]}>
            <ThemedText style={[styles.weekHeadText, d === today ? styles.weekHeadTextOn : null]} maxFontSizeMultiplier={1.1}>{c.DAYS[d]}</ThemedText>
          </View>
        ))}
      </View>
      {parts.map((part) => (
        <View key={part.id} style={styles.weekPart}>
          {part.name ? <ThemedText style={styles.weekShift}>{part.name}</ThemedText> : null}
          {part.rows.map((row) => (
            <View key={row.id} style={[styles.weekRow, row.breakAfter ? styles.weekGap : null]}>
              <View style={styles.weekSide}>
                <ThemedText style={styles.weekP} maxFontSizeMultiplier={1.1}>{row.period + 1}</ThemedText>
              </View>
              {row.cells.map((cell, i) => {
                if (!cell) return <View key={i} style={styles.cellSpace} />;
                const l = cell.lessons[0];
                const clash = cell.lessons.length > 1;
                const gap = Boolean(l && cls && noTeacher(l));
                const tone: LessonTone | null = l ? (cls ? words.tone(l) : (tones?.get(l.sectionIds[0]!) ?? words.tone(l))) : null;
                const top = !l ? "" : clash ? c.two : cls ? words.short(l) : words.classes(l.sectionIds);
                const low = !l ? "" : cls ? (gap ? c.nobody : words.first(l.staffId)) : words.short(l);
                const verdict = swap && cell.key ? swap.verdict(cell.key) : null;
                const cur = !swap && cell.key ? isNow(cell.key) && Boolean(l) && !gap && !clash : false;
                const fg = verdict === "self" ? "#FFFFFF" : verdict === "fits" ? colors.accentDeep : verdict === "no" ? "#7A8494" : gap || clash ? RED : tone?.fg;
                const can = Boolean(cell.key) && (Boolean(l) || Boolean(swap) || (cls && model.canEdit));
                const popped = Boolean(cell.key && pop.has(cell.key));
                return (
                  <Animated.View key={popped ? `pop${i}` : i} entering={popped ? ZoomIn.springify().damping(14) : undefined} style={styles.cellWrap}>
                    <Pressable
                      testID={cell.key ? `tt-${cell.key}` : undefined}
                      disabled={!can}
                      accessibilityRole="button"
                      accessibilityLabel={`${c.dayPeriod(cell.weekday, row.period)}, ${l ? `${top}${low ? ` ${low}` : ""}` : c.free}`}
                      accessibilityState={verdict ? { disabled: verdict === "no" } : undefined}
                      onPress={() => {
                        tick();
                        onOpen(cell.key!);
                      }}
                      style={({ pressed }) => [
                        styles.cell,
                        l ? { backgroundColor: tone!.bg } : styles.cellFree,
                        cur ? { borderWidth: 2, borderColor: tone!.strong } : null,
                        gap || clash ? styles.cellNo : null,
                        verdict === "self" ? styles.cellSelf : verdict === "fits" ? styles.cellFits : verdict === "no" ? styles.cellCant : null,
                        pressed ? PRESSED : null,
                      ]}
                    >
                      {l || swap ? (
                        <ThemedText
                          style={[!cls && !clash && top.length < 6 ? styles.cellBig : styles.cellTop, { color: fg }]}
                          numberOfLines={!cls && top.length > 6 ? 2 : 1}
                          maxFontSizeMultiplier={1.1}
                        >
                          {l ? top : c.free}
                        </ThemedText>
                      ) : null}
                      {l && (cls || (several && !clash)) && low ? (
                        <ThemedText style={[styles.cellLow, { color: fg }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>{low}</ThemedText>
                      ) : null}
                      {!swap && cell.key && model.changed.has(cell.key) ? <Dot small /> : null}
                    </Pressable>
                  </Animated.View>
                );
              })}
            </View>
          ))}
        </View>
      ))}
      {!swap && cls ? <Counts model={model} ownerId={board.ownerOf(who.id, date)} /> : null}
    </View>
  );
}

function Counts({ model, ownerId }: { model: Model; ownerId: string }) {
  const { board, words } = model;
  const list = useMemo(() => subjectCounts(board, ownerId), [board, ownerId]);
  return (
    <View style={styles.counts}>
      {list.map((s) => {
        const l = { subjectId: s.label === null ? s.id : null, label: s.label };
        const tone = words.tone(l);
        return (
          <View key={s.id} style={[styles.count, { backgroundColor: tone.bg }]}>
            <ThemedText style={[styles.countText, { color: tone.fg }]}>{words.what(l)}</ThemedText>
            <ThemedText style={[styles.countText, styles.countNum, { color: tone.fg }]}>{s.count}</ThemedText>
          </View>
        );
      })}
    </View>
  );
}

// ── The whole school ───────────────────────────────────────────────────────

export function SchoolView({
  model,
  date,
  weekday,
  now,
  at,
  onAt,
  onNow,
  onSection,
  onTeacher,
  onPick,
}: {
  model: Model;
  date: string;
  weekday: number;
  now: number | null;
  at: { shift: string; period: number } | null;
  onAt: (at: { shift: string; period: number }) => void;
  /** Back to the period going on now; null when there is none. */
  onNow: (() => void) | null;
  onSection: (sectionId: string) => void;
  onTeacher: (staffId: string) => void;
  onPick: (key: string) => void;
}) {
  const { board, words } = model;
  const { width } = useWindowDimensions();
  const half = Math.floor((width - EDGE * 2 - 8) / 2);
  const shifts = useMemo(() => shiftsOf(board, date, weekday), [board, date, weekday]);
  const shift = shifts.find((s) => s.id === at?.shift) ?? shifts[0];
  const slot = shift ? (shift.slots[Math.min(at?.period ?? 0, shift.slots.length - 1)] ?? null) : null;
  const moments = useMemo(() => (shift && slot ? schoolAt(board, shift.ownerIds, weekday, slot.period) : []), [board, shift, slot, weekday]);
  const free = useMemo(
    () => (slot ? freeTeachers(words.staffIds, board.placed(date).filter((l) => l.weekday === weekday), slot) : []),
    [board, date, weekday, slot, words],
  );
  if (!shift || !slot) {
    return (
      <View style={styles.none}>
        <AppIcon name="shiftDay" size={26} color={INDIGO} />
        <ThemedText style={styles.noneText}>{c.noSchool}</ThemedText>
      </View>
    );
  }
  const live = now !== null && slot.a <= now && now < slot.b;
  const running = now === null ? -1 : (shift.slots.find((s) => s.a <= now && now < s.b)?.period ?? -1);
  return (
    <View>
      {shifts.length > 1 ? (
        <View style={styles.shifts}>
          {shifts.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: s.id === shift.id }}
              onPress={() => {
                tick();
                onAt({ shift: s.id, period: 0 });
              }}
              style={[styles.shift, s.id === shift.id ? styles.shiftOn : null]}
            >
              <ThemedText style={[styles.shiftText, s.id === shift.id ? styles.shiftTextOn : null]} numberOfLines={1}>{s.name}</ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.periods}>
        {shift.slots.map((s) => {
          const on = s.period === slot.period;
          return (
            <Pressable
              key={s.period}
              testID={`tt-period-${s.period}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Period ${s.period + 1}`}
              onPress={() => {
                tick();
                onAt({ shift: shift.id, period: s.period });
              }}
              style={[styles.period, on ? styles.periodOn : null]}
            >
              <ThemedText style={[styles.periodText, on ? styles.periodTextOn : null]} maxFontSizeMultiplier={1.1}>{s.period + 1}</ThemedText>
              {s.period === running ? <View style={[styles.periodDot, on ? { backgroundColor: "#FFFFFF" } : null]} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.when}>
        <View style={styles.grow}>
          <ThemedText style={styles.whenTitle}>{live ? c.rightNow : c.dayPeriod(weekday, slot.period)}</ThemedText>
          <ThemedText style={styles.whenTime}>
            {c.range(clock(slot.a), clock(slot.b))}
            {live ? `, ${c.minLeft(slot.b - now)}` : ""}
          </ThemedText>
        </View>
        {!live && onNow ? (
          <Pressable testID="tt-back-now" accessibilityRole="button" onPress={onNow} hitSlop={6} style={({ pressed }) => [styles.backNow, pressed ? PRESSED : null]}>
            <ThemedText style={styles.backNowText}>{c.backToNow}</ThemedText>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.tiles}>
        {moments.map((m) => {
          const ids = board.sections(m.ownerId);
          const name = words.classes(ids);
          const l = m.lesson;
          const gap = Boolean(m.slot && noTeacher(l));
          const tone = l ? words.tone(l) : null;
          const pick = gap && model.canEdit;
          const key = keyOf(m.ownerId, weekday, slot.period);
          return (
            <Pressable
              key={m.ownerId}
              testID={`tt-tile-${m.ownerId}`}
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${!m.slot ? c.notThen : !l ? c.free : gap ? c.noTeacher : `${words.what(l)}, ${words.staff(l)}`}`}
              onPress={() => {
                tick();
                if (pick) onPick(key);
                else onSection(ids[0]!);
              }}
              style={({ pressed }) => [styles.tile, { width: half, backgroundColor: gap ? RED : (m.slot && tone?.bg) || colors.surface }, pressed ? PRESSED : null]}
            >
              <ThemedText style={[styles.tileName, gap ? styles.white : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{name}</ThemedText>
              <ThemedText style={[styles.tileWhat, { color: gap ? "#FFFFFF" : m.slot && l ? tone!.fg : colors.muted }]} numberOfLines={1}>
                {gap ? c.noTeacher : m.slot && l ? words.what(l) : c.free}
              </ThemedText>
              <ThemedText style={[styles.tileWho, { color: gap ? "#FFFFFF" : m.slot && l ? tone!.fg : colors.muted }]} numberOfLines={1}>
                {gap ? (pick ? c.tapToPick(words.what(l!)) : words.what(l!)) : !m.slot ? c.notThen : l ? words.staff(l) : c.noLesson}
              </ThemedText>
              {model.changed.has(key) ? <Dot /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.head}>
        <ThemedText style={styles.headTitle} accessibilityRole="header">{live ? c.freeNowTitle : c.freeThen}</ThemedText>
        <ThemedText style={styles.headCount}>{c.teachers(free.length)}</ThemedText>
      </View>
      {free.length ? (
        <View style={styles.people}>
          {free.map((t) => (
            <Pressable key={t.staffId} accessibilityRole="button" onPress={() => onTeacher(t.staffId)} style={({ pressed }) => [styles.person, pressed ? PRESSED : null]}>
              <StaffAvatar name={words.teacher(t.staffId)} size={34} />
              <View style={styles.grow}>
                <ThemedText style={styles.personName} numberOfLines={1}>{words.teacher(t.staffId)}</ThemedText>
                <ThemedText style={styles.personSub} numberOfLines={1}>{words.subjectsOf(t.staffId) || c.thatDay(t.today)}</ThemedText>
              </View>
            </Pressable>
          ))}
        </View>
      ) : (
        <ThemedText style={styles.allBusy}>{c.allBusy}</ThemedText>
      )}
    </View>
  );
}

export const nextDay = (days: readonly number[], day: number, step: 1 | -1) => days[(days.indexOf(day) + step + days.length) % days.length]!;

const semibold = { fontFamily: fontFamily.semibold };
const tabular = { fontVariant: ["tabular-nums" as const] };
const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  white: { color: "#FFFFFF" },
  strip: { flexDirection: "row", gap: 4, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
  stripDay: { flex: 1, height: 58, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  stripOn: { backgroundColor: colors.ink },
  stripName: { fontSize: 12, fontFamily: fontFamily.medium, color: colors.muted },
  stripNameOn: { color: "rgba(255, 255, 255, 0.76)" },
  stripNum: { fontSize: 18, lineHeight: 22, ...semibold, ...tabular },
  stripNumOn: { color: "#FFFFFF" },

  day: { paddingTop: 8, paddingRight: EDGE, paddingLeft: 12, gap: 6 },
  row: { flexDirection: "row", gap: 8 },
  time: { width: 48, alignItems: "flex-end", paddingTop: 10 },
  timeA: { fontSize: 13, ...semibold, ...tabular },
  timeB: { fontSize: 11, fontFamily: fontFamily.medium, color: colors.muted, ...tabular },
  pastTime: { opacity: 0.6 },
  past: { opacity: 0.5 },
  // Grows with its text: `flex: 1` would hold it at the minimum and spill over the next row.
  block: { flexGrow: 1, minHeight: 62, borderRadius: 16, paddingVertical: 9, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  name: { fontSize: 17, lineHeight: 22, letterSpacing: -0.2, ...semibold },
  under: { fontSize: 14, lineHeight: 18, opacity: 0.88 },
  p: { fontSize: 12, opacity: 0.75, ...semibold },
  // The lesson going on is the same flat block as the others, with an outline and the time that has gone.
  blockOn: { flexDirection: "column", alignItems: "stretch", gap: 9, borderWidth: 2, paddingVertical: 9, paddingHorizontal: 12 },
  nowLine: { flexDirection: "row", gap: 12 },
  nowSide: { alignItems: "flex-end" },
  nowText: { fontSize: 14, lineHeight: 22, ...semibold },
  nowLeft: { fontSize: 13, lineHeight: 18, ...tabular },
  bar: { height: 4, borderRadius: 9, backgroundColor: "rgba(16, 24, 40, 0.1)", overflow: "hidden" },
  barFill: { height: 4, borderRadius: 9 },
  free: { flex: 1, minHeight: 46, borderRadius: 16, borderWidth: 1.5, borderColor: LINE, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 8 },
  freeOn: { backgroundColor: colors.surface, borderColor: colors.surface, minHeight: 56 },
  freeText: { flex: 1, fontSize: 14, color: colors.muted },
  freeTextOn: { color: colors.ink, ...semibold },
  freeAdd: { fontSize: 14, color: colors.accentDeep, ...semibold },
  rest: { flex: 1, height: 26, flexDirection: "row", alignItems: "center", gap: 10 },
  restText: { fontSize: 13, color: colors.muted },
  restOn: { color: colors.accentDeep, ...semibold },
  restLine: { flex: 1, height: 1, backgroundColor: "rgba(16, 24, 40, 0.12)" },
  none: { margin: EDGE, marginTop: 24, paddingVertical: 40, borderRadius: 20, backgroundColor: INDIGO_TINT, alignItems: "center", gap: 10 },
  noneText: { fontSize: 17, ...semibold },

  dot: { position: "absolute", right: -3, top: -3, width: 14, height: 14, borderRadius: 9, backgroundColor: BLUE, borderWidth: 2.5, borderColor: colors.canvas },
  dotSmall: { position: "absolute", right: 4, top: 4, width: 8, height: 8, borderRadius: 9, backgroundColor: BLUE },

  week: { paddingTop: 10, paddingRight: 10, paddingLeft: 6, gap: 4 },
  weekPart: { gap: 4 },
  weekShift: { fontSize: 13, color: colors.muted, marginLeft: 28, marginTop: 6, ...semibold },
  weekRow: { flexDirection: "row", gap: 4 },
  weekGap: { marginBottom: 9 },
  weekSide: { width: 24, alignItems: "center", justifyContent: "center" },
  weekP: { fontSize: 12, color: colors.muted, ...semibold, ...tabular },
  weekHead: { flex: 1, height: 26, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  weekHeadOn: { backgroundColor: colors.ink },
  weekHeadText: { fontSize: 13, color: colors.muted, ...semibold },
  weekHeadTextOn: { color: "#FFFFFF" },
  cellSpace: { flex: 1 },
  cellWrap: { flex: 1, minWidth: 0 },
  cell: { height: 56, borderRadius: 11, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  cellFree: { borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.08)" },
  cellNo: { backgroundColor: colors.surface, borderWidth: 2, borderColor: RED },
  cellSelf: { backgroundColor: colors.ink, borderWidth: 0 },
  cellFits: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.accent },
  cellCant: { backgroundColor: "#E4E7ED", borderWidth: 0 },
  cellTop: { fontSize: 13, lineHeight: 16, letterSpacing: -0.2, textAlign: "center", ...semibold },
  cellBig: { fontSize: 17, lineHeight: 21, letterSpacing: -0.2, textAlign: "center", ...semibold },
  cellLow: { fontSize: 11, lineHeight: 14, textAlign: "center", opacity: 0.88 },
  counts: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 12, paddingHorizontal: 6 },
  count: { height: 32, borderRadius: 99, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 7 },
  countText: { fontSize: 13, ...semibold },
  countNum: { ...tabular },

  shifts: { flexDirection: "row", marginHorizontal: 14, marginTop: 8, backgroundColor: colors.field, borderRadius: 99, padding: 3 },
  shift: { flex: 1, height: 36, borderRadius: 99, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  shiftOn: { backgroundColor: colors.surface, boxShadow: "0 1px 3px rgba(16, 24, 40, 0.14)" },
  shiftText: { fontSize: 14, color: colors.muted, ...semibold },
  shiftTextOn: { color: colors.ink },
  periods: { flexDirection: "row", gap: 4, paddingHorizontal: 14, paddingTop: 6 },
  period: { flex: 1, height: 42, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, alignItems: "center", justifyContent: "center" },
  periodOn: { backgroundColor: INDIGO, borderColor: INDIGO },
  periodText: { fontSize: 15, color: colors.muted, ...semibold, ...tabular },
  periodTextOn: { color: "#FFFFFF" },
  periodDot: { position: "absolute", bottom: 5, width: 5, height: 5, borderRadius: 9, backgroundColor: colors.accent },
  when: { flexDirection: "row", alignItems: "flex-end", paddingTop: 16, paddingBottom: 10, paddingHorizontal: 20, gap: 12 },
  whenTitle: { fontSize: 20, lineHeight: 25, letterSpacing: -0.3, ...semibold },
  whenTime: { fontSize: 14, color: colors.muted, ...tabular },
  backNow: { height: 38, borderRadius: 99, paddingHorizontal: 14, justifyContent: "center", backgroundColor: INDIGO_TINT },
  backNowText: { fontSize: 14, color: INDIGO, ...semibold },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: EDGE },
  tile: { borderRadius: 18, paddingTop: 11, paddingBottom: 12, paddingHorizontal: 13 },
  tileName: { fontSize: 22, lineHeight: 27, letterSpacing: -0.4, fontFamily: fontFamily.bold },
  tileWhat: { fontSize: 15, marginTop: 4, ...semibold },
  tileWho: { fontSize: 13, opacity: 0.9 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", paddingTop: 24, paddingBottom: 10, paddingHorizontal: 20 },
  headTitle: { fontSize: 18, letterSpacing: -0.2, ...semibold },
  headCount: { fontSize: 14, color: colors.muted },
  people: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: EDGE, padding: 8, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, rowGap: 2 },
  person: { width: "50%", minHeight: 50, flexDirection: "row", alignItems: "center", gap: 9, padding: 4 },
  personName: { fontSize: 14, ...semibold },
  personSub: { fontSize: 12, color: colors.muted },
  allBusy: { marginHorizontal: 20, color: colors.muted, fontSize: 14 },
});
