import { useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import type { Href } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { Card } from "../../components/card";
import { ErrorCard } from "../../components/error-card";
import { SectionLabel } from "../../components/section-label";
import { SegmentBar } from "../../components/segment-bar";
import { Skeleton } from "../../components/skeleton";
import { useTabBarSpace } from "../../components/tab-bar";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { localDateToIso } from "../../lib/format";
import { dueLine, sectionLabel, shortDay, timeLeft, type HomeworkSummary } from "../../lib/homework";
import { KindTile } from "./ui";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { gutter, radius, spacing } from "../../theme/tokens";
import { GivenToast } from "./given-toast";
import { showGivenToast, useGivenToast } from "./toast-store";

const text = copy.homework.home3;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];


type Job = { key: string; badge: string; warm: boolean; title: string; meta: string; action: string; go: () => void };
type View_ = "mine" | "all";

const open = (pathname: string, params: Record<string, string>) =>
  router.push({ pathname, params } as unknown as Href);

function addDays(iso: string, n: number): string {
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  d.setDate(d.getDate() + n);
  return localDateToIso(d);
}

/**
 * The Homework tab's Home (v3, owner-approved 2026-11-09): what needs me now,
 * this week, my classes. One read (`homework.home`) plus the caller's classes
 * (`homework.pairs`); no long feed of cards.
 *
 * Anyone who teaches opens to their own classes. A class teacher can switch to
 * their class, and a principal or admin to the whole school (ADR-129).
 */
export function HomeworkScreen() {
  const { organizationId, schoolId, academicYear, currentYear, yearPending } = useActiveContext();
  const viewingPast = Boolean(academicYear && academicYear.id !== currentYear?.id);
  const { has } = usePermissions();
  const canGive = has("homework:create");
  const tabSpace = useTabBarSpace();
  const toast = useGivenToast();
  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };

  // Unset until they switch: the server opens a teacher to their own work.
  const [asked, setAsked] = useState<View_ | null>(null);
  const home = trpc.homework.home.useQuery(
    { ...scope, ...(asked ? { view: asked } : {}) },
    { enabled: Boolean(organizationId), staleTime: 30_000, placeholderData: (before) => before },
  );
  const view: View_ = asked ?? home.data?.view ?? "mine";
  const canSwitch = Boolean(home.data?.teaches && home.data.wide !== "none");
  const wholeSchool = view === "all" && home.data?.wide === "school";
  // "My classes" follow the viewed session (ADR-066); the day strip and to-dos stay date-based.
  const pairs = trpc.homework.pairs.useQuery(
    { ...scope, for: "read", view, ...(academicYear ? { academicYearId: academicYear.id } : {}) },
    { enabled: Boolean(organizationId && home.data), staleTime: 60_000 },
  );
  const data = home.data;

  const today = localDateToIso(new Date());
  // The strip pages by week: 0 is this week. The server sends a count per day
  // and one day's homework (Home's own read holds today's); another day or
  // week loads that day only, so a big school's week never has to come at once.
  const [weekOffset, setWeekOffset] = useState(0);
  const shownWeek = data ? addDays(data.weekStart, weekOffset * 7) : null;
  const weekDays = useMemo(
    () => (shownWeek ? Array.from({ length: 6 }, (_, i) => addDays(shownWeek, i)) : []),
    [shownWeek],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const swipeFrom = useRef<number | null>(null);
  const moveWeek = (by: number) => {
    setWeekOffset((w) => w + by);
    setPicked(null);
  };
  const [showDrafts, setShowDrafts] = useState(false);
  const [showJobs, setShowJobs] = useState(false);
  const [openClass, setOpenClass] = useState<string | null>(null);
  // "Out" means due after the moment the screen opened (the tab remounts often enough).
  const [openedAt] = useState(() => Date.now());
  const day =
    picked && weekDays.includes(picked)
      ? picked
      : weekOffset === 0 && data
        ? data.day
        : weekDays.includes(today)
          ? today
          : (weekDays[0] ?? today);
  const fromHome = Boolean(data && weekOffset === 0 && day === data.day);
  const strip = trpc.homework.week.useQuery(
    { ...scope, view, from: shownWeek ?? "2000-01-03", day },
    { enabled: Boolean(organizationId && shownWeek && !fromHome), staleTime: 60_000 },
  );
  const dayCounts = useMemo(() => {
    const source = fromHome || (weekOffset === 0 && !strip.data) ? data?.weekDays : strip.data?.weekDays;
    return new Map((source ?? []).map((d) => [d.day, d.count]));
  }, [fromHome, weekOffset, strip.data, data]);

  const jobs: Job[] = useMemo(() => {
    if (!data) return [];
    const out: Job[] = data.questions.map((q) => ({
      key: `questions:${q.homework.id}`,
      badge: q.homework.sections.length
        ? sectionLabel(q.homework.sections[0]!.className, q.homework.sections[0]!.sectionName)
        : "",
      warm: true,
      title: q.homework.title,
      meta: text.questionMeta(q.homework.subjectName, q.count),
      action: text.answer,
      go: () => open("/homework/comments", { id: q.homework.id }),
    }));
    const checks: Job[] = data.toCheck.map((t) => {
      const sent = t.homework.comesBack === "sent";
      return {
        key: `${t.homework.id}:${t.sectionId}`,
        badge: sectionLabel(t.className, t.sectionName),
        warm: sent,
        title: t.homework.title,
        meta: sent
          ? text.reviewMeta(t.homework.subjectName, t.toCheck)
          : text.checkMeta(t.homework.subjectName, dueLine(t.homework.dueAt).toLowerCase()),
        action: sent ? text.review : text.check,
        go: () =>
          open(sent ? "/homework/review" : "/homework/check", {
            id: t.homework.id,
            sectionId: t.sectionId,
            subjectId: t.homework.subjectId,
          }),
      };
    });
    out.push(...checks);
    for (const q of data.quizzes) {
      if (q.answersToMark <= 0) continue;
      const sec = q.sections.find((s) => s.submitted > 0) ?? q.sections[0];
      if (!sec) continue;
      out.push({
        key: `quiz:${q.id}`,
        badge: sectionLabel(sec.className, sec.sectionName),
        warm: false,
        title: q.title,
        meta: text.markMeta(q.answersToMark),
        action: text.mark,
        go: () => open("/homework/quiz", { id: q.id, sectionId: sec.sectionId, subjectId: q.subjectId }),
      });
    }
    return out;
  }, [data]);

  const nextBack = useMemo(() => {
    const future = (data?.outNow ?? []).filter((h) => h.comesBack === "brought" || h.comesBack === "sent");
    return [...future].sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0] ?? null;
  }, [data]);

  const classes = useMemo(() => {
    const seen = new Set<string>();
    const live = [...(data?.dayItems ?? []), ...(data?.outNow ?? [])].filter((h) =>
      seen.has(h.id) ? false : (seen.add(h.id), true),
    );
    return (pairs.data ?? []).flatMap((subject) =>
      subject.sections.map((sec) => {
        const mine = live.filter(
          (h) => h.subjectId === subject.subjectId && h.sections.some((s) => s.sectionId === sec.sectionId),
        );
        const out = mine.filter((h) => h.status === "published" && new Date(h.dueAt).getTime() > openedAt).length;
        const toCheck = (data?.toCheck ?? [])
          .filter((t) => t.sectionId === sec.sectionId && t.homework.subjectId === subject.subjectId)
          .reduce((n, t) => n + t.toCheck, 0);
        const toMark = (data?.quizzes ?? [])
          .filter((q) => q.subjectId === subject.subjectId && q.sections.some((s) => s.sectionId === sec.sectionId))
          .reduce((n, q) => n + q.answersToMark, 0);
        let back = 0;
        let total = 0;
        for (const h of mine) {
          if (h.comesBack === "none") continue;
          const s = h.sections.find((x) => x.sectionId === sec.sectionId);
          if (!s) continue;
          total += s.total;
          back += s.submitted + s.checked + s.redo;
        }
        return {
          key: `${subject.subjectId}:${sec.sectionId}`,
          back,
          total,
          subjectId: subject.subjectId,
          sectionId: sec.sectionId,
          label: sectionLabel(sec.className, sec.sectionName),
          subject: subject.subjectName,
          out,
          toCheck,
          toMark,
          pct: total ? back / total : 0,
        };
      }),
    );
  }, [pairs.data, data, openedAt]);

  // A whole school is far too many cards: one line per class, opened for its subjects.
  const byClass = useMemo(() => {
    const groups = new Map<string, { sectionId: string; label: string; out: number; toCheck: number; subjects: typeof classes }>();
    for (const c of classes) {
      const g = groups.get(c.sectionId) ?? { sectionId: c.sectionId, label: c.label, out: 0, toCheck: 0, subjects: [] };
      g.out += c.out;
      g.toCheck += c.toCheck + c.toMark;
      g.subjects.push(c);
      groups.set(c.sectionId, g);
    }
    return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [classes]);

  const dayList: HomeworkSummary[] = (fromHome ? data?.dayItems : strip.data?.dayItems) ?? [];
  const weekLabel =
    weekDays.length === 6
      ? text.weekRange(
          `${MONTHS[Number(weekDays[0]!.slice(5, 7)) - 1]} ${Number(weekDays[0]!.slice(8, 10))}`,
          `${MONTHS[Number(weekDays[5]!.slice(5, 7)) - 1]} ${Number(weekDays[5]!.slice(8, 10))}`,
        )
      : "";

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: tabSpace + 84 }]}
        refreshControl={
          <RefreshControl
            refreshing={home.isRefetching}
            onRefresh={() => {
              void home.refetch();
              void pairs.refetch();
            }}
          />
        }
      >
        <View style={styles.titleRow}>
          <ThemedText variant="title" style={styles.grow}>
            {copy.homework.title}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={() => open("/homework/all", { view })}
            hitSlop={8}
            style={styles.link}
            testID="homework-all"
          >
            <ThemedText variant="bodyStrong" color={colors.accentDeep}>
              {copy.homework.all.open}
            </ThemedText>
            <AppIcon name="chevronRight" size={16} color={colors.accentDeep} />
          </Pressable>
        </View>

        {canSwitch ? (
          <View style={styles.switch}>
            <SegmentBar<View_>
              label={text.viewLabel}
              value={view}
              options={[
                { value: "mine", label: text.viewMine, testID: "homework-view-mine" },
                { value: "all", label: home.data?.wide === "school" ? text.viewSchool : text.viewClass, testID: "homework-view-all" },
              ]}
              onChange={(v) => {
                setAsked(v);
                setShowJobs(false);
                setOpenClass(null);
              }}
            />
          </View>
        ) : null}

        {!academicYear && !yearPending ? (
          <EmptyState icon="calendarOff" title={copy.homework.home.noYearTitle} message={copy.homework.home.noYearBody} />
        ) : home.isPending ? (
          <View style={styles.stack}>
            <Skeleton height={190} />
            <Skeleton height={76} />
            <Skeleton height={120} />
          </View>
        ) : home.isError ? (
          <ErrorCard cause={home.error} onRetry={() => void home.refetch()} testID="homework-error" />
        ) : data ? (
          <>
            {viewingPast ? (
              <Card testID="homework-past-session">
                <ThemedText variant="bodyStrong">{text.pastTitle(academicYear?.name ?? "")}</ThemedText>
                <ThemedText variant="meta" style={styles.pastBody}>
                  {text.pastBody}
                </ThemedText>
              </Card>
            ) : null}
            {viewingPast ? null : (
            <>
            {jobs.length ? (
              <View style={styles.now} testID="homework-now">
                <View style={styles.nowTop}>
                  <ThemedText variant="sectionLabel" color="rgba(255,255,255,0.7)">
                    {wholeSchool ? text.waitingSchool : text.needsYou}
                  </ThemedText>
                  <View style={styles.nowCount}>
                    <ThemedText variant="bodyStrong" color={colors.onAccent}>
                      {String(jobs.length)}
                    </ThemedText>
                  </View>
                </View>
                {(showJobs ? jobs : jobs.slice(0, 3)).map((j) => (
                  <Pressable
                    key={j.key}
                    accessibilityRole="button"
                    onPress={j.go}
                    style={({ pressed }) => [styles.nowRow, pressed ? styles.pressed : null]}
                    testID={`homework-job-${j.key}`}
                  >
                    <View style={[styles.nowBadge, j.warm ? styles.nowBadgeWarm : null]}>
                      <ThemedText variant="bodyStrong" color={colors.onAccent} numberOfLines={1}>
                        {j.badge}
                      </ThemedText>
                    </View>
                    <View style={styles.grow}>
                      <ThemedText variant="bodyStrong" color={colors.onAccent} numberOfLines={1}>
                        {j.title}
                      </ThemedText>
                      <ThemedText variant="caption" color="rgba(255,255,255,0.65)" numberOfLines={1}>
                        {j.meta}
                      </ThemedText>
                    </View>
                    <View style={styles.nowAction}>
                      <ThemedText variant="bodyStrong" color={colors.ink}>
                        {j.action}
                      </ThemedText>
                    </View>
                  </Pressable>
                ))}
                {jobs.length > 3 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showJobs }}
                    onPress={() => setShowJobs((v) => !v)}
                    style={styles.nowMore}
                    testID="homework-jobs-more"
                  >
                    <ThemedText variant="caption" color="rgba(255,255,255,0.7)" numberOfLines={1} style={styles.grow}>
                      {showJobs ? text.fewer : text.more(jobs.length - 3, `${jobs[3]!.badge} ${jobs[3]!.title}`)}
                    </ThemedText>
                    <AppIcon name={showJobs ? "chevronUp" : "chevronDown"} size={16} color="rgba(255,255,255,0.7)" />
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={styles.calm} testID="homework-all-checked">
                <View style={styles.calmTick}>
                  <AppIcon name="check" size={18} color={colors.onAccent} />
                </View>
                <View style={styles.grow}>
                  <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                    {text.calmTitle}
                  </ThemedText>
                  <ThemedText variant="meta">
                    {nextBack && !wholeSchool
                      ? text.calmNext(
                          `${nextBack.sections.map((s) => sectionLabel(s.className, s.sectionName)).join(", ")} ${nextBack.title}`,
                          dueLine(nextBack.dueAt).replace(/^Due /, "").toLowerCase(),
                        )
                      : wholeSchool
                        ? text.calmSchool
                        : text.calmNone}
                  </ThemedText>
                </View>
              </View>
            )}

            <View style={styles.sectionHead}>
              <SectionLabel>{weekOffset === 0 ? text.thisWeek : weekOffset === 1 ? text.nextWeek : weekOffset === -1 ? text.lastWeek : weekLabel}</SectionLabel>
              <View style={styles.weekNav}>
                {weekOffset !== 0 ? (
                  <Pressable accessibilityRole="button" onPress={() => moveWeek(-weekOffset)} hitSlop={8} style={styles.todayChip} testID="homework-week-today">
                    <ThemedText variant="chip" color={colors.accentDeep}>
                      {text.today}
                    </ThemedText>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" accessibilityLabel={text.prevWeek} onPress={() => moveWeek(-1)} hitSlop={8} style={styles.weekArrow} testID="homework-week-prev">
                  <AppIcon name="chevronLeft" size={18} color={colors.ink} />
                </Pressable>
                <ThemedText variant="meta" style={styles.weekLabel}>
                  {weekLabel}
                </ThemedText>
                <Pressable accessibilityRole="button" accessibilityLabel={text.nextWeekA11y} onPress={() => moveWeek(1)} hitSlop={8} style={styles.weekArrow} testID="homework-week-next">
                  <AppIcon name="chevronRight" size={18} color={colors.ink} />
                </Pressable>
              </View>
            </View>
            <View
              style={styles.week}
              onTouchStart={(e) => {
                swipeFrom.current = e.nativeEvent.pageX;
              }}
              onTouchEnd={(e) => {
                const from = swipeFrom.current;
                swipeFrom.current = null;
                if (from === null) return;
                const dx = e.nativeEvent.pageX - from;
                if (Math.abs(dx) > 60) moveWeek(dx < 0 ? 1 : -1);
              }}
            >
              {weekDays.map((d) => {
                const on = d === day;
                const n = dayCounts.get(d) ?? 0;
                return (
                  <Pressable
                    key={d}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={text.dayA11y(shortDay(d), n)}
                    onPress={() => setPicked(d)}
                    style={[styles.day, on ? styles.dayOn : null, d === today && !on ? styles.dayToday : null]}
                    testID={`homework-day-${d}`}
                  >
                    <ThemedText variant="caption" color={on ? "rgba(255,255,255,0.7)" : colors.muted}>
                      {shortDay(d)}
                    </ThemedText>
                    <ThemedText variant="bodyStrong" color={on ? colors.onAccent : colors.ink} style={styles.dayNum}>
                      {String(Number(d.slice(8, 10)))}
                    </ThemedText>
                    <View style={styles.dots}>
                      {Array.from({ length: Math.min(n, 4) }, (_, i) => (
                        <View key={i} style={[styles.dot, { backgroundColor: on ? colors.onAccent : colors.accent }]} />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.list}>
              {!fromHome && strip.isPending ? (
                <Skeleton height={56} />
              ) : dayList.length === 0 ? (
                <ThemedText variant="meta" style={styles.empty}>
                  {text.nothingThisDay}
                </ThemedText>
              ) : (
                dayList.map((h, i) => <DayRow key={h.id} hw={h} first={i === 0} />)
              )}
            </View>
            </>
            )}

            <SectionLabel style={styles.label}>
              {view === "mine" ? text.myClasses : data.wide === "class" ? text.viewClass : text.classes}
            </SectionLabel>
            {pairs.isPending ? (
              <Skeleton height={90} />
            ) : classes.length === 0 ? (
              <ThemedText variant="meta">{text.noClassesBody}</ThemedText>
            ) : wholeSchool ? (
              <View style={styles.list}>
                {byClass.map((g, i) => {
                  const on = openClass === g.sectionId;
                  return (
                    <View key={g.sectionId} style={i > 0 ? styles.divider : null}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: on }}
                        onPress={() => setOpenClass(on ? null : g.sectionId)}
                        style={({ pressed }) => [styles.schoolRow, pressed ? styles.pressed : null]}
                        testID={`homework-school-${g.sectionId}`}
                      >
                        <ThemedText variant="bodyStrong" style={styles.schoolLabel}>
                          {g.label}
                        </ThemedText>
                        <ThemedText variant="meta" numberOfLines={1} style={styles.grow}>
                          {text.classOut(g.out)}
                        </ThemedText>
                        {g.toCheck ? (
                          <ThemedText variant="meta" color={colors.tone.caution.fg}>
                            {text.classToCheck(g.toCheck)}
                          </ThemedText>
                        ) : null}
                        <AppIcon name={on ? "chevronUp" : "chevronDown"} size={18} color={colors.chevron} />
                      </Pressable>
                      {on
                        ? g.subjects.map((c) => (
                            <Pressable
                              key={c.key}
                              accessibilityRole="button"
                              onPress={() => open("/homework/class", { sectionId: c.sectionId, subjectId: c.subjectId })}
                              style={({ pressed }) => [styles.schoolSubject, pressed ? styles.pressed : null]}
                              testID={`homework-class-${c.key}`}
                            >
                              <ThemedText variant="body" numberOfLines={1} style={styles.grow}>
                                {c.subject}
                              </ThemedText>
                              <ThemedText variant="meta" color={c.toCheck ? colors.tone.caution.fg : colors.muted}>
                                {c.toCheck ? text.classToCheck(c.toCheck) : text.classOut(c.out)}
                              </ThemedText>
                              <AppIcon name="chevronRight" size={16} color={colors.chevron} />
                            </Pressable>
                          ))
                        : null}
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={styles.grid}>
                {classes.map((c) => (
                  <Pressable
                    key={c.key}
                    accessibilityRole="button"
                    onPress={() => open("/homework/class", { sectionId: c.sectionId, subjectId: c.subjectId })}
                    style={({ pressed }) => [styles.classCard, pressed ? styles.pressed : null]}
                    testID={`homework-class-${c.key}`}
                  >
                    <View style={styles.classHead}>
                      <ThemedText variant="title" style={styles.classLabel}>
                        {c.label}
                      </ThemedText>
                      <ThemedText variant="meta" numberOfLines={1} style={styles.classSubject}>
                        {c.subject}
                      </ThemedText>
                    </View>
                    <ThemedText variant="caption" numberOfLines={1}>
                      {text.classOut(c.out)}
                      {c.toCheck ? (
                        <ThemedText variant="caption" color={colors.tone.caution.fg}>
                          {` · ${text.classToCheck(c.toCheck)}`}
                        </ThemedText>
                      ) : null}
                      {c.toMark ? (
                        <ThemedText variant="caption" color={colors.tone.caution.fg}>
                          {` · ${text.classToMark(c.toMark)}`}
                        </ThemedText>
                      ) : null}
                    </ThemedText>
                    <View style={styles.classBar}>
                      <View style={[styles.classFill, { width: `${Math.round(c.pct * 100)}%` }]} />
                    </View>
                  </Pressable>
                ))}
              </View>
            )}

            {data.drafts.length ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showDrafts }}
                  onPress={() => setShowDrafts((v) => !v)}
                  style={styles.draftLine}
                  testID="homework-drafts"
                >
                  <ThemedText variant="bodyStrong" color={colors.muted} style={styles.grow}>
                    {text.drafts(data.drafts.length)}
                  </ThemedText>
                  <AppIcon name={showDrafts ? "chevronUp" : "chevronDown"} size={18} color={colors.chevron} />
                </Pressable>
                {showDrafts ? (
                  <View style={styles.list}>
                    {data.drafts.map((h, i) => (
                      <DayRow key={h.id} hw={h} first={i === 0} />
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}
            {viewingPast ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() => open("/homework/bank", {})}
                style={({ pressed }) => [styles.bankLine, pressed ? styles.pressed : null]}
                testID="homework-bank"
              >
                <AppIcon name="bank" size={20} color={colors.accentDeep} />
                <ThemedText variant="bodyStrong" style={styles.grow}>
                  {copy.homework.bank.title}
                </ThemedText>
                <AppIcon name="chevronRight" size={18} color={colors.chevron} />
              </Pressable>
            )}
          </>
        ) : null}
      </ScrollView>

      {canGive && academicYear ? (
        <View style={[styles.fab, { bottom: tabSpace + spacing.md }]} pointerEvents="box-none">
          {toast ? (
            <GivenToast
              key={toast.id}
              homeworkId={toast.id}
              labels={toast.labels}
              draft={toast.draft}
              sectionId={toast.sectionId}
              subjectId={toast.subjectId}
              onDone={() => showGivenToast(null)}
            />
          ) : null}
          <CapsuleButton
            title={copy.homework.give.button}
            icon="add"
            onPress={() => router.push("/homework/give" as Href)}
            testID="homework-give"
            style={styles.fabButton}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/**
 * One homework in one row: its type tile, the title, the classes and subject,
 * and on the right a countdown ("⏰ 23h left") or, once due, what waits, over
 * how much came back.
 */
export function DayRow({ hw, first, hideClasses }: { hw: HomeworkSummary; first: boolean; hideClasses?: boolean }) {
  const total = hw.sections.reduce((n, s) => n + s.total, 0);
  const back = hw.sections.reduce((n, s) => n + s.submitted + s.checked + s.redo, 0);
  const waiting = hw.sections.reduce((n, s) => n + s.toCheck, 0);
  const meta = [hideClasses ? null : hw.sections.map((s) => sectionLabel(s.className, s.sectionName)).join(", "), hw.subjectName]
    .filter(Boolean)
    .join(" · ");
  const isDraft = hw.status === "draft" || hw.status === "scheduled";
  const due = new Date(hw.dueAt);
  const past = due.getTime() <= new Date().getTime();
  const left = timeLeft(due);
  const pill: { label: string; tone: "critical" | "caution" | "neutral" | "positive" } = isDraft
    ? { label: copy.homework.all.statusDraft, tone: "neutral" }
    : !past
      ? left
      : waiting > 0
        ? { label: copy.homework.home3.classToCheck(waiting), tone: "caution" }
        : { label: copy.homework.home3.done, tone: "positive" };
  const counts = hw.comesBack !== "none" && total > 0 && !isDraft;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => open("/homework/[id]", { id: hw.id })}
      style={({ pressed }) => [styles.dayRow, first ? null : styles.divider, pressed ? styles.pressed : null]}
      testID={`homework-row-${hw.id}`}
    >
      <KindTile kind={hw.kind} />
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong" numberOfLines={1}>
          {hw.book ? `${hw.book} · ${hw.title}` : hw.title}
        </ThemedText>
        <ThemedText variant="meta" numberOfLines={1}>
          {meta}
        </ThemedText>
      </View>
      <View style={styles.rowRight}>
        <View style={[styles.pill, { backgroundColor: colors.tone[pill.tone].bg }]}>
          <ThemedText variant="chip" color={colors.tone[pill.tone].fg} numberOfLines={1}>
            {pill.label}
          </ThemedText>
        </View>
        {counts ? (
          <ThemedText variant="caption" color={colors.muted}>
            {copy.homework.home3.backOf(back, total)}
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingHorizontal: gutter, paddingTop: spacing.lg },
  grow: { flex: 1, gap: spacing.xxs },
  pressed: { opacity: 0.85 },
  titleRow: { flexDirection: "row", alignItems: "center", marginBottom: spacing.md },
  link: { flexDirection: "row", alignItems: "center", gap: spacing.xxs, minHeight: 44 },
  stack: { gap: spacing.md },
  switch: { marginBottom: spacing.md },
  schoolRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56, paddingHorizontal: spacing.lg },
  schoolLabel: { minWidth: 48 },
  schoolSubject: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingLeft: spacing.xl + spacing.lg,
    paddingRight: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  bankLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    marginTop: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  now: {
    backgroundColor: colors.ink,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  nowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xs },
  nowCount: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    paddingHorizontal: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  nowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.15)",
  },
  nowBadge: {
    minWidth: 42,
    height: 42,
    paddingHorizontal: spacing.xs,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  nowBadgeWarm: { backgroundColor: "rgba(181,71,8,0.45)" },
  nowAction: {
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  nowMore: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.15)",
  },
  calm: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.accentTint,
    borderWidth: 1,
    borderColor: colors.accentStrong,
  },
  calmTick: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  week: { flexDirection: "row", gap: spacing.xs },
  day: {
    flex: 1,
    minHeight: 72,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
  },
  dayOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  dayToday: { borderWidth: 1.5, borderColor: colors.accent },
  dayNum: { fontSize: 18 },
  dots: { flexDirection: "row", gap: 3, height: 6, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  list: { marginTop: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, overflow: "hidden" },
  empty: { padding: spacing.lg },
  pastBody: { marginTop: spacing.xxs },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  rowRight: { alignItems: "flex-end", gap: 2 },
  pill: { height: 26, paddingHorizontal: spacing.sm, borderRadius: radius.full, justifyContent: "center" },
  weekNav: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  weekArrow: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  weekLabel: { minWidth: 96, textAlign: "center" },
  todayChip: { height: 28, paddingHorizontal: spacing.sm, borderRadius: radius.full, justifyContent: "center", backgroundColor: colors.accentTint },
  label: { marginTop: spacing.xl, marginBottom: spacing.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  classCard: {
    width: "48%",
    flexGrow: 1,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    gap: spacing.xxs,
  },
  // Wraps: a long class name would otherwise leave the subject no room at all.
  classHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: spacing.xs },
  classLabel: { fontSize: 22 },
  classSubject: { flexShrink: 1 },
  classBar: { height: 4, borderRadius: 2, marginTop: spacing.sm, overflow: "hidden", backgroundColor: colors.field },
  classFill: { height: "100%", backgroundColor: colors.accent },
  draftLine: { flexDirection: "row", alignItems: "center", minHeight: 48, marginTop: spacing.lg, paddingHorizontal: spacing.xs },
  fab: { position: "absolute", left: gutter, right: gutter, alignItems: "flex-end", gap: spacing.sm },
  fabButton: { minWidth: 120, alignSelf: "flex-end" },
});
