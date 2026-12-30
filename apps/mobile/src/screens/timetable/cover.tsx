import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { addDays } from "@repo/contracts/timetable";

import { AppIcon } from "../../components/app-icon";
import { BottomSheetModal } from "../../components/bottom-sheet";
import { DateField } from "../../components/date-field";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { SheetScrollView } from "../../components/sheet-scroll-view";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { errorMessage } from "../../lib/errors";
import { formatShortWeekday } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily } from "../../theme/tokens";
import { StaffAvatar } from "../staff/staff-photo";
import { AddAwaySheet, PickSheet } from "./cover-sheets";
import { useCoverRefresh } from "./covers";
import { clock } from "./logic";
import { timetableCopy } from "./timetable-copy";
import { PRESSED, RED, RED_TINT } from "./tones";
import { useNow } from "./use-now";
import { shortSection } from "./words";

const c = timetableCopy.cover;
export type CoverDayData = inferRouterOutputs<AppRouter>["timetable"]["coverDay"];
export type AwayPerson = CoverDayData["people"][number];
export type AwayLesson = AwayPerson["lessons"][number];
type Item = { ownerId: string; period: number; awayId: string; staffId: string | null };
type Sheet = { is: "pick"; awayId: string; ownerId: string; period: number } | { is: "add" };

/** "7 B" from "Class 7 B". */
export const shortWhere = (where: string) => shortSection(where, "");
export const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * ONE-DAY COVER (ADR-109): who is away on a day, and who takes each of their
 * periods. The timetable doesn't change; tomorrow it is as it was.
 */
export function CoverScreen() {
  const { has } = usePermissions();
  const { organizationId, schoolId, academicYear } = useActiveContext();
  if (!has("timetable:update")) return <Frame><EmptyState icon="lock" title={c.title} message={c.noAccess} /></Frame>;
  if (!organizationId || !schoolId || !academicYear) return <Frame><Loading /></Frame>;
  return <Cover key={`${schoolId}${academicYear.id}`} ids={{ organizationId, schoolId, academicYearId: academicYear.id }} session={academicYear} />;
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable testID="cover-back" accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))} style={styles.back}>
          <AppIcon name="chevronLeft" size={28} color={colors.ink} />
        </Pressable>
        <ThemedText style={styles.title} accessibilityRole="header">{c.title}</ThemedText>
      </View>
      {children}
    </SafeAreaView>
  );
}

const Loading = () => (
  <View style={styles.loading} testID="cover-loading">
    <Skeleton height={120} />
    <Skeleton height={240} />
  </View>
);

function Cover({ ids, session }: { ids: { organizationId: string; schoolId: string; academicYearId: string }; session: { startDate: string; endDate: string } }) {
  const params = useLocalSearchParams<{ date?: string; away?: string }>();
  const now = useNow();
  const insets = useSafeAreaInsets();
  const tomorrow = addDays(now.date, 1);
  const [date, setDate] = useState(() => (params.date && params.date >= now.date ? params.date : now.date));
  const [custom, setCustom] = useState(() => date !== now.date && date !== tomorrow);
  /** Said to be away here, day by day; nothing is saved until a period is given. */
  const [said, setSaid] = useState<Record<string, string[]>>(() => (params.away ? { [date]: [params.away] } : {}));
  const alsoAway = said[date] ?? [];

  const day = trpc.timetable.coverDay.useQuery({ ...ids, date, alsoAway }, { staleTime: 15_000, retry: false, refetchOnWindowFocus: true, placeholderData: (old) => (old?.date === date ? old : undefined) });
  const save = trpc.timetable.setCovers.useMutation({ retry: false });
  const refresh = useCoverRefresh();
  const [problem, setProblem] = useState<string | null>(null);

  const data = day.data;
  // Today's periods that have ended need nobody any more.
  const isOver = (l: AwayLesson) => date === now.date && l.b <= now.minute;
  const rows = useMemo(() => (data?.people ?? []).flatMap((p) => p.lessons.map((l) => ({ p, l }))), [data]);
  const open = rows.filter(({ l }) => !l.cover && !l.withName && !isOver(l));
  const fillable = open.filter(({ l }) => l.suggest);
  const nameOf = (id: string) => data?.teachers.find((t) => t.staffId === id)?.name ?? "";

  const put = async (items: Item[]) => {
    setProblem(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await save.mutateAsync({ ...ids, date, items });
    } catch (cause) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setProblem(errorMessage(cause));
    }
    await refresh();
  };

  // ── The sheet ──
  const ref = useRef<BottomSheetModal>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const isOpen = sheet !== null;
  useEffect(() => {
    if (isOpen) ref.current?.present();
    else ref.current?.dismiss();
  }, [isOpen]);
  usePreventRemove(isOpen, () => setSheet(null));
  const picking = sheet?.is === "pick" ? rows.find(({ p, l }) => p.staffId === sheet.awayId && l.ownerId === sheet.ownerId && l.period === sheet.period) : undefined;

  const say = (staffId: string) => setSaid((all) => ({ ...all, [date]: [...new Set([...(all[date] ?? []), staffId])] }));
  const notAway = async (p: AwayPerson) => {
    const given = p.lessons.filter((l) => l.cover);
    setSaid((all) => ({ ...all, [date]: (all[date] ?? []).filter((id) => id !== p.staffId) }));
    if (given.length) await put(given.map((l) => ({ ownerId: l.ownerId, period: l.period, awayId: p.staffId, staffId: null })));
  };
  const toDate = (next: string, pick = false) => {
    void Haptics.selectionAsync();
    setProblem(null);
    setCustom(pick);
    setDate(next);
  };

  const busy = save.isPending;
  return (
    <Frame>
      <View style={styles.dates} accessibilityRole="tablist">
        {[
          { key: "today", label: timetableCopy.today, on: !custom && date === now.date, go: () => toDate(now.date) },
          { key: "tomorrow", label: timetableCopy.tomorrow, on: !custom && date === tomorrow, go: () => toDate(tomorrow) },
          { key: "pick", label: timetableCopy.pickDate, on: custom, go: () => toDate(date, true) },
        ].map((d) => (
          <Pressable key={d.key} testID={`cover-${d.key}`} accessibilityRole="tab" accessibilityState={{ selected: d.on }} onPress={d.go} style={[styles.date, d.on ? styles.dateOn : null]}>
            <ThemedText style={[styles.dateText, d.on ? styles.dateTextOn : null]} maxFontSizeMultiplier={1.3}>{d.label}</ThemedText>
          </Pressable>
        ))}
      </View>
      {custom ? (
        <View style={styles.dateBox}>
          <DateField label={timetableCopy.pickDate} value={date} onChange={(next) => toDate(next, true)} minimumDate={now.date > session.startDate ? now.date : session.startDate} maximumDate={session.endDate} testID="cover-date" />
        </View>
      ) : null}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 28 }]}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void day.refetch()} tintColor={colors.accent} />}
      >
        {day.error && !data ? (
          <ErrorCard cause={day.error} onRetry={() => void day.refetch()} testID="cover-error" />
        ) : !data ? (
          <Loading />
        ) : data.closed ? (
          <EmptyState icon="calendarOff" title={c.closed(data.closed.reason)} />
        ) : !data.published ? (
          <EmptyState icon="clock" title={c.noTimetable} message={c.noTimetableBody} />
        ) : (
          <>
            {data.people.length ? (
              <View style={[styles.card, styles.summary]} testID="cover-summary">
                <ThemedText style={[styles.big, { color: open.length ? RED : colors.accentDeep }]}>{open.length ? c.need(open.length) : c.allSet}</ThemedText>
                <ThemedText style={styles.quiet}>{c.away(data.people.map((p) => p.name))}</ThemedText>
                {fillable.length ? (
                  <>
                    <Pressable
                      testID="cover-fill"
                      accessibilityRole="button"
                      accessibilityState={{ busy }}
                      disabled={busy}
                      onPress={() => void put(fillable.map(({ p, l }) => ({ ownerId: l.ownerId, period: l.period, awayId: p.staffId, staffId: l.suggest })))}
                      style={({ pressed }) => [styles.cta, pressed ? PRESSED : null]}
                    >
                      {busy ? <ActivityIndicator color="#FFFFFF" /> : (
                        <ThemedText style={styles.ctaText} numberOfLines={1}>
                          {fillable.length === 1 ? c.fillOne(nameOf(fillable[0]!.l.suggest!)) : fillable.length === open.length ? c.fill(open.length) : c.fillSome(fillable.length)}
                        </ThemedText>
                      )}
                    </Pressable>
                    {fillable.length > 1 ? <ThemedText style={styles.hint}>{c.fillHint}</ThemedText> : null}
                  </>
                ) : null}
                {rows.some(({ l }) => l.cover) ? <ThemedText style={styles.hint}>{c.told}</ThemedText> : null}
              </View>
            ) : (
              <EmptyState icon="person" title={c.nobody} message={data.seesAway ? c.nobodyBody : c.cantSee} />
            )}
            {problem ? <ThemedText style={styles.problem} accessibilityRole="alert">{problem}</ThemedText> : null}

            {data.people.map((p) => (
              <View key={p.staffId} style={styles.card} testID={`cover-away-${p.staffId}`}>
                <View style={styles.person}>
                  <StaffAvatar name={p.name} />
                  <View style={styles.grow}>
                    <ThemedText style={styles.name} numberOfLines={1}>{p.name}</ThemedText>
                    <ThemedText style={styles.quiet}>{[c[p.why], p.part === "day" ? null : c[p.part]].filter(Boolean).join(", ")}</ThemedText>
                  </View>
                  {p.why === "picked" ? (
                    <Pressable testID={`cover-not-away-${p.staffId}`} accessibilityRole="button" hitSlop={6} disabled={busy} onPress={() => void notAway(p)} style={styles.textGo}>
                      <ThemedText style={styles.textGoText}>{c.notAway}</ThemedText>
                    </Pressable>
                  ) : null}
                </View>
                {p.lessons.length ? null : <ThemedText style={[styles.quiet, styles.none]}>{c.noneToTeach}</ThemedText>}
                {p.lessons.map((l) => {
                  const over = isOver(l);
                  const needs = !l.cover && !l.withName && !over;
                  return (
                    <Fragment key={`${l.ownerId}${l.period}`}>
                      <Pressable
                        testID={`cover-${l.ownerId}-${l.period}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${l.where}, ${c.where(l.what, l.period, clock(l.a))}. ${l.cover ? l.cover.name : l.withName ? c.withName(l.withName) : over ? c.over : timetableCopy.noTeacher}`}
                        disabled={busy || over}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setProblem(null);
                          setSheet({ is: "pick", awayId: p.staffId, ownerId: l.ownerId, period: l.period });
                        }}
                        style={({ pressed }) => [styles.lesson, over ? styles.past : null, pressed ? styles.pressed : null]}
                      >
                        <View style={styles.time}>
                          <ThemedText style={styles.timeA}>{clock(l.a)}</ThemedText>
                          <ThemedText style={styles.timeB}>P{l.period + 1}</ThemedText>
                        </View>
                        <View style={styles.what}>
                          <ThemedText style={styles.cls} numberOfLines={1}>{shortWhere(l.where)}</ThemedText>
                          <ThemedText style={styles.quiet} numberOfLines={1}>{l.what}</ThemedText>
                        </View>
                        {l.cover ? (
                          <View style={[styles.pill, styles.pillDone]}>
                            <AppIcon name="check" size={16} color={colors.accentDeep} />
                            <ThemedText style={[styles.pillText, { color: colors.accentDeep }]} numberOfLines={1}>{l.cover.name}</ThemedText>
                          </View>
                        ) : needs ? (
                          <View style={[styles.pill, styles.pillNeed]}><ThemedText style={[styles.pillText, { color: RED }]}>{c.pick}</ThemedText></View>
                        ) : (
                          <ThemedText style={[styles.quiet, styles.right]} numberOfLines={1}>{l.withName ? c.withName(firstOf(l.withName)) : c.over}</ThemedText>
                        )}
                      </Pressable>
                    </Fragment>
                  );
                })}
              </View>
            ))}

            <Pressable testID="cover-add" accessibilityRole="button" onPress={() => setSheet({ is: "add" })} style={({ pressed }) => [styles.add, pressed ? PRESSED : null]}>
              <AppIcon name="add" size={20} color={colors.ink} />
              <ThemedText style={styles.addText}>{c.addAway}</ThemedText>
            </Pressable>
          </>
        )}
      </ScrollView>

      <BottomSheetModal ref={ref} enablePanDownToClose onDismiss={() => setSheet(null)} backgroundStyle={{ backgroundColor: colors.surface }} handleIndicatorStyle={{ backgroundColor: colors.grabber }}>
        <SheetScrollView key={sheet?.is ?? "none"} opensAt={0.8} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 22 }}>
          {picking && data ? (
            <PickSheet
              person={picking.p}
              lesson={picking.l}
              teachers={data.teachers}
              onClose={() => setSheet(null)}
              onPick={(staffId) => {
                setSheet(null);
                void put([{ ownerId: picking.l.ownerId, period: picking.l.period, awayId: picking.p.staffId, staffId }]);
              }}
            />
          ) : null}
          {sheet?.is === "add" && data ? (
            <AddAwaySheet
              day={date === now.date ? timetableCopy.today.toLowerCase() : formatShortWeekday(date)}
              teachers={data.teachers.filter((t) => !data.people.some((p) => p.staffId === t.staffId))}
              onClose={() => setSheet(null)}
              onAdd={(staffId) => {
                setSheet(null);
                say(staffId);
              }}
            />
          ) : null}
        </SheetScrollView>
      </BottomSheetModal>
    </Frame>
  );
}

const semibold = { fontFamily: fontFamily.semibold };
const tabular = { fontVariant: ["tabular-nums" as const] };
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1, minWidth: 0 },
  loading: { gap: 12, paddingTop: 4 },
  header: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingRight: 16, paddingLeft: 4 },
  back: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 29, lineHeight: 36, letterSpacing: -0.6, fontFamily: fontFamily.bold },
  dates: { flexDirection: "row", marginHorizontal: 16, marginTop: 4, backgroundColor: "#E4E7ED", borderRadius: 99, padding: 3 },
  date: { flex: 1, height: 40, borderRadius: 99, alignItems: "center", justifyContent: "center" },
  dateOn: { backgroundColor: colors.surface },
  dateText: { fontSize: 14, color: colors.muted, ...semibold },
  dateTextOn: { color: colors.ink },
  dateBox: { marginHorizontal: 16, marginTop: 12 },
  page: { padding: 16, gap: 12, flexGrow: 1 },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, borderRadius: 20, paddingVertical: 6, overflow: "hidden" },
  summary: { paddingHorizontal: 18, paddingVertical: 16 },
  big: { fontSize: 22, lineHeight: 28, letterSpacing: -0.4, fontFamily: fontFamily.bold },
  quiet: { fontSize: 14, lineHeight: 19, color: colors.muted },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted, marginTop: 10 },
  problem: { fontSize: 14, lineHeight: 20, color: RED, backgroundColor: RED_TINT, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, overflow: "hidden" },
  cta: { marginTop: 14, height: 52, borderRadius: 99, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  ctaText: { color: "#FFFFFF", fontSize: 16, ...semibold },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  name: { fontSize: 17, lineHeight: 22, letterSpacing: -0.2, ...semibold },
  textGo: { minHeight: 44, justifyContent: "center" },
  textGoText: { fontSize: 14, color: colors.muted, ...semibold },
  none: { paddingHorizontal: 16, paddingBottom: 12 },
  lesson: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 9, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(16, 24, 40, 0.14)" },
  pressed: { backgroundColor: colors.canvas },
  past: { opacity: 0.5 },
  time: { width: 46 },
  timeA: { fontSize: 15, lineHeight: 20, ...semibold, ...tabular },
  timeB: { fontSize: 13, lineHeight: 17, color: colors.muted },
  what: { flex: 1, minWidth: 64 },
  cls: { fontSize: 16, lineHeight: 21, letterSpacing: -0.2, ...semibold },
  right: { flexShrink: 1, textAlign: "right" },
  pill: { flexShrink: 1, maxWidth: "52%", height: 40, borderRadius: 99, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14 },
  pillDone: { backgroundColor: colors.accentTint },
  pillNeed: { backgroundColor: RED_TINT, paddingHorizontal: 20 },
  pillText: { fontSize: 14, flexShrink: 1, ...semibold },
  add: { minHeight: 56, borderRadius: 20, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.1)", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  addText: { fontSize: 15, ...semibold },
});
