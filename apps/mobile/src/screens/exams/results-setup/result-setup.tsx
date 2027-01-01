import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { CapsuleButton } from "../../../components/capsule-button";
import { Card } from "../../../components/card";
import { ChoicePills } from "../../../components/choice-pills";
import { EmptyState } from "../../../components/empty-state";
import { ErrorCard } from "../../../components/error-card";
import { FormField } from "../../../components/form-field";
import { Notice } from "../../../components/notice";
import { ScreenFrame } from "../../../components/screen-frame";
import { SelectField } from "../../../components/select-field";
import { Skeleton } from "../../../components/skeleton";
import { SwitchRow } from "../../../components/switch-row";
import { ThemedText } from "../../../components/themed-text";
import { useUnsavedChanges } from "../../../hooks/use-unsaved-changes";
import { copy } from "../../../lib/copy";
import { errorMessage } from "../../../lib/errors";
import { buildSetup, formOf, setupSentence } from "../../../lib/result-setup-form";
import type { Choice, CustomLine, SavedSetup, SetupForm, TargetKind, WhenFailed } from "../../../lib/result-setup-form";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../../../theme/tokens";
import { SectionHead } from "../grading/ui";
import { usePassRules, useSetupActions, useSetupArgs, useSetupClasses, useSetupExams, useSetupTerms, useYearDefaults } from "./use-results-setup";

const t = {
  title: "How results are made",
  meta: "For each term and the final result",
  final: "Final",
  forWho: "For",
  everyClass: "Every class",
  everyClassDetail: "A class's own setup wins",
  usingDefault: "Not set yet: using the default",
  sameAsSchool: "Same as every class",
  sameBody: "Change it and save to give this class its own.",
  everyDefault: "Each class's last exam that counts",
  everyDefaultFinal: "Each class's last term with a result",
  defaultBody: "Pick how it should be made and save. Until then, the first publish asks once to confirm this default.",
  saved: "Saved",
  choice: "Made from",
  choices: {
    weighted: "Weighted",
    average: "Average",
    add_up: "Add up",
    one_only: "One only",
    best_n: "Best of",
    custom: "Lines",
  } as Record<Choice, string>,
  choiceHelp: {
    weighted: "Each counts by its weight, out of 100.",
    average: "Each counts the same.",
    add_up: "Marks added up, full marks added up.",
    one_only: "One exam or term is the result.",
    best_n: "The best few for each subject.",
    custom: "Lines with a part each, like Theory 70 + Practical 30.",
  } as Record<Choice, string>,
  pickExams: "Exams in this term",
  pickTerms: "Terms",
  noExams: "This term has no exams yet. Add one from Exams first.",
  noTerms: "This session has no terms yet.",
  bestN: "Best how many",
  lines: "Lines",
  addLine: "Add line",
  part: "Part (optional)",
  partHelp: "Theory, Practical. Blank for the whole subject.",
  lineFor: "For",
  lineForOthers: "Every subject no other line picks. Tap subjects to limit this line to them.",
  lineForSome: (n: number) => `Only ${n === 1 ? "this subject" : `these ${n} subjects`}. Their lines add up to 100 on their own.`,
  weight: "Weight",
  mustPassLine: "Must pass this line",
  removeLine: "Remove line",
  passRule: "Pass rule",
  classDefault: "The class's default rule",
  noPassFail: "No pass or fail",
  display: "Marks shown as",
  displays: { full_marks: "Out of full marks", percent: "Percent" },
  showRank: "Show rank",
  ties: "Equal marks",
  tieOptions: { competition: "1, 1, 3", dense: "1, 1, 2" },
  finalHead: "Promotion",
  whenFailed: "When a student fails",
  failOptions: { not_promoted: "Not promoted", compartment: "Compartment", re_exam: "Re-exam", promote_anyway: "Promote anyway" } as Record<WhenFailed, string>,
  compartmentMax: "Most subjects for compartment",
  minAttendance: "Minimum attendance",
  minAttendanceHelp: "Blank for none.",
  save: "Save",
  leaveTitle: "Leave without saving?",
  leaveBody: "Your changes to this setup will be lost.",
  keep: "Keep editing",
  leave: "Leave",
  readonly: "You can see this setup. Changing it needs exam setup access.",
};

type Target = { kind: TargetKind; termId: string | null };

/**
 * HOW RESULTS ARE MADE (ADR-079, rules page §4). For each term (from its
 * exams) and the final (from the terms): one of five plain choices or custom
 * lines, the pass rule, how marks and ranks show, and the final's promotion
 * settings. A school sets this once a year; a class may differ.
 */
export function ResultSetupScreen() {
  const { scope, yearId } = useSetupArgs();
  const terms = useSetupTerms();
  const exams = useSetupExams();
  const classes = useSetupClasses();
  const rules = usePassRules();
  const termRows = useMemo(() => [...(terms.data ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber), [terms.data]);
  const [target, setTarget] = useState<Target | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const current: Target | null = target ?? (termRows[0] ? { kind: "term", termId: termRows[0].id } : null);

  const frame = (children: ReactNode) => (
    <ScreenFrame
      title={t.title}
      meta={t.meta}
      backAccessibilityLabel={copy.common.back}
      backTestID="result-setup-back"
      titleTestID="result-setup-title"
      onRefresh={() => {
        void terms.refetch();
        void exams.refetch();
      }}
      refreshing={terms.isRefetching || exams.isRefetching}
    >
      {children}
    </ScreenFrame>
  );

  if (!scope.canRead) return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} testID="result-setup-denied" />);
  if (terms.isPending || exams.isPending)
    return frame(
      <View style={styles.gap} testID="result-setup-loading">
        <Skeleton height={48} />
        <Skeleton height={220} />
      </View>,
    );
  if (terms.isError) return frame(<ErrorCard cause={terms.error} onRetry={() => void terms.refetch()} testID="result-setup-error" />);
  if (exams.isError) return frame(<ErrorCard cause={exams.error} onRetry={() => void exams.refetch()} testID="result-setup-exams-error" />);
  if (!current) return frame(<EmptyState icon="calendarOff" title={t.noTerms} message="" testID="result-setup-no-terms" />);

  const classRows = [...(classes.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder || a.name.localeCompare(b.name));
  const segValue = current.kind === "final" ? "final" : (current.termId ?? "");
  // Only what this class sits (every exam for "Every class"), in date order. The default is
  // what the server falls back to: the class's last counting exam in the term, or for the
  // final its last term with such an exam (result-loader).
  const classExams = (exams.data ?? [])
    .filter((e) => !classId || e.scheduledClassIds.includes(classId))
    .sort((a, b) => (a.firstDate ?? "9999").localeCompare(b.firstDate ?? "9999"));
  const counts = (e: (typeof classExams)[number]) => e.countsTowardTermResult && e.examType !== "mock" && e.examType !== "supplementary" && e.examType !== "improvement";
  const termsWithExams = termRows.filter((r) => classExams.some((e) => e.termId === r.id && counts(e)));
  const sources =
    current.kind === "term"
      ? classExams.filter((e) => e.termId === current.termId).map((e) => ({ id: e.id, name: e.name }))
      : (classId ? termsWithExams : termRows).map((r) => ({ id: r.id, name: r.name }));
  const defaultId =
    current.kind === "term" ? (classExams.filter((e) => e.termId === current.termId && counts(e)).at(-1)?.id ?? null) : (sources.at(-1)?.id ?? null);
  // On a final, a line may also be one exam's part (Class 11: PT 1 Theory, Annual Practical).
  const termName = new Map(termRows.map((r) => [r.id, r.name]));
  const lineSources = current.kind === "final" ? [...sources, ...classExams.map((e) => ({ id: e.id, name: `${e.name} (${termName.get(e.termId) ?? "exam"})` }))] : sources;
  const examIds = new Set(current.kind === "final" ? classExams.map((e) => e.id) : []);

  return frame(
    <View style={styles.body}>
      <ChoicePills
        label="Which result"
        value={segValue}
        options={[...termRows.map((r) => ({ value: r.id, label: r.name })), { value: "final", label: t.final }]}
        onChange={(v) => setTarget(v === "final" ? { kind: "final", termId: null } : { kind: "term", termId: v })}
        testIDPrefix="result-setup-target"
      />
      <SelectField
        label={t.forWho}
        valueLabel={classId ? (classRows.find((c) => c.id === classId)?.name ?? null) : t.everyClass}
        placeholder={t.everyClass}
        options={[{ id: "__all", label: t.everyClass, detail: t.everyClassDetail }, ...classRows.map((c) => ({ id: c.id, label: c.name }))]}
        currentId={classId ?? "__all"}
        onSelect={(id) => setClassId(id === "__all" ? null : id)}
        testID="result-setup-class"
      />
      <SetupEditor
        key={`${segValue}|${classId ?? "all"}`}
        yearId={yearId}
        kind={current.kind}
        termId={current.termId}
        classId={classId}
        sources={sources}
        defaultId={defaultId}
        lineSources={lineSources}
        examIds={examIds}
        rules={(rules.data ?? []).filter((r) => r.isActive).map((r) => ({ id: r.id, name: r.name }))}
        canEdit={scope.canUpdate}
      />
    </View>,
  );
}

function SetupEditor({
  yearId,
  kind,
  termId,
  classId,
  sources,
  defaultId,
  lineSources,
  examIds,
  rules,
  canEdit,
}: {
  yearId: string;
  kind: TargetKind;
  termId: string | null;
  classId: string | null;
  sources: { id: string; name: string }[];
  defaultId: string | null;
  lineSources: { id: string; name: string }[];
  examIds: ReadonlySet<string>;
  rules: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const { args } = useSetupArgs();
  const actions = useSetupActions();
  const key = { academicYearId: yearId, forClassId: classId, kind, termId, examId: null };
  const saved = trpc.exam.resultsV2.setup.useQuery({ ...args, ...key }, { enabled: Boolean(yearId), staleTime: 30_000 });
  // A class with no setup of its own follows the one saved for every class.
  const school = trpc.exam.resultsV2.setup.useQuery({ ...args, ...key, forClassId: null }, { enabled: Boolean(yearId && classId), staleTime: 30_000 });
  // A line can be for some subjects only (Class 11 sciences); that needs one class.
  const classSubjects = trpc.exam.resultsV2.classSubjects.useQuery({ ...args, academicYearId: yearId, classId: classId ?? "" }, { enabled: Boolean(yearId && classId && args.organizationId), staleTime: 60_000 });
  const lineSubjects = (classSubjects.data ?? []).filter((s) => !s.combinedIntoMappingId).map((s) => ({ id: s.subjectId, name: s.name }));
  const ids = sources.map((s) => s.id);
  const [form, setForm] = useState<SetupForm | null>(null);
  const [dirty, setDirty] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [serverError, setServerError] = useState<unknown>(null);
  const [justSaved, setJustSaved] = useState(false);
  useUnsavedChanges(dirty, { title: t.leaveTitle, body: t.leaveBody, keepEditing: t.keep, discard: t.leave });

  const defaults = useYearDefaults();
  if (saved.isPending || (classId && (school.isPending || defaults.isPending))) return <Skeleton height={260} />;
  if (saved.isError) return <ErrorCard cause={saved.error} onRetry={() => void saved.refetch()} testID="result-setup-read-error" />;
  if (classId && school.isError) return <ErrorCard cause={school.error} onRetry={() => void school.refetch()} testID="result-setup-school-error" />;
  if (classId && defaults.isError) return <ErrorCard cause={defaults.error} onRetry={() => void defaults.refetch()} testID="result-setup-defaults-error" />;
  const fromSchool = saved.data || !classId ? null : ((school.data as SavedSetup | null) ?? null);
  // A class with no pass or fail keeps that when it starts from every class's setup.
  const noPassFail = classId !== null && (defaults.data ?? []).some((d) => d.classId === classId && d.noPassFail);
  const inherited = fromSchool && noPassFail ? { ...fromSchool, passRuleId: null } : fromSchool;
  const inUse = (saved.data as SavedSetup | null) ?? inherited;
  const shown = form ?? formOf(inUse, defaultId ? [defaultId] : []);
  // Moving off a default nobody chose starts clean: the default exam stays ticked otherwise and is easy to save by mistake.
  const untouchedDefault = !inUse && !dirty;
  const nameOf = (id: string) => lineSources.find((s) => s.id === id)?.name ?? "?";
  const edit = (patch: Partial<SetupForm>) => {
    setForm({ ...shown, ...patch });
    setDirty(true);
    setProblem(null);
    setJustSaved(false);
  };
  const toggle = (id: string) => {
    if (shown.choice === "one_only") return edit({ picked: [id] });
    const on = shown.picked.includes(id);
    // Keep the source order, not the tap order.
    edit({ picked: on ? shown.picked.filter((p) => p !== id) : ids.filter((s) => s === id || shown.picked.includes(s)) });
  };

  const save = async () => {
    const built = buildSetup(shown, kind, examIds);
    if (!built.ok) {
      setProblem(built.problem);
      return;
    }
    setServerError(null);
    try {
      await actions.saveSetup.mutateAsync({ ...args, ...key, ...built.value });
      setDirty(false);
      setForm(null);
      setJustSaved(true);
    } catch (cause) {
      setServerError(cause);
    }
  };

  if (sources.length === 0) return <Notice tone="neutral" icon="info" message={kind === "term" ? t.noExams : t.noTerms} testID="result-setup-no-sources" />;

  const choiceOptions = (["weighted", "average", "add_up", "one_only", "best_n", "custom"] as Choice[]).map((c) => ({ value: c, label: t.choices[c] }));
  const ruleOptions = [{ id: "default", label: t.classDefault }, { id: "none", label: t.noPassFail }, ...rules.map((r) => ({ id: r.id, label: r.name }))];
  const ruleLabel = ruleOptions.find((o) => o.id === shown.rule)?.label ?? t.classDefault;

  return (
    <View style={styles.body}>
      {!canEdit ? <Notice tone="neutral" icon="info" message={t.readonly} testID="result-setup-readonly" /> : null}
      <Card testID="result-setup-sentence">
        <ThemedText variant="meta">{dirty ? "Not saved yet" : justSaved ? t.saved : saved.data ? "Set up" : inherited ? t.sameAsSchool : t.usingDefault}</ThemedText>
        <ThemedText variant="name" style={styles.sentence}>
          {untouchedDefault && !classId ? (kind === "final" ? t.everyDefaultFinal : t.everyDefault) : setupSentence(shown, nameOf)}
        </ThemedText>
        {!saved.data && !dirty ? <ThemedText variant="meta">{inherited ? t.sameBody : t.defaultBody}</ThemedText> : null}
      </Card>

      <ChoicePills
        label={t.choice}
        value={shown.choice}
        options={choiceOptions}
        onChange={(c) => edit({ choice: c, picked: c === "one_only" ? shown.picked.slice(-1) : untouchedDefault ? [] : shown.picked, custom: c === "custom" && shown.custom.length === 0 ? [{ key: "l0", sourceId: ids[ids.length - 1] ?? "", part: "", weight: "", mustPass: false }] : shown.custom })}
        help={t.choiceHelp[shown.choice]}
        testIDPrefix="result-setup-choice"
      />

      {shown.choice !== "custom" ? (
        <View style={styles.gapSm}>
          <SectionHead title={kind === "term" ? t.pickExams : t.pickTerms} />
          <Card padless>
            {sources.map((s, i) => {
              const on = shown.picked.includes(s.id);
              return (
                <View key={s.id} style={[styles.sourceRow, i > 0 ? styles.divider : null]}>
                  <Pressable
                    onPress={() => toggle(s.id)}
                    disabled={!canEdit}
                    accessibilityRole={shown.choice === "one_only" ? "radio" : "checkbox"}
                    accessibilityState={{ checked: on }}
                    style={styles.sourceHit}
                    testID={`result-setup-source-${s.id}`}
                  >
                    <View style={[styles.tick, on ? styles.tickOn : null, shown.choice === "one_only" ? styles.radio : null]}>{on ? <AppIcon name="check" size={14} color={colors.surface} /> : null}</View>
                    <ThemedText variant="bodyStrong" style={styles.grow}>
                      {s.name}
                    </ThemedText>
                  </Pressable>
                  {shown.choice === "weighted" && on ? (
                    <View style={styles.weight}>
                      <FormField label={t.weight} value={shown.weights[s.id] ?? ""} onChangeText={(v) => edit({ weights: { ...shown.weights, [s.id]: v } })} keyboardType="decimal-pad" suffix="%" editable={canEdit} testID={`result-setup-weight-${s.id}`} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Card>
          {shown.choice === "best_n" ? <FormField label={t.bestN} value={shown.best} onChangeText={(v) => edit({ best: v })} keyboardType="number-pad" editable={canEdit} testID="result-setup-best" /> : null}
        </View>
      ) : (
        <CustomLines lines={shown.custom} sources={lineSources} subjects={lineSubjects} canEdit={canEdit} onChange={(custom) => edit({ custom })} />
      )}

      <SelectField label={t.passRule} valueLabel={ruleLabel} placeholder={t.classDefault} options={ruleOptions} currentId={shown.rule} onSelect={(id) => edit({ rule: id })} disabled={!canEdit} testID="result-setup-rule" />
      <ChoicePills label={t.display} value={shown.display} options={[{ value: "full_marks", label: t.displays.full_marks }, { value: "percent", label: t.displays.percent }]} onChange={(v) => edit({ display: v })} testIDPrefix="result-setup-display" />
      <SwitchRow label={t.showRank} value={shown.showRank} onChange={(v) => edit({ showRank: v })} disabled={!canEdit} testID="result-setup-rank" />
      {shown.showRank ? <ChoicePills label={t.ties} value={shown.rankTies} options={[{ value: "competition", label: t.tieOptions.competition }, { value: "dense", label: t.tieOptions.dense }]} onChange={(v) => edit({ rankTies: v })} testIDPrefix="result-setup-ties" /> : null}

      {kind === "final" ? (
        <View style={styles.gapSm}>
          <SectionHead title={t.finalHead} />
          <ChoicePills label={t.whenFailed} value={shown.whenFailed} options={(Object.keys(t.failOptions) as WhenFailed[]).map((w) => ({ value: w, label: t.failOptions[w] }))} onChange={(v) => edit({ whenFailed: v })} testIDPrefix="result-setup-failed" />
          {shown.whenFailed === "compartment" ? <FormField label={t.compartmentMax} value={shown.compartmentMax} onChangeText={(v) => edit({ compartmentMax: v })} keyboardType="number-pad" editable={canEdit} testID="result-setup-compartment" /> : null}
          <FormField label={t.minAttendance} value={shown.minAttendance} onChangeText={(v) => edit({ minAttendance: v })} keyboardType="decimal-pad" suffix="%" help={t.minAttendanceHelp} editable={canEdit} testID="result-setup-attendance" />
        </View>
      ) : null}

      {problem ? <Notice tone="critical" message={problem} testID="result-setup-problem" /> : null}
      {serverError ? <Notice tone="critical" title="Not saved" message={errorMessage(serverError)} testID="result-setup-server-error" /> : null}
      {canEdit ? <CapsuleButton title={t.save} onPress={() => void save()} loading={actions.saveSetup.isPending} disabled={actions.saveSetup.isPending || (!dirty && Boolean(saved.data))} testID="result-setup-save" /> : null}
    </View>
  );
}

function CustomLines({ lines, sources, subjects, canEdit, onChange }: { lines: CustomLine[]; sources: { id: string; name: string }[]; subjects: { id: string; name: string }[]; canEdit: boolean; onChange: (next: CustomLine[]) => void }) {
  const patch = (key: string, p: Partial<CustomLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...p } : l)));
  return (
    <View style={styles.gapSm}>
      <SectionHead title={t.lines} />
      {lines.map((l, i) => (
        <Card key={l.key} testID={`result-setup-line-${i}`}>
          <View style={styles.gapSm}>
            <SelectField label={`Line ${i + 1}`} valueLabel={sources.find((s) => s.id === l.sourceId)?.name ?? null} placeholder="Pick" options={sources.map((s) => ({ id: s.id, label: s.name }))} currentId={l.sourceId} onSelect={(id) => patch(l.key, { sourceId: id })} disabled={!canEdit} testID={`result-setup-line-source-${i}`} />
            <FormField label={t.part} value={l.part} onChangeText={(v) => patch(l.key, { part: v })} help={t.partHelp} editable={canEdit} testID={`result-setup-line-part-${i}`} />
            {subjects.length > 0 ? (
              <View style={styles.gapXs}>
                <ThemedText variant="bodyStrong">{t.lineFor}</ThemedText>
                <View style={styles.chips}>
                  {subjects.map((s) => {
                    const on = l.subjectIds?.includes(s.id) ?? false;
                    const next = on ? (l.subjectIds ?? []).filter((x) => x !== s.id) : [...(l.subjectIds ?? []), s.id];
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => patch(l.key, { subjectIds: next.length ? next : null })}
                        disabled={!canEdit}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        style={[styles.chip, on ? styles.chipOn : null]}
                        testID={`result-setup-line-subject-${i}-${s.id}`}
                      >
                        <ThemedText style={[styles.chipText, on ? styles.chipTextOn : null]}>{s.name}</ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
                <ThemedText variant="meta">{l.subjectIds?.length ? t.lineForSome(l.subjectIds.length) : t.lineForOthers}</ThemedText>
              </View>
            ) : null}
            <FormField label={t.weight} value={l.weight} onChangeText={(v) => patch(l.key, { weight: v })} keyboardType="decimal-pad" suffix="%" editable={canEdit} testID={`result-setup-line-weight-${i}`} />
            <SwitchRow label={t.mustPassLine} value={l.mustPass} onChange={(v) => patch(l.key, { mustPass: v })} disabled={!canEdit} testID={`result-setup-line-must-${i}`} />
            {lines.length > 1 && canEdit ? <CapsuleButton title={t.removeLine} variant="secondary" size="compact" onPress={() => onChange(lines.filter((x) => x.key !== l.key))} style={styles.start} testID={`result-setup-line-remove-${i}`} /> : null}
          </View>
        </Card>
      ))}
      {canEdit && lines.length < 20 ? (
        <CapsuleButton title={t.addLine} icon="add" variant="secondary" size="compact" onPress={() => onChange([...lines, { key: `l${Date.now()}`, sourceId: "", part: "", weight: "", mustPass: false }])} style={styles.start} testID="result-setup-add-line" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  gap: { gap: spacing.md },
  gapSm: { gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  sentence: { marginTop: spacing.xxs },
  sourceRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, gap: spacing.xs },
  sourceHit: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: touch.row },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  tick: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  radio: { borderRadius: radius.full },
  weight: { paddingBottom: spacing.sm },
  start: { alignSelf: "flex-start" },
  gapXs: { gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { minHeight: 36, paddingHorizontal: 13, borderRadius: radius.full, backgroundColor: colors.field, justifyContent: "center" },
  chipOn: { backgroundColor: colors.ink },
  chipText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.tone.neutral.fg },
  chipTextOn: { color: colors.surface },
});
