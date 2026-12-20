import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { Href } from "expo-router";
import Animated from "react-native-reanimated";
import { useTranslation } from "react-i18next";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { AppIcon } from "../../../components/app-icon";
import type { AppIconName } from "../../../components/app-icon";
import { FAMILY_INBOX_KEY } from "../../../hooks/use-push";
import { isAppPath, relativeTime } from "../../../lib/push-data";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { useFormat } from "../../i18n/format";
import { Enter, usePress } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FButton, FEmptyState, FErrorState, FHeader, FScreen, FSkeleton, FText } from "../../ui";
import { FamilyPushOff } from "./prompt";

type Page = inferRouterOutputs<AppRouter>["portalNotifications"]["list"];
type Item = Page["items"][number];
type Category = keyof ReturnType<typeof useFamilyTheme>["components"]["inbox"]["category"];

const PAGE = 30;

const ICON: Record<Category, AppIconName> = {
  attendance: "attendance",
  homework: "homework",
  fees: "fees",
  results: "reportCard",
  account: "person",
  school: "school",
  staff: "comments",
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * The family inbox: newest first, one row per child and kind and day. Rows
 * that came since the last visit are lifted; opening the inbox clears the
 * bell (the server's "seen up to" moves to now once the first page is in).
 */
export function FamilyNotifications() {
  const { t } = useTranslation("notifications");
  const { t: common } = useTranslation();
  const theme = useFamilyTheme();
  const utils = trpc.useUtils();
  const { children, child, select } = useFamilyChild();
  const [now, setNow] = useState(() => new Date());

  const query = useInfiniteQuery({
    queryKey: FAMILY_INBOX_KEY,
    initialPageParam: undefined as Page["next"] | undefined,
    queryFn: ({ pageParam }) =>
      utils.client.portalNotifications.list.query({ limit: PAGE, ...(pageParam ? { before: pageParam } : {}) }),
    getNextPageParam: (last) => last.next ?? undefined,
    // Always fresh on open, and nothing kept after leaving: a cached first
    // page carries the last visit's "seen up to", which would light old rows as new.
    staleTime: 0,
    gcTime: 0,
  });

  // "New" is judged against the seen time from when this screen opened, not the one markSeen just moved.
  const [seenAtOnOpen, setSeenAtOnOpen] = useState<string | null | undefined>(undefined);
  const first = query.data?.pages[0];
  if (first && seenAtOnOpen === undefined) setSeenAtOnOpen(first.seenAt);

  const markSeen = trpc.portalNotifications.markSeen.useMutation({
    onSuccess: () => utils.portalNotifications.unseenCount.setData(undefined, 0),
  });
  const { mutate: mark } = markSeen;
  // Once the first page is in, and again when a push brings a newer row while this is open.
  const topKey = first ? (first.items[0] ? `${first.items[0].id}:${first.items[0].updatedAt}` : "empty") : null;
  useEffect(() => {
    if (topKey) mark();
  }, [topKey, mark]);

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const many = children.length > 1;

  const open = (item: Item) => {
    if (!isAppPath(item.link)) return;
    if (item.studentId && child?.studentId !== item.studentId) select(item.studentId);
    router.push(item.link as Href);
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace("/family/home"));
  const header = <FHeader title={t("title")} onBack={back} backLabel={t("back")} />;

  if (query.isError && !query.data) {
    return (
      <FScreen header={header}>
        <FErrorState onRetry={() => void query.refetch()} />
      </FScreen>
    );
  }

  return (
    <FScreen
      testID="family-notifications"
      header={header}
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      onRefresh={() => {
        setNow(new Date());
        void query.refetch();
      }}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) void query.fetchNextPage();
      }}
    >
      <FamilyPushOff />
      {query.isPending ? (
        <View style={{ gap: theme.components.row.stackGap }}>
          <FSkeleton height={84} radius="lg" />
          <FSkeleton height={84} radius="lg" />
          <FSkeleton height={84} radius="lg" />
        </View>
      ) : items.length === 0 ? (
        <FEmptyState testID="notifications-empty" title={t("empty.title")} body={t("empty.body")} />
      ) : (
        <View style={{ gap: theme.components.row.stackGap }}>
          {items.map((item, index) => (
            <Enter key={item.id} index={index}>
              <Row
                item={item}
                now={now}
                isNew={isNewer(item.updatedAt, seenAtOnOpen ?? null)}
                childName={many ? item.firstName : null}
                onPress={isAppPath(item.link) ? () => open(item) : undefined}
              />
            </Enter>
          ))}
          {query.isFetchingNextPage ? <FSkeleton height={84} radius="lg" /> : null}
          {query.isFetchNextPageError ? (
            <View style={[styles.more, { gap: theme.space.sm }]}>
              <FText variant="meta" color="muted" align="center">
                {t("moreFailed")}
              </FText>
              <FButton label={common("retry")} size="sm" variant="secondary" onPress={() => void query.fetchNextPage()} />
            </View>
          ) : null}
        </View>
      )}
    </FScreen>
  );
}

function isNewer(updatedAt: string, seenAt: string | null): boolean {
  if (!seenAt) return true;
  return new Date(updatedAt).getTime() > new Date(seenAt).getTime();
}

function useAgo() {
  const { t } = useTranslation("notifications");
  const format = useFormat();
  return (iso: string, now: Date) => {
    const r = relativeTime(iso, now);
    switch (r.kind) {
      case "now":
        return t("time.now");
      case "minutes":
        return t("time.minutes", { count: r.count });
      case "hours":
        return t("time.hours", { count: r.count });
      case "yesterday":
        return t("time.yesterday");
      case "date":
        return format.date(r.day);
    }
  };
}

function Row({
  item,
  now,
  isNew,
  childName,
  onPress,
}: {
  item: Item;
  now: Date;
  isNew: boolean;
  childName: string | null;
  onPress?: () => void;
}) {
  const { t } = useTranslation("notifications");
  const theme = useFamilyTheme();
  const ago = useAgo();
  const r = theme.components.row;
  const k = theme.components.inbox;
  const category = (item.category in k.category ? item.category : "school") as Category;
  const look = k.category[category];
  const press = usePress(0.985);
  const [pressed, setPressed] = useState(false);
  const when = ago(item.updatedAt, now);
  const meta = childName ? t("withChild", { name: childName, time: when }) : when;

  return (
    <AnimatedPressable
      testID={`notification-${item.id}`}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[isNew ? t("newA11y", { title: item.title }) : item.title, item.body, meta].join(", ")}
      disabled={!onPress}
      onPress={onPress}
      onPressIn={() => {
        setPressed(true);
        press.onPressIn();
      }}
      onPressOut={() => {
        setPressed(false);
        press.onPressOut();
      }}
      style={[
        styles.row,
        {
          gap: r.gap,
          borderRadius: r.radius,
          paddingHorizontal: r.paddingX,
          paddingVertical: r.paddingY,
          borderWidth: r.border.width,
          backgroundColor: pressed ? r.pressedBg : isNew ? k.fresh.bg : r.bg,
          borderColor: isNew ? k.fresh.border : r.border.color,
        },
        press.style,
      ]}
    >
      <View
        style={[
          styles.center,
          { width: k.mark, height: k.mark, borderRadius: k.mark / 2, backgroundColor: look.bg },
        ]}
      >
        <AppIcon name={ICON[category]} size={20} color={look.fg} />
      </View>
      <View style={styles.text}>
        <View style={[styles.titleLine, { gap: theme.space.sm }]}>
          <FText variant="label" numberOfLines={2} style={styles.grow}>
            {item.title}
          </FText>
          {isNew ? (
            <View style={[styles.dot, { width: k.dot, height: k.dot, borderRadius: k.dot / 2, backgroundColor: k.fresh.dot }]} />
          ) : null}
        </View>
        {item.body ? (
          <FText variant="meta" color="inkSoft" numberOfLines={3}>
            {item.body}
          </FText>
        ) : null}
        <FText variant="meta" color="muted" numberOfLines={1}>
          {meta}
        </FText>
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start" },
  center: { alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
  titleLine: { flexDirection: "row", alignItems: "flex-start" },
  grow: { flex: 1 },
  dot: { marginTop: 7 },
  more: { alignItems: "center", paddingVertical: 12 },
});
