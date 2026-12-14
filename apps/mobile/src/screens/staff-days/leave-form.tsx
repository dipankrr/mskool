import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { isIsoDate } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { num, staffDaysCopy as c } from "./copy";
import { dayName, dayShort, jobOf, useAttScope, useSave, weekdayOf } from "./data";
import type { LeavePage, LeavePreview, LeaveRow } from "./data";
import { PickPerson } from "./pick-person";
import { AttendanceReady, Frame } from "./ready";
import { Big, CardBox, DateBox, Face, Field, Hint, Label, Line, Pills, Refusal, Sheet, SmallButton, Toggle } from "./ui";

const t = c.leaveForm;

/** Recording leave, or moving the dates of one that is there (frames 24, 25, L7). */
export function LeaveFormScreen() {
  return <AttendanceReady title={t.title}>{() => <Loader />}</AttendanceReady>;
}

function Loader() {
  const { scope, can } = useAttScope();
  const params = useLocalSearchParams<{ staffId?: string; leaveId?: string; from?: string }>();
  const page = trpc.staffAttendance.leave.page.useQuery({ ...scope });
  const title = params.leaveId ? t.change : t.title;
  if (!can.mark) return <Frame title={title}><EmptyState icon="lock" title={c.denied} message={c.deniedSub} /></Frame>;
  if (!page.data) {
    return <Frame title={title}>{page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={420} />}</Frame>;
  }
  const leave = params.leaveId ? page.data.leaves.find((l) => l.id === params.leaveId) : undefined;
  // Changing the kind or person of the form means a new form.
  return <Form key={params.leaveId ?? "new"} page={page.data} leave={leave} staffId={leave?.staffId ?? params.staffId ?? null} from={isIsoDate(params.from) ? params.from : page.data.today} />;
}

function Form({ page, leave, staffId, from: firstDay }: { page: LeavePage; leave?: LeaveRow; staffId: string | null; from: string }) {
  const { scope } = useAttScope();
  const saveLeave = trpc.staffAttendance.leave.save.useMutation();
  const cancelLeave = trpc.staffAttendance.leave.cancel.useMutation();
  const [done, setDone] = useState(false);
  const { pending, error, save } = useSave(() => {
    setDone(true);
    // After `setDone` has rendered, so the unsaved-changes question doesn't ask.
    setTimeout(() => router.back(), 0);
  });
  const [who, setWho] = useState(staffId);
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [touched, setTouched] = useState(false);

  const person = page.people.find((p) => p.staffId === who) ?? null;
  const balance = (typeId: string) => page.balances.find((b) => b.staffId === who && b.typeId === typeId);
  const types = page.types.filter((x) => x.id === leave?.typeId || (!x.archived && (x.kind !== "earned" || (balance(x.id)?.left ?? 0) > 0)));
  const usual = types.find((x) => x.kind === "normal" && !x.everyDay && ((balance(x.id)?.left ?? 0) > 0 || balance(x.id)?.left === null)) ?? types.find((x) => x.kind === "unpaid") ?? types[0];
  const [typeId, setTypeId] = useState<string | null>(leave?.typeId ?? null);
  const chosen = types.find((x) => x.id === (typeId ?? usual?.id)) ?? null;
  const [from, setFrom] = useState(leave?.from ?? firstDay);
  const [to, setTo] = useState(leave?.to ?? firstDay);
  const [half, setHalf] = useState(leave?.half ?? null);
  const [note, setNote] = useState(leave?.note ?? "");
  const halfNow = from === to && chosen?.halfDays ? half : null;
  useUnsavedChanges(touched && !done);
  const edit = <T,>(set: (v: T) => void) => (v: T) => (setTouched(true), set(v));

  const shape = who && chosen ? { staffId: who, typeId: chosen.id, from, to, half: halfNow, leaveId: leave?.id } : null;
  const preview = trpc.staffAttendance.leave.preview.useQuery({ ...scope, ...(shape ?? { staffId: scope.schoolId, typeId: scope.schoolId, from, to, half: null }) }, { enabled: Boolean(shape) && to >= from, staleTime: 0, placeholderData: (was) => was });
  const p = preview.data;
  const ready = shape && p && !p.problem && !preview.isFetching;

  return (
    <ScreenFrame
      title={leave ? t.change : t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footerVariant="floating"
      footer={<Big title={leave ? t.saveChange : t.save} loading={pending && !asking} disabled={!ready} onPress={() => shape && void save(() => saveLeave.mutateAsync({ ...scope, ...shape, note: note.trim() || undefined }))} testID="leave-save" />}
    >
      <CardBox>
        {person ? (
          <Line
            last
            leading={<Face name={person.name} group={person.group} />}
            title={person.name}
            sub={jobOf(person)}
            right={
              leave ? null : (
                <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setPicking(true)} style={styles.change} testID="change-person">
                  <ThemedText variant="chip" color={colors.accentDeep}>
                    {t.changePerson}
                  </ThemedText>
                </Pressable>
              )
            }
          />
        ) : (
          <Line last title={t.pick} onPress={() => setPicking(true)} testID="pick-person-row" />
        )}
      </CardBox>

      {person ? (
        <>
          <Label text={t.kind} />
          <Pills
            label={t.kind}
            value={chosen?.id ?? null}
            onChange={edit(setTypeId)}
            testIDPrefix="kind"
            options={types.map((x) => {
              const left = balance(x.id)?.left;
              return { value: x.id, label: x.kind === "unpaid" || left === null || left === undefined ? x.name : left > 0 ? `${x.name} · ${c.mark.left(num(left))}` : `${x.name} · 0` };
            })}
          />
          <View style={styles.pair}>
            <DateBox
              label={t.first}
              value={from}
              text={dayName(from)}
              error={Boolean(p?.problem)}
              onChange={edit((d: string) => {
                setFrom(d);
                if (d > to) setTo(d);
              })}
              testID="leave-from"
            />
            <DateBox label={t.last} value={to} text={dayName(to)} min={from} onChange={edit(setTo)} testID="leave-to" />
          </View>
          {from === to && chosen?.halfDays ? (
            <CardBox style={styles.gap}>
              <Toggle title={t.half} value={half !== null} onChange={edit((on: boolean) => setHalf(on ? "second" : null))} testID="leave-half" />
              {half ? (
                <View style={styles.halfRow}>
                  <Pills onWhite label={t.which} value={half} onChange={edit(setHalf)} options={(["first", "second"] as const).map((h) => ({ value: h, label: c.half[h] }))} testIDPrefix="leave-half" />
                </View>
              ) : null}
            </CardBox>
          ) : null}

          {p?.problem ? (
            <View style={styles.problem} accessibilityLiveRegion="polite">
              <ThemedText variant="bodyStrong" color={colors.tone.critical.fg}>
                {p.problem}
              </ThemedText>
              {p.clashId ? <SmallButton title={t.openClash} onPress={() => router.replace({ pathname: "/staff-days/leave-form", params: { leaveId: p.clashId! } })} testID="open-clash" /> : null}
            </View>
          ) : p ? (
            <Split preview={p} stale={preview.isFetching} />
          ) : preview.error ? (
            <ErrorCard cause={preview.error} onRetry={() => void preview.refetch()} style={styles.gap} />
          ) : shape ? (
            <Skeleton height={150} style={styles.gap} />
          ) : null}
          <Field label={t.note} placeholder={t.notePh} value={note} maxLength={255} onChangeText={edit(setNote)} testID="leave-note" />
          <Refusal text={asking ? null : error} />
          {leave ? (
            <Pressable accessibilityRole="button" onPress={() => setAsking(true)} style={styles.cancel} testID="leave-cancel">
              <ThemedText variant="bodyStrong" color={colors.tone.critical.fg}>
                {t.cancel}
              </ThemedText>
            </Pressable>
          ) : null}
        </>
      ) : null}

      {picking ? (
        <PickPerson
          title={t.pick}
          people={page.people.filter((x) => !x.leftOn || x.leftOn >= page.today)}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setWho(id);
            setTypeId(null);
            setPicking(false);
          }}
        />
      ) : null}
      {asking && leave && person ? (
        <Sheet
          title={t.cancelAsk(person.name)}
          onClose={() => setAsking(false)}
          locked={pending}
          footer={
            <>
              <Big title={t.cancel} tone="bad" loading={pending} onPress={() => void save(() => cancelLeave.mutateAsync({ ...scope, leaveId: leave.id }))} testID="leave-cancel-go" />
              <Big title={t.keep} tone="plain" disabled={pending} onPress={() => setAsking(false)} />
            </>
          }
        >
          <Hint>{t.cancelSub}</Hint>
          <Refusal text={error} />
        </Sheet>
      ) : null}
    </ScreenFrame>
  );
}

const MAX_DAYS = 14;

/** Day by day before anything is saved: paid days go first, then unpaid (L2, L3). */
function Split({ preview: p, stale }: { preview: LeavePreview; stale: boolean }) {
  const total = p.paid + p.unpaid;
  const cells = [...p.days.map((d) => ({ date: d.date, paid: d.paid, days: d.days, off: false })), ...p.skipped.map((s) => ({ date: s.date, paid: 0, days: 0, off: true }))].sort((a, b) => a.date.localeCompare(b.date));
  const shown = cells.slice(0, MAX_DAYS);
  const lead = shown.length ? (weekdayOf(shown[0]!.date) + 6) % 7 : 0;
  const slots = [...Array.from({ length: lead }, () => null), ...shown];
  while (slots.length % 7) slots.push(null);
  const weeks = Array.from({ length: slots.length / 7 }, (_, i) => slots.slice(i * 7, i * 7 + 7));
  const named = p.skipped.filter((s) => s.name);
  return (
    <CardBox style={[styles.split, stale ? styles.stale : null]} testID="leave-split">
      <ThemedText variant="name">{t.total(total)}</ThemedText>
      {cells.length > 1 ? (
        <View style={styles.weeks}>
          <View style={styles.week}>
            {["M", "T", "W", "T", "F", "S", "S"].map((l, i) => (
              <ThemedText key={i} variant="caption" color={colors.muted} style={styles.letter}>
                {l}
              </ThemedText>
            ))}
          </View>
          {weeks.map((week, w) => (
            <View key={w} style={styles.week}>
              {week.map((d, i) => {
                if (!d) return <View key={i} style={styles.cell} />;
                const tone = d.off ? { fg: colors.muted, bg: "transparent" } : d.paid >= d.days ? colors.tone.positive : d.paid > 0 ? colors.tone.caution : colors.tone.critical;
                return (
                  <View key={i} style={[styles.cell, { backgroundColor: tone.bg }]} accessible accessibilityLabel={`${dayName(d.date)}, ${d.off ? t.dayOff : d.paid >= d.days ? t.paid : t.unpaid}`}>
                    <ThemedText style={styles.number} color={tone.fg}>
                      {Number(d.date.slice(8))}
                    </ThemedText>
                    <ThemedText style={styles.word} color={tone.fg} numberOfLines={1}>
                      {d.off ? "Off" : d.paid >= d.days ? "Paid" : d.paid > 0 ? "Half" : "Unpaid"}
                    </ThemedText>
                  </View>
                );
              })}
            </View>
          ))}
          {cells.length > MAX_DAYS ? <ThemedText variant="meta">{t.moreDays(cells.length - MAX_DAYS)}</ThemedText> : null}
        </View>
      ) : null}
      <View style={styles.sums}>
        {[
          { key: "paid", value: num(p.paid), label: t.paid, tone: p.paid ? colors.accentDeep : colors.chevron },
          { key: "unpaid", value: num(p.unpaid), label: t.unpaid, tone: p.unpaid ? colors.tone.critical.fg : colors.chevron },
          ...(p.leftAfter === null ? [] : [{ key: "left", value: num(p.leftAfter), label: t.leftAfter, tone: colors.ink }]),
        ].map((x) => (
          <View key={x.key} style={styles.sum}>
            <ThemedText variant="numeric" color={x.tone}>
              {x.value}
            </ThemedText>
            <ThemedText variant="meta">{x.label}</ThemedText>
          </View>
        ))}
      </View>
      {named.length ? <ThemedText variant="meta">{t.skipped(named.slice(0, 3).map((s) => `${dayShort(s.date)} ${s.name}`).join(", "), Math.max(0, named.length - 3))}</ThemedText> : null}
      {p.replacesAbsent ? <ThemedText variant="meta">{t.fromAbsent(p.replacesAbsent)}</ThemedText> : null}
      {p.replacesPresent ? (
        <ThemedText variant="meta" color={colors.tone.caution.fg}>
          {t.fromPresent(p.replacesPresent)}
        </ThemedText>
      ) : null}
      {p.unpaid ? <ThemedText variant="meta">{t.unpaidNote}</ThemedText> : null}
    </CardBox>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: spacing.md },
  change: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs },
  pair: { flexDirection: "row", gap: spacing.sm },
  halfRow: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  problem: { marginTop: spacing.lg, padding: spacing.lg, borderRadius: 18, backgroundColor: colors.tone.critical.bg, gap: spacing.md, alignItems: "flex-start" },
  split: { marginTop: spacing.lg, padding: spacing.lg, gap: spacing.sm },
  stale: { opacity: 0.5 },
  weeks: { gap: 4, marginTop: spacing.xs },
  week: { flexDirection: "row", gap: 4 },
  letter: { flex: 1, textAlign: "center" },
  cell: { flex: 1, minHeight: 44, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  number: { fontSize: 14, fontFamily: fontFamily.semibold },
  word: { fontSize: 9, fontFamily: fontFamily.semibold, marginTop: -1 },
  sums: { flexDirection: "row", marginTop: spacing.xs },
  sum: { flex: 1 },
  cancel: { minHeight: 52, marginTop: spacing.lg, alignItems: "center", justifyContent: "center" },
});
