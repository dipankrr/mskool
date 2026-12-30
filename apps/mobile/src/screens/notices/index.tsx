import { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { Href } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { NoticeRow, NoticeTag } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ChoiceSheet } from "../../components/choice-sheet";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { IconTile } from "../../components/icon-tile";
import { ListScreenFrame } from "../../components/list-screen-frame";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { StatusPill } from "../../components/status-pill";
import { ThemedText } from "../../components/themed-text";
import { useDebounced } from "../../hooks/use-debounced";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { TAGS, TAG_ICON, rowLine, viewsFor, type NoticeView } from "../../lib/notices";
import { noticesCopy as words } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../theme/tokens";
import { STATE_TONE } from "./state-tone";
import { NOTICES_KEY, useNoticeScope } from "./use-notices";


/** Every notice the caller may see, newest first, with the ones that need them a tap away. */
export function NoticesScreen() {
  const params = useLocalSearchParams<{ view?: string }>();
  const { has } = usePermissions();
  const { scope, ready } = useNoticeScope();
  const utils = trpc.useUtils();
  const mayRead = has("announcement:read");
  const mayWrite = has("announcement:create");
  const views = viewsFor({ write: mayWrite, approve: has("announcement:publish") });
  const [view, setView] = useState<NoticeView>(() => views.find((v) => v === params.view) ?? "all");
  const [tag, setTag] = useState<NoticeTag | null>(null);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => new Date());
  const viewsBar = useRef<ScrollView>(null);
  const term = useDebounced(search.trim(), 300);

  const counts = trpc.notice.counts.useQuery(scope, { enabled: ready && mayRead && views.length > 1 });
  const query = useInfiniteQuery({
    queryKey: [...NOTICES_KEY, scope.organizationId, scope.schoolId, view, tag, term],
    enabled: ready && mayRead,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      utils.client.notice.list.query({ ...scope, view, page: pageParam, ...(tag ? { tag } : {}), ...(term ? { q: term } : {}) }),
    getNextPageParam: (last, _all, page) => (last.hasMore ? page + 1 : undefined),
  });
  // Pages count from the top: a notice sent meanwhile pushes one onto the next page too.
  const rows = useMemo(() => [...new Map(query.data?.pages.flatMap((p) => p.rows).map((r) => [r.id, r])).values()], [query.data]);

  const refresh = () => {
    setNow(new Date());
    void query.refetch();
    void counts.refetch();
  };

  if (!mayRead) {
    return (
      <ScreenFrame title={words.title} backAccessibilityLabel={copy.common.back}>
        <EmptyState icon="lock" title={copy.errors.forbidden} />
      </ScreenFrame>
    );
  }

  const countOf = (v: NoticeView) => (v === "to_approve" ? counts.data?.toApprove : v === "need_answer" ? counts.data?.needAnswer : 0) ?? 0;
  const nothing = term || tag ? words.empty.found : words.empty[view];

  return (
    <>
      <ListScreenFrame
        title={words.title}
        backAccessibilityLabel={copy.common.back}
        testID="notices"
        data={rows}
        keyExtractor={(row) => row.id}
        extraData={now}
        renderItem={({ item, index }) => <Row row={item} now={now} first={index === 0} last={index === rows.length - 1} />}
        onRefresh={refresh}
        refreshing={query.isRefetching && !query.isFetchingNextPage}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) void query.fetchNextPage();
        }}
        footerVariant="floating"
        footer={
          mayWrite ? (
            <CapsuleButton
              title={words.write}
              icon="edit"
              onPress={() => router.push("/notices/write" as Href)}
              style={styles.stretch}
              testID="notices-write"
            />
          ) : undefined
        }
        header={
          <View style={styles.header}>
            <View style={styles.searchRow}>
              <View style={styles.search}>
                <AppIcon name="search" size={18} color={colors.muted} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder={words.search}
                  accessibilityLabel={words.search}
                  placeholderTextColor={colors.muted}
                  returnKeyType="search"
                  maxLength={80}
                  style={styles.searchInput}
                  testID="notices-search"
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={words.filterLabel(tag ? words.tags[tag] : null)}
                onPress={() => setPicking(true)}
                style={({ pressed }) => [styles.filter, pressed ? styles.pressed : null]}
                testID="notices-filter"
              >
                <AppIcon name="filter" size={20} color={colors.ink} />
              </Pressable>
            </View>
            {views.length > 1 ? (
              <ScrollView
                ref={viewsBar}
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.viewsScroll}
                contentContainerStyle={styles.views}
              >
                {views.map((v) => {
                  const on = v === view;
                  const n = countOf(v);
                  return (
                    <Pressable
                      key={v}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={n ? `${words.views[v]}, ${n}` : words.views[v]}
                      // Opened from Home on a later list, that chip starts off the screen.
                      onLayout={on ? (e) => viewsBar.current?.scrollTo({ x: e.nativeEvent.layout.x - spacing.xl, animated: false }) : undefined}
                      onPress={() => setView(v)}
                      style={[styles.view, on ? styles.viewOn : null]}
                      testID={`notices-view-${v}`}
                    >
                      <ThemedText variant="chip" color={on ? colors.onAccent : colors.ink}>
                        {words.views[v]}
                      </ThemedText>
                      {n ? (
                        <ThemedText variant="chip" color={on ? colors.onAccent : colors.tone.caution.fg}>
                          {n}
                        </ThemedText>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            {tag ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${words.tags[tag]}. ${words.clearFilter}`}
                onPress={() => setTag(null)}
                hitSlop={4}
                style={styles.chosen}
                testID="notices-filter-clear"
              >
                <AppIcon name={TAG_ICON[tag]} size={15} color={colors.accentDeep} />
                <ThemedText variant="chip" color={colors.accentDeep}>
                  {words.tags[tag]}
                </ThemedText>
                <AppIcon name="close" size={15} color={colors.accentDeep} />
              </Pressable>
            ) : null}
          </View>
        }
        empty={
          query.isPending ? (
            <View style={styles.stack}>
              <Skeleton height={104} />
              <Skeleton height={104} />
              <Skeleton height={104} />
            </View>
          ) : query.isError ? (
            <ErrorCard cause={query.error} onRetry={refresh} testID="notices-error" />
          ) : (
            <EmptyState icon="notice" title={nothing.title} message={nothing.body} testID="notices-empty" />
          )
        }
        listFooter={
          query.isFetchingNextPage ? (
            <Skeleton height={104} style={styles.next} />
          ) : query.isFetchNextPageError ? (
            <CapsuleButton title={words.loadMore} variant="secondary" size="compact" onPress={() => void query.fetchNextPage()} style={styles.more} />
          ) : null
        }
      />
      <ChoiceSheet
        visible={picking}
        title={words.filterTitle}
        options={[{ id: "", label: words.filterAll }, ...TAGS.map((t) => ({ id: t, label: words.tags[t] }))]}
        currentId={tag ?? ""}
        onSelect={(id) => {
          setTag(TAGS.find((t) => t === id) ?? null);
          setPicking(false);
        }}
        onDismiss={() => setPicking(false)}
        testIDPrefix="notices-tag"
      />
    </>
  );
}

function Row({ row, now, first, last }: { row: NoticeRow; now: Date; first: boolean; last: boolean }) {
  const tone = STATE_TONE[row.state];
  const waiting = row.replies?.needAnswer ?? 0;
  const line = rowLine(row, now);
  const gone = row.state === "taken_back";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[tone ? words.states[row.state] : null, words.tags[row.tag], row.title, line, waiting ? words.toAnswer(waiting) : null]
        .filter(Boolean)
        .join(", ")}
      onPress={() => router.push({ pathname: "/notices/[id]", params: { id: row.id } } as unknown as Href)}
      style={({ pressed }) => [
        styles.row,
        first ? styles.rowFirst : styles.rowRule,
        last ? styles.rowLast : null,
        pressed ? styles.pressed : null,
      ]}
      testID={`notice-${row.id}`}
    >
      <IconTile name={TAG_ICON[row.tag]} size={40} />
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={2} color={gone ? colors.muted : undefined}>
          {row.title}
        </ThemedText>
        <ThemedText variant="body" color={colors.muted} numberOfLines={1}>
          {row.excerpt}
        </ThemedText>
        <ThemedText variant="meta" numberOfLines={2}>
          {line}
        </ThemedText>
        {tone || waiting ? (
          <View style={styles.pills}>
            {tone ? <StatusPill label={words.states[row.state]} tone={tone} /> : null}
            {waiting ? <StatusPill label={words.toAnswer(waiting)} tone="caution" /> : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stretch: { alignSelf: "stretch" },
  header: { gap: spacing.md, marginBottom: spacing.md },
  searchRow: { flexDirection: "row", gap: spacing.sm },
  search: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: touch.comfortable,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.inputLine,
  },
  // The box around it is the field; a browser's own ring would draw a second one.
  searchInput: { outlineStyle: "solid", outlineWidth: 0, flex: 1, minWidth: 0, paddingVertical: spacing.sm, color: colors.ink, fontFamily: fontFamily.regular, fontSize: fontSize.callout },
  filter: {
    width: touch.comfortable,
    minHeight: touch.comfortable,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.inputLine,
  },
  // Edge to edge, so the last list is seen to run off the screen.
  viewsScroll: { marginHorizontal: -spacing.xl, flexGrow: 0 },
  views: { gap: spacing.sm, paddingHorizontal: spacing.xl },
  view: {
    minHeight: touch.min,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + spacing.xxs,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
  },
  viewOn: { backgroundColor: colors.accent },
  chosen: {
    alignSelf: "flex-start",
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + spacing.xxs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.accentTint,
  },
  stack: { gap: spacing.md },
  next: { marginTop: spacing.sm },
  more: { alignSelf: "center", marginTop: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
  },
  rowFirst: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  rowLast: { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  grow: { flex: 1, minWidth: 0, gap: spacing.xs },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.xs },
});
