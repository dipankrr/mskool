import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Card } from "../../components/card";
import { CapsuleButton } from "../../components/capsule-button";
import { Notice } from "../../components/notice";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";

type Row = { kind: "class" | "section"; id: string; name: string; meta: string };

/**
 * Deactivated classes, and this session's deactivated sections, at the foot of
 * Classes & sections, so a mistake can be undone without anyone touching the
 * database. Shown only to people who may deactivate, and only when there is
 * something to bring back. A section waits until its class is back.
 */
export function RetiredBlock({
  organizationId,
  schoolId,
  academicYearId,
  activeClasses,
  canClasses,
  canSections,
  onRestored,
}: {
  organizationId: string;
  schoolId: string;
  academicYearId: string | null;
  activeClasses: readonly { id: string; name: string }[];
  canClasses: boolean;
  canSections: boolean;
  onRestored: (message: string) => void;
}) {
  const utils = trpc.useUtils();
  const retiredClasses = trpc.academic.class.listRetired.useQuery(
    { organizationId, schoolId },
    { enabled: canClasses && Boolean(organizationId) },
  );
  const retiredSections = trpc.academic.section.listRetired.useQuery(
    { organizationId, schoolId, academicYearId: academicYearId ?? "" },
    { enabled: canSections && Boolean(organizationId) && Boolean(academicYearId) },
  );
  const bringClass = trpc.academic.class.reactivate.useMutation();
  const bringSection = trpc.academic.section.reactivate.useMutation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const classNames = new Map(activeClasses.map((c) => [c.id, c.name]));
  const rows: Row[] = [
    ...(canClasses ? (retiredClasses.data ?? []) : []).map((c) => ({
      kind: "class" as const,
      id: c.id,
      name: c.name,
      meta: copy.academic.restore.klass,
    })),
    ...(canSections ? (retiredSections.data ?? []) : [])
      .filter((s) => classNames.has(s.classId))
      .map((s) => {
        const className = classNames.get(s.classId)!;
        return {
          kind: "section" as const,
          id: s.id,
          name: `${className} ${s.name}`,
          meta: copy.academic.restore.section(className),
        };
      }),
  ];
  if (rows.length === 0) return null;

  const restore = async (row: Row) => {
    setError(null);
    setBusy(row.id);
    try {
      if (row.kind === "class") {
        await bringClass.mutateAsync({ organizationId, id: row.id });
      } else {
        await bringSection.mutateAsync({ organizationId, id: row.id });
      }
      await Promise.all([
        utils.academic.class.list.invalidate(),
        utils.academic.class.listRetired.invalidate(),
        utils.academic.section.list.invalidate(),
        utils.academic.section.listRetired.invalidate(),
      ]);
      onRestored(copy.academic.restore.done(row.name));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.block} testID="retired-block">
      <ThemedText variant="sectionLabel">{copy.academic.restore.title}</ThemedText>
      <ThemedText variant="meta">{copy.academic.restore.lead}</ThemedText>
      {error ? (
        <Notice tone="critical" message={toFriendlyError(error).message} testID="retired-error" />
      ) : null}
      <Card padless>
        {rows.map((row, index) => (
          <View key={row.id} style={[styles.row, index === 0 ? null : styles.divider]}>
            <View style={styles.text}>
              <ThemedText variant="name" numberOfLines={1}>
                {row.name}
              </ThemedText>
              <ThemedText variant="meta" numberOfLines={1}>
                {row.meta}
              </ThemedText>
            </View>
            <CapsuleButton
              title={copy.academic.restore.action}
              variant="secondary"
              size="compact"
              loading={busy === row.id}
              disabled={busy !== null}
              onPress={() => void restore(row)}
              testID={`retired-restore-${row.id}`}
            />
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
