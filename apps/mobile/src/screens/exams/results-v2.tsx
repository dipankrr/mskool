import { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { WhatsappSheet } from "../../components/whatsapp-sheet";
import { useParentContacts, useParentMessages } from "../../hooks/use-parent-messages";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { plainNumber } from "../../lib/exam-view";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";
import { trpc } from "../../lib/trpc";
import { openWhatsapp, whatsappCopy } from "../../lib/whatsapp";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { Cta, ExamSheet, FootBar, Note, Picker, Pills, Tag, XCard, ink, useToast, alertError } from "./stage-ui";
import { printDocument } from "../../lib/fee-print";
import { useClassSubjectNames, useExamDetail, useExamScope, useStudentEntries } from "./use-exam-data";

import { NoteSheet } from "./results-v2-notes";
import type { NoteKind } from "./results-v2-notes";

/**
 * RESULTS v2 (ADR-079, docs/design/mobile/07-exams-results-v2.md M1): one
 * class's exam, term or final result, worked out when opened. No Recalculate,
 * no stale state: what you see is what Publish freezes. After publish, any
 * change (a corrected mark, a remark, a rule) shows as "N cards differ" and
 * Re-issue sends exactly those, with the reason.
 */

type ResultView = inferRouterOutputs<AppRouter>["exam"]["resultsV2"]["class"];
type Student = ResultView["students"][number];
type Reason = Student["reasons"][number];
type SheetActionKind = NoteKind | "print" | "whatsapp";
export type ResultTargetParam = { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" };

const t = {
  title: (label: string, cls: string) => `${cls} · ${label}`,
  meta: (n: number) => `${n} students`,
  allSections: "All sections",
  pass: "pass",
  fail: "fail",
  comp: "compartment",
  missing: "marks missing",
  everyone: "Everyone",
  failF: "Fail",
  missingF: "Missing",
  differF: "Differs",
  rankClass: "Rank in class · best first",
  rankSection: "Rank in section · best first",
  roll: (section: string | null, roll: string | null) => [section, roll ? `roll ${roll}` : null].filter(Boolean).join(" · "),
  failed: (list: string) => `Failed ${list}`,
  mustPass: (subject: string) => `Failed ${subject}, which must be passed`,
  ruleNeeds: (need: number, of: number) => `Pass rule needs ${need} subjects; ${of} count here`,
  overall: (min: string) => `Overall below ${plainNumber(min)}%`,
  mustSource: "Failed a result that must be passed",
  attendance: (min: string, have: string | null) => `Attendance ${have ? `${plainNumber(have)}% ` : ""}below ${plainNumber(min)}%`,
  incomplete: "Marks still missing",
  withheld: "Withheld",
  outcome: {
    promoted: "Promoted",
    passed: "Passed",
    promoted_needs_support: "Promoted",
    re_exam: "Re-exam",
    compartment: "Comp.",
    not_promoted: "Not promoted",
    not_promoted_attendance: "Attendance",
  } as Record<NonNullable<Student["outcome"]>, string>,
  defaultTitle: "Uses the default",
  defaultBody: (kind: string) => `This result is the last ${kind === "final" ? "term" : "exam"} only. Change it in Exams → Setup → How results are made, or confirm it when you publish.`,
  differTitle: (n: number) => `${n} ${n === 1 ? "card differs" : "cards differ"} from what families have`,
  differBody: "A mark, a remark or a rule changed after publishing. Finish all corrections first: each re-issue updates every card whose rank moved.",
  published: (n: number) => `Published · ${n} cards`,
  publish: "Publish",
  publishTitle: (label: string) => `Publish ${label}`,
  publishMeta: (n: number) => `${n} cards are frozen and sent to families`,
  publishBody: "What you see here is exactly what the cards will say.",
  confirmTitle: "Confirm the default?",
  confirm: "Confirm and publish",
  change: "Change it",
  reissue: (n: number) => `Re-issue ${n} ${n === 1 ? "card" : "cards"}`,
  reissueTitle: (n: number) => `Re-issue ${n} ${n === 1 ? "card" : "cards"}`,
  reissueWhy: "Why did the cards change?",
  reissueHint: "Families see the newest card; the old one is kept.",
  done: (n: number) => `${n} ${n === 1 ? "card" : "cards"} sent`,
  nothing: "Nothing changed, no card was sent",
  cancel: "Cancel",
  // student sheet
  sheetMeta: (section: string | null, roll: string | null, rank: number | null, of: number) =>
    [section, roll ? `roll ${roll}` : null, rank ? `rank ${rank} of ${of}` : null].filter(Boolean).join(" · "),
  verdictPass: "Passes",
  verdictFail: "Doesn't pass",
  verdictNone: "No pass or fail for this result",
  passBody: "Every subject that counts is at or above its pass line.",
  passDespite: (names: string) => `Passes the rule even though ${names} is below its pass line.`,
  grace: (g: string) => `+${plainNumber(g)} grace`,
  adjust: (a: string) => `${Number(a) > 0 ? "+" : ""}${plainNumber(a)} adjusted`,
  partFailed: (parts: string) => `${parts} below its pass mark`,
  remark: "Remark",
  fix: "Fix a mark",
  // correction
  correctTitle: (name: string) => `Correct ${name}'s mark`,
  correctMark: "Correct mark",
  publishedMark: "Published",
  why: "Why",
  reasons: { marks_correction: "Wrong total", re_evaluation: "Re-evaluation", data_entry_error: "Typing mistake", other: "Other" } as const,
  absent: "Absent",
  medical: "Medical",
  save: "Save correction",
  saved: "Correction saved · re-issue to send it",
  nothingInTitle: "No results here yet",
  nothingIn: (kind: "exam" | "term" | "final") =>
    kind === "exam" ? "This class has no papers in this exam." : `None of this class's exams count toward ${kind === "final" ? "the final" : "this term"} yet. Exams set not to count are left out.`,
  range: (max: string) => `Enter a mark from 0 to ${plainNumber(max)}.`,
};

type RevisionType = keyof typeof t.reasons;
const num = (v: string | null | undefined) => (v == null ? "–" : plainNumber(v));

export function ResultsV2Screen({
  academicYearId,
  classId,
  className,
  target,
  label,
  examStatus,
}: {
  academicYearId: string;
  classId: string;
  className: string;
  target: ResultTargetParam;
  label: string;
  /** An exam's own status, for lock / unlock (the whole exam, every class). */
  examStatus?: string;
}) {
  const scope = useExamScope();
  const utils = trpc.useUtils();
  const toast = useToast();
  const base = { organizationId: scope.organizationId ?? "", ...(scope.schoolId ? { schoolId: scope.schoolId } : {}) };
  const query = trpc.exam.resultsV2.class.useQuery(
    { ...base, academicYearId, classId, target },
    { enabled: scope.ready && Boolean(scope.organizationId) && Boolean(academicYearId) && Boolean(classId), staleTime: 5_000 },
  );
  const publishM = trpc.exam.resultsV2.publish.useMutation();
  const lockM = trpc.exam.resultsV2.lock.useMutation();
  const unlockM = trpc.exam.resultsV2.unlock.useMutation();
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  // Prints the frozen cards (what families have) in the school's design (ADR-080), never the live result.
  const cardsDocument = trpc.exam.reportCards.document.useMutation();
  const printCards = async (studentId?: string) => {
    setPrinting(true);
    try {
      const out = await cardsDocument.mutateAsync({ ...base, academicYearId, classId, target, ...(studentId ? { studentIds: [studentId] } : {}) });
      await printDocument({ html: out.html, fileName: out.fileName, width: out.widthPt, height: out.heightPt });
      if (out.held.length) Alert.alert("Printed", `Held back, not printed: ${out.held.join(", ")}.`);
    } catch (cause) {
      alertError(cause);
    } finally {
      setPrinting(false);
    }
  };

  const [section, setSection] = useState("all");
  const [filter, setFilter] = useState<"all" | "fail" | "missing" | "differ">("all");
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [correctFor, setCorrectFor] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [reissueOpen, setReissueOpen] = useState(false);
  const [noteFor, setNoteFor] = useState<{ kind: NoteKind; studentId: string } | null>(null);

  const data = query.data ?? null;
  const short = className.replace(/^Class\s+/i, "");
  const subjectName = (id: string) => data?.subjects.find((s) => s.subjectId === id)?.name ?? "";
  const students = data?.students ?? [];
  const sections = useMemo(() => [...new Set(students.map((s) => s.sectionName).filter((v): v is string => Boolean(v)))].sort(), [students]);
  const inSection = students.filter((s) => section === "all" || s.sectionName === section);
  const rank = (s: Student) => (section === "all" ? s.ranks.class : s.ranks.section);
  const failed = (s: Student) => s.passed === false || (s.outcome !== null && s.outcome !== "promoted" && s.outcome !== "passed" && s.outcome !== "promoted_needs_support");
  const listed = inSection
    .filter((s) => (filter === "fail" ? failed(s) : filter === "missing" ? s.incomplete : filter === "differ" ? s.cardDiffers : true))
    .sort((a, b) => (rank(a) ?? 9999) - (rank(b) ?? 9999) || a.lastName.localeCompare(b.lastName));
  const counts = {
    pass: inSection.filter((s) => s.passed === true && !s.incomplete).length,
    fail: inSection.filter((s) => failed(s) && s.outcome !== "compartment").length,
    comp: inSection.filter((s) => s.outcome === "compartment").length,
    missing: inSection.filter((s) => s.incomplete).length,
    differ: inSection.filter((s) => s.cardDiffers).length,
  };
  const published = data?.publication.published ?? false;
  /** Nothing feeds this result for anyone in the class, so there is nothing to publish. */
  const nothingIn = students.length > 0 && students.every((s) => s.subjects.length === 0);
  const differ = data?.publication.cardsDiffer ?? 0;

  const { m, school } = useParentMessages();
  const [telling, setTelling] = useState(false);
  const contacts = useParentContacts(students.map((s) => s.studentId), published);
  /** Only a result families already have: a held card, a missing one or one that changed since isn't theirs to read yet. */
  const sendable = (s: Student) => published && s.hasCard && !s.heldReason && !s.cardDiffers && !s.incomplete && (s.percent !== null || s.grade !== null);
  const fullName = (s: Student) => `${s.firstName} ${s.lastName}`.trim();
  const resultText = (s: Student) =>
    m?.result({
      parent: contacts.get(s.studentId)?.name,
      child: fullName(s),
      school,
      exam: label,
      total: s.total,
      fullMarks: s.fullMarks,
      percent: s.percent,
      grade: s.grade,
    });

  const words = (s: Student, r: Reason): string => {
    if (r.kind === "subjects") {
      const list = s.failedSubjects.map((id, i) => {
        const sub = s.subjects.find((x) => x.subjectId === id);
        return `${subjectName(id)}${i === 0 && sub?.marks != null ? ` (${num(sub.marks)}/${num(sub.fullMarks)})` : ""}`;
      });
      // No failed subject: the pass rule asks for more subjects than this result has.
      if (list.length === 0) return t.ruleNeeds(r.need, r.of);
      return t.failed(list.join(" and "));
    }
    if (r.kind === "must_pass") return t.mustPass(subjectName(r.subjectId));
    if (r.kind === "overall") return t.overall(r.min);
    if (r.kind === "attendance") return t.attendance(r.min, s.attendancePercent);
    return t.mustSource;
  };
  const line = (s: Student) => {
    if (s.incomplete) return { text: t.incomplete, tone: "wait" as const };
    const first = s.reasons[0];
    if (first) return { text: words(s, first), tone: s.outcome === "compartment" ? ("plum" as const) : ("fail" as const) };
    return null;
  };

  const locked = examStatus === "locked";
  const doLock = () => {
    if (target.kind !== "exam") return;
    Alert.alert("Lock this exam?", "Every class's marks and cards are frozen. Unlocking later needs a reason, and is recorded.", [
      { text: t.cancel, style: "cancel" },
      {
        text: "Lock",
        onPress: () =>
          void lockM
            .mutateAsync({ ...base, id: target.examId })
            .then(async () => {
              toast.show("Exam locked");
              await Promise.all([refresh(), utils.exam.exam.byId.invalidate()]);
            })
            .catch(alertError),
      },
    ]);
  };
  const refresh = async () => {
    await utils.exam.resultsV2.class.invalidate();

  };
  const doPublish = async (extra: { confirmDefault?: boolean; reason?: string }) => {
    if (!data) return;
    try {
      const out = await publishM.mutateAsync({ ...base, academicYearId, classId, target, digest: data.digest, ...extra });
      setPublishOpen(false);
      setReissueOpen(false);
      toast.show(out.issued > 0 ? (published ? t.done(out.issued) : t.published(out.issued)) : t.nothing);
      await refresh();
    } catch (cause) {
      const message = toFriendlyError(cause).message;
      if (/uses the default/.test(message) && !extra.confirmDefault) {
        Alert.alert(t.confirmTitle, message, [
          { text: t.change, style: "cancel", onPress: () => router.push("/exams/setup/annual-rules") },
          { text: t.confirm, onPress: () => void doPublish({ ...extra, confirmDefault: true }) },
        ]);
        return;
      }
      alertError(cause);
      await refresh();
    }
  };

  const footer = !scope.canPublish || !data || (nothingIn && !published) ? undefined : locked ? (
    <FootBar hint="Locked: marks and cards are frozen">
      <Cta title="Print cards" tone="dark" busy={printing} onPress={() => void printCards()} testID="rv2-print" />
      <Cta title="Unlock" tone="ghost" icon="lock" onPress={() => setUnlockOpen(true)} testID="rv2-unlock" />
    </FootBar>
  ) : !published ? (
    <FootBar hint={counts.missing > 0 ? `${counts.missing} ${counts.missing === 1 ? "student has" : "students have"} marks missing` : null}>
      <Cta title={t.publish} tone="dark" disabled={counts.missing > 0} onPress={() => setPublishOpen(true)} testID="rv2-publish" />
    </FootBar>
  ) : differ > 0 ? (
    <FootBar>
      <Cta title={t.reissue(differ)} tone="dark" onPress={() => setReissueOpen(true)} testID="rv2-reissue" />
    </FootBar>
  ) : target.kind === "exam" && examStatus === "published" ? (
    <FootBar hint="Published. Lock it once every class is done.">
      <Cta title="Print cards" tone="dark" busy={printing} onPress={() => void printCards()} testID="rv2-print" />
      <Cta title="Lock exam" tone="ghost" icon="lock" busy={lockM.isPending} onPress={doLock} testID="rv2-lock" />
    </FootBar>
  ) : (
    <FootBar hint="Published: these are the cards families have.">
      <Cta title="Print cards" tone="dark" busy={printing} onPress={() => void printCards()} testID="rv2-print" />
    </FootBar>
  );

  const frame = (body: React.ReactNode) => (
    <View style={styles.flex}>
      <ScreenFrame
        title={t.title(label, className)}
        meta={data ? t.meta(students.length) : null}
        titleInTopRow
        compactTitle
        backAccessibilityLabel={copy.common.back}
        backTestID="rv2-back"
        titleTestID="rv2-title"
        footer={footer}
        footerVariant="bar"
        onRefresh={() => void query.refetch()}
        refreshing={query.isRefetching}
      >
        {body}
      </ScreenFrame>
      {toast.node}
    </View>
  );

  if (!scope.canRead) return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} />);
  if (query.isPending) {
    return frame(
      <View style={styles.body}>
        <Skeleton height={44} />
        <Skeleton height={70} />
        <Skeleton height={300} />
      </View>,
    );
  }
  if (query.isError) return frame(<ErrorCard cause={query.error} onRetry={() => void query.refetch()} />);
  if (!data || students.length === 0) return frame(<EmptyState icon="exams" title="No students in this class" message="Add students to the class, then their results show here." />);
  if (nothingIn && !published) return frame(<EmptyState icon="exams" title={t.nothingInTitle} message={t.nothingIn(target.kind)} testID="rv2-nothing-in" />);

  const sheet = sheetFor ? students.find((s) => s.studentId === sheetFor) ?? null : null;
  const correcting = correctFor ? students.find((s) => s.studentId === correctFor) ?? null : null;

  return frame(
    <View style={styles.body}>
      {data.result.isDefault && target.kind !== "exam" && !data.result.confirmed ? (
        <Note tone="wait" icon="info" title={t.defaultTitle} body={t.defaultBody(target.kind)} testID="rv2-default" />
      ) : null}
      {published && differ > 0 ? <Note tone="wait" icon="edit" title={t.differTitle(differ)} body={t.differBody} testID="rv2-differ" /> : null}

      {sections.length > 1 ? (
        <Picker
          value={section}
          onChange={setSection}
          options={[
            { value: "all", label: t.allSections },
            ...sections.map((name) => ({ value: name, label: `${short}-${name}`, count: String(students.filter((s) => s.sectionName === name).length) })),
          ]}
          testIDPrefix="rv2-section"
        />
      ) : null}

      <XCard style={styles.facts}>
        <Fact value={String(counts.pass)} label={t.pass} tone="act" />
        {counts.comp > 0 ? <Fact value={String(counts.comp)} label={t.comp} tone="plum" /> : null}
        <Fact value={String(counts.fail)} label={t.fail} tone="fail" />
        <Fact value={String(counts.missing)} label={t.missing} />
      </XCard>

      <Pills
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: t.everyone, count: String(inSection.length) },
          { value: "fail", label: t.failF, count: String(counts.fail + counts.comp), tone: "fail" as const },
          ...(counts.missing > 0 ? [{ value: "missing" as const, label: t.missingF, count: String(counts.missing) }] : []),
          ...(counts.differ > 0 ? [{ value: "differ" as const, label: t.differF, count: String(counts.differ) }] : []),
        ]}
        testIDPrefix="rv2-filter"
      />
      {listed.some((s) => sendable(s) && contacts.get(s.studentId)?.whatsapp) ? (
        <Cta title={whatsappCopy.families} tone="ghost" icon="whatsapp" onPress={() => setTelling(true)} testID="rv2-whatsapp" />
      ) : null}
      {telling ? (
        <WhatsappSheet
          title={whatsappCopy.families}
          onClose={() => setTelling(false)}
          items={listed.filter(sendable).map((s) => ({
            key: s.studentId,
            student: fullName(s),
            parent: contacts.get(s.studentId)?.name ?? "",
            digits: contacts.get(s.studentId)?.whatsapp ?? null,
            text: resultText(s),
          }))}
        />
      ) : null}
      <ThemedText style={styles.lbl}>{section === "all" ? t.rankClass : t.rankSection}</ThemedText>
      <XCard testID="rv2-list">
        {listed.map((s, index) => {
          const rk = rank(s);
          const why = line(s);
          const tag = s.heldReason
            ? { label: t.withheld, tone: "quiet" as const }
            : s.outcome && s.outcome !== "promoted" && s.outcome !== "passed"
              ? { label: t.outcome[s.outcome], tone: s.outcome === "compartment" || s.outcome === "re_exam" ? ("plum" as const) : s.outcome === "promoted_needs_support" ? ("wait" as const) : ("fail" as const) }
              : null;
          return (
            <Pressable
              key={s.studentId}
              onPress={() => setSheetFor(s.studentId)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.sr, index > 0 ? styles.rule : null, pressed ? styles.pressed : null]}
              testID={`rv2-row-${s.studentId}`}
            >
              <View style={[styles.rk, rk !== null && rk <= 3 ? styles.rkTop : null]}>
                <ThemedText style={[styles.rkText, rk !== null && rk <= 3 ? { color: "#93630B" } : null]}>{rk ?? "–"}</ThemedText>
              </View>
              <View style={styles.grow}>
                <ThemedText style={styles.srName} numberOfLines={1}>
                  {`${s.firstName} ${s.lastName}`.trim()}
                  {s.cardDiffers ? <ThemedText style={styles.differDot}>{"  ●"}</ThemedText> : null}
                </ThemedText>
                <ThemedText
                  style={[styles.srLine, why?.tone === "fail" ? { color: colors.tone.critical.fg } : why?.tone === "plum" ? { color: ink.plum } : null]}
                  numberOfLines={1}
                >
                  {why ? why.text : t.roll(s.sectionName ? `${short}-${s.sectionName}` : null, s.rollNumber)}
                </ThemedText>
              </View>
              <View style={styles.sc}>
                <ThemedText style={styles.scB}>{s.total != null ? num(s.total) : "–"}</ThemedText>
                <ThemedText style={styles.scS}>{s.percent != null ? `${Math.round(Number(s.percent))}%` : ""}</ThemedText>
              </View>
              {tag ? (
                <Tag label={tag.label} tone={tag.tone} width={64} />
              ) : (
                <ThemedText style={[styles.grade, { color: s.passed === false ? colors.tone.critical.fg : colors.accentDeep }]}>{s.grade ?? (s.passed === false ? "Fail" : "")}</ThemedText>
              )}
            </Pressable>
          );
        })}
      </XCard>

      {sheet ? (
        <StudentSheet
          s={sheet}
          rank={rank(sheet)}
          of={students.length}
          sectionLabel={sheet.sectionName ? `${short}-${sheet.sectionName}` : null}
          subjectName={subjectName}
          reasons={sheet.reasons.map((r) => words(sheet, r))}
          canFix={target.kind === "exam" && (scope.canEnter || scope.canCorrect)}
          actions={[
            // The class teacher's remark, so not for someone who only teaches a subject.
            ...(scope.canEnter && scope.canReadCards ? [{ kind: "remark" as const, label: sheet.remark ? "Edit remark" : "Add remark" }] : []),
            ...(scope.canHold ? [sheet.heldReason ? { kind: "release" as const, label: "Release result" } : { kind: "hold" as const, label: "Withhold" }] : []),
            ...(scope.canCorrect ? [{ kind: "adjust" as const, label: "Adjust a mark" }] : []),
            ...(published && !sheet.cardDiffers ? [{ kind: "print" as const, label: "Print card" }] : []),
            ...(sendable(sheet) && contacts.get(sheet.studentId)?.whatsapp ? [{ kind: "whatsapp" as const, label: whatsappCopy.result }] : []),
          ]}
          onAction={(kind) => {
            const id = sheet.studentId;
            if (kind === "print") return void printCards(id);
            if (kind === "whatsapp") return openWhatsapp(contacts.get(id)?.whatsapp ?? "", resultText(sheet));
            setSheetFor(null);
            setNoteFor({ kind, studentId: id });
          }}
          onClose={() => setSheetFor(null)}
          onFix={() => {
            const id = sheet.studentId;
            setSheetFor(null);
            if (published && scope.canCorrect) setCorrectFor(id);
            else if (target.kind === "exam") router.push({ pathname: "/exams/[examId]", params: { examId: target.examId } });
          }}
        />
      ) : null}

      {correcting && target.kind === "exam" ? (
        <CorrectionSheet
          examId={target.examId}
          student={correcting}
          subjectName={subjectName}
          onClose={() => setCorrectFor(null)}
          onDone={async () => {
            setCorrectFor(null);
            toast.show(t.saved);
            await refresh();
          }}
        />
      ) : null}

      {publishOpen ? (
        <ExamSheet
          title={t.publishTitle(label)}
          meta={t.publishMeta(students.length)}
          onClose={() => setPublishOpen(false)}
          testID="rv2-publish-sheet"
          buttons={
            <>
              <Cta title={t.publish} tone="dark" busy={publishM.isPending} onPress={() => void doPublish({})} testID="rv2-publish-go" />
              <Cta title={t.cancel} tone="ghost" onPress={() => setPublishOpen(false)} />
            </>
          }
        >
          <View style={styles.sheetGap}>
            <Note tone="white" body={t.publishBody} />
          </View>
        </ExamSheet>
      ) : null}

      {noteFor
        ? (() => {
            const who = students.find((s) => s.studentId === noteFor.studentId);
            if (!who) return null;
            return (
              <NoteSheet
                kind={noteFor.kind}
                k={{ ...base, academicYearId, classId, target }}
                studentId={who.studentId}
                sectionId={who.sectionId}
                name={`${who.firstName} ${who.lastName}`.trim()}
                remark={who.remark}
                subjects={who.subjects.filter((x) => x.counts).map((x) => ({ subjectId: x.subjectId, name: subjectName(x.subjectId) }))}
                onClose={() => setNoteFor(null)}
                onDone={async (message) => {
                  setNoteFor(null);
                  toast.show(message);
                  await refresh();
                }}
              />
            );
          })()
        : null}

      {unlockOpen && target.kind === "exam" ? (
        <UnlockSheet
          busy={unlockM.isPending}
          onClose={() => setUnlockOpen(false)}
          onSend={(reason) =>
            void unlockM
              .mutateAsync({ ...base, id: target.examId, reason })
              .then(async () => {
                setUnlockOpen(false);
                toast.show("Exam unlocked");
                await Promise.all([refresh(), utils.exam.exam.byId.invalidate()]);
              })
              .catch(alertError)
          }
        />
      ) : null}

      {reissueOpen ? <ReissueSheet n={differ} busy={publishM.isPending} onClose={() => setReissueOpen(false)} onSend={(reason) => void doPublish({ reason })} /> : null}
    </View>,
  );
}

function Fact({ value, label, tone }: { value: string; label: string; tone?: "act" | "fail" | "plum" }) {
  return (
    <View style={styles.fact}>
      <ThemedText style={[styles.factV, tone === "act" ? { color: colors.accentDeep } : tone === "fail" ? { color: colors.tone.critical.fg } : tone === "plum" ? { color: ink.plum } : null]}>{value}</ThemedText>
      <ThemedText style={styles.factL}>{label}</ThemedText>
    </View>
  );
}

function StudentSheet({
  s,
  rank,
  of,
  sectionLabel,
  subjectName,
  reasons,
  canFix,
  actions,
  onAction,
  onClose,
  onFix,
}: {
  actions: { kind: SheetActionKind; label: string }[];
  onAction: (kind: SheetActionKind) => void;
  s: Student;
  rank: number | null;
  of: number;
  sectionLabel: string | null;
  subjectName: (id: string) => string;
  reasons: string[];
  canFix: boolean;
  onClose: () => void;
  onFix: () => void;
}) {
  // Counted subjects below their line on a student who still passes (e.g. ICSE: 5 of 6 is enough).
  const belowLine = s.passed ? s.subjects.filter((x) => x.counts && x.passed === false).map((x) => subjectName(x.subjectId)) : [];
  const verdict =
    s.passed === null
      ? { tone: "quiet" as const, icon: "info" as const, title: t.verdictNone }
      : s.passed
        ? { tone: "act" as const, icon: "check" as const, title: s.outcome ? t.outcome[s.outcome] : t.verdictPass }
        : { tone: s.outcome === "compartment" || s.outcome === "re_exam" ? ("plum" as const) : ("fail" as const), icon: "close" as const, title: s.outcome ? t.outcome[s.outcome] : t.verdictFail };
  return (
    <ExamSheet
      title={`${s.firstName} ${s.lastName}`.trim()}
      meta={t.sheetMeta(sectionLabel, s.rollNumber, rank, of)}
      onClose={onClose}
      testID="rv2-student"
      buttons={
        canFix || actions.length > 0 ? (
          <>
            {canFix ? <Cta title={t.fix} tone="ghost" icon="edit" onPress={onFix} testID="rv2-fix" /> : null}
            {actions.length > 0 ? (
              <View style={styles.actions}>
                {actions.map((a) => (
                  <Pressable key={a.kind} onPress={() => onAction(a.kind)} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]} testID={`rv2-action-${a.kind}`}>
                    <ThemedText style={styles.actionText}>{a.label}</ThemedText>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </>
        ) : undefined
      }
    >
      {s.heldReason ? (
        <View style={styles.sheetGap}>
          <Note tone="quiet" icon="lock" title="Result withheld" body={s.heldReason} />
        </View>
      ) : null}
      <View style={styles.sheetGap}>
        <Note tone={verdict.tone} icon={verdict.icon} title={verdict.title} body={reasons.join(". ") || (s.passed === null ? undefined : belowLine.length ? t.passDespite(belowLine.join(", ")) : t.passBody)} />
      </View>
      <View style={styles.subs}>
        {s.subjects.map((x, index) => {
          const extras = [
            x.graceMarks !== "0.00" ? t.grace(x.graceMarks) : null,
            x.adjustmentMarks !== "0.00" ? t.adjust(x.adjustmentMarks) : null,
            x.failedParts.length ? t.partFailed(x.failedParts.join(", ")) : null,
            !x.counts ? "not counted" : null,
          ].filter(Boolean);
          const tag = x.incomplete
            ? { label: "Missing", tone: "wait" as const }
            : x.absent
              ? { label: "Absent", tone: "quiet" as const }
              : x.passed === null
              ? null
              : x.passed
                ? { label: "Pass", tone: "act" as const }
                : { label: "Fail", tone: "fail" as const };
          return (
            <View key={x.subjectId} style={[styles.sub, index > 0 ? styles.rule : null]}>
              <View style={styles.grow}>
                <ThemedText style={styles.subName}>{subjectName(x.subjectId)}</ThemedText>
                {extras.length ? <ThemedText style={styles.subParts}>{extras.join(" · ")}</ThemedText> : null}
              </View>
              <ThemedText style={[styles.subMarks, x.passed === false ? { color: colors.tone.critical.fg } : null]}>
                {x.marks != null ? num(x.marks) : x.grade ?? "–"}
                {x.marks != null ? <ThemedText style={styles.subMax}>{`/${num(x.fullMarks)}`}</ThemedText> : null}
              </ThemedText>
              {tag ? <Tag label={tag.label} tone={tag.tone} /> : null}
            </View>
          );
        })}
      </View>
      {s.remark ? (
        <View style={styles.sheetGap}>
          <Note tone="white" title={t.remark} body={s.remark} />
        </View>
      ) : null}
    </ExamSheet>
  );
}

function CorrectionSheet({ examId, student, subjectName, onClose, onDone }: { examId: string; student: Student; subjectName: (id: string) => string; onClose: () => void; onDone: () => void }) {
  const scope = useExamScope();
  const entries = useStudentEntries(examId, student.studentId);
  const correct = trpc.exam.resultsV2.correctMark.useMutation();
  const list = (entries.data ?? []).filter((e) => e.resultStatus === "published");
  const [entryId, setEntryId] = useState<string | null>(null);
  const entry = list.find((e) => e.id === entryId) ?? list[0] ?? null;
  const [text, setText] = useState("");
  const [flag, setFlag] = useState<"marks" | "absent" | "medical">("marks");
  const [type, setType] = useState<RevisionType>("marks_correction");
  const [problem, setProblem] = useState<string | null>(null);
  const graded = entry ? entry.marksObtained === null && entry.gradeObtained !== null : false;

  const submit = async () => {
    if (!entry) return;
    const value = text.trim();
    if (flag === "marks") {
      if (value === "") return setProblem(graded ? "Enter the correct grade." : "Enter the correct mark.");
      if (!graded && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > Number(entry.maxMarks))) return setProblem(t.range(entry.maxMarks));
    }
    setProblem(null);
    try {
      await correct.mutateAsync({
        organizationId: scope.organizationId ?? "",
        ...(scope.schoolId ? { schoolId: scope.schoolId } : {}),
        componentResultId: entry.id,
        marks: flag === "marks" && !graded ? value : null,
        grade: flag === "marks" && graded ? value.toUpperCase() : null,
        isAbsent: flag !== "marks",
        isMedical: flag === "medical",
        isExempted: false,
        exemptionType: null,
        reason: t.reasons[type],
        revisionType: type,
      });
      onDone();
    } catch (cause) {
      setProblem(toFriendlyError(cause).message);
    }
  };
  const was = entry ? (entry.isAbsent ? t.absent : entry.marksObtained ?? entry.gradeObtained ?? "–") : "–";
  return (
    <ExamSheet
      title={t.correctTitle(`${student.firstName}`)}
      meta={entry ? `${subjectName(entry.subjectId)} · ${entry.component}${graded ? "" : ` · out of ${num(entry.maxMarks)}`}` : null}
      onClose={onClose}
      testID="rv2-correct"
      buttons={
        <>
          <Cta title={t.save} busy={correct.isPending} disabled={!entry || (flag === "marks" && text.trim() === "")} onPress={() => void submit()} testID="rv2-correct-save" />
          <Cta title={t.cancel} tone="ghost" onPress={onClose} />
        </>
      }
    >
      {list.length > 1 ? (
        <View style={styles.sheetGap}>
          <Pills value={entry?.id ?? ""} onChange={(id) => { setEntryId(id); setText(""); }} options={list.map((e) => ({ value: e.id, label: `${subjectName(e.subjectId)} · ${e.component}` }))} />
        </View>
      ) : null}
      <View style={styles.chg}>
        <View style={[styles.chgBox, styles.chgOld]}>
          <ThemedText style={styles.chgL}>{t.publishedMark}</ThemedText>
          <ThemedText style={[styles.chgV, styles.chgVOld]}>{was === t.absent ? was : num(was)}</ThemedText>
        </View>
        <ThemedText style={styles.cxArrow}>›</ThemedText>
        <View style={[styles.chgBox, styles.chgNew]}>
          <ThemedText style={styles.chgL}>{t.correctMark}</ThemedText>
          <TextInput
            value={flag === "marks" ? text : flag === "absent" ? t.absent : t.medical}
            editable={flag === "marks"}
            onChangeText={(v) => setText(graded ? v.replace(/[^A-Za-z0-9+-]/g, "").slice(0, 4) : v.replace(/[^0-9.]/g, ""))}
            keyboardType={graded ? "default" : "decimal-pad"}
            autoCapitalize="characters"
            style={styles.chgInput}
            placeholder="–"
            placeholderTextColor={colors.chevron}
            testID="rv2-correct-input"
          />
        </View>
      </View>
      <View style={styles.reasons}>
        {(["marks", "absent", "medical"] as const).map((k) => (
          <Pressable key={k} onPress={() => setFlag(k)} style={[styles.reason, flag === k ? styles.reasonOn : null]} accessibilityRole="radio" accessibilityState={{ selected: flag === k }}>
            <ThemedText style={[styles.reasonText, flag === k ? { color: colors.onAccent } : null]}>{k === "marks" ? (graded ? "Grade" : "Mark") : k === "absent" ? t.absent : t.medical}</ThemedText>
          </Pressable>
        ))}
      </View>
      <ThemedText style={styles.flbl}>{t.why}</ThemedText>
      <View style={styles.reasons}>
        {(Object.keys(t.reasons) as RevisionType[]).map((key) => (
          <Pressable key={key} onPress={() => setType(key)} style={[styles.reason, type === key ? styles.reasonOn : null]} accessibilityRole="radio" accessibilityState={{ selected: type === key }}>
            <ThemedText style={[styles.reasonText, type === key ? { color: colors.onAccent } : null]}>{t.reasons[key]}</ThemedText>
          </Pressable>
        ))}
      </View>
      {problem ? (
        <View style={styles.sheetGap}>
          <Note tone="fail" icon="warning" body={problem} />
        </View>
      ) : null}
    </ExamSheet>
  );
}

function UnlockSheet({ busy, onClose, onSend }: { busy: boolean; onClose: () => void; onSend: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <ExamSheet
      title="Unlock this exam"
      meta="Marks can be corrected again. The reason is recorded."
      onClose={onClose}
      testID="rv2-unlock-sheet"
      buttons={
        <>
          <Cta title="Unlock" tone="dark" busy={busy} disabled={reason.trim().length < 3} onPress={() => onSend(reason.trim())} testID="rv2-unlock-go" />
          <Cta title={t.cancel} tone="ghost" onPress={onClose} />
        </>
      }
    >
      <ThemedText style={styles.flbl}>Why</ThemedText>
      <TextInput value={reason} onChangeText={setReason} placeholder="e.g. Re-evaluation of Maths papers" placeholderTextColor={colors.chevron} style={styles.reasonInput} maxLength={500} testID="rv2-unlock-reason" />
    </ExamSheet>
  );
}

function ReissueSheet({ n, busy, onClose, onSend }: { n: number; busy: boolean; onClose: () => void; onSend: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <ExamSheet
      title={t.reissueTitle(n)}
      meta={t.reissueHint}
      onClose={onClose}
      testID="rv2-reissue-sheet"
      buttons={
        <>
          <Cta title={t.reissue(n)} tone="dark" busy={busy} disabled={reason.trim().length < 3} onPress={() => onSend(reason.trim())} testID="rv2-reissue-go" />
          <Cta title={t.cancel} tone="ghost" onPress={onClose} />
        </>
      }
    >
      <ThemedText style={styles.flbl}>{t.reissueWhy}</ThemedText>
      <TextInput
        value={reason}
        onChangeText={setReason}
        placeholder="e.g. Maths total corrected"
        placeholderTextColor={colors.chevron}
        style={styles.reasonInput}
        maxLength={500}
        testID="rv2-reissue-reason"
      />
    </ExamSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  differDot: { fontSize: fontSize.micro, color: ink.plum },
  srLine: { fontSize: fontSize.caption, color: colors.muted, marginTop: 1 },
  sc: { alignItems: "flex-end" },
  scB: { fontSize: fontSize.body, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  scS: { fontSize: fontSize.caption, color: colors.muted, fontVariant: ["tabular-nums"] },
  grade: { width: 40, textAlign: "center", fontSize: fontSize.fine, fontFamily: fontFamily.bold },
  sheetGap: { marginTop: spacing.md },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  action: { height: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.field, justifyContent: "center" },
  actionText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink },
  subs: { marginTop: spacing.sm },
  sub: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  subName: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  subParts: { fontSize: fontSize.caption, color: colors.muted, marginTop: 1 },
  subMarks: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink, fontVariant: ["tabular-nums"] },
  subMax: { fontSize: fontSize.caption, fontFamily: fontFamily.medium, color: colors.muted },
  cxArrow: { fontSize: fontSize.callout, color: colors.muted },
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
  reasonInput: { marginTop: spacing.sm, minHeight: 44, borderRadius: 12, backgroundColor: colors.field, paddingHorizontal: 12, fontSize: fontSize.body, color: colors.ink },
});

/** The exam route: one class's result for one exam. */
export function ExamClassResultsV2() {
  const { examId = "", classId = "" } = useLocalSearchParams<{ examId: string; classId: string }>();
  const detail = useExamDetail(examId);
  const names = useClassSubjectNames();
  const exam = detail.data?.exam ?? null;
  if (!exam) {
    return (
      <View style={styles.flex}>
        <ScreenFrame title="Results" titleInTopRow compactTitle backAccessibilityLabel={copy.common.back} backTestID="rv2-back">
          {detail.isError ? <ErrorCard cause={detail.error} onRetry={() => void detail.refetch()} /> : <Skeleton height={300} />}
        </ScreenFrame>
      </View>
    );
  }
  return (
    <ResultsV2Screen
      academicYearId={exam.academicYearId}
      classId={classId}
      className={names.className(classId) ?? "Class"}
      target={{ kind: "exam", examId }}
      label={exam.name}
      examStatus={exam.status}
    />
  );
}
