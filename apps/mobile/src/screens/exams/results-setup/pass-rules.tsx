import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../../components/capsule-button";
import { Card } from "../../../components/card";
import { ChoiceSheet } from "../../../components/choice-sheet";
import { EmptyState } from "../../../components/empty-state";
import { ErrorCard } from "../../../components/error-card";
import { FormField } from "../../../components/form-field";
import { FormSheet } from "../../../components/form-sheet";
import { Notice } from "../../../components/notice";
import { ScreenFrame } from "../../../components/screen-frame";
import { Skeleton } from "../../../components/skeleton";
import { SwitchRow } from "../../../components/switch-row";
import { ThemedText } from "../../../components/themed-text";
import { useBranchMeta } from "../../../hooks/use-active-context";
import { copy } from "../../../lib/copy";
import { errorMessage } from "../../../lib/errors";
import { emptyRuleForm, formOf, gradeChoices, olderRuleLine, parseRuleForm, ruleLines } from "../../../lib/pass-rules";
import type { PassRule, RuleForm, RuleFormErrors } from "../../../lib/pass-rules";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { spacing, touch } from "../../../theme/tokens";
import { QuietChip, SectionHead } from "../grading/ui";
import { usePassCriteriaAdmin } from "../grading/use-grading";
import { usePassRules, useSetupActions, useSetupArgs, useSetupClasses, useSetupSubjects, useYearDefaults } from "./use-results-setup";

const t = {
  title: "Pass rules",
  add: "Add rule",
  rules: "Rules",
  count: (n: number) => (n === 1 ? "1 rule" : `${n} rules`),
  emptyTitle: "No pass rules yet",
  emptyBody: "Start from a ready-made rule and edit it, or add your own.",
  olderTitle: "Results use your older rule",
  olderBody: (line: string) => `${line[0]!.toUpperCase()}${line.slice(1)}. To replace it, add a rule and pick it for the school.`,
  presetsHead: "Ready-made",
  // The names and rules the server's presets make (result-setup-rules.ts).
  presets: [
    { value: "simple_33" as const, label: "Simple 33%", note: "33% in every subject" },
    { value: "cbse_9_11" as const, label: "CBSE Class 9 / 11", note: "33% each, 33% overall" },
    { value: "icse_9" as const, label: "ICSE Class 9", note: "33%, best 5 subjects, E fails" },
    { value: "isc_11" as const, label: "ISC Class 11", note: "35%, 5 subjects" },
  ],
  defaultsHead: "Which rule each class uses",
  defaultsHint: "A class without its own uses the school's",
  school: "Whole school",
  noRule: "Papers' pass marks",
  olderRule: "Your older rule",
  noPassFail: "No pass or fail",
  noPassFailNote: "Marks and grades only, in every exam, term and the final",
  pickRule: (who: string) => `Pass rule for ${who}`,
  sameAsSchool: "Same as the school",
  inUse: "In use",
  editTitle: "Edit pass rule",
  newTitle: "New pass rule",
  name: "Name",
  namePlaceholder: "Classes 1-8",
  subjectPass: "Pass a subject at",
  subjectPassHelp: "Blank uses each subject's own pass mark.",
  everySubject: "Must pass every subject",
  minSubjects: "Subjects to pass",
  mustPass: "Must pass, whatever the count",
  mustPassHelp: "Tap to add or remove.",
  overall: "Overall at least",
  overallHelp: "Blank for no overall minimum.",
  failingGrades: "Grades that count as a fail",
  failingGradesHelp: "Only for subjects given a grade instead of marks. None picked: no grade fails.",
  noScales: "Add a grading scale first.",
  grace: "Grace marks",
  graceHelp: "Rescues a near miss, up to these limits.",
  gracePer: "Up to, a subject",
  graceTotal: "Up to, in all",
  absentFails: "Absent fails a must-pass part",
  exemptFull: "Exempt leaves the subject's full marks out",
  save: "Save rule",
  retire: "Retire this rule",
  retireBody: "Classes using it go back to the school's rule. Results already published keep theirs.",
  denied: "You can see these rules. Changing them needs exam setup access.",
};

/**
 * PASS RULES (ADR-079, rules page §5.3). A school keeps a few named rules
 * ("Classes 1-8", "ICSE Class 9") and picks one for the school and, where it
 * differs, for a class. Results read the rule when they are opened, so a
 * change shows on every unpublished result at once.
 */
export function PassRulesScreen() {
  const { scope } = useSetupArgs();
  const branch = useBranchMeta();
  const rules = usePassRules();
  const defaults = useYearDefaults();
  const older = (usePassCriteriaAdmin().data ?? []).find((r) => r.classId === null);
  /** With no named rule picked, results still pass or fail: by the older rule, or by each paper's pass mark. */
  const noRule = older ? t.olderRule : t.noRule;
  const classes = useSetupClasses();
  const subjects = useSetupSubjects();
  const actions = useSetupActions();
  const [editing, setEditing] = useState<PassRule | "new" | null>(null);
  const [picking, setPicking] = useState<{ classId: string | null; name: string } | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const active = (rules.data ?? []).filter((r) => r.isActive) as PassRule[];
  const subjectName = (id: string) => (subjects.data ?? []).find((s) => s.id === id)?.name ?? null;
  const ruleName = (id: string | null) => (id ? (active.find((r) => r.id === id)?.name ?? null) : null);
  const classRows = [...(classes.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder || a.name.localeCompare(b.name));
  const defaultRows = defaults.data ?? [];
  const noPassFail = (classId: string | null) => defaultRows.some((d) => d.classId === classId && d.noPassFail);
  const schoolRuleId = defaultRows.find((d) => d.classId === null)?.passRuleId ?? null;
  const classRuleId = (classId: string) => defaultRows.find((d) => d.classId === classId)?.passRuleId ?? null;
  const schoolLabel = noPassFail(null) ? t.noPassFail : (ruleName(schoolRuleId) ?? noRule);
  const usedIds = new Set(defaultRows.map((d) => d.passRuleId).filter(Boolean));

  const frame = (children: ReactNode) => (
    <ScreenFrame
      title={t.title}
      meta={branch}
      backAccessibilityLabel={copy.common.back}
      backTestID="pass-rules-back"
      titleTestID="pass-rules-title"
      action={scope.canUpdate && active.length > 0 ? { label: t.add, icon: "add", onPress: () => setEditing("new"), testID: "pass-rules-add" } : undefined}
      onRefresh={() => {
        void rules.refetch();
        void defaults.refetch();
      }}
      refreshing={rules.isRefetching || defaults.isRefetching}
    >
      {children}
    </ScreenFrame>
  );

  if (!scope.canRead) return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} testID="pass-rules-denied" />);
  if (rules.isPending || defaults.isPending)
    return frame(
      <View style={styles.gap} testID="pass-rules-loading">
        <Skeleton height={96} />
        <Skeleton height={96} />
      </View>,
    );
  if (rules.isError) return frame(<ErrorCard cause={rules.error} onRetry={() => void rules.refetch()} testID="pass-rules-error" />);

  const applyPreset = async (preset: (typeof t.presets)[number]["value"]) => {
    setActionError(null);
    try {
      await actions.preset.mutateAsync({ ...actions.args, preset });
    } catch (cause) {
      setActionError(cause);
    }
  };

  const pickOptions = [
    ...(picking?.classId ? [{ id: "__school", label: t.sameAsSchool, detail: schoolLabel }] : [{ id: "__none", label: noRule }]),
    { id: "__no_pass_fail", label: t.noPassFail, detail: t.noPassFailNote },
    ...active.map((r) => ({ id: r.id, label: r.name })),
  ];

  return frame(
    <View style={styles.body}>
      {!scope.canUpdate ? <Notice tone="neutral" icon="info" message={t.denied} testID="pass-rules-readonly" /> : null}
      {actionError ? <Notice tone="critical" title="Not saved" message={errorMessage(actionError)} testID="pass-rules-action-error" /> : null}

      {older && !schoolRuleId && !noPassFail(null) ? <Notice tone="neutral" icon="info" title={t.olderTitle} message={t.olderBody(olderRuleLine(older))} testID="pass-rules-older" /> : null}

      {active.length === 0 ? (
        <EmptyState icon="checkCircle" title={t.emptyTitle} message={t.emptyBody} testID="pass-rules-empty">
          {scope.canUpdate ? <CapsuleButton title={t.add} icon="add" size="compact" onPress={() => setEditing("new")} testID="pass-rules-empty-add" /> : null}
        </EmptyState>
      ) : (
        <>
          <SectionHead title={t.rules} hint={t.count(active.length)} />
          <Card padless testID="pass-rules-list">
            {active.map((rule, index) => (
              <Pressable
                key={rule.id}
                disabled={!scope.canUpdate}
                onPress={() => setEditing(rule)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, index > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
                testID={`pass-rule-${rule.id}`}
              >
                <View style={styles.grow}>
                  <ThemedText variant="bodyStrong">{rule.name}</ThemedText>
                  {ruleLines(rule, subjectName).map((line) => (
                    <ThemedText key={line} variant="meta">
                      {line}
                    </ThemedText>
                  ))}
                </View>
                {usedIds.has(rule.id) ? <QuietChip label={t.inUse} tone="positive" /> : null}
              </Pressable>
            ))}
          </Card>
        </>
      )}

      {scope.canUpdate ? (
        <>
          <SectionHead title={t.presetsHead} />
          <View style={styles.presets}>
            {t.presets.map((p) => (
              <Pressable
                key={p.value}
                onPress={() => void applyPreset(p.value)}
                disabled={actions.preset.isPending}
                accessibilityRole="button"
                accessibilityLabel={`Add ${p.label}: ${p.note}`}
                style={({ pressed }) => [styles.preset, pressed ? styles.pressed : null]}
                testID={`pass-rules-preset-${p.value}`}
              >
                <ThemedText variant="bodyStrong">{p.label}</ThemedText>
                <ThemedText variant="meta">{p.note}</ThemedText>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      {active.length > 0 || defaultRows.length > 0 ? (
        <>
          <SectionHead title={t.defaultsHead} hint={t.defaultsHint} />
          {defaults.isError ? <ErrorCard cause={defaults.error} onRetry={() => void defaults.refetch()} testID="pass-rules-defaults-error" /> : null}
          <Card padless testID="pass-rules-defaults">
            {[{ id: null as string | null, name: t.school }, ...classRows.map((c) => ({ id: c.id as string | null, name: c.name }))].map((row, index) => {
              const ownRule = row.id ? classRuleId(row.id) : schoolRuleId;
              const own = noPassFail(row.id) || ownRule;
              const value = noPassFail(row.id) ? t.noPassFail : ((ownRule && ruleName(ownRule)) || schoolLabel);
              return (
                <Pressable
                  key={row.id ?? "school"}
                  disabled={!scope.canUpdate}
                  onPress={() => setPicking({ classId: row.id, name: row.name })}
                  accessibilityRole="button"
                  accessibilityLabel={`${row.name}: ${value}`}
                  style={({ pressed }) => [styles.defaultRow, index > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
                  testID={`pass-rules-default-${row.id ?? "school"}`}
                >
                  <ThemedText variant="bodyStrong" style={styles.grow}>
                    {row.name}
                  </ThemedText>
                  <ThemedText variant="meta" color={own ? colors.ink : colors.muted} numberOfLines={1} style={styles.defaultValue}>
                    {value}
                  </ThemedText>
                </Pressable>
              );
            })}
          </Card>
        </>
      ) : null}

      <ChoiceSheet
        visible={picking !== null}
        title={picking ? t.pickRule(picking.name) : ""}
        options={pickOptions}
        currentId={picking && noPassFail(picking.classId) ? "__no_pass_fail" : (picking?.classId ? classRuleId(picking.classId) : schoolRuleId) ?? (picking?.classId ? "__school" : "__none")}
        onSelect={(id) => {
          const target = picking;
          setPicking(null);
          if (!target) return;
          const passRuleId = id.startsWith("__") ? null : id;
          const keepScale = defaultRows.find((d) => d.classId === target.classId)?.gradingScaleId ?? null;
          setActionError(null);
          actions.saveDefaults
            .mutateAsync({ ...actions.args, academicYearId: scope.academicYear?.id ?? "", forClassId: target.classId, passRuleId, noPassFail: id === "__no_pass_fail", gradingScaleId: keepScale })
            .catch(setActionError);
        }}
        onDismiss={() => setPicking(null)}
        testIDPrefix="pass-rules-pick"
      />

      {editing ? (
        <RuleSheet
          rule={editing === "new" ? null : editing}
          subjects={(subjects.data ?? []).map((s) => ({ id: s.id, name: s.name }))}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </View>,
  );
}

function RuleSheet({ rule, subjects, onClose }: { rule: PassRule | null; subjects: { id: string; name: string }[]; onClose: () => void }) {
  const actions = useSetupActions();
  const [form, setForm] = useState<RuleForm>(() => (rule ? formOf(rule) : emptyRuleForm()));
  const { args, scope } = useSetupArgs();
  const scales = trpc.exam.gradingScales.list.useQuery(args, { enabled: Boolean(args.organizationId) && scope.canRead, staleTime: 60_000 });
  const grades = gradeChoices(scales.data ?? [], rule?.failingGrades ?? []);
  const [errors, setErrors] = useState<RuleFormErrors>({});
  const [serverError, setServerError] = useState<unknown>(null);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const set = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // A fix retires the complaint; the next Save checks again.
    setErrors({});
  };
  const busy = actions.saveRule.isPending || actions.retireRule.isPending;
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? null;
  const preview = parseRuleForm({ ...form, name: form.name || "x" });

  const save = async () => {
    const parsed = parseRuleForm(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setServerError(null);
    try {
      await actions.saveRule.mutateAsync({ ...actions.args, ...(rule ? { id: rule.id } : {}), ...parsed.value });
      onClose();
    } catch (cause) {
      setServerError(cause);
    }
  };

  const retire = async () => {
    if (!rule) return;
    setServerError(null);
    try {
      await actions.retireRule.mutateAsync({ ...actions.args, id: rule.id });
      onClose();
    } catch (cause) {
      setServerError(cause);
    }
  };

  return (
    <FormSheet
      visible
      title={rule ? t.editTitle : t.newTitle}
      onClose={busy ? () => {} : onClose}
      testIDPrefix="pass-rule-sheet"
      footer={
        <View style={styles.footer}>
          {serverError ? <Notice tone="critical" message={errorMessage(serverError)} testID="pass-rule-sheet-error" /> : null}
          <CapsuleButton title={t.save} onPress={() => void save()} loading={actions.saveRule.isPending} disabled={busy} testID="pass-rule-sheet-save" />
        </View>
      }
    >
      <View style={styles.form}>
        {preview.ok ? (
          <View style={styles.readBack} accessibilityLiveRegion="polite">
            {ruleLines(preview.value, subjectName).map((line) => (
              <ThemedText key={line} variant="meta" color={colors.ink}>
                {`• ${line}`}
              </ThemedText>
            ))}
          </View>
        ) : null}
        <FormField label={t.name} value={form.name} onChangeText={(v) => set("name", v)} placeholder={t.namePlaceholder} error={errors.name} maxLength={100} testID="pass-rule-name" />
        <FormField label={t.subjectPass} value={form.subjectPassPercent} onChangeText={(v) => set("subjectPassPercent", v)} suffix="%" keyboardType="decimal-pad" help={t.subjectPassHelp} error={errors.subjectPassPercent} testID="pass-rule-subject-pass" />
        <SwitchRow label={t.everySubject} value={form.everySubject} onChange={(v) => set("everySubject", v)} testID="pass-rule-every" />
        {!form.everySubject ? (
          <FormField label={t.minSubjects} value={form.minSubjects} onChangeText={(v) => set("minSubjects", v)} keyboardType="number-pad" error={errors.minSubjects} testID="pass-rule-min-subjects" />
        ) : null}
        <View style={styles.gapSm}>
          <ThemedText variant="bodyStrong">{t.mustPass}</ThemedText>
          <ThemedText variant="meta">{t.mustPassHelp}</ThemedText>
          <View style={styles.chips}>
            {subjects.map((s) => {
              const on = form.mustPassSubjectIds.includes(s.id);
              return (
                <Pressable
                  key={s.id}
                  onPress={() => set("mustPassSubjectIds", on ? form.mustPassSubjectIds.filter((id) => id !== s.id) : [...form.mustPassSubjectIds, s.id])}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={[styles.chip, on ? styles.chipOn : null]}
                  testID={`pass-rule-must-${s.id}`}
                >
                  <ThemedText variant="meta" color={on ? colors.accentDeep : colors.ink}>
                    {s.name}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
        <FormField label={t.overall} value={form.overallPercentMin} onChangeText={(v) => set("overallPercentMin", v)} suffix="%" keyboardType="decimal-pad" help={t.overallHelp} error={errors.overallPercentMin} testID="pass-rule-overall" />
        <View style={styles.gapSm}>
          <ThemedText variant="bodyStrong">{t.failingGrades}</ThemedText>
          <ThemedText variant="meta">{t.failingGradesHelp}</ThemedText>
          {scales.isSuccess && grades.length === 0 ? <ThemedText variant="meta">{t.noScales}</ThemedText> : null}
          <View style={styles.chips}>
            {grades.map((grade) => {
              const on = form.failingGrades.includes(grade);
              return (
                <Pressable
                  key={grade}
                  onPress={() => set("failingGrades", on ? form.failingGrades.filter((x) => x !== grade) : [...form.failingGrades, grade])}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={[styles.chip, on ? styles.chipOn : null]}
                  testID={`pass-rule-fails-${grade}`}
                >
                  <ThemedText variant="meta" color={on ? colors.accentDeep : colors.ink}>
                    {grade}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
        <SwitchRow label={t.grace} help={t.graceHelp} value={form.graceOn} onChange={(v) => set("graceOn", v)} testID="pass-rule-grace" />
        {form.graceOn ? (
          <View style={styles.pair}>
            <View style={styles.grow}>
              <FormField label={t.gracePer} value={form.gracePerSubject} onChangeText={(v) => set("gracePerSubject", v)} keyboardType="decimal-pad" testID="pass-rule-grace-per" />
            </View>
            <View style={styles.grow}>
              <FormField label={t.graceTotal} value={form.graceTotal} onChangeText={(v) => set("graceTotal", v)} keyboardType="decimal-pad" error={errors.grace} testID="pass-rule-grace-total" />
            </View>
          </View>
        ) : null}
        <SwitchRow label={t.absentFails} value={form.absentFailsPaper} onChange={(v) => set("absentFailsPaper", v)} testID="pass-rule-absent" />
        <SwitchRow label={t.exemptFull} value={form.exemptLeavesFullMarks} onChange={(v) => set("exemptLeavesFullMarks", v)} testID="pass-rule-exempt" />
        {rule ? (
          confirmRetire ? (
            <Notice tone="caution" title={t.retire} message={t.retireBody} testID="pass-rule-retire-confirm">
              <View style={styles.pair}>
                <CapsuleButton title={t.retire} variant="destructive" size="compact" onPress={() => void retire()} loading={actions.retireRule.isPending} disabled={busy} testID="pass-rule-retire-yes" />
                <CapsuleButton title="Keep it" variant="secondary" size="compact" onPress={() => setConfirmRetire(false)} disabled={busy} testID="pass-rule-retire-no" />
              </View>
            </Notice>
          ) : (
            <CapsuleButton title={t.retire} variant="secondary" size="compact" onPress={() => setConfirmRetire(true)} disabled={busy} testID="pass-rule-retire" style={styles.retire} />
          )
        ) : null}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  gap: { gap: spacing.md },
  gapSm: { gap: spacing.xs },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, minHeight: touch.row, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  defaultRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: touch.row, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  defaultValue: { flexShrink: 1, maxWidth: "55%", textAlign: "right" },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  preset: { flexBasis: "47%", flexGrow: 1, padding: spacing.md, borderRadius: 14, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, gap: 2 },
  footer: { gap: spacing.sm },
  form: { gap: spacing.md },
  readBack: { padding: spacing.md, borderRadius: 12, backgroundColor: colors.field, gap: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { minHeight: 36, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: 18, backgroundColor: colors.field },
  chipOn: { backgroundColor: colors.tone.positive.bg },
  pair: { flexDirection: "row", gap: spacing.sm },
  retire: { alignSelf: "flex-start" },
});
