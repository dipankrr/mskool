import { useCallback, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Pressable, Share, StyleSheet, Switch, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ChoiceSheet } from "../../components/choice-sheet";
import { ConfirmSheet } from "../../components/confirm-sheet";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { examCopy } from "../../lib/exam-copy";
import { stageMoves } from "../../lib/exams";
import { stageCopy as t } from "../../lib/exam-stage-copy";
import {
  byDay,
  isWritten,
  isoDay,
  paperReady,
  paperState,
  paperWaitingCheck,
  ruleProblem,
  stageBeads,
  studentOutcome,
  tally,
} from "../../lib/exam-stage";
import type { StageKey } from "../../lib/exam-stage";
import { asSnapshot, isoOf, publicationState } from "../../lib/exam-results";
import type { PublicationRow } from "../../lib/exam-results";
import { dayLabel, dayTile, plainNumber, shortRange } from "../../lib/exam-view";
import type { ProgressRow } from "../../lib/exam-view";
import { printDocument, shareDocument } from "../../lib/fee-print";
import { formatClock, formatReadableDate } from "../../lib/format";
import { reportCardsDocument } from "../../lib/report-card-html";
import { authClient } from "../../lib/auth";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { transitionConsequence, transitionLabel, transitionTitle } from "./meta";
import { ExamSetupScreen } from "./exam-setup";
import {
  Beads,
  Cta,
  ExamSheet,
  FootBar,
  Go,
  NowCard,
  Note,
  Row,
  SecHead,
  SumBox,
  XCard,
  ink,
  useToast,
  alertError,
} from "./stage-ui";
import type { Bead } from "./stage-ui";
import { ClassCard, DateTile, PapersBlock, TeacherPapers } from "./stage-views";
import type { ClassBar, ClassCardData, GridClass, MyPaper } from "./stage-views";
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

const BEAD_ICON: Record<StageKey, Bead["icon"]> = {
  papers: "subject",
  examDays: "calendar",
  marks: "edit",
  results: "grade",
  published: "share",
};

type Sheet = null | "options" | "settings" | "remind" | "publish" | "back" | "correctPick";

/**
 * One exam (ADR-078, mockup `exams-marks-to-publish.html`). Draft and
 * scheduled exams are the Papers screen. After that, one screen per stage:
 * Exam days, Marks, then Results (which carries the published classes too).
 * The office sees the stage, what needs them and every paper; a teacher who
 * cannot run the exam sees only their own papers. Every move goes through the
 * server, and every answer is a toast that leaves.
 */
/** "just now", "12 min ago", "today at 10:40", else "2 Nov 2026". */
function agoLabel(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  const mins = Math.round((Date.now() - at.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (at.toDateString() === new Date().toDateString()) {
    return `today at ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  }
  return formatReadableDate(iso.slice(0, 10));
}

export function ExamHubScreen() {
  const { examId = "" } = useLocalSearchParams<{ examId: string }>();
  const scope = useExamScope();
  const myUserId = authClient.useSession().data?.user?.id ?? null;
  const detail = useExamDetail(examId);
  const list = useExamList();
  const names = useClassSubjectNames();
  const sections = useExamSections(true, detail.data?.exam.academicYearId);
  const utils = trpc.useUtils();
  const move = trpc.exam.exam.transition.useMutation();
  const update = trpc.exam.exam.update.useMutation();
  const defaults = trpc.exam.defaults.get.useQuery(
    { organizationId: scope.organizationId ?? "", ...(scope.schoolId ? { schoolId: scope.schoolId } : {}) },
    { enabled: scope.ready && Boolean(scope.organizationId && scope.schoolId), staleTime: 60_000 },
  );
  const results = useResultActions(examId);
  const toast = useToast();

  const [sheet, setSheet] = useState<Sheet>(null);
  const [pendingMove, setPendingMove] = useState<ReturnType<typeof stageMoves>["overflow"][number] | null>(null);
  const [busyClass, setBusyClass] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const exam = detail.data?.exam ?? null;
  const papers = useMemo(() => detail.data?.schedules ?? [], [detail.data]);
  // Term grades carried by this exam (ADR-079): typed in the marks grid like a
  // paper, but they have no exam day, so they are open from the start.
  const termGrades = useMemo(() => detail.data?.termGrades ?? [], [detail.data]);
  const listRow = list.data?.find((row) => row.id === examId) ?? null;
  const status = exam?.status ?? "draft";
  const check = exam?.checkMarks ?? false;
  const preEntry = status === "draft" || status === "scheduled";
  const resultsOpen = status === "under_verification" || status === "published" || status === "locked";
  const office = scope.canUpdate || scope.canPublish;

  const progress = useExamProgress(examId, Boolean(exam) && !preEntry && status !== "ongoing");
  const myPapers = useMyOpenPapers(Boolean(exam) && !preEntry);
  const publications = usePublications(examId, resultsOpen);
  const today = isoDay(new Date());
  // Coming back from a paper (marks entered or checked there) re-reads the
  // counts, so the hub never shows the numbers from before the visit.
  const seenFocus = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!seenFocus.current) {
        seenFocus.current = true;
        return;
      }
      void progress.refetch();
      void myPapers.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const paperById = useMemo(() => new Map([...papers, ...termGrades].map((paper) => [paper.id, paper])), [papers, termGrades]);
  const classIds = useMemo(
    () =>
      [...new Set(papers.map((paper) => paper.classId))].sort(
        (a, b) => names.classOrder(a) - names.classOrder(b) || (names.className(a) ?? "").localeCompare(names.className(b) ?? ""),
      ),
    [papers, names],
  );
  const short = (classId: string) => (names.className(classId) ?? "").replace(/^Class\s+/i, "");
  const sectionName = (id: string | null) => (id ? (sections.data?.find((row) => row.id === id)?.name ?? "") : "");
  const sectionLabel = (classId: string, sectionId: string | null) =>
    sectionId ? `${short(classId)}-${sectionName(sectionId)}` : (names.className(classId) ?? "");
  const subjectOf = (paper: ExamPaper | undefined) => (paper ? (names.subjectName(paper.subjectId) ?? "") : "");
  const written = (scheduleId: string) => {
    const paper = paperById.get(scheduleId);
    return paper ? isWritten(paper.examDate, today) : true;
  };

  // -- per-class results (Results stage) ---------------------------------------
  const scopeArgs = { organizationId: scope.organizationId ?? "", ...(scope.schoolId ? { schoolId: scope.schoolId } : {}) };
  const tables = trpc.useQueries((q) =>
    classIds.map((classId) =>
      q.exam.results.table({ ...scopeArgs, id: examId, classId }, { enabled: resultsOpen && office && scope.ready, staleTime: 30_000 }),
    ),
  );
  const readiness = trpc.useQueries((q) =>
    classIds.map((classId) =>
      q.exam.eligibility.readiness(
        { ...scopeArgs, id: examId, classId },
        { enabled: status === "under_verification" && office && scope.ready, staleTime: 30_000 },
      ),
    ),
  );

  // -- what the stage counts ---------------------------------------------------
  const rows: ProgressRow[] = progress.data?.rows ?? [];
  const sectioned = new Set((sections.data ?? []).map((row) => row.classId));
  // Students with no section still sit a class-wide paper and the server waits
  // for their marks, so their row counts too (it was dropped in sectioned classes).
  const placed = rows.filter((row) => row.students > 0 && (row.sectionId !== null || !sectioned.has(row.classId) || paperById.get(row.scheduleId)?.sectionId === null));
  const countRows = status === "marks_entry" ? placed.filter((row) => written(row.scheduleId)) : placed;
  const readyRows = countRows.filter((row) => paperReady(row, check));
  const waitingRows = check ? countRows.filter(paperWaitingCheck) : [];
  const enteredOnly = waitingRows.length;
  const missingRows = countRows.filter((row) => row.entered < row.students);
  const unwritten = papers.filter((paper) => !isWritten(paper.examDate, today));
  const days = byDay(papers);
  const daysDone = days.filter((day) => day.date <= today).length;
  const writtenPapers = papers.filter((paper) => isWritten(paper.examDate, today)).length;
  const mine = (myPapers.data?.open ?? []).filter((paper) => paper.examId === examId);
  const pubs: PublicationRow[] = publications.data ?? [];
  const pubOf = (classId: string) => pubs.find((row) => row.classId === classId) ?? null;
  const publishedIds = classIds.filter((id) => {
    const state = publicationState(pubOf(id) ?? undefined);
    return state !== null;
  });

  // -- class summaries for Results -----------------------------------------------
  const summaries: (ClassCardData & { failRule: number; ruleNeeded: number | null; ruleCounted: number; checked: number; papers: number; computedAt: string | null })[] =
    classIds.map((classId, index) => {
      const table = tables[index]?.data ?? null;
      const ready = readiness[index]?.data ?? null;
      const pub = pubOf(classId);
      const pubState = publicationState(pub ?? undefined);
      const subjectsByStudent = new Map<string, NonNullable<typeof table>["subjectResults"]>();
      for (const row of table?.subjectResults ?? []) {
        const listFor = subjectsByStudent.get(row.studentId);
        if (listFor) listFor.push(row);
        else subjectsByStudent.set(row.studentId, [row]);
      }
      const termBy = new Map((table?.termResults ?? []).map((row) => [row.studentId, row]));
      const outcomes = (table?.roster ?? []).map((student) =>
        studentOutcome(termBy.get(student.studentId) ?? null, subjectsByStudent.get(student.studentId) ?? []),
      );
      // Term rows are shared by every exam of the term; only this exam's own
      // subject rows say it was worked out.
      const computed = (table?.subjectResults.length ?? 0) > 0 && (table?.termResults.length ?? 0) > 0;
      const counted = [...new Set((table?.subjectResults ?? []).filter((row) => row.countsTowardResult).map((row) => row.subjectId))];
      const problem = computed ? ruleProblem((table?.termResults ?? []).map((row) => row.passPolicySnapshot), counted) : null;
      const failRule = outcomes.filter((o) => o.kind === "fail" && o.reason.kind === "rule").length;
      const below = ready?.belowBar.filter((row) => !row.isOverridden).length ?? 0;
      const stale = ready?.staleCompute ?? false;
      const sectionNames = [...new Set((table?.roster ?? []).map((row) => row.sectionName).filter((n): n is string => Boolean(n)))]
        .sort()
        .map((n) => `${short(classId)}-${n}`);
      const classRows = placed.filter((row) => paperById.get(row.scheduleId)?.classId === classId);
      const computedAt = (table?.termResults ?? []).reduce<string | null>((latest, row) => {
        const at = isoOf(row.computedAt);
        if (!at) return latest;
        return !latest || at > latest ? at : latest;
      }, null);
      let state: ClassCardData["state"];
      if (pubState === "revision_open") state = "correction";
      else if (pubState) state = "published";
      else if (!computed) state = "none";
      else if (stale) state = "stale";
      else if (problem) state = "check";
      else state = "ready";
      const warn: ClassCardData["warn"] =
        state === "published" || state === "correction"
          ? null
          : problem
            ? {
                tone: "fail",
                text: problem.kind === "needsMore" ? t.results.ruleNeedsMore(problem.needed, problem.counted) : t.results.ruleMissing,
                action: { label: t.results.fixRule, onPress: () => router.push("/exams/setup/pass-criteria") },
              }
            : stale
              ? { tone: "wait", text: t.results.stale }
              : below > 0
                ? { tone: "wait", text: t.results.attendance(below) }
                : null;
      return {
        classId,
        name: names.className(classId) ?? "",
        state,
        publishedOn: pub ? shortRange(isoOf(pub.reIssuedAt ?? pub.publishedAt)?.slice(0, 10), null) : null,
        tally: computed ? tally(outcomes) : null,
        avg: table?.classAverage ? plainNumber(table.classAverage) : null,
        warn,
        cards: table?.roster.length ?? 0,
        sections: sectionNames,
        busy: busyClass === classId,
        failRule,
        ruleNeeded: problem?.kind === "needsMore" ? problem.needed : null,
        ruleCounted: problem?.kind === "needsMore" ? problem.counted : counted.length,
        checked: classRows.filter((row) => row.verified >= row.students).length,
        papers: classRows.length,
        computedAt,
      };
    });
  const readyClasses = summaries.filter((row) => row.state === "ready");
  const needsLook = summaries.filter((row) => row.state === "check");

  // -- beads ----------------------------------------------------------------------
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const beadStates = stageBeads({
    status,
    unwritten: unwritten.length > 0,
    examDaysPct: pct(writtenPapers, papers.length),
    marksPct: pct(readyRows.length, countRows.length),
    resultsPct: pct(readyClasses.length + publishedIds.length, classIds.length),
    publishedPct: pct(publishedIds.length, classIds.length),
    anyPublished: status === "under_verification" && publishedIds.length > 0,
  });
  const beads: Bead[] = beadStates.map((bead) => ({
    kind: bead.kind,
    pct: bead.pct,
    icon: BEAD_ICON[bead.key],
    label:
      bead.key === "examDays" && bead.kind === "nowIndigo" && status === "marks_entry"
        ? t.beads.daysLeft(days.length - daysDone)
        : bead.key === "examDays" && bead.kind === "nowIndigo"
          ? t.beads.dayOf(Math.max(1, daysDone), days.length)
          : bead.key === "published" && bead.kind === "now"
            ? t.beads.publishedOf(publishedIds.length, classIds.length)
            : t.beads[bead.key],
  }));

  // -- navigation helpers ------------------------------------------------------------
  const openPaper = (scheduleId: string, sectionId: string | null) =>
    router.push({
      pathname: "/exams/[examId]/paper/[scheduleId]",
      params: sectionId ? { examId, scheduleId, sectionId } : { examId, scheduleId },
    });
  const openClass = (classId: string, correct = false) =>
    router.push({ pathname: "/exams/[examId]/class/[classId]", params: correct ? { examId, classId, correct: "1" } : { examId, classId } });

  const invalidateExam = () =>
    Promise.all([utils.exam.exam.byId.invalidate(), utils.exam.exam.list.invalidate(), utils.exam.exam.progress.invalidate()]);

  const goTo = (target: "ongoing" | "marks_entry" | "under_verification", done: string) => {
    if (!scope.organizationId) return;
    move.mutate(
      { ...scopeArgs, id: examId, target },
      {
        onSuccess: async () => {
          await invalidateExam();
          toast.show(done);
        },
        onError: (cause) => alertError(cause),
      },
    );
  };

  const recalc = async (classId: string) => {
    if (!exam) return;
    setBusyClass(classId);
    try {
      await results.compute(classId);
      await results.computeRanks(exam.termId);
      await utils.exam.eligibility.readiness.invalidate();
      toast.show(`${names.className(classId) ?? ""} results updated`);
    } catch (cause) {
      alertError(cause);
    } finally {
      setBusyClass(null);
    }
  };

  const cardsDoc = async (classId: string) => {
    const set = await utils.exam.cards.classSet.fetch({ ...scopeArgs, id: examId, classId });
    const cards = (set?.cards ?? []).filter((row) => row.isCurrent).map((row) => asSnapshot(row.snapshotData)).filter((c) => c !== null);
    const file = `${(exam?.name ?? "Report cards").replace(/[^\w-]+/g, "-")}-${short(classId)}.pdf`;
    return reportCardsDocument(cards, file);
  };
  const printCards = async (classId: string) => {
    try {
      await printDocument(await cardsDoc(classId));
    } catch (cause) {
      alertError(cause);
    }
  };
  const shareCards = async (classId: string) => {
    try {
      await shareDocument(await cardsDoc(classId), names.className(classId) ?? "");
    } catch (cause) {
      alertError(cause);
    }
  };

  // Dates from the exam's own papers when the session list does not hold it.
  const paperDates = papers.map((p) => p.examDate.slice(0, 10)).sort();
  // -- the header meta -----------------------------------------------------------------
  const meta = exam
    ? !office && !preEntry
      ? t.meta.teacher(mine.length)
      : [listRow?.termName ?? detail.data?.termName, shortRange(listRow?.firstDate ?? paperDates[0], listRow?.lastDate ?? paperDates[paperDates.length - 1]), exam.countsTowardTermResult ? t.meta.counts(plainNumber(exam.weightageInTerm)) : t.meta.notCounted]
          .filter(Boolean)
          .join(" · ")
    : null;

  const options = [
    ...(scope.canUpdate && exam ? [{ id: "settings", label: t.options.settings, detail: t.options.settingsDetail }] : []),
    ...(scope.canUpdate && exam && !preEntry && !resultsOpen ? [{ id: "papers", label: examCopy.hub.papersMarking, detail: examCopy.hub.papersMarkingDetail }] : []),
    ...(scope.canUpdate && (status === "marks_entry" || status === "under_verification")
      ? [{ id: "eligibility", label: copy.exams.hub.optionEligibility, detail: copy.exams.hub.optionEligibilityDetail }]
      : []),
    ...(scope.canUpdate && status === "under_verification" ? [{ id: "back", label: t.options.back, detail: t.options.backDetail }] : []),
    ...(scope.canUpdate
      ? overflowMoves(status).map((option) => ({ id: option.key, label: transitionLabel(option.key), detail: transitionConsequence(option.key) }))
      : []),
  ];
  const overflowAction =
    exam && options.length > 0
      ? {
          label: copy.exams.hub.moreOptions,
          icon: "moreVertical" as const,
          iconOnly: true,
          onPress: () => setSheet("options"),
          accessibilityHint: copy.exams.hub.optionsHint,
          testID: "exam-hub-options",
        }
      : undefined;

  const frame = (children: ReactNode, footer?: ReactNode) => (
    <View style={styles.flex}>
      <ScreenFrame
        title={exam?.name ?? copy.exams.title}
        meta={meta}
        titleInTopRow
        compactTitle
        backAccessibilityLabel={copy.common.back}
        backTestID="exam-hub-back"
        titleTestID="exam-hub-title"
        overflowAction={overflowAction}
        footer={footer}
        footerVariant="bar"
        onRefresh={() => {
          void detail.refetch();
          void progress.refetch();
          void myPapers.refetch();
          void publications.refetch();
          for (const q of tables) void q.refetch();
          for (const q of readiness) void q.refetch();
        }}
        refreshing={detail.isRefetching || progress.isRefetching}
      >
        {children}
      </ScreenFrame>
      {toast.node}
    </View>
  );

  if (!scope.canRead) {
    return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} testID="exam-hub-denied" />);
  }
  if (!scope.ready || detail.isPending) {
    return frame(
      <View style={styles.body} testID="exam-hub-loading">
        <Skeleton height={60} />
        <Skeleton height={140} />
        <Skeleton height={220} />
      </View>,
    );
  }
  if (detail.isError) return frame(<ErrorCard cause={detail.error} onRetry={() => void detail.refetch()} testID="exam-hub-error" />);
  if (!detail.data || !exam) return frame(<EmptyState icon="exams" title={copy.exams.gone} message={copy.exams.goneBody} testID="exam-hub-gone" />);

  // ---- sheets (shared by every stage) ---------------------------------------------------
  const sheets = (
    <>
      <ChoiceSheet
        visible={sheet === "options"}
        title={copy.exams.hub.optionsTitle}
        options={options}
        currentId=""
        onSelect={(id) => {
          setSheet(null);
          // Android cannot show a new modal while the menu is still closing.
          const later = (next: Sheet) => setTimeout(() => setSheet(next), 350);
          if (id === "settings") later("settings");
          else if (id === "papers") router.push({ pathname: "/exams/[examId]/setup", params: { examId } });
          else if (id === "eligibility") router.push({ pathname: "/exams/[examId]/eligibility", params: { examId } });
          else if (id === "back") later("back");
          else {
            const choice = overflowMoves(status).find((option) => option.key === id);
            if (choice) {
              move.reset();
              setPendingMove(choice);
            }
          }
        }}
        onDismiss={() => setSheet((current) => (current === "options" ? null : current))}
        testIDPrefix="exam-option"
      />
      {pendingMove ? (
        <ConfirmSheet
          title={transitionTitle(pendingMove.key)}
          body={transitionConsequence(pendingMove.key)}
          confirmLabel={transitionLabel(pendingMove.key)}
          keepLabel={copy.exams.hub.keep}
          tone={pendingMove.destructive ? "destructive" : "default"}
          submitting={move.isPending}
          error={move.error}
          onConfirm={() =>
            move.mutate(
              { ...scopeArgs, id: examId, target: pendingMove.target },
              {
                onSuccess: async () => {
                  await invalidateExam();
                  setPendingMove(null);
                  toast.show(transitionLabel(pendingMove.key));
                },
              },
            )
          }
          onClose={() => setPendingMove(null)}
          testIDPrefix="exam-transition"
        />
      ) : null}
      {sheet === "settings" ? (
        <ExamSheet title={t.settings.title} meta={[exam.name, listRow?.termName].filter(Boolean).join(" · ")} onClose={() => setSheet(null)} testID="exam-settings">
          <View style={styles.opts}>
            <SettingRow
              title={t.settings.name}
              meta={exam.name}
              onPress={() => {
                setSheet(null);
                router.push({ pathname: "/exams/exam-form", params: { examId } });
              }}
            />
            <SettingRow
              title={t.settings.counts}
              meta={exam.countsTowardTermResult ? t.settings.countsMeta(plainNumber(exam.weightageInTerm), listRow?.termName ?? "") : t.settings.notCounted}
              onPress={() => {
                setSheet(null);
                router.push({ pathname: "/exams/exam-form", params: { examId } });
              }}
            />
            <View style={[styles.opt, styles.rule]}>
              <View style={styles.grow}>
                <ThemedText style={styles.optTitle}>{t.settings.check}</ThemedText>
                <ThemedText style={styles.optMeta}>{resultsOpen ? t.settings.locked : t.settings.checkMeta}</ThemedText>
              </View>
              <Switch
                value={check}
                disabled={resultsOpen || update.isPending}
                onValueChange={(next) =>
                  update.mutate(
                    { ...scopeArgs, id: examId, data: { checkMarks: next } },
                    {
                      onSuccess: async () => {
                        await invalidateExam();
                        toast.show(t.settings.saved(next));
                      },
                      onError: (cause) => alertError(cause),
                    },
                  )
                }
                trackColor={{ true: colors.accent, false: colors.grabber }}
                thumbColor={colors.surface}
                testID="exam-settings-check"
              />
            </View>
            <SettingRow
              title={t.settings.passRule}
              meta={t.settings.passRuleMeta}
              onPress={() => {
                setSheet(null);
                router.push("/exams/setup/pass-criteria");
              }}
            />
          </View>
          <Note
            tone="white"
            plain
            body={[defaults.data ? t.settings.noteDefault(defaults.data.checkMarksDefault) : null, t.settings.note].filter(Boolean).join(" ")}
          />
        </ExamSheet>
      ) : null}
      {sheet === "back" ? (
        <ExamSheet
          title={t.back.title}
          meta={t.back.meta}
          onClose={() => setSheet(null)}
          testID="exam-back"
          buttons={
            <>
              <Cta
                title={t.back.confirm}
                tone="dark"
                busy={move.isPending}
                onPress={() => {
                  setSheet(null);
                  goTo("marks_entry", t.back.done);
                }}
                testID="exam-back-confirm"
              />
              <Cta title={t.back.keep} tone="ghost" onPress={() => setSheet(null)} />
            </>
          }
        >
          <SumBox
            rows={[
              ...(publishedIds.length > 0
                ? [{ icon: "check" as const, tone: "act" as const, label: t.back.stayPublished(t.results.sections(publishedIds.map((id) => names.className(id) ?? ""))) }]
                : []),
              { icon: "marks", tone: "wait", label: t.back.editAgain },
              { icon: "checkCircle", tone: "blue", label: t.back.checkedStay },
              { icon: "refresh", tone: "muted", label: t.back.update },
            ]}
          />
        </ExamSheet>
      ) : null}
      {sheet === "remind" ? (
        <ExamSheet
          title={t.remindSheet.title}
          meta={t.remindSheet.meta}
          onClose={() => setSheet(null)}
          testID="exam-remind"
          buttons={
            <Cta
              title={t.remindSheet.send}
              icon="share"
              tone="act"
              onPress={() => {
                const lines = missingRows.map((row) => {
                  const paper = paperById.get(row.scheduleId);
                  const label = paper ? sectionLabel(paper.classId, row.sectionId) + " " + subjectOf(paper) : "";
                  return "• " + label + (row.teacher ? " (" + row.teacher + ")" : "") + ": " + t.remindSheet.row(row.students - row.entered);
                });
                void Share.share({ message: t.remindSheet.message(exam.name, lines.join("\n")) });
              }}
              testID="exam-remind-send"
            />
          }
        >
          <View style={styles.sheetList}>
            {missingRows.map((row, index) => {
              const paper = paperById.get(row.scheduleId);
              return (
                <Row
                  key={`${row.scheduleId}-${row.sectionId ?? ""}`}
                  first={index === 0}
                  title={paper ? `${sectionLabel(paper.classId, row.sectionId)} · ${subjectOf(paper)}` : ""}
                  meta={[row.teacher, paper ? dayLabel(paper.examDate.slice(0, 10)) : null].filter(Boolean).join(" · ")}
                  right={<ThemedText style={styles.leftCount}>{t.remindSheet.row(row.students - row.entered)}</ThemedText>}
                  onPress={() => {
                    setSheet(null);
                    openPaper(row.scheduleId, row.sectionId);
                  }}
                />
              );
            })}
          </View>
        </ExamSheet>
      ) : null}
      {sheet === "correctPick" ? (
        <ChoiceSheet
          visible
          title={t.results.correct}
          options={publishedIds.map((id) => ({ id, label: names.className(id) ?? "" }))}
          currentId=""
          onSelect={(id) => {
            setSheet(null);
            openClass(id, true);
          }}
          onDismiss={() => setSheet(null)}
          testIDPrefix="exam-correct-class"
        />
      ) : null}
      {sheet === "publish" ? (
        <PublishSheet
          classes={readyClasses}
          busy={publishing}
          onClose={() => setSheet(null)}
          onPublish={async () => {
            setPublishing(true);
            const ok: string[] = [];
            const failed: string[] = [];
            let cards = 0;
            for (const row of readyClasses) {
              try {
                await results.publishClass(row.classId);
                ok.push(row.name);
                cards += row.cards;
              } catch {
                failed.push(row.name);
              }
            }
            setPublishing(false);
            setSheet(null);
            if (ok.length > 0) toast.show(t.publish.done(ok.join(", "), cards));
            if (failed.length > 0) Alert.alert(t.publish.failed(failed.join(", ")));
          }}
        />
      ) : null}
    </>
  );

  // Draft and scheduled: the exam screen IS the Papers screen.
  if (preEntry && scope.canUpdate) {
    return (
      <ExamSetupScreen
        embedded={{
          title: exam.name,
          meta,
          header: <Beads beads={beads} testID="exam-beads" />,
          overflowAction,
          nextStep: (() => {
            const primary = stageMoves(status).primary;
            if (!primary) return undefined;
            return (
              <FootBar>
                <Cta
                  title={transitionLabel(primary.key)}
                  disabled={papers.length === 0}
                  onPress={() => {
                    move.reset();
                    setPendingMove(primary);
                  }}
                  testID="exam-hub-primary"
                />
              </FootBar>
            );
          })(),
          extras: sheets,
        }}
      />
    );
  }

  // ---- a teacher who does not run the exam: their own papers (F3) ---------------------------
  if (!office) {
    const myRows: MyPaper[] = mine.map((paper) => {
      const row = rows.find((r) => r.scheduleId === paper.scheduleId && r.sectionId === paper.sectionId);
      const label = `${paper.className.replace(/^Class\s+/i, "")}-${paper.sectionName} · ${paper.subjectName}`;
      const checked = Boolean(row && row.students > 0 && row.verified >= row.students);
      const state: MyPaper["state"] = checked
        ? "checked"
        : paper.entered >= paper.students
          ? "entered"
          : paper.entered > 0
            ? "partial"
            : "notStarted";
      const metaLine =
        state === "checked"
          ? t.teacher.checkedBy
          : state === "entered"
            ? check
              ? t.teacher.enteredWaiting(paper.students)
              : t.teacher.enteredAll(paper.students)
            : state === "partial"
              ? t.teacher.left(paper.entered, paper.students)
              : t.teacher.notStartedMeta(dayLabel(paper.examDate.slice(0, 10)));
      return { key: `${paper.scheduleId}-${paper.sectionId}`, label, meta: metaLine, state, onPress: () => openPaper(paper.scheduleId, paper.sectionId) };
    });
    const entered = myRows.filter((row) => row.state === "entered" || row.state === "checked").length;
    const waitingOne = check ? myRows.find((row) => row.state === "entered") : undefined;
    return frame(
      <View style={styles.body}>
        {myRows.length === 0 ? (
          <EmptyState icon="exams" title={t.teacher.nothing} testID="exam-mine-empty" />
        ) : (
          <>
            <NowCard
              label={t.teacher.yourPapers}
              big={String(entered)}
              of={t.teacher.enteredOf(entered, myRows.length)}
              segments={[{ value: entered, color: colors.accent }]}
              total={myRows.length}
              testID="exam-mine-now"
            />
            <TeacherPapers papers={myRows} note={waitingOne ? t.teacher.note(waitingOne.label.split(" · ")[0] ?? "") : null} />
          </>
        )}
        {sheets}
      </View>,
    );
  }

  // ---- Exam days (F4) -----------------------------------------------------------------------
  if (status === "ongoing") {
    const todayGroup = days.find((day) => day.date === today) ?? null;
    const next = days.filter((day) => day.date > today).slice(0, 3);
    const last = days[days.length - 1]?.date ?? null;
    const dayRow = (day: { date: string; papers: ExamPaper[] }, mode: "today" | "next", first: boolean) => {
      const tile = dayTile(day.date);
      const subjects = [...new Set(day.papers.map((p) => subjectOf(p)))].join(", ");
      const classes = [...new Set(day.papers.map((p) => p.classId))].sort((a, b) => names.classOrder(a) - names.classOrder(b));
      const classText =
        classes.length > 2
          ? `Classes ${short(classes[0]!)}–${short(classes[classes.length - 1]!)}`
          : `Classes ${classes.map(short).join(", ")}`;
      const first0 = day.papers[0];
      const time = first0 ? `${formatClock(first0.startTime.slice(0, 5))}` : null;
      const metaLine = [classText, day.date === last && mode === "next" ? t.days.last : time, mode === "today" ? t.days.sections(day.papers.length) : null]
        .filter(Boolean)
        .join(" · ");
      return (
        <View key={day.date} style={[styles.dayRow, first ? null : styles.rule]} testID={`exam-day-${day.date}`}>
          {tile ? <DateTile weekday={tile.weekday} day={tile.day} mode={mode} /> : null}
          <View style={styles.grow}>
            <ThemedText style={styles.dayTitle}>{subjects}</ThemedText>
            <ThemedText style={styles.dayMeta}>{metaLine}</ThemedText>
          </View>
        </View>
      );
    };
    return frame(
      <View style={styles.body}>
        <Beads beads={beads} testID="exam-beads" />
        <NowCard
          label={t.days.dayOf(Math.max(1, daysDone), days.length)}
          big={String(writtenPapers)}
          of={t.days.writtenOf(papers.length)}
          segments={[{ value: writtenPapers, color: ink.indigo }]}
          total={papers.length}
          testID="exam-days-now"
        />
        <SecHead title={t.days.today(dayLabel(today) ?? "")} />
        {todayGroup ? <XCard>{dayRow(todayGroup, "today", true)}</XCard> : <Note tone="white" body={t.days.nothingToday} />}
        {next.length > 0 ? (
          <>
            <SecHead title={t.days.next} right={t.days.allDates} onRight={() => router.push({ pathname: "/exams/[examId]/setup", params: { examId } })} />
            <XCard>{next.map((day, index) => dayRow(day, "next", index === 0))}</XCard>
          </>
        ) : null}
        {sheets}
      </View>,
      scope.canUpdate ? (
        <FootBar hint={unwritten.length === 0 ? t.days.allWritten : t.days.hint}>
          <Cta title={t.days.openMarks} busy={move.isPending} onPress={() => goTo("marks_entry", t.moved.marks)} testID="exam-open-marks" />
        </FootBar>
      ) : undefined,
    );
  }

  // ---- Marks (A1, A2, F4b) ---------------------------------------------------------------------
  const bars: ClassBar[] = classIds.map((classId) => {
    const own = countRows.filter((row) => paperById.get(row.scheduleId)?.classId === classId);
    const done = own.filter((row) => paperReady(row, check)).length;
    const waiting = check ? own.filter(paperWaitingCheck).length : 0;
    return {
      classId,
      name: names.className(classId) ?? "",
      ready: done,
      total: own.length,
      segments: check
        ? [
            { value: done, color: ink.blue },
            { value: waiting, color: ink.mint },
          ]
        : [{ value: done, color: colors.accent }],
    };
  });
  const grids = new Map<string, GridClass>();
  for (const classId of classIds) {
    // Columns are the sections that actually sit this class's papers (an exam
    // from an earlier session has that session's sections), else the list.
    const sittingIds = [
      ...new Set(placed.filter((r) => paperById.get(r.scheduleId)?.classId === classId).map((r) => r.sectionId)),
    ];
    const listed = (sections.data ?? []).filter((row) => row.classId === classId).map((row) => row.id as string | null);
    const colIds = (sittingIds.length > 0 ? sittingIds : listed).sort((a, b) => sectionName(a).localeCompare(sectionName(b)));
    const columns =
      colIds.length === 0
        ? [{ key: "all", label: names.className(classId) ?? "", id: null as string | null }]
        : colIds.map((id) => {
            const students = placed.find((r) => r.sectionId === id && paperById.get(r.scheduleId)?.classId === classId)?.students;
            const name = id ? sectionName(id) : "";
            const head = id ? (name ? `${short(classId)}-${name}` : short(classId)) : sectioned.has(classId) ? t.marks.noSection : (names.className(classId) ?? "");
            return { key: id ?? "all", label: students ? `${head} · ${students}` : head, id };
          });
    const classPapers = [...papers, ...termGrades].filter((paper) => paper.classId === classId);
    const subjectIds = [...new Set(classPapers.map((paper) => paper.subjectId))].sort((a, b) =>
      (names.subjectName(a) ?? "").localeCompare(names.subjectName(b) ?? ""),
    );
    grids.set(classId, {
      classId,
      columns,
      subjects: subjectIds.map((subjectId) => {
        const own = classPapers.filter((paper) => paper.subjectId === subjectId);
        const who: { firstName: string; userId: string | null }[] = [];
        const cells = columns.map((col) => {
          const paper = own.find((p) => p.sectionId === col.id) ?? own.find((p) => p.sectionId === null);
          if (!paper) return null;
          const row = rows.find((r) => r.scheduleId === paper.id && r.sectionId === col.id);
          if (!row) return null;
          for (const tch of row.teachers ?? []) {
            if (!who.some((w) => (w.userId && w.userId === tch.userId) || w.firstName === tch.firstName)) who.push(tch);
          }
          const isWrittenNow = paper.isTermGrade || isWritten(paper.examDate, today);
          const st = paperState(row, { checkMarks: check, written: isWrittenNow });
          const tile = dayTile(paper.examDate.slice(0, 10));
          const label =
            st === "checked"
              ? check
                ? t.marks.tags.checked
                : t.marks.tags.entered
              : st === "entered"
                ? t.marks.tags.entered
                : st === "partial"
                  ? t.marks.tags.partial(row.entered, row.students)
                  : st === "notWritten"
                    ? t.marks.tags.exam(tile ? `${tile.day} ${tile.month}` : "")
                    : t.marks.tags.notStarted;
          const tone =
            st === "checked" ? (check ? "blue" : "act") : st === "entered" ? "act" : st === "partial" ? "wait" : st === "notWritten" ? "indigo" : "quiet";
          return {
            key: `${paper.id}-${col.key}`,
            label,
            tone: tone as "blue" | "act" | "wait" | "indigo" | "quiet",
            onPress: st === "notWritten" ? undefined : () => openPaper(paper.id, col.id),
          };
        });
        const isMe = who.some((w) => w.userId !== null && w.userId === myUserId);
        const others = who.filter((w) => !(w.userId !== null && w.userId === myUserId)).map((w) => w.firstName);
        return { key: subjectId, name: names.subjectName(subjectId) ?? "", teacher: { you: isMe, others }, cells };
      }),
    });
  }

  if (status === "marks_entry") {
    const total = countRows.length;
    const teachers = new Set(missingRows.flatMap((row) => (row.teachers ?? []).map((tch) => tch.userId ?? tch.firstName)));
    const oldest = missingRows
      .map((row) => {
        const paper = paperById.get(row.scheduleId);
        return paper && !paper.isTermGrade ? paper.examDate.slice(0, 10) : "";
      })
      .filter(Boolean)
      .sort()[0];
    const yours = mine
      .filter((paper) => paper.entered < paper.students && isWritten(paper.examDate, today))
      .sort((a, b) => a.examDate.localeCompare(b.examDate))[0];
    const nextUnwritten = byDay(unwritten)[0] ?? null;
    const allReady = total > 0 && readyRows.length === total && unwritten.length === 0;
    const needs = [
      check && scope.canVerify && waitingRows.length > 0 ? "check" : null,
      missingRows.length > 0 ? "missing" : null,
      yours ? "yours" : null,
    ].filter(Boolean).length;
    const nextTile = nextUnwritten ? dayTile(nextUnwritten.date) : null;
    const nextSubject = nextUnwritten ? [...new Set(nextUnwritten.papers.map((p) => subjectOf(p)))].join(", ") : "";
    const hint = allReady
      ? null
      : nextUnwritten && nextTile
        ? t.marks.waitWritten(nextSubject, `${nextTile.weekday} ${nextTile.day}`, total - readyRows.length)
        : t.marks.toGo(total - readyRows.length);
    return frame(
      <View style={styles.body}>
        <Beads beads={beads} testID="exam-beads" />
        <NowCard
          label={check ? t.marks.readyLabel : t.marks.enteredLabel}
          big={String(readyRows.length)}
          of={unwritten.length > 0 ? t.marks.writtenOf(total) : check ? t.marks.readyOf(total) : t.marks.enteredOf(total)}
          segments={check ? [{ value: readyRows.length, color: ink.blue }, { value: enteredOnly, color: ink.mint }] : [{ value: readyRows.length, color: colors.accent }]}
          total={total}
          keys={
            check
              ? [
                  { color: ink.blue, label: t.marks.keyChecked(readyRows.length) },
                  { color: ink.mint, label: t.marks.keyEntered(enteredOnly) },
                  { color: colors.grabber, label: t.marks.keyMissing(total - readyRows.length - enteredOnly) },
                ]
              : undefined
          }
          testID="exam-marks-now"
        />
        {nextUnwritten && nextTile ? (
          <XCard>
            <View style={styles.dayRow}>
              <DateTile weekday={nextTile.weekday} day={nextTile.day} mode="next" />
              <View style={styles.grow}>
                <ThemedText style={styles.dayTitle}>{t.marks.stillToWrite(nextSubject)}</ThemedText>
                <ThemedText style={styles.dayMeta}>
                  {t.marks.stillToWriteMeta(
                    (() => {
                      const ids = [...new Set(unwritten.map((p) => p.classId))].sort((a, b) => names.classOrder(a) - names.classOrder(b));
                      return ids.length > 2 ? `Classes ${short(ids[0]!)}–${short(ids[ids.length - 1]!)}` : `Classes ${ids.map(short).join(", ")}`;
                    })(),
                    unwritten.length,
                  )}
                </ThemedText>
              </View>
            </View>
          </XCard>
        ) : null}
        {allReady ? (
          <Note
            tone="act"
            icon="check"
            title={check ? t.marks.allCheckedTitle : t.marks.allInTitle}
            body={check ? t.marks.allCheckedBody : t.marks.allInBody}
            testID="exam-all-in"
          />
        ) : null}
        {needs > 0 ? (
          <>
            <SecHead title={t.marks.needsYou} count={needs} />
            <XCard>
              {[
                check && scope.canVerify && waitingRows[0] ? (
                  <Row
                    key="check"
                    icon="checkCircle"
                    tone="blue"
                    title={t.marks.checkPapers(waitingRows.length)}
                    meta={t.marks.checkMeta}
                    onPress={() => openPaper(waitingRows[0]!.scheduleId, waitingRows[0]!.sectionId)}
                    right={<Go label={t.marks.check} tone="blue" onPress={() => openPaper(waitingRows[0]!.scheduleId, waitingRows[0]!.sectionId)} />}
                    testID="exam-needs-check"
                  />
                ) : null,
                missingRows.length > 0 ? (
                  <Row
                    key="missing"
                    icon="comments"
                    tone="wait"
                    title={t.marks.notEntered(missingRows.length, unwritten.length > 0)}
                    meta={t.marks.notEnteredMeta(teachers.size, oldest ? (dayLabel(oldest)?.split(" ").slice(1).join(" ") ?? null) : null)}
                    onPress={() => setSheet("remind")}
                    right={<Go label={t.marks.remind} tone="wait" onPress={() => setSheet("remind")} />}
                    testID="exam-needs-remind"
                  />
                ) : null,
                yours ? (
                  <Row
                    key="yours"
                    icon="edit"
                    tone="act"
                    title={t.marks.yourPaper(`${yours.className.replace(/^Class\s+/i, "")}-${yours.sectionName} ${yours.subjectName}`)}
                    meta={t.marks.yourPaperMeta(yours.entered, yours.students)}
                    onPress={() => openPaper(yours.scheduleId, yours.sectionId)}
                    right={<Go label={t.marks.enter} onPress={() => openPaper(yours.scheduleId, yours.sectionId)} />}
                    testID="exam-needs-yours"
                  />
                ) : null,
              ].filter(Boolean)}
            </XCard>
          </>
        ) : null}
        <PapersBlock bars={bars} grids={grids} check={check} allLabel={`${readyRows.length}/${total}`} />
        {sheets}
      </View>,
      scope.canUpdate ? (
        <FootBar hint={hint}>
          <Cta
            title={t.marks.toResults}
            disabled={!allReady}
            busy={move.isPending}
            onPress={() => goTo("under_verification", t.moved.results)}
            testID="exam-go-results"
          />
        </FootBar>
      ) : undefined,
    );
  }

  // ---- Results and published (C1, D2) -------------------------------------------------------------
  const loadingResults = tables.some((q) => q.isPending && q.fetchStatus !== "idle");
  const latest = summaries.reduce<string | null>((acc, row) => (row.state !== "none" && row.computedAt && (!acc || row.computedAt > acc) ? row.computedAt : acc), null);
  const ordered = [
    ...summaries.filter((row) => row.state !== "published"),
    ...summaries.filter((row) => row.state === "published"),
  ];
  const publishedFirst = status !== "under_verification" || publishedIds.length > 0;
  const shown = publishedFirst
    ? [...summaries.filter((row) => row.state === "published" || row.state === "correction"), ...summaries.filter((row) => row.state !== "published" && row.state !== "correction")]
    : ordered;
  const footer =
    scope.canPublish && status === "under_verification" ? (
      <FootBar
        hint={
          needsLook.length === 1
            ? t.results.waits(needsLook[0]!.name)
            : needsLook.length > 1
              ? t.results.waitsMany(needsLook.length)
              : null
        }
      >
        <Cta
          title={readyClasses.length > 0 ? t.results.publishReady(readyClasses.length) : t.results.nothingReady}
          tone="dark"
          disabled={readyClasses.length === 0}
          onPress={() => setSheet("publish")}
          testID="exam-publish-ready"
        />
      </FootBar>
    ) : undefined;
  return frame(
    <View style={styles.body}>
      <Beads beads={beads} testID="exam-beads" />
      {loadingResults ? (
        <Skeleton height={220} />
      ) : (
        <XCard testID="exam-results">
          {shown.map((row, index) => (
            <ClassCard
              key={row.classId}
              data={row}
              first={index === 0}
              onOpen={() => openClass(row.classId)}
              onRecalc={() => void recalc(row.classId)}
              onCards={() => router.push({ pathname: "/exams/[examId]/class/[classId]/cards", params: { examId, classId: row.classId } })}
              onPrint={() => void printCards(row.classId)}
              onPdf={() => void shareCards(row.classId)}
            />
          ))}
        </XCard>
      )}
      {publishedIds.length > 0 && scope.canPublish ? (
        <XCard>
          <Row
            first
            icon="edit"
            tone="quiet"
            title={t.results.correct}
            meta={t.results.correctMeta}
            onPress={() => (publishedIds.length === 1 ? openClass(publishedIds[0]!, true) : setSheet("correctPick"))}
            right={<AppIcon name="chevronRight" size={18} color={colors.chevron} />}
            testID="exam-correct"
          />
        </XCard>
      ) : null}
      {status === "under_verification" && latest ? (
        <Note tone="white" body={t.results.workedOut(agoLabel(latest), placed.length)} />
      ) : null}
      {sheets}
    </View>,
    footer,
  );
}

/** The back moves and the lock (the forward move is the footer's; Back to Marks has its own sheet). */
function overflowMoves(status: string) {
  return stageMoves(status).overflow.filter((option) => option.target !== "marks_entry");
}

function SettingRow({ title, meta, onPress }: { title: string; meta: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.opt, styles.rule, pressed ? styles.pressed : null]}>
      <View style={styles.grow}>
        <ThemedText style={styles.optTitle}>{title}</ThemedText>
        <ThemedText style={styles.optMeta}>{meta}</ThemedText>
      </View>
      <AppIcon name="chevronRight" size={18} color={colors.chevron} />
    </Pressable>
  );
}

export function PublishSheet({
  classes,
  busy,
  onClose,
  onPublish,
}: {
  classes: (ClassCardData & { failRule: number; ruleNeeded: number | null; ruleCounted: number; checked: number; papers: number })[];
  busy: boolean;
  onClose: () => void;
  onPublish: () => void;
}) {
  const sum = classes.reduce(
    (acc, row) => ({
      pass: acc.pass + (row.tally?.pass ?? 0),
      comp: acc.comp + (row.tally?.compartment ?? 0),
      fail: acc.fail + (row.tally?.fail ?? 0),
      total: acc.total + (row.tally?.total ?? 0),
      checked: acc.checked + row.checked,
      papers: acc.papers + row.papers,
      failRule: acc.failRule + row.failRule,
    }),
    { pass: 0, comp: 0, fail: 0, total: 0, checked: 0, papers: 0, failRule: 0 },
  );
  const ruleRow = classes.find((row) => row.ruleNeeded !== null);
  const one = classes.length === 1 ? classes[0]! : null;
  return (
    <ExamSheet
      title={one ? t.publish.titleOne(one.name) : t.publish.titleMany(classes.length)}
      meta={t.publish.meta(sum.total)}
      onClose={onClose}
      testID="exam-publish"
      buttons={
        sum.failRule > 0 && ruleRow ? (
          <>
            <Cta title={t.publish.fixFirst} onPress={() => { onClose(); router.push("/exams/setup/pass-criteria"); }} />
            <Cta title={t.publish.anyway} tone="ghostFail" busy={busy} onPress={onPublish} />
          </>
        ) : (
          <>
            <Cta title={one ? t.publish.publishOne(one.name) : t.publish.publish} tone="dark" busy={busy} onPress={onPublish} testID="exam-publish-confirm" />
            <Cta title={t.publish.cancel} tone="ghost" onPress={onClose} />
          </>
        )
      }
    >
      <SumBox
        rows={[
          { icon: "check", tone: "act", label: t.publish.pass, value: String(sum.pass) },
          ...(sum.comp > 0 ? [{ icon: "swap" as const, tone: "plum" as const, label: t.publish.compartment, value: String(sum.comp), valueTone: "plum" as const }] : []),
          { icon: "close", tone: "fail", label: t.publish.fail, value: String(sum.fail), valueTone: "fail" },
          { icon: "checkCircle", tone: "blue", label: t.publish.checked, value: `${sum.checked} of ${sum.papers}` },
        ]}
      />
      {sum.failRule > 0 && ruleRow?.ruleNeeded ? (
        <View style={styles.sheetGap}>
          <Note tone="fail" icon="filter" title={t.publish.ruleWarn(sum.failRule, sum.total)} body={t.publish.ruleWarnBody(ruleRow.ruleNeeded, ruleRow.ruleCounted)} />
        </View>
      ) : null}
    </ExamSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  opts: { marginTop: spacing.md },
  opt: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 13 },
  optTitle: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  optMeta: { fontSize: fontSize.fine, color: colors.muted, marginTop: 2, lineHeight: 18 },
  sheetList: { marginTop: spacing.md, marginHorizontal: -spacing.lg },
  sheetGap: { marginTop: spacing.md },
  leftCount: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.tone.caution.fg },
  dayRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 11, paddingHorizontal: 14, minHeight: 56 },
  dayTitle: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  dayMeta: { fontSize: fontSize.fine, color: colors.muted, marginTop: 1 },
});
