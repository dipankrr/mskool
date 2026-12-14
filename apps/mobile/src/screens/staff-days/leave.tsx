import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { num, staffDaysCopy as c } from "./copy";
import { dayShort, spanOf, useAttScope, useSave, usePull } from "./data";
import type { LeavePage, LeaveRow, Person } from "./data";
import { readDays } from "./logic";
import { AttendanceReady } from "./ready";
import type { ReadyInfo } from "./ready";
import { Big, CardBox, Face, Field, Hint, Line, Pills, Refusal, Section, Sheet, Strip, Tag } from "./ui";

const t = c.leave;
const SHOW = 6;

/** Who is away, and what everyone has left (frame 23). */
export function StaffLeaveScreen() {
  return <AttendanceReady title={t.title}>{(info) => <Leave info={info} />}</AttendanceReady>;
}

export const openLeave = (leaveId: string) => router.push({ pathname: "/staff-days/leave-form", params: { leaveId } });

/** "Casual, 1 to 4 Dec" */
export function leaveLine(l: LeaveRow, page: Pick<LeavePage, "types">): string {
  const name = page.types.find((x) => x.id === l.typeId)?.name ?? c.status.leave;
  const cost = l.unpaid > 0 && l.paid > 0 ? ` (${num(l.unpaid)} ${c.unpaid})` : "";
  return `${l.unpaid > 0 && l.paid === 0 && name.toLowerCase() !== c.unpaid ? `${name}, ${c.unpaid}` : name}, ${l.half ? c.halfOff[l.half].toLowerCase() : spanOf(l.from, l.to)}${cost}`;
}

function Leave({ info }: { info: ReadyInfo }) {
  const { scope, can } = useAttScope();
  const [year, setYear] = useState<number | undefined>(undefined);
  const [all, setAll] = useState(false);
  const [person, setPerson] = useState<Person | null>(null);
  const page = trpc.staffAttendance.leave.page.useQuery({ ...scope, year }, { placeholderData: (was) => was });
  const pull = usePull(page.refetch);
  const data = page.data;

  const frame = (children: React.ReactNode) => (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      secondaryAction={can.manage ? { label: c.settings.title, icon: "settings", iconOnly: true, onPress: () => router.push("/staff-days/settings") } : undefined}
      footer={can.mark ? <Big title={t.record} icon="add" onPress={() => router.push("/staff-days/leave-form")} testID="record-leave" /> : undefined}
      footerVariant="floating"
      {...pull}
    >
      {children}
    </ScreenFrame>
  );
  if (!data) {
    return frame(
      page.error ? (
        <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={130} />
          <Skeleton height={420} />
        </View>
      ),
    );
  }

  const byId = new Map(data.people.map((p) => [p.staffId, p]));
  const here = data.leaves.filter((l) => byId.has(l.staffId));
  const now = here.filter((l) => l.from <= data.today && l.to >= data.today);
  const next = here.filter((l) => l.from > data.today).sort((a, b) => a.from.localeCompare(b.from));
  const past = here.filter((l) => l.to < data.today).sort((a, b) => b.from.localeCompare(a.from));
  // The two kinds people ask about most; the rest are on each person's sheet.
  const limited = data.types.filter((x) => !x.archived && x.kind === "normal" && x.daysPerYear !== null && !x.everyDay).slice(0, 2);
  const working = data.people.filter((p) => !p.leftOn || p.leftOn >= data.today);
  const thisYear = data.year === data.years[0] || year === undefined;
  const startedLate = info.settings.startsOn.slice(5) !== "04-01" && !data.typed.length && thisYear;

  const list = (rows: readonly LeaveRow[], right?: (l: LeaveRow) => React.ReactNode) => (
    <CardBox>
      {rows.map((l, i) => {
        const p = byId.get(l.staffId)!;
        return (
          <Line key={l.id} last={i === rows.length - 1} leading={<Face name={p.name} group={p.group} />} title={p.name} sub={leaveLine(l, data)} right={right?.(l)} onPress={can.mark ? () => openLeave(l.id) : undefined} testID={`leave-${l.id}`} />
        );
      })}
    </CardBox>
  );

  return frame(
    <>
      {data.years.length > 1 ? <Pills scroll value={String(data.year)} onChange={(y) => setYear(Number(y))} options={data.years.map((y) => ({ value: String(y), label: t.yearOf(y) }))} /> : null}
      {thisYear ? (
        <Section title={t.awayToday} style={styles.first}>
          {now.length ? list(now, (l) => <Tag text={l.half ? t.half : t.allDay} hue={l.half ? colors.tone.caution : undefined} />) : <CardBox><Line last title={t.nobodyAway} /></CardBox>}
        </Section>
      ) : null}
      {startedLate && can.manage ? <Strip tone="neutral" icon="info" title={t.taken} text={t.takenSub(dayShort(`${data.year}-04-01`))} onPress={() => router.push("/staff-days/taken")} testID="taken-strip" /> : null}
      <View style={styles.leftHead}>
        <ThemedText variant="sectionLabel" style={styles.grow} accessibilityRole="header">
          {t.daysLeft}
        </ThemedText>
        {limited.map((x) => (
          <ThemedText key={x.id} variant="meta" style={styles.col} numberOfLines={1}>
            {x.name}
          </ThemedText>
        ))}
      </View>
      {limited.length ? null : <Hint>{t.noTypes}</Hint>}
      <CardBox>
        {working.map((p, i) => (
          <Line
            key={p.staffId}
            last={i === working.length - 1}
            leading={<Face name={p.name} group={p.group} />}
            title={p.name}
            onPress={() => setPerson(p)}
            testID={`left-${p.employeeCode}`}
            right={
              <View style={styles.cols}>
                {limited.map((x) => {
                  const left = data.balances.find((b) => b.staffId === p.staffId && b.typeId === x.id)?.left;
                  return (
                    <ThemedText key={x.id} variant="bodyStrong" style={[styles.col, styles.number]} color={left !== null && left !== undefined && left <= 0 ? colors.tone.critical.fg : colors.ink}>
                      {left === null || left === undefined ? t.noLimit : num(left)}
                    </ThemedText>
                  );
                })}
              </View>
            }
          />
        ))}
      </CardBox>
      {next.length ? <Section title={t.next}>{list(next)}</Section> : null}
      {past.length ? (
        <Section title={t.recent}>
          {list(all ? past : past.slice(0, SHOW))}
          {past.length > SHOW && !all ? (
            <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={styles.more}>
              <ThemedText variant="bodyStrong" color={colors.accentDeep}>
                {t.showAll(past.length)}
              </ThemedText>
            </Pressable>
          ) : null}
        </Section>
      ) : null}
      {person ? <PersonLeaveSheet key={person.staffId} person={person} page={data} canManage={can.manage} canMark={can.mark} onClose={() => setPerson(null)} /> : null}
    </>,
  );
}

/** One person's year: every kind of leave, what they took, and days of their own (L6). */
function PersonLeaveSheet({ person, page, canManage, canMark, onClose }: { person: Person; page: LeavePage; canManage: boolean; canMark: boolean; onClose: () => void }) {
  const { scope } = useAttScope();
  const saveBalances = trpc.staffAttendance.leave.saveBalances.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [editing, setEditing] = useState(false);
  const types = page.types.filter((x) => !x.archived && x.kind !== "unpaid" && x.daysPerYear !== null);
  const normal = types.filter((x) => x.kind === "normal");
  const typedOf = (typeId: string) => page.typed.find((x) => x.staffId === person.staffId && x.typeId === typeId);
  const [form, setForm] = useState(() =>
    Object.fromEntries(
      normal.map((x) => {
        const typed = typedOf(x.id);
        return [x.id, { own: typed?.allowance === null || typed?.allowance === undefined ? "" : String(typed.allowance), taken: typed?.takenBefore ? String(typed.takenBefore) : "" }];
      }),
    ),
  );
  const bad = normal.some((x) => readDays(form[x.id]!.own) === null || readDays(form[x.id]!.taken) === null);
  const leaves = page.leaves.filter((l) => l.staffId === person.staffId).sort((a, b) => b.from.localeCompare(a.from));
  const b = c.balance;
  const submit = () =>
    void save(() =>
      saveBalances.mutateAsync({
        ...scope,
        year: page.year,
        rows: normal.map((x) => {
          const own = readDays(form[x.id]!.own);
          return { staffId: person.staffId, typeId: x.id, takenBefore: Number(readDays(form[x.id]!.taken) || 0), allowance: own === "" || own === null ? null : own };
        }),
      }),
    );

  return (
    <Sheet
      title={person.name}
      sub={b.sub(`1 Apr ${page.year}`, `31 Mar ${page.year + 1}`)}
      leading={<Face name={person.name} group={person.group} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="person-leave"
      footer={
        editing ? (
          <>
            <Big title={c.save} onPress={submit} loading={pending} disabled={bad} testID="balances-save" />
            <Big title={c.back} tone="plain" onPress={() => setEditing(false)} disabled={pending} />
          </>
        ) : (
          <>
            {canMark ? <Big title={t.record} icon="add" onPress={() => (onClose(), router.push({ pathname: "/staff-days/leave-form", params: { staffId: person.staffId } }))} testID="person-record" /> : null}
            {canManage && normal.length ? <Big title={b.change} tone="plain" onPress={() => setEditing(true)} testID="balances-edit" /> : null}
          </>
        )
      }
    >
      {editing ? (
        <>
          {normal.map((x) => (
            <View key={x.id} style={styles.pair}>
              <Field
                style={styles.grow}
                label={`${x.name}, ${b.days.toLowerCase()}`}
                placeholder={b.usual(num(x.daysPerYear ?? 0))}
                keyboardType="decimal-pad"
                value={form[x.id]!.own}
                error={readDays(form[x.id]!.own) === null ? b.bad : null}
                onChangeText={(own) => setForm((f) => ({ ...f, [x.id]: { ...f[x.id]!, own } }))}
              />
              <Field
                style={styles.grow}
                label={b.taken}
                placeholder="0"
                keyboardType="decimal-pad"
                value={form[x.id]!.taken}
                error={readDays(form[x.id]!.taken) === null ? b.bad : null}
                onChangeText={(taken) => setForm((f) => ({ ...f, [x.id]: { ...f[x.id]!, taken } }))}
              />
            </View>
          ))}
          <Hint>{b.note}</Hint>
          <Refusal text={error} />
        </>
      ) : (
        <View style={styles.sheetList}>
          {types.map((x, i) => {
            const row = page.balances.find((z) => z.staffId === person.staffId && z.typeId === x.id);
            if (!row) return null;
            return <Line key={x.id} last={i === types.length - 1} title={x.name} sub={row.total === null ? null : b.used(num(row.used), num(row.total))} right={<ThemedText variant="numeric" color={row.left !== null && row.left <= 0 ? colors.tone.critical.fg : colors.ink}>{row.left === null ? t.noLimit : num(row.left)}</ThemedText>} />;
          })}
          <Section title={b.leaves}>
            {leaves.length ? leaves.map((l, i) => <Line key={l.id} last={i === leaves.length - 1} title={leaveLine(l, page)} lines={2} sub={l.note} onPress={canMark ? () => (onClose(), openLeave(l.id)) : undefined} />) : <Hint>{b.none}</Hint>}
          </Section>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  loading: { gap: spacing.md },
  first: { marginTop: spacing.sm },
  leftHead: { flexDirection: "row", alignItems: "center", marginTop: spacing.xl, marginBottom: spacing.sm, paddingHorizontal: spacing.md },
  cols: { flexDirection: "row" },
  col: { width: 54, textAlign: "right" },
  number: { fontVariant: ["tabular-nums"] },
  more: { minHeight: 48, justifyContent: "center", paddingHorizontal: spacing.sm },
  pair: { flexDirection: "row", gap: spacing.sm },
  sheetList: { marginHorizontal: -spacing.md, marginTop: spacing.sm },
});
