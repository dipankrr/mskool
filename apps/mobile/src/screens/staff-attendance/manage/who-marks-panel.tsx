import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";

import { AppIcon } from "../../../components/app-icon";
import type { AppIconName } from "../../../components/app-icon";
import { CapsuleButton } from "../../../components/capsule-button";
import { Card } from "../../../components/card";
import { ConfirmSheet } from "../../../components/confirm-sheet";
import { EmptyState } from "../../../components/empty-state";
import { ErrorCard } from "../../../components/error-card";
import { SectionLabel } from "../../../components/section-label";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { useActiveContext } from "../../../hooks/use-active-context";
import { usePermissions } from "../../../hooks/use-permissions";
import { Alert } from "../../../lib/alert";
import { copy } from "../../../lib/copy";
import { errorMessage } from "../../../lib/errors";
import { todayIso } from "../../../lib/format";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { radius, spacing } from "../../../theme/tokens";
import { StaffAvatar } from "../../staff/staff-photo";
import { daysText, namesText, sectionName } from "../marker-words";
import { useMarkersChanged } from "../use-marker-sections";
import { ManageFrame } from "./frame";
import { CoverSheet, PickTeachersSheet } from "./marker-sheets";

const RULES = [
  { key: "section_teachers", icon: "students" },
  { key: "timetable", icon: "clock" },
  { key: "any_teacher", icon: "checkCircle" },
  { key: "chosen", icon: "edit" },
] as const satisfies readonly { key: string; icon: AppIconName }[];
type Rule = (typeof RULES)[number]["key"];

/**
 * WHO MARKS ATTENDANCE (ADR-105), the office's screen: teachers asking first,
 * then the school's rule and what it means for each section today, then
 * whoever stands in. Tapping another rule shows its result before it is used.
 */
export function ManageWhoMarks() {
  const words = copy.attendance.whoMarks.manage;
  const { has } = usePermissions();
  const canManage = has("attendance:update");
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const utils = trpc.useUtils();
  const changed = useMarkersChanged();
  const [preview, setPreview] = useState<Rule | null>(null);
  const [sheet, setSheet] = useState<{ kind: "cover" } | { kind: "pick"; sectionId: string } | { kind: "remove"; id: string } | null>(null);
  const branch = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };

  const query = trpc.attendance.markers.overview.useQuery(
    { ...branch, academicYearId: academicYear?.id ?? "", date: todayIso(), ...(preview ? { preview } : {}) },
    { enabled: Boolean(canManage && organizationId && schoolId && academicYear), staleTime: 15_000, refetchOnWindowFocus: true, placeholderData: (old) => old },
  );
  const fail = (error: Parameters<typeof errorMessage>[0]) => Alert.alert(words.title, errorMessage(error));
  const upsert = trpc.attendance.policy.upsert.useMutation({
    onSuccess: async () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await Promise.all([changed(), utils.attendance.policy.get.invalidate()]);
      setPreview(null);
    },
    onError: fail,
  });
  const decide = trpc.attendance.markers.decide.useMutation({
    onSuccess: () => void Haptics.selectionAsync(),
    onError: fail,
    onSettled: () => changed(),
  });
  const remove = trpc.attendance.markers.removeCover.useMutation({
    onSuccess: async () => {
      setSheet(null);
      await changed();
    },
  });

  if (!canManage) {
    return (
      <ManageFrame title={words.title}>
        <EmptyState icon="attendance" title={copy.attendance.manage.noAccessTitle} message={copy.attendance.manage.noAccessBody} testID="who-marks-no-access" />
      </ManageFrame>
    );
  }

  const data = query.data;
  const rule: Rule = preview ?? data?.whoMarks ?? "section_teachers";
  const picking = sheet?.kind === "pick" ? data?.sections.find((s) => s.sectionId === sheet.sectionId) : undefined;
  const removing = sheet?.kind === "remove" ? data?.covers.find((r) => r.id === sheet.id) : undefined;

  return (
    <ManageFrame title={words.title} meta={words.meta}>
      {!data ? (
        query.isError ? (
          <ErrorCard cause={query.error} onRetry={() => void query.refetch()} style={styles.top} testID="who-marks-error" />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={72} />
            <Skeleton height={72} />
            <Skeleton height={72} />
            <Skeleton height={72} />
          </View>
        )
      ) : (
        <>
          {data.requests.length ? (
            <>
              <SectionLabel>{words.requests}</SectionLabel>
              <View style={styles.stack}>
                {data.requests.map((r) => {
                  const busy = decide.isPending && decide.variables?.requestId === r.id;
                  return (
                    <Card key={r.id} testID={`marking-request-${r.id}`}>
                      <View style={styles.person}>
                        <StaffAvatar name={r.staffName} size={40} />
                        <View style={styles.grow}>
                          <ThemedText variant="name" numberOfLines={1}>{r.staffName}</ThemedText>
                          <ThemedText variant="meta">{`${words.wants(sectionName(r))} · ${daysText(r.fromDate, r.toDate)}`}</ThemedText>
                          {r.note ? <ThemedText variant="meta" color={colors.ink}>{`“${r.note}”`}</ThemedText> : null}
                        </View>
                      </View>
                      <View style={styles.actions}>
                        <CapsuleButton title={words.refuse} variant="secondary" size="compact" disabled={busy} onPress={() => decide.mutate({ ...branch, requestId: r.id, allow: false })} testID={`refuse-${r.id}`} style={styles.grow} />
                        <CapsuleButton title={words.allow} size="compact" loading={busy && decide.variables?.allow} disabled={busy} onPress={() => decide.mutate({ ...branch, requestId: r.id, allow: true })} testID={`allow-${r.id}`} style={styles.grow} />
                      </View>
                    </Card>
                  );
                })}
              </View>
            </>
          ) : null}

          <SectionLabel>{words.rule}</SectionLabel>
          <Card padless style={styles.rules}>
            {RULES.map(({ key, icon }, i) => {
              const on = rule === key;
              return (
                <Pressable
                  key={key}
                  testID={`rule-${key}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  disabled={upsert.isPending}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setPreview(key === data.whoMarks ? null : key);
                  }}
                  style={[styles.rule, i > 0 ? styles.line : null, on ? styles.ruleOn : null]}
                >
                  <View style={[styles.ruleIcon, on ? styles.ruleIconOn : null]}>
                    <AppIcon name={icon} size={18} color={on ? colors.onAccent : colors.muted} />
                  </View>
                  <View style={styles.grow}>
                    <ThemedText variant="bodyStrong">{words.rules[key].title}</ThemedText>
                    <ThemedText variant="meta">{words.rules[key].body}</ThemedText>
                  </View>
                  <View style={[styles.radio, on ? styles.radioOn : null]}>{on ? <AppIcon name="check" size={13} color={colors.onAccent} /> : null}</View>
                </Pressable>
              );
            })}
            {preview ? (
              <View style={styles.preview} testID="rule-preview">
                <ThemedText variant="bodyStrong">{words.previewTitle}</ThemedText>
                <ThemedText variant="meta">{words.previewBody}</ThemedText>
                <View style={styles.actions}>
                  <CapsuleButton title={words.keep} variant="secondary" size="compact" disabled={upsert.isPending} onPress={() => setPreview(null)} testID="rule-keep" style={styles.grow} />
                  <CapsuleButton title={words.use} size="compact" loading={upsert.isPending} disabled={upsert.isPending} onPress={() => upsert.mutate({ ...branch, data: { whoMarks: preview } })} testID="rule-use" style={styles.grow} />
                </View>
              </View>
            ) : null}
          </Card>

          <SectionLabel>{words.covers}</SectionLabel>
          <Card padless style={styles.rules}>
            {data.covers.length === 0 ? (
              <ThemedText variant="meta" style={styles.emptyCover}>{words.coversEmpty}</ThemedText>
            ) : (
              data.covers.map((r, i) => (
                <View key={r.id} style={[styles.coverRow, i > 0 ? styles.line : null]}>
                  <StaffAvatar name={r.staffName} size={36} />
                  <View style={styles.grow}>
                    <ThemedText variant="name" numberOfLines={1}>{r.staffName}</ThemedText>
                    <ThemedText variant="meta">{`${sectionName(r)} · ${daysText(r.fromDate, r.toDate)}`}</ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${words.remove}, ${r.staffName}, ${sectionName(r)}`}
                    hitSlop={8}
                    onPress={() => {
                      remove.reset();
                      setSheet({ kind: "remove", id: r.id });
                    }}
                    style={styles.x}
                    testID={`cover-remove-${r.id}`}
                  >
                    <AppIcon name="close" size={18} color={colors.muted} />
                  </Pressable>
                </View>
              ))
            )}
            <Pressable accessibilityRole="button" onPress={() => setSheet({ kind: "cover" })} style={({ pressed }) => [styles.give, styles.line, pressed ? styles.pressed : null]} testID="cover-add">
              <AppIcon name="personAdd" size={18} color={colors.accentDeep} />
              <ThemedText variant="bodyStrong" color={colors.accentDeep}>{words.give}</ThemedText>
            </Pressable>
          </Card>

          <SectionLabel>{words.today}</SectionLabel>
          <Card padless style={[styles.rules, query.isPlaceholderData ? styles.stale : null]}>
            {data.sections.map((s, i) => {
              const m = s.markers;
              const waiting = m.usual.filter((p) => !p.joined);
              const nobodyJoined = m.usual.length > 0 && waiting.length === m.usual.length && !m.covers.some((p) => p.joined);
              const line = m.anyTeacher ? words.rules.any_teacher.title : m.usual.length ? namesText(m.usual.map((p) => p.name)) : copy.attendance.whoMarks.officeMarks;
              return (
                <View key={s.sectionId} style={[styles.sectionRow, i > 0 ? styles.line : null]}>
                  <ThemedText variant="bodyStrong" numberOfLines={2} style={styles.sectionName}>{sectionName(s)}</ThemedText>
                  <View style={styles.grow}>
                    {m.covers.length ? <ThemedText variant="bodyStrong" color={colors.accentDeep}>{namesText(m.covers.map((p) => p.name))}</ThemedText> : null}
                    <ThemedText variant={m.covers.length ? "meta" : "body"}>{line}</ThemedText>
                    {m.fallback && m.usual.length ? <ThemedText variant="meta" color={colors.muted}>{rule === "chosen" ? words.fallbackChosen : words.fallbackTimetable}</ThemedText> : null}
                    {nobodyJoined ? <ThemedText variant="meta" color={colors.tone.caution.fg}>{words.notJoined(waiting.length)}</ThemedText> : null}
                  </View>
                  {rule === "chosen" ? (
                    <CapsuleButton title={s.chosen.length ? words.change : words.pick} variant="secondary" size="mini" onPress={() => setSheet({ kind: "pick", sectionId: s.sectionId })} testID={`pick-${s.sectionId}`} />
                  ) : null}
                </View>
              );
            })}
          </Card>
        </>
      )}

      {sheet?.kind === "cover" && data ? <CoverSheet sections={data.sections} onClose={() => setSheet(null)} /> : null}
      {picking ? <PickTeachersSheet section={picking} chosen={picking.chosen.map((p) => p.staffId)} onClose={() => setSheet(null)} /> : null}
      {removing ? (
        <ConfirmSheet
          title={words.removeTitle(sectionName(removing))}
          body={words.removeBody(removing.staffName)}
          confirmLabel={words.remove}
          keepLabel={words.keepIt}
          tone="destructive"
          submitting={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate({ ...branch, coverId: removing.id })}
          onClose={() => setSheet(null)}
          testIDPrefix="cover-remove"
        />
      ) : null}
    </ManageFrame>
  );
}

const styles = StyleSheet.create({
  top: { marginTop: spacing.lg },
  loading: { gap: spacing.sm, marginTop: spacing.lg },
  stack: { gap: spacing.sm, marginTop: spacing.sm },
  person: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  rules: { marginTop: spacing.sm, overflow: "hidden" },
  rule: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 72, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  ruleOn: { backgroundColor: colors.accentTint },
  ruleIcon: { width: 36, height: 36, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.field },
  ruleIconOn: { backgroundColor: colors.accent },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.grabber, alignItems: "center", justifyContent: "center" },
  radioOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  preview: { padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  emptyCover: { padding: spacing.lg },
  coverRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  x: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  give: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, minHeight: 52 },
  pressed: { backgroundColor: colors.field },
  sectionRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  sectionName: { width: 84 },
  stale: { opacity: 0.5 },
});
