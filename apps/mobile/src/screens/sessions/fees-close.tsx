import { isUnbilledQuestion } from "@repo/contracts/fee-questions";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../components/capsule-button";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { type AcademicYear } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { formatMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";

/**
 * Closing a session's fees (fee rules R22, decisions 8 and 11).
 *
 * A session is "closing" once the next one is running: its old fees can still
 * be collected and corrected, nothing new is billed. Closing it carries each
 * student's unpaid fees into the running session as previous dues and makes
 * the old year read-only. Only an org admin can reopen it, with a reason.
 *
 * Shown on the session's own screen, only for a closing or closed session.
 */
export function SessionFeesClose({
  organizationId,
  session,
}: {
  organizationId: string;
  session: AcademicYear;
}) {
  const words = copy.sessions.fees;
  const { has } = usePermissions();
  const utils = trpc.useUtils();
  const close = trpc.fees.session.close.useMutation();
  const reopen = trpc.fees.session.reopen.useMutation();
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);

  if (session.status !== "closing" && session.status !== "closed") return null;

  const refresh = () =>
    Promise.all([
      utils.academic.year.list.invalidate(),
      utils.academic.year.byId.invalidate(),
      utils.fees.invalidate(),
    ]);

  const doClose = async (leaveUnbilled?: true) => {
    setError(null);
    try {
      const result = await close.mutateAsync({
        organizationId,
        schoolId: session.schoolId,
        academicYearId: session.id,
        leaveUnbilled,
      });
      await refresh();
      setDone(
        words.closedDone(
          result.carriedCount,
          formatMoney(result.carriedAmount),
          result.skippedStudentIds.length,
        ),
      );
    } catch (cause) {
      if (cause instanceof Error && isUnbilledQuestion(cause.message)) {
        Alert.alert(words.closeConfirmTitle(session.name), cause.message, [
          { text: copy.common.cancel, style: "cancel" },
          { text: words.closeAnyway, style: "destructive", onPress: () => void doClose(true) },
        ]);
        return;
      }
      setError(cause);
    }
  };

  const confirmClose = () =>
    Alert.alert(words.closeConfirmTitle(session.name), words.closeConfirmBody, [
      { text: copy.common.cancel, style: "cancel" },
      { text: words.closeAction, style: "destructive", onPress: () => void doClose() },
    ]);

  const doReopen = async () => {
    setReasonTouched(true);
    if (reason.trim().length < 3) return;
    setError(null);
    try {
      await reopen.mutateAsync({
        organizationId,
        schoolId: session.schoolId,
        academicYearId: session.id,
        reason: reason.trim(),
      });
      await refresh();
      setReopening(false);
      setDone(words.reopenedDone);
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <View style={styles.wrap}>
      {done ? <Notice tone="positive" message={done} testID="session-fees-done" /> : null}
      {error && !reopening ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="session-fees-error"
        />
      ) : null}

      {session.status === "closing" ? (
        <Notice
          tone="caution"
          title={words.closingTitle}
          message={words.closingBody}
          testID="session-fees-closing"
        >
          {has("fee_payment:approve") ? (
            <CapsuleButton
              title={words.closeAction}
              icon="lock"
              variant="secondary"
              size="compact"
              onPress={confirmClose}
              loading={close.isPending}
              testID="session-fees-close"
            />
          ) : null}
        </Notice>
      ) : (
        <Notice
          tone="neutral"
          title={words.closedTitle}
          message={words.closedBody}
          testID="session-fees-closed"
        >
          {has("org_settings:update") ? (
            <CapsuleButton
              title={words.reopenAction}
              variant="secondary"
              size="compact"
              onPress={() => setReopening(true)}
              testID="session-fees-reopen"
            />
          ) : null}
        </Notice>
      )}

      {reopening ? (
        <FormSheet
          title={words.reopenTitle(session.name)}
          onClose={() => setReopening(false)}
          testIDPrefix="session-fees-reopen-sheet"
          footer={
            <View style={styles.footer}>
              <CapsuleButton
                title={copy.common.cancel}
                variant="secondary"
                size="compact"
                onPress={() => setReopening(false)}
                testID="session-fees-reopen-cancel"
              />
              <CapsuleButton
                title={words.reopenAction}
                variant="destructive"
                size="compact"
                loading={reopen.isPending}
                onPress={() => void doReopen()}
                testID="session-fees-reopen-confirm"
              />
            </View>
          }
        >
          <Notice tone="caution" message={words.reopenBody} testID="session-fees-reopen-body" />
          <FormField
            label={words.reasonLabel}
            value={reason}
            onChangeText={setReason}
            onBlur={() => setReasonTouched(true)}
            error={reasonTouched && reason.trim().length < 3 ? words.reasonRequired : undefined}
            maxLength={255}
            testID="session-fees-reopen-reason"
          />
          {error ? (
            <Notice
              tone="critical"
              message={toFriendlyError(error).message}
              testID="session-fees-reopen-error"
            />
          ) : null}
        </FormSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
});
