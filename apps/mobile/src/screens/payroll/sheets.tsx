import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { ThemedText } from "../../components/themed-text";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { dayName, dayShort, useSave } from "../staff-days/data";
import { Big, DateBox, Face, Field, Hint, Label, Pills, Refusal, Sheet, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { groupOf, jobLine, monthAndYear, usePayScope } from "./data";
import type { PayMode, PayPayment, PayPerson, PaySlip, PayWaiting } from "./data";
import { ZERO, digitsOnly, grouped, normalPay, paise, payForDays, readHalves, rupees, shiftMonth, spread, sum, toDigits, wire } from "./logic";
import type { PayTarget } from "./logic";

/**
 * Payroll's questions on the phone. Each sheet owns its save: it asks, says
 * what will happen, and closes once it is done. A refusal keeps it open with
 * everything typed still there.
 */

/** An amount in whole rupees, grouped the Indian way as it is typed. */
export function Amount({ label, right, value, onChange, big, error, help, placeholder, autoFocus, disabled, style, testID }: { label: string; right?: string; value: string; onChange: (digits: string) => void; big?: boolean; error?: string | null; help?: string | null; placeholder?: string; autoFocus?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <Field
      label={label}
      right={right}
      prefix="₹"
      big={big}
      style={style}
      value={grouped(value)}
      onChangeText={(t) => onChange(digitsOnly(t))}
      placeholder={placeholder ?? "0"}
      keyboardType="number-pad"
      error={error}
      help={help}
      autoFocus={autoFocus}
      editable={!disabled}
      testID={testID}
    />
  );
}

const MODES = Object.keys(c.mode) as PayMode[];
const MODE_KEY = "mskool.pay-mode";
/** Most schools pay everyone the same way, so the last choice is the next default. */
export function usePayMode() {
  const [mode, setMode] = useState<PayMode>("bank_transfer");
  useEffect(() => {
    AsyncStorage.getItem(MODE_KEY)
      .then((saved) => {
        if (saved && (MODES as string[]).includes(saved)) setMode(saved as PayMode);
      })
      .catch(() => undefined);
  }, []);
  return { mode, setMode, keep: () => void AsyncStorage.setItem(MODE_KEY, mode).catch(() => undefined) };
}
export const MODE_OPTIONS = MODES.map((m) => ({ value: m, label: c.modeShort[m] }));

/**
 * Pay one person (frames 42 and 51). Targets can span months; a typed amount
 * fills the oldest first, and the sheet shows which month gets what.
 */
export function PaySheet({ person, targets, today, sub, facts, extra, onClose }: { person: PayPerson; targets: readonly PayTarget[]; today: string; sub?: string; facts?: readonly { label: string; note?: string; value: string }[]; extra?: ReactNode; onClose: () => void }) {
  const { scope } = usePayScope();
  const record = trpc.payroll.recordPayments.useMutation();
  const { pending, error, save } = useSave(onClose);
  const { mode, setMode, keep } = usePayMode();
  const [batchId] = useState(() => newId());
  const total = sum(targets.map((t) => t.left));
  const [amount, setAmount] = useState(String(total / 100n));
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const typed = paise(amount);
  const over = typed > total;
  const parts = spread(targets, typed);

  return (
    <Sheet
      title={c.pay.title(person.name)}
      sub={sub ?? c.pay.sub}
      leading={<Face name={person.name} group={groupOf(person)} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="pay-sheet"
      footer={
        <Big
          title={c.pay.go(rupees(typed))}
          loading={pending}
          disabled={typed <= ZERO || over}
          onPress={() =>
            void save(async () => {
              await record.mutateAsync({ ...scope, batchId, paidOn, mode, reference: reference.trim() || undefined, targets: parts.map((p) => ({ kind: p.target.kind, id: p.target.id, amount: wire(p.amount) })) });
              keep();
            })
          }
          testID="pay-go"
        />
      }
    >
      {facts?.length ? (
        <View style={styles.grey}>
          {facts.map((f) => (
            <View key={f.label} style={styles.split}>
              <View style={styles.grow}>
                <ThemedText variant="bodyStrong">{f.label}</ThemedText>
                {f.note ? <ThemedText variant="meta">{f.note}</ThemedText> : null}
              </View>
              <ThemedText variant="bodyStrong">{f.value}</ThemedText>
            </View>
          ))}
        </View>
      ) : null}
      <Amount label={c.pay.now} value={amount} onChange={setAmount} big error={over ? c.pay.tooMuch(rupees(total)) : null} testID="pay-amount" />
      {!over && typed < total && typed > ZERO ? <Strip tone="caution" icon="clock" text={c.pay.stays(rupees(total - typed))} /> : null}
      {targets.length > 1 ? (
        <View style={styles.grey}>
          <ThemedText variant="meta">{c.pay.goesTo}</ThemedText>
          {targets.map((t) => {
            const part = parts.find((p) => p.target.id === t.id)?.amount ?? ZERO;
            return (
              <View key={t.id} style={styles.split}>
                <ThemedText variant="body" style={styles.grow} color={part ? colors.ink : colors.muted}>
                  {t.month ? monthAndYear(t.month) : c.pay.old}
                </ThemedText>
                <ThemedText variant="bodyStrong" color={part ? colors.ink : colors.muted}>
                  {rupees(part)}
                </ThemedText>
              </View>
            );
          })}
        </View>
      ) : null}
      <Label text={c.pay.how} />
      <Pills onWhite label={c.pay.how} value={mode} onChange={setMode} options={MODE_OPTIONS} testIDPrefix="mode" />
      <View style={styles.row}>
        <DateBox label={c.pay.date} value={paidOn} text={dayName(paidOn)} max={today} onChange={setPaidOn} testID="pay-date" />
      </View>
      <Field label={c.pay.reference} right={c.optional} placeholder={c.pay.referencePh} value={reference} maxLength={100} onChangeText={setReference} testID="pay-reference" />
      {extra}
      <Refusal text={error} />
    </Sheet>
  );
}

/** One question with a typed reason: cancel, hold, close. */
export function ReasonSheet({ title, sub, placeholder, go, keep, danger, pending, error, onGo, onClose }: { title: string; sub: string; placeholder: string; go: string; keep?: string; danger?: boolean; pending: boolean; error: string | null; onGo: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <Sheet
      title={title}
      sub={sub}
      onClose={onClose}
      locked={pending}
      testID="reason-sheet"
      footer={
        <>
          <Big title={go} tone={danger ? "bad" : "go"} loading={pending} disabled={reason.trim().length < 3} onPress={() => onGo(reason.trim())} testID="reason-go" />
          <Big title={keep ?? c.back} tone="plain" disabled={pending} onPress={onClose} />
        </>
      }
    >
      <Field label={c.why} placeholder={placeholder} value={reason} maxLength={255} onChangeText={setReason} autoFocus testID="reason-text" />
      <Refusal text={error} />
    </Sheet>
  );
}

export function CancelPaymentSheet({ payment, onClose }: { payment: PayPayment; onClose: () => void }) {
  const { scope } = usePayScope();
  const cancel = trpc.payroll.cancelPayment.useMutation();
  const { pending, error, save } = useSave(onClose);
  return (
    <ReasonSheet
      title={c.cancelPay.title}
      sub={c.cancelPay.sub(rupees(payment.amount), dayShort(payment.paidOn))}
      placeholder={c.cancelPay.ph}
      go={c.cancelPay.go}
      keep={c.cancelPay.keep}
      danger
      pending={pending}
      error={error}
      onClose={onClose}
      onGo={(reason) => void save(() => cancel.mutateAsync({ ...scope, paymentId: payment.id, reason }))}
    />
  );
}

export function HoldSheet({ slip, name, onClose }: { slip: PaySlip; name: string; onClose: () => void }) {
  const { scope } = usePayScope();
  const hold = trpc.payroll.holdSlip.useMutation();
  const { pending, error, save } = useSave(onClose);
  return <ReasonSheet title={c.hold.title(name)} sub={c.hold.sub} placeholder={c.hold.ph} go={c.hold.go} pending={pending} error={error} onClose={onClose} onGo={(reason) => void save(() => hold.mutateAsync({ ...scope, slipId: slip.id, reason }))} />;
}

/** One person gets less, or more, this month only (frame 32). */
export function ChangeSlipSheet({ slip, person, start, onClose }: { slip: PaySlip; person: PayPerson; start?: { amount: bigint; reason: string }; onClose: () => void }) {
  const t = c.changeSlip;
  const { scope } = usePayScope();
  const change = trpc.payroll.changeSlip.useMutation();
  const { pending, error, save } = useSave(onClose);
  const daily = slip.payKind === "daily";
  const hasAdvance = paise(slip.advance) > ZERO;
  const [days, setDays] = useState(String(slip.days));
  const [advance, setAdvance] = useState(toDigits(slip.advance));
  // Null while the amount should follow the days and the advance by itself.
  const [typed, setTyped] = useState<string | null>(start ? String(start.amount / 100n) : paise(slip.change) !== ZERO ? String(paise(slip.net) / 100n) : null);
  const [reason, setReason] = useState(start?.reason ?? slip.changeReason ?? "");
  const [tried, setTried] = useState(false);
  const n = readHalves(days, 31);
  const normal = normalPay(slip, daily ? n : null, advance);
  const amount = typed === null ? normal : paise(typed);
  const gap = amount - normal;
  const low = amount < paise(slip.paid);
  const month = monthOnly(slip.month);

  return (
    <Sheet
      title={person.name}
      sub={t.usually(rupees(normal))}
      leading={<Face name={person.name} group={groupOf(person)} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="change-slip"
      footer={
        <Big
          title={c.save}
          loading={pending}
          disabled={low || (daily && n === null)}
          onPress={() => {
            setTried(true);
            if (gap !== ZERO && !reason.trim()) return;
            void save(() => change.mutateAsync({ ...scope, slipId: slip.id, amount: wire(amount), ...(daily ? { days: n! } : {}), advance: wire(paise(advance)), reason: gap !== ZERO ? reason.trim() : undefined }));
          }}
          testID="change-save"
        />
      }
    >
      {daily ? <Field label={t.days} keyboardType="decimal-pad" value={days} onChangeText={setDays} error={n === null ? t.badDays(31) : null} testID="change-days" /> : null}
      {hasAdvance ? <Amount label={t.advance} value={advance} onChange={setAdvance} testID="change-advance" /> : null}
      <Amount label={t.amount(month)} value={typed ?? String(normal / 100n)} onChange={setTyped} big error={low ? t.low(rupees(slip.paid)) : null} testID="change-amount" />
      {gap !== ZERO && !low ? (
        <View style={styles.gapLine}>
          <ThemedText variant="meta" style={styles.grow}>
            <ThemedText variant="meta" style={styles.strong} color={gap < ZERO ? colors.tone.critical.fg : colors.accentDeep}>
              {gap < ZERO ? t.less(rupees(-gap)) : t.more(rupees(gap))}
            </ThemedText>
            {` ${t.than}`}
          </ThemedText>
          <ThemedText variant="caption" color={colors.accentDeep} onPress={() => setTyped(null)} accessibilityRole="button" suppressHighlighting>
            {t.use}
          </ThemedText>
        </View>
      ) : null}
      {gap !== ZERO ? <Field label={c.why} placeholder={t.ph} value={reason} maxLength={255} onChangeText={setReason} error={tried && !reason.trim() ? t.needWhy : null} testID="change-why" /> : null}
      <Hint>{t.only(month, monthOnly(shiftMonth(slip.month, 1)))}</Hint>
      <Refusal text={error} />
    </Sheet>
  );
}

/** Someone the month is waiting on: their days, what a suspended person gets, or just adding them. */
export function AddToMonthSheet({ waiting, person, month, onClose }: { waiting: PayWaiting; person: PayPerson; month: string; onClose: () => void }) {
  const t = c.addOne;
  const { scope } = usePayScope();
  const add = trpc.payroll.addToMonth.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [days, setDays] = useState("");
  const [share, setShare] = useState<"full" | "half" | "none">("half");
  const byDay = waiting.reason === "needs_days";
  const suspended = waiting.reason === "suspended";
  const max = waiting.maxDays ?? 31;
  const n = readHalves(days, max);
  const full = paise(waiting.net);
  // Only the suspended days are cut. Pay is whole rupees, so half of an odd amount rounds down to one.
  const stopped = paise(waiting.stopped ?? "0");
  const amount = share === "full" ? full : full - stopped + (share === "half" ? (stopped / 200n) * 100n : ZERO);
  return (
    <Sheet
      title={person.name}
      sub={byDay ? t.daysSub(rupees(waiting.rate ?? "0")) : suspended ? t.suspendedSub(monthOnly(month)) : t.readySub(monthOnly(month))}
      leading={<Face name={person.name} group={groupOf(person)} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="add-to-month"
      footer={
        <Big
          title={t.go(monthOnly(month))}
          loading={pending}
          disabled={byDay && n === null}
          onPress={() =>
            void save(() => add.mutateAsync({ ...scope, staffId: person.staffId, month, ...(byDay ? { days: n! } : suspended && share !== "full" ? { amount: wire(amount), reason: `${t.reason}: ${t[share].toLowerCase()}` } : {}) }))
          }
          testID="add-go"
        />
      }
    >
      {byDay ? (
        <Field
          label={c.changeSlip.days}
          big
          keyboardType="decimal-pad"
          value={days}
          placeholder="0"
          autoFocus
          onChangeText={setDays}
          error={days && n === null ? c.changeSlip.badDays(max) : null}
          help={n !== null ? t.daysTotal(rupees(payForDays(waiting.rate ?? "0", n))) : null}
          testID="add-days"
        />
      ) : suspended ? (
        <>
          <Label text={c.changeSlip.amount(monthOnly(month))} right={rupees(amount)} />
          <Pills onWhite value={share} onChange={setShare} options={(["full", "half", "none"] as const).map((v) => ({ value: v, label: t[v] }))} testIDPrefix="share" />
        </>
      ) : (
        <Hint>{`${jobLine(person)}. ${c.month.waiting.ready(rupees(waiting.net ?? "0"))}.`}</Hint>
      )}
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  strong: { fontFamily: fontFamily.semibold },
  row: { flexDirection: "row" },
  grey: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: "#F4F5F8", gap: spacing.xs },
  split: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  gapLine: { flexDirection: "row", alignItems: "center", marginTop: spacing.sm, paddingHorizontal: spacing.xs, minHeight: 28 },
});
