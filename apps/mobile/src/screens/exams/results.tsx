import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { checkCorrection, isoOf, publicationState } from "../../lib/exam-results";
import type { PublicationRow, RevisionType } from "../../lib/exam-results";
import { readPolicy, studentOutcome, tally } from "../../lib/exam-stage";
import type { Outcome } from "../../lib/exam-stage";
import { plainNumber } from "../../lib/exam-view";
import { formatReadableDate } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { PublishSheet } from "./hub";
import { Cta, ExamSheet, FootBar, Note, Picker, Pills, Tag, XCard, ink, useToast } from "./stage-ui";
import type { ClassCardData } from "./stage-views";
import { useClassResults, useCorrection, usePublications, useResultActions, useStudentEntries } from "./use-results";
import { useClassSubjectNames, useExamDetail, useExamScope } from "./use-exam-data";
import { useClassReadiness } from "./use-review-counts";

/**
 * One class's results (ADR-078, mockup C2, C3, F6, F7): the section picker
 * first, four numbers, then everyone best first with the reason under every
 * result that isn't a clean pass. A student opens a sheet with the verdict in
 * words and each subject's real "out of". Before publishing the footer
 * publishes (or recalculates when marks changed); after, a mark is corrected
 * here and the changed cards are re-issued in one go.
 */

const r = {
  title: (name: string) => `${name} results`,
  meta: (exam: string, n: number) => `${exam} · ${n} students`,
  allSections: "All sections",
  pass: "pass",
  fail: "fail",
  comp: "compartment",
  absent: "absent",
  average: "average",
  everyone: "Everyone",
  needsLook: "Needs a look",
  failF: "Fail",
  absentF: "Absent",
  grace: "Grace",
  rankClass: "Rank in class · best first",
  rankSection: "Rank in section · best first",
  roll: (section: string | null, roll: string | null) => [section, roll ? `roll ${roll}` : null].filter(Boolean).join(" · "),
  failedSubjects: (list: string) => `Failed ${list}`,
  mustAbsent: (subject: string) => `Absent for ${subject}, which must be passed`,
  mustFail: (subject: string) => `Failed ${subject}, which must be passed`,
  rule: (needed: number, counted: number) => `Pass rule needs ${needed} subjects; ${counted} count here`,
  tooMany: (failed: number, cap: number) => `Failed ${failed} subjects (only ${cap} can be re-sat)`,
  compartment: (list: string) => `Compartment in ${list}`,
  graceLine: (grace: number, subject: string, before: number) => `Passed with ${grace} grace in ${subject} (${before} + ${grace})`,
  absentFor: (list: string) => `Absent for ${list}`,
  notComputed: "Results aren't worked out yet",
  notComputedBody: "Recalculate to work them out from the marks.",
  stale: "Marks changed after the last calculation",
  staleBody: "Recalculate before publishing so the cards show the newest marks.",
  recalc: "Recalculate",
  publish: (name: string) => `Publish ${name}`,
  tagPass: "Pass",
  tagFail: "Fail",
  tagComp: "Comp.",
  tagAbsent: "Absent",
  tagExempt: "Exempt",
  tagGrace: "Grace",
  // student sheet
  sheetMeta: (section: string | null, roll: string | null, rank: number | null, of: number) =>
    [section, roll ? `roll ${roll}` : null, rank ? `rank ${rank} of ${of}` : null].filter(Boolean).join(" · "),
  verdictPass: "Passes this exam",
  verdictFail: "Fails this exam",
  verdictComp: "Compartment",
  verdictPassBody: "Every counted subject is at or above its pass mark.",
  fixMark: "Fix a mark",
  preview: "Preview card",
  // corrections
  correctTitle: (name: string, subject: string) => `Correct ${name}'s ${subject}`,
  correctMeta: (section: string | null, published: string | null, max: string) =>
    [section, published ? `published ${published}` : null, `out of ${max}`].filter(Boolean).join(" · "),
  published: "Published",
  correctMark: "Correct mark",
  why: "Why",
  reasons: { marks_correction: "Wrong total", re_evaluation: "Re-evaluation", data_entry_error: "Typing mistake", other: "Other" } as Record<RevisionType, string>,
  addCorrection: "Add correction",
  cancel: "Cancel",
  part: "Part",
  effect: (passes: boolean, subject: string) => (passes ? `Passes ${subject} with this mark` : `Still below the pass mark in ${subject}`),
  effectBody: "Nothing reaches families until you re-issue the card.",
  waiting: (n: number) => `${n} ${n === 1 ? "correction" : "corrections"} waiting`,
  waitingBody: "Families still see the published cards. Re-issue to send the corrected ones.",
  cardsChange: (n: number) => `${n} ${n === 1 ? "card changes" : "cards change"}`,
  cardsChangeMeta: "Recalculated and re-issued together",
  reissue: (n: number) => `Re-issue ${n} ${n === 1 ? "card" : "cards"}`,
  close: "Close corrections",
  discard: "Discard",
  discardTitle: "Discard these corrections?",
  discardBody: "Each changed mark goes back to what was published, and families keep the cards they have.",
  keepChanges: "Keep them",
  discardReason: "Correction discarded",
  discarded: "Corrections discarded",
  by: (type: string, who: string | null) => [type, who ? `by ${who}` : null].filter(Boolean).join(" · "),
  correctHint: "Tap a student, then Fix a mark, to correct a published mark.",
  reissued: (n: number) => `${n} ${n === 1 ? "card" : "cards"} re-issued`,
  added: "Correction added · re-issue to send it",
};

const n = (v: string | null | undefined) => (v == null ? 0 : Number(v));
const marks = (v: string | null | undefined) => (v == null ? "–" : plainNumber(v));

type Filter = "all" | "look" | "fail" | "absent" | "grace";

export function ClassResultsScreen() {
  const { examId = "", classId = "", correct } = useLocalSearchParams<{ examId: string; classId: string; correct?: string }>();
  const scope = useExamScope();
  const detail = useExamDetail(examId);
  const names = useClassSubjectNames();
  const table = useClassResults(examId, classId);
  const publications = usePublications(examId);
  const readiness = useClassReadiness(examId, classId, true);
  const results = useResultActions(examId);
  const utils = trpc.useUtils();
  const toast = useToast();
  const correction = useCorrection(examId);

  const [section, setSection] = useState<string>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [correctFor, setCorrectFor] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const exam = detail.data?.exam ?? null;
  const data = table.data ?? null;
  const className = names.className(classId) ?? "";
  const short = className.replace(/^Class\s+/i, "");
  const pub: PublicationRow | null = (publications.data ?? []).find((row) => row.classId === classId) ?? null;
  const pubState = publicationState(pub ?? undefined);
  const published = pubState !== null;
  const windowOpen = pubState === "revision_open";
  const pending = trpc.exam.publication.pendingRevisions.useQuery(
    { organizationId: scope.organizationId ?? "", ...(scope.schoolId ? { schoolId: scope.schoolId } : {}), id: examId, classId },
    { enabled: windowOpen && scope.ready, staleTime: 5_000 },
  );

  const subjectName = (id: string) => data?.subjects.find((s) => s.id === id)?.name ?? names.subjectName(id) ?? "";
  const rows = useMemo(() => {
    if (!data) return [];
    const bySubject = new Map<string, typeof data.subjectResults>();
    for (const row of data.subjectResults) {
      const list = bySubject.get(row.studentId);
      if (list) list.push(row);
      else bySubject.set(row.studentId, [row]);
    }
    const termBy = new Map(data.termResults.map((row) => [row.studentId, row]));
    return data.roster.map((student) => {
      const term = termBy.get(student.studentId) ?? null;
      const subjects = bySubject.get(student.studentId) ?? [];
      return { student, term, subjects, outcome: studentOutcome(term, subjects) };
    });
  }, [data]);

  const sections = [...new Set(rows.map((row) => row.student.sectionName).filter((v): v is string => Boolean(v)))].sort();
  const inSection = rows.filter((row) => section === "all" || row.student.sectionName === section);
  const t = tally(inSection.map((row) => row.outcome));
  const graceCount = inSection.filter((row) => row.outcome.kind === "grace").length;
  const lookCount = inSection.filter((row) => row.outcome.kind !== "pass" && row.outcome.kind !== "none").length;
  const avg = (() => {
    const pcts = inSection.map((row) => row.term?.percentage).filter((p): p is string => p != null).map(Number);
    return pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  })();
  const rank = (row: (typeof rows)[number]) => (section === "all" ? row.term?.rankInClass : row.term?.rankInSection) ?? null;
  const listed = inSection
    .filter((row) =>
      filter === "all"
        ? true
        : filter === "look"
          ? row.outcome.kind !== "pass" && row.outcome.kind !== "none"
          : filter === "fail"
            ? row.outcome.kind === "fail"
            : filter === "absent"
              ? row.outcome.kind === "absent" || (row.outcome.kind === "fail" && row.outcome.reason.kind === "mustPassAbsent")
              : row.outcome.kind === "grace",
    )
    .sort((a, b) => (rank(a) ?? 9999) - (rank(b) ?? 9999) || n(b.term?.percentage) - n(a.term?.percentage));

  const reasonOf = (o: Outcome, subjects: (typeof rows)[number]["subjects"]): { text: string; tone: "fail" | "plum" | "muted" } | null => {
    const markOf = (id: string) => {
      const s = subjects.find((x) => x.subjectId === id);
      return s && s.finalMarks != null ? ` (${marks(s.finalMarks)}/${marks(s.maxMarks)})` : "";
    };
    if (o.kind === "fail") {
      const reason = o.reason;
      if (reason.kind === "subjects") {
        const list = reason.subjectIds.map((id, i) => `${subjectName(id)}${i === 0 ? markOf(id) : ""}`);
        return { text: r.failedSubjects(list.join(" and ")), tone: "fail" };
      }
      if (reason.kind === "mustPassAbsent") return { text: r.mustAbsent(subjectName(reason.subjectId)), tone: "fail" };
      if (reason.kind === "mustPass") return { text: r.mustFail(subjectName(reason.subjectId)), tone: "fail" };
      if (reason.kind === "tooMany") return { text: r.tooMany(reason.failed, reason.cap), tone: "fail" };
      return { text: r.rule(reason.needed, reason.counted), tone: "fail" };
    }
    if (o.kind === "compartment") {
      const list = o.subjectIds.map((id, i) => `${subjectName(id)}${o.subjectIds.length === 1 && i === 0 ? markOf(id) : ""}`);
      return { text: r.compartment(list.join(" and ")), tone: "plum" };
    }
    if (o.kind === "grace") return { text: r.graceLine(o.grace, subjectName(o.subjectId), o.before), tone: "muted" };
    if (o.kind === "absent") return { text: r.absentFor(o.subjectIds.map(subjectName).join(", ")), tone: "muted" };
    return null;
  };

  const stale = readiness.data?.staleCompute ?? false;
  const computed = (data?.termResults.length ?? 0) > 0;
  const policy = readPolicy(data?.termResults[0]?.passPolicySnapshot);
  const counted = [...new Set((data?.subjectResults ?? []).filter((s) => s.countsTowardResult).map((s) => s.subjectId))];
  const failRule = rows.filter((row) => row.outcome.kind === "fail" && row.outcome.reason.kind === "rule").length;
  const ruleNeeded = policy?.minSubjectsToPass != null && policy.minSubjectsToPass > counted.length ? policy.minSubjectsToPass : null;

  const recalc = async () => {
    if (!exam) return;
    setBusy(true);
    try {
      await results.compute(classId);
      await results.computeRanks(exam.termId);
      await utils.exam.eligibility.readiness.invalidate();
      toast.show(`${className} results updated`);
    } catch (cause) {
      Alert.alert(toFriendlyError(cause).message);
    } finally {
      setBusy(false);
    }
  };

  const cardData: ClassCardData & { failRule: number; ruleNeeded: number | null; ruleCounted: number; checked: number; papers: number } = {
    classId,
    name: className,
    state: "ready",
    publishedOn: null,
    tally: tally(rows.map((row) => row.outcome)),
    avg: null,
    warn: null,
    cards: rows.length,
    sections,
    busy: false,
    failRule,
    ruleNeeded,
    ruleCounted: counted.length,
    checked: readiness.data ? (readiness.data.verifiedEntries >= readiness.data.expectedEntries ? 1 : 0) : 0,
    papers: 1,
  };

  const sheetRow = sheetFor ? rows.find((row) => row.student.studentId === sheetFor) ?? null : null;

  const footer =
    !published && scope.canPublish && exam?.status === "under_verification" ? (
      <FootBar hint={stale ? r.staleBody : null}>
        {stale || !computed ? (
          <Cta title={r.recalc} icon="refresh" busy={busy} onPress={() => void recalc()} testID="results-recalc" />
        ) : (
          <Cta title={r.publish(className)} tone="dark" onPress={() => setPublishOpen(true)} testID="results-publish" />
        )}
      </FootBar>
    ) : windowOpen && scope.canPublish ? (
      <FootBar>
        <Cta
          title={r.discard}
          tone="ghost"
          busy={busy}
          onPress={() => {
            Alert.alert(r.discardTitle, r.discardBody, [
              { text: r.keepChanges, style: "cancel" },
              {
                text: r.discard,
                style: "destructive",
                onPress: async () => {
                  setBusy(true);
                  try {
                    // Put each changed mark back to what was published (the
                    // oldest change in the window holds it), through the same
                    // recorded path, then close the window.
                    const firstById = new Map<string, NonNullable<typeof pending.data>[number]>();
                    for (const change of [...(pending.data ?? [])].reverse()) {
                      if (!firstById.has(change.componentResultId)) firstById.set(change.componentResultId, change);
                    }
                    for (const change of firstById.values()) {
                      await correction.apply({
                        componentResultId: change.componentResultId,
                        revisedMarks: change.previousMarks,
                        revisedGrade: change.previousGrade,
                        revisionType: "other",
                        reason: r.discardReason,
                      });
                    }
                    await results.closeWindow(classId);
                    toast.show(r.discarded);
                  } catch (cause) {
                    Alert.alert(toFriendlyError(cause).message);
                  } finally {
                    setBusy(false);
                  }
                },
              },
            ]);
          }}
          style={styles.discard}
          testID="results-discard"
        />
        <Cta
          title={(pending.data?.length ?? 0) > 0 ? r.reissue(new Set((pending.data ?? []).map((p) => p.studentId)).size) : r.close}
          tone="dark"
          busy={busy}
          onPress={async () => {
            setBusy(true);
            try {
              const out = await results.closeWindow(classId);
              toast.show(r.reissued(out?.reIssued ?? 0));
            } catch (cause) {
              Alert.alert(toFriendlyError(cause).message);
            } finally {
              setBusy(false);
            }
          }}
          testID="results-reissue"
        />
      </FootBar>
    ) : undefined;

  const frame = (body: React.ReactNode) => (
    <View style={styles.flex}>
      <ScreenFrame
        title={r.title(className)}
        meta={exam ? r.meta(exam.name, rows.length) : null}
        titleInTopRow
        compactTitle
        backAccessibilityLabel={copy.common.back}
        backTestID="results-back"
        titleTestID="results-title"
        footer={footer}
        footerVariant="bar"
        onRefresh={() => {
          void table.refetch();
          void readiness.refetch();
          void publications.refetch();
        }}
        refreshing={table.isRefetching}
      >
        {body}
      </ScreenFrame>
      {toast.node}
    </View>
  );

  if (!scope.canRead) return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} />);
  if (table.isPending || detail.isPending) {
    return frame(
      <View style={styles.body}>
        <Skeleton height={44} />
        <Skeleton height={70} />
        <Skeleton height={300} />
      </View>,
    );
  }
  if (table.isError) return frame(<ErrorCard cause={table.error} onRetry={() => void table.refetch()} />);
  if (!data) return frame(<EmptyState icon="exams" title={copy.exams.gone} message={copy.exams.goneBody} />);

  return frame(
    <View style={styles.body}>
      {windowOpen ? (
        <>
          <Note tone="wait" icon="edit" title={r.waiting(pending.data?.length ?? 0)} body={r.waitingBody} testID="results-window" />
          {(pending.data ?? []).length > 0 ? (
            <XCard>
              {(pending.data ?? []).map((change, index) => (
                <View key={change.id} style={[styles.cx, index > 0 ? styles.rule : null]}>
                  <View style={styles.grow}>
                    <ThemedText style={styles.cxName}>
                      {`${change.firstName} ${change.lastName}`.trim()}
                      <ThemedText style={styles.cxSub}>{` · ${change.subjectName}`}</ThemedText>
                    </ThemedText>
                    <ThemedText style={styles.cxMeta}>{r.by(r.reasons[change.revisionType as RevisionType] ?? change.revisionType, change.byName)}</ThemedText>
                  </View>
                  <ThemedText style={styles.cxFrom}>
                    {change.previousStatus === "draft" ? "–" : change.previousMarks == null ? (change.previousGrade ?? "Absent") : marks(change.previousMarks)}
                  </ThemedText>
                  <ThemedText style={styles.cxArrow}>›</ThemedText>
                  <ThemedText style={styles.cxTo}>{change.revisedMarks == null ? (change.revisedGrade ?? "Absent") : marks(change.revisedMarks)}</ThemedText>
                </View>
              ))}
            </XCard>
          ) : null}
        </>
      ) : null}

      {!computed ? (
        <Note tone="wait" icon="info" title={r.notComputed} body={r.notComputedBody} />
      ) : stale && !published ? (
        <Note tone="wait" icon="info" title={r.stale} body={r.staleBody} testID="results-stale" />
      ) : null}

      {sections.length > 1 ? (
        <Picker
          value={section}
          onChange={setSection}
          options={[
            { value: "all", label: r.allSections },
            ...sections.map((name) => ({ value: name, label: `${short}-${name}`, count: String(rows.filter((row) => row.student.sectionName === name).length) })),
          ]}
          testIDPrefix="results-section"
        />
      ) : null}

      <XCard style={styles.facts}>
        <Fact value={String(t.pass)} label={r.pass} tone="act" />
        {t.compartment > 0 ? <Fact value={String(t.compartment)} label={r.comp} tone="plum" /> : null}
        <Fact value={String(t.fail)} label={r.fail} tone="fail" />
        <Fact value={String(t.absent)} label={r.absent} />
        {t.compartment === 0 ? <Fact value={avg != null ? `${avg}%` : "–"} label={r.average} /> : null}
      </XCard>

      <Pills
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: r.everyone, count: String(inSection.length) },
          ...(lookCount > 0 && (t.compartment > 0 || graceCount > 0) ? [{ value: "look" as const, label: r.needsLook, count: String(lookCount) }] : []),
          { value: "fail", label: r.failF, count: String(t.fail), tone: "fail" as const },
          { value: "absent", label: r.absentF, count: String(t.absent) },
          ...(graceCount > 0 ? [{ value: "grace" as const, label: r.grace, count: String(graceCount) }] : []),
        ]}
        testIDPrefix="results-filter"
      />
      <ThemedText style={styles.lbl}>{section === "all" ? r.rankClass : r.rankSection}</ThemedText>
      <XCard testID="results-list">
        {listed.map((row, index) => {
          const rk = rank(row);
          const reason = reasonOf(row.outcome, row.subjects);
          const o = row.outcome;
          const grade = row.term?.grade ?? null;
          const tag =
            o.kind === "compartment"
              ? { label: r.tagComp, tone: "plum" as const }
              : o.kind === "grace"
                ? { label: r.tagGrace, tone: "indigo" as const }
                : null;
          return (
            <Pressable
              key={row.student.studentId}
              onPress={() => setSheetFor(row.student.studentId)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.sr, index > 0 ? styles.rule : null, pressed ? styles.pressed : null]}
              testID={`results-row-${row.student.studentId}`}
            >
              <View style={[styles.rk, rk !== null && rk <= 3 ? styles.rkTop : null]}>
                <ThemedText style={[styles.rkText, rk !== null && rk <= 3 ? { color: "#93630B" } : null]}>{rk ?? "–"}</ThemedText>
              </View>
              <View style={styles.grow}>
                <ThemedText style={styles.srName} numberOfLines={1}>{`${row.student.firstName} ${row.student.lastName}`.trim()}</ThemedText>
                <ThemedText
                  style={[styles.srLine, reason?.tone === "fail" ? { color: colors.tone.critical.fg } : reason?.tone === "plum" ? { color: ink.plum } : null]}
                  numberOfLines={1}
                >
                  {reason ? reason.text : r.roll(row.student.sectionName ? `${short}-${row.student.sectionName}` : null, row.student.rollNumber)}
                </ThemedText>
              </View>
              <View style={styles.sc}>
                <ThemedText style={styles.scB}>{row.term?.totalMarks != null ? marks(row.term.totalMarks) : "–"}</ThemedText>
                <ThemedText style={styles.scS}>{row.term?.percentage != null ? `${Math.round(n(row.term.percentage))}%` : ""}</ThemedText>
              </View>
              {tag ? (
                <Tag label={tag.label} tone={tag.tone} width={52} />
              ) : (
                <ThemedText
                  style={[
                    styles.grade,
                    { color: o.kind === "fail" ? colors.tone.critical.fg : o.kind === "absent" ? colors.muted : colors.accentDeep },
                  ]}
                >
                  {grade ?? (o.kind === "fail" ? r.tagFail : "")}
                </ThemedText>
              )}
            </Pressable>
          );
        })}
      </XCard>
      {published && !windowOpen && scope.canPublish && correct ? <Note tone="white" body={r.correctHint} /> : null}

      {sheetRow ? (
        <StudentSheet
          row={sheetRow}
          rank={rank(sheetRow)}
          of={rows.length}
          sectionLabel={sheetRow.student.sectionName ? `${short}-${sheetRow.student.sectionName}` : null}
          subjectName={subjectName}
          components={(detail.data?.schedules ?? []).filter((p) => p.classId === classId)}
          reason={reasonOf(sheetRow.outcome, sheetRow.subjects)}
          onClose={() => setSheetFor(null)}
          onFix={() => {
            const id = sheetRow.student.studentId;
            setSheetFor(null);
            if (published && scope.canPublish) setCorrectFor(id);
            else {
              const paper = (detail.data?.schedules ?? []).find((p) => p.classId === classId);
              if (paper) router.push({ pathname: "/exams/[examId]/paper/[scheduleId]", params: { examId, scheduleId: paper.id } });
            }
          }}
          onPreview={() => {
            const id = sheetRow.student.studentId;
            setSheetFor(null);
            router.push({ pathname: "/exams/[examId]/class/[classId]/card/[studentId]", params: { examId, classId, studentId: id } });
          }}
          canPreview={published}
        />
      ) : null}

      {correctFor ? (
        <CorrectionSheet
          examId={examId}
          studentId={correctFor}
          name={(() => {
            const s = rows.find((row) => row.student.studentId === correctFor)?.student;
            return s ? `${s.firstName} ${s.lastName}`.trim() : "";
          })()}
          sectionLabel={(() => {
            const s = rows.find((row) => row.student.studentId === correctFor)?.student;
            return s?.sectionName ? `${short}-${s.sectionName}` : null;
          })()}
          publishedOn={pub ? formatReadableDate(isoOf(pub.publishedAt)?.slice(0, 10)).replace(/ \d{4}$/, "") : null}
          subjectName={subjectName}
          components={(detail.data?.schedules ?? []).filter((p) => p.classId === classId)}
          ensureWindow={async () => {
            if (!windowOpen) await results.openWindow(classId);
          }}
          onDone={() => {
            setCorrectFor(null);
            void pending.refetch();
            toast.show(r.added);
          }}
          onClose={() => setCorrectFor(null)}
        />
      ) : null}

      {publishOpen ? (
        <PublishSheet
          classes={[cardData]}
          busy={busy}
          onClose={() => setPublishOpen(false)}
          onPublish={async () => {
            setBusy(true);
            try {
              await results.publishClass(classId);
              setPublishOpen(false);
              toast.show(`${className} published · ${rows.length} cards out`);
            } catch (cause) {
              Alert.alert(toFriendlyError(cause).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}
    </View>,
  );
}

function Fact({ value, label, tone }: { value: string; label: string; tone?: "act" | "fail" | "plum" }) {
  return (
    <View style={styles.fact}>
      <ThemedText
        style={[
          styles.factV,
          tone === "act" ? { color: colors.accentDeep } : tone === "fail" ? { color: colors.tone.critical.fg } : tone === "plum" ? { color: ink.plum } : null,
        ]}
      >
        {value}
      </ThemedText>
      <ThemedText style={styles.factL}>{label}</ThemedText>
    </View>
  );
}

type ResultRowData = {
  student: { studentId: string; firstName: string; lastName: string; rollNumber: string | null; sectionName: string | null };
  term: { isPassed: boolean; totalMarks: string | null; maxMarks: string | null; percentage: string | null; grade: string | null } | null;
  subjects: { subjectId: string; finalMarks: string | null; maxMarks: string; isPassed: boolean; isAbsent: boolean; isExempted: boolean; countsTowardResult: boolean }[];
  outcome: Outcome;
};

function StudentSheet({
  row,
  rank,
  of,
  sectionLabel,
  subjectName,
  components,
  reason,
  onClose,
  onFix,
  onPreview,
  canPreview,
}: {
  row: ResultRowData;
  rank: number | null;
  of: number;
  sectionLabel: string | null;
  subjectName: (id: string) => string;
  components: { subjectId: string; components: { name: string; maxMarks: string }[] }[];
  reason: { text: string; tone: string } | null;
  onClose: () => void;
  onFix: () => void;
  onPreview: () => void;
  canPreview: boolean;
}) {
  const o = row.outcome;
  const verdict =
    o.kind === "fail"
      ? { tone: "fail" as const, icon: "close" as const, title: r.verdictFail }
      : o.kind === "compartment"
        ? { tone: "plum" as const, icon: "swap" as const, title: r.verdictComp }
        : { tone: "act" as const, icon: "check" as const, title: r.verdictPass };
  // Subject results are stored on the weighted scale (often /100); show the
  // paper's own "out of" (a Physics paper out of 50 reads /50, owner walk).
  const onPaper = (s: { subjectId: string; finalMarks: string | null; maxMarks: string }) => {
    const paper = components.find((p) => p.subjectId === s.subjectId);
    const own = paper ? paper.components.reduce((sum, c) => sum + Number(c.maxMarks), 0) : 0;
    const stored = Number(s.maxMarks);
    if (!own || !stored || own === stored) return { value: n(s.finalMarks), max: stored };
    return { value: Math.round(((n(s.finalMarks) * own) / stored) * 100) / 100, max: own };
  };
  const parts = (subjectId: string) => {
    const paper = components.find((p) => p.subjectId === subjectId);
    if (!paper || paper.components.length < 2) return null;
    return paper.components.map((c) => `${c.name} ${plainNumber(c.maxMarks)}`).join(" + ");
  };
  return (
    <ExamSheet
      title={`${row.student.firstName} ${row.student.lastName}`.trim()}
      meta={r.sheetMeta(sectionLabel, row.student.rollNumber, rank, of)}
      onClose={onClose}
      testID="results-student"
      buttons={
        <View style={styles.twoBtns}>
          <Cta title={r.fixMark} tone="ghost" icon="edit" onPress={onFix} style={styles.flex} testID="results-fix" />
          {canPreview ? <Cta title={r.preview} tone="ghost" icon="reportCard" onPress={onPreview} style={styles.flex} testID="results-preview" /> : null}
        </View>
      }
    >
      <View style={styles.sheetGap}>
        <Note tone={verdict.tone} icon={verdict.icon} title={verdict.title} body={reason?.text ?? r.verdictPassBody} />
      </View>
      <View style={styles.subs}>
        {row.subjects.map((s, index) => {
          const tag = s.isAbsent ? { label: r.tagAbsent, tone: "quiet" as const } : s.isExempted ? { label: r.tagExempt, tone: "indigo" as const } : s.isPassed ? { label: r.tagPass, tone: "act" as const } : { label: r.tagFail, tone: "fail" as const };
          const p = parts(s.subjectId);
          return (
            <View key={s.subjectId} style={[styles.sub, index > 0 ? styles.rule : null]}>
              <View style={styles.grow}>
                <ThemedText style={styles.subName}>{subjectName(s.subjectId)}</ThemedText>
                {p ? <ThemedText style={styles.subParts}>{p}</ThemedText> : null}
              </View>
              <ThemedText style={[styles.subMarks, !s.isPassed && !s.isAbsent && !s.isExempted ? { color: colors.tone.critical.fg } : null]}>
                {s.finalMarks != null && !s.isAbsent && !s.isExempted ? marks(String(onPaper(s).value)) : "–"}
                {s.isAbsent || s.isExempted ? null : <ThemedText style={styles.subMax}>{`/${marks(String(onPaper(s).max))}`}</ThemedText>}
              </ThemedText>
              <Tag label={tag.label} tone={tag.tone} />
            </View>
          );
        })}
      </View>
    </ExamSheet>
  );
}

function CorrectionSheet({
  examId,
  studentId,
  name,
  sectionLabel,
  publishedOn,
  subjectName,
  components,
  ensureWindow,
  onDone,
  onClose,
}: {
  examId: string;
  studentId: string;
  name: string;
  sectionLabel: string | null;
  publishedOn: string | null;
  subjectName: (id: string) => string;
  components: { subjectId: string; components: { id: string; passMarks: string }[] }[];
  ensureWindow: () => Promise<void>;
  onDone: () => void;
  onClose: () => void;
}) {
  const entries = useStudentEntries(examId, studentId);
  const { apply, pending } = useCorrection(examId);
  const list = entries.data ?? [];
  const [entryId, setEntryId] = useState<string | null>(null);
  const entry = list.find((e) => e.id === entryId) ?? list[0] ?? null;
  const [text, setText] = useState("");
  const [type, setType] = useState<RevisionType>("marks_correction");
  const [problem, setProblem] = useState<string | null>(null);
  const pass = (() => {
    if (!entry) return null;
    const paper = components.find((p) => p.subjectId === entry.subjectId);
    const comp = paper?.components.find((c) => c.id === entry.componentId);
    return comp ? Number(comp.passMarks) : null;
  })();
  const typed = text.trim() === "" ? null : Number(text);
  const submit = async () => {
    if (!entry) return;
    const verdict = checkCorrection({ max: Number(entry.maxMarks), gradedOnly: false, text, revisionType: type, reason: r.reasons[type] });
    if (!verdict.ok) {
      setProblem(verdict.reason === "range" ? `Enter a mark from 0 to ${plainNumber(entry.maxMarks)}.` : "Enter the correct mark.");
      return;
    }
    setProblem(null);
    try {
      await ensureWindow();
      await apply({ componentResultId: entry.id, revisedMarks: verdict.revisedMarks, revisedGrade: verdict.revisedGrade, revisionType: type, reason: r.reasons[type] });
      onDone();
    } catch (cause) {
      setProblem(toFriendlyError(cause).message);
    }
  };
  const subject = entry ? subjectName(entry.subjectId) : "";
  return (
    <ExamSheet
      title={r.correctTitle(name, subject)}
      meta={entry ? r.correctMeta(sectionLabel, publishedOn, plainNumber(entry.maxMarks)) : null}
      onClose={onClose}
      testID="results-correct"
      buttons={
        <>
          <Cta title={r.addCorrection} busy={pending} disabled={!entry || text.trim() === ""} onPress={() => void submit()} testID="results-correct-add" />
          <Cta title={r.cancel} tone="ghost" onPress={onClose} />
        </>
      }
    >
      {list.length > 1 ? (
        <View style={styles.sheetGap}>
          <Pills
            value={entry?.id ?? ""}
            onChange={(id) => {
              setEntryId(id);
              setText("");
            }}
            options={list.map((e) => ({ value: e.id, label: `${subjectName(e.subjectId)} · ${e.component}` }))}
          />
        </View>
      ) : null}
      <View style={styles.chg}>
        <View style={[styles.chgBox, styles.chgOld]}>
          <ThemedText style={styles.chgL}>{r.published}</ThemedText>
          <ThemedText style={[styles.chgV, styles.chgVOld]}>
            {entry ? (entry.isAbsent ? "Absent" : entry.marksObtained == null ? "–" : marks(entry.marksObtained)) : "–"}
          </ThemedText>
        </View>
        <ThemedText style={styles.cxArrow}>›</ThemedText>
        <View style={[styles.chgBox, styles.chgNew]}>
          <ThemedText style={styles.chgL}>{r.correctMark}</ThemedText>
          <TextInput
            value={text}
            onChangeText={(v) => setText(v.replace(/[^0-9.]/g, ""))}
            keyboardType="decimal-pad"
            style={styles.chgInput}
            placeholder="–"
            placeholderTextColor={colors.chevron}
            testID="results-correct-input"
          />
        </View>
      </View>
      <ThemedText style={styles.flbl}>{r.why}</ThemedText>
      <View style={styles.reasons}>
        {(Object.keys(r.reasons) as RevisionType[]).map((key) => (
          <Pressable key={key} onPress={() => setType(key)} style={[styles.reason, type === key ? styles.reasonOn : null]} accessibilityRole="radio" accessibilityState={{ selected: type === key }}>
            <ThemedText style={[styles.reasonText, type === key ? { color: colors.onAccent } : null]}>{r.reasons[key]}</ThemedText>
          </Pressable>
        ))}
      </View>
      {typed !== null && pass !== null && Number.isFinite(typed) ? (
        <View style={styles.sheetGap}>
          <Note tone={typed >= pass ? "act" : "wait"} icon={typed >= pass ? "check" : "info"} title={r.effect(typed >= pass, subject)} body={r.effectBody} />
        </View>
      ) : null}
      {problem ? (
        <View style={styles.sheetGap}>
          <Note tone="fail" icon="warning" body={problem} />
        </View>
      ) : null}
    </ExamSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  discard: { flexGrow: 0 },
  body: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  facts: { flexDirection: "row" },
  fact: { flex: 1, paddingVertical: spacing.md, paddingHorizontal: 10, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.hairline },
  factV: { fontSize: fontSize.title, fontFamily: fontFamily.bold, letterSpacing: -0.3, color: colors.ink, fontVariant: ["tabular-nums"] },
  factL: { fontSize: fontSize.micro, fontFamily: fontFamily.medium, color: colors.muted },
  lbl: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, letterSpacing: 0.6, textTransform: "uppercase", color: colors.muted, marginHorizontal: 4, marginBottom: -4 },
  sr: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 14, minHeight: 54 },
  rk: { width: 26, height: 26, borderRadius: 8, backgroundColor: colors.tone.neutral.bg, alignItems: "center", justifyContent: "center" },
  rkTop: { backgroundColor: "#FEF6E0" },
  rkText: { fontSize: fontSize.caption, fontFamily: fontFamily.bold, color: colors.tone.neutral.fg, fontVariant: ["tabular-nums"] },
  srName: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  srLine: { fontSize: fontSize.caption, color: colors.muted, marginTop: 1 },
  sc: { alignItems: "flex-end" },
  scB: { fontSize: fontSize.body, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  scS: { fontSize: fontSize.caption, color: colors.muted, fontVariant: ["tabular-nums"] },
  grade: { width: 32, textAlign: "center", fontSize: fontSize.fine, fontFamily: fontFamily.bold },

  cx: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingHorizontal: 14 },
  cxName: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink },
  cxSub: { fontSize: fontSize.small, fontFamily: fontFamily.regular, color: colors.ink },
  cxMeta: { fontSize: fontSize.caption, color: colors.muted },
  cxFrom: { fontSize: fontSize.small, color: colors.muted, textDecorationLine: "line-through", fontVariant: ["tabular-nums"] },
  cxArrow: { fontSize: fontSize.callout, color: colors.muted },
  cxTo: { fontSize: fontSize.small, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },

  sheetGap: { marginTop: spacing.md },
  twoBtns: { flexDirection: "row", gap: spacing.sm },
  subs: { marginTop: spacing.sm },
  sub: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  subName: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  subParts: { fontSize: fontSize.caption, color: colors.muted, marginTop: 1 },
  subMarks: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink, fontVariant: ["tabular-nums"] },
  subMax: { fontSize: fontSize.caption, fontFamily: fontFamily.medium, color: colors.muted },

  chg: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: 14 },
  chgBox: { flex: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 },
  chgOld: { backgroundColor: colors.tone.neutral.bg },
  chgNew: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.accent },
  chgL: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, textTransform: "uppercase", letterSpacing: 0.4, color: colors.muted },
  chgV: { fontSize: fontSize.title, fontFamily: fontFamily.bold, fontVariant: ["tabular-nums"] },
  chgVOld: { color: colors.muted, textDecorationLine: "line-through" },
  chgInput: { fontSize: fontSize.title, fontFamily: fontFamily.bold, color: colors.ink, padding: 0, margin: 0 },
  flbl: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink, marginTop: 14 },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: spacing.sm },
  reason: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: colors.field, justifyContent: "center" },
  reasonOn: { backgroundColor: colors.ink },
  reasonText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.tone.neutral.fg },
});


