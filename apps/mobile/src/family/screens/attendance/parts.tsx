import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import Animated, { Easing, ReduceMotion, useAnimatedProps, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";

import { Glyph, Flame, Laurel, Medal } from "../../art";
import { useFormat } from "../../i18n/format";
import { came, earnedRuns, missed, nextBadge, wholePercent } from "../../lib/attendance";
import type { DayLook, SeenDay } from "../../lib/attendance";
import { Fold, Pop, useCountUp } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { MedalColor } from "../../theme";
import { FBox, FBoxLabel, FTap, FText } from "../../ui";
import type { Counts } from "./types";

/** The top's one fact: words or a percentage on the left, a drawing on the right. */
export function Hero({ children, art }: { children: ReactNode; art?: ReactNode }) {
  return (
    <View style={styles.hero}>
      <View style={styles.grow}>{children}</View>
      {art}
    </View>
  );
}

export function PercentHero({ counts, art, replayKey }: { counts: Counts; art?: ReactNode; replayKey: string }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const value = useCountUp(wholePercent(counts.percentage), { replayKey });
  const figure = format.percent(value, 0);
  // The sign is drawn smaller than the number.
  const sign = figure.search(/\D/);
  return (
    <Hero art={art}>
      <FText
        variant="skyNumber"
        tint={sky.white}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.1}
        accessibilityLabel={format.percent(counts.percentage)}
        testID="attendance-hero-percent"
      >
        {figure.slice(0, sign)}
        <FText variant="skyFigure" tint={sky.white} maxFontSizeMultiplier={1.1}>
          {figure.slice(sign)}
        </FText>
      </FText>
      <View style={styles.baseline}>
        <FText variant="skyFigure" tint={sky.white} maxFontSizeMultiplier={1.1}>
          {String(counts.daysAttended)}
        </FText>
        <FText variant="skyCount" tint={sky.onSkySoft} maxFontSizeMultiplier={1.1}>
          {t("ofWorking", { working: counts.workingDays })}
        </FText>
        <FText variant="skyNoteStrong" tint={sky.onSkySoft} maxFontSizeMultiplier={1.1} numberOfLines={1} style={styles.unit}>
          {t("workingDays")}
        </FText>
      </View>
    </Hero>
  );
}

export function RunFlame({ count, best = false, replayKey }: { count: number; best?: boolean; replayKey: string }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  if (count < 2) return null;
  const label = best ? t("streak.bestInARow") : t("streak.inARow");
  return (
    <View style={styles.flame} accessible accessibilityLabel={`${count} ${label}`}>
      <Pop replayKey={replayKey}>
        <Flame count={count} />
      </Pop>
      <FText variant="skySmall" tint={sky.white} align="center" maxFontSizeMultiplier={1.1}>
        {label}
      </FText>
    </View>
  );
}

export function RankLaurel({ rank, count, replayKey }: { rank: number; count: number; replayKey: string }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  return (
    <Pop replayKey={replayKey}>
      <View accessible accessibilityLabel={t("rank.a11y", { rank, count })}>
        <Laurel />
        <View style={styles.laurelText}>
          <FText variant="skyFigure" tint={sky.white} allowFontScaling={false}>
            {String(rank)}
          </FText>
          <FText variant="skySmall" tint={sky.white} allowFontScaling={false}>
            {t("rank.of", { count })}
          </FText>
        </View>
      </View>
    </Pop>
  );
}

const FIVE = [
  ["present", "daysPresent"],
  ["late", "daysLate"],
  ["halfDay", "daysHalfDay"],
  ["absent", "daysAbsent"],
  ["leave", "daysOnLeave"],
] as const;

/** Always shown, even at nothing; half day and leave appear only when there are some. */
const ALWAYS: readonly string[] = ["present", "late", "absent"];

/**
 * How many of each mark, on tiles in the calendar's colours. How the days
 * were counted waits behind the info button.
 */
export function CountTiles({ counts, notes }: { counts: Counts; notes: readonly string[] }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const [open, setOpen] = useState(false);
  return (
    <View testID="attendance-counts">
      <View style={styles.tiles}>
        {FIVE.filter(([look, key]) => counts[key] > 0 || ALWAYS.includes(look)).map(([look, key]) => {
          const none = counts[key] === 0;
          const paint = sky.day[look];
          return (
            <View
              key={look}
              accessible
              accessibilityLabel={`${t(`counts.${look}`)} ${counts[key]}`}
              style={[styles.tile, { borderRadius: sky.round.button, backgroundColor: none ? sky.zeroBg : paint.pillBg }]}
            >
              <FText variant="skyCount" tint={none ? sky.zero : paint.pillFg} maxFontSizeMultiplier={1.2}>
                {String(counts[key])}
              </FText>
              <FText variant="skyTiny" tint={none ? sky.soft : paint.pillFg} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
                {t(`counts.${look}`)}
              </FText>
            </View>
          );
        })}
        <FTap testID="attendance-info" label={t("howCounted")} state={{ expanded: open }} hitSlop={10} onPress={() => setOpen(!open)} style={styles.info}>
          <Glyph name="info" size={22} weight={2} color={open ? sky.hue.blue.fg : sky.soft} />
        </FTap>
      </View>
      <Fold open={open}>
        <View style={styles.infoNotes}>
          {notes.map((note) => (
            <FText key={note} variant="skyNote" tint={sky.soft}>
              {note}
            </FText>
          ))}
        </View>
      </Fold>
    </View>
  );
}

export function DayPill({ look }: { look: DayLook }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const paint = sky.day[look];
  return (
    <View style={[styles.pill, { borderRadius: sky.round.pill, backgroundColor: paint.pillBg }]}>
      <FText variant="skyNoteStrong" tint={paint.pillFg} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {t(`look.${look}`)}
      </FText>
    </View>
  );
}

/** One month in the term and year view: a square for each school day. */
export function MonthStrip({
  month,
  days,
  counts,
  onPress,
}: {
  month: string;
  days: readonly SeenDay[];
  counts: Counts | null;
  onPress: () => void;
}) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const [width, setWidth] = useState(0);
  const school = days.filter((d) => came(d.look) || missed(d.look) || d.look === "notMarked");
  // 27 is the most school days a month can hold, so a square is the same size in every row.
  const step = width / 27;
  const size = Math.max(0, step - 2);
  const paths = new Map<string, string>();
  school.forEach((day, i) => {
    const color = sky.day[day.look].dot;
    const x = (i * step).toFixed(2);
    const r = 2.5;
    const w = (size - 2 * r).toFixed(2);
    paths.set(color, `${paths.get(color) ?? ""}M${x} ${r}q0-${r} ${r}-${r}h${w}q${r} 0 ${r} ${r}v17q0 ${r}-${r} ${r}h-${w}q-${r} 0-${r}-${r}Z`);
  });
  const full = counts !== null && counts.workingDays > 0 && counts.daysAttended >= counts.workingDays;
  return (
    <FTap
      testID={`attendance-strip-${month}`}
      label={t("year.monthA11y", { month: format.month(month, "long"), attended: counts?.daysAttended ?? 0, working: counts?.workingDays ?? 0 })}
      onPress={onPress}
      style={styles.strip}
    >
      <FText variant="skyNoteStrong" tint={sky.ink} maxFontSizeMultiplier={1.1} style={styles.stripMonth}>
        {format.month(month, "short")}
      </FText>
      <View style={styles.grow} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={22}>
            {[...paths].map(([color, d]) => (
              <Path key={color} d={d} fill={color} />
            ))}
          </Svg>
        ) : (
          <View style={styles.stripHold} />
        )}
      </View>
      <View style={styles.stripCount}>
        {counts === null && school.length === 0 ? null : full ? (
          <FText variant="skyNoteStrong" tint={sky.hue.green.fg} maxFontSizeMultiplier={1.1}>
            {t("year.full")}
          </FText>
        ) : (
          <>
            <FText variant="skyNoteStrong" tint={sky.ink} maxFontSizeMultiplier={1.1}>
              {String(counts?.daysAttended ?? 0)}
            </FText>
            <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.1}>
              {t("ofWorking", { working: counts?.workingDays ?? school.length })}
            </FText>
          </>
        )}
      </View>
    </FTap>
  );
}

const SHOWN = 4;

export function MissedDays({ days }: { days: readonly SeenDay[] }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const [all, setAll] = useState(false);
  if (days.length === 0) return null;
  const latest = [...days].reverse();
  const shown = all ? latest : latest.slice(0, SHOWN);
  return (
    <>
      <FBoxLabel title={t("missed.title")} note={String(days.length)} />
      <FBox testID="attendance-missed">
        {shown.map((day, i) => (
          <View key={day.date} style={styles.missed}>
            {i > 0 ? <View style={[styles.rule, { backgroundColor: sky.line }]} /> : null}
            <View style={styles.missedDate}>
              <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.1}>
                {format.month(day.date, "short")}
              </FText>
              <FText variant="skyHeading" tint={sky.ink} maxFontSizeMultiplier={1.1}>
                {format.day(day.date)}
              </FText>
            </View>
            <FText variant="skyRow" tint={sky.ink} numberOfLines={1} style={styles.grow}>
              {format.weekdayLong(day.date)}
            </FText>
            <DayPill look={day.look} />
          </View>
        ))}
        {!all && days.length > SHOWN ? (
          <FTap onPress={() => setAll(true)} testID="attendance-missed-all" style={[styles.more, { borderColor: sky.line }]}>
            <FText variant="skyNoteStrong" tint={sky.hue.blue.fg}>
              {t("missed.showAll", { count: days.length })}
            </FText>
          </FTap>
        ) : null}
      </FBox>
    </>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const ROUND = 2 * Math.PI * 44;

const RUN_COLOR: Record<number, MedalColor> = { 5: "green", 10: "blue", 20: "orange", 50: "violet", 100: "orange", 150: "blue", 200: "violet" };

/** The next badge as a filling ring, then the ones already earned. */
export function Badges({ run, best, months }: { run: number; best: number; months: readonly string[] }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const goal = nextBadge(best);
  const earned = [
    ...earnedRuns(best).slice(0, months.length ? 3 : 4).map((n) => ({ key: String(n), color: RUN_COLOR[n]!, mark: String(n), label: t("badges.days", { count: n }) })),
    ...months.slice(0, 1).map((m) => ({ key: m, color: "green" as const, mark: format.month(m, "short"), label: t("badges.fullMonth") })),
  ];

  const fill = useSharedValue(0);
  const part = goal ? Math.min(1, run / goal) : 1;
  useEffect(() => {
    fill.set(withTiming(part, { duration: 700, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
  }, [part, fill]);
  const ring = useAnimatedProps(() => ({ strokeDashoffset: ROUND * (1 - fill.value) }));

  if (!goal && earned.length === 0) return null;
  return (
    <>
      <FBoxLabel title={t("badges.title")} note={best > 1 ? t("streak.bestRun", { count: best }) : undefined} />
      <FBox testID="attendance-badges" style={styles.badges}>
        {goal ? (
          <View style={styles.next} accessible accessibilityLabel={`${t("badges.next")}: ${t("badges.a11y", { run, goal })}`}>
            <View style={styles.ringBox}>
              <Svg width={104} height={104} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
                <Circle cx="50" cy="50" r="44" fill="none" stroke={sky.ring.track} strokeWidth="9" />
                {run > 0 ? (
                  <AnimatedCircle
                    cx="50"
                    cy="50"
                    r="44"
                    fill="none"
                    stroke={sky.ring.fill}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${ROUND} ${ROUND}`}
                    animatedProps={ring}
                    transform="rotate(-90 50 50)"
                  />
                ) : null}
              </Svg>
              <Medal color={RUN_COLOR[goal]!} mark={String(goal)} size={56} />
            </View>
            <View style={styles.grow}>
              <FText variant="skyNote" tint={sky.soft}>
                {t("badges.next")}
              </FText>
              <FText variant="skyHeading" tint={sky.ink}>
                {t("badges.goal", { count: goal })}
              </FText>
              <View style={styles.baseline}>
                <FText variant="skyFigure" tint={sky.ink} maxFontSizeMultiplier={1.2}>
                  {String(run)}
                </FText>
                <FText variant="skyRow" tint={sky.soft} maxFontSizeMultiplier={1.2}>
                  {t("badges.progress", { count: goal })}
                </FText>
              </View>
            </View>
          </View>
        ) : null}
        {earned.length ? (
          <View style={goal ? [styles.earned, { borderColor: sky.line }] : null}>
            <FText variant="skyNote" tint={sky.soft}>
              {t("badges.earned")}
            </FText>
            <View style={styles.medals}>
              {earned.map((b) => (
                <View key={b.key} style={styles.medal}>
                  <Medal color={b.color} mark={b.mark} />
                  <FText variant="skySmall" tint={sky.ink} align="center" numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {b.label}
                  </FText>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </FBox>
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  hero: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 156, paddingTop: 14, paddingBottom: 26, paddingLeft: 8 },
  baseline: { flexDirection: "row", alignItems: "baseline" },
  unit: { marginLeft: 6, flexShrink: 1 },
  flame: { alignItems: "center", gap: 2 },
  laurelText: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingBottom: 8 },
  tiles: { flexDirection: "row", alignItems: "center", gap: 6 },
  tile: { flex: 1, alignItems: "center", paddingVertical: 8, paddingHorizontal: 3, borderCurve: "continuous" },
  info: { width: 26, height: 44, alignItems: "center", justifyContent: "center" },
  infoNotes: { paddingTop: 12, gap: 2 },
  pill: { paddingHorizontal: 11, paddingVertical: 4 },
  strip: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 8 },
  stripMonth: { width: 36 },
  stripHold: { height: 22 },
  stripCount: { width: 50, flexDirection: "row", alignItems: "baseline", justifyContent: "flex-end" },
  missed: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 66, paddingHorizontal: 18 },
  missedDate: { width: 38, alignItems: "center" },
  rule: { position: "absolute", top: 0, left: 72, right: 16, height: 1 },
  more: { height: 52, borderTopWidth: 1, alignItems: "center", justifyContent: "center" },
  badges: { padding: 16 },
  next: { flexDirection: "row", alignItems: "center", gap: 18 },
  ringBox: { width: 104, height: 104, alignItems: "center", justifyContent: "center" },
  earned: { marginTop: 16, paddingTop: 14, borderTopWidth: 1 },
  medals: { flexDirection: "row", marginTop: 10 },
  medal: { flex: 1, alignItems: "center", gap: 5 },
});
