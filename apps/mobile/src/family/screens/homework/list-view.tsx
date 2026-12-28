import { useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { Notebook } from "../../art/homework";
import { SubjectIcon } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { addDays, isoOf, mondayOf, weekdayOf } from "../../lib/days";
import { around, dayMark, dayOf, dueDay, landingDay, openingDay, weekDays, weekSpan } from "../../lib/homework";
import type { Day, DayMark, HomeworkItem } from "../../lib/homework";
import { Enter } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBox, FBoxLabel, FSkyButton, FSkyEmpty, FSkyHero, FSkyNote, FSkyScreen, FSkyWord, FTap, FText } from "../../ui";
import { useHomeworkWords } from "./use-words";

/** Later homework shown before "Show all". */
const LATER = 4;

/**
 * Family Homework, drawn; it has no queries, so the preview can show every
 * situation. A week of days on the sky, the picked day's count, and its
 * homework below. Under the day it opens on: late and sent-back work, news
 * from teachers, and what comes later.
 */
export function HomeworkListView({
  items,
  now,
  onOpen,
  closed,
  label,
  notice,
  onRefresh,
  refreshing,
  bottomSpace,
  startDay,
}: {
  items: readonly HomeworkItem[];
  now: Date;
  onOpen: (item: HomeworkItem) => void;
  /** Days the school is closed, with the holiday's name where it has one. */
  closed: ReadonlyMap<string, string | null>;
  /** The child's first name, when the family has more than one. */
  label: string | null;
  notice?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomSpace?: number;
  /** The preview's first day. */
  startDay?: string;
}) {
  const { t } = useTranslation("homework");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const words = useHomeworkWords(now);
  const opens = openingDay(items, now);
  const [picked, setPicked] = useState<string | null>(startDay ?? null);
  const [allLater, setAllLater] = useState(false);

  const iso = picked ?? opens;
  const monday = mondayOf(iso);
  const thisMonday = mondayOf(isoOf(now));
  const span = weekSpan(items, now);
  const day = dayOf(items, iso, now);
  const free = closed.has(iso) && day.items.length === 0;
  const more = iso === opens ? around(items, iso, now) : { care: [], news: [], later: [] };

  const title =
    monday === thisMonday
      ? t("week.this")
      : monday === addDays(thisMonday, 7)
        ? t("week.next")
        : monday === addDays(thisMonday, -7)
          ? t("week.last")
          : format.dateRange(monday, addDays(monday, 5));
  const turn = (by: number) => setPicked(landingDay(items, addDays(monday, by * 7), now));

  const today = isoOf(now);
  const forDay = iso === today ? t("top.today") : iso === addDays(today, 1) ? t("top.tomorrow") : t("top.date", { date: format.date(iso, "weekdayDayMonth") });
  const word = day.left ? t("top.left", { count: day.left }) : day.missed ? t("top.missed", { count: day.missed }) : day.items.length ? t("top.done") : free ? t("top.holiday") : t("top.none");
  const note = day.left && day.minutes ? t("top.takes", { when: forDay, time: format.duration(day.minutes) }) : free ? (closed.get(iso) ?? forDay) : forDay;
  const hue: SkyHue = day.marks.includes("care") ? "orange" : day.left || !day.items.length ? "blue" : day.missed ? "red" : "green";

  const top = (
    <View>
      <View style={styles.head}>
        <View style={styles.grow}>
          {label ? (
            <FText variant="skySmall" tint={sky.onSkySoft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
              {label}
            </FText>
          ) : null}
          <FText variant="skyTitle" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.1} accessibilityRole="header">
            {title}
          </FText>
        </View>
        <Turn name="left" label={t("week.before")} disabled={monday <= span.first} onPress={() => turn(-1)} />
        <Turn name="right" label={t("week.after")} disabled={monday >= span.last} onPress={() => turn(1)} />
      </View>
      {notice}
      <Enter key={monday} style={styles.week}>
        {weekDays(items, monday).map((d) => (
          <DayButton key={d} day={dayOf(items, d, now)} on={d === iso} isToday={d === today} closed={closed.has(d)} onPress={() => setPicked(d)} />
        ))}
      </Enter>
      <FSkyHero compact art={day.items.length ? <Notebook total={day.items.length} done={day.done} width={96} /> : null}>
        <FSkyWord testID="homework-top">{word}</FSkyWord>
        <FSkyNote>{note}</FSkyNote>
      </FSkyHero>
    </View>
  );

  const later = allLater ? more.later : more.later.slice(0, LATER);
  return (
    <FSkyScreen testID="family-homework" hue={hue} top={top} onRefresh={onRefresh} refreshing={refreshing} bottomSpace={bottomSpace}>
      {day.items.length ? (
        <Enter key={iso}>
          <Rows items={day.items} now={now} onOpen={onOpen} dim={day.left > 0} words={words} />
        </Enter>
      ) : (
        <FSkyEmpty
          testID="homework-none"
          title={items.length === 0 ? t("empty.never") : free ? t("top.none") : t("empty.day")}
          body={items.length === 0 ? t("empty.neverBody") : free ? t("empty.holidayBody") : t("empty.dayBody")}
        />
      )}
      {more.care.length ? (
        <>
          <FBoxLabel title={t("list.care")} />
          <Rows items={more.care} now={now} onOpen={onOpen} words={words} />
        </>
      ) : null}
      {more.news.length ? (
        <>
          <FBoxLabel title={t("list.news")} />
          <Rows items={more.news} now={now} onOpen={onOpen} words={words} dated />
        </>
      ) : null}
      {later.length ? (
        <>
          <FBoxLabel title={t("list.later")} />
          <Rows items={later} now={now} onOpen={onOpen} words={words} dated />
          {more.later.length > later.length ? (
            <FSkyButton testID="homework-all-later" look="soft" label={t("list.all", { count: more.later.length })} onPress={() => setAllLater(true)} style={styles.all} />
          ) : null}
        </>
      ) : null}
    </FSkyScreen>
  );
}

function Turn({ name, label, disabled, onPress }: { name: "left" | "right"; label: string; disabled: boolean; onPress: () => void }) {
  const { sky } = useFamilyTheme();
  return (
    <FTap testID={`homework-week-${name}`} label={label} disabled={disabled} onPress={onPress} hitSlop={4} style={[styles.turn, { backgroundColor: sky.inset, borderRadius: sky.round.button, opacity: disabled ? 0.4 : 1 }]}>
      <Glyph name={name} size={20} weight={2.4} color={sky.white} />
    </FTap>
  );
}

function DayButton({ day, on, isToday, closed, onPress }: { day: Day; on: boolean; isToday: boolean; closed: boolean; onPress: () => void }) {
  const { t } = useTranslation("homework");
  const { t: tc } = useTranslation();
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const c = sky.homework;
  const dots = on ? c.dot.onWhite : c.dot.onSky;
  const fg = on ? sky.ink : sky.white;
  const name = format.fullDay(day.iso);
  const allDone = day.items.length > 0 && day.left === 0 && day.missed === 0;
  const label = day.left
    ? t("week.left", { day: name, count: day.left })
    : day.missed
      ? t("week.missed", { day: name, count: day.missed })
      : day.items.length
        ? t("week.done", { day: name })
        : t(closed ? "week.holiday" : "week.none", { day: name });
  return (
    <FTap
      testID={`homework-day-${day.iso}`}
      role="tab"
      state={{ selected: on }}
      label={label}
      onPress={onPress}
      style={[styles.day, { borderRadius: c.dayRadius, opacity: closed && !on && !day.items.length ? 0.6 : 1 }, on ? { backgroundColor: sky.white } : null]}
    >
      <FText variant="skySmall" tint={fg} numberOfLines={1} maxFontSizeMultiplier={1.05}>
        {isToday ? t("day.today") : tc(`weekdayShort.${weekdayOf(day.iso)}`)}
      </FText>
      <FText variant="skyHeading" tint={fg} maxFontSizeMultiplier={1.05}>
        {format.day(day.iso)}
      </FText>
      <View style={styles.dots}>
        {allDone ? <Glyph name="tick" size={14} weight={3.4} color={dots.done} /> : [...day.marks].reverse().slice(-5).map((mark, i) => <Dot key={i} mark={mark} colors={dots} />)}
      </View>
    </FTap>
  );
}

function Dot({ mark, colors }: { mark: DayMark; colors: Record<DayMark, string> }) {
  const { dotRadius } = useFamilyTheme().sky.homework;
  return <View style={[styles.dot, { borderRadius: dotRadius }, mark === "open" ? { borderWidth: 1.5, borderColor: colors.open } : { backgroundColor: colors[mark] }]} />;
}

type Words = ReturnType<typeof useHomeworkWords>;

function Rows({ items, now, onOpen, words, dated = false, dim = false }: { items: readonly HomeworkItem[]; now: Date; onOpen: (item: HomeworkItem) => void; words: Words; dated?: boolean; dim?: boolean }) {
  return (
    <FBox style={styles.rows}>
      {items.map((item, i) => (
        <HomeworkRow key={item.studentAssignmentId} item={item} first={i === 0} words={words} dated={dated} quiet={dim && dayMark(item, now) === "done"} onPress={() => onOpen(item)} />
      ))}
    </FBox>
  );
}

/** One homework in a list. Home shows the same row. */
export function HomeworkRow({ item, first, words, dated = false, quiet = false, onPress }: { item: HomeworkItem; first: boolean; words: Words; dated?: boolean; quiet?: boolean; onPress: () => void }) {
  const { t } = useTranslation("homework");
  const { t: tc } = useTranslation();
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const pill = words.pill(item);
  const replied = item.newReplies > 0;
  const iso = dueDay(item);
  return (
    <FTap testID={`homework-row-${item.studentAssignmentId}`} onPress={onPress} scaleTo={0.985} style={styles.row}>
      {first ? null : <View style={[styles.rule, { backgroundColor: sky.line }]} />}
      {dated ? (
        <View accessible accessibilityLabel={words.day(iso)} style={styles.lead}>
          <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
            {tc(`weekdayShort.${weekdayOf(iso)}`)}
          </FText>
          <FText variant="skyHeading" tint={sky.ink} maxFontSizeMultiplier={1.1}>
            {format.day(iso)}
          </FText>
        </View>
      ) : (
        <View style={styles.lead}>
          <SubjectIcon name={item.subjectName} size={42} />
        </View>
      )}
      <View style={styles.grow}>
        <View style={styles.name}>
          <FText variant={quiet ? "skyRow" : "skyRowStrong"} tint={quiet ? sky.soft : sky.ink} numberOfLines={2} style={styles.shrink}>
            {item.title}
          </FText>
          {item.isNew ? <View accessible accessibilityLabel={t("new")} style={[styles.fresh, { backgroundColor: sky.button.blue.bg, borderRadius: sky.homework.dotRadius }]} /> : null}
        </View>
        <FText variant={replied ? "skyNoteStrong" : "skyNote"} tint={replied ? sky.button.soft.fg : sky.soft} numberOfLines={2}>
          {replied ? t("row.replied", { name: item.teacherName }) : words.about(item)}
        </FText>
      </View>
      <Pill text={pill.text} look={pill.look} />
    </FTap>
  );
}

export function Pill({ text, look }: { text: string; look: ReturnType<Words["pill"]>["look"] }) {
  const { homework } = useFamilyTheme().sky;
  const paint = homework.pill[look];
  return (
    <View style={[styles.pill, { backgroundColor: paint.bg, borderRadius: homework.pillRadius }]}>
      <FText variant="skyNoteStrong" tint={paint.fg} numberOfLines={1} maxFontSizeMultiplier={1.15}>
        {text}
      </FText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingLeft: 4 },
  turn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  week: { flexDirection: "row", marginTop: 8 },
  day: { flex: 1, alignItems: "center", paddingTop: 9, paddingBottom: 8, borderCurve: "continuous" },
  dots: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, height: 15, marginTop: 2 },
  dot: { width: 7, height: 7 },
  rows: { paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 72, paddingLeft: 16, paddingRight: 14, paddingVertical: 10 },
  rule: { position: "absolute", left: 72, right: 16, top: 0, height: 1 },
  lead: { width: 42, alignItems: "center" },
  name: { flexDirection: "row", alignItems: "flex-start", gap: 7 },
  // Level with the first line of the title, however many there are.
  fresh: { width: 8, height: 8, marginTop: 8 },
  pill: { paddingHorizontal: 10, paddingVertical: 5, flexShrink: 0, maxWidth: 124 },
  all: { marginTop: 10 },
});
