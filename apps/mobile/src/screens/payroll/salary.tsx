import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, usePull } from "../staff-days/data";
import { Big, CardBox, Face, Figures, Hint, Line, Section, SmallButton, Strip } from "../staff-days/ui";
import { AdvanceProgress, AdvanceSheet, advanceLine, givenLine } from "./advance-sheet";
import { payrollCopy as c } from "./copy";
import { dueTarget, groupOf, jobLine, monthAndYear, payable, slipTarget, usePayScope } from "./data";
import type { PayAdvance, PersonPage } from "./data";
import { openPersonLedger } from "./ledger";
import { ZERO, monthsOfYear, noteLine, paise, rupees, sum } from "./logic";
import { openSlip, statusOf } from "./month";
import { MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { PaySheet } from "./sheets";

const t = c.salary;

/** One person: their salary and its history, every month, and what is open between them and the school (frame 55). */
export function SalaryScreen() {
  return <PayrollReady title={c.salaries.title}>{(info) => <Loader info={info} />}</PayrollReady>;
}

function Loader({ info }: { info: PayReady }) {
  const { scope } = usePayScope();
  const { staffId } = useLocalSearchParams<{ staffId: string }>();
  const page = trpc.payroll.person.useQuery({ ...scope, staffId });
  const pull = usePull(page.refetch);
  if (page.data) return <Salary info={info} page={page.data} {...pull} />;
  return (
    <ScreenFrame title={c.salaries.title} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
      {page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={420} />}
    </ScreenFrame>
  );
}

function Salary({ info, page, refreshing, onRefresh }: { info: PayReady; page: PersonPage; refreshing: boolean; onRefresh: () => void }) {
  const { can, isLocked } = usePayScope();
  const [pay, setPay] = useState(false);
  const [advance, setAdvance] = useState<PayAdvance | null>(null);
  const { person, salaries, usual, slips, dues, advances } = page;
  const now = salaries.find((s) => s.effectiveFrom <= info.today) ?? null;
  const months = new Set(monthsOfYear(Number(info.today.slice(0, 4)) - (Number(info.today.slice(5, 7)) < 4 ? 1 : 0)));
  // Everything that can be paid now: the earlier months and the newest one, oldest first.
  const latest = slips.filter((s) => s.month === info.latestMonth && payable(s) && !dues.some((d) => d.id === s.id));
  const targets = [...dues.filter((d) => !d.held).map((d) => dueTarget(d, person.name)), ...latest.map((s) => slipTarget(s, person.name))];
  const owed = sum(advances.map((a) => a.owed));
  const due = sum([...dues.map((d) => d.left), ...latest.map((s) => s.left)]);
  const canEdit = can.manage && !isLocked(person);
  const quiet = (amount: bigint) => (amount > ZERO ? undefined : colors.muted);
  const year = sum(slips.filter((s) => months.has(s.month)).map((s) => s.net));
  const form = () => router.push({ pathname: "/payroll/salary-form", params: { staffId: person.staffId } });

  return (
    <ScreenFrame
      title={person.name}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      onRefresh={onRefresh}
      refreshing={refreshing}
      footerVariant="floating"
      footer={can.pay && targets.length > 0 && (person.leftOn || targets.length > 1) ? <Big title={t.settle(rupees(sum(targets.map((x) => x.left))))} onPress={() => setPay(true)} testID="settle" /> : undefined}
    >
      <CardBox style={styles.now}>
        <View style={styles.row}>
          <Face name={person.name} group={groupOf(person)} size={46} />
          <View style={styles.grow}>
            {now && now.payKind !== "none" ? (
              <ThemedText variant="numeric">
                {rupees(now.amount)}
                <ThemedText variant="body" color={colors.muted}>
                  {` ${now.payKind === "daily" ? c.salaries.aDay : c.salaries.aMonth}`}
                </ThemedText>
              </ThemedText>
            ) : (
              <ThemedText variant="name">{now ? c.salaries.notPaid : c.salaries.none}</ThemedText>
            )}
            <ThemedText variant="meta">{jobLine(person)}</ThemedText>
          </View>
        </View>
        {now && usual !== null && paise(usual) !== paise(now.amount) ? <Hint>{`${t.usual} ${rupees(usual)}, ${t.usualSub}`}</Hint> : null}
        {canEdit ? (
          <View style={styles.acts}>
            <SmallButton tone="good" icon="edit" title={salaries.length ? t.raise : t.set} onPress={form} testID="change-salary" />
            {person.leftOn ? null : <SmallButton title={t.giveAdvance} onPress={() => router.push({ pathname: "/payroll/advance-form", params: { staffId: person.staffId } })} testID="give-advance" />}
          </View>
        ) : null}
      </CardBox>
      {isLocked(person) && can.manage ? <Hint>{c.slip.own}</Hint> : null}
      {person.leftOn ? <Strip tone="neutral" icon="leave" text={t.leftNote(dayShort(person.leftOn))} /> : null}
      {person.leftOn && (info.settings.way === "full" || slips.some((s) => s.detail)) ? (
        <CardBox style={styles.gap}>
          <Line last title={c.settlement.open} onPress={() => router.push({ pathname: "/payroll/settlement", params: { staffId: person.staffId } })} testID="salary-settlement" />
        </CardBox>
      ) : null}
      <Figures
        style={styles.gap}
        items={[
          { key: "due", value: rupees(due), label: t.due, tone: due > ZERO ? colors.tone.caution.fg : colors.muted },
          { key: "advance", value: rupees(owed), label: t.advance, tone: quiet(owed) },
          { key: "year", value: rupees(year), label: t.thisYear, tone: quiet(year) },
        ]}
      />

      {advances.length ? (
        <Section title={t.advances}>
          <CardBox>
            {advances.map((a, i) => {
              const open = paise(a.owed) > ZERO;
              return (
                <Line
                  key={a.id}
                  last={i === advances.length - 1}
                  title={givenLine(a)}
                  lines={2}
                  sub={open ? null : advanceLine(a)}
                  below={open ? <AdvanceProgress advance={a} nextMonth={person.leftOn ? null : info.nextMonth.month} /> : undefined}
                  right={<MoneyEnd amount={rupees(open ? a.owed : a.amount)} word={open ? t.stillOwed : null} />}
                  onPress={() => setAdvance(a)}
                  testID="person-advance"
                />
              );
            })}
          </CardBox>
        </Section>
      ) : null}

      <Section title={t.months}>
        {slips.length ? (
          <CardBox>
            {slips.map((s, i) => {
              const status = statusOf(s);
              return <Line key={s.id} last={i === slips.length - 1} title={monthAndYear(s.month)} sub={s.changeReason ?? (s.payKind === "daily" ? c.days(s.days) : null)} right={<MoneyEnd amount={rupees(s.net)} word={status.word} tone={status.tone} />} onPress={() => openSlip(s.staffId, s.month)} testID={`month-${s.month}`} />;
            })}
          </CardBox>
        ) : (
          <Hint>{t.noMonths}</Hint>
        )}
      </Section>

      {salaries.length ? (
        <Section title={t.history}>
          <CardBox>
            {salaries.map((s, i) => (
              <Line
                key={s.id}
                last={i === salaries.length - 1}
                title={s.payKind === "none" ? c.salaries.notPaid : `${rupees(s.amount)} ${s.payKind === "daily" ? c.salaries.aDay : c.salaries.aMonth}`}
                sub={noteLine([c.salaries.since(`${dayShort(s.effectiveFrom)} ${s.effectiveFrom.slice(0, 4)}`), s.note, s.by ? c.slip.by(s.by) : null])}
                right={s.effectiveFrom > info.today ? <ThemedText variant="caption" color={colors.accentDeep}>{t.starts}</ThemedText> : null}
              />
            ))}
          </CardBox>
        </Section>
      ) : null}
      <CardBox style={styles.gapTop}>
        <Line last title={c.slip.ledger} onPress={() => openPersonLedger(person.staffId)} testID="open-person-ledger" />
      </CardBox>

      {pay ? <PaySheet person={person} targets={targets} today={info.today} onClose={() => setPay(false)} /> : null}
      {advance ? <AdvanceSheet advance={advance} person={person} today={info.today} nextMonth={info.nextMonth.month} onClose={() => setAdvance(null)} /> : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  now: { padding: spacing.lg },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  gap: { marginTop: spacing.md },
  gapTop: { marginTop: spacing.xl },
});
