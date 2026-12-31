import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { AppIcon } from "../../../components/app-icon";
import {
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetView,
} from "../../../components/bottom-sheet";
import { CapsuleButton } from "../../../components/capsule-button";
import { ErrorCard } from "../../../components/error-card";
import { Notice } from "../../../components/notice";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { useActiveContext } from "../../../hooks/use-active-context";
import { usePermissions } from "../../../hooks/use-permissions";
import { toFriendlyError } from "../../../lib/errors";
import { placeSheetCopy as words } from "../../../lib/students-list-copy";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { radius, spacing, touch } from "../../../theme/tokens";
import { useMovedFeesRefresh } from "../../fees/use-move-plan";
import { EnrollmentFeesStep, useEnrollmentFees } from "../profile/enrollment-fees";
import { SeatsNote } from "../seats-note";
import { sectionChoices } from "./sheet-logic";
import { SheetPerson, sheetButton } from "./student-sheet";

type RosterRow = inferRouterOutputs<AppRouter>["student"]["roster"]["rows"][number];

/**
 * Puts a student who was admitted to a class into one of its sections. The sections
 * are a list, not chips, because some schools name them after people. The roll number
 * isn't asked for here; the profile adds it later.
 *
 * The sheet closes itself once the server has saved, then calls `onPlaced`.
 */
export function PlaceSheet({
  row,
  onClose,
  onPlaced,
}: {
  row: RosterRow | null;
  onClose: () => void;
  onPlaced: (sectionName: string) => void;
}) {
  const { organizationId, schoolId, academicYear, ready } = useActiveContext();
  const { has } = usePermissions();
  const { height } = useWindowDimensions();
  const utils = trpc.useUtils();
  const assign = trpc.enrollment.assignSection.useMutation();
  const move = trpc.enrollment.move.useMutation();
  const refreshFees = useMovedFeesRefresh();

  const [picked, setPicked] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);

  // The last student stays drawn while the sheet slides away; each opening starts clean.
  const [previous, setPrevious] = useState<RosterRow | null>(null);
  const [shown, setShown] = useState<RosterRow | null>(null);
  if (row !== previous) {
    setPrevious(row);
    if (row) {
      setShown(row);
      if (row.id !== previous?.id) {
        setPicked(null);
        setSaveError(null);
      }
    }
  }

  const base = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const enabled = Boolean(row) && ready && Boolean(organizationId && schoolId && academicYear?.id);
  const sections = trpc.academic.section.list.useQuery(base, { enabled });
  const summary = trpc.student.rosterSummary.useQuery(base, { enabled });

  const choices = sectionChoices(
    sections.data ?? [],
    summary.data?.sections,
    shown?.classId ?? null,
  );
  // A class with one section leaves nothing to choose.
  const chosen =
    choices.find((choice) => choice.id === picked) ??
    (choices.length === 1 ? choices[0] : undefined);
  const saving = assign.isPending || move.isPending;
  // The section may have its own fee plan.
  const fees = useEnrollmentFees({
    organizationId: base.organizationId,
    schoolId,
    studentId: shown?.id ?? "",
    academicYearId: academicYear?.id ?? null,
    changed: enabled && Boolean(chosen),
    classChanged: false,
    classId: shown?.classId ?? null,
    sectionId: chosen?.id ?? null,
  });

  const ref = useRef<BottomSheetModal>(null);
  const visible = Boolean(row);
  useEffect(() => {
    if (visible) ref.current?.present();
    else ref.current?.dismiss();
  }, [visible]);

  const save = async () => {
    if (saving || fees.blocked || !chosen || !organizationId || !shown?.enrollmentId) return;
    setSaveError(null);
    try {
      if (fees.feePlan && shown.classId) {
        // Only a move can take the fees to the section's own plan in one save.
        await move.mutateAsync({
          organizationId,
          id: shown.enrollmentId,
          toClassId: shown.classId,
          toSectionId: chosen.id,
          ...(shown.rollNumber ? { rollNumber: shown.rollNumber } : {}),
          feePlan: fees.feePlan,
        });
        void refreshFees();
      } else {
        await assign.mutateAsync({ organizationId, id: shown.enrollmentId, sectionId: chosen.id });
      }
    } catch (error) {
      setSaveError(error);
      if (fees.feePlan) fees.move.refetch();
      return;
    }
    void utils.enrollment.list.invalidate();
    void utils.student.roster.invalidate();
    void utils.student.rosterSummary.invalidate();
    onClose();
    onPlaced(chosen.name);
  };

  const openSetup = () => {
    onClose();
    router.push("/academic-setup");
  };
  const canAddSection = has("section:create");

  return (
    <BottomSheetModal
      ref={ref}
      // Stays until the answer is in, so a refusal is never missed.
      enablePanDownToClose={!saving}
      onDismiss={onClose}
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.grabber }}
    >
      <BottomSheetView style={styles.content}>
        {shown ? <SheetPerson row={shown} /> : null}
        {sections.isError ? (
          <ErrorCard
            cause={sections.error}
            onRetry={() => void sections.refetch()}
            testID="place-sheet-load-error"
          />
        ) : !sections.data ? (
          <View style={styles.loading} accessible accessibilityLabel={words.loading}>
            <Skeleton height={touch.row} />
            <Skeleton height={touch.row} />
          </View>
        ) : choices.length === 0 ? (
          <View style={styles.empty} testID="place-sheet-empty">
            <ThemedText variant="name">{words.emptyTitle(shown?.className ?? null)}</ThemedText>
            <ThemedText variant="meta">
              {canAddSection ? words.emptyBody : words.emptyBodyNoAccess}
            </ThemedText>
            {canAddSection ? (
              <CapsuleButton
                title={words.openSetup}
                onPress={openSetup}
                style={sheetButton}
                testID="place-sheet-open-setup"
              />
            ) : null}
          </View>
        ) : (
          <>
            <ThemedText variant="chip" color={colors.muted} style={styles.title}>
              {words.title}
            </ThemedText>
            <BottomSheetScrollView
              style={{ maxHeight: Math.round(height * 0.45) }}
              contentContainerStyle={styles.list}
            >
              {choices.map((choice) => {
                const selected = choice.id === chosen?.id;
                return (
                  <Pressable
                    key={choice.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled: saving }}
                    accessibilityLabel={[choice.name, choice.detail].filter(Boolean).join(", ")}
                    disabled={saving}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPicked(choice.id);
                      setSaveError(null);
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      selected ? styles.rowOn : null,
                      pressed ? styles.rowPressed : null,
                    ]}
                    testID={`place-sheet-section-${choice.id}`}
                  >
                    <View style={styles.rowText}>
                      <ThemedText variant="name">{choice.name}</ThemedText>
                      {choice.detail ? (
                        <ThemedText variant="meta">{choice.detail}</ThemedText>
                      ) : null}
                    </View>
                    {selected ? (
                      <AppIcon name="check" size={20} color={colors.accentDeep} />
                    ) : (
                      <View style={styles.checkSpace} />
                    )}
                  </Pressable>
                );
              })}
              <View pointerEvents={saving ? "none" : "auto"}>
                <EnrollmentFeesStep fees={fees} className={shown?.className ?? null} />
              </View>
            </BottomSheetScrollView>
            <SeatsNote sectionId={chosen?.id ?? null} />
            {saveError ? (
              <Notice
                tone="critical"
                message={toFriendlyError(saveError).message}
                style={styles.error}
                testID="place-sheet-error"
              />
            ) : null}
            <CapsuleButton
              title={chosen ? words.place(chosen.name) : words.placeNone}
              onPress={() => void save()}
              loading={saving}
              disabled={!chosen || fees.blocked}
              style={sheetButton}
              testID="place-sheet-save"
            />
          </>
        )}
      </BottomSheetView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.huge,
  },
  loading: {
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  empty: {
    gap: spacing.xxs,
    marginTop: spacing.lg,
  },
  title: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  list: {
    gap: spacing.sm,
  },
  row: {
    minHeight: touch.row,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.canvas,
  },
  rowOn: {
    backgroundColor: colors.accentTint,
  },
  rowPressed: {
    backgroundColor: colors.field,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  checkSpace: {
    width: 20,
  },
  error: {
    marginTop: spacing.md,
  },
});
