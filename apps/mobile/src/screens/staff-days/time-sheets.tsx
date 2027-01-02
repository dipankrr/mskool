import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { TimeField } from "../../components/time-field";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { GROUPS, useAttScope, useSave } from "./data";
import type { Group, SettingsPage } from "./data";
import { NO_STARTS, WEEK_ORDER, sharedStarts } from "./logic";
import type { Starts } from "./logic";
import { Big, Hint, Option, Refusal, Sheet, SmallButton } from "./ui";

const t = c.times;

/** Seven days, Monday first. A day without a time of its own says what it uses instead. */
function DayTimes({ starts, empty, opensAt, disabled, onChange }: { starts: Starts; empty: string; opensAt?: string; disabled?: boolean; onChange: (next: Starts) => void }) {
  const put = (day: number, at: string | null) => onChange(starts.map((s, i) => (i === day ? at : s)));
  return (
    <>
      {WEEK_ORDER.map((d) => (
        <View key={d} style={styles.day}>
          <View style={styles.grow}>
            <TimeField label={c.weekdays[d]} value={starts[d] ?? null} placeholder={empty} opensAt={opensAt} disabled={disabled} onChange={(at) => put(d, at)} testID={`day-${d}`} />
          </View>
          {starts[d] ? (
            <View style={styles.clear}>
              <SmallButton title={empty} disabled={disabled} onPress={() => put(d, null)} accessibilityLabel={t.backTo(c.weekdays[d], empty)} testID={`day-clear-${d}`} />
            </View>
          ) : null}
        </View>
      ))}
    </>
  );
}

/** One group's weekdays that start at another time. */
export function DaysSheet({ group, checkIn, onClose }: { group: Group; checkIn: SettingsPage["checkIn"]; onClose: () => void }) {
  const { scope } = useAttScope();
  const update = trpc.staffAttendance.settings.updateCheckIn.useMutation();
  const { pending, error, save } = useSave(onClose);
  const saved = checkIn.dayStarts[group];
  const usual = checkIn.startsAt[group];
  const [starts, setStarts] = useState<Starts>(saved);
  // A day typed with the usual time is a usual day: it should follow when the usual time moves.
  const next = starts.map((s) => (s === usual ? null : s));
  const go = () => {
    const [teaching, office] = GROUPS.map((g) => (g === group ? next : [...checkIn.dayStarts[g]])) as [typeof next, typeof next];
    return update.mutateAsync({ ...scope, dayStarts: { teaching, office } });
  };
  return (
    <Sheet
      title={t.otherDays}
      sub={c.groupLong[group]}
      onClose={onClose}
      locked={pending}
      testID="days-sheet"
      footer={<Big title={c.save} loading={pending} disabled={next.every((s, i) => s === saved[i])} onPress={() => void save(go)} testID="days-save" />}
    >
      <DayTimes starts={starts} empty={t.usual} opensAt={usual} disabled={pending} onChange={setStarts} />
      <Refusal text={error} />
    </Sheet>
  );
}

type Way = "every" | "weekday" | "back";

/** One time for everyone ticked (ADR-137). */
export function StartsSheet({ people, onClose, onSaved }: { people: SettingsPage["people"]; onClose: () => void; onSaved: () => void }) {
  const { scope } = useAttScope();
  const setThem = trpc.staffAttendance.settings.setStarts.useMutation();
  const { pending, error, save } = useSave(onSaved);
  const shared = sharedStarts(people);
  const same = shared?.every((s) => s === shared[0]) ? (shared[0] ?? null) : null;
  const [way, setWay] = useState<Way>(shared && !same ? "weekday" : "every");
  const [every, setEvery] = useState<string | null>(same);
  const [week, setWeek] = useState<Starts>(shared ?? NO_STARTS);
  const starts = way === "every" ? NO_STARTS.map(() => every) : way === "weekday" ? [...week] : null;
  const blank = starts !== null && !starts.some(Boolean);
  return (
    <Sheet
      title={t.set(people.length)}
      sub={t.who(people.map((p) => p.name))}
      onClose={onClose}
      locked={pending}
      testID="starts-sheet"
      footer={<Big title={c.save} loading={pending} disabled={blank} onPress={() => void save(() => setThem.mutateAsync({ ...scope, staffIds: people.map((p) => p.staffId), starts }))} testID="starts-save" />}
    >
      <Option title={t.every} on={way === "every"} disabled={pending} onPress={() => setWay("every")} testID="way-every" />
      <Option title={t.weekday} on={way === "weekday"} disabled={pending} onPress={() => setWay("weekday")} testID="way-weekday" />
      {people.some((p) => p.starts) ? <Option title={t.back} sub={t.backSub} on={way === "back"} disabled={pending} onPress={() => setWay("back")} testID="way-back" /> : null}
      {way === "every" ? <TimeField label={t.time} value={every} disabled={pending} onChange={setEvery} testID="every-time" /> : null}
      {way === "weekday" ? <DayTimes starts={week} empty={t.school} opensAt={every ?? undefined} disabled={pending} onChange={setWeek} /> : null}
      <Hint>{t.counts}</Hint>
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  day: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  clear: { minHeight: 48, justifyContent: "center" },
});
