import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayName, useSave } from "../staff-days/data";
import { Big, CardBox, DateBox, Field, Hint, Label, Line, Pills, Refusal, Section, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, payable, sameNames, underName, usePayScope } from "./data";
import type { PayPerson, PaySlip } from "./data";
import { rupees, sum } from "./logic";
import { Foot } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { MODE_OPTIONS, usePayMode } from "./sheets";

const t = c.pay;

/** Everyone paid the same way on the same day, in one go (frame 41). */
export function PayManyScreen() {
  return <PayrollReady title={c.title}>{(info) => <PayMany info={info} />}</PayrollReady>;
}

function PayMany({ info }: { info: PayReady }) {
  const { scope, can } = usePayScope();
  const params = useLocalSearchParams<{ month?: string }>();
  const month = params.month ?? info.latestMonth ?? info.nextMonth.month;
  const page = trpc.payroll.month.useQuery({ ...scope, month });
  const record = trpc.payroll.recordPayments.useMutation();
  const { pending, error, save } = useSave(() => router.back());
  const { mode, setMode, keep } = usePayMode();
  const [batchId] = useState(() => newId());
  const [paidOn, setPaidOn] = useState(info.today);
  const [reference, setReference] = useState("");
  // Everyone starts picked, so what is kept here is who was taken off.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const people = byId(page.data?.people ?? []);
  // Held still while a save finishes, or the paid ones would drop out of the list under the spinner.
  const [sent, setSent] = useState<PaySlip[] | null>(null);
  const slips = sent ?? (page.data?.slips ?? []).filter((s) => payable(s));
  const twins = sameNames(slips.flatMap((s): PayPerson | never[] => people.get(s.staffId) ?? []));
  const picked = slips.filter((s) => !off.has(s.id));
  const toggle = (id: string) =>
    setOff((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <ScreenFrame
      title={t.titleMany(monthOnly(month))}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={
        slips.length && can.pay ? (
          <Foot label={c.people(picked.length)} amount={rupees(sum(picked.map((s) => s.left)))}>
            <Refusal text={error} />
            <Big
              title={picked.length ? t.goMany(picked.length) : t.pick}
              loading={pending}
              disabled={!picked.length}
              onPress={() => {
                setSent(slips);
                void save(async () => {
                  await record.mutateAsync({ ...scope, batchId, paidOn, mode, reference: reference.trim() || undefined, targets: picked.map((s) => ({ kind: "month" as const, id: s.id, amount: s.left })) });
                  keep();
                }).finally(() => setSent(null));
              }}
              testID="pay-many-go"
            />
          </Foot>
        ) : undefined
      }
    >
      {!page.data ? (
        page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={460} />
      ) : !slips.length || !can.pay ? (
        <EmptyState icon="checkCircle" title={t.nothing} />
      ) : (
        <>
          <Hint>{t.sub}</Hint>
          <Label text={t.how} />
          <Pills label={t.how} value={mode} onChange={setMode} options={MODE_OPTIONS} testIDPrefix="mode" />
          <View style={styles.row}>
            <DateBox label={t.date} value={paidOn} text={dayName(paidOn)} max={info.today} onChange={setPaidOn} testID="pay-date" />
            <Field style={styles.grow} label={t.reference} placeholder={c.optional} value={reference} maxLength={100} onChangeText={setReference} testID="pay-reference" />
          </View>
          <Section title={c.people(slips.length)} right={off.size ? t.all : t.clear} onRight={pending ? undefined : () => setOff(off.size ? new Set() : new Set(slips.map((s) => s.id)))}>
            <CardBox>
              {slips.map((s, i) => {
                const person = people.get(s.staffId);
                const on = !off.has(s.id);
                const under = person ? underName(person, twins.has(person.staffId)) : null;
                return (
                  <Pressable key={s.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={[person?.name, under, rupees(s.left)].filter(Boolean).join(", ")} disabled={pending} onPress={() => toggle(s.id)} testID={`pick-${person?.employeeCode}`}>
                    <Line
                      last={i === slips.length - 1}
                      leading={<View style={[styles.box, on ? styles.boxOn : null]}>{on ? <AppIcon name="check" size={17} color={colors.onAccent} /> : null}</View>}
                      title={person?.name ?? ""}
                      sub={under}
                      right={
                        <ThemedText variant="bodyStrong" color={on ? colors.ink : colors.muted}>
                          {rupees(s.left)}
                        </ThemedText>
                      }
                    />
                  </Pressable>
                );
              })}
            </CardBox>
          </Section>
        </>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm },
  box: { width: 28, height: 28, marginHorizontal: 5, borderRadius: 8, borderWidth: 2, borderColor: colors.chevron, alignItems: "center", justifyContent: "center" },
  boxOn: { borderColor: colors.accent, backgroundColor: colors.accent },
});
