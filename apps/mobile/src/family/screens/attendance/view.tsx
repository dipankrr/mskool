import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { useFormat } from "../../i18n/format";
import { between, came, clampMonth, dayLook, fullMonths, missed, monthKeyOf, runs, seenDays, shiftMonth, unmarkedDays } from "../../lib/attendance";
import type { DayLook } from "../../lib/attendance";
import { Fold } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBox, FMenu, FSegment, FSkyScreen, FTap, FText } from "../../ui";
import { AttendanceCalendar, CalendarRings } from "./calendar";
import { Badges, DayPill, FiveCounts, Hero, MissedDays, MonthStrip, PercentHero, RankLaurel, RunFlame } from "./parts";
import { ClassRanking } from "./ranking-card";
import type { Counts, Period, Ranking, SessionAttendance } from "./types";

export type Choice = { period: Period; month: string; termId: string | null };

/** Which months can be opened: the ones the session has reached. */
export function firstChoice(data: SessionAttendance): Choice {
  const last = data.months.at(-1)?.month ?? monthKeyOf(data.asOf);
  const started = data.terms.filter((term) => term.startDate <= data.asOf);
  return { period: "month", month: last, termId: (started.at(-1) ?? data.terms[0])?.id ?? null };
}

/**
 * Family Attendance, drawn. It has no queries of its own, so the preview can
 * show every situation. The top says one thing: how today went, or how much
 * of the chosen month, term or year the child came.
 */
export function AttendanceView({
  data,
  choice,
  onChoice,
  ranking,
  rankingSlot,
  className,
  me,
  child,
  notice,
  onRefresh,
  refreshing,
  bottomSpace,
}: {
  data: SessionAttendance;
  choice: Choice;
  onChoice: (next: Choice) => void;
  ranking: Ranking | undefined;
  /** Shown in the ranking's place while it loads or when it failed. */
  rankingSlot?: ReactNode;
  className: string;
  me: { studentId: string; name: string; photo: string | null; label: string | null };
  /** The child's photo at the end of the header. */
  child: ReactNode;
  notice?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomSpace?: number;
}) {
  const { t } = useTranslation("attendance");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const { period, month, termId } = choice;
  const today = data.asOf;

  const [picked, setPicked] = useState<string | null>(null);
  // Kept while the day’s note folds away, so it does not go blank first.
  const [shownDay, setShownDay] = useState<string | null>(null);
  const pickDay = (iso: string) => {
    setPicked(picked === iso ? null : iso);
    setShownDay(iso);
  };
  const [menu, setMenu] = useState<number | null>(null);
  const picker = useRef<View>(null);

  const days = useMemo(() => seenDays(data.days, today), [data.days, today]);
  const run = useMemo(() => runs(days), [days]);
  const months = data.months.map((m) => m.month);
  const first = months[0] ?? month;
  const lastMonth = months.at(-1) ?? month;
  const isNow = month === monthKeyOf(today);

  const terms = data.terms;
  const termAt = terms.findIndex((term) => term.id === termId);
  const term = terms[termAt] ?? null;
  const lastTerm = terms.findLastIndex((x) => x.startDate <= today);

  const go = (next: Partial<Choice>) => {
    setPicked(null);
    setMenu(null);
    onChoice({ ...choice, ...next });
  };
  const step = (by: 1 | -1) => {
    if (period === "month") go({ month: clampMonth(shiftMonth(month, by), first, lastMonth) });
    else go({ termId: terms[termAt + by]?.id ?? termId });
  };
  const canPrev = period === "month" ? month > first : termAt > 0;
  const canNext = period === "month" ? month < lastMonth : termAt >= 0 && termAt < lastTerm;

  const from = period === "term" ? (term?.startDate ?? today) : data.academicYear.startDate;
  const to = period === "term" ? (term?.endDate ?? today) : data.academicYear.endDate;
  const span = between(days, from, to);
  const monthCounts = data.months.find((m) => m.month === month)?.counts ?? null;
  const counts: Counts | null = period === "month" ? monthCounts : period === "term" ? (term?.counts ?? null) : data.year;

  const todayInfo = data.days.find((d) => d.date === today) ?? null;
  const todayLook: DayLook = dayLook(todayInfo, today, today);
  const showsToday = period === "month" && isNow;
  const hue: SkyHue = !showsToday ? "blue" : todayLook === "absent" ? "red" : came(todayLook) ? "green" : "blue";

  const heading = period === "month" ? format.month(month, "long") : period === "term" ? (term?.name ?? t("period.term")) : data.academicYear.name;
  const opens = period === "month" ? months.length > 1 : period === "term" && terms.length > 1;

  const rank = ranking && ranking.you.rank !== null ? { rank: ranking.you.rank, count: ranking.rankedCount } : null;

  const hero = showsToday ? (
    <Hero art={todayLook === "absent" ? null : <RunFlame count={run.current} replayKey={me.studentId} />}>
      <FText
        testID="attendance-today"
        variant={t(`today.${todayLook}`).length > 9 ? "skyWordSmall" : "skyWord"}
        tint={sky.white}
        maxFontSizeMultiplier={1.1}
        accessibilityRole="header"
      >
        {t(`today.${todayLook}`)}
      </FText>
      <FText variant="skyRow" tint={sky.onSkySoft} style={styles.sub}>
        {todayInfo?.label ?? format.fullDay(today)}
      </FText>
    </Hero>
  ) : counts ? (
    <PercentHero
      counts={counts}
      replayKey={`${me.studentId}-${period}-${month}-${termId}`}
      art={
        period === "month" ? (
          <RunFlame best count={runs(days.filter((d) => monthKeyOf(d.date) === month)).best} replayKey={month} />
        ) : rank ? (
          <RankLaurel {...rank} replayKey={`${period}-${termId}`} />
        ) : null
      }
    />
  ) : (
    <Hero>
      <FText variant="skyWordSmall" tint={sky.white} accessibilityRole="header">
        {period === "term" && !term ? t("noTerms") : t("nothingMarked")}
      </FText>
      {period === "term" && !term ? (
        <FText variant="skyRow" tint={sky.onSkySoft} style={styles.sub}>
          {t("noTermsNote")}
        </FText>
      ) : null}
    </Hero>
  );

  const top = (
    <View>
      <View style={styles.head}>
        <View ref={picker} collapsable={false} style={styles.shrink}>
          <FTap
            testID="attendance-pick"
            label={heading}
            hint={opens ? t(period === "month" ? "chooseMonth" : "chooseTerm") : undefined}
            disabled={!opens}
            onPress={() => picker.current?.measureInWindow((_x, y, _w, height) => setMenu(y + height + 4))}
            style={styles.pick}
          >
            <View style={styles.shrink}>
              {me.label ? (
                <FText variant="skySmall" tint={sky.onSkySoft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {me.label}
                </FText>
              ) : null}
              <FText variant="skyTitle" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {heading}
              </FText>
            </View>
            {opens ? <Glyph name="down" color={sky.white} /> : null}
          </FTap>
        </View>
        <View style={styles.grow} />
        {period !== "year" ? (
          <>
            <Arrow side="left" disabled={!canPrev} onPress={() => step(-1)} label={t(period === "month" ? "previousMonth" : "previousTerm")} />
            <Arrow side="right" disabled={!canNext} onPress={() => step(1)} label={t(period === "month" ? "nextMonth" : "nextTerm")} />
          </>
        ) : null}
        {child}
      </View>
      <FSegment
        testID="attendance-period"
        onSky
        value={period}
        onChange={(next) => go({ period: next })}
        options={[
          { key: "month", label: t("period.month") },
          { key: "term", label: t("period.term") },
          { key: "year", label: t("period.year") },
        ]}
        style={styles.segment}
      />
      {notice}
      {hero}
    </View>
  );

  const shownInfo = shownDay ? (data.days.find((d) => d.date === shownDay) ?? null) : null;
  const shownLook = shownDay ? dayLook(shownInfo, shownDay, today) : "none";
  const lateNote = data.lateCountsAsPresent ? t("lateCounts") : t("lateNotCounted");
  const countsNote = (c: Parameters<typeof unmarkedDays>[0]) => {
    const unmarked = unmarkedDays(c);
    return unmarked > 0 ? `${t("unmarked", { count: unmarked })}\n${lateNote}` : lateNote;
  };

  const menuItems =
    period === "month"
      ? [...data.months].reverse().map((m) => ({ key: m.month, label: format.month(m.month, "long"), selected: m.month === month, value: <Of counts={m.counts} /> }))
      : [...terms].reverse().map((x) => ({
          key: x.id,
          label: x.name,
          selected: x.id === termId,
          disabled: x.startDate > today,
          value:
            x.startDate > today ? (
              <FText variant="skyNote" tint={sky.soft}>
                {t("termFrom", { date: format.date(x.startDate) })}
              </FText>
            ) : (
              <Of counts={x.counts} />
            ),
        }));

  // Months before the school began marking have nothing to draw.
  const firstCounted = data.months.find((m) => data.days.some((d) => d.status !== null && monthKeyOf(d.date) === m.month))?.month ?? "";
  const showsRest = period !== "term" || term !== null;

  return (
    <>
      <FSkyScreen testID="family-attendance" hue={hue} top={top} onRefresh={onRefresh} refreshing={refreshing} bottomSpace={bottomSpace}>
        {period === "month" ? (
          <>
            <FBox testID="attendance-calendar">
              <CalendarRings />
              <AttendanceCalendar
                month={month}
                days={data.days}
                today={today}
                selected={picked}
                onSelect={pickDay}
                onStep={step}
                canPrev={canPrev}
                canNext={canNext}
              />
              <Fold open={picked !== null}>
                {shownDay ? (
                  <View style={[styles.dayNote, { borderColor: sky.line }]} accessibilityLiveRegion="polite" testID="attendance-day-note">
                    <View style={styles.grow}>
                      <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={1}>
                        {format.fullDay(shownDay)}
                      </FText>
                      <FText variant="skyNote" tint={sky.soft} numberOfLines={2}>
                        {shownInfo?.label ?? t(`dayNote.${shownLook}`)}
                      </FText>
                    </View>
                    {shownLook === "holiday" || shownLook === "none" ? null : <DayPill look={shownLook} />}
                  </View>
                ) : null}
              </Fold>
              <View style={styles.counts}>
                {counts ? <FiveCounts counts={counts} /> : null}
                <View>
                  {showsToday && counts ? (
                    <FText variant="skyNoteStrong" tint={sky.ink}>
                      {t("soFar", { attended: counts.daysAttended, working: counts.workingDays, percent: format.percent(counts.percentage) })}
                    </FText>
                  ) : null}
                  <FText variant="skyNote" tint={sky.soft}>
                    {counts ? countsNote(counts) : t("nothingMarked")}
                  </FText>
                </View>
              </View>
            </FBox>
            {isNow && data.year ? (
              <FBox
                testID="attendance-session"
                label={`${t("session.title")}, ${format.percent(data.year.percentage)}`}
                onPress={() => go({ period: "year" })}
                style={styles.session}
              >
                <View style={styles.grow}>
                  <FText variant="skyHeading" tint={sky.ink}>
                    {t("session.title")}
                  </FText>
                  <FText variant="skyNote" tint={sky.soft}>
                    {t("session.days", { attended: data.year.daysAttended, working: data.year.workingDays })}
                  </FText>
                </View>
                <FText variant="skyFigure" tint={sky.ink} maxFontSizeMultiplier={1.2}>
                  {format.percent(Math.round(Number(data.year.percentage)), 0)}
                </FText>
                <Glyph name="right" size={20} color={sky.soft} />
              </FBox>
            ) : null}
          </>
        ) : showsRest ? (
          <FBox testID="attendance-strips" style={styles.strips}>
            {[...data.months]
              .filter((m) => m.month >= firstCounted && span.some((d) => monthKeyOf(d.date) === m.month))
              .reverse()
              .map((m) => (
                <MonthStrip
                  key={m.month}
                  month={m.month}
                  // A month split between two terms shows this term’s part of it.
                  days={span.filter((d) => monthKeyOf(d.date) === m.month)}
                  counts={m.counts}
                  onPress={() => go({ period: "month", month: m.month })}
                />
              ))}
            <View style={[styles.stripsFoot, { borderColor: sky.line }]}>
              {counts ? <FiveCounts counts={counts} /> : null}
              <FText variant="skyNote" tint={sky.soft}>
                {counts ? countsNote(counts) : t("nothingMarked")}
              </FText>
            </View>
          </FBox>
        ) : null}

        {showsRest ? (rankingSlot ?? (ranking ? <ClassRanking key={`${period}-${month}-${termId}`} ranking={ranking} title={className} me={me} /> : null)) : null}

        {showsToday ? <Badges run={run.current} best={run.best} months={fullMonths(data.months, today)} /> : null}
        {period !== "month" && showsRest ? <MissedDays key={`${period}-${termId}`} days={span.filter((d) => missed(d.look))} /> : null}
      </FSkyScreen>
      <FMenu
        testID="attendance-menu"
        open={menu !== null}
        top={menu ?? 110}
        onClose={() => setMenu(null)}
        hue={hue}
        items={menuItems}
        onPick={(key) => go(period === "month" ? { month: key } : { termId: key })}
      />
    </>
  );
}

function Of({ counts }: { counts: Counts | null }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  if (!counts) return null;
  return (
    <View style={styles.of}>
      <FText variant="skyRowStrong" tint={sky.ink}>
        {String(counts.daysAttended)}
      </FText>
      <FText variant="skySmall" tint={sky.soft}>
        {t("ofWorking", { working: counts.workingDays })}
      </FText>
    </View>
  );
}

function Arrow({ side, disabled, onPress, label }: { side: "left" | "right"; disabled: boolean; onPress: () => void; label: string }) {
  const { sky } = useFamilyTheme();
  return (
    <FTap
      testID={side === "left" ? "attendance-prev" : "attendance-next"}
      label={label}
      disabled={disabled}
      hitSlop={4}
      scaleTo={0.92}
      onPress={onPress}
      style={[styles.arrow, { borderRadius: sky.round.button, backgroundColor: sky.inset, opacity: disabled ? 0.4 : 1 }]}
    >
      <Glyph name={side} size={21} color={sky.white} />
    </FTap>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingHorizontal: 4 },
  pick: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44 },
  arrow: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  segment: { marginTop: 8, marginHorizontal: 4 },
  sub: { marginTop: 4 },
  dayNote: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  counts: { padding: 16, gap: 12 },
  session: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, paddingVertical: 15, paddingLeft: 20, paddingRight: 14 },
  strips: { padding: 8 },
  stripsFoot: { marginHorizontal: 8, marginTop: 8, paddingTop: 14, paddingBottom: 8, borderTopWidth: 1, gap: 12 },
  of: { flexDirection: "row", alignItems: "baseline" },
});
