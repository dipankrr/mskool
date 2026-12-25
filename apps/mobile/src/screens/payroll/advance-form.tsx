import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { dayName, useSave } from "../staff-days/data";
import { Big, DateBox, Field, Refusal } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, usePayScope } from "./data";
import type { PayPerson, SalaryRow } from "./data";
import { ZERO, paise, rupees } from "./logic";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { Amount } from "./sheets";
import { TakeBack } from "./take-back";
import { WhoBox } from "./who-box";

const t = c.advances;

/** Money given ahead of pay (frame 39). */
export function AdvanceFormScreen() {
  return <PayrollReady title={t.give}>{(info) => <Loader info={info} />}</PayrollReady>;
}

function Loader({ info }: { info: PayReady }) {
  const { scope, can, isLocked } = usePayScope();
  const page = trpc.payroll.salaries.useQuery(scope);
  if (page.data && can.manage) return <Form info={info} people={page.data.people.filter((p) => !p.leftOn && !isLocked(p))} salaries={page.data.current} />;
  return (
    <ScreenFrame title={t.give} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
      {!can.manage ? <EmptyState icon="lock" title={c.denied} message={c.deniedSub} /> : page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={320} />}
    </ScreenFrame>
  );
}

function Form({ info, people, salaries }: { info: PayReady; people: readonly PayPerson[]; salaries: readonly SalaryRow[] }) {
  const { scope } = usePayScope();
  const params = useLocalSearchParams<{ staffId?: string }>();
  const give = trpc.payroll.advance.give.useMutation();
  const { pending, error, save } = useSave(() => router.back());
  const [id] = useState(() => newId());
  const [staffId, setStaffId] = useState<string | null>(params.staffId ?? null);
  const [amount, setAmount] = useState("");
  const [givenOn, setGivenOn] = useState(info.today);
  const [monthly, setMonthly] = useState("");
  const [start, setStart] = useState(info.nextMonth.month);
  const [reason, setReason] = useState("");
  const owed = paise(amount);
  const each = paise(monthly);
  const salary = staffId ? byId(salaries).get(staffId) : undefined;
  return (
    <ScreenFrame
      title={t.give}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={
        <Big
          title={t.save}
          loading={pending}
          disabled={!staffId || owed <= ZERO || each <= ZERO || each > owed}
          onPress={() => void save(() => give.mutateAsync({ ...scope, id, staffId: staffId!, amount, givenOn, monthly, takeBackFrom: start, reason: reason.trim() || undefined }))}
          testID="advance-save"
        />
      }
    >
      <WhoBox people={people} staffId={staffId} onPick={setStaffId} sub={salary && salary.payKind !== "none" ? `${rupees(salary.amount)} ${salary.payKind === "daily" ? c.salaries.aDay : c.salaries.aMonth}` : null} />
      <Amount
        label={t.amount}
        value={amount}
        onChange={(v) => {
          setAmount(v);
          // The choices follow the amount, so an old one must not stay picked.
          setMonthly("");
        }}
        big
        testID="advance-amount"
      />
      <TakeBack key={owed > ZERO ? "on" : "off"} owed={owed} monthly={monthly} setMonthly={setMonthly} start={start} setStart={setStart} nextMonth={info.nextMonth.month} />
      <View style={styles.row}>
        <DateBox label={t.date} value={givenOn} text={dayName(givenOn)} max={info.today} onChange={setGivenOn} testID="advance-date" />
        <Field style={styles.grow} label={t.reason} placeholder={t.reasonPh} value={reason} maxLength={255} onChangeText={setReason} testID="advance-reason" />
      </View>
      <Refusal text={error} />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ grow: { flex: 1 }, row: { flexDirection: "row", gap: 8 } });
