import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../components/capsule-button";
import { ChoicePills } from "../../components/choice-pills";
import { ErrorCard } from "../../components/error-card";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { firstPlan } from "../../lib/fees-correct";
import { feesCorrectCopy } from "../../lib/fees-correct-copy";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { MovePlanPreview } from "./move-plan-preview";
import { useMovedFeesRefresh, useMovePlan } from "./use-move-plan";

const words = feesCorrectCopy.move;

/** Moves one student to another plan of their class, from a day both plans allow. */
export function ChangePlanSheet({
  onClose,
  onDone,
  ...student
}: {
  organizationId: string;
  schoolId: string;
  studentId: string;
  academicYearId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const choices = trpc.fees.correct.planChoices.useQuery(student, { staleTime: 0, gcTime: 0 });
  const save = trpc.fees.correct.movePlan.useMutation();
  const refresh = useMovedFeesRefresh();

  const current = choices.data?.current ?? null;
  const others = (choices.data?.plans ?? []).filter((plan) => plan.id !== current?.id);
  const planId = picked ?? (choices.data ? firstPlan(choices.data) : null);
  const move = useMovePlan({ ...student, feeStructureId: planId, later: true });
  const canMove = others.some((plan) => plan.started);

  const submit = async () => {
    if (!move.plan || !planId) return;
    // Held from here on: after a save whose reply was lost, the first plan offered
    // is the one they just left, and saving again would undo it.
    setPicked(planId);
    setError(null);
    try {
      const saved = await save.mutateAsync({ ...student, data: move.plan });
      await refresh();
      onDone(words.done(saved.to.name));
    } catch (cause) {
      // The reply (or an earlier one) may have been lost after the save.
      const now = (await choices.refetch()).data?.current;
      if (now?.id === planId) {
        await refresh();
        onDone(words.done(now.name));
        return;
      }
      setError(cause);
      // Something else changed: read both again.
      move.refetch();
      void refresh();
    }
  };

  return (
    <FormSheet
      title={words.title}
      onClose={onClose}
      testIDPrefix="fees-move-plan"
      footer={
        <View style={styles.footer}>
          {error && !move.error ? (
            <Notice
              tone="critical"
              message={toFriendlyError(error).message}
              testID="fees-move-plan-error"
            />
          ) : null}
          {choices.data && !canMove ? (
            <CapsuleButton
              title={copy.fees.desk.closeAction}
              variant="secondary"
              size="compact"
              onPress={onClose}
              testID="fees-move-plan-close"
            />
          ) : (
            <CapsuleButton
              title={words.save}
              icon="check"
              onPress={() => void submit()}
              loading={save.isPending}
              disabled={!move.plan}
              style={styles.wide}
              testID="fees-move-plan-save"
            />
          )}
        </View>
      }
    >
      {choices.isError ? (
        <ErrorCard
          cause={choices.error}
          onRetry={() => void choices.refetch()}
          testID="fees-move-plan-load-error"
        />
      ) : !choices.data ? (
        <Skeleton height={180} />
      ) : (
        <View pointerEvents={save.isPending ? "none" : "auto"}>
          {current ? (
            <ThemedText variant="meta" testID="fees-move-plan-current">
              {words.now(current.name)}
            </ThemedText>
          ) : null}
          {others.length === 0 ? (
            <Notice
              tone="neutral"
              message={choices.data.plans.length === 1 ? words.onlyOne : words.noOther}
              style={styles.gapTop}
              testID="fees-move-plan-only-one"
            />
          ) : (
            <ChoicePills
              label={words.choose}
              value={planId}
              options={others.map((plan) => ({
                value: plan.id,
                label: plan.name,
                note: plan.started ? undefined : words.notStarted,
                disabled: !plan.started,
              }))}
              onChange={(id) => {
                setPicked(id);
                setError(null);
              }}
              testIDPrefix="fees-move-plan-to"
            />
          )}
          {others.length > 0 && !canMove ? (
            <Notice
              tone="caution"
              message={words.noneStarted}
              style={styles.gapTop}
              testID="fees-move-plan-none-started"
            />
          ) : null}
          {planId ? <MovePlanPreview move={move} /> : null}
        </View>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  gapTop: {
    marginTop: spacing.md,
  },
  footer: {
    gap: spacing.sm,
  },
  wide: {
    alignSelf: "stretch",
  },
});
