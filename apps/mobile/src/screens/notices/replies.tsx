import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import type { NoticeMessage, NoticeThreadRow } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { FormSheet } from "../../components/form-sheet";
import { SectionLabel } from "../../components/section-label";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { errorMessage } from "../../lib/errors";
import { newId } from "../../lib/new-id";
import { REPLY_MAX, noticeTime } from "../../lib/notices";
import { noticesCopy } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../theme/tokens";
import { useNoticeScope, useRefreshNotices } from "./use-notices";

const words = noticesCopy.detail;

/** A reply being typed. `key` stays the same however often Send is pressed, so it arrives once. */
export type Draft = { text: string; key: string; note?: string };
export type Drafts = Record<string, Draft>;
export type SetDraft = (id: string, draft: Draft | null) => void;

/** After a send: gone, or kept under a new id when an earlier press had already sent other words. */
export function afterSend(draft: Draft, messages: readonly NoticeMessage[] | undefined): Draft | null {
  const sent = draft.text.trim();
  if (!messages || messages.some((m) => m.mine && m.body === sent)) return null;
  return { text: draft.text, key: newId(), note: words.earlierSent };
}

/** Everyone who wrote back, those waiting first. */
export function Replies({
  noticeId,
  canAnswer,
  now,
  drafts,
  setDraft,
}: {
  noticeId: string;
  canAnswer: boolean;
  now: Date;
  drafts: Drafts;
  setDraft: SetDraft;
}) {
  const { scope } = useNoticeScope();
  const [open, setOpen] = useState<string | null>(null);
  const query = trpc.notice.threads.useQuery({ ...scope, noticeId }, { staleTime: 0 });

  if (query.isPending) {
    return (
      <View style={styles.stack}>
        <Skeleton height={76} />
        <Skeleton height={76} />
      </View>
    );
  }
  if (!query.data) return <ErrorCard cause={query.error} onRetry={() => void query.refetch()} />;
  if (query.data.length === 0) return <EmptyState icon="comments" title={words.noReplies.title} message={words.noReplies.body} testID="notice-no-replies" />;

  const waiting = query.data.filter((t) => t.needsAnswer);
  const done = query.data.filter((t) => !t.needsAnswer);
  const thread = query.data.find((t) => t.id === open);
  return (
    <View>
      {[
        { title: words.waiting, rows: waiting },
        { title: words.done, rows: done },
      ].map(({ title, rows }, group) =>
        rows.length ? (
          <View key={title}>
            <SectionLabel style={group === 0 || waiting.length === 0 ? styles.firstLabel : styles.label}>{title}</SectionLabel>
            <Card padless>
              {rows.map((t, i) => (
                <ThreadRow key={t.id} thread={t} now={now} first={i === 0} onPress={() => setOpen(t.id)} />
              ))}
            </Card>
          </View>
        ) : null,
      )}
      {thread ? (
        <ThreadSheet
          noticeId={noticeId}
          thread={thread}
          now={now}
          canAnswer={canAnswer}
          draft={drafts[thread.id] ?? null}
          setDraft={(d) => setDraft(thread.id, d)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

function ThreadRow({ thread, now, first, onPress }: { thread: NoticeThreadRow; now: Date; first: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, first ? null : styles.rule, pressed ? styles.pressed : null]}
      testID={`notice-thread-${thread.id}`}
    >
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={1}>
          {thread.name}
        </ThemedText>
        <ThemedText variant="body" numberOfLines={2} color={thread.needsAnswer ? colors.ink : colors.muted}>
          {thread.lastFromSchool ? `${words.school}: ${thread.lastBody}` : thread.lastBody}
        </ThemedText>
        <ThemedText variant="meta" numberOfLines={1}>
          {[thread.detail, noticeTime(thread.lastAt, now)].filter(Boolean).join(" · ")}
        </ThemedText>
      </View>
      <AppIcon name="chevronRight" size={18} color={colors.chevron} />
    </Pressable>
  );
}

function ThreadSheet({
  noticeId,
  thread,
  now,
  canAnswer,
  draft,
  setDraft,
  onClose,
}: {
  noticeId: string;
  thread: NoticeThreadRow;
  now: Date;
  canAnswer: boolean;
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
  onClose: () => void;
}) {
  const { scope } = useNoticeScope();
  const utils = trpc.useUtils();
  const refresh = useRefreshNotices();
  const answer = trpc.notice.answer.useMutation();
  const settle = trpc.notice.markAnswered.useMutation();
  const [busy, setBusy] = useState(false);
  // An approver who got the notice too can't answer their own reply as the school.
  const own = thread.messages.some((m) => m.mine && !m.fromSchool);
  const mayAnswer = canAnswer && !own;

  const send = async () => {
    if (!draft?.text.trim() || busy) return;
    setBusy(true);
    try {
      await answer.mutateAsync({ ...scope, threadId: thread.id, clientKey: draft.key, body: draft.text.trim() });
      const fresh = await utils.notice.threads.fetch({ ...scope, noticeId }, { staleTime: 0 }).catch(() => null);
      setDraft(afterSend(draft, fresh?.find((t) => t.id === thread.id)?.messages));
      void refresh();
    } catch {
      // Shown from the mutation; the words stay.
    } finally {
      setBusy(false);
    }
  };

  const failed = answer.error ?? settle.error;
  return (
    <FormSheet
      title={thread.name}
      onClose={onClose}
      openAtEnd
      testIDPrefix="notice-thread"
      footer={
        <View style={styles.footer}>
          {failed ? (
            <ThemedText variant="meta" color={colors.tone.critical.fg} accessibilityLiveRegion="polite" testID="notice-thread-error">
              {errorMessage(failed)}
            </ThemedText>
          ) : null}
          {mayAnswer ? <Composer placeholder={words.answerPlaceholder} draft={draft} setDraft={setDraft} busy={busy} onSend={() => void send()} /> : null}
          {thread.needsAnswer ? (
            <CapsuleButton
              title={words.noAnswer}
              variant="secondary"
              size="compact"
              loading={settle.isPending}
              disabled={busy}
              onPress={() =>
                settle.mutate(
                  { ...scope, threadId: thread.id },
                  {
                    onSuccess: () => {
                      void refresh();
                      onClose();
                    },
                  },
                )
              }
              style={styles.noAnswer}
              testID="notice-thread-settle"
            />
          ) : null}
        </View>
      }
    >
      {thread.detail ? <ThemedText variant="meta">{thread.detail}</ThemedText> : null}
      <Messages messages={thread.messages} now={now} schoolSide />
    </FormSheet>
  );
}

/** A private conversation. The reader's side sits on the right. */
export function Messages({ messages, now, schoolSide }: { messages: readonly NoticeMessage[]; now: Date; schoolSide: boolean }) {
  return (
    <View style={styles.messages}>
      {messages.map((m) => {
        const right = m.fromSchool === schoolSide;
        return (
          <View key={m.id} style={[styles.bubble, right ? styles.right : null]}>
            <ThemedText variant="body" selectable style={styles.words}>
              {m.body}
            </ThemedText>
            <ThemedText variant="meta">{`${m.mine ? words.you : m.authorName} · ${noticeTime(m.at, now)}`}</ThemedText>
          </View>
        );
      })}
    </View>
  );
}

export function Composer({
  placeholder,
  draft,
  setDraft,
  busy,
  onSend,
}: {
  placeholder: string;
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
  busy: boolean;
  onSend: () => void;
}) {
  const text = draft?.text ?? "";
  const ready = text.trim().length > 0 && !busy;
  return (
    <View style={styles.composer}>
      {draft?.note ? <ThemedText variant="meta">{draft.note}</ThemedText> : null}
      <View style={styles.composerRow}>
        <TextInput
          value={text}
          onChangeText={(next) => setDraft(next ? { text: next, key: draft?.key ?? newId() } : null)}
          editable={!busy}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          accessibilityLabel={placeholder}
          multiline
          numberOfLines={2}
          maxLength={REPLY_MAX}
          style={styles.input}
          testID="notice-reply-input"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.sendReply}
          accessibilityState={{ disabled: !ready, busy }}
          disabled={!ready}
          onPress={onSend}
          style={[styles.send, ready ? null : styles.sendOff]}
          testID="notice-reply-send"
        >
          <AppIcon name="send" size={20} color={colors.onAccent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0, gap: spacing.xxs },
  firstLabel: { marginTop: 0, marginBottom: spacing.sm },
  label: { marginTop: spacing.xl, marginBottom: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 72, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  footer: { gap: spacing.sm },
  noAnswer: { alignSelf: "center", minHeight: touch.min },
  messages: { gap: spacing.sm, marginTop: spacing.sm },
  bubble: {
    maxWidth: "86%",
    alignSelf: "flex-start",
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + spacing.xxs,
    borderRadius: radius.lg,
    borderBottomLeftRadius: spacing.xs,
    backgroundColor: colors.field,
  },
  right: { alignSelf: "flex-end", backgroundColor: colors.accentTint, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: spacing.xs },
  words: { lineHeight: 22 },
  composer: { gap: spacing.xs },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: touch.comfortable,
    maxHeight: 130,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.inputLine,
    backgroundColor: colors.input,
    color: colors.ink,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.callout,
  },
  send: {
    width: touch.comfortable,
    height: touch.comfortable,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.accent,
  },
  sendOff: { opacity: 0.4 },
});
