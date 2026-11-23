import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../../components/capsule-button";
import { Card } from "../../../components/card";
import { ChoicePills } from "../../../components/choice-pills";
import { FormField } from "../../../components/form-field";
import { FormSheet } from "../../../components/form-sheet";
import { Notice } from "../../../components/notice";
import { SelectField } from "../../../components/select-field";
import { Skeleton } from "../../../components/skeleton";
import { SwitchRow } from "../../../components/switch-row";
import { ThemedText } from "../../../components/themed-text";
import { errorMessage } from "../../../lib/errors";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { spacing } from "../../../theme/tokens";
import { useSetupArgs } from "./use-results-setup";

const t = {
  title: (name: string) => `${name}: results`,
  parts: "Parts",
  partsHelp: "Theory, Practical, Internal. Every paper of this subject uses these parts.",
  partName: "Name",
  fullMarks: "Full marks",
  passPercent: "Pass %",
  mustPassOwn: "Must pass this part on its own",
  addPart: "Add part",
  removePart: "Remove",
  combined: "Made from other subjects",
  combinedHelp: "Science = Physics + Chemistry + Biology. The parts show on the card; the result counts the whole.",
  members: "Made from",
  combineBy: "Combine by",
  average: "Average",
  addUp: "Add up",
  partOf: (name: string) => `Part of ${name}. Its marks count in ${name}.`,
  scale: "Grading scale",
  schoolScale: "The school's scale",
  save: "Save",
  saved: "Saved",
  bad: {
    name: "Every part needs a name.",
    marks: "Full marks like 80 or 20.",
    pass: "Pass % from 0 to 100.",
    members: "Pick at least two subjects.",
  },
};

type PartDraft = { key: string; id?: string; name: string; max: string; pass: string; mustPassOnOwn: boolean };

const num = (v: string | null | undefined) => (v == null ? "" : String(Number(v)));

/**
 * A CLASS SUBJECT'S RESULT SETUP (ADR-079, rules page §2): its parts, whether
 * it is made from other subjects, and its grading scale. Opened from the
 * class's subject sheet. One Save; each piece is sent only when it changed,
 * and nothing shows as saved before the server answers.
 */
export function SubjectResultsSheet({ academicYearId, classId, mappingId, onClose }: { academicYearId: string; classId: string; mappingId: string; onClose: () => void }) {
  const { args, scope } = useSetupArgs();
  const utils = trpc.useUtils();
  const subjects = trpc.exam.resultsV2.classSubjects.useQuery({ ...args, academicYearId, classId }, { enabled: Boolean(args.organizationId) });
  const scales = trpc.exam.gradingScales.list.useQuery(args, { enabled: Boolean(args.organizationId) && scope.canRead, staleTime: 60_000 });
  const saveParts = trpc.exam.resultsV2.saveParts.useMutation();
  const saveCombined = trpc.exam.resultsV2.saveCombined.useMutation();
  const saveScale = trpc.exam.resultsV2.saveSubjectScale.useMutation();

  const me = subjects.data?.find((s) => s.mappingId === mappingId) ?? null;
  const others = (subjects.data ?? []).filter((s) => s.mappingId !== mappingId);
  const membersNow = others.filter((s) => s.combinedIntoMappingId === mappingId).map((s) => s.mappingId);
  const parent = me?.combinedIntoMappingId ? (subjects.data ?? []).find((s) => s.mappingId === me.combinedIntoMappingId) : null;

  const [parts, setParts] = useState<PartDraft[] | null>(null);
  const [combineOn, setCombineOn] = useState<boolean | null>(null);
  const [members, setMembers] = useState<string[] | null>(null);
  const [method, setMethod] = useState<"average" | "add_up" | null>(null);
  const [scaleId, setScaleId] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (!me) {
    return (
      <FormSheet title="" onClose={onClose} testIDPrefix="subject-results" footer={null}>
        {subjects.isError ? <Notice tone="critical" message={errorMessage(subjects.error)} /> : <Skeleton height={200} />}
      </FormSheet>
    );
  }

  const shownParts: PartDraft[] = parts ?? me.parts.map((p) => ({ key: p.id, id: p.id, name: p.name, max: num(p.defaultMaxMarks), pass: num(p.defaultPassPercent), mustPassOnOwn: p.mustPassOnOwn }));
  const shownCombine = combineOn ?? (me.combineMethod !== null || membersNow.length > 0);
  const shownMembers = members ?? membersNow;
  const shownMethod = method ?? me.combineMethod ?? "average";
  const shownScale = scaleId === undefined ? me.gradingScaleId : scaleId;
  const patchPart = (key: string, p: Partial<PartDraft>) => setParts(shownParts.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const save = async () => {
    setProblem(null);
    setError(null);
    if (parts) {
      if (parts.some((p) => !p.name.trim())) return setProblem(t.bad.name);
      if (parts.some((p) => p.max.trim() && !/^\d{1,4}(\.\d{1,2})?$/.test(p.max.trim()))) return setProblem(t.bad.marks);
      if (parts.some((p) => !/^\d{1,3}(\.\d{1,2})?$/.test(p.pass.trim()) || Number(p.pass) > 100)) return setProblem(t.bad.pass);
    }
    const combineChanged = combineOn !== null || members !== null || method !== null;
    if (combineChanged && shownCombine && shownMembers.length < 2) return setProblem(t.bad.members);
    setBusy(true);
    try {
      if (parts) {
        await saveParts.mutateAsync({
          ...args,
          mappingId,
          parts: parts.map((p) => ({ ...(p.id ? { id: p.id } : {}), name: p.name.trim(), defaultMaxMarks: p.max.trim() || null, defaultPassPercent: p.pass.trim(), mustPassOnOwn: p.mustPassOnOwn, gradingScaleId: null })),
        });
      }
      if (combineChanged) {
        await saveCombined.mutateAsync({ ...args, mappingId, combine: shownCombine ? { method: shownMethod, memberMappingIds: shownMembers } : null });
      }
      if (scaleId !== undefined) await saveScale.mutateAsync({ ...args, mappingId, gradingScaleId: scaleId });
      await Promise.all([utils.exam.resultsV2.classSubjects.invalidate(), utils.exam.resultsV2.class.invalidate()]);
      onClose();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const scaleOptions = [{ id: "__school", label: t.schoolScale }, ...(scales.data ?? []).map((s) => ({ id: s.id, label: s.name }))];

  return (
    <FormSheet
      title={t.title(me.name)}
      onClose={busy ? () => {} : onClose}
      testIDPrefix="subject-results"
      footer={
        <View style={styles.footer}>
          {problem ? <Notice tone="critical" message={problem} testID="subject-results-problem" /> : null}
          {error ? <Notice tone="critical" title="Not saved" message={errorMessage(error)} testID="subject-results-error" /> : null}
          <CapsuleButton title={t.save} icon="check" onPress={() => void save()} loading={busy} disabled={busy} testID="subject-results-save" />
        </View>
      }
    >
      <View style={styles.body}>
        {parent ? <Notice tone="neutral" icon="info" message={t.partOf(parent.name)} testID="subject-results-part-of" /> : null}

        <View style={styles.gapSm}>
          <ThemedText variant="sectionLabel">{t.parts}</ThemedText>
          <ThemedText variant="meta">{t.partsHelp}</ThemedText>
          {shownParts.map((p, i) => (
            <Card key={p.key} testID={`subject-results-part-${i}`}>
              <View style={styles.gapSm}>
                <FormField label={t.partName} value={p.name} onChangeText={(v) => patchPart(p.key, { name: v })} maxLength={100} testID={`subject-results-part-name-${i}`} />
                <View style={styles.pair}>
                  <View style={styles.grow}>
                    <FormField label={t.fullMarks} value={p.max} onChangeText={(v) => patchPart(p.key, { max: v })} keyboardType="decimal-pad" testID={`subject-results-part-max-${i}`} />
                  </View>
                  <View style={styles.grow}>
                    <FormField label={t.passPercent} value={p.pass} onChangeText={(v) => patchPart(p.key, { pass: v })} keyboardType="decimal-pad" suffix="%" testID={`subject-results-part-pass-${i}`} />
                  </View>
                </View>
                <SwitchRow label={t.mustPassOwn} value={p.mustPassOnOwn} onChange={(v) => patchPart(p.key, { mustPassOnOwn: v })} testID={`subject-results-part-must-${i}`} />
                {shownParts.length > 1 ? (
                  <CapsuleButton title={t.removePart} variant="secondary" size="compact" onPress={() => setParts(shownParts.filter((x) => x.key !== p.key))} style={styles.start} testID={`subject-results-part-remove-${i}`} />
                ) : null}
              </View>
            </Card>
          ))}
          {shownParts.length < 10 ? (
            <CapsuleButton
              title={t.addPart}
              icon="add"
              variant="secondary"
              size="compact"
              onPress={() => setParts([...shownParts, { key: `n${Date.now()}`, name: shownParts.length === 0 ? "Written" : "", max: "", pass: "33", mustPassOnOwn: false }])}
              style={styles.start}
              testID="subject-results-add-part"
            />
          ) : null}
        </View>

        {!parent ? (
          <View style={styles.gapSm}>
            <SwitchRow label={t.combined} help={t.combinedHelp} value={shownCombine} onChange={(v) => setCombineOn(v)} testID="subject-results-combined" />
            {shownCombine ? (
              <>
                <ThemedText variant="bodyStrong">{t.members}</ThemedText>
                <View style={styles.chips}>
                  {others
                    .filter((s) => !s.combinedIntoMappingId || s.combinedIntoMappingId === mappingId)
                    .map((s) => {
                      const on = shownMembers.includes(s.mappingId);
                      return (
                        <Pressable
                          key={s.mappingId}
                          onPress={() => setMembers(on ? shownMembers.filter((m) => m !== s.mappingId) : [...shownMembers, s.mappingId])}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                          style={[styles.chip, on ? styles.chipOn : null]}
                          testID={`subject-results-member-${s.mappingId}`}
                        >
                          <ThemedText variant="meta" color={on ? colors.accentDeep : colors.ink}>
                            {s.name}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                </View>
                <ChoicePills label={t.combineBy} value={shownMethod} options={[{ value: "average", label: t.average }, { value: "add_up", label: t.addUp }]} onChange={(v) => setMethod(v)} testIDPrefix="subject-results-method" />
              </>
            ) : null}
          </View>
        ) : null}

        <SelectField
          label={t.scale}
          valueLabel={shownScale ? (scaleOptions.find((o) => o.id === shownScale)?.label ?? null) : t.schoolScale}
          placeholder={t.schoolScale}
          options={scaleOptions}
          currentId={shownScale ?? "__school"}
          onSelect={(id) => setScaleId(id === "__school" ? null : id)}
          testID="subject-results-scale"
        />
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  gapSm: { gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  pair: { flexDirection: "row", gap: spacing.sm },
  start: { alignSelf: "flex-start" },
  footer: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { minHeight: 36, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: 18, backgroundColor: colors.field },
  chipOn: { backgroundColor: colors.tone.positive.bg },
});
