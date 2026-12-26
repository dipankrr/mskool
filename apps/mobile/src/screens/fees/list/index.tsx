import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { keepPreviousData } from "@tanstack/react-query";

import { CapsuleButton } from "../../../components/capsule-button";
import { EmptyState } from "../../../components/empty-state";
import { ErrorCard } from "../../../components/error-card";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { useActiveContext, useBranchMeta } from "../../../hooks/use-active-context";
import { useParentMessages } from "../../../hooks/use-parent-messages";
import { usePermissions } from "../../../hooks/use-permissions";
import { useSessionOpen } from "../../../hooks/use-session-open";
import { copy } from "../../../lib/copy";
import { feesListCopy as words } from "../../../lib/fees-list-copy";
import { formatMoney, isPositiveMoney } from "../../../lib/money";
import { trpc } from "../../../lib/trpc";
import { Alert } from "../../../lib/alert";
import { openWhatsapp, whatsappCopy } from "../../../lib/whatsapp";
import { colors } from "../../../theme/brand-admin";
import { radius, spacing } from "../../../theme/tokens";
import { AnchoredMenu, ClassGrid, MenuRow, useAnchoredMenu } from "../../students/list/menu";
import { classWord } from "../../students/roster-logic";
import { YearMatrix } from "../year-matrix";
import {
  CountLine,
  PickerButton,
  SearchField,
  ShowChips,
  TitleRow,
  type ListView,
} from "./header";
import {
  chooseClass,
  chooseShow,
  classLabel,
  everyone,
  inChunks,
  isFiltered,
  knownPlace,
  opensCollect,
  readParams,
  sectionLabel,
  SORTS,
  uniqueStudents,
  type Filters,
  type Sort,
} from "./logic";
import { MAX_SCALE, ROW_HEIGHT, StudentFeeRow, type FeeRow } from "./row";

const PAGE_SIZE = 40;
/** Narrower than this, the sort button says one word so the amount due still fits. */
const ROOMY = 390;

/**
 * Every student and what they owe (2026-12, `docs/design/mobile/prototype/fees-tab-colors.html`,
 * "Mint"). Behind Collect it finds who is paying: a tap takes the money. Behind the
 * Fees tab's "All" links it is the same list to read, and a tap opens the student's fees.
 */
export function FeesListScreen() {
  const params = useLocalSearchParams<{
    mode?: string;
    focus?: string;
    show?: string;
    sort?: string;
    month?: string;
  }>();
  // The link says where to start; after that the list is the user's own.
  const [start] = useState(() => readParams(params));
  const { mode } = start;

  const { organizationId, schoolId, academicYear, yearPending, ready } = useActiveContext();
  const branchMeta = useBranchMeta();
  const sessionOpen = useSessionOpen();
  const { has } = usePermissions();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();

  const canRead = has("fee_report:read");
  const canPickClass = has("class:read");
  const canPickSection = canPickClass && has("section:read");
  const canCollect = has("fee_payment:create") && sessionOpen;

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const [picked, setPicked] = useState<Filters>(start.filters);
  const [sort, setSort] = useState<Sort>(start.sort);
  const [view, setView] = useState<ListView>("list");
  const [pulling, setPulling] = useState(false);

  const classMenu = useAnchoredMenu();
  const sectionMenu = useAnchoredMenu();
  const sortMenu = useAnchoredMenu();

  // ── What to ask for ───────────────────────────────────────────────────
  const enabled = ready && canRead && Boolean(organizationId) && Boolean(academicYear?.id);
  const base = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const classesQuery = trpc.academic.class.list.useQuery(
    { organizationId: base.organizationId, schoolId: base.schoolId },
    { enabled: enabled && canPickClass, staleTime: 5 * 60_000 },
  );
  const sectionsQuery = trpc.academic.section.list.useQuery(base, {
    enabled: enabled && canPickSection,
    staleTime: 5 * 60_000,
  });
  const filters = knownPlace(picked, classesQuery.data, sectionsQuery.data);
  const classes = classesQuery.data ?? [];
  const sections = (sectionsQuery.data ?? []).filter((row) => row.classId === filters.classId);

  const asked = {
    ...base,
    ...(search ? { search } : {}),
    ...(filters.classId ? { classId: filters.classId } : {}),
    ...(filters.sectionId ? { sectionId: filters.sectionId } : {}),
    ...(filters.month ? { month: filters.month } : {}),
    show: filters.show,
    sort,
    view,
    pageSize: PAGE_SIZE,
  };
  const list = trpc.fees.dashboard.list.useInfiniteQuery(asked, {
    enabled,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

  // A payment taken on the next screen shows on return.
  const utils = trpc.useUtils();
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      // Dark is also the app's usual, so there is nothing to put back on leaving.
      setStatusBarStyle("dark");
      if (firstFocus.current) firstFocus.current = false;
      else void utils.fees.dashboard.list.invalidate();
    }, [utils]),
  );

  const first = list.data?.pages[0];
  const stale = list.isPlaceholderData;
  const rows = uniqueStudents(list.data?.pages.flatMap((page) => page.rows) ?? []);
  const scale = Math.min(Math.max(fontScale, 1), MAX_SCALE);
  const rowHeight = Math.round(ROW_HEIGHT * scale);

  // A different list starts from its top, not where the last one was left.
  const listRef = useRef<FlatList<FeeRow>>(null);
  const listKey = JSON.stringify(asked);
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [listKey]);

  // ── Actions ───────────────────────────────────────────────────────────
  const { m, school } = useParentMessages();
  const whatsappRow = useCallback(
    (row: FeeRow) => {
      if (!row.parentWhatsapp) return;
      if (row.held) {
        Alert.alert(whatsappCopy.feesNotFinal);
        return;
      }
      openWhatsapp(
        row.parentWhatsapp,
        m?.dues({ parent: row.parentName, child: row.studentName, school, amount: row.dueNow, since: row.oldestDueDate }),
      );
    },
    [m, school],
  );
  const openRow = useCallback(
    (row: FeeRow) => {
      if (opensCollect(row, mode, canCollect)) {
        router.push({
          pathname: "/fees/collect/[studentId]",
          params: {
            studentId: row.studentId,
            studentName: row.studentName,
            className: [row.className, row.sectionName].filter(Boolean).join(" · "),
          },
        });
      } else {
        router.push({
          pathname: "/fees/student/[studentId]",
          params: {
            studentId: row.studentId,
            admissionNumber: row.admissionNumber,
            studentName: row.studentName,
          },
        });
      }
    },
    [mode, canCollect],
  );
  const openMenu = (menu: { open: () => void }) => {
    // The keyboard would cover the bottom of the menu.
    Keyboard.dismiss();
    if (classesQuery.isError) void classesQuery.refetch();
    if (sectionsQuery.isError) void sectionsQuery.refetch();
    menu.open();
  };
  const loadMore = () => {
    if (list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError) {
      void list.fetchNextPage();
    }
  };
  const refresh = () => {
    setPulling(true);
    void list.refetch().finally(() => setPulling(false));
  };

  // ── States that replace the whole screen ──────────────────────────────
  const titleRow = (
    <TitleRow
      title={mode === "collect" ? words.collect : words.browse}
      meta={branchMeta}
      onBack={() => router.back()}
    />
  );
  const top = [styles.top, { paddingTop: insets.top + spacing.xxs }];
  const fullState = (body: ReactNode) => (
    <View style={styles.screen}>
      <View style={top}>{titleRow}</View>
      <View style={[styles.sheet, styles.state]}>{body}</View>
    </View>
  );
  if (!ready || (yearPending && canRead)) {
    return fullState(<LoadingRows height={rowHeight} />);
  }
  if (!canRead) {
    return fullState(
      <EmptyState
        icon="lock"
        title={copy.fees.noReportTitle}
        message={copy.fees.noReportBody}
        testID="fees-list-denied"
      >
        {has("fee_payment:read") ? (
          <CapsuleButton
            title={copy.fees.openPayments}
            variant="secondary"
            size="compact"
            onPress={() => router.push("/fees/payments")}
            testID="fees-list-open-payments"
          />
        ) : null}
      </EmptyState>,
    );
  }
  if (!organizationId) {
    return fullState(
      <EmptyState
        icon="school"
        title={copy.fees.noBranchTitle}
        message={copy.fees.noBranchBody}
        testID="fees-list-no-branch"
      />,
    );
  }
  if (!academicYear) {
    return fullState(
      <EmptyState
        icon="calendar"
        title={copy.fees.noYearTitle}
        message={copy.fees.noYearBody}
        testID="fees-list-no-session"
      />,
    );
  }

  // ── What the list says ────────────────────────────────────────────────
  const pickedClass = classes.find((row) => row.id === filters.classId);
  const pickedSection = sections.find((row) => row.id === filters.sectionId);
  const noSections = Boolean(pickedClass && sectionsQuery.data && sections.length === 0);
  const countText =
    first && !stale
      ? [
          words.count(first.total),
          isPositiveMoney(first.totalDue) ? words.due(formatMoney(first.totalDue)) : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : " ";
  const roomy = width / Math.max(fontScale, 1) >= ROOMY;

  let empty: ReactNode;
  if (list.isError) {
    empty = (
      <ErrorCard
        cause={list.error}
        onRetry={() => void list.refetch()}
        testID="fees-list-error"
      />
    );
  } else if (!list.data || stale) {
    empty = <LoadingRows height={rowHeight} />;
  } else {
    const filtered = isFiltered(filters);
    const message = search
      ? filtered
        ? words.emptySearchFilter
        : words.emptySearch
      : filtered
        ? words.emptyFilter
        : words.emptyAll;
    empty = (
      <EmptyState
        icon={search ? "search" : filtered ? "filter" : "students"}
        title={search ? words.noMatch : words.emptyTitle}
        message={message}
        testID="fees-list-empty"
      >
        {filtered ? (
          <CapsuleButton
            title={words.clearFilters}
            variant="secondary"
            size="compact"
            onPress={() => setPicked(everyone)}
            testID="fees-list-clear"
          />
        ) : null}
      </EmptyState>
    );
  }

  let footer: ReactNode = null;
  if (list.isFetchingNextPage) {
    footer = <ActivityIndicator color={colors.accent} style={styles.more} />;
  } else if (list.isFetchNextPageError) {
    footer = (
      <View style={styles.more}>
        <ThemedText variant="meta">{words.moreFailed}</ThemedText>
        <CapsuleButton
          title={copy.common.retry}
          variant="secondary"
          size="compact"
          onPress={() => void list.fetchNextPage()}
          testID="fees-list-more-retry"
        />
      </View>
    );
  }
  const refreshControl = (
    <RefreshControl
      // Only a pull spins; coming back refreshes silently.
      refreshing={pulling}
      onRefresh={refresh}
      colors={[colors.accent]}
      tintColor={colors.accent}
    />
  );
  const bottom = insets.bottom + spacing.xl;
  // Rows kept from the list view have no months until the year read arrives.
  const months = first?.months;
  const parts = months ? inChunks(rows, PAGE_SIZE) : [];

  return (
    <View style={styles.screen}>
      <View style={top}>
        {titleRow}
        <SearchField value={query} onChange={setQuery} autoFocus={start.focus} />
        {canPickClass ? (
          <View style={styles.pickers}>
            <PickerButton
              attach={classMenu.attach}
              prompt={words.pickClass}
              label={pickedClass ? classLabel(pickedClass.name) : words.allClasses}
              open={classMenu.anchor !== null}
              onPress={() => openMenu(classMenu)}
              testID="fees-list-class"
            />
            {canPickSection ? (
              <PickerButton
                attach={sectionMenu.attach}
                prompt={words.pickSection}
                label={
                  pickedSection
                    ? sectionLabel(pickedSection.name)
                    : noSections
                      ? words.noSections
                      : words.allSections
                }
                open={sectionMenu.anchor !== null}
                disabled={!pickedClass || noSections}
                onPress={() => openMenu(sectionMenu)}
                testID="fees-list-section"
              />
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.sheet}>
        <ShowChips
          show={filters.show}
          month={filters.month}
          counts={{
            all: first?.tabs.all ?? null,
            // With a month picked, the list is exactly those who owe for it.
            owes: (filters.month ? (stale ? null : first?.total) : first?.tabs.owes) ?? null,
            paid: first?.tabs.paid ?? null,
            not_billed: first?.tabs.notBilled ?? null,
          }}
          onChoose={(show) => setPicked(chooseShow(filters, show))}
        />
        <CountLine
          text={countText}
          sortRef={sortMenu.attach}
          sortLabel={roomy ? words.sorts[sort] : words.sortsShort[sort]}
          sortSpoken={words.sorts[sort]}
          onSort={() => openMenu(sortMenu)}
          view={view}
          onView={setView}
        />

        {view === "year" && rows.length > 0 ? (
          // One card per page of students, so a whole school's boxes are never all drawn at once.
          <FlatList
            key={`year-${listKey}`}
            style={[styles.list, stale ? styles.waiting : null]}
            data={parts}
            keyExtractor={(part) => part[0]?.studentId ?? ""}
            renderItem={({ item: part, index }) => (
              <YearMatrix
                title={
                  parts.length === 1
                    ? academicYear.name
                    : words.yearPart(index * PAGE_SIZE + 1, index * PAGE_SIZE + part.length)
                }
                months={months ?? []}
                rows={part}
                showCleared={parts.length === 1 && !list.hasNextPage}
                highlight={filters.month ?? undefined}
                onOpen={openRow}
              />
            )}
            contentContainerStyle={[styles.year, { paddingBottom: bottom }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={1}
            windowSize={5}
            onEndReachedThreshold={0.8}
            onEndReached={loadMore}
            refreshControl={refreshControl}
            ListFooterComponent={footer}
            ListEmptyComponent={<Skeleton height={320} />}
            testID="fees-list-year"
          />
        ) : (
          <FlatList
            ref={listRef}
            // The last list stays, faded, until the one just asked for arrives.
            style={[
              styles.list,
              styles.ruled,
              rows.length > 0 ? styles.white : null,
              stale ? styles.waiting : null,
            ]}
            data={rows}
            keyExtractor={(row) => row.studentId}
            renderItem={({ item, index }) => (
              <StudentFeeRow
                row={item}
                month={filters.month}
                height={rowHeight}
                first={index === 0}
                toCollect={opensCollect(item, mode, canCollect)}
                onOpen={openRow}
                onWhatsapp={mode === "collect" ? undefined : whatsappRow}
              />
            )}
            getItemLayout={(_, index) => ({ index, length: rowHeight, offset: rowHeight * index })}
            contentContainerStyle={{ paddingBottom: bottom }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={14}
            maxToRenderPerBatch={20}
            windowSize={11}
            onEndReachedThreshold={0.8}
            onEndReached={loadMore}
            refreshControl={refreshControl}
            ListFooterComponent={footer}
            ListEmptyComponent={<View style={styles.state}>{empty}</View>}
            testID="fees-list"
          />
        )}
      </View>

      <AnchoredMenu
        anchor={classMenu.anchor}
        span="full"
        onClose={classMenu.close}
        testID="fees-list-class-menu"
      >
        <ClassGrid
          allLabel={words.allClasses}
          currentId={filters.classId}
          options={classes.map((row) => ({
            id: row.id,
            name: row.name,
            label: classWord(row.name),
          }))}
          onSelect={(classId) => {
            setPicked(chooseClass(filters, classId));
            classMenu.close();
          }}
        />
      </AnchoredMenu>
      <AnchoredMenu
        anchor={sectionMenu.anchor}
        span="full"
        onClose={sectionMenu.close}
        testID="fees-list-section-menu"
      >
        {[{ id: null, name: words.allSections }, ...sections].map((row) => (
          <MenuRow
            key={row.id ?? "all"}
            label={row.name}
            selected={filters.sectionId === row.id}
            onPress={() => {
              setPicked({ ...filters, sectionId: row.id });
              sectionMenu.close();
            }}
            testID={`fees-list-section-${row.id ?? "all"}`}
          />
        ))}
      </AnchoredMenu>
      <AnchoredMenu
        anchor={sortMenu.anchor}
        span="end"
        minWidth={190}
        onClose={sortMenu.close}
        testID="fees-list-sort-menu"
      >
        {SORTS.map((option) => (
          <MenuRow
            key={option}
            label={words.sorts[option]}
            selected={sort === option}
            onPress={() => {
              setSort(option);
              sortMenu.close();
            }}
            testID={`fees-list-sort-${option}`}
          />
        ))}
      </AnchoredMenu>
    </View>
  );
}

const LOADING_WIDTHS = ["58%", "44%", "66%", "50%", "60%", "42%", "54%", "62%"] as const;

function LoadingRows({ height }: { height: number }) {
  return (
    <View accessible accessibilityLabel={words.loading}>
      {LOADING_WIDTHS.map((width) => (
        <View key={width} style={[styles.loadingRow, { height }]}>
          <Skeleton width={34} height={34} style={styles.loadingRoll} />
          <View style={styles.loadingText}>
            <Skeleton width={width} height={13} />
            <Skeleton width="30%" height={10} />
          </View>
          <Skeleton width={56} height={13} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.feesTop },
  top: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  pickers: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  sheet: {
    flex: 1,
    minHeight: 0,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.canvas,
  },
  state: { padding: spacing.lg },
  list: { flex: 1 },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  white: { backgroundColor: colors.surface },
  waiting: { opacity: 0.35 },
  year: { gap: spacing.md, paddingHorizontal: spacing.lg },
  more: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.lg },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  loadingRoll: { borderRadius: radius.full },
  loadingText: { flex: 1, gap: 5 },
});
