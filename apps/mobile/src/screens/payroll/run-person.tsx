import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ScreenFrame } from "../../components/screen-frame";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { Big, CardBox, Hint, Line, Refusal, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { jobLine, usePayScope } from "./data";
import type { PayMonth, SlipDetail, SlipLike } from "./data";
import { ZERO, noteLine, paise, rupees, signedRupees, sum } from "./logic";
import { MoneyHero } from "./parts";
import { runRows } from "./run-logic";
import { DayStrip } from "./run-parts";
import { AdvanceNowSheet, DaysSheet, HoldDraftSheet, LineSheet, SuspendedPaySheet, useAnswer } from "./run-sheets";
import { whyOf } from "./run-words";

const t = c.person;
type Open = "line" | "hold" | "advance" | "days" | "suspended" | null;

/**
 * One person in a draft (frames 32 and 33): what they get, how it is made up
 * line by line, and everything that can still change it. "Next person" walks the list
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
      meta={jobLine(person)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footerVariant="floating"
      footer={go}
    >
      {slip && problem !== "short" && problem !== "mismatch" ? (
        <MoneyHero
          kicker={held !== null ? `${monthOnly(month)} · ${c.status.held}` : data.added ? `${monthOnly(month)} · ${c.run.why.notFinal}` : c.run.draft(monthOnly(month))}
          value={rupees(slip.net)}
          sub={held === null && !data.added ? whyOf(row, data.usual.find((u) => u.staffId === staffId)?.raisedOn) : null}
          testID="person-hero"
        />
      ) : null}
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
      {stop ? <Strip tone={problem === "short" || problem === "mismatch" ? "critical" : "caution"} icon="warning" title={problem === "mismatch" ? `${c.run.why.mismatch}.` : undefined} text={stop} /> : null}
      {person.leftOn ? <Strip tone="neutral" icon="leave" text={t.leftOn(dayShort(person.leftOn))} /> : null}
      {draft.unmarked.length ? <Strip tone="caution" icon="warning" text={t.notMarked(draft.unmarked.length)} /> : null}

      {detail && slip ? (
        <>
          <Section title={c.run.earned} right={rupees(sum(detail.earnings.map((l) => l.amount)))}>
            <CardBox>
              {detail.earnings.map((l, i) => {
                const line = oneTime(l.label, paise(l.amount));
                return <Line key={i} last={i === detail.earnings.length - 1} title={l.label} lines={2} sub={l.note} right={<LineEnd amount={signedRupees(l.amount)} cut={paise(l.amount) < ZERO}>{line ? removable(line.id, l.label) : null}</LineEnd>} />;
              })}
            </CardBox>
          </Section>
          {detail.deductions.length ? (
            <Section title={c.run.off} right={rupees(sum(detail.deductions.map((l) => l.amount)))}>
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
          <Days
            slip={slip}
            detail={detail}
            edit={mine && typedDays ? <SmallButton title={t.change} accessibilityLabel={`${t.change}, ${draft.rate ? c.typeDays.worked : c.typeDays.unpaid}`} onPress={() => setOpen("days")} testID="type-days" /> : null}
            onRegister={detail.strip ? () => router.push({ pathname: "/staff-days/person", params: { staffId, month } }) : undefined}
          />
        </>
      ) : null}
      <Refusal text={error ?? release.error} />
      {isLocked(person) && can.manage ? <Hint>{c.slip.own}</Hint> : null}

      <CardBox style={styles.links}>
        {mine && slip ? <Line title={t.oneTime} sub={t.oneTimeSub} onPress={() => setOpen("line")} testID="add-line" /> : null}
        {mine && slip && person.suspended && problem !== "suspended" ? <Line title={t.suspendedPay} onPress={() => setOpen("suspended")} testID="suspended" /> : null}
        {mine && held === null && !data.added ? <Line title={t.hold} sub={c.draftHold.sub} onPress={() => setOpen("hold")} testID="person-hold" /> : null}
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

/** The days behind the pay: one row, and each day in its own square where attendance has them. */
export function Days({ slip, detail, edit, onRegister }: { slip: SlipLike; detail: SlipDetail; edit?: React.ReactNode; onRegister?: () => void }) {
  const daily = slip.payKind === "daily";
  const facts = noteLine([
    !daily && detail.worked !== null ? c.run.why.typedDays(detail.worked) : null,
    daily && detail.unpaid ? c.run.why.unpaid(detail.unpaid) : null,
    detail.paidLeave ? t.paidLeave(detail.paidLeave) : null,
    detail.late ? t.late(detail.late) : null,
  ]);
  return (
    <CardBox style={styles.days}>
      <Line
        last={!detail.strip && !onRegister}
        title={daily ? c.typeDays.worked : c.typeDays.unpaid}
        lines={2}
        sub={facts}
        right={
          <View style={styles.daysEnd}>
            <ThemedText variant="bodyStrong" color={!daily && detail.unpaid ? colors.tone.critical.fg : undefined}>
              {c.days(daily ? slip.days : detail.unpaid)}
            </ThemedText>
            {edit}
          </View>
        }
      />
      {detail.strip ? (
        <View style={styles.strip}>
          <DayStrip strip={detail.strip} />
        </View>
      ) : null}
      {onRegister ? <Line last title={t.attendance} onPress={onRegister} testID="see-attendance" /> : null}
    </CardBox>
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
  pad: { padding: spacing.lg, marginTop: spacing.md },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  days: { marginTop: spacing.xl },
  daysEnd: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  strip: { padding: spacing.md },
  end: { alignItems: "flex-end", gap: spacing.xs },
  amount: { fontVariant: ["tabular-nums"] },
  links: { marginTop: spacing.xl },
});
