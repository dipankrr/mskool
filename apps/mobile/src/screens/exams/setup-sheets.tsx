import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { DateField } from "../../components/date-field";
import { FormSheet } from "../../components/form-sheet";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { TimeField } from "../../components/time-field";
import { ErrorCard } from "../../components/error-card";
import { examCopy } from "../../lib/exam-copy";
import { MARKING_PRESETS, layDates } from "../../lib/exam-setup";
import type { DateRhythm, MarkingPreset } from "../../lib/exam-setup";
import { dayTile } from "../../lib/exam-view";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";

import { pal } from "./palette";
const c = examCopy.tools;

// ---------------------------------------------------------------------------
// Fill dates
// ---------------------------------------------------------------------------

/**
 * Fill dates: a first day, a start time, a rhythm and an order, and every
 * paper of the class gets its day. The dates are shown beside each subject as
 * the choices change, so nothing is a surprise. With the switch on, the other
 * classes get the same days for the same subjects and their extra subjects go
 * on after.
 */
export function FillDatesSheet({
  className,
  subjects,
  otherClasses,
  initialFrom,
  onFill,
  onClose,
}: {
  className: string;
  subjects: { id: string; name: string }[];
  otherClasses: number;
  initialFrom: string | null;
  onFill: (args: { order: string[]; from: string; startTime: string; rhythm: DateRhythm; allClasses: boolean }) => void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState<string | null>(initialFrom);
  const [startTime, setStartTime] = useState("09:00");
  const [rhythm, setRhythm] = useState<DateRhythm>("everyDay");
  const [order, setOrder] = useState(subjects.map((subject) => subject.id));
  const [allClasses, setAllClasses] = useState(otherClasses > 0);

  const dates = from ? layDates(order.length, from, rhythm) : [];
  const nameOf = (id: string) => subjects.find((subject) => subject.id === id)?.name ?? "";
  const move = (index: number, by: -1 | 1) =>
    setOrder((current) => {
      const next = [...current];
      const to = index + by;
      if (to < 0 || to >= next.length) return current;
      [next[index], next[to]] = [next[to]!, next[index]!];
      return next;
    });

  return (
    <FormSheet
      title={c.fillTitle(className)}
      onClose={onClose}
      testIDPrefix="fill-dates"
      footer={
        <CapsuleButton
          title={c.fillCta(order.length)}
          disabled={!from}
          onPress={() => from && onFill({ order, from, startTime, rhythm, allClasses })}
          testID="fill-dates-apply"
          style={styles.cta}
        />
      }
    >
      <ThemedText variant="meta" color={colors.muted}>
        {c.fillBody}
      </ThemedText>
      <View style={styles.pair}>
        <View style={styles.grow}>
          <DateField label={c.from} value={from} onChange={setFrom} testID="fill-dates-from" />
        </View>
        <View style={styles.grow}>
          <TimeField label={c.startsAt} value={startTime} onChange={setStartTime} testID="fill-dates-time" />
        </View>
      </View>
      <View style={[styles.chips, styles.chipsGap]}>
        {(
          [
            ["everyDay", c.everyDay],
            ["everyOtherDay", c.everyOtherDay],
            ["skipSaturdays", c.skipSaturdays],
          ] as const
        ).map(([value, label]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: rhythm === value }}
            onPress={() => setRhythm(value)}
            style={[styles.mini, rhythm === value ? styles.miniOn : null]}
            testID={`fill-dates-${value}`}
          >
            <ThemedText variant="meta" color={rhythm === value ? pal.act.fg : colors.ink}>
              {label}
            </ThemedText>
          </Pressable>
        ))}
      </View>
      <View style={styles.order}>
        {order.map((id, index) => {
          const tile = dayTile(dates[index]);
          return (
            <View key={id} style={[styles.orderRow, index === 0 ? null : styles.rule]} testID={`fill-dates-row-${index}`}>
              <ThemedText variant="caption" color={colors.muted} style={styles.n}>
                {index + 1}
              </ThemedText>
              <ThemedText variant="bodyStrong" style={styles.grow} numberOfLines={1}>
                {nameOf(id)}
              </ThemedText>
              <ThemedText variant="meta" color={pal.date.fg}>
                {tile ? `${tile.weekday} ${tile.day} ${tile.month}` : "—"}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={c.moveUp(nameOf(id))}
                disabled={index === 0}
                onPress={() => move(index, -1)}
                hitSlop={6}
                style={styles.arrow}
              >
                <AppIcon name="chevronUp" size={16} color={index === 0 ? colors.hairline : colors.muted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={c.moveDown(nameOf(id))}
                disabled={index === order.length - 1}
                onPress={() => move(index, 1)}
                hitSlop={6}
                style={styles.arrow}
              >
                <AppIcon name="chevronDown" size={16} color={index === order.length - 1 ? colors.hairline : colors.muted} />
              </Pressable>
            </View>
          );
        })}
      </View>
      {otherClasses > 0 ? (
        <SwitchRow
          label={c.sameForOthers}
          help={c.sameForOthersHelp}
          value={allClasses}
          onChange={setAllClasses}
          testID="fill-dates-all"
        />
      ) : null}
    </FormSheet>
  );
}

// ---------------------------------------------------------------------------
// Copy from an earlier exam
// ---------------------------------------------------------------------------

export type CopySource = { id: string; name: string; meta: string; papers: number };

/**
 * Copy sheet: pick an exam, pick the first paper's day, copy. Clearing the
 * day copies without dates. Copies how the exam is set up, never marks.
 */
export function CopySheet({
  sources,
  loading,
  failed,
  busy,
  error,
  onCopy,
  onClose,
}: {
  sources: CopySource[];
  loading: boolean;
  /** A list of exams that didn't load. */
  failed: { error: unknown; refetch: () => unknown } | null;
  busy: boolean;
  error: string | null;
  onCopy: (sourceId: string, firstDate: string | null) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(sources[0]?.id ?? null);
  const [first, setFirst] = useState<string | null>(null);
  const source = sources.find((row) => row.id === picked) ?? sources[0] ?? null;
  return (
    <FormSheet
      title={c.copyTitle}
      onClose={onClose}
      testIDPrefix="copy-sheet"
      footer={
        <CapsuleButton
          title={source ? c.copyCta(source.papers) : c.copyTitle}
          disabled={!source || busy}
          loading={busy}
          onPress={() => source && onCopy(source.id, first)}
          testID="copy-sheet-apply"
          style={styles.cta}
        />
      }
    >
      <ThemedText variant="meta" color={colors.muted}>
        {c.copyBody}
      </ThemedText>
      {loading ? (
        <ThemedText variant="meta" color={colors.muted}>
          {c.copyLoading}
        </ThemedText>
      ) : failed ? (
        <ErrorCard flat cause={failed.error} onRetry={() => void failed.refetch()} testID="copy-sheet-error" />
      ) : sources.length === 0 ? (
        <ThemedText variant="meta" color={colors.muted} testID="copy-sheet-none">
          {c.copyNone}
        </ThemedText>
      ) : (
        <View style={styles.options}>
          {sources.map((row, index) => {
            const on = row.id === source?.id;
            return (
              <Pressable
                key={row.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${row.name}, ${row.meta}`}
                onPress={() => setPicked(row.id)}
                style={[styles.option, index === 0 ? null : styles.rule]}
                testID={`copy-sheet-source-${row.id}`}
              >
                <View style={[styles.radio, on ? styles.radioOn : null]}>{on ? <View style={styles.radioDot} /> : null}</View>
                <View style={styles.grow}>
                  <ThemedText variant="bodyStrong">{row.name}</ThemedText>
                  <ThemedText variant="meta" color={colors.muted}>
                    {row.meta}
                  </ThemedText>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
      <DateField label={c.firstOn} value={first} onChange={setFirst} help={c.firstOnHelp} testID="copy-sheet-first" />
      {first ? (
        <Pressable accessibilityRole="button" onPress={() => setFirst(null)} style={styles.clear} testID="copy-sheet-clear">
          <ThemedText variant="caption" color={pal.act.fg}>
            {c.clearDate}
          </ThemedText>
        </Pressable>
      ) : null}
      {error ? (
        <ThemedText variant="meta" color={colors.tone.critical.fg} testID="copy-sheet-error">
          {error}
        </ThemedText>
      ) : null}
    </FormSheet>
  );
}

// ---------------------------------------------------------------------------
// Mark all subjects / Same as this class
// ---------------------------------------------------------------------------

export function MarkAllSheet({
  className,
  count,
  otherClasses,
  onApply,
  onClose,
}: {
  className: string;
  count: number;
  otherClasses: number;
  onApply: (preset: MarkingPreset, allClasses: boolean) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string>(MARKING_PRESETS[0]!.key);
  const [allClasses, setAllClasses] = useState(false);
  const preset = MARKING_PRESETS.find((row) => row.key === picked) ?? MARKING_PRESETS[0]!;
  return (
    <FormSheet
      title={c.markAllTitle}
      onClose={onClose}
      testIDPrefix="mark-all"
      footer={
        <CapsuleButton
          title={c.markAllCta(allClasses ? null : className, count)}
          onPress={() => onApply(preset, allClasses)}
          testID="mark-all-apply"
          style={styles.cta}
        />
      }
    >
      <ThemedText variant="meta" color={colors.muted}>
        {c.markAllBody}
      </ThemedText>
      <PresetList value={picked} onChange={setPicked} />
      {otherClasses > 0 ? (
        <SwitchRow label={c.everyClass} value={allClasses} onChange={setAllClasses} testID="mark-all-every-class" />
      ) : null}
    </FormSheet>
  );
}

/** The marking presets as radio cards, each with a bar showing its split. */
export function PresetList({ value, onChange, other }: { value: string; onChange: (key: string) => void; other?: boolean }) {
  const rows = [
    ...MARKING_PRESETS.map((preset) => ({
      key: preset.key,
      label: preset.label,
      meta: preset.key === "theory80internal20" ? c.presetCommon : c.presetPass,
      split: preset.parts.map((part) => Number(part.maxMarks)),
    })),
    ...(other ? [{ key: "other", label: c.presetOther, meta: c.presetOtherMeta, split: [] as number[] }] : []),
  ];
  return (
    <View style={styles.presets}>
      {rows.map((row) => {
        const on = row.key === value;
        return (
          <Pressable
            key={row.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${row.label}, ${row.meta}`}
            onPress={() => onChange(row.key)}
            style={[styles.preset, on ? styles.presetOn : null]}
            testID={`preset-${row.key}`}
          >
            <View style={[styles.radio, on ? styles.radioOn : null]}>{on ? <View style={styles.radioDot} /> : null}</View>
            <View style={styles.grow}>
              <ThemedText variant="bodyStrong">{row.label}</ThemedText>
              <ThemedText variant="meta" color={colors.muted}>
                {row.meta}
              </ThemedText>
              {row.split.length > 0 ? (
                <View style={styles.split}>
                  {row.split.map((n, index) => (
                    <View key={index} style={[styles.splitPart, { flex: n, opacity: index === 0 ? 1 : 0.45 }]} />
                  ))}
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SameAsSheet({
  className,
  others,
  onApply,
  onClose,
}: {
  className: string;
  others: { id: string; name: string }[];
  onApply: (classIds: string[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(others.map((row) => row.id));
  return (
    <FormSheet
      title={c.sameAsTitle(className)}
      onClose={onClose}
      testIDPrefix="same-as"
      footer={
        <CapsuleButton
          title={c.sameAsCta(picked.length)}
          disabled={picked.length === 0}
          onPress={() => onApply(picked)}
          testID="same-as-apply"
          style={styles.cta}
        />
      }
    >
      <ThemedText variant="meta" color={colors.muted}>
        {c.sameAsBody(className)}
      </ThemedText>
      {others.map((row) => (
        <SwitchRow
          key={row.id}
          label={row.name}
          value={picked.includes(row.id)}
          onChange={(on) => setPicked((current) => (on ? [...current, row.id] : current.filter((id) => id !== row.id)))}
          testID={`same-as-${row.id}`}
        />
      ))}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  grow: {
    flex: 1,
  },
  cta: {
    alignSelf: "stretch",
  },
  pair: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  chipsGap: {
    marginVertical: spacing.sm,
  },
  mini: {
    paddingHorizontal: spacing.md,
    minHeight: 38,
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.field,
  },
  miniOn: {
    backgroundColor: pal.act.bg,
    borderColor: pal.act.fg,
  },
  order: {
    borderRadius: radius.md,
    backgroundColor: colors.field,
    paddingHorizontal: spacing.md,
  },
  orderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
  },
  rule: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  n: {
    width: 16,
  },
  arrow: {
    width: 28,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  options: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: spacing.md,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.chevron,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: {
    borderColor: pal.act.fg,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: pal.act.fg,
  },
  clear: {
    alignSelf: "flex-start",
    paddingVertical: spacing.xs,
  },
  presets: {
    gap: spacing.sm,
  },
  preset: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.hairline,
  },
  presetOn: {
    borderColor: pal.act.fg,
    backgroundColor: pal.act.bg,
  },
  split: {
    flexDirection: "row",
    gap: 3,
    height: 6,
    marginTop: spacing.sm,
  },
  splitPart: {
    borderRadius: 3,
    backgroundColor: pal.act.solid,
  },
});
