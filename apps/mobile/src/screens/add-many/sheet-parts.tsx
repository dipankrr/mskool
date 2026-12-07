import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { Mini } from "./sheet-grid";

/** The sheet's top: back, "Class 5 · B", a Draft/Saved pill with a status line, and Columns. */
export function SheetHeader({
  title,
  pill,
  status,
  statusTone,
  onColumns,
  onImport,
  testID,
}: {
  title: string;
  pill: "draft" | "saved";
  status: string;
  statusTone?: "critical";
  onColumns: () => void;
  /** Opens the import choices (Excel or a paper register) beside the icon; the draft sheet only. */
  onImport?: (at: { x: number; y: number }) => void;
  testID: string;
}) {
  const p = pill === "draft" ? colors.tone.caution : colors.tone.positive;
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.common.back}
        hitSlop={8}
        onPress={() => router.back()}
        style={styles.back}
        testID="screen-back"
      >
        <AppIcon name="chevronLeft" size={22} color={colors.ink} />
      </Pressable>
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={1} testID={testID}>
          {title}
        </ThemedText>
        <View style={styles.metaRow}>
          <View style={[styles.pill, { backgroundColor: p.bg }]}>
            <ThemedText style={[styles.pillText, { color: p.fg }]}>
              {pill === "draft" ? copy.addMany.sheet.draftPill : copy.addMany.sheet.savedPill}
            </ThemedText>
          </View>
          <ThemedText
            variant="meta"
            numberOfLines={1}
            color={statusTone ? colors.tone.critical.fg : undefined}
            style={styles.grow}
          >
            {status}
          </ThemedText>
        </View>
      </View>
      {onImport ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.addMany.sheet.import}
          hitSlop={6}
          onPress={(e) => onImport({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
          style={({ pressed }) => [styles.iconBtn, pressed ? styles.iconBtnOn : null]}
          testID="add-many-import"
        >
          <AppIcon name="upload" size={18} color={colors.ink} />
        </Pressable>
      ) : null}
      <Mini label={copy.addMany.sheet.columns} onPress={onColumns} testID="add-many-columns" />
    </View>
  );
}

/** The mockup's `.ptab`: two halves in a pill. */
export function Segment<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; icon?: AppIconName; badge?: number; badgeTone?: "amber" | "muted" }[];
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.ptab}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.ptabItem, on ? styles.ptabOn : null]}
            testID={`add-many-tab-${o.value}`}
          >
            {o.icon ? <AppIcon name={o.icon} size={15} color={on ? colors.ink : colors.muted} /> : null}
            <ThemedText style={[styles.ptabText, on ? styles.ptabTextOn : null]}>{o.label}</ThemedText>
            {o.badge !== undefined ? (
              o.badgeTone === "amber" && o.badge > 0 ? (
                <View style={styles.badge}>
                  <ThemedText style={styles.badgeText}>{o.badge}</ThemedText>
                </View>
              ) : (
                <ThemedText style={styles.ptabText}>{o.badge}</ThemedText>
              )
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Filter chips over the sheet: All, each page, New. */
export function Chips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
}) {
  if (options.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipsWrap}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.chip, on ? styles.chipOn : null]}
          >
            <ThemedText style={[styles.chipText, on ? styles.chipTextOn : null]}>{o.label}</ThemedText>
            {o.count !== undefined ? (
              <ThemedText style={[styles.chipCount, on ? styles.chipTextOn : null]}>{o.count}</ThemedText>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** "Set all…": one value for the whole column. */
export function SetAllSheet({
  label,
  count,
  choices,
  onApply,
  onClose,
}: {
  label: string;
  count: number;
  choices: { value: string; label: string }[] | null;
  onApply: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(choices?.[0]?.value ?? "");
  return (
    <FormSheet
      title={copy.addMany.columnMenu.setAllTitle(label)}
      onClose={onClose}
      testIDPrefix="add-many-set-all"
      footer={
        <CapsuleButton
          title={copy.addMany.columnMenu.apply(count)}
          disabled={!value.trim() || count === 0}
          onPress={() => {
            onApply(value);
            onClose();
          }}
          testID="add-many-set-all-apply"
        />
      }
    >
      {choices ? (
        <View style={styles.setChoices}>
          {choices.map((c) => (
            <Mini key={c.value} label={c.label} dark={value === c.value} onPress={() => setValue(c.value)} />
          ))}
        </View>
      ) : (
        <TextInput
          autoFocus
          value={value}
          onChangeText={setValue}
          autoCorrect={false}
          style={styles.setInput}
          placeholderTextColor={colors.chevron}
          testID="add-many-set-all-input"
        />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
  },
  back: { width: 32, height: 44, justifyContent: "center" },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnOn: { opacity: 0.6 },
  grow: { flex: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  pill: { paddingHorizontal: 8, height: 20, borderRadius: radius.full, justifyContent: "center" },
  pillText: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold },
  ptab: {
    flexDirection: "row",
    backgroundColor: colors.field,
    borderRadius: radius.full,
    padding: 3,
    gap: 2,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  ptabItem: {
    flex: 1,
    height: 34,
    borderRadius: radius.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  ptabOn: { backgroundColor: colors.surface, boxShadow: "0 1px 2px rgba(16, 24, 40, 0.1)" },
  ptabText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.muted },
  ptabTextOn: { color: colors.ink },
  badge: { backgroundColor: colors.tone.caution.fg, borderRadius: radius.full, paddingHorizontal: 6, minWidth: 20, alignItems: "center" },
  badgeText: { fontSize: fontSize.micro, fontFamily: fontFamily.bold, color: colors.surface },
  chipsWrap: { flexGrow: 0 },
  chips: { gap: 6, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink },
  chipCount: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, color: colors.muted },
  chipTextOn: { color: colors.surface },
  setChoices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, paddingVertical: spacing.md },
  setInput: {
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.field,
    paddingHorizontal: spacing.md,
    fontSize: fontSize.callout,
    fontFamily: fontFamily.semibold,
    color: colors.ink,
    marginVertical: spacing.md,
  },
});
