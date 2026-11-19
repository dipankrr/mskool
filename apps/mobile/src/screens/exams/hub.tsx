import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ChoiceSheet } from "../../components/choice-sheet";
import { ConfirmSheet } from "../../components/confirm-sheet";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SegmentBar } from "../../components/segment-bar";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { examCopy } from "../../lib/exam-copy";
import { isEntryOpen, isResultsStage, stageMoves } from "../../lib/exams";
import type { StageMove } from "../../lib/exams";
import { isoOf, publicationState } from "../../lib/exam-results";
import type { PublicationRow } from "../../lib/exam-results";
import {
  completeCount,
  dayLabel,
  holdingUp,
  outOf,
  partTags,
  partsPass,
  plainNumber,
  shortRange,
  subjectCards,
  timeLine,
  toVerify,
} from "../../lib/exam-view";
import type { ProgressRow } from "../../lib/exam-view";
import { formatClock, formatTimestampDate } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { AREAS } from "../more/areas";
import { ChipRow } from "./chip-row";
import {
  CountCard,
  ListRow,
  MoreRow,
  ProgressGrid,
  SectionHead,
  StageLine,
  Surface,
  useCut,
} from "./hub-views";
import type { GridSubject } from "./hub-views";
import { transitionConsequence, transitionLabel, transitionTitle, stageLabel } from "./meta";
import { PaperListCard } from "./paper-list-card";
import type { ExamPaper } from "./types";
import { useResultActions, usePublications } from "./use-results";
import {
  useClassSubjectNames,
  useExamDetail,
  useExamList,
  useExamProgress,
  useExamScope,
  useExamSections,
  useMyOpenPapers,
} from "./use-exam-data";

const c = examCopy.hub;
const look = AREAS.exams;

type View_ = "overview" | "verify" | "mine" | "results" | "grid" | "papers";

/** The publication line under a class's row in Results. */
function publicationLine(pub: PublicationRow | null): { text: string; tone: "positive" | "caution" | "neutral" } {
  const state = publicationState(pub ?? undefined);
  if (!pub || !state) return { text: copy.exams.hub.resultsNotPublished, tone: "neutral" };
  if (state === "revision_open")
    return { text: copy.exams.publication.windowOpenSince(formatTimestampDate(isoOf(pub.revisionOpenedAt))), tone: "caution" };
  if (state === "re_issued")
    return { text: copy.exams.publication.reIssuedOn(formatTimestampDate(isoOf(pub.reIssuedAt ?? pub.publishedAt))), tone: "positive" };
  return { text: copy.exams.publication.publishedOn(formatTimestampDate(isoOf(pub.publishedAt))), tone: "positive" };
}

/**
 * One exam. It opens on the view for the caller's job, and someone with two
 * jobs gets a switch with only the views they have:
 *
 *   - before marks entry, everyone reads the date sheet ("Papers");
 *   - the office, during marks entry: "Overview", what is holding it up;
 *   - a reviewer: "To verify", the papers with marks waiting;
 *   - a teacher: "My papers", the one to continue on top;
 *   - from verification on: "Results", one row per class;
 *   - and for all: "Whole exam", the subject × section grid.
 *
 * Every move goes through the server, which stays the referee: a refused
 * transition comes back in its own words inside the confirm sheet.
 */
export function ExamHubScreen() {
  const { examId = "" } = useLocalSearchParams<{ examId: string }>();
  const scope = useExamScope();
  const detail = useExamDetail(examId);
  const list = useExamList();
  const names = useClassSubjectNames();
  const sections = useExamSections();
  const utils = trpc.useUtils();
  const move = trpc.exam.exam.transition.useMutation();
  const results = useResultActions(examId);

  const [picked, setPicked] = useState<View_ | null>(null);
  const [gridClass, setGridClass] = useState<string | null>(null);
  const [paperClass, setPaperClass] = useState<string | null>(null);
  const [pending, setPending] = useState<StageMove | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [moved, setMoved] = useState<string | null>(null);
  const [publishAllOpen, setPublishAllOpen] = useState(false);
  const [publishOut, setPublishOut] = useState<{ published: number; failed: string[] } | null>(null);

  const exam = detail.data?.exam ?? null;
  const papers = useMemo(() => detail.data?.schedules ?? [], [detail.data]);
  const listRow = list.data?.find((row) => row.id === examId) ?? null;

  const status = exam?.status ?? "draft";
  const entryOpen = isEntryOpen(status);
  const resultsStage = isResultsStage(status);
  const preEntry = !entryOpen && !resultsStage;
  const resultsOpen = status === "under_verification" || resultsStage;

  const progress = useExamProgress(examId, Boolean(exam) && !preEntry);
  const myPapers = useMyOpenPapers(Boolean(exam) && entryOpen);
  const publications = usePublications(examId, resultsOpen);

  const rows: ProgressRow[] = progress.data?.rows ?? [];
  const mine = (myPapers.data?.open ?? []).filter((paper) => paper.examId === examId);
  const paperById = useMemo(() => new Map(papers.map((paper) => [paper.id, paper])), [papers]);

  const classIds = useMemo(
    () =>
      [...new Set(papers.map((paper) => paper.classId))].sort(
        (a, b) =>
          names.classOrder(a) - names.classOrder(b) ||
          (names.className(a) ?? "").localeCompare(names.className(b) ?? ""),
      ),
    [papers, names],
  );
  const sectionName = (id: string | null) =>
    id ? (sections.data?.find((row) => row.id === id)?.name ?? "") : c.noSection;
  const classSectionLabel = (classId: string, sectionId: string | null) => {
    const klass = (names.className(classId) ?? "").replace(/^Class\s+/i, "");
    return sectionId ? `${klass}-${sectionName(sectionId)}` : `${names.className(classId) ?? ""} · ${c.noSection}`;
  };
  const subjectOf = (paper: ExamPaper | undefined) => (paper ? (names.subjectName(paper.subjectId) ?? "") : "");

  // ---- which views this caller has, in the order they open -----------------
  const views: { value: View_; label: string }[] = [];
  if (preEntry) {
    views.push({ value: "papers", label: c.views.papers });
  } else {
    if (status === "marks_entry" && scope.canUpdate) views.push({ value: "overview", label: c.views.overview });
    const waiting = toVerify(rows);
    if (scope.canVerify && entryOpen) views.push({ value: "verify", label: c.views.verify(waiting.length) });
    if (status === "under_verification" && (scope.canUpdate || scope.canPublish)) views.push({ value: "results", label: c.views.results });
    if (entryOpen && mine.length > 0) views.push({ value: "mine", label: c.views.mine(mine.length) });
    if (resultsStage) views.push({ value: "results", label: c.views.results });
    views.push({ value: "grid", label: c.views.grid });
  }
  const view: View_ = picked && views.some((v) => v.value === picked) ? picked : (views[0]?.value ?? "grid");

  const openPaper = (scheduleId: string, sectionId: string | null) =>
    router.push({
      pathname: "/exams/[examId]/paper/[scheduleId]",
      params: sectionId ? { examId, scheduleId, sectionId } : { examId, scheduleId },
    });
  const openSetup = (start?: "copy" | "fresh") =>
    router.push({ pathname: "/exams/[examId]/setup", params: start ? { examId, start } : { examId } });

  // ---- the stage move -------------------------------------------------------
  const moves = exam ? stageMoves(exam.status) : { primary: null, overflow: [] };
  const confirm = () => {
    if (!pending || !scope.organizationId) return;
    move.mutate(
      {
        organizationId: scope.organizationId,
        ...(scope.schoolId ? { schoolId: scope.schoolId } : {}),
        id: examId,
        target: pending.target,
      },
      {
        onSuccess: async (_data, variables) => {
          await Promise.all([utils.exam.exam.byId.invalidate(), utils.exam.exam.list.invalidate(), utils.exam.exam.progress.invalidate()]);
          setMoved(copy.exams.hub.moved(stageLabel(variables.target)));
          setPending(null);
          setPicked(null);
        },
      },
    );
  };

  // The ⋮ menu: edit, papers, eligibility, back steps, the lock, publish all.
  const sheetOptions = [
    ...(scope.canUpdate && exam && !resultsStage
      ? [{ id: "edit", label: copy.exams.hub.editExam, detail: copy.exams.hub.editExamHint }]
      : []),
    ...(scope.canUpdate && exam && !resultsStage && !preEntry
      ? [{ id: "papers", label: c.papersMarking, detail: c.papersMarkingDetail }]
      : []),
    ...(scope.canUpdate && entryOpen
      ? [{ id: "eligibility", label: copy.exams.hub.optionEligibility, detail: copy.exams.hub.optionEligibilityDetail }]
      : []),
    ...(scope.canUpdate
      ? moves.overflow.map((option) => ({
          id: option.key,
          label: transitionLabel(option.key),
          detail: transitionConsequence(option.key),
        }))
      : []),
    ...(scope.canPublish && resultsOpen
      ? [{ id: "publishAll", label: copy.exams.publication.publishAll, detail: copy.exams.publication.publishAllBody }]
      : []),
  ];

  const meta = exam
    ? [
        listRow?.termName,
        shortRange(listRow?.firstDate, listRow?.lastDate),
        exam.countsTowardTermResult
          ? c.countsPct(plainNumber(exam.weightageInTerm))
          : copy.exams.hub.notCounted,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const frame = (children: ReactNode, footer?: ReactNode) => (
    <ScreenFrame
      title={exam?.name ?? copy.exams.title}
      meta={meta}
      backAccessibilityLabel={copy.common.back}
      backTestID="exam-hub-back"
      titleTestID="exam-hub-title"
      overflowAction={
        exam && sheetOptions.length > 0
          ? {
              label: copy.exams.hub.moreOptions,
              icon: "moreVertical",
              iconOnly: true,
              onPress: () => setOptionsOpen(true),
              accessibilityHint: copy.exams.hub.optionsHint,
              testID: "exam-hub-options",
            }
          : undefined
      }
      footer={footer}
      footerVariant="bar"
      onRefresh={() => {
        void detail.refetch();
        void progress.refetch();
        void myPapers.refetch();
        void utils.exam.marks.entry.invalidate();
      }}
      refreshing={detail.isRefetching || progress.isRefetching}
    >
      {children}
    </ScreenFrame>
  );

  if (!scope.canRead) {
    return frame(
      <EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} testID="exam-hub-denied" />,
    );
  }
  if (!scope.ready || detail.isPending) {
    return frame(
      <View style={styles.body} testID="exam-hub-loading">
        <Skeleton height={24} />
        <Skeleton height={44} />
        <Skeleton height={140} />
        <Skeleton height={220} />
      </View>,
    );
  }
  if (detail.isError) {
    return frame(<ErrorCard cause={detail.error} onRetry={() => void detail.refetch()} testID="exam-hub-error" />);
  }
  if (!detail.data || !exam) {
    return frame(<EmptyState icon="exams" title={copy.exams.gone} message={copy.exams.goneBody} testID="exam-hub-gone" />);
  }

  // ---- per-view content -----------------------------------------------------
  const holding = holdingUp(rows);
  const complete = completeCount(rows);
  const perClass = classIds.map((classId) => {
    const own = rows.filter((row) => paperById.get(row.scheduleId)?.classId === classId);
    const count = completeCount(own);
    return { key: classId, name: names.className(classId) ?? "", done: count.done, total: count.total };
  });
  const waiting = toVerify(rows);
  const verifiedPapers = rows.filter((row) => row.students > 0 && row.verified >= row.students).length;

  const holdTitle = (scheduleId: string, sectionIds: (string | null)[]) => {
    const paper = paperById.get(scheduleId);
    if (!paper) return "";
    return `${subjectOf(paper)} · ${sectionIds.map((id) => classSectionLabel(paper.classId, id)).join(", ")}`;
  };

  const stageDetail =
    status === "marks_entry" && complete.total > 0
      ? c.stageComplete(complete.done, complete.total)
      : resultsOpen && classIds.length > 0
        ? c.stagePublished((publications.data ?? []).length, classIds.length)
        : preEntry && papers.length > 0
          ? c.paperCount(papers.length)
          : null;

  const progressLoading = !preEntry && progress.isPending;

  const overview = (
    <>
      <CountCard label={c.papersComplete} done={complete.done} total={complete.total} classes={perClass} testID="exam-hub-complete" />
      {holding.length > 0 ? (
        <HoldingList
          items={holding.map((hold) => ({
            key: hold.scheduleId,
            title: holdTitle(hold.scheduleId, hold.sectionIds),
            meta: [
              hold.started ? c.leftCount(hold.left) : c.notStartedCount(hold.left),
              hold.teachers.length > 0 ? hold.teachers.join(", ") : null,
            ]
              .filter(Boolean)
              .join(" · "),
            caution: !hold.started,
            open: () => openPaper(hold.scheduleId, hold.sectionIds[0] ?? null),
          }))}
        />
      ) : complete.total > 0 ? (
        <Notice tone="positive" icon="checkCircle" title={c.allIn} message={c.allInBody} testID="exam-hub-all-in" />
      ) : null}
    </>
  );

  const verifyView = (
    <>
      <CountCard
        label={c.marksVerified}
        done={rows.reduce((n, row) => n + row.verified, 0)}
        total={rows.reduce((n, row) => n + row.students, 0)}
        tone="positive"
        testID="exam-hub-verified"
      />
      {waiting.length > 0 ? (
        <VerifyList
          items={waiting.map((row) => {
            const paper = paperById.get(row.scheduleId);
            return {
              key: `${row.scheduleId}-${row.sectionId ?? ""}`,
              title: paper ? `${subjectOf(paper)} · ${classSectionLabel(paper.classId, row.sectionId)}` : "",
              meta: [c.toVerifyCount(row.waiting), row.teacher].filter(Boolean).join(" · "),
              open: () => openPaper(row.scheduleId, row.sectionId),
            };
          })}
        />
      ) : (
        <Notice tone="positive" icon="checkCircle" title={c.nothingToVerify} message={c.nothingToVerifyBody} testID="exam-hub-verify-empty" />
      )}
      {verifiedPapers > 0 ? <SectionHead title={c.verifiedHead} right={c.paperCount(verifiedPapers)} /> : null}
    </>
  );

  const mineSorted = [...mine].sort(
    (a, b) =>
      Number(a.entered >= a.students) - Number(b.entered >= b.students) ||
      Number(b.entered > 0) - Number(a.entered > 0) ||
      a.examDate.localeCompare(b.examDate),
  );
  const next = mineSorted.find((paper) => paper.entered < paper.students) ?? null;
  const mineView = (
    <>
      {next ? (
        <Surface pad testID="exam-hub-continue">
          <ThemedText variant="caption" color={colors.muted}>
            {next.entered > 0 ? c.continueLabel : c.startLabel}
          </ThemedText>
          <ThemedText variant="title" style={styles.continueTitle}>
            {`${next.subjectName} · ${next.className.replace(/^Class\s+/i, "")}-${next.sectionName}`}
          </ThemedText>
          <ThemedText variant="meta" color={colors.muted}>
            {paperLine(paperById.get(next.scheduleId), next.examDate)}
          </ThemedText>
          <View style={styles.continueBar}>
            <View style={[styles.continueFill, { width: `${Math.round((next.entered / Math.max(1, next.students)) * 100)}%` }]} />
          </View>
          <View style={styles.spread}>
            <ThemedText variant="meta" color={colors.muted}>
              {c.enteredOf(next.entered, next.students)}
            </ThemedText>
            <ThemedText variant="meta" color={colors.tone.caution.fg}>
              {c.leftCount(next.students - next.entered)}
            </ThemedText>
          </View>
        </Surface>
      ) : (
        <Notice tone="positive" icon="checkCircle" title={c.allMineDone} testID="exam-hub-mine-done" />
      )}
      <Surface>
        {mineSorted
          .filter((paper) => paper !== next)
          .map((paper, index) => {
            const done = paper.entered >= paper.students;
            return (
              <ListRow
                key={`${paper.scheduleId}-${paper.sectionId}`}
                first={index === 0}
                title={`${paper.subjectName} · ${paper.className.replace(/^Class\s+/i, "")}-${paper.sectionName}`}
                meta={done ? c.enteredOf(paper.entered, paper.students) : paperLine(paperById.get(paper.scheduleId), paper.examDate, paper.students)}
                pill={
                  done
                    ? { label: c.done, tone: "positive" }
                    : paper.entered > 0
                      ? { label: c.leftCount(paper.students - paper.entered), tone: "caution" }
                      : { label: c.notStarted, tone: "neutral" }
                }
                onPress={() => openPaper(paper.scheduleId, paper.sectionId)}
                testID={`exam-hub-mine-${paper.scheduleId}-${paper.sectionId}`}
              />
            );
          })}
      </Surface>
    </>
  );

  // Whole exam: one class at a time, subjects down, sections across.
  const activeGrid = gridClass && classIds.includes(gridClass) ? gridClass : (classIds[0] ?? null);
  const gridColumns = (() => {
    if (!activeGrid) return [];
    const classSections = (sections.data ?? [])
      .filter((row) => row.classId === activeGrid)
      .sort((a, b) => a.name.localeCompare(b.name));
    const cols = classSections.map((row) => ({ key: row.id, label: classSectionLabel(activeGrid, row.id), id: row.id as string | null }));
    const unsectioned = rows.some((row) => row.sectionId === null && paperById.get(row.scheduleId)?.classId === activeGrid);
    if (unsectioned) cols.push({ key: "none", label: c.noSection, id: null });
    return cols;
  })();
  const gridSubjects: GridSubject[] = (() => {
    if (!activeGrid) return [];
    const classPapers = papers.filter((paper) => paper.classId === activeGrid);
    const subjectIds = [...new Set(classPapers.map((paper) => paper.subjectId))].sort((a, b) =>
      (names.subjectName(a) ?? "").localeCompare(names.subjectName(b) ?? ""),
    );
    return subjectIds.map((subjectId) => {
      const own = classPapers.filter((paper) => paper.subjectId === subjectId);
      const first = own[0];
      return {
        subjectId,
        name: names.subjectName(subjectId) ?? "",
        marking: first ? markingShort(first) : null,
        cells: gridColumns.map((col) => {
          const paper = own.find((p) => p.sectionId === col.id) ?? own.find((p) => p.sectionId === null);
          if (!paper) return null;
          return rows.find((row) => row.scheduleId === paper.id && row.sectionId === col.id) ?? null;
        }),
      };
    });
  })();
  const gridView = (
    <>
      {classIds.length > 1 ? (
        <ChipRow
          label={copy.exams.hub.classChipsLabel}
          value={activeGrid ?? ""}
          options={classIds.map((id) => {
            const count = perClass.find((row) => row.key === id);
            return {
              value: id,
              label: count && count.total > 0 ? `${names.className(id) ?? ""} ${count.done}/${count.total}` : (names.className(id) ?? ""),
              testID: `exam-grid-class-${id}`,
            };
          })}
          onChange={setGridClass}
        />
      ) : null}
      {gridSubjects.length > 0 ? (
        <ProgressGrid columns={gridColumns} subjects={gridSubjects} onOpen={(row) => openPaper(row.scheduleId, row.sectionId)} />
      ) : (
        <EmptyState icon="exams" title={copy.exams.hub.noPapersTitle} message={copy.exams.hub.noPapersBody} testID="exam-hub-no-papers" />
      )}
      {scope.canUpdate && !resultsStage ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => openSetup()}
          style={({ pressed }) => [styles.note, pressed ? styles.pressed : null]}
          testID="exam-hub-papers-link"
        >
          <AppIcon name="edit" size={16} color={colors.muted} />
          <ThemedText variant="meta" color={colors.muted} style={styles.grow}>
            {entryOpen ? c.papersReadOnly : c.papersEditable}
          </ThemedText>
          <AppIcon name="chevronRight" size={14} color={colors.muted} />
        </Pressable>
      ) : null}
    </>
  );

  const resultsView = (
    <>
      <Surface testID="exam-hub-results">
        {classIds.map((classId, index) => {
          const pub = (publications.data ?? []).find((row) => row.classId === classId) ?? null;
          const line = publicationLine(pub);
          const count = perClass.find((row) => row.key === classId);
          const verifying = !pub && status === "under_verification" && count && count.total > 0;
          return (
            <ListRow
              key={classId}
              first={index === 0}
              title={names.className(classId) ?? ""}
              meta={verifying ? `${line.text} · ${c.verifiedOf(perClassVerified(classId), count.total)}` : line.text}
              pill={pub ? { label: c.publishedPill, tone: "positive" } : null}
              action={pub ? null : c.openClass}
              onPress={() =>
                router.push({ pathname: "/exams/[examId]/class/[classId]", params: { examId, classId } })
              }
              testID={`exam-hub-results-row-${classId}`}
            />
          );
        })}
      </Surface>
      <View style={styles.note}>
        <AppIcon name="info" size={16} color={colors.muted} />
        <ThemedText variant="meta" color={colors.muted} style={styles.grow}>
          {c.resultsNote}
        </ThemedText>
      </View>
    </>
  );
  function perClassVerified(classId: string) {
    return rows.filter(
      (row) => paperById.get(row.scheduleId)?.classId === classId && row.students > 0 && row.verified >= row.students,
    ).length;
  }

  // Before marks entry: the date sheet, one class at a time.
  const activePaperClass = paperClass && classIds.includes(paperClass) ? paperClass : (classIds[0] ?? null);
  const paperCardsFor = (classId: string) =>
    subjectCards(
      papers
        .filter((paper) => paper.classId === classId)
        .map((paper) => ({ ...paper, examDate: paper.examDate.slice(0, 10) })),
      {
        classSectionIds: (sections.data ?? []).filter((row) => row.classId === classId).map((row) => row.id),
        sectionName: (id) => classSectionLabel(classId, id),
        subjectName: (id) => names.subjectName(id) ?? "",
        clock: formatClock,
      },
    );
  const papersView =
    papers.length === 0 ? (
      scope.canUpdate ? (
        <StartChoices onCopy={() => openSetup("copy")} onFresh={() => openSetup("fresh")} />
      ) : (
        <EmptyState icon="exams" title={copy.exams.hub.noPapersTitle} message={copy.exams.hub.noPapersBody} testID="exam-hub-no-papers" />
      )
    ) : (
      <>
        {classIds.length > 1 ? (
          <ChipRow
            label={copy.exams.hub.classChipsLabel}
            value={activePaperClass ?? ""}
            options={classIds.map((id) => ({ value: id, label: names.className(id) ?? "", testID: `exam-papers-class-${id}` }))}
            onChange={setPaperClass}
          />
        ) : null}
        <Surface testID="exam-hub-papers">
          {activePaperClass
            ? paperCardsFor(activePaperClass).map((card, index) => {
                const paper = card.base as unknown as ExamPaper;
                return (
                  <PaperListCard
                    key={card.subjectId}
                    first={index === 0}
                    subject={names.subjectName(card.subjectId) ?? ""}
                    examDate={card.base.examDate}
                    outOf={paper.components.length > 0 ? plainNumber(outOf(paper.components)) : null}
                    timeLine={timeLine(card.base, formatClock)}
                    tags={partTags(paper.components)}
                    passLabel={paper.components.length > 0 ? c.pass(passOf(paper)) : null}
                    exception={card.exception}
                    onSchedule={scope.canUpdate ? () => openSetup() : undefined}
                    onMarking={scope.canUpdate ? () => openSetup() : undefined}
                    testID={`exam-hub-paper-${card.subjectId}`}
                  />
                );
              })
            : null}
        </Surface>
        {scope.canUpdate ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => openSetup()}
            style={({ pressed }) => [styles.note, pressed ? styles.pressed : null]}
            testID="exam-hub-papers-link"
          >
            <AppIcon name="edit" size={16} color={colors.muted} />
            <ThemedText variant="meta" color={colors.muted} style={styles.grow}>
              {c.papersEditable}
            </ThemedText>
            <AppIcon name="chevronRight" size={14} color={colors.muted} />
          </Pressable>
        ) : null}
      </>
    );

  // ---- the footer: the one next step for this view ---------------------------
  const primary = moves.primary;
  let footer: ReactNode = undefined;
  if (view === "mine" && next) {
    footer = (
      <CapsuleButton
        title={c.enterMarks(`${next.subjectName} ${next.className.replace(/^Class\s+/i, "")}-${next.sectionName}`)}
        onPress={() => openPaper(next.scheduleId, next.sectionId)}
        testID="exam-hub-continue-cta"
        style={styles.cta}
      />
    );
  } else if (view === "verify" && waiting[0]) {
    const first = waiting[0];
    const paper = paperById.get(first.scheduleId);
    footer = (
      <CapsuleButton
        title={c.verifyNext(paper ? `${subjectOf(paper)} ${classSectionLabel(paper.classId, first.sectionId)}` : "")}
        onPress={() => openPaper(first.scheduleId, first.sectionId)}
        testID="exam-hub-verify-cta"
        style={styles.cta}
      />
    );
  } else if (view === "results" && scope.canPublish && resultsOpen && !resultsStage) {
    footer = (
      <CapsuleButton
        title={copy.exams.publication.publishAll}
        variant="secondary"
        onPress={() => {
          results.mutations.publishExam.reset();
          setPublishAllOpen(true);
        }}
        testID="exam-hub-publish-all"
        style={styles.cta}
      />
    );
  } else if (scope.canUpdate && primary && (view === "overview" || view === "papers")) {
    // Verification needs every paper in; say so rather than offer a refusal.
    const blocked = primary.target === "under_verification" && progress.data !== undefined && holding.length > 0;
    const empty = view === "papers" && papers.length === 0;
    footer = (
      <View style={styles.footer}>
        {blocked ? (
          <ThemedText variant="meta" color={colors.muted} style={styles.hint}>
            {c.verifyBlocked(complete.total - complete.done)}
          </ThemedText>
        ) : null}
        <CapsuleButton
          title={transitionLabel(primary.key)}
          disabled={blocked || empty}
          onPress={() => {
            move.reset();
            setPending(primary);
          }}
          testID="exam-hub-primary"
          style={styles.cta}
        />
      </View>
    );
  }

  return frame(
    <View style={styles.body}>
      <StageLine status={status} detail={stageDetail} />
      {moved ? <Notice tone="positive" title={moved} icon="checkCircle" testID="exam-hub-moved" /> : null}
      {views.length > 1 ? (
        <SegmentBar
          label={c.viewsLabel}
          value={view}
          options={views.map((v) => ({ value: v.value, label: v.label, testID: `exam-hub-view-${v.value}` }))}
          onChange={setPicked}
        />
      ) : null}

      {progressLoading && view !== "papers" && view !== "mine" ? (
        <View style={styles.body}>
          <Skeleton height={140} />
          <Skeleton height={200} />
        </View>
      ) : progress.isError && view !== "papers" && view !== "mine" ? (
        <ErrorCard cause={progress.error} onRetry={() => void progress.refetch()} testID="exam-hub-progress-error" />
      ) : view === "overview" ? (
        overview
      ) : view === "verify" ? (
        verifyView
      ) : view === "mine" ? (
        mineView
      ) : view === "results" ? (
        resultsView
      ) : view === "papers" ? (
        papersView
      ) : (
        gridView
      )}

      {publishOut ? (
        <>
          <Notice
            tone="positive"
            title={copy.exams.publication.publishAllDone(publishOut.published)}
            icon="checkCircle"
            testID="exam-hub-publish-all-done"
          />
          {publishOut.failed.length > 0 ? (
            <Notice
              tone="caution"
              title={copy.exams.publication.publishAllFailed(publishOut.failed.map((id) => names.className(id) ?? id).join(", "))}
              icon="info"
              testID="exam-hub-publish-all-failed"
            />
          ) : null}
        </>
      ) : null}

      {pending ? (
        <ConfirmSheet
          title={transitionTitle(pending.key)}
          body={transitionConsequence(pending.key)}
          confirmLabel={transitionLabel(pending.key)}
          keepLabel={copy.exams.hub.keep}
          tone={pending.destructive ? "destructive" : "default"}
          submitting={move.isPending}
          error={move.error}
          onConfirm={confirm}
          onClose={() => setPending(null)}
          testIDPrefix="exam-transition"
        />
      ) : null}

      {publishAllOpen ? (
        <ConfirmSheet
          title={copy.exams.publication.publishAllTitle}
          body={copy.exams.publication.publishAllBody}
          confirmLabel={copy.exams.publication.publishAll}
          keepLabel={copy.exams.publication.publishKeep}
          submitting={results.mutations.publishExam.isPending}
          error={results.mutations.publishExam.error}
          onConfirm={() => {
            void results
              .publishExam()
              .then((out) => {
                setPublishAllOpen(false);
                setPublishOut({ published: out.publishedClasses, failed: out.failedClassIds });
              })
              .catch(() => {
                // The sheet keeps the server's refusal wording inline.
              });
          }}
          onClose={() => setPublishAllOpen(false)}
          testIDPrefix="exam-publish-all"
        />
      ) : null}

      <ChoiceSheet
        visible={optionsOpen}
        title={copy.exams.hub.optionsTitle}
        options={sheetOptions}
        currentId=""
        onSelect={(id) => {
          setOptionsOpen(false);
          if (id === "edit") {
            router.push({ pathname: "/exams/exam-form", params: { examId } });
            return;
          }
          if (id === "papers") {
            openSetup();
            return;
          }
          if (id === "eligibility") {
            router.push({ pathname: "/exams/[examId]/eligibility", params: { examId } });
            return;
          }
          if (id === "publishAll") {
            results.mutations.publishExam.reset();
            setPublishAllOpen(true);
            return;
          }
          const choice = moves.overflow.find((option) => option.key === id);
          if (choice) {
            move.reset();
            setPending(choice);
          }
        }}
        onDismiss={() => setOptionsOpen(false)}
        testIDPrefix="exam-option"
      />
    </View>,
    footer,
  );
}

/** `Theory 70 + Prac 30` / `Theory · out of 50` — the grid's second line. */
function markingShort(paper: ExamPaper): string | null {
  const parts = paper.components;
  if (parts.length === 0) return null;
  if (parts.length === 1) return `${parts[0]!.name} · ${examCopy.hub.outOfShort(plainNumber(parts[0]!.maxMarks))}`;
  return parts.map((part) => `${part.name.length > 8 ? part.name.slice(0, 4) : part.name} ${plainNumber(part.maxMarks)}`).join(" + ");
}

/** The paper's pass mark: the override if set, else its parts' passes added up. */
function passOf(paper: ExamPaper): string {
  const override = Number(paper.passMarks);
  const parts = partsPass(paper.components);
  const total = outOf(paper.components);
  // The stored pass mark is on the 0-100 scale; show it in the paper's own marks.
  if (Number.isFinite(override) && override > 0 && total > 0) {
    const raw = Math.round(((override * total) / 100) * 100) / 100;
    return plainNumber(raw);
  }
  return plainNumber(parts);
}

/** `Theory 70 + Practical 30 · Mon 18 Nov` or `36 students · Wed 20 Nov · out of 100`. */
function paperLine(paper: ExamPaper | undefined, examDate: string, students?: number): string {
  const day = dayLabel(examDate);
  if (!paper) return day ?? "";
  if (students !== undefined) {
    return [examCopy.hub.studentsCount(students), day, paper.components.length > 0 ? examCopy.hub.outOfShort(plainNumber(outOf(paper.components))) : null]
      .filter(Boolean)
      .join(" · ");
  }
  const marking = paper.components.map((part) => `${part.name} ${plainNumber(part.maxMarks)}`).join(" + ");
  return [marking || null, day].filter(Boolean).join(" · ");
}

function HoldingList({
  items,
}: {
  items: { key: string; title: string; meta: string; caution: boolean; open: () => void }[];
}) {
  const cut = useCut(items, 5);
  return (
    <>
      <SectionHead title={examCopy.hub.holdingUp} count={items.length} />
      <Surface testID="exam-hub-holding">
        {cut.shown.map((item, index) => (
          <ListRow
            key={item.key}
            first={index === 0}
            title={item.title}
            meta={item.meta}
            metaTone={item.caution ? "caution" : "muted"}
            onPress={item.open}
            testID={`exam-hub-hold-${item.key}`}
          />
        ))}
        {cut.hidden > 0 ? <MoreRow count={cut.hidden} onPress={cut.expand} /> : null}
      </Surface>
    </>
  );
}

function VerifyList({ items }: { items: { key: string; title: string; meta: string; open: () => void }[] }) {
  const cut = useCut(items, 5);
  return (
    <Surface testID="exam-hub-verify">
      {cut.shown.map((item, index) => (
        <ListRow
          key={item.key}
          first={index === 0}
          title={item.title}
          meta={item.meta}
          metaTone="caution"
          action={examCopy.hub.verifyAction}
          onPress={item.open}
          testID={`exam-hub-verify-${item.key}`}
        />
      ))}
      {cut.hidden > 0 ? <MoreRow count={cut.hidden} onPress={cut.expand} /> : null}
    </Surface>
  );
}

/** The two starts for an exam with no papers. */
export function StartChoices({ onCopy, onFresh }: { onCopy: () => void; onFresh: () => void }) {
  return (
    <View style={styles.starts}>
      <ThemedText variant="name" style={styles.startsTitle}>
        {examCopy.setup.howStart}
      </ThemedText>
      <Surface testID="exam-start-choices">
        <StartRow icon="copySession" title={examCopy.setup.copyTitle} body={examCopy.setup.copyBody} recommended onPress={onCopy} testID="exam-start-copy" />
        <StartRow icon="add" title={examCopy.setup.freshTitle} body={examCopy.setup.freshBody} onPress={onFresh} testID="exam-start-fresh" />
      </Surface>
      <View style={styles.note}>
        <AppIcon name="info" size={16} color={colors.muted} />
        <ThemedText variant="meta" color={colors.muted} style={styles.grow}>
          {examCopy.setup.editableNote}
        </ThemedText>
      </View>
    </View>
  );
}

function StartRow({
  icon,
  title,
  body,
  recommended,
  onPress,
  testID,
}: {
  icon: "copySession" | "add";
  title: string;
  body: string;
  recommended?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      onPress={onPress}
      style={({ pressed }) => [styles.startRow, recommended ? null : styles.startRule, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <View style={[styles.startIcon, recommended ? { backgroundColor: look.h0 } : null]}>
        <AppIcon name={icon} size={20} color={recommended ? colors.onAccent : look.h0} />
      </View>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        <ThemedText variant="meta" color={colors.muted}>
          {body}
        </ThemedText>
      </View>
      <AppIcon name="chevronRight" size={16} color={colors.chevron} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
  },
  grow: {
    flex: 1,
  },
  cta: {
    alignSelf: "stretch",
  },
  footer: {
    gap: spacing.sm,
  },
  hint: {
    textAlign: "center",
  },
  note: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  pressed: {
    backgroundColor: colors.field,
  },
  continueTitle: {
    marginTop: spacing.xs,
  },
  continueBar: {
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.field,
    overflow: "hidden",
    marginTop: spacing.md,
  },
  continueFill: {
    height: 7,
    borderRadius: 4,
    backgroundColor: look.h0,
  },
  spread: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.xs,
  },
  starts: {
    gap: spacing.md,
  },
  startsTitle: {
    marginHorizontal: spacing.xs,
  },
  startRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg - 2,
  },
  startRule: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  startIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: look.tint,
    alignItems: "center",
    justifyContent: "center",
  },
});
