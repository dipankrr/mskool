import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { formatClock } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { metres, num, staffDaysCopy as c } from "./copy";
import { dayName, spanOf, timeOf, useAttScope, useSave, whenOf, usePull } from "./data";
import type { DayOffChoice, LeaveType, Person, StaffMark } from "./data";
import { describe, describeDraft, draftOf, isMarked } from "./logic";
import type { Draft } from "./logic";
import { MarkSheet } from "./mark-sheet";
import { MonthGrid } from "./month-grid";
import { AttendanceReady } from "./ready";
import type { ReadyInfo } from "./ready";
import { Big, ClosedStrip, Figures, Hint, Label, Line, MonthBar, Option, Refusal, Sheet, SmallButton } from "./ui";

const t = c.person;

/** One person's month (frames 21, 22): tap a day to see who marked it, or to put it right. */
export function PersonMonthScreen() {
  return <AttendanceReady title={c.month.title}>{(info) => <PersonMonth info={info} />}</AttendanceReady>;
}

function PersonMonth({ info }: { info: ReadyInfo }) {
  const { scope, can } = useAttScope();
  const params = useLocalSearchParams<{ staffId: string; month?: string }>();
  const [month, setMonth] = useState(params.month ?? info.today.slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const page = trpc.staffAttendance.register.useQuery({ ...scope, month }, { placeholderData: (was) => was });
  const pull = usePull(page.refetch);
  const data = page.data?.month === month ? page.data : undefined;
  const row = data?.rows.find((r) => r.person.staffId === params.staffId);
  const name = row?.person.name ?? page.data?.rows.find((r) => r.person.staffId === params.staffId)?.person.name;

  return (
    <ScreenFrame
      title={name ?? c.month.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footer={
        can.mark && row && !data?.closed ? (
          <Big title={t.record} icon="add" onPress={() => router.push({ pathname: "/staff-days/leave-form", params: { staffId: params.staffId } })} testID="record-leave" />
        ) : undefined
      }
      footerVariant="floating"
    >
      <MonthBar month={month} min={info.settings.startsOn.slice(0, 7)} max={info.today.slice(0, 7)} onChange={setMonth} />
      {!data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={66} />
            <Skeleton height={340} />
          </View>
        )
      ) : !row ? (
        <EmptyState icon="calendar" title={c.month.empty} message={c.month.emptySub} style={styles.gap} />
      ) : (
        <>
          {data.closed ? <ClosedStrip /> : null}
          <Figures
            style={styles.gap}
            items={[
              { key: "in", value: num(row.totals.worked), label: t.in, tone: colors.accentDeep },
              { key: "paid", value: num(row.totals.leave), label: t.paid },
              { key: "unpaid", value: num(row.totals.unpaid), label: t.unpaid, tone: colors.tone.critical.fg },
              { key: "work", value: row.states.filter((s) => !["off", "out", "worked_off"].includes(s.kind)).length, label: t.work },
            ]}
          />
          <MonthGrid
            days={data.dates.map((date, i) => ({ date, state: row.states[i]!, name: data.names[i] }))}
            types={data.types}
            today={info.today}
            onDay={(d) => setDay(d.date)}
          />
        </>
      )}
      {day && row && data ? <DaySheet key={day} person={row.person} date={day} today={info.today} types={data.types} choice={info.settings.dayOffChoice} onClose={() => setDay(null)} /> : null}
    </ScreenFrame>
  );
}

/** One day of one person: what it is, what it was, and changing it. */
function DaySheet({ person, date, today, types, choice, onClose }: { person: Person; date: string; today: string; types: readonly LeaveType[]; choice: DayOffChoice; onClose: () => void }) {
  const { scope, can } = useAttScope();
  const cell = trpc.staffAttendance.cell.useQuery({ ...scope, staffId: person.staffId, date }, { staleTime: 0 });
  const saveDay = trpc.staffAttendance.saveDay.useMutation();
  const { pending, error, setError, save } = useSave();
  const [editing, setEditing] = useState(false);
  const data = cell.data;

  const set = async (mark: Draft) => {
    if (!data) return;
    const next: StaffMark = mark ?? { kind: "clear" };
    const result = await save(() => saveDay.mutateAsync({ ...scope, date, people: [{ staffId: person.staffId, seen: data.seen, mark: next }], replace: false }));
    if (!result) return;
    if (result.conflicts.length) {
      setError(t.clash);
      void cell.refetch();
    } else onClose();
  };

  if (editing && data) {
    return (
      <MarkSheet
        person={{ ...person, state: data.state, seen: data.seen, left: data.left, recordSaysAway: false, checkIn: data.checkIn }}
        date={date}
        draft={draftOf(data.state)}
        types={types}
        saveNow
        saving={pending}
        error={error}
        onSet={(mark) => void set(mark)}
        onClose={() => (setEditing(false), setError(null))}
      />
    );
  }
  const offDay = data?.state.kind === "off" || data?.state.kind === "worked_off";
  return (
    <Sheet
      title={dayName(date)}
      sub={data ? (data.state.kind === "off" && data.off.name ? data.off.name : t.now(describe(data.state, types).toLowerCase())) : person.name}
      onClose={onClose}
      locked={pending}
      testID="day-sheet"
      footer={<Big title={c.close} tone="plain" onPress={onClose} disabled={pending} />}
    >
      {!data ? (
        cell.error ? (
          <ErrorCard cause={cell.error} onRetry={() => void cell.refetch()} style={styles.gap} />
        ) : (
          <Skeleton height={180} style={styles.gap} />
        )
      ) : (
        <>
          {data.checkIn ? <Hint>{t.checkedIn(timeOf(data.checkIn.at), metres(data.checkIn.distance), data.state.kind === "late" && data.checkIn.due ? formatClock(data.checkIn.due.at) : null)}</Hint> : null}
          {date > today ? <Hint>{t.future}</Hint> : null}
          {data.closed ? <Hint>{c.closed.cell}</Hint> : null}
          {can.mark && date <= today && !data.closed ? (
            offDay ? (
              <>
                <Label text={t.offAsk} />
                <View style={styles.tight}>
                  {(["pay", "off", "note"] as const).map((k) => (
                    <Option key={k} title={c.choice[k]} sub={c.choiceSub[k]} on={data.state.kind === "worked_off" && (data.state.choice ?? choice) === k} disabled={pending} onPress={() => void set({ kind: "worked_off", choice: k })} testID={`choice-${k}`} />
                  ))}
                  {data.state.kind === "worked_off" ? <Option title={t.didNot} on={false} disabled={pending} onPress={() => void set(null)} testID="did-not" /> : null}
                </View>
              </>
            ) : (
              <View style={styles.change}>
                <SmallButton title={isMarked(data.state) ? c.day.change : c.check.mark} icon="edit" onPress={() => setEditing(true)} tone="good" testID="change-cell" />
              </View>
            )
          ) : null}
          <Label text={t.history} />
          <View style={styles.history}>
            {data.history.length ? (
              data.history.map((h, i) => {
                const e = h.entry;
                const what =
                  e.kind === "mark"
                    ? e.status === null
                      ? t.taken
                      : t.marked(describeDraft(e.status === "late" ? { kind: "late", minutes: e.minutes } : e.status === "worked_off" ? { kind: "worked_off", choice: e.choice ?? "note" } : { kind: e.status }, types))
                    : `${c.leaveName(types.find((x) => x.id === e.typeId)?.name ?? c.status.leave)}${e.half ? `, ${c.halfOff[e.half].toLowerCase()}` : ""}, ${spanOf(e.from, e.to)}${e.cancelled ? ` (${t.cancelled})` : ""}`;
                return <Line key={`${h.at}-${i}`} last={i === data.history.length - 1} title={what} lines={2} sub={`${h.by ?? "mskool"}${h.self ? ` ${t.self}` : ""} · ${whenOf(h.at, today)}`} />;
              })
            ) : (
              <Line last title={t.noHistory} />
            )}
          </View>
          <Refusal text={error} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: spacing.md },
  loading: { gap: spacing.md, marginTop: spacing.md },
  tight: { marginTop: -spacing.sm },
  change: { flexDirection: "row", marginTop: spacing.lg },
  history: { borderRadius: radius.lg, backgroundColor: "#F4F5F8", overflow: "hidden" },
});
