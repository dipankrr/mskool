import { useRef, useState } from "react";
import type { Ref } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { copy } from "../../../lib/copy";
import { feesListCopy as words } from "../../../lib/fees-list-copy";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";
import { owesLabel, SHOWS, type DueMonth, type Show } from "./logic";

/** Header text grows with the phone's text size, up to what its boxes can hold. */
const GROW = 1.25;

export function TitleRow({
  title,
  meta,
  onBack,
}: {
  title: string;
  meta: string | null;
  onBack: () => void;
}) {
  return (
    <View style={styles.titleRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.common.back}
        hitSlop={{ left: 6, right: 4 }}
        onPress={onBack}
        style={({ pressed }) => [styles.back, pressed ? styles.dim : null]}
        testID="screen-back"
      >
        <AppIcon name="chevronLeft" size={24} color={colors.onFeesTop} />
      </Pressable>
      <View style={styles.titleText}>
        <ThemedText
          variant="title"
          color={colors.onFeesTop}
          numberOfLines={1}
          maxFontSizeMultiplier={GROW}
          accessibilityRole="header"
          style={styles.title}
          testID="fees-list-title"
        >
          {title}
        </ThemedText>
        {meta ? (
          <ThemedText
            variant="meta"
            color={colors.onFeesTopMuted}
            numberOfLines={1}
            maxFontSizeMultiplier={GROW}
            style={styles.meta}
          >
            {meta}
          </ThemedText>
        ) : null}
      </View>
    </View>
  );
}

export function SearchField({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (text: string) => void;
  autoFocus: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  return (
    <View style={[styles.search, focused ? styles.searchOn : null]}>
      <AppIcon name="search" size={20} color={colors.onFeesTop} />
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        placeholder={words.search}
        placeholderTextColor={colors.onFeesTopMuted}
        selectionColor={colors.accent}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="search"
        maxLength={100}
        maxFontSizeMultiplier={GROW}
        accessibilityLabel={words.search}
        accessibilityHint={words.searchHint}
        style={styles.searchInput}
        testID="fees-list-search"
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.clearSearch}
          hitSlop={4}
          onPress={() => {
            onChange("");
            input.current?.focus();
          }}
          style={styles.searchClear}
          testID="fees-list-search-clear"
        >
          <AppIcon name="closeCircle" size={20} color={colors.onFeesTop} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function PickerButton({
  attach,
  label,
  prompt,
  open,
  disabled = false,
  onPress,
  testID,
}: {
  attach: Ref<View>;
  label: string;
  /** What a screen reader hears before the value: "Choose a class". */
  prompt: string;
  open: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const color = disabled ? colors.onFeesTopMuted : colors.ink;
  return (
    <Pressable
      ref={attach}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={`${prompt}: ${label}`}
      accessibilityState={{ disabled, expanded: open }}
      disabled={disabled}
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.picker,
        disabled ? styles.pickerOff : null,
        pressed ? styles.dim : null,
      ]}
      testID={testID}
    >
      <ThemedText
        color={color}
        numberOfLines={1}
        maxFontSizeMultiplier={GROW}
        style={styles.pickerLabel}
      >
        {label}
      </ThemedText>
      <AppIcon name={open ? "chevronUp" : "chevronDown"} size={18} color={color} />
    </Pressable>
  );
}

/**
 * Who to show. "Not billed" is there only when somebody is, and always red: no
 * dues are being made for them, so the school is losing that money unseen.
 */
export function ShowChips({
  show,
  month,
  counts,
  onChoose,
}: {
  show: Show;
  month: DueMonth | null;
  /** Null until known. */
  counts: Record<Show, number | null>;
  onChoose: (show: Show) => void;
}) {
  const scroller = useRef<ScrollView>(null);
  const placed = useRef(show === "all");
  const shown = SHOWS.filter(
    (key) => key !== "not_billed" || show === key || (counts.not_billed ?? 0) > 0,
  );
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.chipsScroll}
      contentContainerStyle={styles.chips}
      testID="fees-list-show"
    >
      {shown.map((key) => {
        const on = show === key;
        const red = key === "not_billed";
        const dated = key === "owes" && month !== null;
        const label = key === "owes" ? owesLabel(month) : words.show[key];
        const count = counts[key];
        const fg = on || red ? colors.onAccent : colors.ink;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={count === null ? label : `${label}, ${words.count(count)}`}
            accessibilityHint={dated ? words.clearMonth : undefined}
            accessibilityState={{ selected: on }}
            hitSlop={{ top: 8 }}
            onPress={() => {
              placed.current = true;
              onChoose(key);
            }}
            // A link can open on a chip that is off the side of a narrow phone.
            onLayout={({ nativeEvent }) => {
              if (!on || placed.current) return;
              // Counts widen the chips before it, so it is only settled once they are in.
              placed.current = count !== null;
              scroller.current?.scrollTo({
                x: Math.max(0, nativeEvent.layout.x - PEEK),
                animated: false,
              });
            }}
            style={({ pressed }) => [
              styles.chip,
              on ? styles.chipOn : null,
              red ? styles.chipRed : null,
              red && on ? styles.chipRedOn : null,
              pressed ? styles.dim : null,
            ]}
            testID={`fees-list-show-${key}`}
          >
            <ThemedText color={fg} maxFontSizeMultiplier={GROW} style={styles.chipText}>
              {label}
            </ThemedText>
            {count === null ? null : (
              <ThemedText
                color={red ? colors.onAccent : on ? colors.onBandMuted : colors.muted}
                maxFontSizeMultiplier={GROW}
                style={styles.chipCount}
              >
                {count}
              </ThemedText>
            )}
            {dated ? <AppIcon name="close" size={16} color={fg} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export type ListView = "list" | "year";

export function CountLine({
  text,
  sortRef,
  sortLabel,
  sortSpoken,
  onSort,
  view,
  onView,
}: {
  text: string;
  sortRef: Ref<View>;
  sortLabel: string;
  /** The order in full, when the label is cut to one word. */
  sortSpoken: string;
  onSort: () => void;
  view: ListView;
  onView: (view: ListView) => void;
}) {
  return (
    <View style={styles.countLine}>
      <ThemedText
        variant="meta"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={GROW}
        accessibilityLiveRegion="polite"
        style={styles.count}
        testID="fees-list-count"
      >
        {text}
      </ThemedText>
      <Pressable
        ref={sortRef}
        collapsable={false}
        accessibilityRole="button"
        accessibilityLabel={`${words.sort}: ${sortSpoken}`}
        onPress={onSort}
        style={({ pressed }) => [styles.sort, pressed ? styles.dim : null]}
        testID="fees-list-sort"
      >
        <AppIcon name="sort" size={16} color={colors.accent} />
        <ThemedText color={colors.accent} maxFontSizeMultiplier={GROW} style={styles.sortText}>
          {sortLabel}
        </ThemedText>
      </Pressable>
      <View style={styles.views} accessibilityRole="radiogroup">
        {(["list", "year"] as const).map((id) => (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={id === "list" ? words.listView : words.yearView}
            accessibilityState={{ checked: view === id }}
            hitSlop={id === "list" ? { top: 8, bottom: 8, left: 5 } : { top: 8, bottom: 8, right: 16 }}
            onPress={() => onView(id)}
            style={[styles.view, view === id ? styles.viewOn : null]}
            testID={`fees-list-view-${id}`}
          >
            <AppIcon
              name={id === "list" ? "viewCompact" : "viewYear"}
              size={16}
              color={view === id ? colors.accent : colors.muted}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** How much of the chip before stays in sight, so the row reads as one that scrolls. */
const PEEK = 48;
/** The mockup's corner for every box on the mint, between the scale's 12 and 14. */
const BOX = { height: 42, borderRadius: 13 } as const;

const styles = StyleSheet.create({
  dim: { opacity: 0.7 },
  titleRow: { height: 48, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  back: {
    width: 40,
    height: 44,
    marginLeft: -10,
    alignItems: "center",
    justifyContent: "center",
  },
  titleText: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  // Between the scale's 20 and 30: this header is a slim bar, not a page title.
  title: { fontSize: 24, letterSpacing: -0.4, flexShrink: 0 },
  meta: { flexShrink: 1, minWidth: 0 },
  search: {
    ...BOX,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 14,
    paddingRight: spacing.xs,
    backgroundColor: colors.onFeesTopWash,
  },
  searchOn: { boxShadow: `0 0 0 2px ${colors.onFeesTop}` },
  searchInput: {
    flex: 1,
    height: "100%",
    padding: 0,
    color: colors.onFeesTop,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.callout,
    // A browser rings the bare input inside the box we already draw.
    outlineStyle: "solid",
    outlineWidth: 0,
  },
  searchClear: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  picker: {
    ...BOX,
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingLeft: 14,
    paddingRight: spacing.md,
    backgroundColor: colors.surface,
  },
  pickerOff: { backgroundColor: colors.onFeesTopWash },
  pickerLabel: { flex: 1, fontSize: fontSize.callout, fontFamily: fontFamily.semibold },
  chipsScroll: { height: 48, flexGrow: 0 },
  chips: { alignItems: "flex-end", gap: 6, paddingHorizontal: spacing.lg },
  chip: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    boxShadow: `inset 0 0 0 1px ${colors.hairline}`,
  },
  chipOn: { backgroundColor: colors.ink, boxShadow: "none" },
  chipRed: { backgroundColor: colors.missing.urgentBg, boxShadow: "none" },
  chipRedOn: { boxShadow: `inset 0 0 0 2px ${colors.ink}` },
  chipText: { fontSize: fontSize.small, fontFamily: fontFamily.medium },
  chipCount: {
    fontSize: fontSize.small,
    fontFamily: fontFamily.semibold,
    fontVariant: ["tabular-nums"],
  },
  countLine: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 18,
    paddingRight: spacing.lg,
  },
  count: { flex: 1, fontVariant: ["tabular-nums"] },
  sort: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 },
  sortText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold },
  views: {
    flexDirection: "row",
    padding: spacing.xxs,
    borderRadius: 10,
    backgroundColor: colors.field,
  },
  view: { width: 30, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  viewOn: { backgroundColor: colors.surface },
});
