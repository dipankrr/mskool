import { memo, useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View, type KeyboardTypeOptions } from "react-native";
import { Image } from "expo-image";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { NAME_WIDTH, showCell, type Column, type ColumnKey } from "./cells";
import type { DraftFieldKey } from "@repo/contracts/student-draft";

const t = copy.addMany;
const ROW_H = 46;

export type Mark = "block" | "note";

export type GridRow = {
  id: string;
  label: string;
  values: Record<string, string>;
  sectionName?: string;
  photoUri?: string | null;
  /** Problem marks per column ("name" included). */
  marks: Partial<Record<string, Mark>>;
  state: "ready" | "fix" | "note";
};

export type Selection = { rowId: string; key: ColumnKey | "name" };

/**
 * The sheet (ADR-084, mockup C1): the name column pinned on the left, the
 * rest scrolling sideways. A tap selects a cell; the edit bar below edits it.
 */
export function SheetGrid({
  columns,
  rows,
  selected,
  onSelect,
  footer,
  bottomPad,
}: {
  columns: Column[];
  rows: GridRow[];
  selected: Selection | null;
  onSelect: (s: Selection) => void;
  footer?: React.ReactNode;
  bottomPad: number;
}) {
  const scroll = useRef<ScrollView>(null);
  const selectedIndex = selected ? rows.findIndex((r) => r.id === selected.rowId) : -1;
  // Keep the row being edited in view above the edit bar.
  useEffect(() => {
    if (selectedIndex >= 0) {
      scroll.current?.scrollTo({ y: Math.max(0, (selectedIndex - 2) * ROW_H), animated: true });
    }
  }, [selectedIndex]);

  return (
    <ScrollView
      ref={scroll}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: bottomPad }}
    >
      <View style={styles.table}>
        <View style={[styles.pinned, { width: NAME_WIDTH }]}>
          <View style={[styles.head, styles.cell]}>
            <ThemedText variant="caption" color={colors.muted}>
              {t.sheet.no} · Name
            </ThemedText>
          </View>
          {rows.map((r) => (
            <NameCell
              key={r.id}
              row={r}
              on={selected?.rowId === r.id && selected.key === "name"}
              rowOn={selected?.rowId === r.id}
              onPress={() => onSelect({ rowId: r.id, key: "name" })}
            />
          ))}
        </View>
        <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator>
          <View>
            <View style={styles.rowLine}>
              {columns.map((c) => (
                <View key={c.key} style={[styles.head, styles.cell, { width: c.width }]}>
                  <ThemedText variant="caption" color={colors.muted} numberOfLines={1}>
                    {c.label}
                  </ThemedText>
                </View>
              ))}
            </View>
            {rows.map((r) => (
              <RowCells
                key={r.id}
                row={r}
                columns={columns}
                selectedKey={selected?.rowId === r.id ? selected.key : null}
                onSelect={onSelect}
              />
            ))}
          </View>
        </ScrollView>
      </View>
      {footer}
    </ScrollView>
  );
}

const NameCell = memo(function NameCell({
  row,
  on,
  rowOn,
  onPress,
}: {
  row: GridRow;
  on: boolean;
  rowOn: boolean;
  onPress: () => void;
}) {
  const mark = row.marks.name;
  const dot =
    row.state === "fix" ? colors.tone.critical.fg : row.state === "note" ? colors.tone.caution.fg : colors.tone.positive.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.label} ${row.values.name || "empty"}`}
      onPress={onPress}
      style={[styles.cell, styles.nameCell, rowOn ? styles.rowOn : null, markStyle(mark), on ? styles.on : null]}
    >
      <View style={[styles.dot, { backgroundColor: dot }]} />
      <ThemedText variant="meta" style={styles.no}>
        {row.label}
      </ThemedText>
      <ThemedText variant="body" numberOfLines={1} style={styles.grow}>
        {row.values.name ?? ""}
      </ThemedText>
    </Pressable>
  );
});

const RowCells = memo(function RowCells({
  row,
  columns,
  selectedKey,
  onSelect,
}: {
  row: GridRow;
  columns: Column[];
  selectedKey: ColumnKey | "name" | null;
  onSelect: (s: Selection) => void;
}) {
  return (
    <View style={[styles.rowLine, selectedKey ? styles.rowOn : null]}>
      {columns.map((c) => {
        const on = selectedKey === c.key;
        const mark = row.marks[c.key];
        return (
          <Pressable
            key={c.key}
            accessibilityRole="button"
            accessibilityLabel={c.label}
            onPress={() => onSelect({ rowId: row.id, key: c.key })}
            style={[styles.cell, { width: c.width }, markStyle(mark), on ? styles.on : null]}
          >
            {c.key === "photo" ? (
              row.photoUri ? (
                <Image source={{ uri: row.photoUri }} style={styles.photo} contentFit="cover" />
              ) : (
                <View style={styles.photoEmpty}>
                  <AppIcon name="camera" size={14} color={colors.chevron} />
                </View>
              )
            ) : (
              <ThemedText variant="body" numberOfLines={1}>
                {c.key === "section" ? (row.sectionName ?? "") : showCell(c.key, row.values[c.key])}
              </ThemedText>
            )}
          </Pressable>
        );
      })}
    </View>
  );
});

function markStyle(mark: Mark | undefined) {
  return mark === "block" ? styles.block : mark === "note" ? styles.note : null;
}

/**
 * The edit bar (mockup C1): one cell at a time, with Previous / Next walking
 * the row, pickers for fixed answers, and Fill down / Set all for a column.
 */
export function EditBar({
  rowTitle,
  field,
  label,
  value,
  choices,
  keyboardType,
  placeholder,
  problem,
  unsure,
  onChange,
  onPrev,
  onNext,
  onDone,
  onFillDown,
  onSetAll,
  onChecked,
  onDeleteRow,
  children,
}: {
  rowTitle: string;
  field: DraftFieldKey | "name" | "section" | "photo";
  label: string;
  value: string;
  choices: { value: string; label: string }[] | null;
  keyboardType?: KeyboardTypeOptions;
  placeholder?: string;
  problem?: string | null;
  unsure?: boolean;
  onChange: (v: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onDone: () => void;
  onFillDown?: () => void;
  onSetAll?: () => void;
  onChecked?: () => void;
  onDeleteRow?: () => void;
  /** Replaces the input (the photo column). */
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.bar} testID="add-many-edit-bar">
      <View style={styles.barHead}>
        <View style={styles.grow}>
          <ThemedText variant="meta" numberOfLines={1}>
            {rowTitle}
          </ThemedText>
          <ThemedText variant="bodyStrong">{label}</ThemedText>
        </View>
        {onDeleteRow ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.edit.deleteRow}
            hitSlop={8}
            onPress={onDeleteRow}
            style={styles.iconBtn}
            testID="add-many-delete-row"
          >
            <AppIcon name="trash" size={18} color={colors.tone.critical.fg} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t.edit.prev} hitSlop={8} onPress={onPrev} style={styles.iconBtn}>
          <AppIcon name="chevronLeft" size={20} color={colors.ink} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t.edit.next} hitSlop={8} onPress={onNext} style={styles.iconBtn}>
          <AppIcon name="chevronRight" size={20} color={colors.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.edit.done}
          hitSlop={8}
          onPress={onDone}
          style={[styles.iconBtn, styles.doneBtn]}
          testID="add-many-edit-done"
        >
          <AppIcon name="check" size={18} color={colors.surface} />
        </Pressable>
      </View>

      {problem ? (
        <ThemedText variant="meta" color={colors.tone.critical.fg}>
          {problem}
        </ThemedText>
      ) : null}
      {unsure && onChecked ? (
        <View style={styles.unsure}>
          <ThemedText variant="meta" color={colors.tone.caution.fg} style={styles.grow}>
            {t.edit.unsure}
          </ThemedText>
          <CapsuleButton title={t.edit.checked} size="mini" variant="secondary" onPress={onChecked} />
        </View>
      ) : null}

      {children ??
        (choices ? (
          <View style={styles.choices}>
            {choices.map((c) => {
              const on = value.trim().toLowerCase() === c.value.toLowerCase() || showSame(field, value, c.value);
              return (
                <Pressable
                  key={c.value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => onChange(c.value)}
                  style={[styles.choice, on ? styles.choiceOn : null]}
                >
                  <ThemedText variant="chip" color={on ? colors.surface : colors.ink}>
                    {c.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <TextInput
            key={`${rowTitle}-${field}`}
            autoFocus
            value={value}
            onChangeText={onChange}
            placeholder={placeholder}
            placeholderTextColor={colors.muted}
            keyboardType={keyboardType}
            autoCapitalize={field === "email" ? "none" : "words"}
            autoCorrect={false}
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={onNext}
            style={styles.input}
            testID="add-many-edit-input"
          />
        ))}

      {onFillDown || onSetAll ? (
        <View style={styles.tools}>
          {onFillDown ? (
            <CapsuleButton title={t.edit.fillDown} size="mini" variant="secondary" icon="chevronDown" onPress={onFillDown} />
          ) : null}
          {onSetAll ? <CapsuleButton title={t.edit.setAll} size="mini" variant="secondary" icon="stack" onPress={onSetAll} /> : null}
          {value ? <CapsuleButton title={t.edit.clear} size="mini" variant="secondary" onPress={() => onChange("")} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function showSame(field: string, value: string, choice: string): boolean {
  if (field === "name" || field === "section" || field === "photo") return false;
  return showCell(field as DraftFieldKey, value) === choice || showCell(field as DraftFieldKey, value) === showCell(field as DraftFieldKey, choice);
}

const styles = StyleSheet.create({
  table: { flexDirection: "row", backgroundColor: colors.surface },
  pinned: {
    borderRightWidth: 1,
    borderRightColor: colors.hairline,
    backgroundColor: colors.surface,
    zIndex: 1,
  },
  rowLine: { flexDirection: "row" },
  head: { backgroundColor: colors.canvas, height: 34 },
  cell: {
    height: ROW_H,
    paddingHorizontal: spacing.sm,
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.hairline,
  },
  nameCell: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  rowOn: { backgroundColor: "rgba(16, 24, 40, 0.03)" },
  on: { borderWidth: 2, borderColor: colors.ink, borderRightColor: colors.ink, borderBottomColor: colors.ink },
  block: { backgroundColor: colors.tone.critical.bg },
  note: { backgroundColor: colors.tone.caution.bg },
  dot: { width: 6, height: 6, borderRadius: 3 },
  no: { width: 22 },
  grow: { flex: 1 },
  photo: { width: 34, height: 34, borderRadius: radius.full },
  photoEmpty: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.chevron,
    alignItems: "center",
    justifyContent: "center",
  },
  bar: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    boxShadow: "0 -8px 24px rgba(16, 24, 40, 0.12)",
  },
  barHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.field,
    alignItems: "center",
    justifyContent: "center",
  },
  doneBtn: { backgroundColor: colors.ink },
  unsure: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.tone.caution.bg,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  input: {
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.field,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    color: colors.ink,
  },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choice: {
    paddingHorizontal: spacing.lg,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.chip,
    justifyContent: "center",
  },
  choiceOn: { backgroundColor: colors.ink },
  tools: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
});
