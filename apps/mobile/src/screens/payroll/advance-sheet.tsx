import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "../../components/themed-text";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayName, dayShort, firstName, useSave } from "../staff-days/data";
import { Bar, Big, DateBox, Face, Hint, Label, Refusal, Sheet, SmallButton, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { groupOf, monthAndYear, usePayScope } from "./data";
import type { PayAdvance, PayPerson } from "./data";
import { ZERO, paise, rupees, sum, toDigits, wire } from "./logic";
import { Amount, ReasonSheet } from "./sheets";
import { TakeBack } from "./take-back";

const t = c.advances;

/** "₹1,000 each month", "All back", or why it was closed. */
export function advanceLine(a: PayAdvance): string {
  if (a.closedReason !== null) return `${t.closed}. ${a.closedReason}`;
  if (paise(a.owed) <= ZERO) return t.allBack;
  return `${t.line(rupees(a.monthly))}, ${t.from(monthOnly(a.takeBackFrom))}`;
}

/** "₹5,000 on 3 Nov", or that it is older than mskool. */
export const givenLine = (a: PayAdvance) => (a.beforeMskool ? t.before : t.given(rupees(a.amount), dayShort(a.givenOn)));

function BackBar({ advance }: { advance: PayAdvance }) {
  return (
    <Bar
      parts={[
        { key: "back", value: Number(sum(advance.returns.map((r) => r.amount)) / 100n), color: colors.accent },
        { key: "left", value: Number(paise(advance.owed) / 100n), color: "#E3E6EC" },
      ]}
    />
  );
}

/** Under an open advance in a list: how much is back, and what the next pay takes. */
export function AdvanceProgress({ advance, nextMonth }: { advance: PayAdvance; /** Null for someone who left: their last pay settles it. */ nextMonth: string | null }) {
  const [owed, monthly] = [paise(advance.owed), paise(advance.monthly)];
  return (
    <View style={styles.progress}>
      <ThemedText variant="meta">{t.back(rupees(sum(advance.returns.map((r) => r.amount))), rupees(advance.amount))}</ThemedText>
      <BackBar advance={advance} />
      {nextMonth ? <ThemedText variant="meta">{t.next(rupees(monthly < owed ? monthly : owed), monthOnly(advance.takeBackFrom > nextMonth ? advance.takeBackFrom : nextMonth))}</ThemedText> : null}
    </View>
  );
}

/** One advance: what came back so far, and the three things that can change about it. */
export function AdvanceSheet({ advance, person, today, nextMonth, onClose }: { advance: PayAdvance; person: PayPerson; today: string; nextMonth: string; onClose: () => void }) {
  const { can, isLocked } = usePayScope();
  const [step, setStep] = useState<"see" | "monthly" | "cash" | "close">("see");
  if (step === "monthly") return <MonthlySheet advance={advance} person={person} nextMonth={nextMonth} onClose={onClose} />;
  if (step === "cash") return <CashSheet advance={advance} person={person} today={today} onClose={onClose} />;
  if (step === "close") return <CloseSheet advance={advance} person={person} onClose={onClose} />;
  const open = paise(advance.owed) > ZERO;
  return (
    <Sheet title={person.name} sub={[givenLine(advance), advance.reason].filter(Boolean).join(". ")} leading={<Face name={person.name} group={groupOf(person)} size={46} />} onClose={onClose} testID="advance-sheet">
      <View style={styles.head}>
        <ThemedText variant="numeric">{open ? t.owed(rupees(advance.owed)) : advance.closedReason !== null ? t.closed : t.allBack}</ThemedText>
        <BackBar advance={advance} />
        <ThemedText variant="meta">{advanceLine(advance)}</ThemedText>
      </View>
      <Label text={t.backs} />
      {advance.returns.length ? (
        advance.returns.map((r) => (
          <View key={r.id} style={styles.back}>
            <ThemedText variant="body" style={styles.grow}>
              {r.month ? c.ledger.monthPay(monthAndYear(r.month)) : `${c.mode.cash}, ${dayShort(r.returnedOn)}`}
            </ThemedText>
            <ThemedText variant="bodyStrong">{rupees(r.amount)}</ThemedText>
          </View>
        ))
      ) : (
        <Hint>{t.noneBack}</Hint>
      )}
      {open && can.manage && !isLocked(person) ? (
        <View style={styles.acts}>
          <SmallButton title={t.change} onPress={() => setStep("monthly")} testID="advance-monthly" />
          <SmallButton title={t.cash} onPress={() => setStep("cash")} testID="advance-cash" />
          <SmallButton title={t.closeIt} onPress={() => setStep("close")} testID="advance-close" />
        </View>
      ) : null}
    </Sheet>
  );
}

function MonthlySheet({ advance, person, nextMonth, onClose }: { advance: PayAdvance; person: PayPerson; nextMonth: string; onClose: () => void }) {
  const { scope } = usePayScope();
  const update = trpc.payroll.advance.update.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [monthly, setMonthly] = useState(toDigits(advance.monthly));
  const [start, setStart] = useState(advance.takeBackFrom);
  const owed = paise(advance.owed);
  const each = paise(monthly);
  return (
    <Sheet
      title={person.name}
      sub={t.owed(rupees(owed))}
      leading={<Face name={person.name} group={groupOf(person)} size={46} />}
      onClose={onClose}
      locked={pending}
      footer={<Big title={c.save} loading={pending} disabled={each <= ZERO} onPress={() => void save(() => update.mutateAsync({ ...scope, advanceId: advance.id, monthly: wire(each > owed ? owed : each), takeBackFrom: start }))} testID="monthly-save" />}
    >
      <TakeBack onWhite owed={owed} monthly={monthly} setMonthly={setMonthly} start={start} setStart={setStart} nextMonth={nextMonth} />
      <Refusal text={error} />
    </Sheet>
  );
}

function CashSheet({ advance, person, today, onClose }: { advance: PayAdvance; person: PayPerson; today: string; onClose: () => void }) {
  const { scope } = usePayScope();
  const back = trpc.payroll.advance.returned.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [id] = useState(() => newId());
  const [amount, setAmount] = useState(toDigits(advance.owed));
  const [on, setOn] = useState(today);
  const value = paise(amount);
  const over = value > paise(advance.owed);
  return (
    <Sheet
      title={t.cashTitle}
      sub={`${person.name}, ${t.owed(rupees(advance.owed))}`}
      onClose={onClose}
      locked={pending}
      footer={<Big title={c.save} loading={pending} disabled={value <= ZERO || over} onPress={() => void save(() => back.mutateAsync({ ...scope, id, advanceId: advance.id, amount, returnedOn: on }))} testID="cash-save" />}
    >
      <Amount label={t.cashAmount} value={amount} onChange={setAmount} big error={over ? t.cashTooMuch(rupees(advance.owed)) : null} testID="cash-amount" />
      <View style={styles.row}>
        <DateBox label={c.pay.date} value={on} text={dayName(on)} min={advance.givenOn} max={today} onChange={setOn} />
      </View>
      <Refusal text={error} />
    </Sheet>
  );
}

function CloseSheet({ advance, person, onClose }: { advance: PayAdvance; person: PayPerson; onClose: () => void }) {
  const { scope } = usePayScope();
  const close = trpc.payroll.advance.close.useMutation();
  const { pending, error, save } = useSave(onClose);
  return (
    <ReasonSheet title={t.closeTitle(firstName(person.name))} sub={t.closeSub(rupees(advance.owed))} placeholder={t.closePh} go={t.closeIt} danger pending={pending} error={error} onClose={onClose} onGo={(reason) => void save(() => close.mutateAsync({ ...scope, advanceId: advance.id, reason }))} />
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  row: { flexDirection: "row" },
  head: { gap: spacing.sm, marginTop: spacing.sm },
  progress: { gap: spacing.xs, marginTop: spacing.xxs },
  back: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.sm, paddingHorizontal: spacing.xs },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.lg },
});
