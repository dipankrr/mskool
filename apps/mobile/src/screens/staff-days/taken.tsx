import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { num, staffDaysCopy as c } from "./copy";
import { dayShort, jobOf, useAttScope, useSave } from "./data";
import type { LeavePage } from "./data";
import { readDays } from "./logic";
import { AttendanceReady, Frame } from "./ready";
import { Big, Face, Hint, Label, Refusal } from "./ui";

const t = c.taken;

/** Leave taken before mskool started counting, one person after another (frame 67). */
export function LeaveTakenScreen() {
  return <AttendanceReady title={t.title}>{() => <Loader />}</AttendanceReady>;
}

function Loader() {
  const { scope, can } = useAttScope();
  const page = trpc.staffAttendance.leave.page.useQuery({ ...scope });
  if (!can.manage) return <Frame title={t.title}><EmptyState icon="lock" title={c.denied} message={c.deniedSub} /></Frame>;
  if (!page.data) return <Frame title={t.title}>{page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={320} />}</Frame>;
  const types = page.data.types.filter((x) => !x.archived && x.kind === "normal" && x.daysPerYear !== null && !x.everyDay);
  const people = page.data.people.filter((p) => !p.leftOn || p.leftOn >= page.data.today);
  if (!types.length || !people.length) return <Frame title={t.title}><EmptyState icon="calendar" title={c.leave.noTypes} /></Frame>;
  return <Run page={page.data} types={types} people={people} />;
}

function Run({ page, types, people }: { page: LeavePage; types: LeavePage["types"]; people: LeavePage["people"] }) {
  const { scope } = useAttScope();
  const saveBalances = trpc.staffAttendance.leave.saveBalances.useMutation();
  const [at, setAt] = useState(0);
  const { pending, error, save } = useSave(undefined, 0);
  const person = people[Math.min(at, people.length - 1)]!;
  const typedOf = (staffId: string, typeId: string) => page.typed.find((x) => x.staffId === staffId && x.typeId === typeId);
  const [form, setForm] = useState<Record<string, string>>({});
  const value = (typeId: string) => {
    const typed = form[`${person.staffId}|${typeId}`];
    if (typed !== undefined) return typed;
    const before = typedOf(person.staffId, typeId)?.takenBefore;
    return before ? num(before) : "0";
  };
  const set = (typeId: string, next: string) => setForm((f) => ({ ...f, [`${person.staffId}|${typeId}`]: next }));
  const bad = types.some((x) => readDays(value(x.id)) === null);
  const last = at === people.length - 1;

  /** Each person is saved before the next one shows, so stopping half-way loses nothing (G5). */
  const go = async (none: boolean) => {
    const rows = types.map((x) => ({ staffId: person.staffId, typeId: x.id, takenBefore: none ? 0 : Number(readDays(value(x.id)) || 0), allowance: typedOf(person.staffId, x.id)?.allowance ?? null }));
    const changed = rows.some((r) => r.takenBefore !== (typedOf(r.staffId, r.typeId)?.takenBefore ?? 0));
    if (changed && !(await save(() => saveBalances.mutateAsync({ ...scope, year: page.year, rows })))) return;
    if (last) router.back();
    else setAt(at + 1);
  };

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={
        <View style={styles.foot}>
          <ThemedText variant="meta" style={styles.center}>
            {t.saved}
          </ThemedText>
          <View style={styles.buttons}>
            <View style={styles.grow}>
              <Big title={t.noneTaken} tone="plain" disabled={pending} onPress={() => void go(true)} testID="none-taken" />
            </View>
            <View style={styles.grow}>
              <Big title={last ? t.finish : t.next} loading={pending} disabled={bad} onPress={() => void go(false)} testID="next-person" />
            </View>
          </View>
        </View>
      }
    >
      <View style={styles.progress}>
        <View style={[styles.done, { width: `${((at + 1) / people.length) * 100}%` }]} />
      </View>
      <View style={styles.who}>
        <Face name={person.name} group={person.group} size={46} />
        <View style={styles.grow}>
          <ThemedText variant="name" style={styles.name}>
            {person.name}
          </ThemedText>
          <ThemedText variant="meta">{t.since(jobOf(person), dayShort(`${page.year}-04-01`))}</ThemedText>
        </View>
        <ThemedText variant="meta">{t.count(at + 1, people.length)}</ThemedText>
      </View>
      {at > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setAt(at - 1)} hitSlop={8} style={styles.backOne} testID="previous-person">
          <AppIcon name="chevronLeft" size={18} color={colors.accentDeep} />
          <ThemedText variant="caption" color={colors.accentDeep}>
            {people[at - 1]!.name}
          </ThemedText>
        </Pressable>
      ) : null}
      {types.map((x) => {
        const total = page.balances.find((b) => b.staffId === person.staffId && b.typeId === x.id)?.total ?? x.daysPerYear ?? 0;
        const days = readDays(value(x.id));
        const n = Number(days || 0);
        const left = total - n;
        return (
          <View key={x.id}>
            <Label text={t.daysTaken(x.name)} right={t.of(num(total))} />
            <View style={styles.stepper}>
              <Round icon="remove" label={`${x.name}, one less`} disabled={n <= 0} onPress={() => set(x.id, num(Math.max(0, n - 1)))} />
              <TextInput value={value(x.id)} onChangeText={(v) => set(x.id, v)} keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel={t.daysTaken(x.name)} style={styles.number} testID={`taken-${x.name}`} />
              <Round icon="add" label={`${x.name}, one more`} disabled={n >= 366} onPress={() => set(x.id, num(n + 1))} />
            </View>
            <ThemedText variant="meta" style={styles.note} color={days === null ? colors.tone.critical.fg : left <= 0 ? colors.tone.caution.fg : undefined}>
              {days === null ? c.balance.bad : left > 0 ? t.left(num(left)) : left === 0 ? t.none : t.over(num(-left))}
            </ThemedText>
          </View>
        );
      })}
      <Hint>{c.leave.takenSub(dayShort(`${page.year}-04-01`))}</Hint>
      <Refusal text={error} />
    </ScreenFrame>
  );
}

function Round({ icon, label, disabled, onPress }: { icon: "add" | "remove"; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.round, pressed || disabled ? styles.dim : null]}>
      <AppIcon name={icon} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  dim: { opacity: 0.4 },
  center: { textAlign: "center" },
  foot: { alignSelf: "stretch", gap: spacing.sm },
  buttons: { flexDirection: "row", gap: spacing.sm },
  progress: { height: 6, borderRadius: 3, backgroundColor: "#D8DCE5", overflow: "hidden" },
  done: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  who: { flexDirection: "row", alignItems: "center", gap: spacing.md + 2, marginTop: spacing.lg },
  name: { fontSize: 20 },
  backOne: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 40, marginTop: spacing.xs },
  stepper: { flexDirection: "row", alignItems: "center", padding: 7, borderRadius: radius.lg, borderWidth: 1.5, borderColor: "rgba(16, 24, 40, 0.12)", backgroundColor: colors.surface },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.field, alignItems: "center", justifyContent: "center" },
  number: { flex: 1, minHeight: 48, textAlign: "center", fontSize: 24, fontFamily: fontFamily.bold, color: colors.ink, padding: 0 },
  note: { marginTop: 6, paddingHorizontal: spacing.xs },
});
