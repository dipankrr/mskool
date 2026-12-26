import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { weekdayOf } from "@repo/contracts/timetable";
import { keyOf, parseKey, type Doc, type Fit } from "@repo/contracts/timetable-board";
import { place } from "@repo/contracts/timetable-edits";

import { AppIcon } from "../../components/app-icon";
import { BottomSheetModal } from "../../components/bottom-sheet";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { SheetScrollView } from "../../components/sheet-scroll-view";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { formatShortWeekday } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily } from "../../theme/tokens";
import { boardOn, useCovers } from "./covers";
import { lessonsOfTeacher, openAt, schoolDays, weekDates, type Who } from "./logic";
import { DoneSheet, PeriodSheet, ReviewSheet, SubjectSheet, TeacherSheet, WhoSheet, type Sheet, type SheetProps } from "./sheets";
import { timetableCopy as c } from "./timetable-copy";
import { BLUE, INDIGO_TINT, PRESSED } from "./tones";
import { useNow } from "./use-now";
import { clampTo, useTimetableModel, type Model } from "./use-model";
import { DayList, DayStrip, SchoolView, SwipeDays, WeekGrid, nextDay, type SwapView } from "./views";

type Place = { who: Who; view: "day" | "week" };
const TOAST_MS = 5200;
const NONE: ReadonlySet<string> = new Set();

/**
 * The timetable on the phone (ADR-107; mockup
 * `docs/design/mobile/prototype/timetable-v2.html`): one's own day and week,
 * any class or teacher, and the whole school at one moment. The office also
 * changes it here, on the same draft the computer uses. Making one from
 * nothing, school timings and sections sitting together stay on the computer.
 */
export function TimetableScreen() {
  const now = useNow();
  const { has } = usePermissions();
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const { model, error, retry, ids } = useTimetableModel(now.date);

  if (!has("timetable:read")) return <Frame><EmptyState icon="lock" title={c.title} message={c.noAccess} /></Frame>;
  if (error && !model) return <Frame><View style={styles.pad}><ErrorCard cause={error} onRetry={retry} testID="tt-error" /></View></Frame>;
  if (!model) {
    return (
      <Frame>
        <View style={[styles.pad, styles.loading]} testID="tt-loading">
          <Skeleton height={58} />
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={62} />)}
        </View>
      </Frame>
    );
  }
  if (!model.board.doc.lessons.size) {
    return <Frame><EmptyState icon="clock" title={c.emptyTitle} message={model.canEdit ? c.emptyOffice : c.emptyTeacher} /></Frame>;
  }
  // Another branch or session is another timetable: nothing of the last one stays.
  return <Timetable key={`${organizationId}${schoolId}${academicYear?.id}`} model={model} ids={ids} now={now} />;
}

function Back() {
  return (
    <Pressable testID="tt-back" accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))} style={styles.back}>
      <AppIcon name="chevronLeft" size={28} color={colors.ink} />
    </Pressable>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Back />
        <ThemedText style={styles.title}>{c.title}</ThemedText>
      </View>
      {children}
    </SafeAreaView>
  );
}

function Timetable({ model, ids, now }: { model: Model; ids: { organizationId: string; schoolId: string; academicYearId: string }; now: { date: string; minute: number } }) {
  const { board, words, canEdit, bundle } = model;
  const params = useLocalSearchParams<{ section?: string; teacher?: string; school?: string; pick?: string; review?: string }>();
  const { has } = usePermissions();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  // ── What is open ──
  const inSession = now.date >= bundle.session.startDate && now.date <= bundle.session.endDate;
  const days = useMemo(() => schoolDays(board, board.from), [board]);
  const dates = useMemo(() => weekDates(clampTo(now.date, bundle.session), days), [now.date, bundle.session, days]);
  const todayWd = weekdayOf(now.date);
  const [place0, setPlace] = useState<Place>(() => {
    if (params.section && board.sectionIds.includes(params.section)) return { who: { kind: "section", id: params.section }, view: "day" };
    if (params.teacher && words.teacher(params.teacher)) return { who: { kind: "teacher", id: params.teacher }, view: "day" };
    const mine = words.me && lessonsOfTeacher(board, board.from, words.me).length > 0;
    return { who: !params.school && !params.pick && !params.review && mine ? { kind: "teacher", id: words.me! } : { kind: "school" }, view: "day" };
  });
  const [stack, setStack] = useState<Place[]>([]);
  const { who, view } = place0;
  const [weekday, setWeekday] = useState(() => (days.includes(todayWd) && inSession ? todayWd : days[0]!));

  // A holiday on the school's calendar: the week goes on, the clock doesn't.
  const month = Number(now.date.slice(5, 7));
  const calendar = trpc.attendance.calendar.list.useQuery({ ...ids, month }, { enabled: has("attendance:read") && inSession, staleTime: 10 * 60_000, retry: false });
  const off = useMemo(() => new Map((calendar.data ?? []).filter((d) => d.dayType === "holiday").map((d) => [d.date, d.reason ?? ""])), [calendar.data]);
  const schoolToday = inSession && days.includes(todayWd) && dates.get(todayWd) === now.date && !off.has(now.date);
  const minute = schoolToday ? now.minute : null;

  const shown = dates.get(weekday) ?? board.from;
  // Before today only the week's own dates pass by: the grid running from today on is the one to show.
  const date = shown < board.from ? board.from : shown;
  const dayNow = weekday === todayWd ? minute : null;
  // One day's list is that day as it really is, with whoever covers for someone away.
  const span = [...dates.values()].sort();
  const covers = useCovers(ids, span[0]!, span.at(-1)!).data;
  const dayModel = useMemo(() => ({ ...model, board: boardOn(board, covers ?? [], shown) }), [model, board, covers, shown]);
  const coverFor = useMemo(() => new Map((covers ?? []).filter((x) => x.date === shown).map((x) => [`${keyOf(x.ownerId, weekday, x.period)}|${x.staffId}`, x])), [covers, shown, weekday]);
  const [at, setAt] = useState(() => openAt(board, date, weekday, dayNow));
  const nowAt = useMemo(() => {
    if (minute === null) return null;
    const x = openAt(board, now.date, todayWd, minute);
    const s = x && board.setup.timings.find((t) => t.id === x.shift);
    if (!x || !s) return null;
    const owner = board.owners(now.date).find((o) => board.setup.sectionTimings[board.sections(o)[0]!] === x.shift);
    const slot = owner ? board.slots(owner, todayWd)[x.period] : null;
    return slot && slot.a <= minute && minute < slot.b ? x : null;
  }, [board, minute, now.date, todayWd]);

  // ── Moving about ──
  const scroll = useRef<ScrollView>(null);
  const landed = useRef(false);
  const land = useCallback(
    (y: number) => {
      if (landed.current) return;
      landed.current = true;
      if (y > height * 0.45) scroll.current?.scrollTo({ y: y - height * 0.25, animated: false });
    },
    [height],
  );
  const show = (next: Place) => {
    landed.current = false;
    setPlace(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const goTo: SheetProps["goTo"] = (next, replace = false) => {
    void Haptics.selectionAsync();
    setSheet(null);
    if (!replace) setStack((s) => [...s, place0]);
    show({ who: next, view: next.kind === "teacher" ? "week" : next.kind === "section" && replace ? view : "day" });
  };
  const back = () => {
    if (swapFrom) return setSwapFrom(null);
    const last = stack.at(-1);
    if (!last) return router.canGoBack() ? router.back() : router.replace("/home");
    setStack(stack.slice(0, -1));
    show(last);
  };
  const swipe = useCallback((step: 1 | -1) => {
    void Haptics.selectionAsync();
    landed.current = true;
    setWeekday((d) => nextDay(days, d, step));
  }, [days]);

  // ── The sheet ──
  const ref = useRef<BottomSheetModal>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const isOpen = sheet !== null;
  useEffect(() => {
    if (isOpen) ref.current?.present();
    else ref.current?.dismiss();
  }, [isOpen]);

  // ── Changing things ──
  const [toast, setToast] = useState<{ id: number; text: string; undo: boolean } | null>(null);
  const [pop, setPop] = useState<ReadonlySet<string>>(NONE);
  const toastId = toast?.id;
  useEffect(() => {
    if (toastId === undefined) return;
    const timer = setTimeout(() => {
      setToast(null);
      setPop(NONE);
    }, TOAST_MS);
    return () => clearTimeout(timer);
  }, [toastId]);
  const say = (text: string, undo = false) => {
    AccessibilityInfo.announceForAccessibility(text);
    setToast({ id: Date.now(), text, undo });
  };
  const act = (doc: Doc, message: string, keys: readonly string[]) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    model.apply(doc);
    setSheet(null);
    setPop(new Set(keys));
    say(message, true);
  };

  // ── Swapping ──
  const [swapFrom, setSwapFrom] = useState<string | null>(null);
  const swap = useMemo(() => {
    const l = swapFrom ? board.lesson(swapFrom) : null;
    if (!swapFrom || !l) return null;
    const { ownerId } = parseKey(swapFrom);
    const fits = new Map<string, Fit | "same">();
    for (const d of days) {
      for (const s of board.slots(ownerId, d)) {
        const key = keyOf(ownerId, d, s.period);
        const there = board.lesson(key);
        const same = key !== swapFrom && there && there.subjectId === l.subjectId && there.label === l.label && there.staffId === l.staffId && there.staff2Id === l.staff2Id;
        fits.set(key, same ? "same" : board.fit({ ...l, fromKey: swapFrom }, ownerId, d, s.period));
      }
    }
    const ok = (key: string) => {
      const f = fits.get(key);
      return Boolean(f && f !== "same" && f.ok);
    };
    return { from: swapFrom, lesson: l, fits, ok, count: [...fits.keys()].filter(ok).length };
  }, [board, days, swapFrom]);
  const swapView: SwapView | null = swap ? { from: swap.from, verdict: (key) => (key === swap.from ? "self" : swap.ok(key) ? "fits" : "no") } : null;
  const startSwap = (key: string) => {
    const { ownerId } = parseKey(key);
    setSheet(null);
    setToast(null);
    show({ who: { kind: "section", id: board.sections(ownerId)[0]! }, view: "week" });
    setSwapFrom(key);
  };
  const trySwap = (key: string) => {
    if (!swap || key === swap.from) return setSwapFrom(null);
    const f = swap.fits.get(key);
    const to = parseKey(key);
    const from = parseKey(swap.from);
    if (f === "same") return say(c.sameLesson);
    if (!f) return;
    if (f.ok) {
      const there = board.lesson(key);
      act(place(board, { ...swap.lesson, fromKey: swap.from }, to.ownerId, to.weekday, to.period), c.swapped(words.what(swap.lesson), there ? words.what(there) : c.free.toLowerCase()), [swap.from, key]);
      setSwapFrom(null);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    if (f.why === "shared") return say(c.shared);
    if (f.why === "no_period") return say(c.shorterDay);
    if (f.why === "busy" || f.why === "swap_busy") {
      const where = f.why === "busy" ? to : from;
      say(c.has(words.first(f.busy.staffId), words.classes(f.busy.lesson.sectionIds), c.at(where.weekday, where.period)));
    }
  };

  // Opened from Home, straight to the class without a teacher or to the review. Once.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !canEdit) return;
    asked.current = true;
    const l = params.pick ? board.lesson(params.pick) : null;
    if (l) setSheet(l.staffId ? { is: "period", key: params.pick! } : { is: "teacher", key: params.pick!, all: false });
    else if (params.review) setSheet({ is: "review" });
  }, [board, canEdit, params.pick, params.review]);

  // The phone's own back does what is on screen first: the sheet, the swap, the timetable before this one.
  usePreventRemove(sheet !== null || swapFrom !== null || stack.length > 0, () => (sheet ? setSheet(null) : back()));

  const openKey = (key: string) => {
    if (swap) return trySwap(key);
    setToast(null);
    setPop(NONE);
    setSheet(board.lesson(key) ? { is: "period", key } : { is: "subject", key });
  };
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await model.reload().catch(() => undefined);
    setRefreshing(false);
  };

  // ── Header ──
  const title = who.kind === "school" ? c.school : who.kind === "section" ? words.title([who.id]) : who.id === words.me ? c.mine : words.teacher(who.id);
  const periods = who.kind === "teacher" ? lessonsOfTeacher(board, date, who.id).length : 0;
  const sub =
    who.kind === "section"
      ? words.classTeacher(who.id) ? c.classTeacher(words.classTeacher(who.id)) : bundle.sections.some((s) => s.classTeacherId) ? c.noClassTeacher : null
      : who.kind === "teacher" ? [words.subjectsOf(who.id), c.periodsAWeek(periods)].filter(Boolean).join(", ") : null;
  const reason = off.get(shown);
  const later = canEdit && bundle.upcoming[0] ? formatShortWeekday(bundle.upcoming[0].effectiveFrom) : null;
  const trouble = canEdit && (model.save.state === "conflict" || model.save.state === "refused" || model.save.state === "offline") ? model.save.state : null;
  // Nothing to publish from here until the other person's changes are loaded.
  const waiting = canEdit && !swap && trouble !== "conflict" && trouble !== "refused" && (model.count > 0 || model.first);
  const bottom = insets.bottom + 14;

  const props: SheetProps = { model, date, today: now.date, minute, open: setSheet, close: () => setSheet(null), goTo, act };
  const swapAt = swap ? parseKey(swap.from) : null;
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      {swap && swapAt ? (
        <View style={styles.swap} accessibilityLiveRegion="polite">
          <View style={styles.grow}>
            <ThemedText style={styles.swapTitle}>{c.swapTitle(words.what(swap.lesson), c.at(swapAt.weekday, swapAt.period))}</ThemedText>
            <ThemedText style={styles.swapText}>{c.swapHint(swap.count)}</ThemedText>
          </View>
          <Pressable testID="tt-swap-cancel" accessibilityRole="button" accessibilityLabel={c.cancelSwap} onPress={() => setSwapFrom(null)} style={styles.icon}>
            <AppIcon name="close" size={24} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.header}>
            <Pressable testID="tt-back" accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={styles.back}>
              <AppIcon name="chevronLeft" size={28} color={colors.ink} />
            </Pressable>
            <Pressable testID="tt-who" accessibilityRole="button" accessibilityLabel={c.switcher(title)} onPress={() => setSheet({ is: "who" })} style={({ pressed }) => [styles.who, pressed ? styles.pressed : null]}>
              <ThemedText style={[styles.title, title.length > 13 ? styles.titleSmall : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{title}</ThemedText>
              <AppIcon name="chevronDown" size={24} color={colors.ink} />
            </Pressable>
            {who.kind === "school" ? null : (
              <View style={styles.seg}>
                {(["day", "week"] as const).map((v) => (
                  <Pressable key={v} testID={`tt-view-${v}`} accessibilityRole="tab" accessibilityState={{ selected: view === v }} onPress={() => { void Haptics.selectionAsync(); show({ who, view: v }); }} style={[styles.segItem, view === v ? styles.segOn : null]}>
                    <ThemedText style={[styles.segText, view === v ? styles.segTextOn : null]} maxFontSizeMultiplier={1.2}>{v === "day" ? c.day : c.week}</ThemedText>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
          {sub ? <ThemedText style={styles.sub} numberOfLines={1}>{sub}</ThemedText> : null}
        </>
      )}

      {trouble ? (
        <View style={[styles.trouble, trouble === "offline" ? styles.troubleSoft : null]} accessibilityLiveRegion="polite">
          <AppIcon name={trouble === "offline" ? "offline" : "warning"} size={20} color={trouble === "offline" ? colors.ink : "#FFFFFF"} />
          <ThemedText style={[styles.troubleText, trouble === "offline" ? { color: colors.ink } : null]}>
            {trouble === "offline" ? c.offline : trouble === "conflict" ? c.conflict : (model.save.message ?? c.refused)}
          </ThemedText>
          {trouble === "offline" ? null : (
            <Pressable testID="tt-reload" accessibilityRole="button" onPress={() => void refresh()} style={({ pressed }) => [styles.troubleGo, pressed ? PRESSED : null]}>
              <ThemedText style={styles.troubleGoText}>{c.reload}</ThemedText>
            </Pressable>
          )}
        </View>
      ) : null}

      <ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottom + (waiting || toast ? 92 : 28), flexGrow: 1 }}
        refreshControl={swap ? undefined : <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.accent} />}
      >
        {!swap && (who.kind === "school" || view === "day") ? <DayStrip days={days} dates={dates} today={now.date} value={weekday} onChange={(d) => { landed.current = true; setWeekday(d); }} /> : null}
        {!swap && reason !== undefined && (who.kind === "school" || view === "day") ? (
          <View style={styles.off}><AppIcon name="calendarOff" size={18} color="#3730A3" /><ThemedText style={styles.offText}>{reason ? c.noSchoolReason(reason) : c.noSchool}</ThemedText></View>
        ) : null}
        {!swap && later ? <View style={styles.off}><AppIcon name="calendar" size={18} color="#3730A3" /><ThemedText style={styles.offText}>{c.startsLater(later)}</ThemedText></View> : null}
        {who.kind === "school" && !swap ? (
          <SchoolView
            model={dayModel}
            date={date}
            weekday={weekday}
            now={dayNow}
            at={at}
            onAt={setAt}
            onNow={nowAt ? () => { void Haptics.selectionAsync(); setWeekday(todayWd); setAt(nowAt); } : null}
            onSection={(id) => goTo({ kind: "section", id })}
            onTeacher={(id) => goTo({ kind: "teacher", id })}
            onPick={(key) => { setToast(null); setSheet({ is: "teacher", key, all: false }); }}
          />
        ) : who.kind !== "school" && (view === "week" || swap) ? (
          who.kind === "teacher" && !periods ? <EmptyState icon="clock" title={c.noPeriods} message={c.noPeriodsBody(words.first(who.id))} /> : (
            <WeekGrid model={model} who={who} date={swap ? board.from : date} days={days} today={schoolToday ? todayWd : null} now={minute} pop={pop} swap={swapView} onOpen={openKey} />
          )
        ) : who.kind !== "school" ? (
          <SwipeDays onSwipe={swipe}>
            <View style={{ minHeight: height * 0.6 }}>
              <DayList key={`${who.id}${weekday}`} model={dayModel} covers={coverFor} who={who} date={date} weekday={weekday} now={dayNow} pop={pop} onOpen={openKey} onNowAt={land} />
            </View>
          </SwipeDays>
        ) : null}
      </ScrollView>

      {toast ? (
        <Animated.View key={toast.id} entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)} style={[styles.toast, { bottom }]} accessibilityRole="alert" testID="tt-toast">
          <ThemedText style={styles.toastText}>{toast.text}</ThemedText>
          {toast.undo ? (
            <Pressable testID="tt-undo" accessibilityRole="button" hitSlop={6} onPress={() => { void Haptics.selectionAsync(); model.undo(); setToast(null); setPop(NONE); }} style={styles.toastUndo}>
              <ThemedText style={styles.toastUndoText}>{c.undo}</ThemedText>
            </Pressable>
          ) : null}
          {toast.undo && waiting ? (
            <Pressable testID="tt-toast-review" accessibilityRole="button" onPress={() => { setToast(null); setSheet({ is: "review" }); }} style={({ pressed }) => [styles.toastGo, pressed ? PRESSED : null]}>
              <ThemedText style={styles.toastGoText}>{c.review}</ThemedText>
            </Pressable>
          ) : null}
        </Animated.View>
      ) : waiting ? (
        <Animated.View entering={FadeInDown.duration(240)} style={[styles.bar, { bottom }]} testID="tt-bar">
          <View style={styles.grow}>
            <ThemedText style={styles.barTitle}>{model.first ? c.neverPublished : c.changes(model.count)}</ThemedText>
            <ThemedText style={styles.barText} numberOfLines={1}>{model.first ? c.neverPublishedBody : c.notSeen(model.count)}</ThemedText>
          </View>
          <Pressable testID="tt-review" accessibilityRole="button" onPress={() => { void Haptics.selectionAsync(); setSheet({ is: "review" }); }} style={({ pressed }) => [styles.barGo, pressed ? PRESSED : null]}>
            <ThemedText style={styles.barGoText}>{c.review}</ThemedText>
          </Pressable>
        </Animated.View>
      ) : null}

      <BottomSheetModal ref={ref} enablePanDownToClose onDismiss={() => setSheet(null)} backgroundStyle={{ backgroundColor: colors.surface }} handleIndicatorStyle={{ backgroundColor: colors.grabber }}>
        <SheetScrollView key={sheet?.is ?? "none"} opensAt={0.8} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 22 }}>
          {sheet?.is === "who" ? <WhoSheet {...props} who={who} /> : null}
          {sheet?.is === "period" ? <PeriodSheet {...props} model={canEdit || view === "week" ? model : dayModel} coverDate={view === "day" && shown >= now.date && inSession ? shown : now.date} covers={covers ?? []} sheetKey={sheet.key} onSwap={startSwap} /> : null}
          {sheet?.is === "teacher" ? <TeacherSheet {...props} sheetKey={sheet.key} all={sheet.all} /> : null}
          {sheet?.is === "subject" ? <SubjectSheet {...props} sheetKey={sheet.key} /> : null}
          {sheet?.is === "review" ? <ReviewSheet {...props} ids={ids} /> : null}
          {sheet?.is === "done" ? <DoneSheet date={sheet.date} now={sheet.now} first={sheet.first} close={() => setSheet(null)} /> : null}
        </SheetScrollView>
      </BottomSheetModal>
    </SafeAreaView>
  );
}

const semibold = { fontFamily: fontFamily.semibold };
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1, minWidth: 0 },
  pad: { padding: 16 },
  loading: { gap: 8 },
  pressed: { opacity: 0.6 },
  header: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingRight: 16, paddingLeft: 4 },
  back: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  who: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, marginRight: 8 },
  title: { fontSize: 29, lineHeight: 36, letterSpacing: -0.6, fontFamily: fontFamily.bold, flexShrink: 1 },
  titleSmall: { fontSize: 24, lineHeight: 31 },
  seg: { flexDirection: "row", marginLeft: "auto", backgroundColor: "#E4E7ED", borderRadius: 99, padding: 3 },
  segItem: { height: 38, paddingHorizontal: 13, borderRadius: 99, justifyContent: "center" },
  segOn: { backgroundColor: colors.surface, boxShadow: "0 1px 3px rgba(16, 24, 40, 0.14)" },
  segText: { fontSize: 14, color: colors.muted, ...semibold },
  segTextOn: { color: colors.ink },
  sub: { fontSize: 14, color: colors.muted, paddingHorizontal: 20, paddingLeft: 44 },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  swap: { marginHorizontal: 14, marginTop: 4, borderRadius: 20, backgroundColor: colors.ink, paddingVertical: 14, paddingLeft: 18, paddingRight: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  swapTitle: { color: "#FFFFFF", fontSize: 19, lineHeight: 24, letterSpacing: -0.2, ...semibold },
  swapText: { color: "rgba(255, 255, 255, 0.78)", fontSize: 14, lineHeight: 19 },
  off: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginTop: 8, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 14, backgroundColor: INDIGO_TINT },
  offText: { flex: 1, fontSize: 14, lineHeight: 19, color: "#3730A3", ...semibold },
  trouble: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginTop: 8, borderRadius: 16, padding: 12, backgroundColor: colors.tone.critical.fg },
  troubleSoft: { backgroundColor: colors.surface },
  troubleText: { flex: 1, fontSize: 14, lineHeight: 19, color: "#FFFFFF" },
  troubleGo: { height: 40, borderRadius: 99, paddingHorizontal: 14, justifyContent: "center", backgroundColor: "#FFFFFF" },
  troubleGoText: { fontSize: 14, color: colors.tone.critical.fg, ...semibold },
  bar: { position: "absolute", left: 16, right: 16, minHeight: 62, borderRadius: 20, backgroundColor: BLUE, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 18, paddingRight: 9, paddingVertical: 8 },
  barTitle: { color: "#FFFFFF", fontSize: 16, lineHeight: 20, ...semibold },
  barText: { color: "rgba(255, 255, 255, 0.9)", fontSize: 13, lineHeight: 17 },
  barGo: { height: 44, borderRadius: 99, paddingHorizontal: 18, justifyContent: "center", backgroundColor: "#FFFFFF" },
  barGoText: { color: BLUE, fontSize: 15, ...semibold },
  toast: { position: "absolute", left: 16, right: 16, minHeight: 62, borderRadius: 20, backgroundColor: colors.ink, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 18, paddingRight: 9, paddingVertical: 9 },
  toastText: { flex: 1, color: "#FFFFFF", fontSize: 14, lineHeight: 19 },
  toastUndo: { height: 44, paddingHorizontal: 10, justifyContent: "center" },
  toastUndoText: { color: "#7FE0AE", fontSize: 15, ...semibold },
  toastGo: { height: 44, borderRadius: 99, paddingHorizontal: 16, justifyContent: "center", backgroundColor: "#FFFFFF" },
  toastGoText: { color: colors.ink, fontSize: 15, ...semibold },
});
