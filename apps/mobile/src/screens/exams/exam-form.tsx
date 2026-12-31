import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { CapsuleButton } from "../../components/capsule-button";
import { ChoicePills } from "../../components/choice-pills";
import { EmptyState } from "../../components/empty-state";
import { FormField } from "../../components/form-field";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SelectField } from "../../components/select-field";
import { Skeleton } from "../../components/skeleton";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { errorMessage } from "../../lib/errors";
import {
  createExamPayload,
  editFrozenFields,
  effectiveCountsTowardTerm,
  requiresLinkedExam,
} from "../../lib/exam-setup";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { useExamDetail, useExamScope } from "./use-exam-data";
import {
  useExamFormActions,
  useExamTerms,
  useLinkedExamOptions,
} from "./use-setup";

const EXAM_TYPES = ["regular", "mock", "test", "supplementary", "improvement"] as const;

/**
 * The exam form (chunk 7D) — create and edit in one screen. Create is a
 * short form: name, term, type, and the two policy switches; the year is
 * derived from the term server-side and mocks/tests are forced out of the
 * term aggregate, so the form shows that truth instead of a toggle the
 * save will override. Edit freezes what the server freezes — weight,
 * counting and negative marking go disabled with the reason printed where
 * they sit — and term/type are facts, never controls.
 */
export function ExamFormScreen() {
  const { examId } = useLocalSearchParams<{ examId?: string }>();
  const editing = Boolean(examId);
  const scope = useExamScope();
  const detail = useExamDetail(editing ? (examId ?? "") : "");
  const terms = useExamTerms();
  const linked = useLinkedExamOptions(editing ? (examId ?? "") : null);
  const actions = useExamFormActions(examId ?? null);

  const utils = trpc.useUtils();
  const termGradesMutation = trpc.exam.resultsV2.setCarriesTermGrades.useMutation();
  const exam = detail.data?.exam ?? null;
  const frozen = useMemo(
    () => (exam ? editFrozenFields(exam) : null),
    [exam],
  );

  const [name, setName] = useState("");
  const [termId, setTermId] = useState<string | null>(null);
  const [examType, setExamType] = useState<string>("regular");
  const [counted, setCounted] = useState(true);
  // ADR-079: the term's grades (Discipline etc.) are typed with this exam.
  const [termGrades, setTermGrades] = useState(false);
  const [negative, setNegative] = useState(false);
  const [linkedExamId, setLinkedExamId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);

  // Edit mode seeds the fields once, from the fetched row.
  if (editing && exam && !seeded) {
    setSeeded(true);
    setName(exam.name);
    setExamType(exam.examType);
    setCounted(exam.countsTowardTermResult);
    setTermGrades(exam.carriesTermGrades);
    setNegative(exam.allowsNegativeMarking);
  }

  const frame = (children: ReactNode) => (
    <ScreenFrame
      title={editing ? copy.exams.form.editTitle : copy.exams.form.createTitle}
      backAccessibilityLabel={copy.common.back}
      backTestID="exam-form-back"
      titleTestID="exam-form-title"
    >
      {children}
    </ScreenFrame>
  );

  if (!editing && !scope.canCreate) {
    return frame(
      <EmptyState
        icon="lock"
        title={copy.exams.deniedTitle}
        message={copy.exams.deniedBody}
        testID="exam-form-denied"
      />,
    );
  }

  if (editing && (!scope.ready || detail.isPending)) {
    return frame(
      <View style={styles.body} testID="exam-form-loading">
        <Skeleton height={72} />
        <Skeleton height={72} />
        <Skeleton height={72} />
      </View>,
    );
  }

  if (editing && detail.isError) {
    return frame(
      <Notice
        tone="critical"
        title={copy.exams.results.loadError}
        message={errorMessage(detail.error)}
        icon="info"
        testID="exam-form-error"
      />,
    );
  }

  if (editing && !exam) {
    return frame(
      <EmptyState
        icon="exams"
        title={copy.exams.gone}
        message={copy.exams.goneBody}
        testID="exam-form-gone"
      />,
    );
  }

  const termOptions = (terms.data ?? []).map((term) => ({
    id: term.id,
    label: term.name,
  }));
  const linkedOptions = linked.rows.map((row) => ({
    id: row.id,
    label: row.name,
  }));
  const countedValue = effectiveCountsTowardTerm(examType, counted);
  const needsLinked = requiresLinkedExam(examType);
  /**
   * Practice papers run the whole pipeline but never enter the term aggregate:
   * the server forces the flag, and a weight on a paper that cannot count is a
   * number the office would only have to ignore. The form hides both controls
   * and says why in one line, instead of showing a disabled switch.
   */
  const practice = examType === "mock" || examType === "test";

  const save = () => {
    setProblem(null);
    if (name.trim() === "") return setProblem(copy.exams.form.needName);
    if (!editing && !termId) return setProblem(copy.exams.form.needTerm);
    if (needsLinked && !editing) {
      if (linkedOptions.length === 0) {
        return setProblem(linked.known ? copy.exams.form.linkedNone : copy.exams.form.needLinked);
      }
      if (!linkedExamId) return setProblem(copy.exams.form.needLinked);
    }
    const payload = createExamPayload({
      name,
      termId: termId ?? "",
      examType,
      // ADR-079: weights are set in "How results are made", not per exam.
      weightageInTerm: "",
      countsTowardTermResult: counted,
      allowsNegativeMarking: negative,
      linkedExamId: linkedExamId,
    });
    const run = editing
      ? actions.update({
          name: payload.name as string,
          ...(frozen?.countsTowardTerm || practice
            ? {}
            : { countsTowardTermResult: payload.countsTowardTermResult }),
          ...(frozen?.negativeMarking
            ? {}
            : { allowsNegativeMarking: payload.allowsNegativeMarking }),
        })
      : actions.create(payload);
    const carries = !needsLinked && termGrades;
    void run
      .then(async (row) => {
        const id = editing ? (examId ?? "") : row && typeof row === "object" && "id" in row ? (row as { id: string }).id : null;
        if (id && carries !== (exam?.carriesTermGrades ?? false)) {
          try {
            await termGradesMutation.mutateAsync({ organizationId: scope.organizationId ?? "", ...(scope.schoolId ? { schoolId: scope.schoolId } : {}), id, on: carries });
            await utils.exam.exam.byId.invalidate();
          } catch (cause) {
            // The exam saved; the term grades didn't. Say so and stay.
            setProblem(errorMessage(cause));
            if (!editing) router.replace({ pathname: "/exams/exam-form", params: { examId: id } });
            return;
          }
        }
        if (editing) {
          router.back();
        } else if (row && typeof row === "object" && "id" in row) {
          router.replace({
            pathname: "/exams/[examId]",
            params: { examId: (row as { id: string }).id },
          });
        } else {
          router.back();
        }
      })
      .catch(() => {
        // The server's wording prints below; the form keeps every field.
      });
  };

  return frame(
    <View style={styles.body}>
      {frozen?.negativeMarking ? (
        <Notice
          tone="caution"
          title={
            practice
              ? copy.exams.form.frozenNotePractice
              : copy.exams.form.frozenNote
          }
          icon="info"
          testID="exam-form-frozen"
        />
      ) : null}
      {problem ? (
        <Notice
          tone="critical"
          title={problem}
          icon="info"
          testID="exam-form-problem"
        />
      ) : null}

      <FormField
        label={copy.exams.form.nameLabel}
        value={name}
        onChangeText={setName}
        placeholder={copy.exams.form.namePlaceholder}
        testID="exam-form-name"
      />

      {!editing ? (
        <SelectField
          label={copy.exams.form.termLabel}
          valueLabel={termOptions.find((option) => option.id === termId)?.label ?? null}
          placeholder={copy.exams.form.termPlaceholder}
          options={termOptions}
          currentId={termId ?? ""}
          onSelect={setTermId}
          testID="exam-form-term"
        />
      ) : null}

      {!editing ? (
        <ChoicePills<string>
          label={copy.exams.form.typeLabel}
          value={examType}
          options={EXAM_TYPES.map((type) => ({
            value: type,
            label: (copy.exams.type as Record<string, string | undefined>)[type] ?? type,
            note: (copy.exams.form.typeNotes as Record<string, string>)[type],
            wide: type === "regular",
          }))}
          onChange={setExamType}
          layout="grid"
          testIDPrefix="exam-form-type"
        />
      ) : (
        <FormField
          label={copy.exams.form.typeLabel}
          value={(copy.exams.type as Record<string, string | undefined>)[examType] ?? examType}
          onChangeText={() => {}}
          editable={false}
          testID="exam-form-type-fact"
        />
      )}

      {needsLinked && !editing ? (
        <SelectField
          label={copy.exams.form.linkedLabel}
          valueLabel={
            linkedOptions.find((option) => option.id === linkedExamId)?.label ?? null
          }
          placeholder={copy.exams.form.linkedPlaceholder}
          options={linkedOptions}
          currentId={linkedExamId ?? ""}
          onSelect={setLinkedExamId}
          disabled={linkedOptions.length === 0}
          help={
            linked.known && linkedOptions.length === 0
              ? copy.exams.form.linkedNone
              : copy.exams.form.linkedHelp
          }
          testID="exam-form-linked"
        />
      ) : null}

      {practice ? (
        <ThemedText
          variant="meta"
          color={colors.muted}
          testID="exam-form-practice"
        >
          {copy.exams.form.practiceNote}
        </ThemedText>
      ) : (
        <>
          <SwitchRow
            label={copy.exams.form.countedLabel}
            value={countedValue}
            onChange={setCounted}
            disabled={Boolean(frozen?.countsTowardTerm)}
            testID="exam-form-counted"
          />
        </>
      )}

      {!needsLinked ? (
        <SwitchRow
          label="Term grades go with this exam"
          help="Once-a-term subjects, like Discipline (a grade) or Project (marks), are typed in this exam's marks entry, by the class teacher."
          value={termGrades}
          onChange={setTermGrades}
          disabled={termGradesMutation.isPending}
          testID="exam-form-term-grades"
        />
      ) : null}
      <SwitchRow
        label={copy.exams.form.negativeLabel}
        value={negative}
        onChange={setNegative}
        disabled={Boolean(frozen?.negativeMarking)}
        testID="exam-form-negative"
      />

      <CapsuleButton
        title={actions.pending ? copy.exams.form.saving : editing ? copy.exams.form.saveEdit : copy.exams.form.save}
        onPress={save}
        loading={actions.pending}
        disabled={actions.pending}
        testID="exam-form-save"
        style={styles.cta}
      />
    </View>,
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },
  weightHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  cta: {
    alignSelf: "stretch",
    marginTop: spacing.sm,
  },
});
