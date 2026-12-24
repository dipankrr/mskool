import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../../components/capsule-button";
import { ChoicePills } from "../../../components/choice-pills";
import { Notice } from "../../../components/notice";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { usePermissions } from "../../../hooks/use-permissions";
import { useSessionOpen } from "../../../hooks/use-session-open";
import { toFriendlyError } from "../../../lib/errors";
import { enrollmentFeeStep } from "../../../lib/fees-correct";
import { feesCorrectCopy } from "../../../lib/fees-correct-copy";
import { trpc } from "../../../lib/trpc";
import { spacing } from "../../../theme/tokens";
import { MovePlanPreview } from "../../fees/move-plan-preview";
import { useMovePlan } from "../../fees/use-move-plan";

const words = feesCorrectCopy.enrollment;

/**
 * What a new section or class does to the student's fees. A section on another
 * plan asks; a corrected class has to move them. `blocked` holds the save until
 * that is settled, and `feePlan` goes along with the enrollment's own save.
 */
export function useEnrollmentFees({
  organizationId,
  schoolId,
  studentId,
  academicYearId,
  changed,
  classChanged,
  classId,
  sectionId,
}: {
  organizationId: string;
  schoolId: string | null;
  studentId: string;
  academicYearId: string | null;
  /** Another class or section is picked. */
  changed: boolean;
  classChanged: boolean;
  classId: string | null;
  sectionId: string | null;
}) {
  const { has } = usePermissions();
  const sessionOpen = useSessionOpen();
  const place = `${classId}:${sectionId}`;
  const blank = { place, keep: false, picked: null };
  const [stored, setStored] = useState<{ place: string; keep: boolean; picked: string | null }>(
    blank,
  );
  const answer = stored.place === place ? stored : blank;

  const enabled =
    changed &&
    sessionOpen &&
    has("student_fee_assignment:update") &&
    Boolean(schoolId && academicYearId && classId);
  const student = {
    organizationId,
    schoolId: schoolId ?? "",
    studentId,
    academicYearId: academicYearId ?? "",
  };
  const choices = trpc.fees.correct.planChoices.useQuery(
    { ...student, toClassId: classId ?? "", toSectionId: sectionId },
    { enabled, staleTime: 0, gcTime: 0 },
  );
  // Someone who may move students but not this school's fees: the save itself
  // decides, as it does without the fee permission.
  const notTheirs = choices.error?.data?.code === "FORBIDDEN";
  const step =
    enabled && choices.data
      ? enrollmentFeeStep(choices.data, classChanged)
      : ({ kind: "none" } as const);
  const planId =
    step.kind === "choose"
      ? answer.keep
        ? null
        : step.planId
      : step.kind === "must"
        ? (answer.picked ?? step.planId)
        : null;
  const move = useMovePlan({
    ...student,
    feeStructureId: planId,
    toClassId: classChanged ? (classId ?? undefined) : undefined,
    later: !classChanged,
  });
  const needsPlan = step.kind === "must" || (step.kind === "choose" && !answer.keep);

  return {
    step,
    move,
    planId,
    keep: answer.keep,
    setKeep: (keep: boolean) => setStored({ ...answer, keep }),
    pick: (picked: string) => setStored({ ...answer, picked }),
    loading: enabled && choices.isFetching && !choices.data,
    error: enabled && choices.isError && !notTheirs ? choices.error : null,
    retry: () => void choices.refetch(),
    blocked:
      enabled &&
      (choices.isFetching ||
        (choices.isError && !notTheirs) ||
        step.kind === "blocked" ||
        (needsPlan && !move.plan)),
    feePlan: needsPlan ? move.plan : null,
  };
}

export function EnrollmentFeesStep({
  fees,
  className,
}: {
  fees: ReturnType<typeof useEnrollmentFees>;
  className: string | null;
}) {
  const { step, move, planId } = fees;

  if (fees.error) {
    return (
      <Notice
        tone="critical"
        message={toFriendlyError(fees.error).message}
        style={styles.gapTop}
        testID="enrollment-fees-error"
      >
        <CapsuleButton
          title={feesCorrectCopy.tryAgain}
          variant="secondary"
          size="compact"
          onPress={fees.retry}
          testID="enrollment-fees-retry"
        />
      </Notice>
    );
  }
  if (fees.loading) {
    return (
      <View style={styles.gapTop}>
        <Skeleton height={64} />
      </View>
    );
  }
  if (step.kind === "none") return null;
  if (step.kind === "blocked") {
    return (
      <Notice
        tone="caution"
        message={words.noPlan(className ?? words.thisClass)}
        style={styles.gapTop}
        testID="enrollment-fees-no-plan"
      />
    );
  }
  if (step.kind === "stay") {
    return (
      <Notice
        tone="neutral"
        message={words.stay(step.plan, step.current)}
        style={styles.gapTop}
        testID="enrollment-fees-stay"
      />
    );
  }

  return (
    <View testID="enrollment-fees">
      {step.kind === "choose" ? (
        <ChoicePills
          label={words.label}
          layout="grid"
          value={fees.keep ? "keep" : "move"}
          options={[
            { value: "move", label: words.move(step.plan), wide: true },
            { value: "keep", label: words.keep(step.current), wide: true },
          ]}
          onChange={(next) => fees.setKeep(next === "keep")}
          testIDPrefix="enrollment-fees"
        />
      ) : step.plans.length > 1 ? (
        <ChoicePills
          label={words.pick}
          value={planId}
          options={step.plans.map((plan) => ({
            value: plan.id,
            label: plan.name,
            note: plan.started ? undefined : feesCorrectCopy.move.notStarted,
            disabled: !plan.started,
          }))}
          onChange={fees.pick}
          help={planId ? undefined : words.pickFirst}
          testIDPrefix="enrollment-fees-plan"
        />
      ) : (
        <ThemedText variant="bodyStrong" style={styles.gapTop}>
          {words.must(step.plans[0]?.name ?? "")}
        </ThemedText>
      )}
      {planId ? <MovePlanPreview move={move} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gapTop: {
    marginTop: spacing.md,
  },
});
