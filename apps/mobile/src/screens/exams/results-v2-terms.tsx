import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { Card } from "../../components/card";
import { ChoicePills } from "../../components/choice-pills";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing, touch } from "../../theme/tokens";
import { ResultsV2Screen } from "./results-v2";
import { useExamScope } from "./use-exam-data";

/**
 * TERM AND FINAL RESULTS (ADR-079, rules page §4): pick a term or the final,
 * then a class; the class opens on the same v2 results screen an exam uses,
 * worked out when opened and published from there. How each is made lives
 * in Exams → Setup → How results are made.
 */
export function TermFinalResultsScreen() {
  const scope = useExamScope();
  const args = { organizationId: scope.organizationId ?? "", schoolId: scope.schoolId ?? "" };
  const yearId = scope.academicYear?.id ?? "";
  const ready = scope.ready && Boolean(scope.organizationId) && Boolean(yearId);
  const terms = trpc.academic.term.list.useQuery({ ...args, academicYearId: yearId }, { enabled: ready && scope.canRead, staleTime: 60_000 });
  const classes = trpc.academic.class.list.useQuery(args, { enabled: ready && scope.canReadClasses, staleTime: 300_000 });
  const termRows = useMemo(() => [...(terms.data ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber), [terms.data]);
  const [picked, setPicked] = useState<string | null>(null);
  const which = picked ?? "final";

  const frame = (children: ReactNode) => (
    <ScreenFrame title="Term & final results" meta={scope.academicYear?.name ?? null} backAccessibilityLabel={copy.common.back} backTestID="rv2-terms-back" titleTestID="rv2-terms-title">
      {children}
    </ScreenFrame>
  );

  if (!scope.canRead) return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} />);
  if (terms.isPending || classes.isPending) return frame(<Skeleton height={240} />);
  if (terms.isError) return frame(<ErrorCard cause={terms.error} onRetry={() => void terms.refetch()} />);
  if (classes.isError) return frame(<ErrorCard cause={classes.error} onRetry={() => void classes.refetch()} />);
  const classRows = [...(classes.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder || a.name.localeCompare(b.name));

  return frame(
    <View style={styles.body}>
      <ChoicePills
        label="Which result"
        value={which}
        options={[...termRows.map((r) => ({ value: r.id, label: r.name })), { value: "final", label: "Final" }]}
        onChange={setPicked}
        testIDPrefix="rv2-terms-which"
      />
      {classRows.length === 0 ? (
        <EmptyState icon="school" title="No classes yet" message="Add classes in Academic setup first." />
      ) : (
        <Card padless testID="rv2-terms-classes">
          {classRows.map((c, i) => (
            <Pressable
              key={c.id}
              onPress={() => router.push({ pathname: "/exams/final/[classId]", params: { classId: c.id, ...(which === "final" ? {} : { termId: which }) } })}
              accessibilityRole="button"
              style={({ pressed }) => [styles.row, i > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
              testID={`rv2-terms-class-${c.id}`}
            >
              <ThemedText variant="bodyStrong" style={styles.grow}>
                {c.name}
              </ThemedText>
              <AppIcon name="chevronRight" size={18} color={colors.chevron} />
            </Pressable>
          ))}
        </Card>
      )}
    </View>,
  );
}

/** `/exams/final/[classId]` (and `?termId=`): the class's term or final result. */
export function TermFinalClassResults() {
  const { classId = "", termId } = useLocalSearchParams<{ classId: string; termId?: string }>();
  const scope = useExamScope();
  const args = { organizationId: scope.organizationId ?? "", schoolId: scope.schoolId ?? "" };
  const yearId = scope.academicYear?.id ?? "";
  const ready = scope.ready && Boolean(scope.organizationId) && Boolean(yearId);
  const terms = trpc.academic.term.list.useQuery({ ...args, academicYearId: yearId }, { enabled: ready && Boolean(termId), staleTime: 60_000 });
  const classes = trpc.academic.class.list.useQuery(args, { enabled: ready, staleTime: 300_000 });
  const className = classes.data?.find((c) => c.id === classId)?.name ?? "Class";
  const label = termId ? (terms.data?.find((t) => t.id === termId)?.name ?? "Term") : "Final";
  if (!ready) {
    return (
      <ScreenFrame title="Results" titleInTopRow compactTitle backAccessibilityLabel={copy.common.back}>
        <Skeleton height={300} />
      </ScreenFrame>
    );
  }
  return <ResultsV2Screen academicYearId={yearId} classId={classId} className={className} target={termId ? { kind: "term", termId } : { kind: "final" }} label={label} />;
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: touch.row, paddingHorizontal: spacing.lg },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
});
