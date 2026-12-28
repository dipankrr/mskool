import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { SubjectIcon, subjectColors } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { addDays, clockAt, homeworkOf, lessonTag, minutesNow } from "../../lib/home";
import type { Lesson, Timetable } from "../../lib/home";
import type { HomeworkItem } from "../../lib/homework";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FSheet, FTap, FText } from "../../ui";
import { HomeworkRow } from "../homework/list-view";
import type { useHomeworkWords } from "../homework/use-words";
import type { ExamDay, TodayPage, AheadPage } from "./model";

const GAP = 8;
const EDGE = 14;
const BREAK = 20;

function CardHead({ title, note }: { title: string; note?: string | null }) {
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.head}>
      <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header" numberOfLines={1} style={styles.grow}>
        {title}
      </FText>
      {note ? (
        <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
          {note}
        </FText>
      ) : null}
    </View>
  );
}

/** The day's classes in a row: gone, going on now, still to come. A tap opens one. */
export function Classes({
  page,
  teachers,
  items,
  today,
  now,
  words,
  onHomework,
}: {
  page: TodayPage | AheadPage;
  teachers: Timetable["teachers"];
  items: readonly HomeworkItem[];
  today: string;
  now: Date;
  words: ReturnType<typeof useHomeworkWords>;
  onHomework: (item: HomeworkItem) => void;
}) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const [open, setOpen] = useState<Lesson | null>(null);
  const [shown, setShown] = useState(false);
  const rail = useRef<ScrollView>(null);
  const placed = useRef(false);
  const day = page.classes!;

  const live = page.page === "today";
  const at = minutesNow(now);
  // Being away makes every class one to catch up on, not one that is over.
  const away = live && (page.status === "absent" || page.status === "on_leave");
  const tests = page.exam?.single ? page.exam.papers.map((p) => p.subjectName) : [];
  const name = (i: number) => teachers[i]?.name ?? "";
  const teacherOf = (l: Lesson) => (l.teachers.length > 1 ? t("classes.teachers", { first: name(l.teachers[0]!), second: name(l.teachers[1]!) }) : l.teachers.length ? name(l.teachers[0]!) : "");
  const range = (l: { starts: number; ends: number }) => format.timeRange(clockAt(l.starts), clockAt(l.ends));

  // The class going on now, or the next one, comes into view once.
  const first = live && !away ? day.rows.findIndex((r) => r.kind === "lesson" && r.ends > at) : -1;
  useEffect(() => {
    placed.current = false;
  }, [page.date]);
  const onPlace = (i: number, x: number) => {
    if (i !== first || first < 2 || placed.current) return;
    placed.current = true;
    // A break just before it stays whole.
    const before = day.rows[i - 1]?.kind === "break" ? BREAK + GAP : 0;
    rail.current?.scrollTo({ x: x - EDGE - before, animated: false });
  };

  const k = sky.home.lesson;
  return (
    <FBox testID="home-classes" style={styles.card}>
      <CardHead title={t(away ? "classes.missed" : "classes.title")} note={page.kind === "half_day" ? null : range(day)} />
      <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
        {day.rows.map((row, i) => {
          if (row.kind === "break") {
            return (
              <View key={i} style={styles.break}>
                <FText variant="skySmall" tint={k.pastFg} align="center" numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.breakText}>
                  {row.name}
                </FText>
              </View>
            );
          }
          const colors = subjectColors(sky, row.name);
          const over = live && !away && row.ends <= at;
          const isNow = live && !away && row.starts <= at && at < row.ends;
          const teacher = teacherOf(row);
          const tag = over ? null : lessonTag(items, tests, row, page.date);
          const label = t("classes.a11y", { name: row.name, time: range(row), teacher });
          const press = () => {
            setOpen(row);
            setShown(true);
          };
          if (isNow) {
            const left = row.ends - at;
            return (
              <View key={i} onLayout={(e) => onPlace(i, e.nativeEvent.layout.x)}>
                <FTap testID="home-class-now" label={label} onPress={press} style={[styles.tile, styles.now, { borderRadius: k.radius, backgroundColor: colors.main }]}>
                  <View style={styles.nowTop}>
                    <FText variant="skyNoteStrong" tint={sky.white} maxFontSizeMultiplier={1.15} style={styles.grow}>
                      {t("classes.now")}
                    </FText>
                    <View style={[styles.nowIcon, { borderRadius: k.iconRadius, backgroundColor: sky.white }]}>
                      <SubjectIcon name={row.name} size={34} />
                    </View>
                  </View>
                  <FText variant="skyHeading" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                    {row.name}
                  </FText>
                  <FText variant="skySmall" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                    {teacher ? t("classes.left", { teacher, count: left }) : t("classes.leftOnly", { count: left })}
                  </FText>
                  <View style={[styles.bar, { borderRadius: k.barRadius, backgroundColor: k.bar }]}>
                    <View style={[styles.fill, { borderRadius: k.barRadius, backgroundColor: sky.white, width: `${Math.max(6, ((at - row.starts) / (row.ends - row.starts)) * 100)}%` }]} />
                  </View>
                </FTap>
              </View>
            );
          }
          return (
            <View key={i} onLayout={(e) => onPlace(i, e.nativeEvent.layout.x)}>
              <FTap testID={`home-class-${i}`} label={label} onPress={press} style={[styles.tile, { borderRadius: k.radius, backgroundColor: over ? k.past : colors.tile }]}>
                <FText variant="skyNoteStrong" tint={over ? k.pastFg : colors.main} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                  {format.time(clockAt(row.starts))}
                </FText>
                <View style={[styles.icon, over ? styles.faded : null]}>
                  <SubjectIcon name={row.name} size={42} />
                </View>
                <FText variant="skyNoteStrong" tint={over ? k.pastFg : sky.ink} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                  {row.name}
                </FText>
                {tag ? (
                  <View style={[styles.tag, { borderRadius: k.tagRadius, backgroundColor: colors.main }]}>
                    <FText variant="skyTiny" tint={sky.white} maxFontSizeMultiplier={1.1}>
                      {t(`classes.${tag}`)}
                    </FText>
                  </View>
                ) : teacher ? (
                  <FText variant="skySmall" tint={over ? k.pastFg : k.teacher} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {teacher}
                  </FText>
                ) : null}
              </FTap>
            </View>
          );
        })}
      </ScrollView>
      <FSheet onSky visible={shown} onDismiss={() => setShown(false)}>
        {open ? (
          <View testID="home-class-sheet">
            <View style={styles.sheetHead}>
              <SubjectIcon name={open.name} size={58} />
              <View style={styles.grow}>
                <FText variant="skyTitle" tint={sky.ink} accessibilityRole="header" numberOfLines={2}>
                  {open.name}
                </FText>
                <FText variant="skyNote" tint={sky.soft}>
                  {range(open)}
                </FText>
              </View>
            </View>
            {open.teachers.map((i) => (
              <View key={i} style={[styles.teacher, { borderColor: sky.line }]}>
                <FAvatar name={name(i)} photo={teachers[i]?.photo?.thumbUrl ?? teachers[i]?.photo?.url} size={42} />
                <FText variant="skyRow" tint={sky.ink} numberOfLines={1} style={styles.grow}>
                  {name(i)}
                </FText>
              </View>
            ))}
            <View style={styles.sheetRows}>
              {homeworkOf(items, open, page.date, today).map((item) => (
                <HomeworkRow
                  key={item.studentAssignmentId}
                  item={item}
                  first={false}
                  words={words}
                  onPress={() => {
                    setShown(false);
                    onHomework(item);
                  }}
                />
              ))}
            </View>
          </View>
        ) : null}
      </FSheet>
    </FBox>
  );
}

/** What is left of an exam, a paper to a tile. */
export function Papers({ exam, today, onOpen }: { exam: ExamDay; today: string; onOpen: () => void }) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const k = sky.home.lesson;
  return (
    <FBox testID="home-papers" style={styles.card}>
      <CardHead title={t("papers.title")} note={t("papers.left", { count: exam.left.length })} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
        {exam.left.map((paper, i) => {
          const colors = subjectColors(sky, paper.subjectName);
          const near = paper.examDate === today ? t("today") : paper.examDate === addDays(today, 1) ? t("tomorrow") : null;
          return (
            <FTap key={`${paper.examDate}-${i}`} onPress={onOpen} style={[styles.tile, { borderRadius: k.radius, backgroundColor: colors.tile }]}>
              <FText variant="skyNoteStrong" tint={colors.main} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {format.date(paper.examDate)}
              </FText>
              <View style={styles.icon}>
                <SubjectIcon name={paper.subjectName} size={42} />
              </View>
              <FText variant="skyNoteStrong" tint={sky.ink} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {paper.subjectName}
              </FText>
              {near ? (
                <View style={[styles.tag, { borderRadius: k.tagRadius, backgroundColor: colors.main }]}>
                  <FText variant="skyTiny" tint={sky.white} maxFontSizeMultiplier={1.1}>
                    {near}
                  </FText>
                </View>
              ) : (
                <FText variant="skySmall" tint={k.teacher} maxFontSizeMultiplier={1.1}>
                  {format.time(paper.startTime)}
                </FText>
              )}
            </FTap>
          );
        })}
      </ScrollView>
    </FBox>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { paddingBottom: 14 },
  head: { flexDirection: "row", alignItems: "baseline", gap: 12, paddingTop: 18, paddingBottom: 11, paddingLeft: 20, paddingRight: 18 },
  rail: { gap: GAP, paddingHorizontal: EDGE },
  tile: { flexGrow: 1, minWidth: 94, maxWidth: 190, minHeight: 126, alignItems: "center", paddingTop: 10, paddingBottom: 10, paddingHorizontal: 10, borderCurve: "continuous" },
  icon: { marginTop: 4, marginBottom: 4 },
  faded: { opacity: 0.45 },
  tag: { paddingHorizontal: 9, paddingVertical: 2, marginTop: 2 },
  now: { width: 184, maxWidth: 184, alignItems: "stretch", paddingHorizontal: 14, paddingTop: 11 },
  nowTop: { flexDirection: "row", alignItems: "flex-start", marginBottom: 1 },
  nowIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -3 },
  bar: { height: 7, marginTop: 7, overflow: "hidden" },
  fill: { height: "100%" },
  break: { width: BREAK, alignItems: "center", justifyContent: "center" },
  breakText: { width: 116, maxWidth: 116, transform: [{ rotate: "-90deg" }] },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 14 },
  teacher: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, paddingTop: 14, borderTopWidth: 1 },
  sheetRows: { marginTop: 10, marginLeft: -16, marginRight: -14 },
});
