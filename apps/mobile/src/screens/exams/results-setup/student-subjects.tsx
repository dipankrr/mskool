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
import { FormSheet } from "../../../components/form-sheet";
import { Notice } from "../../../components/notice";
import { ScreenFrame } from "../../../components/screen-frame";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { useUnsavedChanges } from "../../../hooks/use-unsaved-changes";
import { copy } from "../../../lib/copy";
import { errorMessage } from "../../../lib/errors";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { radius, spacing, touch } from "../../../theme/tokens";
import { useSetupArgs, useSetupClasses } from "./use-results-setup";

const t = {
  title: "Student subjects",
  meta: "Who takes which optional subject, and stream",
  classLabel: "Class",
  noOptional: "This class has no optional subjects. Mark a subject optional in Subject & Mapping first.",
  missing: (n: number) => (n === 1 ? "1 student has no optional subject yet" : `${n} students have no optional subject yet`),
  allPicked: "Every student has an optional subject",
  select: "Select",
  done: "Done",
  selected: (n: number) => `${n} selected`,
  tick: (s: string) => `Tick ${s}`,
  untick: (s: string) => `Untick ${s}`,
  stream: "Set stream",
  streamTitle: (n: number) => (n === 1 ? "Stream for 1 student" : `Stream for ${n} students`),
  streamLabel: "Stream",
  streamHelp: "Science, Commerce, Humanities. Blank follows the section's stream.",
  streamSave: "Save stream",
  save: (n: number) => (n === 1 ? "Save 1 change" : `Save ${n} changes`),
  saved: "Saved",
  leaveTitle: "Leave without saving?",
  leaveBody: "Your ticks here aren't saved yet.",
  keep: "Keep editing",
  leave: "Leave",
  noStudents: "No students in this class yet.",
  readonly: "You can see who takes what. Changing it needs enrolment access.",
};

/**
 * WHO TAKES WHICH SUBJECT (ADR-079, rules page §2.3). The office ticks
 * optional subjects per student or for many at once, and sets a student's
 * stream where it differs from the section's. Ticks gather on the screen and
 * go in one Save; the server keeps only what differs from the class list and
 * logs every change.
 */
export function StudentSubjectsScreen() {
  const { scope, args, yearId, ready } = useSetupArgs();
  const classes = useSetupClasses();
  const classRows = useMemo(() => [...(classes.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder || a.name.localeCompare(b.name)), [classes.data]);
  const [classId, setClassId] = useState<string | null>(null);
  const current = classId ?? classRows[0]?.id ?? null;

  const frame = (children: ReactNode) => <Frame>{children}</Frame>;

  if (classes.isPending) return frame(<Skeleton height={300} />);
  if (classes.isError) return frame(<ErrorCard cause={classes.error} onRetry={() => void classes.refetch()} testID="student-subjects-classes-error" />);
  if (!current || !ready) return frame(<EmptyState icon="school" title="No classes yet" message="" testID="student-subjects-no-class" />);

  return (
    <ClassTicks
      key={current}
      args={args}
      yearId={yearId}
      classId={current}
      canEdit={scope.canEditEnrolment}
      picker={<ChoicePills label={t.classLabel} value={current} options={classRows.map((c) => ({ value: c.id, label: c.name }))} onChange={setClassId} testIDPrefix="student-subjects-class" />}
    />
  );
}

/** The screen's frame. The class view renders it itself, so its footer (Save) sits with its own state. */
function Frame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <ScreenFrame title={t.title} meta={t.meta} backAccessibilityLabel={copy.common.back} backTestID="student-subjects-back" titleTestID="student-subjects-title" footer={footer}>
      {children}
    </ScreenFrame>
  );
}

type Change = { studentId: string; mappingId: string; takes: boolean };

function ClassTicks({ args, yearId, classId, canEdit, picker }: { args: { organizationId: string; schoolId: string }; yearId: string; classId: string; canEdit: boolean; picker: ReactNode }) {
  const frame = (children: ReactNode, footer?: ReactNode) => (
    <Frame footer={footer}>
      <View style={styles.body}>
        {picker}
        {children}
      </View>
    </Frame>
  );
  const utils = trpc.useUtils();
  const data = trpc.exam.resultsV2.studentSubjects.useQuery({ ...args, academicYearId: yearId, classId }, { staleTime: 0 });
  const saveTicks = trpc.exam.resultsV2.setStudentSubjects.useMutation();
  const saveStream = trpc.exam.resultsV2.setStudentStream.useMutation();
  const [changes, setChanges] = useState<Map<string, boolean>>(new Map());
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [streamOpen, setStreamOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [savedNote, setSavedNote] = useState(false);
  useUnsavedChanges(changes.size > 0, { title: t.leaveTitle, body: t.leaveBody, keepEditing: t.keep, discard: t.leave });

  if (data.isPending) return frame(<Skeleton height={300} />);
  if (data.isError) return frame(<ErrorCard cause={data.error} onRetry={() => void data.refetch()} testID="student-subjects-error" />);
  const optional = data.data.subjects.filter((s) => s.isElective);
  if (data.data.students.length === 0) return frame(<Notice tone="neutral" icon="info" message={t.noStudents} testID="student-subjects-empty" />);

  const key = (studentId: string, mappingId: string) => `${studentId}|${mappingId}`;
  const takes = (studentId: string, mappingId: string, base: boolean) => changes.get(key(studentId, mappingId)) ?? base;
  const setTake = (studentId: string, mappingId: string, base: boolean, next: boolean) => {
    const m = new Map(changes);
    if (next === base) m.delete(key(studentId, mappingId));
    else m.set(key(studentId, mappingId), next);
    setChanges(m);
    setSavedNote(false);
  };
  const baseOf = (studentId: string, mappingId: string) => data.data.students.find((s) => s.studentId === studentId)?.takes.includes(mappingId) ?? false;
  const bulk = (mappingId: string, next: boolean) => {
    const m = new Map(changes);
    for (const id of picked) {
      const base = baseOf(id, mappingId);
      if (next === base) m.delete(key(id, mappingId));
      else m.set(key(id, mappingId), next);
    }
    setChanges(m);
    setSavedNote(false);
  };
  const missing = optional.length ? data.data.students.filter((s) => !optional.some((o) => takes(s.studentId, o.mappingId, s.takes.includes(o.mappingId)))).length : 0;

  const save = async () => {
    setError(null);
    const list: Change[] = [...changes].map(([k, v]) => {
      const [studentId, mappingId] = k.split("|") as [string, string];
      return { studentId, mappingId, takes: v };
    });
    try {
      await saveTicks.mutateAsync({ ...args, academicYearId: yearId, classId, changes: list });
      await Promise.all([data.refetch(), utils.exam.resultsV2.class.invalidate(), utils.exam.marks.entry.invalidate()]);
      setChanges(new Map());
      setSavedNote(true);
    } catch (cause) {
      setError(cause);
    }
  };

  return frame(
    <View style={styles.body}>
      {!canEdit ? <Notice tone="neutral" icon="info" message={t.readonly} /> : null}
      {optional.length === 0 ? (
        <Notice tone="neutral" icon="info" message={t.noOptional} testID="student-subjects-no-optional" />
      ) : (
        <Notice tone={missing > 0 ? "caution" : "positive"} icon={missing > 0 ? "info" : "checkCircle"} message={missing > 0 ? t.missing(missing) : t.allPicked} testID="student-subjects-missing" />
      )}
      {savedNote ? <Notice tone="positive" message={t.saved} testID="student-subjects-saved" /> : null}
      {error ? <Notice tone="critical" title="Not saved" message={errorMessage(error)} testID="student-subjects-save-error" /> : null}

      {canEdit ? (
        <View style={styles.bar}>
          <ThemedText variant="meta">{selecting ? t.selected(picked.size) : `${data.data.students.length} students`}</ThemedText>
          <CapsuleButton
            title={selecting ? t.done : t.select}
            variant="secondary"
            size="mini"
            onPress={() => {
              setSelecting(!selecting);
              setPicked(new Set());
            }}
            testID="student-subjects-select"
          />
        </View>
      ) : null}

      {selecting && picked.size > 0 ? (
        <Card testID="student-subjects-bulk">
          <View style={styles.bulk}>
            {optional.map((o) => (
              <View key={o.mappingId} style={styles.bulkRow}>
                <CapsuleButton title={t.tick(o.name)} size="mini" onPress={() => bulk(o.mappingId, true)} testID={`student-subjects-bulk-tick-${o.mappingId}`} />
                <CapsuleButton title={t.untick(o.name)} variant="secondary" size="mini" onPress={() => bulk(o.mappingId, false)} testID={`student-subjects-bulk-untick-${o.mappingId}`} />
              </View>
            ))}
            <CapsuleButton title={t.stream} variant="secondary" size="mini" onPress={() => setStreamOpen(true)} testID="student-subjects-bulk-stream" />
          </View>
        </Card>
      ) : null}

      <Card padless testID="student-subjects-list">
        {data.data.students.map((s, i) => {
          const on = picked.has(s.studentId);
          const stream = s.ownStream ?? s.sectionStream;
          return (
            <View key={s.studentId} style={[styles.row, i > 0 ? styles.divider : null, on ? styles.rowOn : null]} testID={`student-subjects-row-${s.studentId}`}>
              <Pressable
                disabled={!selecting}
                onPress={() => {
                  const n = new Set(picked);
                  if (on) n.delete(s.studentId);
                  else n.add(s.studentId);
                  setPicked(n);
                }}
                accessibilityRole={selecting ? "checkbox" : undefined}
                accessibilityState={selecting ? { checked: on } : undefined}
                style={styles.who}
              >
                {selecting ? <View style={[styles.tick, on ? styles.tickOn : null]}>{on ? <AppIcon name="check" size={14} color={colors.surface} /> : null}</View> : null}
                <View style={styles.grow}>
                  <ThemedText variant="bodyStrong" numberOfLines={1}>{`${s.firstName} ${s.lastName}`.trim()}</ThemedText>
                  <ThemedText variant="meta" numberOfLines={1}>
                    {[s.sectionName ? `Section ${s.sectionName}` : null, s.rollNumber ? `roll ${s.rollNumber}` : null, stream ? `${stream}${s.ownStream ? "" : " (section)"}` : null].filter(Boolean).join(" · ")}
                  </ThemedText>
                </View>
              </Pressable>
              {optional.length > 0 ? (
                <View style={styles.chips}>
                  {optional.map((o) => {
                    const base = s.takes.includes(o.mappingId);
                    const has = takes(s.studentId, o.mappingId, base);
                    const changed = has !== base;
                    return (
                      <Pressable
                        key={o.mappingId}
                        disabled={!canEdit || selecting}
                        onPress={() => setTake(s.studentId, o.mappingId, base, !has)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: has }}
                        accessibilityLabel={`${o.name} for ${s.firstName}`}
                        style={[styles.chip, has ? styles.chipOn : null, changed ? styles.chipChanged : null]}
                        testID={`student-subjects-chip-${s.studentId}-${o.mappingId}`}
                      >
                        {has ? <AppIcon name="check" size={14} color={colors.accentDeep} /> : null}
                        <ThemedText variant="meta" color={has ? colors.accentDeep : colors.muted}>
                          {o.name}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}
      </Card>


      {streamOpen ? (
        <StreamSheet
          count={picked.size}
          busy={saveStream.isPending}
          onClose={() => setStreamOpen(false)}
          onSave={async (stream) => {
            await saveStream.mutateAsync({ ...args, academicYearId: yearId, classId, studentIds: [...picked], stream });
            await Promise.all([data.refetch(), utils.exam.resultsV2.class.invalidate()]);
            setStreamOpen(false);
            setSavedNote(true);
          }}
        />
      ) : null}
    </View>,
    changes.size > 0 ? (
      <CapsuleButton title={t.save(changes.size)} icon="check" onPress={() => void save()} loading={saveTicks.isPending} disabled={saveTicks.isPending} testID="student-subjects-save" />
    ) : undefined,
  );
}

function StreamSheet({ count, busy, onClose, onSave }: { count: number; busy: boolean; onClose: () => void; onSave: (stream: string | null) => Promise<void> }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<unknown>(null);
  return (
    <FormSheet
      title={t.streamTitle(count)}
      onClose={busy ? () => {} : onClose}
      testIDPrefix="student-stream"
      footer={
        <View style={styles.body}>
          {error ? <Notice tone="critical" message={errorMessage(error)} /> : null}
          <CapsuleButton
            title={t.streamSave}
            onPress={() => {
              setError(null);
              onSave(value.trim() || null).catch(setError);
            }}
            loading={busy}
            disabled={busy}
            testID="student-stream-save"
          />
        </View>
      }
    >
      <FormField label={t.streamLabel} value={value} onChangeText={setValue} help={t.streamHelp} maxLength={50} testID="student-stream-value" />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bulk: { gap: spacing.sm },
  bulkRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  row: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
  rowOn: { backgroundColor: colors.accentTint },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  who: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: touch.row - 12 },
  tick: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.full, backgroundColor: colors.field },
  chipOn: { backgroundColor: colors.tone.positive.bg },
  chipChanged: { borderWidth: 2, borderColor: colors.tone.caution.fg },
});
