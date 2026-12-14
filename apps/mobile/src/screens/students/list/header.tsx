import type { ReactNode, Ref } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { AppIcon, type AppIconName } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { copy } from "../../../lib/copy";
import { studentsListCopy as words } from "../../../lib/students-tab-copy";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";
import type { Missing } from "../roster-logic";

/** The part of the green header that slides away while scrolling. */
export const TITLE_HEIGHT = 46;
const SIDE = spacing.lg;
/** Header text grows with the phone's text size, up to what its boxes can hold. */
const GROW = 1.3;

export function TitleRow({
  onBack,
  meta,
  children,
}: {
  onBack?: () => void;
  meta: string | null;
  children?: ReactNode;
}) {
  return (
    <View style={styles.titleRow}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.common.back}
          hitSlop={6}
          onPress={onBack}
          style={styles.back}
          testID="screen-back"
        >
          <AppIcon name="chevronLeft" size={24} color={colors.onBand} />
        </Pressable>
      ) : null}
      <View style={styles.titleText}>
        <ThemedText
          variant="title"
          color={colors.onBand}
          numberOfLines={1}
          maxFontSizeMultiplier={GROW}
          accessibilityRole="header"
          style={styles.title}
          testID="students-title"
        >
          {copy.students.title}
        </ThemedText>
        {meta ? (
          <ThemedText
            variant="meta"
            color={colors.onBandMuted}
            numberOfLines={1}
            maxFontSizeMultiplier={GROW}
            style={styles.meta}
          >
            {meta}
          </ThemedText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** A round button on the green, for the header's quieter jobs. */
export function BandIconButton({
  icon,
  label,
  hint,
  badge = 0,
  size = 34,
  onPress,
  testID,
}: {
  icon: AppIconName;
  label: string;
  hint?: string;
  badge?: number;
  size?: 34 | 40;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={(44 - size) / 2}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        size === 34 ? styles.round : styles.square,
        badge > 0 ? styles.iconOn : null,
        pressed ? styles.dim : null,
      ]}
      testID={testID}
    >
      <AppIcon name={icon} size={20} color={badge > 0 ? colors.accentDeep : colors.onBand} />
      {badge > 0 ? (
        <View style={styles.badge}>
          <ThemedText
            variant="tab"
            color={colors.missing.fg}
            allowFontScaling={false}
            style={styles.badgeText}
          >
            {badge}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** `attach` hands the button to its menu, which opens under it. */
export function AddButton({ attach, onPress }: { attach: Ref<View>; onPress: () => void }) {
  return (
    <Pressable
      ref={attach}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={copy.students.add}
      accessibilityHint={words.addHint}
      hitSlop={5}
      onPress={onPress}
      style={({ pressed }) => [styles.add, pressed ? styles.dim : null]}
      testID="students-add"
    >
      <AppIcon name="add" size={20} color={colors.accentDeep} />
      <ThemedText variant="bodyStrong" color={colors.accentDeep} maxFontSizeMultiplier={GROW}>
        {words.add}
      </ThemedText>
    </Pressable>
  );
}

export function SearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (text: string) => void;
}) {
  return (
    <View style={styles.search}>
      <AppIcon name="search" size={20} color={colors.onBand} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={words.search}
        placeholderTextColor={colors.onBandMuted}
        selectionColor={colors.onBand}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="search"
        maxFontSizeMultiplier={GROW}
        accessibilityLabel={words.search}
        accessibilityHint={words.searchHint}
        style={styles.searchInput}
        testID="students-search"
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.students.clearSearch}
          hitSlop={12}
          onPress={() => onChange("")}
          testID="students-search-clear"
        >
          <AppIcon name="closeCircle" size={20} color={colors.onBand} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** White once it narrows the list; see-through while it shows everyone. */
export function PickerButton({
  attach,
  label,
  prompt,
  chosen,
  disabled = false,
  onPress,
  testID,
}: {
  attach: Ref<View>;
  label: string;
  /** What a screen reader hears before the value: "Choose a class". */
  prompt: string;
  chosen: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const color = chosen ? colors.ink : colors.onBand;
  return (
    <Pressable
      ref={attach}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={`${prompt}: ${label}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.picker,
        chosen ? styles.pickerOn : null,
        disabled ? styles.off : null,
        pressed ? styles.dim : null,
      ]}
      testID={testID}
    >
      <ThemedText
        variant="bodyStrong"
        color={color}
        numberOfLines={1}
        maxFontSizeMultiplier={GROW}
        style={styles.pickerLabel}
      >
        {label}
      </ThemedText>
      <AppIcon name="chevronDown" size={20} color={color} />
    </Pressable>
  );
}

export const CHIPS_HEIGHT = 42;

/**
 * Who is missing something, in the class being looked at. A tap shows only them.
 * Yellow, except "no section": nobody can mark that student's attendance, so it's red.
 */
export function MissingChips({
  counts,
  chosen,
  onToggle,
}: {
  counts: { key: Missing; count: number }[];
  chosen: Missing | null;
  onToggle: (key: Missing) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.chipsScroll}
      contentContainerStyle={styles.chips}
      testID="students-attention"
    >
      {counts.map(({ key, count }) => {
        const on = chosen === key;
        const urgent = key === "noSection";
        const fg = urgent ? colors.missing.urgentFg : colors.missing.fg;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`${count} ${words.missing[key]}`}
            accessibilityHint={on ? words.missingOnHint : words.missingHint}
            accessibilityState={{ selected: on }}
            hitSlop={{ top: 8, bottom: 6 }}
            onPress={() => onToggle(key)}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: urgent ? colors.missing.urgentBg : colors.missing.bg },
              on ? styles.chipOn : null,
              pressed ? styles.dim : null,
            ]}
            testID={`students-attention-${key}`}
          >
            <ThemedText
              variant="chip"
              color={fg}
              maxFontSizeMultiplier={GROW}
              style={styles.chipCount}
            >
              {count}
            </ThemedText>
            <ThemedText variant="chip" color={fg} maxFontSizeMultiplier={GROW}>
              {words.missing[key]}
            </ThemedText>
            {on ? <AppIcon name="close" size={16} color={fg} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function CountLine({
  total,
  detail,
  height,
  sort,
}: {
  total: string | null;
  detail: string | null;
  height: number;
  /** Null while searching, when the order isn't a choice. */
  sort: Sort | null;
}) {
  return (
    <View style={[styles.countLine, { height }]}>
      <ThemedText
        variant="meta"
        numberOfLines={1}
        maxFontSizeMultiplier={GROW}
        accessibilityLiveRegion="polite"
        style={styles.countText}
        testID="students-count"
      >
        <ThemedText variant="chip" maxFontSizeMultiplier={GROW} style={styles.countTotal}>
          {total ?? " "}
        </ThemedText>
        {total && detail ? detail : null}
      </ThemedText>
      {sort ? <SortButton {...sort} /> : null}
    </View>
  );
}

type Sort = { attach: Ref<View>; label: string; onPress: () => void };

function SortButton({ attach, label, onPress }: Sort) {
  return (
    <Pressable
      ref={attach}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={`${copy.students.list.sortTitle}: ${label}`}
      accessibilityHint={words.sortHint}
      hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
      onPress={onPress}
      style={({ pressed }) => [styles.sort, pressed ? styles.dim : null]}
      testID="students-sort"
    >
      <ThemedText variant="chip" maxFontSizeMultiplier={GROW} style={styles.sortText}>
        {label}
      </ThemedText>
      <AppIcon name="sort" size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.7 },
  titleRow: {
    height: TITLE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: SIDE,
  },
  back: {
    width: 32,
    height: 40,
    marginLeft: -spacing.sm,
    justifyContent: "center",
    alignItems: "center",
  },
  titleText: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  // Between the scale's 20 and 30: this header is a slim bar, not a page title.
  title: { fontSize: 24, flexShrink: 0 },
  meta: { flexShrink: 1, minWidth: 0 },
  iconButton: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.onBandWash,
  },
  round: { width: 34, height: 34, borderRadius: radius.full },
  square: { width: 40, height: 40, borderRadius: radius.sm },
  iconOn: { backgroundColor: colors.surface },
  badge: {
    position: "absolute",
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.missing.bg,
  },
  badgeText: { fontFamily: fontFamily.bold, lineHeight: 14 },
  add: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
  },
  search: {
    flex: 1,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
    backgroundColor: colors.onBandWash,
  },
  searchInput: {
    flex: 1,
    height: "100%",
    padding: 0,
    color: colors.onBand,
    fontFamily: fontFamily.medium,
    fontSize: fontSize.body,
    // A browser rings the bare input inside the box we already draw.
    outlineStyle: "solid",
    outlineWidth: 0,
  },
  picker: {
    flex: 1,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.onBandWash,
  },
  pickerOn: { backgroundColor: colors.surface },
  pickerLabel: { flex: 1 },
  off: { opacity: 0.55 },
  chipsScroll: { height: CHIPS_HEIGHT, flexGrow: 0 },
  chips: { alignItems: "flex-end", gap: spacing.sm, paddingHorizontal: SIDE },
  chip: {
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: "transparent",
  },
  chipOn: { borderColor: colors.ink },
  chipCount: { fontFamily: fontFamily.bold },
  countLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: SIDE,
  },
  countText: { flex: 1 },
  countTotal: { fontFamily: fontFamily.bold },
  sort: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 },
  sortText: { fontFamily: fontFamily.medium },
});
