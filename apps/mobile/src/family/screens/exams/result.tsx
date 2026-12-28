import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";

import { gradient } from "../../../theme/gradient";
import { Laurel } from "../../art";
import { TopStar, TotalIcon } from "../../art/exams";
import { SubjectIcon, subjectColors } from "../../art/subjects";
import type { SubjectColors } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { againstClass, hundredths, plainAverage, share, wholePercent } from "../../lib/exams";
import { shortSubject } from "../../lib/subjects";
import { Pop, useCountUp } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FBox, FSkyButton, FTap, FText } from "../../ui";
import type { Published, Subject } from "./types";

/** The top's one fact on the left, a drawing on the right. */
export function Hero({ children, art }: { children: ReactNode; art?: ReactNode }) {
  return (
    <View style={styles.hero}>
      <View style={styles.grow}>{children}</View>
      {art}
    </View>
  );
}

export function HeroWord({ children, long = false }: { children: string; long?: boolean }) {
  const { sky } = useFamilyTheme();
  return (
    <FText variant={long || children.length > 9 ? "skyWordSmall" : "skyWord"} tint={sky.white} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.1} accessibilityRole="header" testID="exams-hero">
      {children}
    </FText>
  );
}

export function HeroNote({ children }: { children: string }) {
  const { sky } = useFamilyTheme();
  return (
    <FText variant="skyRow" tint={sky.onSkySoft} numberOfLines={3} maxFontSizeMultiplier={1.2} style={styles.heroNote}>
      {children}
    </FText>
  );
}

/** A subject given only a grade has no column: there is nothing to measure. */
export const gradeOnly = (s: Subject) => s.marks === null && s.grade !== null && !s.absent;
const columnsOf = (result: Published) => result.subjects.filter((s) => s.counts && !gradeOnly(s));

export function ResultHero({ result, note }: { result: Published; note: string | null }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const count = useCountUp(result.percent === null ? 0 : wholePercent(result.percent), { replayKey: result.id });
  // Laurels are for the top half; lower down the place is on the report card only.
  const rank = result.rank && result.rank.place * 2 <= result.rank.of + 1 ? result.rank : null;
  const art = rank ? (
    <Pop replayKey={result.id}>
      <View accessible accessibilityLabel={t("rank.a11y", { place: rank.place, count: rank.of })}>
        <Laurel width={136} />
        <View style={styles.laurelText}>
          <FText variant={rank.place > 99 ? "skyCount" : "skyTitle"} tint={sky.white} allowFontScaling={false}>
            {format.ordinal(rank.place)}
          </FText>
          <FText variant="skySmall" tint={sky.white} allowFontScaling={false}>
            {t("rank.of", { count: rank.of })}
          </FText>
        </View>
      </View>
    </Pop>
  ) : null;

  if (result.percent === null) {
    return (
      <Hero art={art}>
        <HeroWord>{result.grade ?? t("gradesOnly")}</HeroWord>
        <HeroNote>{note ?? t("fresh.subjects", { count: result.subjects.length })}</HeroNote>
      </Hero>
    );
  }
  const figure = format.percent(count, 0);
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
        accessibilityLabel={format.percent(result.percent)}
        testID="exams-hero"
      >
        {figure.slice(0, sign)}
        <FText variant="skyFigure" tint={sky.white} maxFontSizeMultiplier={1.1}>
          {figure.slice(sign)}
        </FText>
      </FText>
      {result.total !== null && result.fullMarks !== null ? (
        <View style={styles.baseline} accessible accessibilityLabel={t("marksOf", { marks: format.marks(result.total), full: format.marks(result.fullMarks) })}>
          <FText variant="skyFigure" tint={sky.white} maxFontSizeMultiplier={1.1}>
            {format.marks(result.total)}
          </FText>
          <FText variant="skyCount" tint={sky.onSkySoft} maxFontSizeMultiplier={1.1}>
            {t("outOf", { full: format.marks(result.fullMarks) })}
          </FText>
        </View>
      ) : null}
      {note ? <HeroNote>{note}</HeroNote> : null}
    </Hero>
  );
}

const BAR = 156;
/** Up to this many columns share the width; more scroll sideways beside a fixed Total. */
const FIT = 5;

/** One subject's bar, growing up to its mark. `delay` is set only when a new result is opened. */
function Bar({ part, on, colors, delay }: { part: number; on: boolean; colors: SubjectColors; delay: number | null }) {
  const { sky, motion } = useFamilyTheme();
  const reduced = useReducedMotion();
  const target = Math.max(part * BAR, part > 0 ? 14 : 0);
  const height = useSharedValue(delay === null || reduced ? target : 0);
  useEffect(() => {
    if (delay === null || reduced) height.set(target);
    else height.set(withDelay(delay, withTiming(target, { duration: motion.countUp, easing: Easing.out(Easing.cubic) })));
  }, [delay, reduced, target, height, motion.countUp]);
  const grow = useAnimatedStyle(() => ({ height: height.value }));
  const radius = { borderRadius: sky.exams.barRadius, borderCurve: "continuous" } as const;
  return (
    <View style={[styles.track, radius, { backgroundColor: colors.track, borderColor: colors.edge }]}>
      <Animated.View
        style={[styles.bar, radius, on ? gradient(`linear-gradient(180deg, ${colors.top} 0%, ${colors.main} 100%)`) : { backgroundColor: colors.pale }, grow]}
      />
    </View>
  );
}

type Column = { key: string; name: string; short: string; marks: string | null; full: string | null; top: string; best: boolean; label: string; colors: SubjectColors; icon: ReactNode };

function ColumnView({ column, on, closed, delay, wide, onPress }: { column: Column; on: boolean; closed: boolean; delay: number | null; wide: boolean; onPress: () => void }) {
  const { sky } = useFamilyTheme();
  // Two lines only when every word fits on one; a long word is set a little smaller, then cut at the end.
  const words = column.short.includes(" ") && column.short.split(" ").every((word) => word.length <= 8);
  const inside = (
    <>
      <View style={styles.value}>
        {column.best && !closed ? <TopStar /> : null}
        <FText variant="skyRowStrong" tint={on && !closed ? sky.ink : sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
          {column.top}
        </FText>
      </View>
      <Bar part={closed ? 0 : share(column.marks, column.full)} on={on} colors={column.colors} delay={delay} />
      <View style={styles.icon}>{column.icon}</View>
      <FText
        variant="skyTiny"
        tint={on && !closed ? sky.ink : sky.soft}
        align="center"
        numberOfLines={words ? 2 : 1}
        adjustsFontSizeToFit={!words}
        minimumFontScale={0.8}
        maxFontSizeMultiplier={1.1}
        style={styles.columnName}
      >
        {column.short}
      </FText>
    </>
  );
  const size = wide ? styles.columnFixed : styles.column;
  if (closed) {
    return (
      <View style={size} accessible accessibilityLabel={column.name}>
        {inside}
      </View>
    );
  }
  return (
    <FTap testID={`exams-column-${column.key}`} label={column.label} state={{ selected: on }} scaleTo={0.95} onPress={onPress} style={size}>
      {inside}
    </FTap>
  );
}

/** Every subject beside the total. Tap one for its marks against the class. */
export function SubjectColumns({ result, closed, lift, onOpen }: { result: Published; closed: boolean; lift: boolean; onOpen: () => void }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const subjects = columnsOf(result);
  const [picked, setPicked] = useState(() => (subjects.find((s) => s.marks !== null) ?? subjects[0])?.subjectId ?? "total");

  if (subjects.length === 0) return closed ? <Closed onOpen={onOpen} /> : <GradeList subjects={result.subjects} />;

  const top = (marks: string | null, absent: boolean) => (closed ? "?" : absent ? t("subject.absentShort") : marks === null ? t("subject.none") : format.marks(marks));
  const best = (marks: string | null, average: string | null, highest: string | null) => againstClass(marks, average, highest)?.kind === "highest";
  const said = (name: string, marks: string | null, full: string | null, absent: boolean) =>
    absent ? t("subject.is.absent", { name }) : marks === null || full === null ? t("subject.is.notMarked", { name }) : t("subject.column", { name, marks: format.marks(marks), full: format.marks(full) });

  const columns: Column[] = subjects.map((s) => ({
    key: s.subjectId,
    name: s.name,
    short: shortSubject(s.name),
    marks: s.marks,
    full: s.fullMarks,
    top: top(s.marks, s.absent),
    best: best(s.marks, s.classAverage, s.classHighest),
    label: said(s.name, s.marks, s.fullMarks, s.absent),
    colors: subjectColors(sky, s.name),
    icon: <SubjectIcon name={s.name} />,
  }));
  const totalName = t("subject.total");
  const total: Column | null =
    result.total !== null && result.fullMarks !== null && subjects.length > 1
      ? {
          key: "total",
          name: totalName,
          short: totalName,
          marks: result.total,
          full: result.fullMarks,
          top: top(result.total, false),
          best: best(result.total, result.classAverage, result.classHighest),
          label: said(totalName, result.total, result.fullMarks, false),
          colors: sky.exams.total,
          icon: <TotalIcon />,
        }
      : null;

  const scrolls = columns.length > FIT;
  const draw = (column: Column, index: number) => (
    <ColumnView
      key={column.key}
      column={column}
      on={picked === column.key}
      closed={closed}
      // Columns past the edge of the screen do not keep the rest waiting.
      delay={lift ? Math.min(index, FIT + 1) * 150 : null}
      wide={scrolls}
      onPress={() => setPicked(column.key)}
    />
  );
  const shown = picked === "total" && total ? { ...result, name: totalName, marks: result.total, absent: false, parts: [] } : subjects.find((s) => s.subjectId === picked);

  return (
    <FBox testID="exams-columns" style={styles.card}>
      <View style={styles.columns}>
        {scrolls ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.grow} contentContainerStyle={styles.scroll}>
            {columns.map(draw)}
          </ScrollView>
        ) : (
          columns.map(draw)
        )}
        {total ? (
          <>
            <View style={[styles.totalRule, { backgroundColor: sky.exams.rule }]} />
            {draw(total, columns.length)}
          </>
        ) : null}
      </View>
      {closed ? (
        <FSkyButton testID="exams-see-result" label={t("fresh.open")} onPress={onOpen} style={styles.open} />
      ) : shown ? (
        <Detail
          name={shown.name}
          marks={shown.marks}
          full={shown.fullMarks}
          average={shown.classAverage}
          highest={shown.classHighest}
          absent={shown.absent}
          failed={picked !== "total" && shown.passed === false}
          parts={shown.parts}
        />
      ) : null}
    </FBox>
  );
}

function Closed({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation("exams");
  return (
    <FBox style={styles.closed}>
      <FSkyButton testID="exams-see-result" label={t("fresh.open")} onPress={onOpen} />
    </FBox>
  );
}

function Detail({
  name,
  marks,
  full,
  average,
  highest,
  absent,
  failed,
  parts,
}: {
  name: string;
  marks: string | null;
  full: string | null;
  average: string | null;
  highest: string | null;
  absent: boolean;
  failed: boolean;
  parts: Subject["parts"];
}) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const beside = againstClass(marks, average, highest, full);
  const heading = absent
    ? t("subject.is.absent", { name })
    : marks === null
      ? t("subject.is.notMarked", { name })
      : failed
        ? t("subject.is.failed", { name })
        : beside === null
          ? t("subject.is.plain", { name })
          : beside.kind === "above" || beside.kind === "below"
            ? t(`subject.is.${beside.kind}`, { name, by: format.marks(beside.by) })
            : t(`subject.is.${beside.kind}`, { name });
  const facts = [
    marks !== null ? { label: t("subject.marks"), value: format.marks(marks), of: full === null ? null : t("outOf", { full: format.marks(full) }) } : null,
    average !== null ? { label: t("subject.average"), value: format.marks(plainAverage(average, full)), of: null } : null,
    highest !== null ? { label: t("subject.highest"), value: format.marks(highest), of: null } : null,
  ].filter((fact) => fact !== null);
  return (
    <View style={[styles.detail, { borderColor: sky.line }]} accessibilityLiveRegion="polite" testID="exams-detail">
      <FText variant="skyHeading" tint={sky.ink}>
        {heading}
      </FText>
      {facts.length > 0 ? (
        <View style={styles.facts}>
          {facts.map((fact, i) => (
            <View key={fact.label} accessible style={[styles.fact, i > 0 ? [styles.factNext, { borderColor: sky.line }] : null]}>
              <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {fact.label}
              </FText>
              <View style={styles.baseline}>
                <FText variant="skyCount" tint={sky.ink} maxFontSizeMultiplier={1.15}>
                  {fact.value}
                </FText>
                {fact.of ? (
                  <FText variant="skyNote" tint={sky.soft} maxFontSizeMultiplier={1.15}>
                    {fact.of}
                  </FText>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {parts.length > 0 ? (
        <View style={[styles.parts, { borderColor: sky.line }]}>
          {parts.map((part, i) => (
            <View key={`${part.name}-${i}`} accessible style={styles.part}>
              <FText variant="skyNote" tint={sky.soft}>
                {part.name}
              </FText>
              <View style={styles.baseline}>
                <FText variant="skyNoteStrong" tint={sky.ink}>
                  {part.absent ? t("subject.absent") : part.marks !== null ? format.marks(part.marks) : (part.grade ?? t("subject.none"))}
                </FText>
                {part.marks !== null && part.fullMarks !== null && !part.absent ? (
                  <FText variant="skyNote" tint={sky.soft}>
                    {t("outOf", { full: format.marks(part.fullMarks) })}
                  </FText>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A result given in grades alone. */
function GradeList({ subjects }: { subjects: readonly Subject[] }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  return (
    <FBox testID="exams-grades" style={styles.grades}>
      {subjects.map((s, i) => (
        <View key={s.subjectId} accessible style={[styles.grade, i > 0 ? { borderTopWidth: 1, borderColor: sky.line } : null]}>
          <SubjectIcon name={s.name} size={34} />
          <FText variant="skyRow" tint={sky.ink} numberOfLines={2} style={styles.grow}>
            {s.name}
          </FText>
          <FText variant="skyRowStrong" tint={sky.ink}>
            {s.absent ? t("subject.absent") : (s.grade ?? t("subject.notMarked"))}
          </FText>
        </View>
      ))}
    </FBox>
  );
}

/** Marks differ in what they are out of, so each needs its own "/50". */
export const mixedFull = (subjects: readonly Subject[]) => new Set(subjects.flatMap((s) => (s.fullMarks === null ? [] : [hundredths(s.fullMarks)]))).size > 1;

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  hero: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 158, paddingLeft: 8, paddingRight: 6, paddingTop: 14, paddingBottom: 22 },
  heroNote: { marginTop: 4 },
  baseline: { flexDirection: "row", alignItems: "baseline" },
  laurelText: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingBottom: 6 },
  card: { paddingTop: 18 },
  columns: { flexDirection: "row", justifyContent: "center", paddingHorizontal: 8 },
  scroll: { paddingRight: 6 },
  column: { flex: 1, minWidth: 0, maxWidth: 92, alignItems: "center" },
  // The next column shows its edge, so it is clear that more follow.
  columnFixed: { width: 63, alignItems: "center" },
  value: { flexDirection: "row", alignItems: "center", gap: 2, height: 24, marginBottom: 5 },
  track: { width: 42, height: BAR, justifyContent: "flex-end", overflow: "hidden", borderWidth: 1.5 },
  bar: { width: "100%" },
  icon: { marginTop: 9, marginBottom: 3 },
  columnName: { alignSelf: "stretch", paddingHorizontal: 1 },
  totalRule: { width: 1, height: BAR, marginTop: 29, marginHorizontal: 3 },
  open: { marginHorizontal: 16, marginTop: 20, marginBottom: 16 },
  closed: { padding: 16 },
  detail: { marginHorizontal: 16, marginTop: 18, paddingTop: 15, paddingBottom: 18, borderTopWidth: 1 },
  facts: { flexDirection: "row", marginTop: 12 },
  fact: { flexGrow: 1, flexShrink: 1 },
  factNext: { paddingLeft: 16, borderLeftWidth: 1 },
  parts: { flexDirection: "row", flexWrap: "wrap", columnGap: 22, rowGap: 4, marginTop: 13, paddingTop: 12, borderTopWidth: 1 },
  part: { flexDirection: "row", alignItems: "baseline", gap: 5 },
  grades: { paddingHorizontal: 18, paddingVertical: 4 },
  grade: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, paddingVertical: 8 },
});
