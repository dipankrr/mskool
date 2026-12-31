import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SelectField } from "../../components/select-field";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useSessionOpen } from "../../hooks/use-session-open";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { feesCopy } from "../../lib/fees-copy";
import { formatMoney, parseMoney, sanitizeAmountInput } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { OpeningSheet } from "./previous-dues-sheet";

const words = feesCopy.setup.previousDues;

/**
 * Previous dues, one class at a time: what students already owed before this.
 * Most rows stay empty, so it reads as a list of exceptions. A student who
 * already has an entry shows it, and what is left of it, instead of a box, so a
 * wrong amount can't quietly be typed over. A tap on a name adds one with the
 * session it is from and a note.
 */
export function PreviousDuesScreen() {
  const { organizationId, schoolId, academicYear, ready } = useActiveContext();
  const { has } = usePermissions();
  const sessionOpen = useSessionOpen();
  const canWrite = has("fee_structure:create") && sessionOpen;

  const [classId, setClassId] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ tone: "positive" | "caution"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const yearId = academicYear?.id ?? "";
  const enabled = ready && Boolean(organizationId) && Boolean(yearId);

  const classes = trpc.academic.class.list.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled },
  );
  const students = trpc.enrollment.list.useQuery(
    {
      schoolId: schoolId ?? "",
      organizationId: organizationId ?? "",
      academicYearId: yearId,
      classId: classId ?? undefined,
    },
    { enabled: enabled && Boolean(classId) },
  );
  const existing = trpc.fees.ledger.listOpeningBalances.useQuery(
    { schoolId: schoolId ?? "", organizationId: organizationId ?? "", academicYearId: yearId },
    { enabled },
  );
  const years = trpc.academic.year.list.useQuery({ organizationId: organizationId ?? "", schoolId: schoolId ?? "" }, { enabled, staleTime: 5 * 60_000 });
  const [adding, setAdding] = useState<{ id: string; name: string } | null>(null);
  const record = trpc.fees.ledger.recordOpeningBalances.useMutation();
  const utils = trpc.useUtils();

  const existingByStudent = new Map<string, NonNullable<typeof existing.data>>();
  for (const row of existing.data ?? []) existingByStudent.set(row.studentId, [...(existingByStudent.get(row.studentId) ?? []), row]);
  // Somebody else may have entered one meanwhile: its box is gone, so it isn't waiting to be saved.
  const entered = Object.entries(amounts).filter(([id, value]) => value.trim().length > 0 && !existingByStudent.has(id));
  const invalid = entered.some(([, value]) => {
    const parsed = parseMoney(value);
    return parsed === null || parsed <= 0n;
  });
  const originOf = (id: string | null) => {
    const from = id ? years.data?.find((year) => year.id === id)?.name : null;
    return from ? copy.fees.setup.services.originOf(from) : feesCopy.setup.beforeApp;
  };

  const saveAll = async () => {
    if (invalid || !schoolId || !organizationId) return;
    setSaving(true);
    setResult(null);
    let out: Awaited<ReturnType<typeof record.mutateAsync>>;
    try {
      out = await record.mutateAsync({
        organizationId,
        schoolId,
        academicYearId: yearId,
        rows: entered.map(([studentId, amount]) => ({ studentId, amount })),
      });
    } catch (error) {
      setSaving(false);
      setResult({ tone: "caution", message: toFriendlyError(error).message });
      return;
    }
    const saved = out.saved.length;
    const failed = out.failed.length;
    // What couldn't be saved stays typed in.
    const kept = new Set(out.failed.map((f) => f.studentId));
    const nameOf = new Map((students.data ?? []).map(({ student }) => [student.id, [student.firstName, student.lastName].filter(Boolean).join(" ")]));
    const why = out.failed.map((f) => (nameOf.has(f.studentId) ? `${nameOf.get(f.studentId)}: ${f.message}` : f.message));
    await Promise.all([
      utils.fees.ledger.listOpeningBalances.invalidate(),
      utils.fees.dashboard.invalidate(),
    ]);
    setAmounts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => kept.has(id))));
    setSaving(false);
    setResult({
      tone: failed > 0 ? "caution" : "positive",
      message: [words.saved(saved), failed > 0 ? words.failed(failed) : null, ...new Set(why)]
        .filter(Boolean)
        .join(" "),
    });
  };

  return (
    <ScreenFrame
      title={words.title}
      meta={words.meta}
      backAccessibilityLabel={copy.common.back}
      titleTestID="fee-previous-title"
      footer={
        canWrite && entered.length > 0 ? (
          <CapsuleButton
            title={words.save(entered.length)}
            icon="check"
            loading={saving}
            disabled={invalid}
            onPress={() => void saveAll()}
            testID="fee-previous-save"
          />
        ) : undefined
      }
    >
      <View style={styles.body}>
        <ThemedText variant="meta">{canWrite ? `${words.intro} ${words.tapHelp}` : words.intro}</ThemedText>
        {result ? (
          <Notice tone={result.tone} message={result.message} testID="fee-previous-result" />
        ) : null}
        {invalid ? (
          <Notice tone="caution" message={words.invalid} testID="fee-previous-invalid" />
        ) : null}
        <SelectField
          label={words.classLabel}
          valueLabel={classes.data?.find((row) => row.id === classId)?.name ?? null}
          placeholder={words.classPlaceholder}
          options={(classes.data ?? []).map((row) => ({ id: row.id, label: row.name }))}
          currentId={classId ?? ""}
          onSelect={setClassId}
          testID="fee-previous-class"
        />

        {!classId ? null : students.isError ? (
          <ErrorCard
            cause={students.error}
            onRetry={() => void students.refetch()}
            testID="fee-previous-error"
          />
        ) : existing.isError ? (
          // Without what is already entered, the same dues could go in twice.
          <ErrorCard cause={existing.error} onRetry={() => void existing.refetch()} testID="fee-previous-dues-error" />
        ) : students.isPending || existing.isPending ? (
          <Skeleton height={200} />
        ) : (students.data?.length ?? 0) === 0 ? (
          <EmptyState icon="students" title={words.empty} testID="fee-previous-empty" />
        ) : (
          <Card padless>
            {students.data?.map(({ student }, index) => {
              const already = existingByStudent.get(student.id);
              return (
                <View
                  key={student.id}
                  style={[styles.row, index === 0 ? null : styles.divider]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityHint={words.tapHelp}
                    disabled={!canWrite}
                    onPress={() => setAdding({ id: student.id, name: [student.firstName, student.lastName].filter(Boolean).join(" ") })}
                    style={({ pressed }) => [styles.who, pressed ? styles.dim : null]}
                    testID={`fee-previous-student-${student.id}`}
                  >
                    <ThemedText variant="bodyStrong" numberOfLines={1}>
                      {[student.firstName, student.lastName].filter(Boolean).join(" ")}
                    </ThemedText>
                    {already ? (
                      already.map((due) => (
                        <View key={due.id} style={styles.due}>
                          <View style={styles.who}>
                            <ThemedText variant="meta">{originOf(due.originAcademicYearId)}</ThemedText>
                            <ThemedText variant="meta" color={due.status === "paid" ? colors.accentDeep : due.status === "waived" ? colors.muted : colors.tone.caution.fg}>
                              {due.status === "partial" ? words.paidLeft(formatMoney(due.paidAmount), formatMoney(due.balanceAmount ?? "0")) : (words.statuses[due.status] ?? due.status)}
                            </ThemedText>
                            {due.description ? <ThemedText variant="meta">{due.description}</ThemedText> : null}
                          </View>
                          <ThemedText variant="bodyStrong">{formatMoney(due.amount)}</ThemedText>
                        </View>
                      ))
                    ) : (
                      <ThemedText variant="meta" numberOfLines={1}>
                        {student.admissionNumber}
                      </ThemedText>
                    )}
                  </Pressable>
                  {already || !canWrite ? null : (
                    <TextInput
                      value={amounts[student.id] ?? ""}
                      onChangeText={(value) =>
                        setAmounts((current) => ({
                          ...current,
                          [student.id]: sanitizeAmountInput(value),
                        }))
                      }
                      placeholder="0"
                      placeholderTextColor={colors.muted}
                      keyboardType="decimal-pad"
                      accessibilityLabel={`${words.title}: ${student.firstName}`}
                      style={styles.input}
                      testID={`fee-previous-${student.id}`}
                    />
                  )}
                </View>
              );
            })}
          </Card>
        )}
      </View>
      {adding ? (
        <OpeningSheet
          organizationId={organizationId ?? ""}
          schoolId={schoolId ?? ""}
          academicYearId={yearId}
          studentId={adding.id}
          studentName={adding.name}
          originYears={(years.data ?? []).filter((row) => row.id !== yearId)}
          onClose={() => setAdding(null)}
          onDone={(done) => {
            // Typed in its box too: that would save it twice.
            setAmounts(({ [adding.id]: _, ...rest }) => rest);
            setAdding(null);
            if (done) setResult({ tone: "positive", message: done.message });
          }}
        />
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  dim: { opacity: 0.6 },
  due: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  who: {
    flex: 1,
    gap: 2,
  },
  input: {
    width: 110,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.field,
    color: colors.ink,
    textAlign: "right",
    fontSize: fontSize.callout,
    fontFamily: fontFamily.regular,
  },
});
