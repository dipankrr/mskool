import { memo, useEffect, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from "react-native";
import { Image } from "expo-image";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { readDate } from "@repo/contracts/student-draft";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { isoToLocalDate, localDateToIso } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { NAME_WIDTH, showCell, type Column, type ColumnKey } from "./cells";

const t = copy.addMany;
const ROW_H = 42;
const HEAD_H = 36;

/** red: blocks the save; amber: the chatbot wasn't sure. */
export type Mark = "red" | "amber";

export type GridRow = {
  id: string;
  /** "1·3" (page · line) for rows read from paper, else the row number. */
  lead: string;
  values: Record<string, string>;
  sectionName?: string;
  photoUri?: string | null;
  /** Problem marks per column ("name" included). */
  marks: Partial<Record<string, Mark>>;
};

export type Selection = { rowId: string; key: ColumnKey | "name" };

const sameFlat = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
};
const sameRow = (a: GridRow, b: GridRow) =>
  a.id === b.id &&
  a.lead === b.lead &&
  a.sectionName === b.sectionName &&
  a.photoUri === b.photoUri &&
  (a.values === b.values || sameFlat(a.values, b.values)) &&
  sameFlat(a.marks, b.marks);

/**
 * The screens build fresh row objects on every draw; a row that hasn't
 * changed keeps its old object here, so its cells (memo) don't draw again.
 * Without this every keystroke, sync or query update redrew the whole sheet.
 */
function useSteadyRows(rows: GridRow[]): GridRow[] {
  // "Adjust state while rendering": the last input and what we made of it.
  const [last, setLast] = useState<{ from: GridRow[]; out: GridRow[] }>({ from: rows, out: rows });
  if (last.from === rows) return last.out;
  const old = new Map(last.out.map((r) => [r.id, r]));
  const out = rows.map((r) => {
    const o = old.get(r.id);
    return o && sameRow(o, r) ? o : r;
  });
  setLast({ from: rows, out });
  return out;
}

const columnSig = (cs: Column[]) => cs.map((c) => `${c.key}:${c.width}:${c.label}`).join("|");

function useSteadyColumns(columns: Column[]): Column[] {
  const [last, setLast] = useState(columns);
  if (last !== columns && columnSig(last) !== columnSig(columns)) {
    setLast(columns);
    return columns;
  }
  return last;
}

/** A handler that keeps one identity while always calling the newest one. */
function useSteady<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  const [steady] = useState(() => (...args: A) => ref.current(...args));
  return steady;
}

/**
 * The sheet (ADR-084, mockup C1/D1): Excel-like. The name column stays
 * pinned while the rest slides sideways; the header row stays on top while
 * the rows scroll. A tap selects a cell for the field bar; the row's number
 * opens the whole row (C4); a column's header opens its menu.
 */
export function SheetGrid({
  columns: freshColumns,
  rows: freshRows,
  selected,
  onSelect: freshSelect,
  onOpenRow: freshOpenRow,
  onColumn,
  footer,
  bottomPad,
  pinned = true,
  onNameHead,
  onScrollDir,
}: {
  columns: Column[];
  rows: GridRow[];
  selected: Selection | null;
  onSelect: (s: Selection) => void;
  onOpenRow: (rowId: string) => void;
  onColumn?: (key: ColumnKey, at: { x: number; y: number }) => void;
  footer?: React.ReactNode;
  bottomPad: number;
  /** Name stays put while the rest slides sideways; unpinned it slides with them. */
  pinned?: boolean;
  /** The Name header was pressed (its menu: pin or unpin). */
  onNameHead?: (at: { x: number; y: number }) => void;
  /** Which way the rows are being scrolled, for hiding the footer on the way down. */
  onScrollDir?: (dir: "down" | "up") => void;
}) {
  const lastY = useRef(0);
  const rows = useSteadyRows(freshRows);
  const columns = useSteadyColumns(freshColumns);
  const onSelect = useSteady(freshSelect);
  const onOpenRow = useSteady(freshOpenRow);
  const vertical = useRef<ScrollView>(null);
  const head = useRef<ScrollView>(null);
  const selectedIndex = selected ? rows.findIndex((r) => r.id === selected.rowId) : -1;

  // Keep the row being edited in view, a little below the header.
  useEffect(() => {
    if (selectedIndex < 0) return;
    // After the frame, so a row just added is laid out before we scroll to it.
    const id = setTimeout(
      () => vertical.current?.scrollTo({ y: Math.max(0, (selectedIndex - 2) * ROW_H), animated: true }),
      60,
    );
    return () => clearTimeout(id);
  }, [selectedIndex]);

  const selectedKey = selected?.key ?? null;

  // …and its column, sliding the sheet sideways when the cell is off-screen.
  const across = useRef<ScrollView>(null);
  const scrollX = useRef(0);
  const viewW = useRef(0);
  useEffect(() => {
    if (!selectedKey || selectedKey === "name") return;
    let left = pinned ? 0 : NAME_WIDTH;
    for (const c of columns) {
      if (c.key === selectedKey) {
        const right = left + c.width;
        const x = left < scrollX.current ? left : right > scrollX.current + viewW.current ? right - viewW.current : null;
        if (x !== null) across.current?.scrollTo({ x: Math.max(0, x), animated: true });
        return;
      }
      left += c.width;
    }
  }, [selectedKey, columns, pinned]);

  // Pinning moves the name in or out of the sliding part: start that part from its left edge.
  useEffect(() => {
    across.current?.scrollTo({ x: 0, animated: false });
    head.current?.scrollTo({ x: 0, animated: false });
    scrollX.current = 0;
  }, [pinned]);

  const nameHead = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Name column"
      disabled={!onNameHead}
      onPress={(e) => onNameHead?.({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
      style={[styles.th, styles.nameCol, pinned ? styles.pinShadow : null, styles.thName]}
      testID="add-many-col-name"
    >
      <ThemedText style={[styles.thText, styles.lead]}>#</ThemedText>
      <ThemedText style={styles.thText}>
        NAME{onNameHead ? " ▾" : ""}
      </ThemedText>
    </Pressable>
  );
  const nameBody = (
    <View style={[styles.nameColWrap, pinned ? styles.pinShadow : null]}>
      {rows.map((r) => (
        <NameCell
          key={r.id}
          row={r}
          on={selected?.rowId === r.id && selectedKey === "name"}
          onSelect={onSelect}
          onOpenRow={onOpenRow}
        />
      ))}
    </View>
  );

  return (
    <View style={styles.sheet}>
      <View style={styles.headRow}>
        {pinned ? nameHead : null}
        <ScrollView
          ref={head}
          horizontal
          scrollEnabled={false}
          showsHorizontalScrollIndicator={false}
          style={styles.grow}
        >
          {pinned ? null : nameHead}
          {columns.map((c) => {
            const on = selectedKey === c.key;
            return (
              <Pressable
                key={c.key}
                accessibilityRole="button"
                accessibilityLabel={`${c.label} column`}
                disabled={!onColumn || c.key === "photo"}
                onPress={(e) =>
                  onColumn?.(c.key, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })
                }
                onLongPress={(e) =>
                  onColumn?.(c.key, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })
                }
                style={[styles.th, { width: c.width }, on ? styles.thOn : null]}
                testID={`add-many-col-${c.key}`}
              >
                <ThemedText style={[styles.thText, on ? styles.thTextOn : null]} numberOfLines={1}>
                  {c.label.toUpperCase()}
                  {onColumn && c.key !== "photo" ? " ▾" : ""}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        ref={vertical}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: bottomPad }}
        style={styles.grow}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          const y = contentOffset.y;
          const dy = y - lastY.current;
          if (Math.abs(dy) < 12) return;
          lastY.current = y;
          // Near the top or the bottom the footer comes back.
          const atEnd = y <= 0 || y + layoutMeasurement.height >= contentSize.height - 24;
          onScrollDir?.(dy > 0 && !atEnd ? "down" : "up");
        }}
      >
        <View style={styles.body}>
          {pinned ? nameBody : null}
          <ScrollView
            ref={across}
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onLayout={(e) => {
              viewW.current = e.nativeEvent.layout.width;
            }}
            onScroll={(e) => {
              scrollX.current = e.nativeEvent.contentOffset.x;
              head.current?.scrollTo({ x: e.nativeEvent.contentOffset.x, animated: false });
            }}
          >
            {pinned ? null : nameBody}
            <View>
              {rows.map((r) => (
                <RowCells
                  key={r.id}
                  row={r}
                  columns={columns}
                  selectedKey={selected?.rowId === r.id ? selectedKey : null}
                  onSelect={onSelect}
                />
              ))}
            </View>
          </ScrollView>
        </View>
        {footer}
      </ScrollView>
    </View>
  );
}

const NameCell = memo(function NameCell({
  row,
  on,
  onSelect,
  onOpenRow,
}: {
  row: GridRow;
  on: boolean;
  onSelect: (s: Selection) => void;
  onOpenRow: (rowId: string) => void;
}) {
  const onPress = () => onSelect({ rowId: row.id, key: "name" });
  const onOpen = () => onOpenRow(row.id);
  const mark = row.marks.name;
  const rowMark = Object.values(row.marks).includes("red")
    ? "red"
    : Object.values(row.marks).includes("amber")
      ? "amber"
      : null;
  return (
    <View style={[styles.td, styles.nameCol, markStyle(mark)]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open row ${row.lead}`}
        hitSlop={{ top: 4, bottom: 4, left: 8 }}
        onPress={onOpen}
        style={styles.leadBtn}
      >
        <ThemedText
          style={[
            styles.leadText,
            rowMark === "red"
              ? { color: colors.tone.critical.fg }
              : rowMark === "amber"
                ? { color: colors.tone.caution.fg }
                : null,
          ]}
        >
          {row.lead}
        </ThemedText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.values.name || `Row ${row.lead}, name empty`}
        onPress={onPress}
        style={styles.nameBtn}
      >
        <ThemedText style={[styles.cellText, styles.nameText, markText(mark)]} numberOfLines={1}>
          {row.values.name ?? ""}
        </ThemedText>
      </Pressable>
      {on ? <View pointerEvents="none" style={styles.cursor} /> : null}
    </View>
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
    <View style={styles.row}>
      {columns.map((c) => {
        const mark = row.marks[c.key];
        const text =
          c.key === "section"
            ? (row.sectionName ?? "")
            : c.key === "photo"
              ? ""
              : showCell(c.key, row.values[c.key]);
        return (
          <Pressable
            key={c.key}
            accessibilityRole="button"
            accessibilityLabel={`${c.label}: ${text || "empty"}`}
            onPress={() => onSelect({ rowId: row.id, key: c.key })}
            style={[
              styles.td,
              { width: c.width },
              selectedKey && selectedKey === c.key ? null : null,
              markStyle(mark),
            ]}
          >
            {c.key === "photo" ? (
              row.photoUri ? (
                <View>
                  <Image source={{ uri: row.photoUri }} style={styles.photo} contentFit="cover" />
                </View>
              ) : (
                <View style={styles.photoEmpty}>
                  <AppIcon name="camera" size={12} color={colors.chevron} />
                </View>
              )
            ) : (
              <ThemedText style={[styles.cellText, markText(mark)]} numberOfLines={1}>
                {text}
              </ThemedText>
            )}
            {selectedKey === c.key ? <View pointerEvents="none" style={styles.cursor} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
});

function markStyle(mark: Mark | undefined) {
  return mark === "red" ? styles.red : mark === "amber" ? styles.amber : null;
}
function markText(mark: Mark | undefined) {
  return mark === "red"
    ? { color: colors.tone.critical.fg, fontFamily: fontFamily.semibold }
    : mark === "amber"
      ? { color: colors.tone.caution.fg, fontFamily: fontFamily.semibold }
      : null;
}

/**
 * The field bar (mockup C1/D1): the selected cell, edited in one line above
 * the keyboard. Typed columns keep the keyboard, whose Next walks along the
 * row and on to the next row's name. Fixed answers (gender, relation, New
 * admission…) are buttons that fill the cell and move on.
 */
export function FieldBar({
  lead,
  label,
  value,
  kind,
  choices,
  problem,
  unsure,
  nextLabel,
  onChange,
  onNext,
  onClose,
  onChecked,
  onPhoto,
  hasPhoto,
}: {
  lead: string;
  label: string;
  value: string;
  kind: "text" | "date" | "phone" | "choice" | "photo";
  choices: { value: string; label: string }[] | null;
  problem: string | null;
  unsure: boolean;
  nextLabel: string | null;
  onChange: (v: string) => void;
  onNext: () => void;
  onClose: () => void;
  onChecked?: () => void;
  onPhoto?: (from: "camera" | "gallery") => void;
  hasPhoto?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const keyboard: KeyboardTypeOptions =
    kind === "phone" || kind === "date" ? "phone-pad" : "default";
  const iso = kind === "date" ? readDate(value) : null;

  return (
    <View style={styles.bar} testID="add-many-field-bar">
      {problem ? (
        <View style={[styles.problem, unsure ? styles.problemAmber : styles.problemRed]}>
          <AppIcon
            name="warning"
            size={14}
            color={unsure ? colors.tone.caution.fg : colors.tone.critical.fg}
          />
          <ThemedText
            variant="meta"
            color={unsure ? colors.tone.caution.fg : colors.tone.critical.fg}
            style={styles.grow}
            numberOfLines={2}
          >
            {problem}
          </ThemedText>
          {unsure && onChecked && !value.includes("?") ? <Mini label={t.edit.checked} onPress={onChecked} /> : null}
        </View>
      ) : null}
      <View style={styles.barRow}>
        <View style={styles.fx}>
          <ThemedText style={styles.fxLabel} numberOfLines={1}>
            {lead} · {label}
          </ThemedText>
          {kind === "choice" || kind === "photo" ? (
            <ThemedText style={styles.fxValue} numberOfLines={1}>
              {kind === "photo" ? (hasPhoto ? t.edit.retake : "") : value}
            </ThemedText>
          ) : (
            <TextInput
              autoFocus
              value={value}
              onChangeText={onChange}
              keyboardType={keyboard}
              placeholder={kind === "date" ? "DD-MM-YYYY" : undefined}
              placeholderTextColor={colors.chevron}
              autoCapitalize={kind === "text" ? "words" : "none"}
              autoCorrect={false}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={onNext}
              selectionColor={colors.accent}
              style={styles.fxInput}
              testID="add-many-field-input"
            />
          )}
        </View>
        {kind === "date" ? (
          <Mini icon="calendar" label="Pick" onPress={() => setPicking(true)} />
        ) : null}
        {kind === "photo" && onPhoto ? (
          <Mini icon="share" label={t.edit.fromGallery} onPress={() => onPhoto("gallery")} />
        ) : null}
        {kind === "photo" && onPhoto ? (
          <Mini
            icon="camera"
            label={hasPhoto ? t.edit.retake : t.edit.takePhoto}
            onPress={() => onPhoto("camera")}
            dark
          />
        ) : null}
        {kind !== "choice" && nextLabel ? (
          <Mini label={`Next: ${nextLabel}`} onPress={onNext} />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.edit.done}
          hitSlop={8}
          onPress={onClose}
          style={styles.close}
          testID="add-many-field-close"
        >
          <AppIcon name="close" size={18} color={colors.muted} />
        </Pressable>
      </View>
      {kind === "choice" && choices ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.choices}
        >
          {choices.map((c) => {
            const on = value === c.label;
            return (
              <Mini
                key={c.value}
                label={c.label}
                dark={on}
                onPress={() => {
                  onChange(c.value);
                  onNext();
                }}
              />
            );
          })}
          {nextLabel ? <Mini label={`Next: ${nextLabel}`} icon="chevronRight" onPress={onNext} /> : null}
        </ScrollView>
      ) : null}
      {picking && Platform.OS === "android" ? (
        <DateTimePicker
          value={isoToLocalDate(iso) ?? new Date(new Date().getFullYear() - 10, 0, 1)}
          mode="date"
          presentation="dialog"
          accentColor={colors.accent}
          onValueChange={(_e, date) => {
            setPicking(false);
            const s = localDateToIso(date);
            onChange(`${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`);
          }}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
      {picking && Platform.OS === "ios" ? (
        <Modal transparent animationType="fade" onRequestClose={() => setPicking(false)}>
          <Pressable style={styles.scrim} onPress={() => setPicking(false)} />
          <View style={styles.iosPicker}>
            <DateTimePicker
              value={isoToLocalDate(iso) ?? new Date(new Date().getFullYear() - 10, 0, 1)}
              mode="date"
              display="inline"
              accentColor={colors.accent}
              onValueChange={(_e, date) => {
                const s = localDateToIso(date);
                onChange(`${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`);
              }}
            />
            <Mini label={t.edit.done} dark onPress={() => setPicking(false)} />
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/** The mockup's `.mb`: a small white pill button. */
export function Mini({
  label,
  icon,
  dark,
  danger,
  onPress,
  testID,
}: {
  label: string;
  icon?: AppIconName;
  dark?: boolean;
  danger?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const fg = dark ? colors.surface : danger ? colors.tone.critical.fg : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => [
        styles.mb,
        dark ? styles.mbDark : null,
        pressed ? styles.pressed : null,
      ]}
      testID={testID}
    >
      {icon ? <AppIcon name={icon} size={14} color={fg} /> : null}
      <ThemedText style={[styles.mbText, { color: fg }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/**
 * A column's menu (mockup C1's popover): Fill down, Set all, Sort, Hide.
 * Opens beside the header that was pressed.
 */
export function ColumnMenu({
  at,
  items,
  onClose,
}: {
  at: { x: number; y: number };
  items: {
    icon: AppIconName;
    label: string;
    hint?: string;
    onPress: () => void;
    disabled?: boolean;
  }[];
  onClose: () => void;
}) {
  return (
    <Modal transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View
        style={[
          styles.pop,
          { top: at.y + 16, left: Math.max(spacing.md, Math.min(at.x - 100, 375 - 210)) },
        ]}
      >
        {items.map((it) => (
          <Pressable
            key={it.label}
            accessibilityRole="button"
            disabled={it.disabled}
            onPress={() => {
              onClose();
              it.onPress();
            }}
            style={({ pressed }) => [
              styles.popItem,
              pressed ? styles.popOn : null,
              it.disabled ? styles.dim : null,
            ]}
          >
            <AppIcon name={it.icon} size={16} color={colors.surface} />
            <ThemedText style={styles.popText}>{it.label}</ThemedText>
            {it.hint ? <ThemedText style={styles.popHint}>{it.hint}</ThemedText> : null}
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const HAIR = "rgba(16, 24, 40, 0.08)";

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.surface },
  headRow: {
    flexDirection: "row",
    backgroundColor: "#F8F9FB",
    borderBottomWidth: 1,
    borderBottomColor: HAIR,
  },
  body: { flexDirection: "row" },
  row: { flexDirection: "row" },
  nameColWrap: { backgroundColor: colors.surface, zIndex: 1 },
  pinShadow: { boxShadow: "6px 0 8px -6px rgba(16, 24, 40, 0.18)", zIndex: 2 },
  th: {
    height: HEAD_H,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderRightWidth: 1,
    borderRightColor: HAIR,
    backgroundColor: "#F8F9FB",
  },
  thOn: { backgroundColor: colors.ink },
  thName: { justifyContent: "flex-start" },
  thText: {
    fontSize: fontSize.micro,
    fontFamily: fontFamily.bold,
    color: colors.muted,
    letterSpacing: 0.3,
  },
  thTextOn: { color: colors.surface },
  nameCol: { width: NAME_WIDTH, flexDirection: "row", alignItems: "center" },
  lead: { width: 34 },
  td: {
    height: ROW_H,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: HAIR,
    borderRightWidth: 1,
    borderRightColor: HAIR,
    backgroundColor: colors.surface,
  },
  leadBtn: { width: 34, height: ROW_H, justifyContent: "center", marginLeft: -2 },
  leadText: {
    fontSize: fontSize.micro,
    fontFamily: fontFamily.semibold,
    color: colors.chevron,
    fontVariant: ["tabular-nums"],
  },
  nameBtn: { flex: 1, height: ROW_H, justifyContent: "center" },
  nameText: { fontFamily: fontFamily.semibold },
  cellText: { fontSize: fontSize.small, fontFamily: fontFamily.medium, color: colors.ink },
  cursor: { ...StyleSheet.absoluteFill, borderWidth: 2, borderColor: colors.accent },
  red: { backgroundColor: colors.tone.critical.bg },
  amber: { backgroundColor: colors.tone.caution.bg },
  photo: { width: 26, height: 26, borderRadius: radius.full },
  photoEmpty: {
    width: 26,
    height: 26,
    borderRadius: radius.full,
    backgroundColor: colors.field,
    alignItems: "center",
    justifyContent: "center",
  },
  bar: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: HAIR,
  },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  fx: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.field,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    gap: spacing.sm,
  },
  fxLabel: {
    fontSize: fontSize.micro,
    fontFamily: fontFamily.semibold,
    color: colors.muted,
    maxWidth: 110,
  },
  fxValue: {
    flex: 1,
    fontSize: fontSize.small,
    fontFamily: fontFamily.semibold,
    color: colors.ink,
  },
  fxInput: {
    flex: 1,
    height: 44,
    padding: 0,
    fontSize: fontSize.callout,
    fontFamily: fontFamily.semibold,
    color: colors.ink,
  },
  close: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  choices: { gap: spacing.sm, paddingRight: spacing.md },
  problem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  problemRed: { backgroundColor: colors.tone.critical.bg },
  problemAmber: { backgroundColor: colors.tone.caution.bg },
  grow: { flex: 1 },
  mb: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.surface,
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.12)",
    borderWidth: 1,
    borderColor: HAIR,
  },
  mbDark: { backgroundColor: colors.ink, borderColor: colors.ink },
  mbText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold },
  pressed: { opacity: 0.7 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  iosPicker: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    top: "20%",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    alignItems: "flex-end",
  },
  pop: {
    position: "absolute",
    width: 200,
    backgroundColor: colors.ink,
    borderRadius: 16,
    padding: 6,
    boxShadow: "0 12px 30px rgba(16, 24, 40, 0.3)",
  },
  popItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  popOn: { backgroundColor: "rgba(255, 255, 255, 0.12)" },
  popText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.surface },
  popHint: { marginLeft: "auto", fontSize: fontSize.micro, color: "rgba(255, 255, 255, 0.55)" },
  dim: { opacity: 0.4 },
});
