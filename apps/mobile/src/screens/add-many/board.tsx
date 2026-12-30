import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, shadow, spacing } from "../../theme/tokens";
import { StartSheet, type StartTarget } from "./start-sheet";

const t = copy.addMany;

/**
 * Add many (ADR-084): the board. One card per class; its sections each show
 * what is saved and what is still a draft, with ✏️ to open and ⊕ to add.
 * The dark + starts a draft for the whole class (the register says the section).
 */
export function AddManyBoardScreen() {
  const { organizationId, schoolId, academicYear, ready } = useActiveContext();
  const { has } = usePermissions();
  const canCreate = has("student:create");
  const canEditSaved = has("student:update");
  const on = ready && canCreate && Boolean(organizationId && schoolId && academicYear?.id);

  const board = trpc.studentDraft.board.useQuery(
    {
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      academicYearId: academicYear?.id ?? "",
    },
    { enabled: on },
  );
  const [classFilter, setClassFilter] = useState<string | null>(null);
  const [start, setStart] = useState<StartTarget | null>(null);

  const classes = useMemo(
    () => (board.data?.classes ?? []).filter((c) => !classFilter || c.classId === classFilter),
    [board.data, classFilter],
  );

  const frame = (body: React.ReactNode) => (
    <ScreenFrame
      title={t.title}
      meta={board.data ? t.totals(board.data.saved, board.data.draft) : null}
      backAccessibilityLabel={copy.common.back}
      titleTestID="add-many-title"
      onRefresh={on ? () => void board.refetch() : undefined}
      refreshing={board.isRefetching}
    >
      {body}
    </ScreenFrame>
  );

  if (!canCreate) {
    return frame(
      <EmptyState icon="shield" title={t.deniedTitle} message={t.deniedBody} testID="add-many-denied" />,
    );
  }
  if (board.isError) {
    return frame(<ErrorCard cause={board.error} onRetry={() => void board.refetch()} testID="add-many-error" />);
  }
  if (!board.data) {
    return frame(
      <View style={styles.stack}>
        <Skeleton height={36} />
        <Skeleton height={160} />
        <Skeleton height={160} />
      </View>,
    );
  }
  if (board.data.classes.length === 0) {
    return frame(<EmptyState icon="school" title={t.emptyTitle} message={t.emptyBody} testID="add-many-empty" />);
  }

  const openDraft = (classId: string, sectionId?: string) =>
    router.push({ pathname: "/students/add-many-sheet", params: { classId, ...(sectionId ? { sectionId } : {}) } });
  const openSaved = (classId: string, sectionId: string, add: boolean) =>
    router.push({
      pathname: "/students/add-many-saved",
      params: { classId, sectionId, ...(add ? { add: "1" } : {}) },
    });

  return frame(
    <View style={styles.stack}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {[{ classId: null, className: t.allClasses }, ...board.data.classes].map((c) => {
          const selected = classFilter === c.classId;
          return (
            <Pressable
              key={c.classId ?? "all"}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setClassFilter(c.classId)}
              style={[styles.chip, selected ? styles.chipOn : null]}
              testID={`add-many-chip-${c.classId ?? "all"}`}
            >
              <ThemedText variant="chip" color={selected ? colors.surface : colors.ink}>
                {c.className}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>

      {classes.map((c) => {
        const saved = c.sections.reduce((n, s) => n + s.saved, 0);
        const draft = c.sections.reduce((n, s) => n + s.draft, 0);
        return (
          <View key={c.classId} style={styles.card} testID={`add-many-class-${c.classId}`}>
            <View style={styles.classHead}>
              <ThemedText variant="name" style={styles.grow} numberOfLines={1}>
                {c.className}
              </ThemedText>
              <Pill tone="saved" label={t.savedCount(saved)} />
              <Pill
                tone="draft"
                label={t.draftCount(draft)}
                actions={
                  draft > 0
                    ? [{ icon: "edit", label: t.editDraft(c.className), onPress: () => openDraft(c.classId) }]
                    : []
                }
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.freshClass(c.className)}
                hitSlop={6}
                onPress={() =>
                  setStart({ classId: c.classId, className: c.className, sections: c.sections, sectionId: null })
                }
                style={styles.plus}
                testID={`add-many-fresh-${c.classId}`}
              >
                <AppIcon name="add" size={18} color={colors.surface} />
              </Pressable>
            </View>
            {c.sections.map((s) => {
              const name = `${c.className} ${s.sectionName}`;
              return (
                <View key={s.sectionId} style={styles.sectionRow} testID={`add-many-section-${s.sectionId}`}>
                  <ThemedText variant="bodyStrong" numberOfLines={1} style={styles.sectionName}>
                    {s.sectionName}
                  </ThemedText>
                  <View style={styles.pills}>
                    <Pill
                      tone="saved"
                      label={t.savedCount(s.saved)}
                      actions={
                        canEditSaved
                          ? [
                              ...(s.saved > 0
                                ? [
                                    {
                                      icon: "edit" as const,
                                      label: t.editSaved(name),
                                      onPress: () => openSaved(c.classId, s.sectionId, false),
                                    },
                                  ]
                                : []),
                              {
                                icon: "add" as const,
                                label: t.addSaved(name),
                                onPress: () => openSaved(c.classId, s.sectionId, true),
                              },
                            ]
                          : []
                      }
                    />
                    <Pill
                      tone="draft"
                      label={t.draftCount(s.draft)}
                      actions={[
                        ...(s.draft > 0
                          ? [
                              {
                                icon: "edit" as const,
                                label: t.editDraft(name),
                                onPress: () => openDraft(c.classId, s.sectionId),
                              },
                            ]
                          : []),
                        {
                          icon: "add" as const,
                          label: t.addDraft(name),
                          onPress: () =>
                            setStart({
                              classId: c.classId,
                              className: c.className,
                              sections: c.sections,
                              sectionId: s.sectionId,
                            }),
                        },
                      ]}
                    />
                  </View>
                  {s.draft > 0 && s.editedBy ? (
                    <ThemedText variant="meta" numberOfLines={1} style={styles.edited}>
                      {s.editedBy}
                    </ThemedText>
                  ) : null}
                </View>
              );
            })}
          </View>
        );
      })}

      {start ? (
        <StartSheet target={start} onClose={() => setStart(null)} />
      ) : null}
    </View>,
  );
}

function Pill({
  tone,
  label,
  actions = [],
}: {
  tone: "saved" | "draft";
  label: string;
  actions?: { icon: AppIconName; label: string; onPress: () => void }[];
}) {
  const { fg, bg } = tone === "saved" ? colors.tone.positive : colors.tone.caution;
  return (
    <View style={[styles.pill, { backgroundColor: bg, paddingRight: actions.length > 0 ? spacing.xs : spacing.md }]}>
      <ThemedText variant="chip" color={fg} numberOfLines={1}>
        {label}
      </ThemedText>
      {actions.map((a) => (
        <Pressable
          key={a.label}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          hitSlop={6}
          onPress={a.onPress}
          style={({ pressed }) => [styles.pillAction, pressed ? styles.pressed : null]}
        >
          <AppIcon name={a.icon} size={15} color={fg} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md, paddingBottom: spacing.huge },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  chip: {
    paddingHorizontal: spacing.lg,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.chip,
    alignItems: "center",
    justifyContent: "center",
  },
  chipOn: { backgroundColor: colors.ink },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    boxShadow: shadow.soft,
  },
  classHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  grow: { flex: 1 },
  plus: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: spacing.xs,
  },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  sectionName: { minWidth: 28, maxWidth: 96 },
  pills: { flexDirection: "row", gap: spacing.sm, flex: 1, flexWrap: "wrap" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xxs,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    height: 32,
    borderRadius: radius.full,
  },
  pillAction: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
  },
  pressed: { opacity: 0.6 },
  edited: { width: "100%", paddingLeft: 36 },
});
