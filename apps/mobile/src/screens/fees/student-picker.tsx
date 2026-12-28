import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useDebounced } from "../../hooks/use-debounced";
import { feesSetupCopy } from "../../lib/fees-setup-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { StudentFace } from "../students/list/student-face";
import { Finder } from "./books/ui";

const words = feesSetupCopy.services;
type Scope = { organizationId: string; schoolId: string; academicYearId: string };
export type Picked = { id: string; name: string };

/** Active students found by name or admission number, with their photo and class. */
export function useStudentSearch(scope: Scope, search: string) {
  const query = trpc.student.roster.useQuery({ ...scope, q: search, view: "all", sort: "match", limit: 50 }, { enabled: search.length > 1, staleTime: 30_000 });
  const rows = (search.length > 1 ? (query.data?.rows ?? []) : [])
    .filter((row) => row.status === "active")
    .map((row) => ({
      id: row.id,
      name: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
      photo: row.photo,
      meta: [[row.className, row.sectionName].filter(Boolean).join(" "), row.admissionNumber].filter(Boolean).join(" · "),
    }));
  return { query, rows };
}

/** Finds one student; fills a form sheet until one is chosen. */
export function StudentPicker({ scope, onPick }: { scope: Scope; onPick: (student: Picked) => void }) {
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 300);
  const { query, rows } = useStudentSearch(scope, search);
  return (
    <View style={styles.list}>
      <Finder value={typed} onChange={setTyped} placeholder={words.pickSearch} testID="fee-services-pick" />
      {query.isError ? (
        <View style={styles.pad}>
          <ErrorCard cause={query.error} onRetry={() => void query.refetch()} testID="fee-services-pick-error" />
        </View>
      ) : search.length < 2 ? null : !query.data ? (
        <View style={styles.pad}>
          <Skeleton height={58} />
        </View>
      ) : rows.length === 0 ? (
        <EmptyState icon="search" title={words.noMatchTitle} message={words.noStudentBody} testID="fee-services-pick-empty" />
      ) : null}
      {rows.map((row) => (
        <Pressable key={row.id} accessibilityRole="button" onPress={() => onPick({ id: row.id, name: row.name })} style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]} testID={`fee-services-pick-${row.id}`}>
          <StudentFace id={row.id} name={row.name} photo={row.photo} size={38} />
          <View style={styles.grow}>
            <ThemedText variant="name" numberOfLines={1} maxFontSizeMultiplier={1.4}>
              {row.name}
            </ThemedText>
            <ThemedText variant="meta">{row.meta}</ThemedText>
          </View>
          <AppIcon name="chevronRight" size={18} color={colors.chevron} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  /* The form sheet has its own side padding; rows and the search box bring theirs. */
  list: { gap: 2, marginTop: -spacing.xs, marginHorizontal: -spacing.lg, minHeight: 320 },
  pad: { paddingVertical: spacing.sm, paddingHorizontal: spacing.lg },
  row: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingHorizontal: spacing.lg },
  grow: { flex: 1, minWidth: 0 },
  pressed: { backgroundColor: colors.canvas },
});
