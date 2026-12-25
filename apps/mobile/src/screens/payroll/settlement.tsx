import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, firstName, usePull } from "../staff-days/data";
import { Big, CardBox, Face, Hint, Line, Refusal, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { dueTarget, groupOf, jobLine, monthAndYear, payable, slipTarget, useDocument, usePayScope } from "./data";
import { ZERO, paise, rupees, signedRupees } from "./logic";
import { MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { PaySheet } from "./sheets";

const t = c.settlement;

/** Everything between the school and someone who left, on one page (D7). */
export function SettlementScreen() {
  return <PayrollReady title={t.title}>{(info) => <Settlement info={info} />}</PayrollReady>;
}

function Settlement({ info }: { info: PayReady }) {
  const { scope, can, isLocked } = usePayScope();
  const { staffId } = useLocalSearchParams<{ staffId: string }>();
  const page = trpc.payroll.settlement.useQuery({ ...scope, staffId });
  const pull = usePull(page.refetch);
  const utils = trpc.useUtils();
  const doc = useDocument();
  const [paying, setPaying] = useState(false);
  const s = page.data;
  if (!s)
    return (
      <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
        {page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={460} />}
      </ScreenFrame>
    );
  const { person, slip } = s;
  const total = paise(s.total);
  const detail = slip?.detail;
  const lines = !slip ? [] : detail ? [...detail.earnings.map((l) => ({ ...l, amount: paise(l.amount) })), ...detail.deductions.map((l) => ({ ...l, amount: -paise(l.amount) }))] : [];
  const targets = [...s.dues.filter(payable).map((d) => dueTarget(d, person.name)), ...(s.slipId && slip && payable(slip) ? [slipTarget({ ...slip, id: s.slipId }, person.name)] : [])];
  const load = () => utils.payroll.print.settlement.fetch({ ...scope, staffId }, { staleTime: 0 });

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footer={can.pay && !isLocked(person) && targets.length ? <Big title={c.slip.pay} icon="check" onPress={() => setPaying(true)} testID="settlement-pay" /> : undefined}
    >
      <CardBox style={styles.head}>
        <View style={styles.row}>
          <Face name={person.name} group={groupOf(person)} size={46} />
          <View style={styles.grow}>
            <ThemedText variant="name">{person.name}</ThemedText>
            <ThemedText variant="meta">{person.leftOn ? t.leftOn(`${dayShort(person.leftOn)} ${person.leftOn.slice(0, 4)}`) : jobLine(person)}</ThemedText>
          </View>
        </View>
        <View style={styles.total}>
          <ThemedText variant="meta" style={styles.grow}>
            {total < ZERO ? t.toSchool : t.toPay}
          </ThemedText>
          <ThemedText variant="numeric" color={total < ZERO ? colors.tone.caution.fg : colors.ink} testID="settlement-total">
            {rupees(total < ZERO ? -total : total)}
          </ThemedText>
        </View>
      </CardBox>
      {!s.finalised && slip ? <Strip tone="caution" icon="info" text={t.canChange(monthOnly(s.month))} /> : null}

      {s.changed.map((x) => (
        <Strip key={x.month} tone="caution" icon="info" text={t.changed(monthOnly(x.month), rupees(paise(x.amount) < ZERO ? -paise(x.amount) : paise(x.amount)), paise(x.amount) < ZERO)} />
      ))}

      <Section title={t.lastMonth(monthAndYear(s.month))}>
        {slip ? (
          <CardBox>
            {lines.map((l, i) => (
              <Line key={i} title={l.label} lines={2} sub={l.note} right={<MoneyEnd amount={signedRupees(l.amount)} amountTone={l.amount < ZERO ? colors.tone.critical.fg : undefined} />} />
            ))}
            <Line last={paise(slip.paid) === ZERO} title={t.lastPay} right={<MoneyEnd amount={rupees(slip.net)} />} />
            {paise(slip.paid) > ZERO ? <Line last title={t.alreadyPaid} right={<MoneyEnd amount={signedRupees(-paise(slip.paid))} />} /> : null}
          </CardBox>
        ) : (
          <Hint>{t.noLastPay}</Hint>
        )}
      </Section>
      <Section title={t.stillDue}>
        <CardBox>
          {s.waiting.map((l, i) => (
            <Line key={l.id} last={!s.dues.length && i === s.waiting.length - 1} title={l.label} lines={2} sub={l.note} right={<MoneyEnd amount={signedRupees(paise(l.amount))} amountTone={paise(l.amount) < ZERO ? colors.tone.critical.fg : undefined} />} />
          ))}
          {s.dues.length || s.waiting.length ? (
            s.dues.map((d, i) => <Line key={d.id} last={i === s.dues.length - 1} title={d.month ? monthAndYear(d.month) : c.pay.old} sub={paise(d.paid) > ZERO ? t.lessPaid(rupees(d.amount), rupees(d.paid)) : d.held ? c.status.held : d.note} right={<MoneyEnd amount={rupees(d.left)} />} />)
          ) : (
            <Line last title={t.nothing} />
          )}
        </CardBox>
      </Section>
      {paise(s.advanceOwed) > ZERO ? (
        <Section title={t.owed}>
          <CardBox>
            <Line last title={t.advance} right={<MoneyEnd amount={signedRupees(-paise(s.advanceOwed))} amountTone={colors.tone.critical.fg} />} />
          </CardBox>
        </Section>
      ) : null}
      {s.paysUnusedLeave || !detail ? null : <Hint>{t.noLeave}</Hint>}

      <View style={styles.acts}>
        <SmallButton title={c.slip.share} icon="share" disabled={doc.busy !== null} onPress={() => void doc.run("share", load, `${firstName(person.name)}, ${t.title}`)} testID="settlement-share" />
        <SmallButton title={c.slip.print} icon="print" disabled={doc.busy !== null} onPress={() => void doc.run("print", load, "")} testID="settlement-print" />
      </View>
      <Refusal text={doc.error} />
      {paying ? <PaySheet person={person} targets={targets} today={info.today} onClose={() => setPaying(false)} /> : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  head: { padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  total: { flexDirection: "row", alignItems: "center", paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: "rgba(16, 24, 40, 0.08)" },
  acts: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
});
