import { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { isPositiveMoney } from "../../lib/money";
import { printCopy } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { colors } from "../../theme/brand-admin";
import { AdmissionSlipSheet } from "../print/admission-slip-sheet";

const c = printCopy.slip;

/** "Class 3 A" or "Class 3" or nothing, for the sheet's subtitle. */
export function slipSub(name: string, className: string | null, sectionName: string | null) {
  const klass = className ? [className, sectionName].filter(Boolean).join(" ") : null;
  return [name, klass].filter(Boolean).join(" · ");
}

/**
 * The admission slip card on the admit flow's Done screen (ADR-083): the parent
 * is at the desk, so it sits right under the name. When fees fall due today and
 * nothing is paid yet, it asks to collect first so the slip shows the receipt;
 * coming back from Fees re-reads the summary.
 */
export function AdmissionSlipCard({
  organizationId,
  schoolId,
  studentId,
  canSeeFees,
  canCollect,
}: {
  organizationId: string;
  schoolId: string;
  studentId: string;
  canSeeFees: boolean;
  canCollect: boolean;
}) {
  const [open, setOpen] = useState(false);
  const summary = trpc.student.admissionSlip.summary.useQuery({ organizationId, schoolId, studentId });

  const seenFocus = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!seenFocus.current) {
        seenFocus.current = true;
        return;
      }
      void summary.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const data = summary.data ?? null;
  const fees = data?.fees ?? null;
  const collectFirst =
    canCollect && fees !== null && isPositiveMoney(fees.dueNow) && fees.receiptsToday.length === 0;

  const collect = () =>
    router.push({ pathname: "/fees/student/[studentId]", params: { studentId } });

  return (
    <>
      <View style={s.card} testID="admit-slip-card">
        <View style={s.row}>
          <View style={s.pi}>
            <AppIcon name="profileCard" size={22} color={colors.onAccent} />
          </View>
          <View style={s.grow}>
            <ThemedText style={s.b}>{collectFirst ? c.dueToday(fees!.dueNow) : c.card}</ThemedText>
            <ThemedText style={s.m}>{collectFirst ? c.dueTodayMeta : c.cardMeta}</ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={collectFirst ? c.collect : c.printSlip}
            disabled={!collectFirst && !data}
            onPress={collectFirst ? collect : () => setOpen(true)}
            style={({ pressed }) => [s.go, pressed ? s.pressed : null, !collectFirst && !data ? s.dim : null]}
            testID={collectFirst ? "admit-slip-collect" : "admit-slip-print"}
          >
            <AppIcon name={collectFirst ? "collect" : "print"} size={18} color={colors.ink} />
            <ThemedText style={s.goText}>{collectFirst ? c.collect : c.printSlip}</ThemedText>
          </Pressable>
        </View>
        {collectFirst ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setOpen(true)}
            style={s.anyway}
            hitSlop={8}
            testID="admit-slip-print-anyway"
          >
            <ThemedText style={s.anywayText}>{c.printAnyway}</ThemedText>
          </Pressable>
        ) : null}
      </View>
      {open && data ? (
        <AdmissionSlipSheet
          organizationId={organizationId}
          schoolId={schoolId}
          studentIds={[studentId]}
          sub={slipSub(data.name, data.className, data.sectionName)}
          single={data}
          canSeeFees={canSeeFees && data.fees !== null}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  card: { marginTop: spacing.md, padding: 14, borderRadius: 20, backgroundColor: colors.ink },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  pi: { width: 44, height: 44, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0 },
  b: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.onAccent },
  m: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, lineHeight: 17, color: "rgba(255,255,255,0.7)", marginTop: 1 },
  go: { height: 36, paddingHorizontal: 14, borderRadius: radius.full, backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", gap: 6 },
  goText: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.ink },
  pressed: { opacity: 0.85 },
  dim: { opacity: 0.5 },
  anyway: { alignSelf: "flex-end", marginTop: 10, paddingHorizontal: 4 },
  anywayText: { fontFamily: fontFamily.semibold, fontSize: fontSize.fine, color: "rgba(255,255,255,0.8)", textDecorationLine: "underline" },
});

/** The slip sheet for one student from anywhere but the Done screen: reads the summary first. */
export function StudentSlipSheet({
  organizationId,
  schoolId,
  studentId,
  canSeeFees,
  onClose,
}: {
  organizationId: string;
  schoolId: string;
  studentId: string;
  canSeeFees: boolean;
  onClose: () => void;
}) {
  const summary = trpc.student.admissionSlip.summary.useQuery(
    { organizationId, schoolId, studentId },
    { staleTime: 0 },
  );
  const data = summary.data;
  if (!data) return null;
  return (
    <AdmissionSlipSheet
      organizationId={organizationId}
      schoolId={schoolId}
      studentIds={[studentId]}
      sub={slipSub(data.name, data.className, data.sectionName)}
      single={data}
      canSeeFees={canSeeFees && data.fees !== null}
      onClose={onClose}
    />
  );
}
