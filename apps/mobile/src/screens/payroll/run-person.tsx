import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ScreenFrame } from "../../components/screen-frame";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { Big, CardBox, Hint, Line, Refusal, SmallButton, StepBar, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { usePayScope } from "./data";
import type { PayMonth, SlipDetail, SlipLike } from "./data";
import { ZERO, noteLine, paise, rupees, signedRupees, sum } from "./logic";
import { monthCopy } from "./month-copy";
import { Amount } from "./parts";
import { draftGroups, runRows, usualOf } from "./run-logic";
import { DayStrip, PayRow, PayRule, titleNote, useMonthBefore } from "./run-parts";
import { AdvanceNowSheet, DaysSheet, HoldDraftSheet, LineSheet, SuspendedPaySheet, useAnswer } from "./run-sheets";

const t = c.person;
const m = monthCopy.person;
type Open = "line" | "hold" | "advance" | "days" | "suspended" | null;

/**
 * One person in a draft (frames 32 and 33): what they get, how it is made up
 * line by line, and everything that can still change it. The arrows and "Next person" walk
 * the list in the order the month shows it, so a whole draft is checked without going back.
 */
export function RunPerson({ data, staffId, ask, pull }: { data: PayMonth; staffId: string; ask?: string; pull: { refreshing: boolean; onRefresh: () => void } }) {
  const { scope, can, isLocked } = usePayScope();
  const before = useMonthBefore(data);
  const [open, setOpen] = useState<Open>(() => {
    // The month's own button leads here with its question already up, for whoever may answer it.
    const found = data.draft?.people.find((p) => p.staffId === staffId);
    const allowed = can.manage && !isLocked(data.people.find((p) => p.staffId === staffId));
    return allowed && ((ask === "days" && found?.problem === "needs_days") || (ask === "suspended" && found?.problem === "suspended")) ? ask : null;
  });
  const removeLine = trpc.payroll.draft.removeLine.useMutation();
  const finalise = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, error, save } = useSave();
  const release = useAnswer();
  const usual = usualOf(data, before);
  const groups = draftGroups(runRows(data).filter((r) => r.draft), usual);
  const rows = data.added ? [...groups.held, ...groups.fix, ...groups.different, ...groups.same] : [...groups.fix, ...groups.different, ...groups.same, ...groups.held];
  const at = rows.findIndex((r) => r.staffId === staffId);
  const row = rows[at];
  if (!row?.draft) return null;
  const { person, slip, draft, held } = row;
  const { month } = data;
  const mine = can.manage && !isLocked(person);
  const [previous, next] = [rows[at - 1], rows[at + 1]];
  const goTo = (r: typeof next) => (r ? () => router.setParams({ staffId: r.staffId }) : null);
  const { raisedOn = null, was = null } = usual.get(staffId) ?? {};
  const detail = slip?.detail ?? null;
  const problem = draft.problem;
  const untrusted = problem === "short" || problem === "mismatch";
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
      <Big title={next ? t.next : t.done} tone="plain" onPress={goTo(next) ?? (() => router.back())} testID="person-next" />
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
      meta={titleNote(person)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footerVariant="floating"
      footer={go}
    >
      {rows.length > 1 ? <StepBar label={m.place(at + 1, rows.length)} previous={m.before} next={m.after} onPrevious={goTo(previous)} onNext={goTo(next)} /> : null}
      {slip && !untrusted ? (
        <View style={styles.top}>
          <Amount
            label={held !== null ? `${monthOnly(month)} · ${c.status.held}` : data.added ? `${monthOnly(month)} · ${c.run.why.notFinal}` : m.gets(monthOnly(month))}
            value={rupees(slip.net)}
            sub={raisedOn || was ? noteLine([monthCopy.newSalary(raisedOn && dayShort(raisedOn), was && rupees(was))]) : null}
            testID="person-hero"
          />
        </View>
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
          <CardBox style={styles.sum}>
            {detail.earnings.map((l, i) => {
              const line = oneTime(l.label, paise(l.amount));
              return <PayRow key={i} label={l.label} under={l.note} value={signedRupees(l.amount)} valueTone={paise(l.amount) < ZERO ? colors.tone.critical.fg : undefined} action={line ? removable(line.id, l.label) : null} />;
            })}
            {detail.earnings.length > 1 || detail.deductions.length ? <PayRow strong label={c.run.earned} value={rupees(sum(detail.earnings.map((l) => l.amount)))} /> : null}
            {detail.deductions.length ? <PayRule /> : null}
            {detail.deductions.map((l, i) => {
              const advance = l.label === c.slip.advance;
              const line = advance ? undefined : oneTime(l.label, -paise(l.amount));
              return (
                <PayRow
                  key={i}
                  label={l.label}
                  under={l.note}
                  value={signedRupees(-paise(l.amount))}
                  action={advance && mine ? <SmallButton title={t.change} accessibilityLabel={`${t.change}, ${l.label}`} onPress={() => setOpen("advance")} testID="change-advance" /> : line ? removable(line.id, l.label) : null}
                />
              );
            })}
            {detail.deductions.length > 1 ? <PayRow strong label={c.run.off} value={signedRupees(-sum(detail.deductions.map((l) => l.amount)))} /> : null}
            {untrusted ? null : (
              <>
                <PayRule />
                <PayRow strong label={m.toPay} value={rupees(slip.net)} />
              </>
            )}
          </CardBox>
          <Days slip={slip} detail={detail} onRegister={detail.strip ? () => router.push({ pathname: "/staff-days/person", params: { staffId, month } }) : undefined} />
        </>
      ) : null}
      <Refusal text={error ?? release.error} />
      {isLocked(person) && can.manage ? <Hint>{c.slip.own}</Hint> : null}

      <CardBox style={styles.links}>
        {mine && typedDays && slip && detail ? (
          <Line
            title={draft.rate ? c.typeDays.worked : c.typeDays.unpaid}
            sub={c.days(draft.rate ? slip.days : detail.unpaid)}
            right={<SmallButton title={t.change} accessibilityLabel={`${t.change}, ${draft.rate ? c.typeDays.worked : c.typeDays.unpaid}`} onPress={() => setOpen("days")} testID="type-days" />}
          />
        ) : null}
        {mine && slip ? <Line title={m.oneTime} sub={m.oneTimeSub} onPress={() => setOpen("line")} testID="add-line" /> : null}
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

/** The days behind the pay in one line, and each day in its own square where attendance has them. */
export function Days({ slip, detail, onRegister }: { slip: SlipLike; detail: SlipDetail; onRegister?: () => void }) {
  const daily = slip.payKind === "daily";
  const worked = daily ? slip.days : detail.worked;
  const facts = noteLine([
    worked !== null ? c.run.why.typedDays(worked) : null,
    detail.paidLeave ? t.paidLeave(detail.paidLeave) : null,
    detail.unpaid ? c.run.why.unpaid(detail.unpaid) : daily ? null : m.noUnpaid,
    detail.late ? t.late(detail.late) : null,
  ]);
  return (
    <CardBox style={styles.days}>
      {facts ? (
        <ThemedText variant="meta" style={styles.facts}>
          {facts}
        </ThemedText>
      ) : null}
      {detail.strip ? (
        <View style={styles.strip}>
          <DayStrip strip={detail.strip} />
        </View>
      ) : null}
      {onRegister ? (
        <View style={styles.register}>
          <Line last title={t.attendance} onPress={onRegister} testID="see-attendance" />
        </View>
      ) : null}
    </CardBox>
  );
}

const styles = StyleSheet.create({
  pad: { padding: spacing.lg, marginTop: spacing.md },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  top: { marginTop: spacing.md },
  sum: { marginTop: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  days: { marginTop: spacing.md },
  facts: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  strip: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  register: { borderTopWidth: 1, borderTopColor: colors.hairline },
  links: { marginTop: spacing.md },
});
