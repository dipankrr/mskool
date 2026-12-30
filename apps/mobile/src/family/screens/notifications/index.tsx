import { useEffect, useMemo, useState } from "react";
import { router } from "expo-router";
import type { Href } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { FAMILY_INBOX_KEY } from "../../../hooks/use-push";
import { isAppPath } from "../../../lib/push-data";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { FamilyPushOff } from "./prompt";
import { NotificationsView } from "./view";
import type { InboxItem } from "./view";

type Page = inferRouterOutputs<AppRouter>["portalNotifications"]["list"];

const PAGE = 30;

/**
 * The family inbox: newest first, one row per child and kind and day.
 * Opening it clears the bell (the server's "seen up to" moves to now once
 * the first page is in); what came since the last visit stays marked new.
 */
export function FamilyNotifications() {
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

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? null, [query.data]);
  const faces = useMemo(
    () => (children.length > 1 ? new Map(children.map((c) => [c.studentId, { name: c.name, photo: c.photo?.thumbUrl ?? c.photo?.url ?? null }])) : null),
    [children],
  );

  const open = (item: InboxItem) => {
    if (!isAppPath(item.link)) return;
    if (item.studentId && child?.studentId !== item.studentId) select(item.studentId);
    router.push(item.link as Href);
  };

  return (
    <NotificationsView
      items={items}
      first={first ? { items: first.items, more: first.next != null } : undefined}
      seenAt={seenAtOnOpen ?? null}
      now={now}
      faces={faces}
      notice={<FamilyPushOff />}
      onNotices={() => router.push("/family/notices" as Href)}
      failed={query.isError && !query.data ? { cause: query.error } : null}
      more={query.isFetchNextPageError ? "failed" : query.isFetchingNextPage ? "loading" : null}
      onMore={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
      }}
      onOpen={open}
      onRetry={() => void query.refetch()}
      onRefresh={() => {
        setNow(new Date());
        void query.refetch();
      }}
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/family/home"))}
    />
  );
}
