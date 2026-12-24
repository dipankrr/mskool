import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";

import { AppIcon } from "../../components/app-icon";
import { BottomSheetModal, BottomSheetTextInput } from "../../components/bottom-sheet";
import { SheetScrollView } from "../../components/sheet-scroll-view";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { formatShortWeekday, todayIso } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { daysText, groupSections, sectionName, whoText } from "./marker-words";
import type { MarkerSectionRow } from "./use-marker-sections";

/** Past this many sections the sheet opens with a class search box. */
const SEARCH_FROM = 12;

/**
 * The attendance tab's section picker (owner, 2026-11-15: "10+ sections are
 * hard to choose"). What they can mark comes first, one row per class with its
 * sections as big chips, so a whole school fits on one screen.
 *
 * Below it, the rest of the branch (ADR-105): who marks each section, and a
 * Request button to ask the office for it. A section they teach but don't mark
 * that day can still be opened to look at.
 */
export function SectionSheet({
  visible,
  rows,
  currentId,
  busyId,
  onSelect,
  onRequest,
  onCancelRequest,
  onDismiss,
}: {
  visible: boolean;
  /** The branch's sections in class order. */
  rows: readonly MarkerSectionRow[];
  currentId: string;
  /** The section whose request is being taken back. */
  busyId: string | null;
  onSelect: (id: string) => void;
  onRequest: (row: MarkerSectionRow) => void;
  onCancelRequest: (row: MarkerSectionRow) => void;
  onDismiss: () => void;
}) {
  const ref = useRef<BottomSheetModal>(null);
  const [query, setQuery] = useState("");
  const words = copy.attendance.section;

  useEffect(() => {
    if (visible) {
      ref.current?.present();
    } else {
      ref.current?.dismiss();
    }
  }, [visible]);

  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () => groupSections(needle ? rows.filter((row) => sectionName(row).toLowerCase().includes(needle)) : rows),
    [rows, needle],
  );
  const searchable = rows.length > SEARCH_FROM;
  const nothing = shown.mine.length + shown.also.length + shown.others.length === 0;
  const canMarkCount = rows.filter((row) => row.canMark).length;
  const pick = (id: string) => {
    void Haptics.selectionAsync();
    onSelect(id);
  };

  return (
    <BottomSheetModal
      ref={ref}
      enablePanDownToClose
      onDismiss={() => {
        setQuery("");
        onDismiss();
      }}
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.grabber }}
    >
      <SheetScrollView
        opensAt={0.8}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        stickyHeaderIndices={searchable ? [1] : undefined}
      >
        <View style={styles.head}>
          <ThemedText variant="title">{words.sheetTitle}</ThemedText>
          <ThemedText variant="meta">
            {canMarkCount === rows.length ? words.count(rows.length) : words.canMark(canMarkCount)}
          </ThemedText>
        </View>
        {searchable ? (
          <View style={styles.searchWrap}>
            <View style={styles.search}>
              <AppIcon name="search" size={18} color={colors.muted} />
              <BottomSheetTextInput
                testID="section-search"
                value={query}
                onChangeText={setQuery}
                placeholder={words.search}
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel={words.search}
              />
              {query ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={words.clearSearch}
                  hitSlop={10}
                  onPress={() => setQuery("")}
                >
                  <AppIcon name="closeCircle" size={18} color={colors.chevron} />
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {nothing ? (
          <ThemedText variant="meta" style={styles.empty}>
            {words.noMatch(query.trim())}
          </ThemedText>
        ) : (
          <View>
            {shown.mine.length ? <Chips rows={shown.mine} currentId={currentId} onPick={pick} /> : null}
            {shown.also.length ? (
              <>
                {shown.mine.length ? <GroupTitle>{words.also}</GroupTitle> : null}
                <Chips rows={shown.also} currentId={currentId} onPick={pick} />
              </>
            ) : null}
            {shown.others.length ? (
              <>
                {shown.mine.length || shown.also.length ? <GroupTitle>{words.others}</GroupTitle> : null}
                <View style={styles.card}>
                  {shown.others.map((row, i) => (
                    <OtherRow
                      key={row.sectionId}
                      row={row}
                      first={i === 0}
                      current={row.sectionId === currentId}
                      busy={busyId === row.sectionId}
                      onOpen={() => pick(row.sectionId)}
                      onRequest={() => onRequest(row)}
                      onCancel={() => onCancelRequest(row)}
                    />
                  ))}
                </View>
              </>
            ) : null}
          </View>
        )}
      </SheetScrollView>
    </BottomSheetModal>
  );
}

function GroupTitle({ children }: { children: string }) {
  return (
    <ThemedText variant="sectionLabel" style={styles.groupTitle}>
      {children}
    </ThemedText>
  );
}

/** One row per class, its sections as chips; a borrowed one says until when. */
function Chips({ rows, currentId, onPick }: { rows: readonly MarkerSectionRow[]; currentId: string; onPick: (id: string) => void }) {
  const words = copy.attendance.section;
  const classes: MarkerSectionRow[][] = [];
  for (const row of rows) {
    const last = classes.at(-1);
    if (last && last[0]!.classId === row.classId) last.push(row);
    else classes.push([row]);
  }
  return (
    <View>
      {classes.map((list, index) => (
        <View key={list[0]!.classId} style={[styles.group, index > 0 ? styles.groupSeparated : null]}>
          <ThemedText
            variant="bodyStrong"
            color={list.some((row) => row.sectionId === currentId) ? colors.accentDeep : colors.ink}
            numberOfLines={2}
            style={styles.className}
          >
            {list[0]!.className}
          </ThemedText>
          <View style={styles.chips}>
            {list.map((row) => {
              const selected = row.sectionId === currentId;
              const until = !row.coverUntil ? null : row.coverUntil === todayIso() ? words.onlyToday : words.until(formatShortWeekday(row.coverUntil));
              return (
                <Pressable
                  key={row.sectionId}
                  testID={`section-option-${row.sectionId}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={[sectionName(row), until].filter(Boolean).join(", ")}
                  onPress={() => onPick(row.sectionId)}
                  style={({ pressed }) => [
                    styles.chip,
                    selected ? styles.chipOn : null,
                    pressed && !selected ? styles.chipPressed : null,
                  ]}
                >
                  <ThemedText
                    variant="bodyStrong"
                    color={selected ? colors.onAccent : colors.ink}
                    numberOfLines={1}
                    style={styles.chipText}
                  >
                    {row.sectionName}
                  </ThemedText>
                  {until ? (
                    <ThemedText variant="caption" color={selected ? colors.onAccent : colors.accentDeep} numberOfLines={1}>
                      {until}
                    </ThemedText>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A section someone else marks: who, and a way to ask for it. */
function OtherRow({
  row,
  first,
  current,
  busy,
  onOpen,
  onRequest,
  onCancel,
}: {
  row: MarkerSectionRow;
  first: boolean;
  current: boolean;
  busy: boolean;
  onOpen: () => void;
  onRequest: () => void;
  onCancel: () => void;
}) {
  const words = copy.attendance.section;
  const asked = row.request?.status === "requested" ? row.request : null;
  const declined = row.request?.status === "declined";
  const detail = asked
    ? words.asked(daysText(asked.fromDate, asked.toDate))
    : declined
      ? words.declined
      : whoText(row);
  return (
    <View style={[styles.other, first ? null : styles.groupSeparated, current ? styles.otherOn : null]}>
      <Pressable
        testID={`section-option-${row.sectionId}`}
        disabled={!row.canView}
        accessibilityRole={row.canView ? "button" : undefined}
        accessibilityHint={row.canView ? words.lookHint : undefined}
        onPress={onOpen}
        style={({ pressed }) => [styles.otherText, pressed ? styles.pressed : null]}
      >
        <View style={styles.nameRow}>
          <ThemedText variant="bodyStrong" numberOfLines={1} color={current ? colors.accentDeep : colors.ink} style={styles.shrink}>
            {sectionName(row)}
          </ThemedText>
          {row.canView ? (
            <View style={styles.look}>
              <ThemedText variant="caption" color={colors.muted}>
                {words.look}
              </ThemedText>
            </View>
          ) : null}
        </View>
        <ThemedText
          variant="meta"
          numberOfLines={2}
          color={asked ? colors.tone.caution.fg : declined ? colors.tone.critical.fg : undefined}
        >
          {detail}
        </ThemedText>
      </Pressable>
      <Pressable
        testID={asked ? `section-cancel-${row.sectionId}` : `section-request-${row.sectionId}`}
        accessibilityRole="button"
        accessibilityLabel={`${asked ? words.takeBack : words.request}, ${sectionName(row)}`}
        disabled={busy}
        hitSlop={6}
        onPress={asked ? onCancel : onRequest}
        style={({ pressed }) => [styles.ask, current ? styles.askOnTint : null, asked ? styles.askQuiet : null, pressed || busy ? styles.pressed : null]}
      >
        <ThemedText variant="chip" color={asked ? colors.muted : colors.accentDeep} numberOfLines={1}>
          {asked ? words.takeBack : declined ? words.askAgain : words.request}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.huge,
  },
  head: { gap: spacing.xxs, marginBottom: spacing.sm },
  searchWrap: { backgroundColor: colors.surface, paddingBottom: spacing.sm },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.field,
  },
  searchInput: {
    flex: 1,
    paddingVertical: spacing.sm,
    fontFamily: fontFamily.regular,
    fontSize: 16,
    color: colors.ink,
  },
  empty: { textAlign: "center", marginTop: spacing.lg },
  groupTitle: { marginTop: spacing.lg, marginBottom: spacing.sm },
  group: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  groupSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  className: { width: 92 },
  chips: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: {
    minWidth: 48,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.field,
  },
  chipOn: { backgroundColor: colors.accent },
  chipPressed: { backgroundColor: colors.accentTint },
  chipText: { fontVariant: ["tabular-nums"] },
  card: { borderRadius: radius.lg, backgroundColor: colors.canvas, overflow: "hidden" },
  other: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingLeft: spacing.md, paddingRight: spacing.sm, minHeight: 64 },
  otherOn: { backgroundColor: colors.accentTint },
  otherText: { flex: 1, gap: 2, paddingVertical: spacing.sm, minHeight: 56, justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  shrink: { flexShrink: 1 },
  look: { paddingHorizontal: spacing.sm, paddingVertical: 1, borderRadius: radius.full, backgroundColor: colors.field },
  ask: {
    minHeight: 40,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.accentTint,
  },
  askOnTint: { backgroundColor: colors.surface },
  askQuiet: { backgroundColor: "transparent", paddingHorizontal: spacing.sm },
  pressed: { opacity: 0.6 },
});
