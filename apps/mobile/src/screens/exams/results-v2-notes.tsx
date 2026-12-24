import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { ThemedText } from "../../components/themed-text";
import { errorMessage } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { Cta, ExamSheet, Note } from "./stage-ui";
import type { ResultTargetParam } from "./results-v2";

/**
 * NOTES ON ONE STUDENT'S RESULT (ADR-079, rules page §6.4): the result remark
 * (class teacher, principal, VP or admin), a hold with its reason (withheld,
 * e.g. pending dues), and a manual adjustment on a subject with its reason.
 * Each is one small sheet; nothing shows as done before the server answers,
 * and a published card then shows as "differs" until it is re-issued.
 */

export type NoteKind = "remark" | "hold" | "release" | "adjust";

type Key = { organizationId: string; schoolId?: string; academicYearId: string; classId: string; target: ResultTargetParam };

const t = {
  remarkTitle: (name: string) => `Remark for ${name}`,
  remarkHint: "Shown on the report card.",
  remarkPlaceholder: "e.g. Works hard and helps others. Keep reading every day.",
  clear: "Clear remark",
  saveRemark: "Save remark",
  holdTitle: (name: string) => `Withhold ${name}'s result`,
  holdHint: "The family sees 'Result withheld' until it is released. The result is still worked out.",
  holdWhy: "Why",
  holdPlaceholder: "e.g. Fees pending for March",
  hold: "Withhold",
  releaseTitle: (name: string) => `Release ${name}'s result`,
  releaseHint: "The family sees the result again.",
  release: "Release",
  adjustTitle: (name: string) => `Adjust a mark for ${name}`,
  adjustHint: "Added on the subject's full marks, with the reason on record. A blank amount removes the adjustment.",
  subject: "Subject",
  amount: "Marks to add (use - to take away)",
  adjustWhy: "Why",
  adjustPlaceholder: "e.g. Project marks approved by the principal",
  saveAdjust: "Save adjustment",
  cancel: "Cancel",
  badAmount: "Marks like 2, -1.5 or blank.",
};

export function NoteSheet({
  kind,
  k,
  studentId,
  sectionId,
  name,
  remark,
  subjects,
  onClose,
  onDone,
}: {
  kind: NoteKind;
  k: Key;
  studentId: string;
  sectionId: string | null;
  name: string;
  remark: string | null;
  subjects: { subjectId: string; name: string }[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const saveRemarks = trpc.exam.resultsV2.saveRemarks.useMutation();
  const hold = trpc.exam.resultsV2.hold.useMutation();
  const release = trpc.exam.resultsV2.release.useMutation();
  const adjust = trpc.exam.resultsV2.setAdjustment.useMutation();
  const [text, setText] = useState(kind === "remark" ? (remark ?? "") : "");
  const [amount, setAmount] = useState("");
  const [subjectId, setSubjectId] = useState<string | null>(subjects[0]?.subjectId ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const busy = saveRemarks.isPending || hold.isPending || release.isPending || adjust.isPending;

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setError(null);
    try {
      await fn();
      onDone(message);
    } catch (cause) {
      setError(cause);
    }
  };

  const errorNote = error ? (
    <View style={styles.gap}>
      <Note tone="fail" title="Not saved" body={errorMessage(error)} />
    </View>
  ) : null;

  if (kind === "remark") {
    return (
      <ExamSheet
        title={t.remarkTitle(name)}
        meta={t.remarkHint}
        onClose={busy ? () => {} : onClose}
        testID="rv2-remark-sheet"
        buttons={
          <>
            <Cta title={t.saveRemark} tone="dark" busy={saveRemarks.isPending} disabled={busy || !text.trim()} onPress={() => void run(() => saveRemarks.mutateAsync({ ...k, sectionId: sectionId ?? undefined, remarks: [{ studentId, remark: text.trim() }] }), "Remark saved")} testID="rv2-remark-save" />
            {remark ? <Cta title={t.clear} tone="ghost" disabled={busy} onPress={() => void run(() => saveRemarks.mutateAsync({ ...k, sectionId: sectionId ?? undefined, remarks: [{ studentId, remark: null }] }), "Remark cleared")} testID="rv2-remark-clear" /> : null}
          </>
        }
      >
        <TextInput value={text} onChangeText={setText} placeholder={t.remarkPlaceholder} placeholderTextColor={colors.chevron} multiline maxLength={1000} style={[styles.input, styles.multi]} testID="rv2-remark-text" />
        {errorNote}
      </ExamSheet>
    );
  }

  if (kind === "hold") {
    return (
      <ExamSheet
        title={t.holdTitle(name)}
        meta={t.holdHint}
        onClose={busy ? () => {} : onClose}
        testID="rv2-hold-sheet"
        buttons={
          <>
            <Cta title={t.hold} tone="dark" busy={hold.isPending} disabled={busy || text.trim().length < 3} onPress={() => void run(() => hold.mutateAsync({ ...k, studentIds: [studentId], reason: text.trim() }), "Result withheld")} testID="rv2-hold-go" />
            <Cta title={t.cancel} tone="ghost" onPress={onClose} />
          </>
        }
      >
        <ThemedText style={styles.lbl}>{t.holdWhy}</ThemedText>
        <TextInput value={text} onChangeText={setText} placeholder={t.holdPlaceholder} placeholderTextColor={colors.chevron} maxLength={500} style={styles.input} testID="rv2-hold-reason" />
        {errorNote}
      </ExamSheet>
    );
  }

  if (kind === "release") {
    return (
      <ExamSheet
        title={t.releaseTitle(name)}
        meta={t.releaseHint}
        onClose={busy ? () => {} : onClose}
        testID="rv2-release-sheet"
        buttons={
          <>
            <Cta title={t.release} tone="dark" busy={release.isPending} disabled={busy} onPress={() => void run(() => release.mutateAsync({ ...k, studentIds: [studentId] }), "Result released")} testID="rv2-release-go" />
            <Cta title={t.cancel} tone="ghost" onPress={onClose} />
          </>
        }
      >
        {errorNote}
      </ExamSheet>
    );
  }

  return (
    <ExamSheet
      title={t.adjustTitle(name)}
      meta={t.adjustHint}
      onClose={busy ? () => {} : onClose}
      testID="rv2-adjust-sheet"
      buttons={
        <>
          <Cta
            title={t.saveAdjust}
            tone="dark"
            busy={adjust.isPending}
            disabled={busy || !subjectId || text.trim().length < 3}
            onPress={() => {
              const a = amount.trim();
              if (a && !/^-?\d{1,4}(\.\d{1,2})?$/.test(a)) return setProblem(t.badAmount);
              setProblem(null);
              void run(() => adjust.mutateAsync({ ...k, studentId, subjectId: subjectId!, marks: a || null, reason: text.trim() }), a ? "Adjustment saved" : "Adjustment removed");
            }}
            testID="rv2-adjust-go"
          />
          <Cta title={t.cancel} tone="ghost" onPress={onClose} />
        </>
      }
    >
      <ThemedText style={styles.lbl}>{t.subject}</ThemedText>
      <View style={styles.chips}>
        {subjects.map((s) => (
          <Pressable key={s.subjectId} onPress={() => setSubjectId(s.subjectId)} accessibilityRole="radio" accessibilityState={{ checked: subjectId === s.subjectId }} style={[styles.chip, subjectId === s.subjectId ? styles.chipOn : null]} testID={`rv2-adjust-subject-${s.subjectId}`}>
            <ThemedText style={[styles.chipText, subjectId === s.subjectId ? styles.chipTextOn : null]}>{s.name}</ThemedText>
          </Pressable>
        ))}
      </View>
      <ThemedText style={styles.lbl}>{t.amount}</ThemedText>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="numbers-and-punctuation" placeholder="2" placeholderTextColor={colors.chevron} style={styles.input} testID="rv2-adjust-amount" />
      {problem ? <ThemedText style={styles.problem}>{problem}</ThemedText> : null}
      <ThemedText style={styles.lbl}>{t.adjustWhy}</ThemedText>
      <TextInput value={text} onChangeText={setText} placeholder={t.adjustPlaceholder} placeholderTextColor={colors.chevron} maxLength={500} style={styles.input} testID="rv2-adjust-reason" />
      {errorNote}
    </ExamSheet>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: spacing.md },
  lbl: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink, marginTop: 14 },
  input: { marginTop: spacing.sm, minHeight: 44, borderRadius: 12, backgroundColor: colors.field, paddingHorizontal: 12, fontSize: fontSize.body, color: colors.ink },
  multi: { minHeight: 96, paddingTop: 10, textAlignVertical: "top" },
  problem: { fontSize: fontSize.caption, color: colors.tone.critical.fg, marginTop: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: spacing.sm },
  chip: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: colors.field, justifyContent: "center" },
  chipOn: { backgroundColor: colors.ink },
  chipText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.tone.neutral.fg },
  chipTextOn: { color: colors.surface },
});
