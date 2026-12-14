import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  FadeInDown,
  FadeOutDown,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { router, useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { keepPreviousData } from "@tanstack/react-query";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { useHideTabBarOnScroll, useTabBarSpace } from "../../components/tab-bar";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext, useBranchMeta } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { studentsListCopy as words } from "../../lib/students-tab-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, shadow, spacing } from "../../theme/tokens";
import { IdCardPrintSheet } from "./id-card-print-sheet";
import { FilterSheet } from "./list/filter-sheet";
import {
  AddButton,
  BandIconButton,
  CHIPS_HEIGHT,
  CountLine,
  MissingChips,
  PickerButton,
  SearchField,
  TITLE_HEIGHT,
  TitleRow,
} from "./list/header";
import { AnchoredMenu, ClassGrid, MenuRow, useAnchoredMenu } from "./list/menu";
import { PlaceSheet } from "./list/place-sheet";
import {
  BLOCK_GAP,
  CLASS_WIDTH,
  HEADING_HEIGHT,
  LIST_SIDE,
  MAX_SCALE,
  ROW_HEIGHT,
  SideCell,
  StudentRow,
  studentName,
  type RosterRow,
} from "./list/row";
import { StuckLabel } from "./list/stuck-label";
import { StudentSheet } from "./list/student-sheet";
import { usePlace } from "./list/use-place";
import {
  activeFilterCount,
  classWord,
  countIn,
  emptyFilters,
  listTotal,
  matchedBy,
  measureList,
  readSearch,
  rosterItems,
  rosterList,
  sideLabels,
  wholeSchool,
  type Missing,
  type Place,
  type RosterFilters,
  type RosterItem,
  type RosterSort,
  type SectionCount,
} from "./roster-logic";

const SORTS: RosterSort[] = ["class", "name", "newest"];
const MISSING: Missing[] = ["noSection", "noGuardian", "noPhoto"];
const NO_COUNTS: SectionCount[] = [];
const COUNT_HEIGHT = 36;
/** The search row and the pickers row, each 40 tall with 8 below. */
const CONTROL_ROW = 48;
const NOTICE_MS = 3000;

/**
 * The Students tab (2026-12, `docs/design/mobile/prototype/students-tab-v7.html`):
 * the class register. Pick a class and a section, read down the roll numbers, and
 * do the common jobs (call a parent, choose a section) without leaving the list.
 *
 * Search covers the whole school whatever is picked, except a short number, which is
 * a roll number in the picked class. Scrolling slides the title, the chips and the tab
 * bar away; search, the pickers and the count stay. Class and section names run down
 * the side of their rows, or head them when the school's names are too long for that.
 *
 * Photos in rows are a deliberate exception to the initials-only rule (ADR-057).
 */
export function StudentsScreen({ variant = "pushed" }: { variant?: "pushed" | "tab" }) {
  const { organizationId, schoolId, academicYear, ready } = useActiveContext();
  const branchName = useBranchMeta();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const tabSpace = useTabBarSpace();
  const hideTabBarOnScroll = useHideTabBarOnScroll();
  const { has } = usePermissions();

  const canRead = has("student:read");
  const canCreate = has("student:create");
  const canPhoto = has("student:update");
  const canPlace = has("enrollment:update");
  const canPrint = has("id_card:print");
  const canPick = has("class:read");

  const scale = Math.min(Math.max(fontScale, 1), MAX_SCALE);
  const rowHeight = Math.round(ROW_HEIGHT * scale);
  const headingHeight = Math.round(HEADING_HEIGHT * scale);

  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTyped(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const [sort, setSort] = useState<RosterSort>("class");
  const [filters, setFilters] = useState<RosterFilters>(emptyFilters);
  const [missing, setMissing] = useState<Missing | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [opened, setOpened] = useState<RosterRow | null>(null);
  const [placing, setPlacing] = useState<RosterRow | null>(null);
  const [pulling, setPulling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const classMenu = useAnchoredMenu();
  const sectionMenu = useAnchoredMenu();
  const sortMenu = useAnchoredMenu();
  const addMenu = useAnchoredMenu();

  // ── What to ask for ───────────────────────────────────────────────────
  const enabled = ready && Boolean(organizationId) && canRead && Boolean(academicYear?.id);
  const base = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const classesQuery = trpc.academic.class.list.useQuery(
    { organizationId: base.organizationId, schoolId: base.schoolId },
    { enabled: enabled && canPick },
  );
  const sectionsQuery = trpc.academic.section.list.useQuery(base, {
    enabled: enabled && has("section:read"),
  });
  const classes = useMemo(() => classesQuery.data ?? [], [classesQuery.data]);
  const sections = useMemo(() => sectionsQuery.data ?? [], [sectionsQuery.data]);

  const { place: remembered, setPlace } = usePlace({
    organizationId,
    schoolId,
    yearId: academicYear?.id ?? null,
    enabled,
  });
  // A remembered class or section may have been removed since.
  let place: Place = remembered ?? wholeSchool;
  if (!canPick || (classesQuery.data && !classes.some((row) => row.id === place.classId))) {
    place = wholeSchool;
  } else if (
    place.sectionId &&
    sectionsQuery.data &&
    !sections.some((row) => row.id === place.sectionId)
  ) {
    place = { classId: place.classId, sectionId: null };
  }

  const search = readSearch(typed, place);
  const list = rosterList(base.academicYearId, place, sort, filters, missing, search);
  const filterCount = activeFilterCount(filters);
  const unfiltered = filterCount === 0 && !missing;
  const placeKnown = remembered !== null;

  const roster = trpc.student.roster.useInfiniteQuery(
    { ...base, ...list },
    {
      enabled: enabled && placeKnown,
      getNextPageParam: (page) => page.nextCursor,
      placeholderData: keepPreviousData,
    },
  );
  const summary = trpc.student.rosterSummary.useQuery(
    {
      ...base,
      ...(place.classId ? { classId: place.classId } : {}),
      ...(place.sectionId ? { sectionId: place.sectionId } : {}),
    },
    { enabled: enabled && placeKnown, placeholderData: keepPreviousData },
  );

  // A record changed on another screen (admitted, edited, left) shows on return.
  const utils = trpc.useUtils();
  const refreshLists = useCallback(() => {
    void utils.student.roster.invalidate();
    void utils.student.rosterSummary.invalidate();
  }, [utils]);
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("light");
      if (firstFocus.current) firstFocus.current = false;
      else refreshLists();
      return () => setStatusBarStyle("dark");
    }, [refreshLists]),
  );

  // ── What the rows look like ───────────────────────────────────────────
  const rows = useMemo(() => roster.data?.pages.flatMap((page) => page.rows) ?? [], [roster.data]);
  const shownClasses = classes.filter((row) => !place.classId || row.id === place.classId);
  const shownSections = sections.filter((row) => !place.classId || row.classId === place.classId);
  const inSchool =
    search.kind === "school" || (search.kind === "none" && filters.view === "notPlaced");
  const labels = inSchool ? sideLabels(classes, sections) : sideLabels(shownClasses, shownSections);
  const oneSection = !inSchool && place.sectionId !== null;
  const blocks = list.sort === "class" && !inSchool && !oneSection;
  const headings = blocks && labels === null;
  const classColumn = blocks && !headings && !place.classId;
  const sectionColumn = blocks && !headings;
  /** No blocks to carry the name, so each row says its own class and section. */
  const eachPlace = !blocks && !oneSection;

  const items = useMemo(() => rosterItems(rows, { blocks, headings }), [rows, blocks, headings]);
  const measured = useMemo(
    () => measureList(items, { row: rowHeight, heading: headingHeight, gap: BLOCK_GAP }),
    [items, rowHeight, headingHeight],
  );

  const classLabel = (row: RosterRow) =>
    (row.classId && labels?.get(row.classId)) ||
    (row.className ? classWord(row.className).slice(0, 3) : "–");
  const sectionLabel = (row: RosterRow) =>
    (row.sectionId && labels?.get(row.sectionId)) || row.sectionName?.slice(0, 3) || "–";

  // ── Header geometry ───────────────────────────────────────────────────
  const perSection = summary.data?.sections ?? NO_COUNTS;
  const plain = search.kind === "none" && filters.view === "current";
  const chips = plain
    ? MISSING.map((key) => ({ key, count: summary.data?.attention[key] ?? 0 })).filter(
        ({ key, count }) =>
          key === missing || (count > 0 && !(key === "noSection" && place.sectionId)),
      )
    : [];
  const countHeight = Math.round(COUNT_HEIGHT * Math.min(scale, 1.3));
  const chipsHeight = chips.length > 0 ? CHIPS_HEIGHT : spacing.xs;
  const bandHeight = insets.top + TITLE_HEIGHT + CONTROL_ROW * (canPick ? 2 : 1) + spacing.xxs;
  const headerHeight = bandHeight + chipsHeight + countHeight;
  /** How far the header folds: the title, then the chips behind the green. */
  const fold = TITLE_HEIGHT + chipsHeight;
  /** The line rows disappear under once it has folded. */
  const line = headerHeight - fold;

  const scroll = useSharedValue(0);
  const listRef = useRef<FlatList<RosterItem<RosterRow>>>(null);
  const isTab = variant === "tab";
  const hideTabBarAt = (y: number) => {
    if (!isTab) return;
    hideTabBarOnScroll({
      nativeEvent: { contentOffset: { x: 0, y } },
    } as NativeSyntheticEvent<NativeScrollEvent>);
  };
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scroll.set(event.contentOffset.y);
      runOnJS(hideTabBarAt)(event.contentOffset.y);
    },
  });
  const bandSlide = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(Math.max(scroll.get(), 0), TITLE_HEIGHT) }],
  }));
  const titleFade = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(Math.max(scroll.get(), 0), TITLE_HEIGHT) / TITLE_HEIGHT,
  }));
  const toolsSlide = useAnimatedStyle(
    () => ({ transform: [{ translateY: -Math.min(Math.max(scroll.get(), 0), fold) }] }),
    [fold],
  );

  // A different list starts from its top, not where the last one was left.
  const listKey = JSON.stringify(list);
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    scroll.set(0);
  }, [listKey, scroll]);

  // ── Actions ───────────────────────────────────────────────────────────
  const choosePlace = (next: Place) => {
    setPlace(next);
    if (next.sectionId && missing === "noSection") setMissing(null);
    // Picking a class answers "where"; a leftover name search would hide it.
    if (search.kind === "school") setQuery("");
    classMenu.close();
    sectionMenu.close();
  };
  const clearFilters = () => {
    setFilters(emptyFilters);
    setMissing(null);
  };
  const openProfile = useCallback(
    (row: RosterRow) =>
      router.push({ pathname: "/students/[studentId]", params: { studentId: row.id } }),
    [],
  );
  const go = (path: "/admit-student" | "/students/add-many" | "/students/photos") => {
    addMenu.close();
    router.push(path);
  };

  const renderHeading = (row: RosterRow) => {
    const name = row.classId
      ? [place.classId ? null : row.className, row.sectionName ?? words.noSectionYet]
          .filter(Boolean)
          .join(" · ")
      : words.noClass;
    // The numbers are for everyone in the section, so only the full list shows them.
    const count = unfiltered
      ? perSection.find((one) => one.classId === row.classId && one.sectionId === row.sectionId)
          ?.count
      : undefined;
    return <Heading label={name} count={count} height={headingHeight} />;
  };

  const renderItem = ({ item }: { item: RosterItem<RosterRow> }) => {
    const { row } = item;
    if (item.kind === "heading") return renderHeading(row);
    return (
      <View style={item.classEnd ? styles.blockEnd : null}>
        <StudentRow
          row={row}
          height={rowHeight}
          top={item.classStart}
          divide={item.sectionStart}
          bottom={item.classEnd}
          canPlace={canPlace}
          classCell={classColumn ? (item.classStart ? classLabel(row) : null) : undefined}
          sectionCell={sectionColumn ? (item.sectionStart ? sectionLabel(row) : null) : undefined}
          placeCell={
            eachPlace && labels
              ? row.classId
                ? [classLabel(row), row.sectionId ? sectionLabel(row) : null]
                    .filter(Boolean)
                    .join("-")
                : null
              : undefined
          }
          placeText={
            eachPlace && !labels
              ? [row.className, row.sectionName].filter(Boolean).join(" ") || words.noClass
              : null
          }
          matched={
            search.kind === "school"
              ? matchedBy(search.q, {
                  name: studentName(row),
                  admissionNumber: row.admissionNumber,
                  phones: [row.guardian?.phone, row.phone],
                })
              : null
          }
          onOpen={openProfile}
          onMore={setOpened}
          onPlace={setPlacing}
        />
      </View>
    );
  };

  // ── The count line ────────────────────────────────────────────────────
  let known: number | null = null;
  if (search.kind === "none" && filterCount === 0 && summary.data && !summary.isPlaceholderData) {
    known = missing ? summary.data.attention[missing] : countIn(perSection, place);
  }
  const total =
    roster.data && !roster.isPlaceholderData
      ? words.students(listTotal({ loaded: rows.length, hasMore: roster.hasNextPage, known }))
      : null;
  const pickedClass = classes.find((row) => row.id === place.classId);
  const pickedSection = sections.find((row) => row.id === place.sectionId);
  let detail: string | null = null;
  if (inSchool) {
    detail = ` ${words.inSchool}`;
  } else if (search.kind === "roll") {
    const where = [pickedClass?.name, pickedSection?.name].filter(Boolean).join(" ");
    detail = `, ${words.rollIn(search.roll, where)}`;
  } else if (place.classId && !place.sectionId && unfiltered && labels) {
    const parts = shownSections.map(
      (row) => `${row.name}: ${countIn(perSection, { classId: row.classId, sectionId: row.id })}`,
    );
    const unplaced = perSection.find((row) => row.classId === place.classId && !row.sectionId);
    if (unplaced) parts.push(`${words.none}: ${unplaced.count}`);
    detail = parts.length > 0 ? `, ${parts.join(", ")}` : null;
  }

  // ── States that replace the whole screen ──────────────────────────────
  const onBack = isTab ? undefined : () => router.back();
  const fullState = (body: ReactNode) => (
    <View style={styles.screen}>
      <View style={[styles.stateBand, { paddingTop: insets.top }]}>
        <TitleRow onBack={onBack} meta={branchName} />
      </View>
      <View style={styles.state}>{body}</View>
    </View>
  );

  if (!canRead) {
    return fullState(
      <EmptyState
        icon="shield"
        title={copy.denied.studentsReadTitle}
        message={copy.denied.studentsReadBody}
        testID="students-denied"
      />,
    );
  }
  if (!ready) return fullState(<LoadingRows height={rowHeight} />);
  if (!organizationId) {
    return fullState(
      <EmptyState
        icon="students"
        title={copy.students.noOrgTitle}
        message={copy.students.noOrgBody}
        testID="students-no-org"
      />,
    );
  }
  if (!academicYear) {
    return fullState(
      <EmptyState
        icon="sessions"
        title={copy.students.list.noSessionTitle}
        message={copy.students.list.noSessionBody}
        testID="students-no-session"
      />,
    );
  }

  let empty: ReactNode;
  if (roster.isError) {
    empty = (
      <ErrorCard
        cause={roster.error}
        onRetry={() => void roster.refetch()}
        testID="students-error"
      />
    );
  } else if (!roster.data || roster.isPlaceholderData) {
    empty = <LoadingRows height={rowHeight} />;
  } else if (search.kind !== "none") {
    empty = (
      <EmptyState
        icon="search"
        title={search.kind === "roll" ? words.noRoll(search.roll) : words.noMatch}
        message={search.kind === "roll" ? words.noRollBody : words.noMatchBody}
        testID="students-no-results"
      />
    );
  } else if (!unfiltered) {
    empty = (
      <EmptyState
        icon="filter"
        title={words.emptyTitle}
        message={words.emptyFilterBody}
        testID="students-no-results"
      >
        <CapsuleButton
          title={words.clearFilters}
          variant="secondary"
          onPress={clearFilters}
          testID="students-empty-clear"
        />
      </EmptyState>
    );
  } else {
    empty = (
      <EmptyState
        icon="students"
        title={place.classId ? words.emptyTitle : copy.students.list.emptyTitles.current}
        message={place.classId ? words.emptyPlaceBody : copy.students.list.emptyBodies.current}
        testID="students-empty"
      >
        {canCreate ? (
          <CapsuleButton
            title={copy.students.add}
            icon="add"
            onPress={() => router.push("/admit-student")}
            testID="students-empty-add"
          />
        ) : null}
      </EmptyState>
    );
  }

  return (
    <View style={styles.screen}>
      <Animated.FlatList
        ref={listRef}
        // The last list stays, faded, until the one just asked for arrives.
        style={roster.isPlaceholderData ? styles.waiting : null}
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        getItemLayout={(_, index) => ({
          index,
          length: measured.lengths[index] ?? rowHeight,
          offset: headerHeight + (measured.offsets[index] ?? 0),
        })}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingTop: headerHeight,
          paddingBottom: isTab ? tabSpace : insets.bottom + spacing.xxl,
        }}
        initialNumToRender={16}
        maxToRenderPerBatch={20}
        windowSize={11}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onEndReachedThreshold={0.8}
        onEndReached={() => {
          if (roster.hasNextPage && !roster.isFetchingNextPage) void roster.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl
            // Only a pull spins; a refresh after saving or coming back is silent.
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              void Promise.all([roster.refetch(), summary.refetch()]).finally(() =>
                setPulling(false),
              );
            }}
            progressViewOffset={headerHeight}
            colors={[colors.accent]}
            tintColor={colors.accent}
          />
        }
        ListFooterComponent={
          roster.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent} style={styles.more} />
          ) : null
        }
        ListEmptyComponent={<View style={styles.empty}>{empty}</View>}
        testID="students-list"
      />

      {headings ? (
        <StuckLabel
          blocks={measured.headings}
          scroll={scroll}
          from={fold}
          top={line}
          left={0}
          right={0}
          height={headingHeight}
        >
          {renderHeading}
        </StuckLabel>
      ) : null}
      {classColumn ? (
        <StuckLabel
          blocks={measured.classes}
          scroll={scroll}
          from={fold}
          top={line}
          left={LIST_SIDE}
          height={rowHeight}
        >
          {(row) => <SideCell kind="class" label={classLabel(row)} height={rowHeight} />}
        </StuckLabel>
      ) : null}
      {sectionColumn ? (
        <StuckLabel
          blocks={measured.sections}
          scroll={scroll}
          from={fold}
          top={line}
          left={LIST_SIDE + (classColumn ? CLASS_WIDTH : 0)}
          height={rowHeight}
        >
          {(row) => <SideCell kind="section" label={sectionLabel(row)} height={rowHeight} />}
        </StuckLabel>
      ) : null}

      <Animated.View style={[styles.tools, { top: bandHeight }, toolsSlide]}>
        <View style={styles.toolsCorners} />
        <View style={styles.toolsSheet}>
          {chips.length > 0 ? (
            <MissingChips
              counts={chips}
              chosen={missing}
              onToggle={(key) => setMissing((current) => (current === key ? null : key))}
            />
          ) : (
            <View style={{ height: chipsHeight }} />
          )}
          <CountLine
            total={total}
            detail={detail}
            height={countHeight}
            sort={
              search.kind === "none"
                ? { attach: sortMenu.attach, label: words.sorts[sort], onPress: sortMenu.open }
                : null
            }
          />
        </View>
      </Animated.View>

      <Animated.View
        style={[styles.band, { paddingTop: insets.top, height: bandHeight }, bandSlide]}
      >
        <Animated.View style={titleFade}>
          <TitleRow onBack={onBack} meta={branchName}>
            {canPrint ? (
              <BandIconButton
                icon="print"
                label={copy.students.printCards.open}
                hint={copy.students.printCards.openHint}
                onPress={() => setPrintOpen(true)}
                testID="students-print-cards"
              />
            ) : null}
            {canCreate ? <AddButton attach={addMenu.attach} onPress={addMenu.open} /> : null}
          </TitleRow>
        </Animated.View>
        <View style={styles.controls}>
          <SearchField value={query} onChange={setQuery} />
          <BandIconButton
            icon="manage"
            label={
              filterCount > 0
                ? copy.students.list.filtersOn(filterCount)
                : copy.students.list.filters
            }
            badge={filterCount}
            size={40}
            onPress={() => setFiltersOpen(true)}
            testID="students-filter"
          />
        </View>
        {canPick ? (
          <View style={styles.controls}>
            <PickerButton
              attach={classMenu.attach}
              prompt={words.pickClass}
              label={pickedClass?.name ?? words.allClasses}
              chosen={Boolean(pickedClass)}
              onPress={classMenu.open}
              testID="students-class"
            />
            <PickerButton
              attach={sectionMenu.attach}
              prompt={words.pickSection}
              label={
                pickedSection?.name ??
                (pickedClass && shownSections.length === 0 ? words.noSections : words.allSections)
              }
              chosen={Boolean(pickedSection)}
              disabled={!pickedClass || shownSections.length === 0}
              onPress={sectionMenu.open}
              testID="students-section"
            />
          </View>
        ) : null}
      </Animated.View>
      <View pointerEvents="none" style={[styles.statusCover, { height: insets.top }]} />

      {notice ? (
        <Animated.View
          entering={FadeInDown}
          exiting={FadeOutDown}
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          style={[styles.notice, { bottom: isTab ? tabSpace : insets.bottom + spacing.lg }]}
          testID="students-notice"
        >
          <AppIcon name="checkCircle" size={20} color={colors.surface} />
          <ThemedText variant="bodyStrong" color={colors.surface} style={styles.noticeText}>
            {notice}
          </ThemedText>
        </Animated.View>
      ) : null}

      <AnchoredMenu
        anchor={classMenu.anchor}
        span="full"
        onClose={classMenu.close}
        testID="students-class-menu"
      >
        <ClassGrid
          allLabel={words.allClasses}
          currentId={place.classId}
          options={classes.map((row) => ({
            id: row.id,
            name: row.name,
            label: classWord(row.name),
          }))}
          onSelect={(classId) => choosePlace({ classId, sectionId: null })}
        />
      </AnchoredMenu>
      <AnchoredMenu
        anchor={sectionMenu.anchor}
        span="full"
        onClose={sectionMenu.close}
        testID="students-section-menu"
      >
        <MenuRow
          label={words.allSections}
          detail={String(countIn(perSection, { classId: place.classId, sectionId: null }))}
          selected={!place.sectionId}
          onPress={() => choosePlace({ classId: place.classId, sectionId: null })}
          testID="students-section-all"
        />
        {shownSections.map((row) => (
          <MenuRow
            key={row.id}
            label={row.name}
            detail={String(countIn(perSection, { classId: row.classId, sectionId: row.id }))}
            selected={place.sectionId === row.id}
            onPress={() => choosePlace({ classId: row.classId, sectionId: row.id })}
            testID={`students-section-${row.id}`}
          />
        ))}
      </AnchoredMenu>
      <AnchoredMenu
        anchor={sortMenu.anchor}
        span="end"
        minWidth={180}
        onClose={sortMenu.close}
        testID="students-sort-menu"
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
            testID={`students-sort-${option}`}
          />
        ))}
      </AnchoredMenu>
      <AnchoredMenu
        anchor={addMenu.anchor}
        span="end"
        minWidth={220}
        onClose={addMenu.close}
        testID="students-add-menu"
      >
        <MenuRow
          label={words.addMenu.one}
          onPress={() => go("/admit-student")}
          testID="students-add-one"
        />
        <MenuRow
          label={words.addMenu.many}
          onPress={() => go("/students/add-many")}
          testID="students-add-many"
        />
        {canPhoto ? (
          <MenuRow
            label={words.addMenu.photos}
            onPress={() => go("/students/photos")}
            testID="students-add-photos"
          />
        ) : null}
      </AnchoredMenu>

      {printOpen && schoolId ? (
        <IdCardPrintSheet
          organizationId={organizationId}
          schoolId={schoolId}
          list={list}
          onClose={() => setPrintOpen(false)}
        />
      ) : null}
      {filtersOpen ? (
        <FilterSheet
          filters={filters}
          onChange={setFilters}
          onClose={() => setFiltersOpen(false)}
          counts={summary.data?.counts}
          admissionYears={summary.data?.admissionYears ?? []}
          wholeSchool={!place.classId}
          showDues={has("fee_report:read")}
          total={search.kind === "none" ? total : null}
        />
      ) : null}
      <StudentSheet
        row={opened}
        onClose={() => setOpened(null)}
        onPlace={setPlacing}
        onSaved={setNotice}
      />
      <PlaceSheet
        row={placing}
        onClose={() => setPlacing(null)}
        onPlaced={(section) => {
          if (placing) setNotice(words.placed(placing.firstName, section));
          refreshLists();
        }}
      />
    </View>
  );
}

/** Names the class and section above their rows, when they don't fit beside them. */
function Heading({
  label,
  count,
  height,
}: {
  label: string;
  count: number | undefined;
  height: number;
}) {
  return (
    <View style={[styles.heading, { height }]} accessibilityRole="header">
      <ThemedText
        variant="chip"
        color={colors.accentDeep}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_SCALE}
        style={styles.headingLabel}
      >
        {label}
      </ThemedText>
      {count !== undefined ? (
        <ThemedText variant="meta" maxFontSizeMultiplier={MAX_SCALE}>
          {count}
        </ThemedText>
      ) : null}
    </View>
  );
}

const LOADING_WIDTHS = ["62%", "48%", "70%", "55%", "64%", "46%", "58%", "66%"] as const;

function LoadingRows({ height }: { height: number }) {
  return (
    <View style={styles.loading} accessibilityLabel={copy.students.loading}>
      {LOADING_WIDTHS.map((width) => (
        <View key={width} style={[styles.loadingRow, { height }]}>
          <Skeleton width={32} height={32} style={styles.loadingFace} />
          <View style={styles.loadingText}>
            <Skeleton width={width} height={13} />
            <Skeleton width="36%" height={10} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  stateBand: { backgroundColor: colors.band, paddingBottom: spacing.sm },
  state: { padding: spacing.lg },
  band: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.band,
  },
  controls: {
    height: CONTROL_ROW,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  statusCover: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.band,
  },
  tools: {
    position: "absolute",
    left: 0,
    right: 0,
    backgroundColor: colors.canvas,
  },
  // Green only behind the sheet's rounded corners, never at its lower edge.
  toolsCorners: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: radius.xl,
    backgroundColor: colors.band,
  },
  toolsSheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.canvas,
  },
  waiting: { opacity: 0.35 },
  blockEnd: { paddingBottom: BLOCK_GAP },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.canvas,
  },
  headingLabel: { flex: 1 },
  more: { paddingVertical: spacing.lg },
  empty: { paddingHorizontal: LIST_SIDE, paddingTop: spacing.xs },
  loading: { borderRadius: radius.md, backgroundColor: colors.surface },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  loadingFace: { borderRadius: radius.full },
  loadingText: { flex: 1, gap: 5 },
  notice: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: "90%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
    boxShadow: shadow.floating,
  },
  noticeText: { flexShrink: 1 },
});
