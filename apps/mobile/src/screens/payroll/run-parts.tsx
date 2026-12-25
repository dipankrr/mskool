import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { dayShort, firstName, useSave } from "../staff-days/data";
import { CardBox, Line, Refusal, Section, SmallButton, Tag, Tile } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { usePayScope } from "./data";
import type { DraftPerson, PayDraft, PayPerson } from "./data";
import { rupees } from "./logic";
import type { RunState } from "./run-logic";

const t = c.run;

export const openPerson = (staffId: string, month: string) => router.push({ pathname: "/payroll/slip", params: { staffId, month } });
export const openDay = (date: string) => router.push({ pathname: "/staff-days", params: { date } });

/** Where the month is: check, finalise, pay (frames 30 and 40). `at` is the step being worked on. */
export function Steps({ at }: { at: 0 | 1 | 2 | 3 }) {
  const s = t.steps;
  const words = [at > 0 ? s.checked : s.check, at > 1 ? s.finalised : s.finalise, at > 2 ? s.paid : s.pay];
  return (
    <View style={styles.steps} accessible accessibilityLabel={words.join(", ")}>
      {words.map((word, i) => (
        <View key={word} style={styles.step}>
          <View style={styles.track}>
            <View style={[styles.done, i < at ? styles.full : i === at ? styles.half : null]} />
          </View>
          <ThemedText variant="caption" color={i < at ? colors.accentDeep : i === at ? colors.ink : colors.muted} maxFontSizeMultiplier={1.3}>
            {word}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

/** A side matter in one row: how many people and how much, opening in place to its rows. */
export function Fold({ title, sub, amount, children, testID }: { title: string; sub: string; amount: string; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <CardBox style={styles.gap}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${title}, ${sub}, ${amount}`} onPress={() => setOpen(!open)} style={({ pressed }) => [styles.fold, pressed ? styles.pressed : null]} testID={testID}>
        <View style={styles.grow}>
          <ThemedText variant="bodyStrong">{title}</ThemedText>
          <ThemedText variant="meta">{sub}</ThemedText>
        </View>
        <ThemedText variant="bodyStrong" style={styles.amount}>
          {amount}
        </ThemedText>
        <AppIcon name={open ? "chevronUp" : "chevronDown"} size={20} color={colors.chevron} />
      </Pressable>
      {open ? <View style={styles.foldBody}>{children}</View> : null}
    </CardBox>
  );
}

/** A row that opens, with a button of its own beside it: a button can't sit inside another one. */
export function LineWithButton({ button, last, ...line }: Omit<ComponentProps<typeof Line>, "right" | "wash"> & { button: ReactNode }) {
  return (
    <View style={[styles.beside, last ? null : styles.ruled]}>
      <View style={styles.grow}>
        <Line {...line} last right={null} />
      </View>
      {button}
    </View>
  );
}

const PROBLEM: Record<NonNullable<DraftPerson["problem"]>, (name: string, p: DraftPerson) => { title: string; sub: string }> = {
  no_salary: (name) => ({ title: t.noSalary(name), sub: t.noSalarySub }),
  needs_days: (name) => ({ title: t.needsDays(firstName(name)), sub: t.needsDaysSub }),
  suspended: (name) => ({ title: t.suspended(name), sub: t.suspendedSub }),
  short: (name, p) => ({ title: t.short(firstName(name)), sub: t.shortSub(rupees(p.short ?? "0")) }),
  mismatch: (name, p) => ({ title: t.mismatch(firstName(name)), sub: t.mismatchSub(rupees(p.slip?.net ?? "0"), p.second ? rupees(p.second) : "?") }),
};
const DAYS_SHOWN = 2;

/** Only what stops the month from being finalised, each a tap from its fix. */
export function FixList({ draft, people }: { draft: PayDraft; people: ReadonlyMap<string, PayPerson> }) {
  const { scope, can } = usePayScope();
  const count = trpc.payroll.draft.countUnmarked.useMutation();
  const { pending, error, save } = useSave();
  const [allDays, setAllDays] = useState(false);
  const days = draft.countUnmarked ? [] : draft.unmarked;
  // Half a month nobody marked is one job, not fifteen rows above everything else.
  const shown = allDays || days.length <= DAYS_SHOWN + 1 ? days : days.slice(0, DAYS_SHOWN);
  // Someone on hold is left out, so their problem can wait too.
  const stuck = draft.people.filter((p) => p.problem && !p.heldReason);
  const set = (on: boolean) => void save(() => count.mutateAsync({ ...scope, month: draft.month, on }));
  const counted = draft.countUnmarked && draft.unmarked.length > 0;
  if (!days.length && !stuck.length && !counted) return null;
  const last = shown.length + stuck.length + (shown.length < days.length ? 1 : 0) - 1;

  return (
    <>
      {days.length || stuck.length ? (
        <Section title={t.fix} right={t.fixLeft(days.length + stuck.length)}>
          <CardBox>
            {stuck.map((p, i) => {
              const words = PROBLEM[p.problem!](people.get(p.staffId)?.name ?? "", p);
              return <Line key={p.staffId} last={i === last} leading={<Tile icon={p.problem === "needs_days" ? "calendar" : "fees"} hue={p.problem === "short" || p.problem === "mismatch" ? colors.tone.critical : colors.tone.caution} />} title={words.title} lines={2} below={<ThemedText variant="meta">{words.sub}</ThemedText>} onPress={() => openPerson(p.staffId, draft.month)} testID={`fix-${people.get(p.staffId)?.employeeCode}`} />;
            })}
            {shown.map((d, i) => (
              <Line key={d.date} last={stuck.length + i === last} leading={<Tile icon="warning" hue={colors.tone.caution} />} title={t.unmarked(dayShort(d.date))} sub={t.unmarkedSub(d.staffIds.length)} onPress={() => openDay(d.date)} testID={`fix-day-${d.date}`} />
            ))}
            {shown.length < days.length ? <Line last leading={<Tile icon="calendar" hue={colors.tone.caution} />} title={t.moreDays(days.length - shown.length)} onPress={() => setAllDays(true)} testID="fix-more-days" /> : null}
          </CardBox>
          {days.length && can.manage ? (
            <View style={styles.act}>
              <SmallButton title={days.length > 1 ? t.countAll : t.countOne} icon="check" disabled={pending} onPress={() => set(true)} testID="count-worked" />
            </View>
          ) : null}
        </Section>
      ) : null}
      {counted ? (
        <CardBox style={styles.gap}>
          <Line last title={t.counted} lines={2} right={can.manage ? <SmallButton title={t.undo} disabled={pending} onPress={() => set(false)} testID="count-undo" /> : null} />
        </CardBox>
      ) : null}
      <Refusal text={error} />
    </>
  );
}

/** The tag in place of an amount, for someone whose pay can't be worked out. */
export function StateTag({ state }: { state: RunState }) {
  if (state === "no_salary") return <Tag text={t.state.noSalary} hue={colors.tone.caution} />;
  if (state === "needs_days") return <Tag text={t.state.needsDays} hue={colors.tone.caution} />;
  if (state === "suspended") return <Tag text={t.state.suspended} hue={colors.tone.caution} />;
  if (state === "mismatch") return <Tag text={t.state.mismatch} hue={colors.tone.critical} />;
  return <Tag text={t.state.short} hue={colors.tone.critical} />;
}

const LOOK: Record<string, { fg: string; bg: string }> = {
  P: colors.tone.positive,
  D: colors.tone.positive,
  T: colors.tone.caution,
  X: colors.area.students,
  A: colors.tone.critical,
  V: colors.area.homework,
  v: colors.tone.critical,
  H: colors.area.homework,
  h: colors.tone.critical,
  U: { fg: colors.tone.caution.fg, bg: colors.surface },
};
const PLAIN = { fg: colors.muted, bg: "#F1F3F7" };

/** The month in small squares, so an absent day is seen at a glance. */
export function DayStrip({ strip }: { strip: string }) {
  const days = [...strip];
  const said = new Map<string, number[]>();
  days.forEach((code, i) => {
    if (!"PO-FN".includes(code)) said.set(code, [...(said.get(code) ?? []), i + 1]);
  });
  return (
    <View style={styles.strip} accessible accessibilityRole="image" accessibilityLabel={[...said].map(([code, list]) => `${c.strip[code]}: ${list.join(", ")}`).join(". ") || c.run.why.full}>
      {days.map((code, i) => {
        const look = LOOK[code] ?? PLAIN;
        return (
          <View key={i} style={[styles.day, { backgroundColor: look.bg }, code === "U" ? styles.open : null]}>
            <ThemedText style={styles.dayNumber} color={look.fg} allowFontScaling={false}>
              {i + 1}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  amount: { fontVariant: ["tabular-nums"] },
  fold: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 60, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  foldBody: { borderTopWidth: 1, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  beside: { flexDirection: "row", alignItems: "center", paddingRight: spacing.md },
  ruled: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  steps: { flexDirection: "row", gap: 4, marginTop: spacing.lg, marginHorizontal: 4 },
  step: { flex: 1, gap: 6 },
  track: { height: 5, borderRadius: 3, backgroundColor: "#D5DAE2", overflow: "hidden" },
  done: { height: 5, borderRadius: 3, width: 0 },
  full: { width: "100%", backgroundColor: colors.accent },
  half: { width: "50%", backgroundColor: "#E9A23B" },
  act: { flexDirection: "row", marginTop: spacing.sm },
  gap: { marginTop: spacing.md },
  strip: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  day: { width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  open: { borderWidth: 1.5, borderColor: colors.tone.caution.fg },
  dayNumber: { fontSize: 11, lineHeight: 14, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"] },
});
