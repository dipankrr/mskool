import { StyleSheet, View } from "react-native";
import { sameChildKey, type DraftFieldKey, type DraftValues } from "@repo/contracts/student-draft";

import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { showCell } from "./cells";
import type { DraftProblem, LocalRow } from "./use-draft";

const t = copy.addMany.same;
const SHOW: DraftFieldKey[] = ["admissionNumber", "dateOfBirth", "guardianName", "phone", "address"];

/**
 * "Same child?" (mockup C3): this row beside its twin in the draft, or the
 * saved student it matches. Same child deletes this row; different children
 * keeps both and stops asking (`notSameAs`).
 */
export function SameSheet({
  row,
  rows,
  problems,
  onClose,
  onDifferent,
  onDelete,
}: {
  row: LocalRow;
  rows: LocalRow[];
  problems: DraftProblem[];
  onClose: () => void;
  onDifferent: (ids: string[]) => void;
  onDelete: () => void;
}) {
  const { ids } = sameOf(row, rows, problems);

  return (
    <FormSheet
      title={t.title}
      onClose={onClose}
      testIDPrefix="add-many-same"
      footer={
        <View style={styles.actions}>
          <CapsuleButton title={t.sameRemove} variant="destructive" onPress={onDelete} testID="add-many-same-delete" />
          {ids.length > 0 ? (
            <CapsuleButton title={t.different} variant="secondary" onPress={() => onDifferent(ids)} testID="add-many-same-different" />
          ) : null}
        </View>
      }
    >
      <SameCards row={row} rows={rows} problems={problems} />
    </FormSheet>
  );
}

/** The row and whoever it may be: its twins in this draft, a saved student, a row in another draft. */
export function sameOf(row: LocalRow, rows: LocalRow[], problems: DraftProblem[]) {
  const key = sameChildKey(row.values as DraftValues);
  const twins = key
    ? rows.filter((r) => r.id !== row.id && !row.notSameAs.includes(r.id) && sameChildKey(r.values as DraftValues) === key)
    : [];
  const others = problems.filter((p) => (p.kind === "already_saved" && p.studentId) || p.kind === "in_other_draft");
  const ids = [
    ...twins.map((r) => r.id),
    ...others.flatMap((p) => (p.kind === "already_saved" ? [p.studentId!] : p.otherRowId ? [p.otherRowId] : [])),
  ];
  return { twins, others, ids };
}

/** This row beside each one it may be, as cards. */
export function SameCards({ row, rows, problems }: { row: LocalRow; rows: LocalRow[]; problems: DraftProblem[] }) {
  const { twins, others } = sameOf(row, rows, problems);
  return (
    <View style={styles.stack}>
      <Card title={t.thisRow} row={row} />
      {twins.map((r) => (
        <Card key={r.id} title={t.other} row={r} />
      ))}
      {others.map((p, i) => (
        <View key={i} style={[styles.card, styles.saved]}>
          <ThemedText variant="sectionLabel">{p.kind === "already_saved" ? t.saved : t.other}</ThemedText>
          <ThemedText variant="body">{p.message}</ThemedText>
        </View>
      ))}
    </View>
  );
}

function Card({ title, row }: { title: string; row: LocalRow }) {
  return (
    <View style={styles.card}>
      <ThemedText variant="sectionLabel">{title}</ThemedText>
      <ThemedText variant="name">{row.values.name}</ThemedText>
      {row.page || row.line ? (
        <ThemedText variant="meta">{copy.addMany.sheet.line(row.page, row.line)}</ThemedText>
      ) : null}
      {SHOW.map((k) =>
        row.values[k] ? (
          <ThemedText key={k} variant="body">
            {showCell(k, row.values[k])}
          </ThemedText>
        ) : null,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  card: { backgroundColor: colors.field, borderRadius: radius.md, padding: spacing.md, gap: spacing.xxs },
  saved: { backgroundColor: colors.tone.caution.bg },
  actions: { gap: spacing.sm },
});
