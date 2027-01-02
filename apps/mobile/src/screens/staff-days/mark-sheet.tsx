import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";

import { ThemedText } from "../../components/themed-text";
import { formatClock } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { dayName, jobOf } from "./data";
import type { DayPerson, LeaveType } from "./data";
import { MARKS, firstType, isMarked, leftNote, pickable, sameDraft } from "./logic";
import type { Draft, MarkKind } from "./logic";
import { Big, Face, Hint, Label, Option, Pills, Refusal, Sheet } from "./ui";

const t = c.mark;
const LOOK: Record<MarkKind, { letter: string; tone: { fg: string; bg: string } }> = {
  present: { letter: "P", tone: colors.tone.positive },
  on_duty: { letter: "D", tone: colors.tone.positive },
  late: { letter: "L", tone: colors.tone.caution },
  half: { letter: "½", tone: colors.tone.caution },
  absent: { letter: "A", tone: colors.tone.critical },
  leave: { letter: "OL", tone: colors.tone.neutral },
};
const MINUTES = [10, 20, 30, 60];

/** The six tiles, used here and when correcting an old day. */
export function MarkTiles({ value, only = MARKS, disabled, onPick }: { value: string | null; only?: readonly MarkKind[]; disabled?: boolean; onPick: (kind: MarkKind) => void }) {
  return (
    <View style={styles.tiles} accessibilityRole="radiogroup">
      {only.map((kind) => {
        const on = value === kind;
        const look = LOOK[kind];
        return (
          <Pressable
            key={kind}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: Boolean(disabled) }}
            disabled={disabled}
            onPress={() => {
              void Haptics.selectionAsync();
              onPick(kind);
            }}
            style={({ pressed }) => [styles.tile, on ? styles.tileOn : null, pressed || disabled ? styles.dim : null]}
            testID={`mark-${kind}`}
          >
            <View style={[styles.letter, { backgroundColor: look.tone.bg }]}>
              <ThemedText variant="caption" color={look.tone.fg} allowFontScaling={false}>
                {look.letter}
              </ThemedText>
            </View>
            <ThemedText variant="bodyStrong" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.grow}>
              {c.status[kind]}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * One person, one day. Present, On duty and Absent answer at once; the other
 * three ask one more thing first (A5, A6).
 */
export function MarkSheet({
  person,
  date,
  draft,
  types,
  saving,
  saveNow,
  error,
  onSet,
  onClose,
}: {
  person: DayPerson;
  date: string;
  draft: Draft;
  types: readonly LeaveType[];
  /** Check-in days save each person at once; a marking day collects them. */
  saveNow?: boolean;
  saving?: boolean;
  error?: string | null;
  onSet: (mark: Draft) => void;
  onClose: () => void;
}) {
  const [mark, setMark] = useState<Draft>(draft);
  const leave = mark?.kind === "leave" || mark?.kind === "half" ? mark : null;
  const choices = leave ? pickable(types, person.left, leave.kind === "half", leave.typeId) : [];

  const pick = (kind: MarkKind) => {
    if (kind === "present" || kind === "absent" || kind === "on_duty") {
      setMark({ kind });
      onSet({ kind });
      return;
    }
    if (kind === "late") return setMark((was) => (was?.kind === "late" ? was : { kind: "late", minutes: null }));
    const typeId = leave?.typeId ?? firstType(types, person.left, kind === "half");
    // Maternity and the like can't be half a day, so a half day starts with a type that can.
    const fits = typeId && pickable(types, person.left, kind === "half").some((x) => x.id === typeId) ? typeId : firstType(types, person.left, kind === "half");
    setMark(kind === "leave" ? { kind, typeId: fits ?? "" } : { kind, typeId: fits ?? "", half: leave?.kind === "half" ? leave.half : "second" });
  };
  const blank = Boolean(leave && !leave.typeId);
  const asks = mark?.kind === "late" || leave !== null;

  return (
    <Sheet
      title={person.name}
      sub={`${jobOf(person)} · ${dayName(date)}`}
      leading={<Face name={person.name} group={person.group} size={46} />}
      onClose={onClose}
      locked={saving}
      testID="mark-sheet"
      footer={
        <>
          {asks ? <Big title={saveNow ? c.save : c.done} onPress={() => onSet(mark)} disabled={blank} loading={saving} testID="mark-done" /> : null}
          {isMarked(person.state) && !asks ? <Big title={t.clear} tone="plain" onPress={() => onSet(null)} disabled={saving || sameDraft(draft, null)} testID="mark-clear" /> : null}
        </>
      }
    >
      <MarkTiles value={mark?.kind ?? null} disabled={saving} onPick={pick} />
      {mark?.kind === "late" ? (
        <>
          <Label text={t.late} right={t.optional} />
          <Pills
            onWhite
            label={t.late}
            options={[...new Set([...MINUTES, ...(mark.minutes ? [mark.minutes] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: t.minutes(n) }))}
            value={mark.minutes ? String(mark.minutes) : null}
            onChange={(n) => setMark({ kind: "late", minutes: mark.minutes === Number(n) ? null : Number(n) })}
            testIDPrefix="late"
          />
          <Hint>{[person.checkIn?.due ? t.wasDue(formatClock(person.checkIn.due.at)) : null, t.lateNote].filter(Boolean).join(" ")}</Hint>
        </>
      ) : null}
      {leave?.kind === "half" ? (
        <>
          <Label text={t.which} />
          <Pills
            onWhite
            label={t.which}
            options={(["first", "second"] as const).map((h) => ({ value: h, label: c.half[h] }))}
            value={leave.half}
            onChange={(half) => setMark({ ...leave, half })}
            testIDPrefix="half"
          />
        </>
      ) : null}
      {leave ? (
        <>
          <Label text={leave.kind === "half" ? t.halfIs : t.kind} />
          {choices.length ? (
            <View style={styles.options}>
              {choices.map((type) => {
                const note = leftNote(type, person.left);
                return (
                  <Option
                    key={type.id}
                    title={type.name}
                    aside={note.text}
                    asideTone={note.bad ? colors.tone.critical.fg : undefined}
                    on={leave.typeId === type.id}
                    onPress={() => setMark({ ...leave, typeId: type.id })}
                    testID={`type-${type.name}`}
                  />
                );
              })}
            </View>
          ) : (
            <Hint>{t.noTypes}</Hint>
          )}
        </>
      ) : null}
      {!asks ? <Hint>{person.isMe ? t.you : t.duty}</Hint> : null}
      <Refusal text={error ?? null} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.6 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.lg },
  tile: {
    flexBasis: "46%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 54,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: "rgba(16, 24, 40, 0.12)",
    backgroundColor: colors.surface,
  },
  tileOn: { borderColor: colors.ink },
  letter: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  options: { marginTop: -spacing.sm },
});
