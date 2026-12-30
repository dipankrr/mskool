import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { Href } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { Avatar } from "../../components/avatar";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { SegmentBar } from "../../components/segment-bar";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { copy } from "../../lib/copy";
import { sectionLabel } from "../../lib/homework";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { Composer, MessageList, NewTag, useMessages } from "./messages";

const text = copy.homework.comments;
type Tab = "class" | "private";

/**
 * Questions on one homework, in two parts: what the class asked where everyone
 * reads the answer, and each child's private messages (ADR-064, ADR-129).
 */
export function HomeworkCommentsScreen() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { organizationId } = useActiveContext();
  const input = { organizationId: organizationId ?? "", id };
  const enabled = Boolean(organizationId && id);

  const hw = trpc.homework.byId.useQuery(input, { enabled });
  const threads = trpc.homework.comments.threads.useQuery(input, { enabled, staleTime: 0 });
  const answerAs = hw.data?.can.commentSectionId ?? null;
  const pair = hw.data && answerAs ? { sectionId: answerAs, subjectId: hw.data.subjectId } : null;
  const board = useMessages(id, null, pair);

  const [picked, setPicked] = useState<Tab | null>(tab === "private" || tab === "class" ? tab : null);
  const list = threads.data?.threads ?? [];
  const privateNew = list.reduce((n, t) => n + (t.newCount > 0 ? 1 : 0), 0);
  // Opens where the new messages are, when only one side has them.
  const shown: Tab = picked ?? (privateNew > 0 && threads.data?.boardNewCount === 0 ? "private" : "class");

  return (
    <ScreenFrame
      title={text.title}
      meta={hw.data?.title}
      backAccessibilityLabel={copy.common.back}
      onRefresh={() => {
        void board.list.refetch();
        void threads.refetch();
      }}
      refreshing={board.list.isRefetching || threads.isRefetching}
      footer={
        shown === "class" && pair ? (
          <Composer
            placeholder={text.placeholder}
            sending={board.post.isPending}
            error={board.post.error}
            onSend={(body, done) => board.post.mutate({ ...board.input, ...pair, body }, { onSuccess: done })}
          />
        ) : undefined
      }
    >
      <View style={styles.tabs}>
        <SegmentBar<Tab>
          label={text.title}
          value={shown}
          options={[
            { value: "class", label: text.tabClass, testID: "hw-comments-class" },
            { value: "private", label: text.tabPrivate(list.length), testID: "hw-comments-private" },
          ]}
          onChange={setPicked}
        />
        <ThemedText variant="meta">{shown === "class" ? text.classNote : text.privateListNote}</ThemedText>
      </View>

      {shown === "class" ? (
        board.list.isPending ? (
          <Loading />
        ) : board.list.isError ? (
          <ErrorCard cause={board.list.error} onRetry={() => void board.list.refetch()} />
        ) : board.list.data.length === 0 ? (
          <EmptyState icon="comments" title={text.emptyTitle} message={text.empty} />
        ) : (
          <MessageList messages={board.list.data} onRemove={pair ? board.askRemove : undefined} />
        )
      ) : threads.isPending ? (
        <Loading />
      ) : threads.isError ? (
        <ErrorCard cause={threads.error} onRetry={() => void threads.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState icon="comments" title={text.privateEmptyTitle} message={text.privateEmpty} />
      ) : (
        <Card padless>
          {list.map((t, i) => (
            <Pressable
              key={t.studentAssignmentId}
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/homework/thread",
                  params: { id, studentAssignmentId: t.studentAssignmentId },
                } as unknown as Href)
              }
              style={({ pressed }) => [styles.row, i > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
              testID={`hw-thread-${t.studentAssignmentId}`}
            >
              <Avatar name={t.name} />
              <View style={styles.grow}>
                <ThemedText variant="name" numberOfLines={1}>
                  {`${t.name} · ${sectionLabel(t.className, t.sectionName)}`}
                </ThemedText>
                <ThemedText variant="meta" numberOfLines={1}>
                  {t.lastFromStaff ? text.youSaid(t.lastBody) : t.lastBody}
                </ThemedText>
              </View>
              {t.newCount ? <NewTag label={text.newCount(t.newCount)} /> : null}
              <AppIcon name="chevronRight" size={18} color={colors.chevron} />
            </Pressable>
          ))}
        </Card>
      )}
    </ScreenFrame>
  );
}

function Loading() {
  return (
    <View style={styles.stack}>
      <Skeleton height={64} />
      <Skeleton height={64} />
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm },
  stack: { gap: spacing.sm, marginTop: spacing.md },
  grow: { flex: 1, gap: spacing.xxs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 68, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { opacity: 0.85 },
});
