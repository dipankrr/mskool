import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { StatusPill } from "../../components/status-pill";
import { ThemedText } from "../../components/themed-text";
import { examCopy as c } from "../../lib/exam-copy";
import { printCopy } from "../../lib/print-copy";
import { countBySegment, isEntryOpen, matchesSegment, sortExams } from "../../lib/exams";
import type { ExamSegment } from "../../lib/exams";
import { classesLine, completeCount, dayTile, holdingUp, placedOnly, shortRange } from "../../lib/exam-view";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { ChipRow } from "../exams/chip-row";
import { pal } from "../exams/palette";
import { stageLabel, stageTone } from "../exams/meta";
import type { ExamListRow } from "../exams/types";
import {
  useClassSubjectNames,
  useExamList,
  useExamProgress,
  useExamScope,
  useExamSections,
  useMyOpenPapers,
} from "../exams/use-exam-data";
import { AREAS } from "./areas";
import { Head, Hero, HeroButtons, Panel, Ring, Row, caution, neutral } from "./parts";
import type { Hue } from "./parts";

const look = AREAS.exams;

/** The chip picked last, kept while the app runs. A fresh start shows All. */
let lastSegment: ExamSegment = "all";

/**
 * Exams in More: the session's exam list lives here (there is no second list
 * screen). The running exam leads as the hero, then what waits on the caller,
 * then every exam of the session behind filter chips, then the few setup
 * doors. A school has about ten exams, so the list is never cut short.
 *
 * A teacher sees the same screen counted from their side: the hero and the
 * Needs you rows are their own papers.
 */
export function ExamsArea() {
  const scope = useExamScope();
  const list = useExamList();
  const names = useClassSubjectNames();
  const papers = useMyOpenPapers();
  const [segment, setSegment] = useState<ExamSegment>(lastSegment);

  const rows = sortExams(list.data ?? []);
  const open = rows.filter((row) => isEntryOpen(row.status));
  const lead = open[0] ?? rows.find((row) => row.status === "scheduled" || row.status === "ongoing") ?? null;
  const leadOpen = lead !== null && isEntryOpen(lead.status);
  // The office counts the whole exam; a teacher counts their own papers.
  const office = scope.canUpdate;
  const progress = useExamProgress(lead?.id ?? null, leadOpen && office);
  const sections = useExamSections(leadOpen && office);

  if (list.isPending && scope.addressable) {
    return (
      <View style={styles.loading} testID="more-exams-loading">
        <Skeleton height={170} />
        <Skeleton height={90} />
        <Skeleton height={220} />
      </View>
    );
  }
  if (list.isError) {
    return <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="more-exams-error" />;
  }

  const myOpen = papers.data?.open ?? [];
  const mineIn = (examId: string) => myOpen.filter((paper) => paper.examId === examId);
  const leadMine = lead ? mineIn(lead.id) : [];
  const myLeft = myOpen.filter((paper) => paper.entered < paper.students);
  const sectioned = new Set((sections.data ?? []).map((row) => row.classId));
  const leadComplete = progress.data ? completeCount(placedOnly(progress.data.rows, sectioned)) : null;
  const leadHolding = progress.data ? holdingUp(progress.data.rows) : [];

  const openHub = (examId: string) => router.push({ pathname: "/exams/[examId]", params: { examId } });
  const openPaper = (examId: string, scheduleId: string, sectionId: string) =>
    router.push({ pathname: "/exams/[examId]/paper/[scheduleId]", params: { examId, scheduleId, sectionId } });

  const classNames = (row: ExamListRow) =>
    [...row.scheduledClassIds]
      .sort((a, b) => names.classOrder(a) - names.classOrder(b))
      .map((id) => names.className(id))
      .filter((name): name is string => Boolean(name));

  // ---- hero -----------------------------------------------------------------
  const continuePaper = leadMine.find((paper) => paper.entered < paper.students) ?? null;
  const leadMineDone = leadMine.filter((paper) => paper.entered >= paper.students).length;
  const teacherHero = leadOpen && !office && leadMine.length > 0;

  const hero = lead ? (
    <Hero
      h0={look.h0}
      h1={look.h1}
      kicker={
        teacherHero
          ? c.area.yourPapers(lead.name)
          : `${leadOpen ? c.area.runningNow : c.area.comingUp} · ${lead.termName}`
      }
      title={teacherHero ? c.area.ofEntered(leadMineDone, leadMine.length) : lead.name}
      sub={
        teacherHero
          ? stageLabel(lead.status)
          : [stageLabel(lead.status), shortRange(lead.firstDate, lead.lastDate)].filter(Boolean).join(" · ")
      }
      aside={
        teacherHero ? (
          <Ring value={Math.round((leadMineDone / leadMine.length) * 100)} label={c.area.papersWord} />
        ) : leadComplete && leadComplete.total > 0 ? (
          <Ring
            value={Math.round((leadComplete.done / leadComplete.total) * 100)}
            label={c.area.ofPapers(leadComplete.done, leadComplete.total)}
          />
        ) : null
      }
      testID="more-exams-hero"
    >
      <HeroButtons
        ink={look.h0}
        buttons={[
          continuePaper
            ? {
                key: "continue",
                label: c.area.continuePaper(`${continuePaper.subjectName} ${continuePaper.className.replace(/^Class\s+/i, "")}-${continuePaper.sectionName}`),
                icon: "marks",
                onPress: () => openPaper(continuePaper.examId, continuePaper.scheduleId, continuePaper.sectionId),
              }
            : { key: "open", label: c.area.openExam, icon: "exams", onPress: () => openHub(lead.id) },
        ]}
      />
    </Hero>
  ) : (
    <Hero
      h0={look.h0}
      h1={look.h1}
      kicker={c.area.thisSession}
      title={rows.length > 0 ? c.area.noneRunning : c.area.noExams}
      sub={rows.length > 0 ? c.area.countThisSession(rows.length) : c.area.createFirstSub}
      testID="more-exams-hero"
    >
      {scope.canCreate ? (
        <HeroButtons
          ink={look.h0}
          buttons={[{ key: "create", label: c.area.createExam, icon: "add", onPress: () => router.push("/exams/exam-form") }]}
        />
      ) : null}
    </Hero>
  );

  // ---- needs you ------------------------------------------------------------
  const needs: {
    key: string;
    icon: "marks" | "checkCircle" | "edit" | "exams";
    hue: Hue;
    title: string;
    meta: string;
    action: { label: string; onPress: () => void };
  }[] = [];
  if (office && lead && leadOpen && leadHolding.length > 0) {
    needs.push({
      key: "holding",
      icon: "exams",
      hue: caution,
      title: c.area.papersOpen(leadHolding.length),
      meta: c.area.papersOpenMeta(lead.name, leadHolding.reduce((n, h) => n + h.left, 0)),
      action: { label: c.area.see, onPress: () => openHub(lead.id) },
    });
  }
  for (const paper of myLeft.slice(0, 3)) {
    needs.push({
      key: `paper-${paper.scheduleId}-${paper.sectionId}`,
      icon: "marks",
      hue: { fg: pal.act.fg, bg: pal.act.bg },
      title: `${paper.subjectName} · ${paper.className.replace(/^Class\s+/i, "")}-${paper.sectionName}`,
      meta:
        paper.entered === 0
          ? c.area.notStarted(paper.examName, paper.students)
          : c.area.leftOf(paper.examName, paper.students - paper.entered, paper.entered, paper.students),
      action: { label: c.area.enter, onPress: () => openPaper(paper.examId, paper.scheduleId, paper.sectionId) },
    });
  }
  if (scope.canVerify) {
    for (const row of rows.filter((exam) => exam.status === "under_verification")) {
      needs.push({
        key: `verify-${row.id}`,
        icon: "checkCircle",
        hue: caution,
        title: c.area.verify(row.name),
        meta: c.area.verifyMeta(row.termName),
        action: { label: c.area.verifyAction, onPress: () => openHub(row.id) },
      });
    }
  }
  if (office) {
    for (const row of rows.filter((exam) => exam.status === "draft")) {
      needs.push(
        row.paperCount === 0
          ? {
              key: `draft-${row.id}`,
              icon: "edit",
              hue: neutral,
              title: c.area.noPapers(row.name),
              meta: c.area.noPapersMeta,
              action: { label: c.area.setUp, onPress: () => openHub(row.id) },
            }
          : {
              key: `draft-${row.id}`,
              icon: "edit",
              hue: neutral,
              title: c.area.stillDraft(row.name),
              meta: c.area.stillDraftMeta(row.paperCount),
              action: { label: c.area.open, onPress: () => openHub(row.id) },
            },
      );
    }
  }

  // ---- the list -------------------------------------------------------------
  const counts = countBySegment(rows);
  const visible = rows.filter((row) => matchesSegment(row.status, segment));
  const chips = [
    { value: "all" as const, label: c.area.chips.all(counts.all), testID: "more-exams-chip-all" },
    { value: "open" as const, label: c.area.chips.open(counts.open), testID: "more-exams-chip-open" },
    { value: "upcoming" as const, label: c.area.chips.upcoming(counts.upcoming), testID: "more-exams-chip-upcoming" },
    { value: "published" as const, label: c.area.chips.published(counts.published), testID: "more-exams-chip-published" },
  ];

  const rowMeta = (row: ExamListRow): string => {
    const range = shortRange(row.firstDate, row.lastDate);
    if (row.paperCount === 0) return c.area.metaNoPapers;
    const mine = mineIn(row.id);
    if (!office && isEntryOpen(row.status) && mine.length > 0) {
      return [range, c.area.youHave(mine.length)].filter(Boolean).join(" · ");
    }
    if (row.status === "published" || row.status === "locked") {
      return [range, c.area.publishedOf(row.publishedClasses, row.scheduledClasses)].filter(Boolean).join(" · ");
    }
    return [range, classesLine(classNames(row)), row.status === "draft" || row.status === "scheduled" ? c.area.paperCount(row.paperCount) : null]
      .filter(Boolean)
      .join(" · ");
  };

  const rowBar = (row: ExamListRow): { pct: number; left: string; right: string | null } | null => {
    if (!isEntryOpen(row.status)) return null;
    if (!office) {
      const mine = mineIn(row.id);
      if (mine.length === 0) return null;
      const done = mine.filter((paper) => paper.entered >= paper.students).length;
      return { pct: done / mine.length, left: c.area.yourDone(done, mine.length), right: null };
    }
    if (row.id !== lead?.id || !leadComplete || leadComplete.total === 0) return null;
    return {
      pct: leadComplete.done / leadComplete.total,
      left: c.area.papersComplete(leadComplete.done, leadComplete.total),
      right: leadComplete.done < leadComplete.total ? c.area.leftCount(leadComplete.total - leadComplete.done) : null,
    };
  };

  return (
    <View>
      {hero}

      {needs.length > 0 ? (
        <>
          <Head title={c.area.needsYou} count={needs.length} />
          <Panel testID="more-exams-needs">
            {needs.slice(0, 5).map((need, index) => (
              <Row
                key={need.key}
                first={index === 0}
                icon={need.icon}
                hue={need.hue}
                title={need.title}
                meta={need.meta}
                action={need.action}
              />
            ))}
          </Panel>
        </>
      ) : null}

      {rows.length > 0 ? (
        <>
          <Head
            title={c.area.thisSession}
            link={scope.canCreate ? { label: c.area.newExam, onPress: () => router.push("/exams/exam-form") } : null}
          />
          <View style={styles.chips}>
            <ChipRow
              label={c.area.chipsLabel}
              value={segment}
              options={chips}
              onChange={(next) => {
                lastSegment = next;
                setSegment(next);
              }}
            />
          </View>
          <Panel testID="more-exams-list">
            {visible.length === 0 ? (
              <View style={styles.emptySegment}>
                <ThemedText variant="meta" color={colors.muted}>
                  {c.area.segmentEmpty}
                </ThemedText>
              </View>
            ) : (
              visible.map((row, index) => (
                <ExamListItem
                  key={row.id}
                  first={index === 0}
                  row={row}
                  live={isEntryOpen(row.status)}
                  meta={rowMeta(row)}
                  bar={rowBar(row)}
                  onPress={() => openHub(row.id)}
                />
              ))
            )}
          </Panel>
        </>
      ) : null}

      <Head title={printCopy.title} />
      <Panel>
        <Row
          first
          icon="admitCard"
          hue={{ fg: look.h0, bg: look.tint }}
          title={printCopy.docs.admit}
          meta={printCopy.entryMeta}
          onPress={() =>
            router.push(lead ? { pathname: "/print", params: { examId: lead.id } } : "/print")
          }
          testID="more-exams-print"
        />
      </Panel>

      <Head title={office ? c.area.resultsRules : c.area.results} />
      <Panel>
        <Row
          first
          icon="star"
          hue={{ fg: colors.area.homework.fg, bg: colors.area.homework.bg }}
          title={c.area.termGrades}
          meta={c.area.termGradesMeta}
          onPress={() => router.push("/exams/term-grades")}
          testID="more-exams-term-grades"
        />
        {scope.canUpdate ? (
          <Row
            icon="grade"
            hue={{ fg: pal.done.fg, bg: pal.done.bg }}
            title={c.area.finalResults}
            meta={c.area.finalResultsMeta}
            onPress={() => router.push("/exams/final")}
            testID="more-exams-final"
          />
        ) : null}
        {scope.canCreate || scope.canUpdate ? (
          <Row
            icon="settings"
            hue={neutral}
            title={c.area.rules}
            meta={c.area.rulesMeta}
            onPress={() => router.push("/exams/setup")}
            testID="more-exams-rules"
          />
        ) : null}
      </Panel>
    </View>
  );
}

/** One exam in the list: a date tile, the name and stage, one line, a bar while marks are open. */
function ExamListItem({
  row,
  first,
  live,
  meta,
  bar,
  onPress,
}: {
  row: ExamListRow;
  first: boolean;
  live: boolean;
  meta: string;
  bar: { pct: number; left: string; right: string | null } | null;
  onPress: () => void;
}) {
  const tile = dayTile(row.firstDate);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.name}, ${stageLabel(row.status)}, ${meta}${bar ? `, ${bar.left}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [styles.item, first ? null : styles.itemRule, pressed ? styles.pressed : null]}
      testID={`more-exam-${row.id}`}
    >
      <View style={[styles.tile, live ? { backgroundColor: pal.done.bg } : null, !tile ? styles.tileEmpty : null]}>
        <ThemedText variant="tab" color={live ? pal.done.fg : tile ? pal.date.fg : colors.muted} maxFontSizeMultiplier={1.2}>
          {tile ? tile.month : "—"}
        </ThemedText>
        <ThemedText variant="name" color={live ? pal.done.fg : tile ? pal.date.fg : colors.muted} maxFontSizeMultiplier={1.2}>
          {tile ? tile.day : "?"}
        </ThemedText>
      </View>
      <View style={styles.grow}>
        <View style={styles.titleLine}>
          <ThemedText variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
            {row.name}
          </ThemedText>
          <StatusPill label={stageLabel(row.status)} tone={stageTone(row.status)} />
        </View>
        <ThemedText variant="meta" color={colors.muted} numberOfLines={2}>
          {meta}
        </ThemedText>
        {bar ? (
          <>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(bar.pct * 100)}%` }]} />
            </View>
            <View style={styles.barLine}>
              <ThemedText variant="caption" color={colors.muted}>
                {bar.left}
              </ThemedText>
              {bar.right ? (
                <ThemedText variant="caption" color={colors.tone.caution.fg}>
                  {bar.right}
                </ThemedText>
              ) : null}
            </View>
          </>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loading: {
    gap: spacing.md,
  },
  chips: {
    marginBottom: spacing.md,
  },
  emptySegment: {
    padding: spacing.lg,
    alignItems: "center",
  },
  item: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg - 2,
    paddingVertical: spacing.md,
  },
  itemRule: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: {
    backgroundColor: colors.field,
  },
  tile: {
    width: 46,
    minHeight: 50,
    borderRadius: radius.md,
    backgroundColor: pal.date.bg,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.xs,
  },
  tileEmpty: {
    backgroundColor: colors.field,
  },
  grow: {
    flex: 1,
    gap: 3,
  },
  shrink: {
    flexShrink: 1,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.field,
    overflow: "hidden",
    marginTop: spacing.xs,
  },
  fill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: pal.done.fg,
  },
  barLine: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
});
