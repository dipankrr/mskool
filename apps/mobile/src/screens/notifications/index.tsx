import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { Href } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import type { AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { IconTile } from "../../components/icon-tile";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { STAFF_INBOX_KEY } from "../../hooks/use-push";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { notificationsCopy as c } from "../../lib/notifications-copy";
import { isAppPath, relativeTime } from "../../lib/push-data";
import { queryClient } from "../../lib/query";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { StaffPushOff } from "./prompt";

type Page = inferRouterOutputs<AppRouter>["notifications"]["list"];
type Item = Page["items"][number];

const PAGE = 30;

const ICON: Record<string, AppIconName> = {
  attendance: "attendance",
  homework: "homework",
  fees: "fees",
  results: "reportCard",
  account: "person",
  school: "school",
  staff: "comments",
};

/** Mark rows read in the cached pages, so the dot goes at once. */
function markInCache(ids: Set<string> | "all") {
  const at = new Date().toISOString();
  queryClient.setQueryData<InfiniteData<Page>>(STAFF_INBOX_KEY, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              !item.readAt && (ids === "all" || ids.has(item.id)) ? { ...item, readAt: at } : item,
            ),
          })),
        }
      : data,
  );
}

/**
 * A staff member's own inbox: newest first, unread rows dotted. Tapping a row
 * marks it read and opens it; "Mark all read" clears the lot.
 */
export function StaffNotificationsScreen() {
  const utils = trpc.useUtils();
  const [now, setNow] = useState(() => new Date());

  const query = useInfiniteQuery({
    queryKey: STAFF_INBOX_KEY,
    initialPageParam: undefined as Page["next"] | undefined,
    queryFn: ({ pageParam }) =>
      utils.client.notifications.list.query({ limit: PAGE, ...(pageParam ? { before: pageParam } : {}) }),
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 0,
  });
  const unread = trpc.notifications.unreadCount.useQuery(undefined, { staleTime: 30_000 });

  const markRead = trpc.notifications.markRead.useMutation({
    onSettled: () => void utils.notifications.unreadCount.invalidate(),
  });
  const markAll = trpc.notifications.markAllRead.useMutation({
    onMutate: () => {
      markInCache("all");
      utils.notifications.unreadCount.setData(undefined, 0);
    },
    onError: () => {
      Alert.alert(c.title, c.markAllFailed);
      void query.refetch();
    },
    onSettled: () => void utils.notifications.unreadCount.invalidate(),
  });

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const anyUnread = (unread.data ?? 0) > 0 || items.some((i) => !i.readAt);

  const open = (item: Item) => {
    if (!item.readAt) {
      markInCache(new Set([item.id]));
      utils.notifications.unreadCount.setData(undefined, (n) => (n ? Math.max(0, n - 1) : n));
      markRead.mutate({ ids: [item.id] });
    }
    if (isAppPath(item.link)) router.push(item.link as Href);
  };

  return (
    <ScreenFrame
      title={c.title}
      backAccessibilityLabel={copy.common.back}
      action={
        anyUnread
          ? { label: c.markAllRead, onPress: () => markAll.mutate(), icon: "check", testID: "notifications-read-all" }
          : undefined
      }
      onRefresh={() => {
        setNow(new Date());
        void query.refetch();
        void unread.refetch();
      }}
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      onScroll={({ nativeEvent: e }) => {
        const nearEnd = e.layoutMeasurement.height + e.contentOffset.y >= e.contentSize.height - 400;
        if (nearEnd && query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) void query.fetchNextPage();
      }}
    >
      <StaffPushOff style={styles.off} />
      {query.isPending ? (
        <View style={styles.stack}>
          <Skeleton height={76} />
          <Skeleton height={76} />
          <Skeleton height={76} />
        </View>
      ) : query.isError && !query.data ? (
        <ErrorCard cause={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title={c.emptyTitle} message={c.emptyBody} testID="notifications-empty" />
      ) : (
        <>
          <Card padless>
            {items.map((item, i) => {
              const isUnread = !item.readAt;
              const tappable = isUnread || isAppPath(item.link);
              const when = c.ago(relativeTime(item.updatedAt, now));
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole={tappable ? "button" : undefined}
                  accessibilityLabel={[isUnread ? c.unread : null, item.title, item.body, when].filter(Boolean).join(", ")}
                  disabled={!tappable}
                  onPress={() => open(item)}
                  style={({ pressed }) => [styles.row, i > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
                  testID={`notification-${item.id}`}
                >
                  <IconTile name={ICON[item.category] ?? "bell"} tone={isUnread ? "accent" : "neutral"} />
                  <View style={styles.grow}>
                    <ThemedText variant={isUnread ? "name" : "body"} numberOfLines={2}>
                      {item.title}
                    </ThemedText>
                    {item.body ? (
                      <ThemedText variant="meta" numberOfLines={3}>
                        {item.body}
                      </ThemedText>
                    ) : null}
                    <ThemedText variant="meta" style={styles.when}>
                      {when}
                    </ThemedText>
                  </View>
                  {isUnread ? <View style={styles.dot} /> : null}
                </Pressable>
              );
            })}
          </Card>
          {query.isFetchingNextPage ? <Skeleton height={76} style={styles.nextPage} /> : null}
          {query.isFetchNextPageError ? (
            <CapsuleButton
              title={c.loadMore}
              variant="secondary"
              size="compact"
              onPress={() => void query.fetchNextPage()}
              style={styles.more}
              testID="notifications-more"
            />
          ) : null}
        </>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  off: { marginBottom: spacing.md },
  stack: { gap: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    minHeight: 68,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { opacity: 0.85 },
  grow: { flex: 1, gap: spacing.xxs },
  when: { marginTop: spacing.xxs },
  dot: { width: 10, height: 10, borderRadius: radius.full, backgroundColor: colors.accent, marginTop: 6 },
  more: { alignSelf: "center", marginTop: spacing.lg },
  nextPage: { marginTop: spacing.md },
});
