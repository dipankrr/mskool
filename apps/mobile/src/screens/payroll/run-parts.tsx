import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { CardBox, Face, Line, Refusal, Section, SmallButton, Tag, Tile, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { groupOf, jobLine, sameNames, usePayScope } from "./data";
import type { DraftPerson, PayDraft, PayMonth, PayPerson, PaySlip } from "./data";
import { ZERO, paise, rupees, shiftMonth } from "./logic";
import { monthCopy as m } from "./month-copy";
import { Amount, MoneyEnd } from "./parts";
import type { SumRow } from "./parts";
import type { RunState } from "./run-logic";
import { notes, whoNotes } from "./run-words";

const t = c.run;

/** `ask` opens their page with that question already up. */
export const openPerson = (staffId: string, month: string, ask?: "days" | "suspended") => router.push({ pathname: "/payroll/slip", params: { staffId, month, ...(ask ? { ask } : {}) } });
export const openDay = (date: string) => router.push({ pathname: "/staff-days", params: { date } });

/** Under the title of a page about one person: their job, or that they left, and their code. */
export const titleNote = (person: PayPerson) => notes([jobLine(person), person.employeeCode]);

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

/** The month before a draft, to say what changed. Nothing until it is loaded, or where there was none. */
export function useMonthBefore(data: PayMonth): PayMonth | undefined {
  const { scope } = usePayScope();
  const month = shiftMonth(data.month, -1);
  const has = !data.added && data.months.includes(month);
  const page = trpc.payroll.month.useQuery({ ...scope, month }, { enabled: has });
  return has && page.data?.month === month && page.data.added ? page.data : undefined;
}

/** One person in a list. What is under the name is never cut short: it holds amounts. */
export function PersonLine({ person, under, tone, right, button, onPress, last, testID }: { person: PayPerson; under?: string | null; tone?: string; right?: ReactNode; button?: ReactNode; onPress?: () => void; last?: boolean; testID?: string }) {
  const line = (
    <Line
      last={button ? true : last}
      leading={<Face name={person.name} group={groupOf(person)} />}
      title={person.name}
      lines={2}
      below={
        under ? (
          <ThemedText variant="meta" color={tone}>
            {under}
          </ThemedText>
        ) : null
      }
      right={button ? null : right}
      onPress={onPress}
      testID={testID}
    />
  );
  // A button can't sit inside another one, so it stands beside the row.
  return button ? (
    <Beside last={last} button={button}>
      {line}
    </Beside>
  ) : (
    line
  );
}

function Beside({ last, button, children }: { last?: boolean; button: ReactNode; children: ReactNode }) {
  return (
    <View style={[styles.beside, last ? null : styles.ruled]}>
      <View style={styles.grow}>{children}</View>
      {button}
    </View>
  );
}

/** Salary due from before, beside a month's sums and never inside them. An older month's own unpaid pay is part of it, so there it isn't said. */
export function earlierRow(data: PayMonth): SumRow[] {
  if (paise(data.earlierDue) <= ZERO || (data.added && !data.isLatest)) return [];
  return [{ key: "earlier", label: m.earlier, value: rupees(data.earlierDue), tone: "due", onPress: () => router.push("/payroll/due"), testID: "month-earlier" }];
}

/** A month being paid: what is left, how many people are done, and the sums it comes from. */
export function PayingTop({ data, net, paid, done, of, finished, sums = [], out = [], children }: { data: PayMonth; net: bigint; paid: bigint; done: number; of: number; finished: boolean; sums?: readonly SumRow[]; out?: readonly SumRow[]; children?: ReactNode }) {
  return (
    <View style={styles.gap}>
      <Amount
        tone={finished ? "done" : undefined}
        label={finished ? monthOnly(data.month) : m.leftToPay}
        value={finished ? c.home.allPaid : rupees(net - paid)}
        sub={finished ? c.home.allPaidSub(rupees(net), of) : of ? m.peoplePaid(done, of) : null}
        strip={finished ? null : { done, of }}
        share={finished || !of ? null : done / of}
        rows={[...sums, { key: "total", label: m.totalPay, value: rupees(net) }, { key: "paid", label: m.paidSoFar, value: rupees(paid) }, ...earlierRow(data), ...out]}
        testID="month-hero"
      >
        {children}
      </Amount>
    </View>
  );
}

/** Someone still to be paid: how much, and the button that marks it. */
export function ToPayLine({ slip, extra, twin, onPay, ...line }: { person: PayPerson; slip: Pick<PaySlip, "left" | "paid">; extra?: string | null; twin: boolean; onPay?: () => void; onPress: () => void; last: boolean }) {
  const { person } = line;
  const part = paise(slip.paid) > ZERO;
  return (
    <PersonLine
      {...line}
      under={notes([part ? c.slip.part(rupees(slip.paid), rupees(slip.left)) : onPay ? rupees(slip.left) : null, extra, ...whoNotes(person, twin)])}
      tone={part ? colors.tone.caution.fg : undefined}
      button={onPay ? <SmallButton tone="good" title={c.due.payOne} onPress={onPay} accessibilityLabel={`${c.due.payOne} ${person.name}`} testID={`pay-${person.employeeCode}`} /> : undefined}
      right={<MoneyEnd amount={rupees(slip.left)} />}
      testID={`person-${person.employeeCode}`}
    />
  );
}

/** One line of a sum, with where it comes from under it and what can be done about it. */
export function PayRow({ label, note, under, value, strong, tone, valueTone, action }: { label: string; note?: string | null; under?: string | null; value: string; strong?: boolean; tone?: string; valueTone?: string; action?: ReactNode }) {
  return (
    <View style={styles.payRow}>
      <View style={styles.grow}>
        <ThemedText variant={strong ? "bodyStrong" : "body"} color={tone ?? (strong ? colors.ink : colors.muted)}>
          {label}
          {note ? <ThemedText variant="meta">{`  ${note}`}</ThemedText> : null}
        </ThemedText>
        {under ? <ThemedText variant="meta">{under}</ThemedText> : null}
      </View>
      <View style={styles.payEnd}>
        <ThemedText variant="bodyStrong" color={valueTone ?? tone} style={styles.amount}>
          {value}
        </ThemedText>
        {action}
      </View>
    </View>
  );
}
export const PayRule = () => <View style={styles.payRule} />;

const problemWords = (p: DraftPerson & { problem: NonNullable<DraftPerson["problem"]> }) =>
  p.problem === "short" ? m.fix.short(rupees(p.short ?? "0")) : p.problem === "mismatch" ? t.mismatchSub(rupees(p.slip?.net ?? "0"), p.second ? rupees(p.second) : "?") : m.fix[p.problem];
const DAYS_SHOWN = 2;

/** Only what stops the month from being finalised, each with the button that fixes it. */
export function FixList({ draft, people }: { draft: PayDraft; people: ReadonlyMap<string, PayPerson> }) {
  const { scope, can, isLocked } = usePayScope();
  const count = trpc.payroll.draft.countUnmarked.useMutation();
  const { pending, error, save } = useSave();
  const [allDays, setAllDays] = useState(false);
  const days = draft.countUnmarked ? [] : draft.unmarked;
  // Half a month nobody marked is one job, not fifteen rows above everything else.
  const shown = allDays || days.length <= DAYS_SHOWN + 1 ? days : days.slice(0, DAYS_SHOWN);
  // Someone on hold is left out, so their problem can wait too.
  const stuck = draft.people
    .flatMap((p) => {
      const person = people.get(p.staffId);
      return p.problem && !p.heldReason && person ? [{ ...p, problem: p.problem, person }] : [];
    })
    .sort((a, b) => a.person.name.localeCompare(b.person.name));
  const twins = sameNames(people.values());
  const set = (on: boolean) => void save(() => count.mutateAsync({ ...scope, month: draft.month, on }));
  const counted = draft.countUnmarked && draft.unmarked.length > 0;
  if (!days.length && !stuck.length && !counted) return null;
  const last = shown.length + stuck.length + (shown.length < days.length ? 1 : 0) - 1;
  const fix = (p: (typeof stuck)[number]) =>
    p.problem === "no_salary" ? router.push({ pathname: "/payroll/salary-form", params: { staffId: p.staffId, month: draft.month } }) : openPerson(p.staffId, draft.month, p.problem === "needs_days" ? "days" : p.problem === "suspended" ? "suspended" : undefined);

  return (
    <>
      {days.length || stuck.length ? (
        <Section title={m.fix.title} right={t.fixLeft(days.length + stuck.length)}>
          <CardBox>
            {stuck.map((p, i) => {
              const { person } = p;
              const go = m.fix.go[p.problem];
              return (
                <PersonLine
                  key={p.staffId}
                  last={i === last}
                  person={person}
                  under={notes([problemWords(p), twins.has(p.staffId) && person.employeeCode])}
                  tone={p.problem === "short" || p.problem === "mismatch" ? colors.tone.critical.fg : undefined}
                  button={can.manage && !isLocked(person) ? <SmallButton tone="good" title={go} accessibilityLabel={`${go}, ${person.name}`} onPress={() => fix(p)} testID={`fix-go-${person.employeeCode}`} /> : undefined}
                  onPress={() => openPerson(p.staffId, draft.month)}
                  testID={`fix-${person.employeeCode}`}
                />
              );
            })}
            {shown.map((d, i) => (
              <Beside key={d.date} last={stuck.length + i === last} button={<SmallButton tone="good" title={m.fix.day} accessibilityLabel={`${m.fix.day} ${dayShort(d.date)}`} onPress={() => openDay(d.date)} testID={`fix-day-go-${d.date}`} />}>
                <Line last leading={<Tile icon="warning" hue={colors.tone.caution} />} title={t.unmarked(dayShort(d.date))} lines={2} sub={t.unmarkedSub(d.staffIds.length)} right={null} onPress={() => openDay(d.date)} testID={`fix-day-${d.date}`} />
              </Beside>
            ))}
            {shown.length < days.length ? <Line last leading={<Tile icon="calendar" hue={colors.tone.caution} />} title={t.moreDays(days.length - shown.length)} lines={2} onPress={() => setAllDays(true)} testID="fix-more-days" /> : null}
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
  payRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, paddingVertical: 6 },
  payEnd: { alignItems: "flex-end", gap: spacing.xs },
  payRule: { height: 1, marginVertical: spacing.sm, backgroundColor: colors.hairline },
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
