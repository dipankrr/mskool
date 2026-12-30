import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { TimeField } from "../../components/time-field";
import { formatClock } from "../../lib/format";
import { spacing } from "../../theme/tokens";
import { ErrorLine, Opt, SaveButton, Say, Sheet, useSave } from "./sheets";

/** Minutes after midnight, as the server keeps them. The same time twice: no night hours. */
export type Night = { from: number; to: number };

const USUAL: Night = { from: 22 * 60, to: 7 * 60 };
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function nightLabel(night: Night): string {
  return night.from === night.to ? "Off" : `${formatClock(clock(night.from))} – ${formatClock(clock(night.to))}`;
}

/** Settings → Notifications → Night hours: when this branch's phones stay quiet (ADR-129). */
export function NightSheet({ night, line, onSave, onClose }: { night: Night; line: string | null; onSave: (next: Night) => Promise<unknown>; onClose: () => void }) {
  const [on, setOn] = useState(night.from !== night.to);
  const [times, setTimes] = useState<Night>(on ? night : USUAL);
  const save = useSave(onClose);
  const next = on ? times : { from: 0, to: 0 };
  const same = on ? night.from === times.from && night.to === times.to : night.from === night.to;
  const bad = on && times.from === times.to;
  return (
    <Sheet
      title="Night hours"
      line={line}
      onClose={onClose}
      testID="sheet-night"
      footer={<SaveButton busy={save.busy} disabled={same || bad} onPress={() => void save.run(() => onSave(next))} testID="sheet-night-save" />}
    >
      <Opt on={on} label="Quiet at night" sub="Phones don't buzz between these times" onPress={() => setOn(true)} testID="sheet-night-on" />
      {on ? (
        <View style={styles.times}>
          <View style={styles.time}>
            <TimeField label="From" value={clock(times.from)} onChange={(v) => setTimes((t) => ({ ...t, from: minutes(v) }))} testID="sheet-night-from" />
          </View>
          <View style={styles.time}>
            <TimeField label="To" value={clock(times.to)} onChange={(v) => setTimes((t) => ({ ...t, to: minutes(v) }))} testID="sheet-night-to" />
          </View>
        </View>
      ) : null}
      <Opt on={!on} label="No night hours" sub="Phones can buzz at any time" onPress={() => setOn(false)} testID="sheet-night-off" />
      <Say>{bad ? "Pick two different times." : "Messages still show in the app straight away. Only the buzz waits until morning."}</Say>
      <ErrorLine error={save.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  times: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm },
  time: { flex: 1 },
});
