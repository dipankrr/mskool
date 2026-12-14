import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { num, staffDaysCopy as c } from "./copy";
import { useAttScope, useSave } from "./data";
import type { LeaveType } from "./data";
import { readDays } from "./logic";
import { AttendanceReady, Frame } from "./ready";
import { Big, CardBox, Field, Hint, Refusal, Sheet, Toggle } from "./ui";

const t = c.type;

/** One kind of leave (frame 61). */
export function LeaveTypeScreen() {
  return <AttendanceReady title={c.settings.title}>{() => <Loader />}</AttendanceReady>;
}

function Loader() {
  const { scope, can } = useAttScope();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const page = trpc.staffAttendance.settings.page.useQuery(scope);
  if (!can.manage) return <Frame title={t.add}><EmptyState icon="lock" title={c.denied} message={c.deniedSub} /></Frame>;
  if (id && !page.data) return <Frame title={c.settings.leave}>{page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={360} />}</Frame>;
  return <Form type={page.data?.types.find((x) => x.id === id)} />;
}

function Form({ type }: { type?: LeaveType }) {
  const { scope } = useAttScope();
  const saveType = trpc.staffAttendance.settings.saveType.useMutation();
  const archive = trpc.staffAttendance.settings.archiveType.useMutation();
  const [done, setDone] = useState(false);
  const { pending, error, save } = useSave(() => {
    setDone(true);
    setTimeout(() => router.back(), 0);
  });
  const [was] = useState({
    name: type?.name ?? "",
    paid: type ? type.kind !== "unpaid" : true,
    days: type?.daysPerYear === null || type?.daysPerYear === undefined ? "" : num(type.daysPerYear),
    half: type?.halfDays ?? true,
    every: type?.everyDay ?? false,
    carry: (type?.carryLimit ?? 0) > 0,
    most: type?.carryLimit ? num(type.carryLimit) : "",
  });
  const [f, setF] = useState(was);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const set = (change: Partial<typeof f>) => setF((now) => ({ ...now, ...change }));
  const dirty = JSON.stringify(f) !== JSON.stringify(was);
  useUnsavedChanges(dirty && !done);

  const earned = type?.kind === "earned";
  const unpaid = !f.paid && !earned;
  const days = readDays(f.days);
  const most = readDays(f.most);
  const limited = !earned && !unpaid && days !== "" && days !== null;
  const badDays = !earned && !unpaid && days === null;
  const badMost = limited && f.carry && (most === null || most === "" || most === 0);
  const badName = f.name.trim().length < 2;

  const submit = () => {
    setTried(true);
    if (badDays || badMost || badName) return;
    void save(() =>
      saveType.mutateAsync({
        ...scope,
        id: type?.id,
        name: f.name.trim(),
        paid: f.paid,
        daysPerYear: limited ? (days as number) : null,
        halfDays: f.every ? false : f.half,
        everyDay: f.every,
        carryLimit: limited && f.carry ? Number(most) : 0,
      }),
    );
  };

  return (
    <ScreenFrame title={type ? c.leaveName(type.name) : t.add} titleInTopRow compactTitle backAccessibilityLabel={c.back} footerVariant="floating" footer={<Big title={c.save} loading={pending && !asking} disabled={!dirty} onPress={submit} testID="type-save" />}>
      <Field label={t.name} placeholder={t.namePh} value={f.name} maxLength={40} error={tried && badName ? t.nameShort : null} onChangeText={(name) => set({ name })} testID="type-name" />
      {!earned && !unpaid ? <Field label={t.days} keyboardType="decimal-pad" value={f.days} help={t.daysHint} error={badDays ? t.bad : null} onChangeText={(v) => set({ days: v })} testID="type-days" /> : null}
      {earned ? <Hint>{t.earnedNote}</Hint> : null}
      <CardBox style={styles.card}>
        {type ? null : <Toggle title={t.paid} value={f.paid} last={false} onChange={(paid) => set({ paid })} testID="type-paid" />}
        {f.every ? null : <Toggle title={t.half} value={f.half} last={earned} onChange={(half) => set({ half })} testID="type-half" />}
        {earned ? null : <Toggle title={t.every} sub={t.everySub} value={f.every} last={!limited} onChange={(every) => set({ every })} testID="type-every" />}
        {limited ? <Toggle title={t.carry} sub={f.carry ? null : t.carryOff} value={f.carry} onChange={(carry) => set({ carry, most: carry && !f.most ? f.days : f.most })} testID="type-carry" /> : null}
      </CardBox>
      {limited && f.carry ? <Field label={t.carryMost} keyboardType="decimal-pad" value={f.most} error={badMost ? t.bad : null} onChangeText={(v) => set({ most: v })} testID="type-most" /> : null}
      {limited ? <Hint>{t.note}</Hint> : null}
      <Refusal text={asking ? null : error} />
      {type && type.kind === "normal" ? (
        <Pressable accessibilityRole="button" onPress={() => setAsking(true)} style={styles.remove} testID="type-remove">
          <ThemedText variant="bodyStrong" color={colors.tone.critical.fg}>
            {t.remove}
          </ThemedText>
        </Pressable>
      ) : null}
      {asking && type ? (
        <Sheet
          title={t.removeAsk(type.name)}
          onClose={() => setAsking(false)}
          locked={pending}
          footer={
            <>
              <Big title={t.removeGo} tone="bad" loading={pending} onPress={() => void save(() => archive.mutateAsync({ ...scope, id: type.id }))} testID="type-remove-go" />
              <Big title={c.back} tone="plain" disabled={pending} onPress={() => setAsking(false)} />
            </>
          }
        >
          <Hint>{t.removeSub}</Hint>
          <Refusal text={error} />
        </Sheet>
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.lg },
  remove: { minHeight: 52, marginTop: spacing.lg, alignItems: "center", justifyContent: "center" },
});
