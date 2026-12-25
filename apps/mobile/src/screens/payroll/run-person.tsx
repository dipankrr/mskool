import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ScreenFrame } from "../../components/screen-frame";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { Big, CardBox, Figures, Hint, Line, Refusal, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { usePayScope } from "./data";
import type { PayMonth, SlipDetail } from "./data";
import { ZERO, paise, rupees, signedRupees, sum } from "./logic";
import { Foot, MoneyEnd } from "./parts";
import { runRows } from "./run-logic";
import { DayStrip } from "./run-parts";
import { AdvanceNowSheet, DaysSheet, HoldDraftSheet, LineSheet, SuspendedPaySheet, useAnswer } from "./run-sheets";

const t = c.person;
type Open = "line" | "hold" | "advance" | "days" | "suspended" | null;

/**
 * One person in a draft (frames 32 and 33): how the pay is made up, line by
 * line, and everything that can still change it. "Next person" walks the list
 * in the order the month shows it, so a whole draft is checked without going back.
 */
export function RunPerson({ data, staffId, pull }: { data: PayMonth; staffId: string; pull: { refreshing: boolean; onRefresh: () => void } }) {
  const { scope, can, isLocked } = usePayScope();
  const [open, setOpen] = useState<Open>(null);
  const removeLine = trpc.payroll.draft.removeLine.useMutation();
  const finalise = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, error, save } = useSave();
  const release = useAnswer();
  const rows = runRows(data);
  const at = rows.findIndex((r) => r.staffId === staffId);
  const row = rows[at];
  if (!row?.draft) return null;
  const { person, slip, draft, held } = row;
  const { month } = data;
  const mine = can.manage && !isLocked(person);
  const next = rows.slice(at + 1).find((r) => r.draft);
  const detail = slip?.detail ?? null;
  const problem = draft.problem;
  const close = () => setOpen(null);
  const typedDays = data.draft?.unpaidFrom === "typed" || draft.typedDays !== null;
  const earlier = data.earlier.find((e) => e.staffId === staffId);
  const stop = problem === "no_salary" ? t.noSalary : problem === "needs_days" ? t.needsDays : problem === "suspended" ? t.suspended : problem === "short" ? `${c.run.why.short}: ${c.run.shortSub(rupees(draft.short ?? "0"))}.` : problem === "mismatch" ? c.run.mismatchSub(rupees(slip?.net ?? "0"), draft.second ? rupees(draft.second) : "?") : null;
  const toSalary = () => router.push({ pathname: "/payroll/salary-form", params: { staffId, month } });

  const go =
    mine && problem === "no_salary" ? (
      <Big title={t.setSalary} onPress={toSalary} testID="person-go" />
    ) : mine && problem === "needs_days" ? (
      <Big title={t.typeDays} onPress={() => setOpen("days")} testID="person-go" />
    ) : mine && problem === "suspended" ? (
      <Big title={t.decide} onPress={() => setOpen("suspended")} testID="person-go" />
    ) : data.added && slip && !problem && can.pay && !isLocked(person) ? (
      <Big title={t.finalise} icon="lock" loading={pending} onPress={() => void save(() => finalise.mutateAsync({ ...scope, staffId, month }))} testID="person-go" />
    ) : (
      <Big title={next ? t.next : t.done} tone="plain" onPress={() => (next ? router.setParams({ staffId: next.staffId }) : router.back())} testID="person-next" />
    );

  // An advance someone owes always has its line, at ₹0 when this month skips it.
  // Draft lines carry ids, slip lines don't: the same words and amount are the same line.
  const oneTime = (label: string, amount: bigint) => (mine ? draft.lines.find((l) => l.label === label && paise(l.amount) === amount) : undefined);
  const removable = (id: string, label: string) => (
    <SmallButton title={t.remove} accessibilityLabel={`${t.remove} ${label}`} disabled={pending} onPress={() => void save(() => removeLine.mutateAsync({ ...scope, lineId: id }))} testID="remove-line" />
  );

  return (
    <ScreenFrame
      key={staffId}
      title={person.name}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={mine && held === null && !data.added ? { label: t.hold, onPress: () => setOpen("hold"), testID: "person-hold" } : undefined}
      {...pull}
      footer={slip && problem !== "short" && problem !== "mismatch" ? <Foot label={t.toPay} amount={rupees(slip.net)}>{go}</Foot> : go}
    >
      {held !== null ? (
        <CardBox style={styles.pad}>
          <ThemedText variant="bodyStrong">{c.slip.held(held)}</ThemedText>
          {mine && !data.added ? (
            <View style={styles.acts}>
              <SmallButton title={t.release} disabled={release.pending} onPress={() => release.answer(staffId, month, { heldReason: null })} testID="person-release" />
            </View>
          ) : null}
        </CardBox>
      ) : null}
      {stop ? <Strip tone={problem === "short" || problem === "mismatch" ? "critical" : "caution"} icon="warning" text={stop} /> : null}
      {person.leftOn ? <Strip tone="neutral" icon="leave" text={t.leftOn(dayShort(person.leftOn))} /> : null}
      {draft.unmarked.length ? <Strip tone="caution" icon="warning" text={t.notMarked(draft.unmarked.length)} /> : null}

      {detail ? <Month detail={detail} onRegister={detail.strip ? () => router.push({ pathname: "/staff-days/person", params: { staffId, month } }) : undefined} /> : null}

      {detail && slip ? (
        <>
          <Section title={monthOnly(month)}>
            <CardBox>
              {detail.earnings.map((l, i) => {
                const line = oneTime(l.label, paise(l.amount));
                return <Line key={i} title={l.label} lines={2} sub={l.note} right={<LineEnd amount={signedRupees(l.amount)} cut={paise(l.amount) < ZERO}>{line ? removable(line.id, l.label) : null}</LineEnd>} />;
              })}
              <Line last title={c.run.earned} right={<MoneyEnd amount={rupees(sum(detail.earnings.map((l) => l.amount)))} />} />
            </CardBox>
            {mine ? (
              <View style={styles.acts}>
                <SmallButton tone="good" icon="add" title={t.oneTime} onPress={() => setOpen("line")} testID="add-line" />
                {typedDays ? <SmallButton title={draft.rate ? t.typeDays : t.typeUnpaid} icon="edit" onPress={() => setOpen("days")} testID="type-days" /> : null}
                {person.suspended && problem !== "suspended" ? <SmallButton title={t.suspendedPay} onPress={() => setOpen("suspended")} testID="suspended" /> : null}
              </View>
            ) : null}
          </Section>
          {detail.deductions.length ? (
            <Section title={c.run.off}>
              <CardBox>
                {detail.deductions.map((l, i) => {
                  const advance = l.label === c.slip.advance;
                  const line = advance ? undefined : oneTime(l.label, -paise(l.amount));
                  return (
                    <Line
                      key={i}
                      last={i === detail.deductions.length - 1}
                      title={l.label}
                      lines={2}
                      sub={l.note}
                      right={
                        <LineEnd amount={signedRupees(-paise(l.amount))} cut={paise(l.amount) > ZERO}>
                          {advance && mine ? <SmallButton title={t.change} accessibilityLabel={`${t.change}, ${l.label}`} onPress={() => setOpen("advance")} testID="change-advance" /> : line ? removable(line.id, l.label) : null}
                        </LineEnd>
                      }
                    />
                  );
                })}
              </CardBox>
            </Section>
          ) : null}
        </>
      ) : null}
      <Refusal text={error ?? release.error} />
      {isLocked(person) && can.manage ? <Hint>{c.slip.own}</Hint> : null}

      <CardBox style={styles.links}>
        {person.leftOn ? <Line title={t.settle} onPress={() => router.push({ pathname: "/payroll/settlement", params: { staffId } })} testID="open-settlement" /> : null}
        {earlier ? <Line title={t.earlier(rupees(earlier.left))} lines={2} onPress={() => router.push("/payroll/due")} testID="open-earlier" /> : null}
        <Line last title={c.slip.ledger} onPress={() => router.push({ pathname: "/payroll/person-ledger", params: { staffId } })} testID="person-ledger" />
      </CardBox>

      {open === "line" ? <LineSheet person={person} month={month} onClose={close} /> : null}
      {open === "hold" ? <HoldDraftSheet person={person} month={month} onClose={close} /> : null}
      {open === "advance" ? <AdvanceNowSheet draft={draft} person={person} month={month} onClose={close} /> : null}
      {open === "days" ? <DaysSheet draft={draft} person={person} month={month} onClose={close} /> : null}
      {open === "suspended" ? <SuspendedPaySheet draft={draft} person={person} month={month} onClose={close} /> : null}
    </ScreenFrame>
  );
}

/** The days behind the pay, with each day in its own square. */
export function Month({ detail, onRegister }: { detail: SlipDetail; onRegister?: () => void }) {
  const half = (n: number) => (Number.isInteger(n) ? String(n) : `${Math.trunc(n) || ""}½`);
  const figures = [
    ...(detail.worked === null ? [] : [{ key: "worked", value: half(detail.worked), label: t.worked }]),
    ...(detail.paidLeave === null ? [] : [{ key: "leave", value: half(detail.paidLeave), label: t.paidLeave }]),
    { key: "unpaid", value: half(detail.unpaid), label: t.unpaid, tone: detail.unpaid ? colors.tone.critical.fg : undefined },
  ];
  return (
    <>
      <Figures style={styles.figures} items={figures} />
      {detail.strip ? (
        <CardBox style={styles.days}>
          <DayStrip strip={detail.strip} />
          {detail.late || onRegister ? (
            <View style={styles.daysFoot}>
              <ThemedText variant="meta" style={styles.grow}>
                {detail.late ? t.late(detail.late) : ""}
              </ThemedText>
              {onRegister ? <SmallButton title={t.attendance} onPress={onRegister} testID="see-attendance" /> : null}
            </View>
          ) : null}
        </CardBox>
      ) : null}
    </>
  );
}

function LineEnd({ amount, cut, children }: { amount: string; cut?: boolean; children?: React.ReactNode }) {
  return (
    <View style={styles.end}>
      <ThemedText variant="bodyStrong" color={cut ? colors.tone.critical.fg : undefined} style={styles.amount}>
        {amount}
      </ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  pad: { padding: spacing.lg, marginBottom: spacing.sm },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  figures: { marginTop: spacing.sm },
  days: { padding: spacing.lg, marginTop: spacing.md, gap: spacing.md },
  daysFoot: { flexDirection: "row", alignItems: "center" },
  end: { alignItems: "flex-end", gap: spacing.xs },
  amount: { fontVariant: ["tabular-nums"] },
  links: { marginTop: spacing.xl },
});
