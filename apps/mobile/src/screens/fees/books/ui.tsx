import type { ReactElement, ReactNode } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon, type AppIconName } from "../../../components/app-icon";
import { ThemedText } from "../../../components/themed-text";
import { copy } from "../../../lib/copy";
import { feesBooksCopy as words } from "../../../lib/fees-books-copy";
import { monthShortOf } from "../../../lib/fees";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../../theme/tokens";

/**
 * The page behind Payments and the Ledger: back, the title and its actions on
 * one line, then a list of day cards. `head` is an element, not a component, so
 * a search field in it keeps its focus while the list changes.
 */
export function BookPage<T>({
  title,
  sub,
  actions,
  head,
  days,
  dayKey,
  renderDay,
  foot,
  onEnd,
  onRefresh,
  refreshing = false,
  testID,
}: {
  title: string;
  sub?: string;
  actions?: ReactNode;
  head: ReactElement;
  days: readonly T[];
  dayKey: (day: T) => string;
  renderDay: (day: T) => ReactElement;
  foot?: ReactElement | null;
  onEnd?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  testID: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView style={styles.page} edges={["top"]}>
      <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList
          data={days}
          keyExtractor={dayKey}
          renderItem={({ item }) => <View style={styles.day}>{renderDay(item)}</View>}
          ListHeaderComponent={
            <>
              <View style={styles.titleRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={copy.common.back}
                  onPress={() => (router.canGoBack() ? router.back() : router.replace("/fees"))}
                  style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
                  testID="screen-back"
                >
                  <AppIcon name="chevronLeft" size={24} color={colors.ink} />
                </Pressable>
                <View style={styles.grow}>
                  <ThemedText accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.title} testID={`${testID}-title`}>
                    {title}
                  </ThemedText>
                  {sub ? (
                    <ThemedText variant="meta" numberOfLines={2} maxFontSizeMultiplier={1.3}>
                      {sub}
                    </ThemedText>
                  ) : null}
                </View>
                {actions}
              </View>
              {head}
            </>
          }
          ListFooterComponent={foot}
          keyboardShouldPersistTaps="handled"
          onEndReached={onEnd}
          onEndReachedThreshold={0.6}
          contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}
          refreshControl={
            onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} colors={[colors.accent]} /> : undefined
          }
          testID={testID}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A light green button: the days shown ("December ⌄"), or Share. Without a label it is round. */
export function TopPill({ label, icon, say, after, onPress, testID }: { label?: string; icon?: AppIconName; say?: string; after?: AppIconName; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say ?? label}
      hitSlop={3}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, label ? null : styles.pillRound, pressed ? styles.pillPressed : null]}
      testID={testID}
    >
      {icon ? <AppIcon name={icon} size={18} color={colors.accentDeep} /> : null}
      {label ? (
        <ThemedText color={colors.accentDeep} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.pillText}>
          {label}
        </ThemedText>
      ) : null}
      {after ? <AppIcon name={after} size={16} color={colors.accentDeep} /> : null}
    </Pressable>
  );
}

/**
 * The tabs of a money list: a white bar with one flat green part, and how many
 * are behind each tab beside its name.
 */
export function BookTabs<T extends string>({ value, options, onChange, testID }: { value: T; options: readonly { value: T; label: string; count?: number }[]; onChange: (next: T) => void; testID: string }) {
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {options.map((option, index) => {
        const on = option.value === value;
        const beforeOn = options[index - 1]?.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            hitSlop={{ top: 5, bottom: 5 }}
            accessibilityLabel={option.count === undefined ? option.label : `${option.label}, ${option.count}`}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync();
              onChange(option.value);
            }}
            style={({ pressed }) => [styles.tab, on ? styles.tabOn : null, pressed && !on ? styles.pressed : null]}
            testID={`${testID}-${option.value}`}
          >
            {index > 0 && !on && !beforeOn ? <View style={styles.tabLine} /> : null}
            <ThemedText color={on ? colors.onAccent : colors.ink} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.tabLabel}>
              {option.label}
            </ThemedText>
            {option.count === undefined ? null : (
              <ThemedText color={on ? colors.onAccent : colors.muted} numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.tabCount}>
                {option.count}
              </ThemedText>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The blue calendar tile that heads a day. `plain`: white, for a day bar that has its own colour. */
export function DateTile({ date, plain }: { date: string; plain?: boolean }) {
  return (
    <View style={[styles.date, plain ? styles.onBar : null]}>
      <ThemedText color={colors.blueTile.fg} allowFontScaling={false} style={styles.dateDay}>
        {Number(date.slice(8, 10))}
      </ThemedText>
      <ThemedText color={colors.blueTile.fg} allowFontScaling={false} style={styles.dateMonth}>
        {monthShortOf(date)}
      </ThemedText>
    </View>
  );
}

export type EntryTone = keyof typeof colors.entry;
/** An amount on its light tile. */
export function MoneyTile({ tone, big, plain, children, testID }: { tone: EntryTone; big?: boolean; plain?: boolean; children: string; testID?: string }) {
  const { fg, bg } = colors.entry[tone];
  return (
    <View style={[styles.money, { backgroundColor: plain ? colors.surface : bg }]}>
      <ThemedText color={fg} numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.moneyText, big ? styles.moneyBig : null]} testID={testID}>
        {children}
      </ThemedText>
    </View>
  );
}

/** A receipt number, in blue so the eye finds it. */
export function ReceiptChip({ children, testID }: { children: string; testID?: string }) {
  return (
    <View style={styles.receipt}>
      <ThemedText color={colors.blueTile.fg} numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.receiptText} testID={testID}>
        {children}
      </ThemedText>
    </View>
  );
}

export function Finder({ value, onChange, placeholder, filterOn, onFilter, testID }: { value: string; onChange: (next: string) => void; placeholder: string; filterOn?: boolean; onFilter?: () => void; testID: string }) {
  return (
    <View style={styles.finder}>
      <View style={styles.search}>
        <AppIcon name="search" size={20} color={colors.muted} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={placeholder}
          maxFontSizeMultiplier={1.3}
          style={styles.input}
          testID={`${testID}-search`}
        />
        {value ? (
          <Pressable accessibilityRole="button" accessibilityLabel={words.clearSearch} onPress={() => onChange("")} style={styles.clear} testID={`${testID}-search-clear`}>
            <AppIcon name="close" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {onFilter ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.filter}
          accessibilityState={{ selected: filterOn }}
          onPress={onFilter}
          style={({ pressed }) => [styles.filter, filterOn ? styles.filterOn : null, pressed ? styles.dim : null]}
          testID={`${testID}-filter`}
        >
          <AppIcon name="filter" size={20} color={filterOn ? colors.onAccent : colors.ink} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** What the list is narrowed to; a tap takes one away. */
export function FilterChips({ chips, onRemove, testID }: { chips: readonly { id: string; label: string }[]; onRemove: (id: string) => void; testID: string }) {
  if (!chips.length) return null;
  return (
    <View style={styles.chips}>
      {chips.map((chip) => (
        <Pressable
          key={chip.id}
          accessibilityRole="button"
          accessibilityLabel={words.removeFilter(chip.label)}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => onRemove(chip.id)}
          style={({ pressed }) => [styles.chip, pressed ? styles.dim : null]}
          testID={`${testID}-${chip.id}`}
        >
          <ThemedText variant="chip" color={colors.accentDeep} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {chip.label}
          </ThemedText>
          <AppIcon name="close" size={14} color={colors.accentDeep} />
        </Pressable>
      ))}
    </View>
  );
}

/** A choice in a sheet: a box when several can be on, a circle when one can. */
export function PickRow({ label, sub, on, many, color, onPress, testID }: { label: string; sub?: string; on: boolean; many?: boolean; color?: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole={many ? "checkbox" : "radio"}
      accessibilityState={many ? { checked: on } : { selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.pick, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <View style={[styles.mark, many ? styles.markBox : null, on ? (many ? styles.markBoxOn : styles.markOn) : null]}>
        {many && on ? <AppIcon name="check" size={16} color={colors.onAccent} /> : null}
      </View>
      <View style={styles.grow}>
        <ThemedText variant="name" color={color} numberOfLines={2} maxFontSizeMultiplier={1.3}>
          {label}
        </ThemedText>
        {sub ? (
          <ThemedText variant="meta" maxFontSizeMultiplier={1.3}>
            {sub}
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

export const cardStyle = { marginHorizontal: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface, overflow: "hidden" } as const;

/** Behind a day's date and total, so it reads apart from the rows under it. */
export const dayBar = { backgroundColor: "#E9F1FA" } as const;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  day: { marginTop: spacing.md },
  titleRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingLeft: spacing.xs, paddingRight: spacing.lg },
  back: { width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  grow: { flex: 1, minWidth: 0 },
  title: { fontSize: fontSize.title, fontFamily: fontFamily.semibold, letterSpacing: -0.3, color: colors.ink },
  pressed: { backgroundColor: colors.canvas },
  dim: { opacity: 0.6 },
  pill: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 14, borderRadius: radius.full, borderWidth: 1, borderColor: "#BFE0CD", backgroundColor: colors.accentTint },
  pillRound: { width: 40, paddingHorizontal: 0 },
  pillPressed: { backgroundColor: colors.accentStrong },
  pillText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold },
  tabs: { flexDirection: "row", marginTop: spacing.md, marginHorizontal: spacing.lg, padding: 3, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface },
  tab: { flexGrow: 1, flexShrink: 1, minHeight: 34, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 9, paddingHorizontal: 4 },
  tabOn: { backgroundColor: colors.accent },
  tabLine: { position: "absolute", left: 0, top: 9, bottom: 9, width: 1, backgroundColor: colors.cardLine },
  tabLabel: { fontSize: fontSize.small, fontFamily: fontFamily.semibold },
  tabCount: { fontSize: fontSize.fine, fontFamily: fontFamily.medium, fontVariant: ["tabular-nums"] },
  date: { width: 46, borderRadius: 11, paddingTop: 5, paddingBottom: 6, alignItems: "center", backgroundColor: colors.blueTile.bg },
  onBar: { backgroundColor: colors.surface },
  dateDay: { fontSize: 20, lineHeight: 23, fontFamily: fontFamily.semibold, letterSpacing: -0.4 },
  dateMonth: { fontSize: 12, lineHeight: 14, fontFamily: fontFamily.medium },
  money: { borderRadius: 8, paddingVertical: 3, paddingHorizontal: 8 },
  moneyText: { fontSize: fontSize.callout, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"] },
  moneyBig: { fontSize: 17 },
  receipt: { alignSelf: "flex-start", marginTop: 2, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: colors.blueTile.bg },
  receiptText: { fontSize: fontSize.caption, lineHeight: 17, fontFamily: fontFamily.medium },
  finder: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md, marginHorizontal: spacing.lg },
  search: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingLeft: 14, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface },
  input: { flex: 1, minWidth: 0, minHeight: 46, fontFamily: fontFamily.regular, fontSize: fontSize.body, color: colors.ink },
  clear: { width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center" },
  filter: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface },
  filterOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: 10, marginHorizontal: spacing.lg },
  chip: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 14, paddingRight: 11, borderRadius: radius.full, borderWidth: 1, borderColor: "#BFE0CD", backgroundColor: colors.accentTint },
  pick: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 7, paddingHorizontal: spacing.xl },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  markOn: { borderWidth: 7, borderColor: colors.accent },
  markBox: { borderRadius: 6 },
  markBoxOn: { borderColor: colors.accent, backgroundColor: colors.accent },
});
