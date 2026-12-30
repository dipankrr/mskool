import { StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { copy } from "../../lib/copy";
import { sectionLabel } from "../../lib/homework";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { Composer, MessageList, useMessages } from "./messages";

const text = copy.homework.comments;

/**
 * One child's private messages on one homework. Opened from Questions, from
 * the child's work, and from the "asked a question" notification, which knows
 * only the ids: the name and class then come from the thread list.
 */
export function HomeworkThreadScreen() {
  const params = useLocalSearchParams<{ id: string; studentAssignmentId: string; name?: string; sectionId?: string }>();
  const { id, studentAssignmentId } = params;
  const { organizationId } = useActiveContext();
  const input = { organizationId: organizationId ?? "", id };
  const enabled = Boolean(organizationId && id);

  const hw = trpc.homework.byId.useQuery(input, { enabled });
  const threads = trpc.homework.comments.threads.useQuery(input, { enabled });
  const thread = threads.data?.threads.find((t) => t.studentAssignmentId === studentAssignmentId);
  const sectionId = thread?.sectionId ?? params.sectionId;
  const section = hw.data?.sections.find((s) => s.sectionId === sectionId);
  // A private answer goes out as that child's own class.
  const pair = hw.data?.can.commentSectionId && section?.canCheck ? { sectionId: section.sectionId, subjectId: hw.data.subjectId } : null;
  const messages = useMessages(id, studentAssignmentId, pair);
  const name = thread?.name ?? params.name ?? "";

  return (
    <ScreenFrame
      title={name}
      meta={[section ? sectionLabel(section.className, section.sectionName) : null, hw.data?.title].filter(Boolean).join(" · ") || undefined}
      compactTitle
      backAccessibilityLabel={copy.common.back}
      onRefresh={() => void messages.list.refetch()}
      refreshing={messages.list.isRefetching}
      footer={
        pair ? (
          <Composer
            placeholder={name ? text.threadPlaceholder(name.split(" ")[0]!) : text.send}
            sending={messages.post.isPending}
            error={messages.post.error}
            onSend={(body, done) => messages.post.mutate({ ...messages.input, ...pair, body }, { onSuccess: done })}
          />
        ) : undefined
      }
    >
      <ThemedText variant="meta" style={styles.note}>
        {text.privateNote}
      </ThemedText>
      {messages.list.isPending ? (
        <View style={styles.stack}>
          <Skeleton height={64} />
          <Skeleton height={64} />
        </View>
      ) : messages.list.isError ? (
        <ErrorCard cause={messages.list.error} onRetry={() => void messages.list.refetch()} />
      ) : messages.list.data.length === 0 ? (
        <EmptyState icon="comments" title={text.privateEmptyTitle} message={text.threadEmpty} />
      ) : (
        <MessageList messages={messages.list.data} onRemove={pair ? messages.askRemove : undefined} />
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  note: { marginTop: spacing.sm },
  stack: { gap: spacing.sm, marginTop: spacing.md },
});
