import { useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { draftField, readDate, type DraftFieldKey } from "@repo/contracts/student-draft";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { DateTimePicker } from "../../components/date-time-picker";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { isoToLocalDate, localDateToIso } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { choicesFor, showCell } from "./cells";

const t = copy.addMany;

export type RowProblem = { field?: string; message: string; blocks: boolean; kind: string };

/** The form, in register order; pairs share a line, as in the mockup. */
const LAYOUT: (DraftFieldKey | [DraftFieldKey, DraftFieldKey])[] = [
  ["dateOfBirth", "gender"],
  "guardianName",
  "relation",
  ["phone", "admissionNumber"],
  ["isNewAdmission", "admissionDate"],
  "address",
];
const IN_LAYOUT = new Set(LAYOUT.flat());

/**
 * One row, all its fields (ADR-084, mockup C4). The register is on the desk,
 * so a big Page · Line says where to look. The field with a problem is
 * outlined and opens focused, with what is wrong under it. "Next to look
 * at" walks only the rows still to fix.
 */
export function RowSheet({
  title,
  where,
  progress,
  values,
  fields,
  problems,
  unsure,
  focus,
  sections,
  sectionName,
  onChange,
  onSection,
  onChecked,
  onDelete,
  onNext,
  onClose,
}: {
  title: string;
  where: { page: number | null; line: number | null } | null;
  progress: string | null;
  values: Record<string, string>;
  fields: DraftFieldKey[];
  problems: RowProblem[];
  unsure: string[];
  focus: string | null;
  sections?: { id: string; name: string }[];
  sectionName?: string;
  onChange: (key: DraftFieldKey | "name", value: string) => void;
  onSection?: (id: string) => void;
  onChecked: (key: string) => void;
  onDelete: () => void;
  /** Null when nothing is left to look at: the button closes. */
  onNext: (() => void) | null;
  onClose: () => void;
}) {
  const problemOf = (key: string) => problems.find((p) => (p.field ?? "name") === key);
  const shown = new Set<string>(["name", ...fields]);
  const insets = useSafeAreaInsets();
  const extras = fields.filter((k) => !IN_LAYOUT.has(k));
  const rest = problems.filter((p) => !p.field || !shown.has(p.field)).filter((p) => p.field !== "name");

  const field = (key: DraftFieldKey | "name") => (
    <Field
      key={key}
      label={key === "name" ? "Name" : draftField(key).label}
      fieldKey={key}
      value={values[key] ?? ""}
      problem={problemOf(key)}
      unsure={unsure.includes(key)}
      focus={focus === key}
      onChange={(v) => onChange(key, v)}
      onChecked={() => onChecked(key)}
    />
  );

  return (
    <Modal transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <Pressable style={styles.scrim} onPress={onClose} />
        <View style={styles.sheet} testID="add-many-row-sheet">
          <View style={styles.grab} />
          <View style={styles.head}>
            <View style={styles.grow}>
              <ThemedText variant="name" numberOfLines={1}>
                {title}
              </ThemedText>
              {progress ? <ThemedText variant="meta">{progress}</ThemedText> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={copy.common.close} hitSlop={8} onPress={onClose} style={styles.iconBtn}>
              <AppIcon name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>

          {where && (where.page || where.line) ? (
            <View style={styles.where}>
              <View style={styles.pn}>
                <View style={styles.pnBox}>
                  <ThemedText style={styles.pnSmall}>PAGE</ThemedText>
                  <ThemedText style={styles.pnBig}>{where.page ?? 1}</ThemedText>
                </View>
                <View style={styles.pnBox}>
                  <ThemedText style={styles.pnSmall}>LINE</ThemedText>
                  <ThemedText style={styles.pnBig}>{where.line ?? "?"}</ThemedText>
                </View>
              </View>
              <ThemedText variant="meta" color={colors.area.calendar.fg} style={styles.grow}>
                {t.edit.findLine}
              </ThemedText>
            </View>
          ) : null}

          <ScrollView style={styles.grow} contentContainerStyle={styles.fields} keyboardShouldPersistTaps="handled">
            {rest.map((p, i) => (
              <View key={i} style={[styles.note, p.blocks ? styles.noteRed : styles.noteAmber]}>
                <AppIcon name="warning" size={14} color={p.blocks ? colors.tone.critical.fg : colors.tone.caution.fg} />
                <ThemedText variant="meta" color={p.blocks ? colors.tone.critical.fg : colors.tone.caution.fg} style={styles.grow}>
                  {p.message}
                </ThemedText>
              </View>
            ))}
            {field("name")}
            {sections && sections.length > 1 && onSection ? (
              <View style={styles.fl}>
                <ThemedText style={styles.flLabel}>{t.sheet.section.toUpperCase()}</ThemedText>
                <View style={styles.seg}>
                  {sections.map((s) => (
                    <Seg key={s.id} label={s.name} on={s.name === sectionName} onPress={() => onSection(s.id)} />
                  ))}
                </View>
              </View>
            ) : null}
            {LAYOUT.map((item) => {
              if (typeof item === "string") return fields.includes(item) ? field(item) : null;
              const [a, b] = item;
              const ka = fields.includes(a);
              const kb = fields.includes(b);
              if (!ka && !kb) return null;
              return (
                <View key={a} style={styles.two}>
                  {ka ? <View style={styles.grow}>{field(a)}</View> : null}
                  {kb ? <View style={styles.grow}>{field(b)}</View> : null}
                </View>
              );
            })}
            {extras.map((k) => field(k))}
          </ScrollView>

          <View style={[styles.foot, { paddingBottom: insets.bottom + spacing.sm }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.edit.deleteRow}
              onPress={onDelete}
              style={styles.rm}
              testID="add-many-row-delete"
            >
              <AppIcon name="trash" size={20} color={colors.tone.critical.fg} />
            </Pressable>
            <CapsuleButton
              title={onNext ? t.edit.nextToFix : t.edit.done}
              icon={onNext ? "chevronRight" : "check"}
              onPress={onNext ?? onClose}
              style={styles.grow}
              testID="add-many-row-next"
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({
  label,
  fieldKey,
  value,
  problem,
  unsure,
  focus,
  onChange,
  onChecked,
}: {
  label: string;
  fieldKey: DraftFieldKey | "name";
  value: string;
  problem?: RowProblem;
  unsure: boolean;
  focus: boolean;
  onChange: (v: string) => void;
  onChecked: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const kind = fieldKey === "name" ? "text" : draftField(fieldKey).kind;
  const choices = fieldKey === "name" ? null : choicesFor(fieldKey);
  const amber = problem && (problem.kind === "unsure" || !problem.blocks);
  const tone = problem ? (amber ? colors.tone.caution.fg : colors.tone.critical.fg) : null;
  const shown = fieldKey === "name" ? value : showCell(fieldKey, value);
  const iso = kind === "date" ? readDate(value) : null;
  const setDate = (date: Date) => {
    const s = localDateToIso(date);
    onChange(`${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`);
  };

  return (
    <View style={[styles.fl, problem ? { boxShadow: `inset 0 0 0 2px ${tone}` } : null]}>
      <View style={styles.flTop}>
        {problem ? <AppIcon name="warning" size={12} color={tone!} /> : null}
        <ThemedText style={[styles.flLabel, tone ? { color: tone } : null]} numberOfLines={1}>
          {label.toUpperCase()}
        </ThemedText>
      </View>
      {choices ? (
        <View style={styles.seg}>
          {choices.map((c) => (
            <Seg key={c.value} label={c.label} on={shown === c.label} onPress={() => onChange(c.value)} />
          ))}
        </View>
      ) : (
        <View style={styles.flRow}>
          <TextInput
            autoFocus={focus}
            value={value}
            onChangeText={onChange}
            keyboardType={kind === "phone" || kind === "date" ? "phone-pad" : "default"}
            autoCapitalize={kind === "text" && fieldKey !== "email" ? "words" : "none"}
            autoCorrect={false}
            placeholder={kind === "date" ? "DD-MM-YYYY" : undefined}
            placeholderTextColor={colors.chevron}
            selectionColor={colors.accent}
            style={styles.flInput}
            testID={`add-many-row-${fieldKey}`}
          />
          {kind === "date" ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Pick a date" hitSlop={8} onPress={() => setPicking(true)}>
              <AppIcon name="calendar" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      )}
      {kind === "date" && iso && shown !== value ? (
        <ThemedText variant="meta">{shown}</ThemedText>
      ) : null}
      {problem ? (
        <View style={styles.wasRow}>
          <ThemedText style={[styles.was, { color: tone! }]}>{problem.message}</ThemedText>
          {unsure && !value.includes("?") ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={onChecked}>
              <ThemedText style={[styles.was, styles.link]}>{t.edit.checked}</ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {picking ? (
        <DateTimePicker
          value={isoToLocalDate(iso) ?? new Date(new Date().getFullYear() - 10, 0, 1)}
          mode="date"
          presentation="dialog"
          accentColor={colors.accent}
          onValueChange={(_e, date) => {
            setPicking(false);
            setDate(date);
          }}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

function Seg({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.segItem, on ? styles.segOn : null]}
    >
      <ThemedText style={[styles.segText, on ? styles.segTextOn : null]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, outlineStyle: "solid", outlineWidth: 0 },
  sheet: {
    height: "90%",
    backgroundColor: colors.canvas,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
  },
  grab: { alignSelf: "center", width: 40, height: 5, borderRadius: 99, backgroundColor: colors.grabber, marginTop: 8, marginBottom: 6 },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  grow: { flex: 1 },
  iconBtn: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: colors.field, alignItems: "center", justifyContent: "center" },
  where: {
    marginHorizontal: spacing.lg,
    borderRadius: 16,
    backgroundColor: colors.area.calendar.bg,
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  pn: { flexDirection: "row", gap: 6 },
  pnBox: { backgroundColor: colors.surface, borderRadius: 10, paddingVertical: 4, paddingHorizontal: 10, alignItems: "center" },
  pnSmall: { fontSize: 10, fontFamily: fontFamily.bold, letterSpacing: 0.4, color: colors.area.calendar.fg },
  pnBig: { fontSize: 22, lineHeight: 26, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  fields: { padding: spacing.lg, gap: spacing.sm },
  two: { flexDirection: "row", gap: spacing.sm },
  fl: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  flTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  flLabel: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, color: colors.muted, letterSpacing: 0.4 },
  flRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flInput: { flex: 1, padding: 0, minHeight: 28, fontSize: fontSize.callout, fontFamily: fontFamily.semibold, color: colors.ink },
  wasRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  was: { fontSize: fontSize.caption, fontFamily: fontFamily.semibold, flexShrink: 1 },
  link: { color: colors.accent, textDecorationLine: "underline" },
  seg: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingVertical: 2 },
  segItem: { paddingHorizontal: 12, height: 32, borderRadius: radius.full, backgroundColor: colors.field, justifyContent: "center" },
  segOn: { backgroundColor: colors.ink },
  segText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink },
  segTextOn: { color: colors.surface },
  note: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: 12, padding: 10 },
  noteRed: { backgroundColor: colors.tone.critical.bg },
  noteAmber: { backgroundColor: colors.tone.caution.bg },
  foot: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  rm: {
    width: 52,
    height: 52,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
});
