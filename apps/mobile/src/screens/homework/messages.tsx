import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { Avatar } from "../../components/avatar";
import { CapsuleButton } from "../../components/capsule-button";
import { Notice } from "../../components/notice";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { formatDue } from "../../lib/homework";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";

const text = copy.homework.comments;

export type Message = inferRouterOutputs<AppRouter>["homework"]["comments"]["list"][number];
/** The class the teacher answers as; null = they may read but not write. */
export type AnswerPair = { sectionId: string; subjectId: string } | null;

/** Reads, posts and removes messages: the class board, or one child's private thread. */
export function useMessages(homeworkId: string, studentAssignmentId: string | null, pair: AnswerPair) {
  const { organizationId } = useActiveContext();
  const utils = trpc.useUtils();
  const input = {
    organizationId: organizationId ?? "",
    id: homeworkId,
    ...(studentAssignmentId ? { studentAssignmentId } : {}),
  };
  // Always read fresh: opening the messages is what marks them as seen.
  const list = trpc.homework.comments.list.useQuery(input, { enabled: Boolean(organizationId && homeworkId), staleTime: 0 });
  const refreshCounts = () => {
    void utils.homework.byId.invalidate();
    void utils.homework.home.invalidate();
    void utils.homework.comments.threads.invalidate();
  };
  const post = trpc.homework.comments.post.useMutation({
    onSuccess: (rows) => {
      utils.homework.comments.list.setData(input, rows);
      refreshCounts();
    },
  });
  const remove = trpc.homework.comments.delete.useMutation({
    onSuccess: () => {
      void list.refetch();
      refreshCounts();
    },
  });
  const askRemove = (commentId: string) => {
    if (!pair) return;
    Alert.alert(text.removeTitle, undefined, [
      { text: copy.common.cancel, style: "cancel" },
      {
        text: text.remove,
        style: "destructive",
        onPress: () => remove.mutate({ organizationId: organizationId ?? "", id: commentId, ...pair }),
      },
    ]);
  };
  return { list, post, remove, input, askRemove };
}

/** The messages, oldest first. Hold one to remove it. */
export function MessageList({ messages, onRemove }: { messages: Message[]; onRemove?: (id: string) => void }) {
  return (
    <View style={styles.stack}>
      {messages.map((c) => (
        <Pressable
          key={c.id}
          onLongPress={onRemove ? () => onRemove(c.id) : undefined}
          accessibilityActions={onRemove ? [{ name: "longpress", label: text.remove }] : undefined}
          onAccessibilityAction={onRemove ? () => onRemove(c.id) : undefined}
          style={[styles.message, c.fromStaff ? styles.fromStaff : null]}
          testID={`hw-message-${c.id}`}
        >
          <Avatar name={c.authorName} />
          <View style={styles.grow}>
            <View style={styles.head}>
              <ThemedText variant="bodyStrong" numberOfLines={1} style={styles.grow}>
                {c.childName && !c.authorName.includes(c.childName) ? text.parentOf(c.authorName, c.childName) : c.authorName}
              </ThemedText>
              {c.fromStaff ? (
                <ThemedText variant="caption" color={colors.accentDeep}>
                  {text.teacher}
                </ThemedText>
              ) : c.isNew ? (
                <NewTag label={text.new} />
              ) : null}
            </View>
            <ThemedText variant="body" selectable>
              {c.body}
            </ThemedText>
            <ThemedText variant="caption">{formatDue(c.createdAt)}</ThemedText>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function NewTag({ label }: { label: string }) {
  return (
    <View style={styles.tag}>
      <ThemedText variant="caption" color={colors.tone.caution.fg}>
        {label}
      </ThemedText>
    </View>
  );
}

/** The answer box under the messages. What was typed stays until the server has it. */
export function Composer({
  placeholder,
  sending,
  error,
  onSend,
}: {
  placeholder: string;
  sending: boolean;
  error: unknown;
  onSend: (body: string, done: () => void) => void;
}) {
  const [body, setBody] = useState("");
  return (
    <View style={styles.footer}>
      {error ? <Notice tone="critical" message={toFriendlyError(error).message} /> : null}
      <View style={styles.composer}>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          accessibilityLabel={placeholder}
          multiline
          maxLength={2000}
          style={styles.input}
          testID="hw-comment-input"
        />
        <CapsuleButton
          title={text.send}
          size="compact"
          onPress={() => onSend(body.trim(), () => setBody(""))}
          disabled={!body.trim() || sending}
          loading={sending}
          testID="hw-comment-send"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm, marginTop: spacing.md },
  grow: { flex: 1, gap: spacing.xxs },
  footer: { gap: spacing.sm },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.inputLine,
    color: colors.ink,
    fontFamily: fontFamily.regular,
  },
  message: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
  },
  fromStaff: { backgroundColor: colors.accentTint, borderColor: colors.accentTint },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  tag: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.tone.caution.bg },
});
