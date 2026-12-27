import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";

import { CalendarPage, Glyph } from "../../art";
import { SubjectIcon } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { changeFrom, daysUntil, isNewResult, nextPaper, paperDone, wholePercent } from "../../lib/exams";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBox, FMascot, FMenu, FSegment, FSkyEmpty, FSkyScreen, FTap, FText } from "../../ui";
import type { FMenuItem } from "../../ui";
import { AdmitCard, ReportCard } from "./documents";
import type { DownloadState } from "./documents";
import { PaperList, PaperSheet } from "./papers";
import type { Now } from "./papers";
import { Hero, HeroNote, HeroWord, ResultHero, SubjectColumns } from "./result";
import type { Child, Entry, Paper, Published, Tab } from "./types";

/** A term's or the year's result has no papers of its own. */
export const hasPapers = (entry: Entry) => (entry.exam?.paperCount ?? 0) > 0;

/**
 * Family Exams, drawn. It has no queries of its own, so the preview can show
 * every situation. The title chooses the exam; the top says its one fact:
 * the percentage, how many days are left, or the next paper.
 */
export function ExamsView({
  entries,
  entry,
  onPick,
  tab,
  onTab,
  papers,
  papersSlot,
  seen,
  onOpenResult,
  now,
  child,
  label,
  reportDownload,
  admitDownload,
  onBack,
  notice,
  onRefresh,
  refreshing,
  bottomSpace,
  open,
}: {
  entries: readonly Entry[];
  entry: Entry;
  onPick: (key: string) => void;
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** The chosen exam's date sheet, once read. */
  papers: readonly Paper[] | undefined;
  /** Shown in the papers' place while they load or when they failed. */
  papersSlot?: ReactNode;
  seen: ReadonlySet<string>;
  /** "See result" was pressed for this card. */
  onOpenResult: (cardId: string) => void;
  now: Now;
  child: Child;
  /** The child's first name, when the family has more than one. */
  label: string | null;
  reportDownload?: DownloadState;
  admitDownload?: DownloadState;
  onBack?: () => void;
  notice?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomSpace?: number;
  /** What the preview starts with open. */
  open?: "menu" | "paper";
}) {
  const { t } = useTranslation("exams");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const { fontScale } = useWindowDimensions();
  const [menu, setMenu] = useState<number | null>(open === "menu" ? 96 : null);
  const picker = useRef<View>(null);
  const [paperAt, setPaperAt] = useState(open === "paper" ? 0 : null);
  // Kept while the sheet slides away, so it does not go blank first.
  const [shownPaper, setShownPaper] = useState(0);
  const [lifted, setLifted] = useState<string | null>(null);

  const { exam, result } = entry;
  const both = result !== null && hasPapers(entry);
  const shows: Tab = result === null ? "dates" : both ? tab : "results";
  const published: Published | null = result?.state === "published" ? result : null;
  const fresh = isNewResult(result, seen, now.today);

  const pick = (key: string) => {
    setMenu(null);
    setPaperAt(null);
    onPick(key);
  };
  const openPaper = (index: number) => {
    setShownPaper(index);
    setPaperAt(index);
  };

  // ---- Dates

  const ahead = entry.group === "coming";
  const next = ahead && papers ? nextPaper(papers, now.today, now.clock) : null;
  const daysLeft = ahead && exam?.firstDate ? daysUntil(exam.firstDate, now.today) : null;
  // From the first paper's own day, the next paper matters more than the count.
  const during = ahead && (exam?.state === "ongoing" || (daysLeft !== null && daysLeft <= 0));

  const datesHero = () => {
    if (!exam || !hasPapers(entry)) {
      return (
        <Hero art={<FMascot size={92} mood="calm" />}>
          <HeroWord long>{t("sheet.noDates")}</HeroWord>
          <HeroNote>{t("sheet.noDatesBody")}</HeroNote>
        </Hero>
      );
    }
    if (!ahead && result === null) {
      const state = exam.state === "results_out" ? "missing" : "checking";
      return (
        <Hero>
          <HeroWord long>{t(`${state}.title`)}</HeroWord>
          <HeroNote>{t(`${state}.body`)}</HeroNote>
        </Hero>
      );
    }
    if (during && next) return <NextPaperHero paper={next} today={now.today} />;
    if (daysLeft !== null && daysLeft > 0) {
      return (
        <Hero art={exam.firstDate ? <CalendarPage month={format.month(exam.firstDate, "short").toUpperCase()} day={format.day(exam.firstDate)} size={104} /> : null}>
          <HeroWord>{daysLeft === 1 ? t("sheet.tomorrow") : t("sheet.days", { count: daysLeft })}</HeroWord>
          <HeroNote>{daysLeft === 1 ? format.dateRange(exam.firstDate, exam.lastDate) : t("sheet.untilFirst", { dates: format.dateRange(exam.firstDate, exam.lastDate) })}</HeroNote>
        </Hero>
      );
    }
    // During the exam, before its papers have been read.
    if (during && !papers) {
      return (
        <Hero>
          <HeroWord>{t("value.onNow")}</HeroWord>
          <HeroNote>{format.dateRange(exam.firstDate, exam.lastDate)}</HeroNote>
        </Hero>
      );
    }
    return (
      <Hero>
        <HeroWord>{t("sheet.allDone")}</HeroWord>
        <HeroNote>{format.dateRange(exam.firstDate, exam.lastDate)}</HeroNote>
      </Hero>
    );
  };

  // ---- Results

  const resultsHero = () => {
    if (!published) {
      return (
        <Hero>
          <HeroWord>{t("held.title")}</HeroWord>
        </Hero>
      );
    }
    if (fresh) {
      return (
        <Hero>
          <HeroWord long>{t("fresh.title")}</HeroWord>
          <HeroNote>{t("fresh.subjects", { count: published.subjects.length })}</HeroNote>
        </Hero>
      );
    }
    return <ResultHero result={published} note={resultNote(published)} />;
  };

  const resultNote = (r: Published): string | null => {
    const [a, b] = r.madeOf;
    if (a && r.kind !== "exam") {
      if (!b) return t("madeOf.one", { a });
      return r.madeOf.length === 2 ? t("madeOf.two", { a, b }) : t("madeOf.many", { a, b, count: r.madeOf.length - 2 });
    }
    const change = changeFrom(entries, entry.key);
    if (!change) return null;
    if (change.change === 0) return t("change.same", { name: change.name });
    return t(change.change > 0 ? "change.up" : "change.down", { value: Math.abs(change.change), name: change.name });
  };

  const hue: SkyHue = shows === "results" ? "blue" : during ? "green" : ahead ? "violet" : result === null ? "blue" : "violet";

  // ---- The chooser

  const menuValue = (e: Entry): string | null => {
    if (e.result) {
      if (e.result.state === "withheld") return t("value.onHold");
      if (isNewResult(e.result, seen, now.today)) return t("value.new");
      return e.result.percent !== null ? format.percent(wholePercent(e.result.percent), 0) : e.result.grade;
    }
    if (!e.exam) return null;
    if (e.exam.state === "ongoing") return t("value.onNow");
    if (e.exam.state === "marks_being_checked") return t("value.checking");
    if (e.exam.state === "results_out" || !e.exam.firstDate) return null;
    const days = daysUntil(e.exam.firstDate, now.today);
    return days <= 0 ? t("value.today") : t("value.days", { count: days });
  };
  const menuItems: FMenuItem[] = entries.map((e, i) => {
    const value = menuValue(e);
    return {
      key: e.key,
      label: e.name,
      note: e.exam?.firstDate ? format.dateRange(e.exam.firstDate, e.exam.lastDate) : undefined,
      heading: entries[i - 1]?.group === e.group ? undefined : t(`group.${e.group}`),
      selected: e.key === entry.key,
      value: value ? (
        <FText variant="skyNoteStrong" tint={e.key === entry.key ? sky.hue[hue].fg : sky.soft}>
          {value}
        </FText>
      ) : undefined,
    };
  });
  const opens = entries.length > 1;

  // A long name, or large system text, takes the whole line, and the tabs go under it.
  const long = both && (entry.name.length > 13 || fontScale > 1.1);
  const tabs = both ? (
    <FSegment
      testID="exams-tab"
      onSky
      value={shows}
      onChange={onTab}
      options={[
        { key: "results", label: t("tab.results") },
        { key: "dates", label: t("tab.dates") },
      ]}
      style={long ? undefined : styles.segment}
    />
  ) : null;

  const top = (
    <View>
      <View style={styles.head}>
        {onBack ? (
          <FTap testID="exams-back" label={t("back")} onPress={onBack} style={styles.back}>
            <Glyph name="left" color={sky.white} />
          </FTap>
        ) : null}
        <View ref={picker} collapsable={false} style={styles.grow}>
          <FTap
            testID="exams-pick"
            label={entry.name}
            hint={opens ? t("choose") : undefined}
            disabled={!opens}
            onPress={() => picker.current?.measureInWindow((_x, y, _w, height) => setMenu(y + height + 4))}
            style={styles.pick}
          >
            <View style={styles.shrink}>
              {label ? (
                <FText variant="skySmall" tint={sky.onSkySoft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {label}
                </FText>
              ) : null}
              <FText variant="skyTitle" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {entry.name}
              </FText>
            </View>
            {opens ? (
              <View style={styles.shut}>
                <Glyph name="down" color={sky.white} />
              </View>
            ) : null}
          </FTap>
        </View>
        {long ? null : tabs}
      </View>
      {long ? tabs : null}
      {notice}
      {shows === "results" ? resultsHero() : datesHero()}
    </View>
  );

  return (
    <>
      <FSkyScreen testID="family-exams" hue={hue} top={top} onRefresh={onRefresh} refreshing={refreshing} bottomSpace={bottomSpace}>
        {shows === "results" ? (
          published ? (
            <>
              <SubjectColumns
                key={published.id}
                result={published}
                closed={fresh}
                lift={lifted === published.id}
                onOpen={() => {
                  setLifted(published.id);
                  onOpenResult(published.id);
                }}
              />
              {fresh ? null : (
                <>
                  {published.remark ? (
                    <FBox testID="exams-remark" style={styles.remark}>
                      <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header">
                        {t("remark")}
                      </FText>
                      <FText variant="skyRow" tint={sky.ink} style={styles.remarkText}>
                        {published.remark}
                      </FText>
                    </FBox>
                  ) : null}
                  <ReportCard result={published} child={child} download={reportDownload} />
                </>
              )}
            </>
          ) : (
            <FSkyEmpty testID="exams-held" title={t("held.heading")} body={t("held.body")} />
          )
        ) : hasPapers(entry) ? (
          papers ? (
            <>
              <PaperList papers={papers} now={now} over={!ahead} hue={hue} note={exam?.term?.name} onPick={openPaper} />
              {ahead && papers.some((p) => !paperDone(p, now.today, now.clock)) ? (
                <AdmitCard name={entry.name} papers={papers} child={child} hue={hue} download={admitDownload} />
              ) : null}
            </>
          ) : (
            papersSlot
          )
        ) : null}
      </FSkyScreen>
      <FMenu testID="exams-menu" open={menu !== null} top={menu ?? 96} onClose={() => setMenu(null)} items={menuItems} onPick={pick} hue={hue} />
      <PaperSheet paper={papers?.[shownPaper] ?? null} visible={paperAt !== null} onClose={() => setPaperAt(null)} />
    </>
  );
}

/** While an exam is on: the next paper, when and where. */
function NextPaperHero({ paper, today }: { paper: Paper; today: string }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const days = daysUntil(paper.examDate, today);
  const time = format.time(paper.startTime);
  // "12" needs the word before it; "Science lab" already says what it is.
  const room = paper.venue === null ? null : /^\d/.test(paper.venue) ? t("sheet.roomNumber", { room: paper.venue }) : paper.venue;
  const when =
    days > 1
      ? room
        ? t("sheet.when.dayRoom", { day: format.weekdayLong(paper.examDate), time, room })
        : t("sheet.when.day", { day: format.weekdayLong(paper.examDate), time })
      : days === 1
        ? room
          ? t("sheet.when.tomorrowRoom", { time, room })
          : t("sheet.when.tomorrow", { time })
        : room
          ? t("sheet.when.todayRoom", { time, room })
          : t("sheet.when.today", { time });
  return (
    <Hero
      art={
        <View style={[styles.tile, { backgroundColor: sky.white, borderRadius: sky.card.radius }]}>
          <SubjectIcon name={paper.subjectName} size={66} />
        </View>
      }
    >
      <HeroWord>{paper.subjectName}</HeroWord>
      <HeroNote>{when}</HeroNote>
    </Hero>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  back: { width: 44, height: 44, marginLeft: -8, marginRight: -8, alignItems: "center", justifyContent: "center" },
  pick: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, maxWidth: "100%", minHeight: 48, paddingHorizontal: 4 },
  segment: { width: 158 },
  shut: { flexShrink: 0 },
  tile: { width: 96, height: 96, alignItems: "center", justifyContent: "center" },
  remark: { marginTop: 14, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18 },
  remarkText: { marginTop: 6 },
});
