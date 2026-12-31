import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import type { Href } from "expo-router";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useReducedMotion } from "react-native-reanimated";

import { useConnection } from "../../../lib/connection";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { useFormat } from "../../i18n/format";
import { isoOf } from "../../lib/days";
import { EMPTY_BOARD, useNoticeVisits } from "../../lib/notice-visits";
import { arrange, inOrder, isFresh, rowsOf } from "../../lib/notices";
import type { NoticeRow, NoticeTag } from "../../lib/notices";
import { useNow } from "../../lib/use-now";
import { useFamilyTheme } from "../../theme";
import { FBoxLabel, FSkeleton, FSkyButton, FSkyError, FSkyHead, FSkyScreen, FText } from "../../ui";
import { Offline } from "../homework/shared";
import { useHomeworkWords } from "../homework/use-words";
import { Board, EmptyBoard, LoadingBoard, Papers } from "./board";
import type { Lifted } from "./board";
import { Lift } from "./lift";
import { MonthRows, TagChoice, WhoseNotices } from "./parts";
import type { Who } from "./parts";

/** Under it, every list of notices is kept: `[..., studentId, tag]`. */
export const NOTICES_KEY = ["portal-notices"] as const;

export const backTo = (path: "/family/home" | "/family/notices") => (router.canGoBack() ? router.back() : router.replace(path as Href));

/** All notices for the child: the newest on a board, the older ones listed under it. */
export function FamilyNotices() {
  const { child, children, query } = useFamilyChild();
  const who: Who | null = child && children.length > 1 ? { name: child.name, firstName: child.firstName, photo: child.photo?.thumbUrl ?? child.photo?.url ?? null } : null;
  // Another child is another board: nothing is carried over.
  return <NoticeBoard key={child?.studentId ?? ""} studentId={child?.studentId ?? ""} who={who} childError={!child && query.isError ? { cause: query.error, retry: () => void query.refetch() } : null} />;
}

function NoticeBoard({ studentId, who, childError }: { studentId: string; who: Who | null; childError: { cause: unknown; retry: () => void } | null }) {
  const { t } = useTranslation("notices");
  const { t: tc } = useTranslation();
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const utils = trpc.useUtils();
  const reduced = useReducedMotion();
  const now = useNow();
  const { day, when } = useHomeworkWords(now);
  const [tag, setTag] = useState<NoticeTag | null>(null);
  const [pulled, setPulled] = useState(false);

  const connected = useConnection() === "ok";
  const list = useInfiniteQuery({
    queryKey: [...NOTICES_KEY, studentId, tag],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => utils.client.portalNotice.list.query({ studentId, page: pageParam, ...(tag ? { tag } : {}) }),
    getNextPageParam: (last, _all, page) => (last.hasMore ? page + 1 : undefined),
    // The board stays up while another kind loads.
    placeholderData: keepPreviousData,
    enabled: studentId.length > 0,
    staleTime: 0,
  });
  const { data } = list;
  const rows = useMemo(() => (data ? rowsOf(data.pages) : null), [data]);
  const tags = inOrder(data?.pages[0]?.tags ?? []);
  // The last notice of this kind was taken back.
  if (tag && data && !list.isPlaceholderData && !tags.includes(tag)) setTag(null);

  const { visits, markBoard } = useNoticeVisits(studentId);
  // "New" is judged against the visit before this one, which marking this one overwrites.
  const [before, setBefore] = useState<string | null>(null);
  const newest = rows && !tag && !list.isPlaceholderData ? (rows[0]?.at ?? EMPTY_BOARD) : null;
  if (before === null && visits && newest) setBefore(visits.seen ?? newest);
  useEffect(() => {
    if (before !== null && newest) markBoard(newest);
  }, [before, newest, markBoard]);

  // ---- Opening: the paper lifts off first, then its page is put in the same place

  const screen = useRef<View>(null);
  const [lift, setLift] = useState<Lifted | null>(null);
  const go = (id: string, lifted: boolean) => router.push(`/family/notice/${id}${lifted ? "?lift=1" : ""}` as Href);
  const read = (id: string) => void utils.portalNotice.get.prefetch({ studentId, noticeId: id });
  const openRow = (row: NoticeRow) => {
    read(row.id);
    go(row.id, false);
  };
  const openPaper = (paper: Lifted) => {
    if (lift) return;
    if (reduced || !screen.current || paper.from.width === 0) return openRow(paper.row);
    read(paper.row.id);
    screen.current.measureInWindow((x, y) => setLift({ ...paper, from: { ...paper.from, x: paper.from.x - x, y: paper.from.y - y } }));
  };
  useFocusEffect(
    useCallback(
      () => () => {
        // The new page is over it by then.
        setTimeout(() => setLift(null), 250);
      },
      [],
    ),
  );

  const dayOf = (at: string) => day(isoOf(new Date(at)));
  const { board, months } = arrange(rows ?? []);
  const ready = rows !== null && before !== null;
  const thisYear = isoOf(now).slice(0, 4);
  return (
    <View ref={screen} collapsable={false} style={styles.fill}>
      <FSkyScreen
        testID="family-notices"
        hue="blue"
        onRefresh={() => {
          setPulled(true);
          void list.refetch().finally(() => setPulled(false));
        }}
        refreshing={pulled}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError) void list.fetchNextPage();
        }}
        top={
          <View style={styles.top}>
            <FSkyHead testID="notices-back" title={t("title")} onBack={() => backTo("/family/home")} end={who ? <WhoseNotices who={who} /> : null} />
            {!connected || list.isRefetchError ? <Offline /> : null}
            {tags.length > 1 ? <TagChoice tags={tags} tag={tag} onTag={setTag} /> : null}
          </View>
        }
      >
        {childError ? (
          <FSkyError cause={childError.cause} onRetry={childError.retry} />
        ) : list.isError && !data ? (
          <FSkyError cause={list.error} onRetry={() => void list.refetch()} />
        ) : !ready ? (
          <LoadingBoard />
        ) : rows.length === 0 ? (
          <EmptyBoard />
        ) : (
          <View style={list.isPlaceholderData ? styles.changing : null}>
            <Board testID="notices-board">
              <Papers rows={board} day={dayOf} drops={(row) => isFresh(row.at, before)} lifted={lift?.row.id ?? null} onOpen={openPaper} />
            </Board>
            {months.map(({ month, rows: older }) => (
              <View key={month}>
                <FBoxLabel title={format.month(month, month.startsWith(thisYear) ? "long" : "longWithYear")} />
                <MonthRows rows={older} onOpen={openRow} />
              </View>
            ))}
          </View>
        )}
        {list.isFetchingNextPage ? <FSkeleton onSky height={84} radius="xl" style={styles.more} /> : null}
        {list.isFetchNextPageError ? (
          <View style={[styles.more, styles.failed]}>
            <FText variant="skyNote" tint={sky.soft} align="center">
              {t("moreFailed")}
            </FText>
            <FSkyButton look="soft" fit label={tc("retry")} onPress={() => void list.fetchNextPage()} />
          </View>
        ) : null}
      </FSkyScreen>
      {lift ? <Lift key={lift.row.id} paper={lift} who={who} day={dayOf(lift.row.at)} when={when(lift.row.at)} onDone={() => go(lift.row.id, true)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { paddingBottom: 14 },
  changing: { opacity: 0.6 },
  more: { marginTop: 14 },
  failed: { alignItems: "center", gap: 10 },
});
