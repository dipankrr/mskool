import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { ComesBack, GradingMode } from "@repo/contracts";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { CapsuleButton } from "../../components/capsule-button";
import { ErrorCard } from "../../components/error-card";
import { FormField } from "../../components/form-field";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SectionLabel } from "../../components/section-label";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { localDateToIso } from "../../lib/format";
import {
  KIND_GRADING,
  dueInstant,
  duePresets,
  formatDue,
  gradingOptions,
  sectionLabel,
  type GiveKind,
} from "../../lib/homework";
import { draftFromSnapshot, toSnapshotQuestion, type QuestionDraft } from "../../lib/homework-questions";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { QuizRulesStep, QuizWorkStep, type QuizRules } from "./give-quiz";
import { WhenStep, WorkStep, todayLocal } from "./give-steps";
import { Chip, DueChips, MinutesChips } from "./pickers";
import { usePhotoUploads } from "./use-photo-uploads";

type Outputs = inferRouterOutputs<AppRouter>;
type Detail = Outputs["homework"]["byId"];
type Questions = NonNullable<Outputs["homework"]["questions"]["get"]>;

const text = copy.homework.edit;
const give = copy.homework.give;
const DAY_MS = 86_400_000;

const timeOf = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * Change a homework on one page. A draft: everything Give asked, in the same
 * controls, whether or not its due time has passed. A given one: the work
 * itself; its date moves through "Move due date", and what children already
 * answered to stays fixed.
 */
export function EditHomeworkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { organizationId } = useActiveContext();
  const input = { organizationId: organizationId ?? "", id };
  const enabled = Boolean(organizationId && id);
  const hw = trpc.homework.byId.useQuery(input, { enabled });
  const isQuiz = hw.data?.kind === "quiz";
  const questions = trpc.homework.questions.get.useQuery(input, { enabled: enabled && isQuiz });
  const failed = hw.isError ? hw : questions.isError ? questions : null;

  if (!hw.data || (isQuiz && !questions.isSuccess)) {
    return (
      <ScreenFrame title={text.title} backAccessibilityLabel={copy.common.back}>
        {failed ? (
          <ErrorCard cause={failed.error} onRetry={() => void failed.refetch()} />
        ) : (
          <View style={styles.stack}>
            <Skeleton height={64} />
            <Skeleton height={160} />
            <Skeleton height={120} />
          </View>
        )}
      </ScreenFrame>
    );
  }
  // Mounted once with what was saved, so a refetch never overwrites typing.
  return <EditForm hw={hw.data} questions={questions.data ?? []} />;
}

function EditForm({ hw: loaded, questions: loadedQuestions }: { hw: Detail; questions: Questions }) {
  const [hw] = useState(loaded);
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const utils = trpc.useUtils();
  const isDraft = hw.status === "draft" || hw.status === "scheduled";
  const isQuiz = hw.kind === "quiz";
  const reading = hw.kind === "reading";
  const kind: GiveKind = hw.kind === "quiz" ? "homework" : hw.kind;
  const today = todayLocal();

  const [start] = useState(() => {
    const due = new Date(hw.dueAt);
    const drafts = loadedQuestions.map((q) =>
      draftFromSnapshot({
        questionType: q.questionType,
        body: q.body,
        marks: q.marks,
        explanation: q.explanation,
        options: q.options,
        correctAnswer: q.correctAnswer,
      }),
    );
    return {
      work: {
        title: reading ? "" : hw.title,
        details: hw.details ?? "",
        book: hw.book ?? "",
        pages: reading ? hw.title : "",
      },
      sectionIds: hw.sections.map((s) => s.sectionId),
      dueDay: localDateToIso(due),
      dueTime: timeOf(due),
      lateDays: Math.min(3, Math.max(0, Math.round((new Date(hw.closeAt).getTime() - due.getTime()) / DAY_MS))),
      back: hw.comesBack as ComesBack,
      gradingMode: hw.gradingMode as GradingMode,
      maxMarks: hw.maxMarks ? Math.round(Number(hw.maxMarks)) : 10,
      minutes: hw.estimatedMinutes,
      questions: drafts.filter((d): d is QuestionDraft => d !== null),
      rules: {
        showScore: (hw.quizSettings?.showScore ?? "after_submit") === "after_submit",
        showAnswers: (hw.quizSettings?.showAnswers ?? "after_close") !== "never",
      } as QuizRules,
      photos: hw.files.map((f) => f.id),
      // A question this screen can't draw would be lost by saving the set.
      questionsFixed: hw.isLocked || drafts.some((d) => d === null),
    };
  });

  const [work, setWork] = useState(start.work);
  const [sectionIds, setSectionIds] = useState(start.sectionIds);
  const [dueDay, setDueDay] = useState(start.dueDay);
  const [dueTime, setDueTime] = useState(start.dueTime);
  const [lateDays, setLateDays] = useState(start.lateDays);
  const [back, setBack] = useState(start.back);
  const [gradingMode, setGradingMode] = useState(start.gradingMode);
  const [maxMarks, setMaxMarks] = useState(start.maxMarks);
  const [minutes, setMinutes] = useState(start.minutes);
  const [questions, setQuestions] = useState(start.questions);
  const [rules, setRules] = useState(start.rules);
  const [moreOpen, setMoreOpen] = useState(start.lateDays > 0);
  const [showErrors, setShowErrors] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState<null | "save" | "give">(null);
  const [error, setError] = useState<unknown>(null);
  const [finished, setFinished] = useState(false);

  const base = {
    organizationId: organizationId ?? "",
    id: hw.id,
    sectionId: hw.can.updateSectionId ?? "",
    subjectId: hw.subjectId,
  };
  const uploads = usePhotoUploads(base.sectionId ? { sectionId: base.sectionId, subjectId: hw.subjectId } : null, hw.files);

  const pairs = trpc.homework.pairs.useQuery(
    { organizationId: base.organizationId, schoolId: schoolId ?? "", ...(academicYear ? { academicYearId: academicYear.id } : {}) },
    { enabled: isDraft && Boolean(organizationId), staleTime: 60_000 },
  );
  // The classes this person may give to, plus any the draft already names.
  const classes = useMemo(() => {
    const mine = pairs.data?.find((p) => p.subjectId === hw.subjectId)?.sections ?? [];
    const known = new Set(mine.map((s) => s.sectionId));
    return [...mine, ...hw.sections.filter((s) => !known.has(s.sectionId))].map((s) => ({
      id: s.sectionId,
      label: sectionLabel(s.className, s.sectionName),
    }));
  }, [pairs.data, hw]);

  const photosChanged = JSON.stringify(uploads.photos.map((p) => p.objectId ?? p.key)) !== JSON.stringify(start.photos);
  const quizChanged =
    isQuiz && !start.questionsFixed && JSON.stringify([questions, rules]) !== JSON.stringify([start.questions, start.rules]);
  const classesChanged = [...sectionIds].sort().join() !== [...start.sectionIds].sort().join();
  const formNow = { work, dueDay, dueTime, lateDays, back, gradingMode, maxMarks, minutes };
  const formThen = Object.fromEntries(Object.keys(formNow).map((k) => [k, start[k as keyof typeof formNow]]));
  const dirty = photosChanged || quizChanged || classesChanged || JSON.stringify(formNow) !== JSON.stringify(formThen);
  useUnsavedChanges(dirty && !finished && saving === null);

  const update = trpc.homework.update.useMutation();
  const setQuiz = trpc.homework.questions.set.useMutation();
  const giveNow = trpc.homework.give.useMutation();

  const errors = {
    title: !reading && !work.title.trim() ? give.titleRequired : undefined,
    book: reading && !work.book.trim() ? give.bookRequired : undefined,
    pages: reading && !work.pages.trim() ? give.pagesRequired : undefined,
  };
  const dueAt = dueInstant(dueDay, dueTime);

  const save = async (then: "save" | "give") => {
    setShowErrors(true);
    setMessage(null);
    if (errors.title || errors.book || errors.pages) return;
    if (isDraft && sectionIds.length === 0) return setMessage(text.pickClass);
    if (isQuiz && !start.questionsFixed && questions.length === 0) return;
    if (uploads.busy || uploads.failed) return setPhotoMessage(uploads.busy ? give.photosWaiting : give.photoFailed);
    setPhotoMessage(null);
    if (then === "give" && new Date(dueAt) <= new Date()) return setMessage(text.duePassed);
    setSaving(then);
    setError(null);
    try {
      await update.mutateAsync({
        ...base,
        title: (reading ? work.pages : work.title).trim(),
        ...(reading ? { book: work.book.trim() } : isQuiz ? {} : { details: work.details.trim() || null }),
        ...(isQuiz ? {} : { estimatedMinutes: minutes }),
        ...(photosChanged ? { fileObjectIds: uploads.objectIds } : {}),
        ...(isDraft
          ? {
              ...(classesChanged ? { sectionIds } : {}),
              dueAt,
              closeAt: isQuiz || lateDays === 0 ? null : new Date(new Date(dueAt).getTime() + lateDays * DAY_MS).toISOString(),
              ...(isQuiz ? {} : { comesBack: back, gradingMode, maxMarks: gradingMode === "marks" ? String(maxMarks) : null }),
            }
          : {}),
      });
      if (quizChanged) {
        await setQuiz.mutateAsync({
          ...base,
          questions: questions.map((d, i) => toSnapshotQuestion(d, i + 1)),
          settings: {
            showScore: rules.showScore ? "after_submit" : "after_close",
            showAnswers: rules.showAnswers ? "after_close" : "never",
          },
        });
      }
      // The class it was saved through may have been taken off the draft.
      if (then === "give") {
        await giveNow.mutateAsync({ ...base, sectionId: sectionIds.includes(base.sectionId) ? base.sectionId : sectionIds[0]! });
      }
      setFinished(true);
      void utils.homework.invalidate();
      router.back();
    } catch (cause) {
      setError(cause);
      setSaving(null);
    }
  };

  const addPhoto = () =>
    Alert.alert(give.addPhoto, undefined, [
      { text: give.takePhoto, onPress: () => void uploads.add("camera").then(setPhotoMessage) },
      { text: give.choosePhotos, onPress: () => void uploads.add("library").then(setPhotoMessage) },
      { text: copy.common.cancel, style: "cancel" },
    ]);

  return (
    <ScreenFrame
      title={isDraft ? text.draftTitle : text.title}
      meta={`${hw.subjectName} · ${give.kinds[hw.kind]}`}
      backAccessibilityLabel={copy.common.back}
      footer={
        <View style={styles.footer}>
          {message ? <Notice tone="caution" message={message} /> : null}
          {error ? <Notice tone="critical" message={toFriendlyError(error).message} /> : null}
          <View style={styles.row}>
            <CapsuleButton
              title={isDraft ? text.saveDraft : text.save}
              variant={isDraft ? "secondary" : "primary"}
              onPress={() => void save("save")}
              loading={saving === "save"}
              disabled={saving !== null || !dirty}
              style={styles.grow}
              testID="hw-edit-save"
            />
            {isDraft ? (
              <CapsuleButton
                title={text.giveNow}
                icon="check"
                onPress={() => void save("give")}
                loading={saving === "give"}
                disabled={saving !== null}
                style={styles.grow}
                testID="hw-edit-give"
              />
            ) : null}
          </View>
        </View>
      }
    >
      <View style={styles.stack}>
        {isDraft ? (
          <View>
            <SectionLabel style={styles.label}>{text.classes}</SectionLabel>
            <View style={styles.chips}>
              {classes.map((c) => (
                <Chip
                  key={c.id}
                  label={c.label}
                  on={sectionIds.includes(c.id)}
                  onPress={() => setSectionIds((all) => (all.includes(c.id) ? all.filter((x) => x !== c.id) : [...all, c.id]))}
                  testID={`hw-edit-class-${c.id}`}
                />
              ))}
            </View>
          </View>
        ) : null}

        {isQuiz ? (
          start.questionsFixed ? (
            <>
              <FormField
                label={give.titleLabel}
                value={work.title}
                onChangeText={(title) => setWork((w) => ({ ...w, title }))}
                error={showErrors ? errors.title : undefined}
                maxLength={250}
                testID="give-quiz-title"
              />
              <Notice tone="neutral" message={hw.isLocked ? copy.homework.questions.lockedBody : text.questionsFixed} />
            </>
          ) : (
            <QuizWorkStep
              subjectId={hw.subjectId}
              subjectName={hw.subjectName}
              title={work.title}
              onTitle={(title) => setWork((w) => ({ ...w, title }))}
              titleError={showErrors ? errors.title : undefined}
              questions={questions}
              onQuestions={setQuestions}
              questionsError={showErrors && questions.length === 0 ? give.quizNeedsQuestion : undefined}
            />
          )
        ) : (
          <WorkStep
            kind={kind}
            {...work}
            errors={showErrors ? errors : {}}
            onChange={(patch) => setWork((w) => ({ ...w, ...patch }))}
            photos={uploads.photos}
            onAddPhoto={addPhoto}
            onRemovePhoto={uploads.remove}
            onRetryPhoto={uploads.retry}
            photoMessage={photoMessage}
          />
        )}

        {isDraft && !isQuiz ? (
          <WhenStep
            kind={kind}
            presets={duePresets(kind, today)}
            dueDay={dueDay}
            onDueDay={setDueDay}
            dueTime={dueTime}
            onDueTime={setDueTime}
            comesBack={back}
            onComesBack={(v) => {
              setBack(v);
              const allowed = gradingOptions(kind, v);
              if (!allowed.includes(gradingMode)) setGradingMode(allowed[0]!);
              else if (gradingMode === "none" && allowed.length > 1 && KIND_GRADING[kind][0] !== "none") {
                setGradingMode(KIND_GRADING[kind][0]);
              }
            }}
            gradingMode={gradingMode}
            onGradingMode={setGradingMode}
            maxMarks={maxMarks}
            onMaxMarks={setMaxMarks}
            minutes={minutes}
            onMinutes={setMinutes}
            lateDays={lateDays}
            onLateDays={setLateDays}
            moreOpen={moreOpen}
            onToggleMore={() => setMoreOpen((o) => !o)}
            todayIso={today}
            hasGradeScale
          />
        ) : null}

        {isDraft && isQuiz ? (
          <View style={styles.when}>
            <SectionLabel>{give.closes}</SectionLabel>
            <DueChips presets={duePresets(kind, today)} day={dueDay} onDay={setDueDay} time={dueTime} onTime={setDueTime} minimumDate={today} />
            <ThemedText variant="meta" color={new Date(dueAt) <= new Date() ? colors.tone.critical.fg : undefined}>
              {formatDue(dueAt)}
            </ThemedText>
          </View>
        ) : null}
        {isQuiz && !start.questionsFixed ? <QuizRulesStep rules={rules} onRules={setRules} /> : null}

        {!isDraft && !isQuiz ? (
          <View>
            <SectionLabel style={styles.label}>{give.howLong}</SectionLabel>
            <MinutesChips value={minutes} onChange={setMinutes} />
          </View>
        ) : null}
        {!isDraft ? <ThemedText variant="caption">{text.givenNote}</ThemedText> : null}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.xl, marginTop: spacing.md },
  when: { gap: spacing.sm },
  label: { marginBottom: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footer: { gap: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm },
  grow: { flex: 1 },
});
