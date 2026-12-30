import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { NoticeAudience } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { errorMessage } from "../../lib/errors";
import { alertWaitsForMorning, noticeTime, reachLines, type SendKind } from "../../lib/notices";
import { noticesCopy } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { useNoticeScope } from "./use-notices";

const words = noticesCopy.review;

/** The last look: who gets it, how many of them have the app, and when. */
export function ReviewSheet({
  kind,
  audience,
  who,
  publishAt,
  waits,
  submitting,
  error,
  onSubmit,
  onClose,
}: {
  kind: SendKind;
  audience: NoticeAudience;
  who: string;
  /** Null goes at once. */
  publishAt: string | null;
  /** Someone else has to approve it before it goes. */
  waits: boolean;
  submitting: boolean;
  error: unknown;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const { scope } = useNoticeScope();
  const [now] = useState(() => new Date());
  // Counted afresh: families join all the time.
  const reach = trpc.notice.reach.useQuery({ ...scope, audience }, { staleTime: 0 });
  const said = reach.data ? reachLines(reach.data, audience) : null;
  // Approved who knows when, so a notice with no time of its own says nothing about night.
  const quiet = publishAt
    ? alertWaitsForMorning(new Date(publishAt)) && words.quietLater
    : !waits && alertWaitsForMorning(now) && words.quietNow;

  return (
    <FormSheet
      title={kind === "save" ? words.titleSave : words.title}
      onClose={() => {
        if (!submitting) onClose();
      }}
      testIDPrefix="notice-review"
      footer={
        <View style={styles.footer}>
          {error ? <Notice tone="critical" message={errorMessage(error)} testID="notice-review-error" /> : null}
          <CapsuleButton title={words.send[kind]} onPress={onSubmit} loading={submitting} style={styles.stretch} testID="notice-review-send" />
          <CapsuleButton title={words.back} variant="secondary" onPress={onClose} disabled={submitting} style={styles.stretch} testID="notice-review-back" />
        </View>
      }
    >
      <Line icon="students" title={who}>
        {said ? (
          <>
            {said.lines.map((line) => (
              <ThemedText key={line} variant="body">
                {line}
              </ThemedText>
            ))}
            {said.missing ? (
              <ThemedText variant="body" color={colors.tone.caution.fg}>
                {said.missing}
              </ThemedText>
            ) : null}
          </>
        ) : reach.isError ? (
          <ThemedText variant="body" color={colors.muted}>
            {noticesCopy.reach.failed}
          </ThemedText>
        ) : (
          <Skeleton width="80%" height={18} />
        )}
      </Line>
      <Line icon="clock" title={publishAt ? noticeTime(publishAt, now) : waits ? words.approvalNow : words.now}>
        {waits ? <ThemedText variant="body">{words.approval}</ThemedText> : null}
        {quiet ? (
          <ThemedText variant="body" color={colors.muted} testID="notice-review-quiet">
            {quiet}
          </ThemedText>
        ) : null}
      </Line>
    </FormSheet>
  );
}

function Line({ icon, title, children }: { icon: AppIconName; title: string; children: React.ReactNode }) {
  return (
    <View style={styles.line}>
      <AppIcon name={icon} size={22} color={colors.muted} />
      <View style={styles.text}>
        <ThemedText variant="name">{title}</ThemedText>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: spacing.sm },
  stretch: { alignSelf: "stretch" },
  line: { flexDirection: "row", gap: spacing.md, marginTop: spacing.lg },
  text: { flex: 1, minWidth: 0, gap: spacing.xs },
});
