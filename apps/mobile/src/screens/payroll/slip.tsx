import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, firstName, useSave, usePull } from "../staff-days/data";
import { Big, CardBox, Hint, Line, Refusal, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { jobLine, monthAndYear, paidLine, payable, slipTarget, useDocument, usePayScope } from "./data";
import type { PayPayment, SlipDetail, SlipLike } from "./data";
import { ZERO, paise, rupees, signedRupees, sum } from "./logic";
import { statusOf } from "./month";
import { MoneyHero } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { Days, RunPerson } from "./run-person";
import { LineSheet } from "./run-sheets";
import { CancelPaymentSheet, ChangeSlipSheet, HoldSheet, PaySheet } from "./sheets";

const t = c.slip;

/** One person's month: what they get, how it is made up, what was paid, and everything that can be done about it (frame 45). */
export function SlipScreen() {
  return <PayrollReady title={t.title}>{(info) => <Slip info={info} />}</PayrollReady>;
}

function Slip({ info }: { info: PayReady }) {
  const { scope, can, isLocked } = usePayScope();
  const params = useLocalSearchParams<{ staffId: string; month: string }>();
  const page = trpc.payroll.month.useQuery({ ...scope, month: params.month });
  const pull = usePull(page.refetch);
  const print = trpc.payroll.print.slips.useMutation();
  const doc = useDocument();
  const hold = trpc.payroll.holdSlip.useMutation();
  const finalise = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, error, save } = useSave();
  const [open, setOpen] = useState<"pay" | "change" | "hold" | "fix" | PayPayment | null>(null);
  const slip = page.data?.slips.find((s) => s.staffId === params.staffId);
  const person = page.data?.people.find((p) => p.staffId === params.staffId);
  const payments = (page.data?.payments ?? []).filter((p) => p.slipId === slip?.id);

  if (page.data && !slip && person && page.data.draft?.people.some((p) => p.staffId === person.staffId)) return <RunPerson data={page.data} staffId={person.staffId} pull={pull} />;
  if (!slip || !person) {
    return (
      <ScreenFrame title={t.title} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
        {page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : page.data ? <EmptyState icon="wallet" title={c.month.nobody} /> : <Skeleton height={420} />}
      </ScreenFrame>
    );
  }
  const locked = isLocked(person);
  // A finalised slip is never edited: what was wrong goes on the next month's slip (P7).
  const full = page.data?.way === "full";
  const canChange = can.manage && !locked && !full;
  const next = can.manage && !locked && full && !slip.held ? (page.data?.next?.month ?? null) : null;
  const status = statusOf(slip);
  const left = paise(slip.left);
  const part = paise(slip.paid) > ZERO && left > ZERO;
  const load = () => print.mutateAsync({ ...scope, slipIds: [slip.id] });
  const release = () => void save(() => hold.mutateAsync({ ...scope, slipId: slip.id, reason: null }));

  return (
    <ScreenFrame
      title={person.name}
      meta={jobLine(person)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footerVariant="floating"
      footer={
        slip.held && full && can.pay && !locked ? (
          <Big title={c.person.finalise} icon="lock" loading={pending} onPress={() => void save(() => finalise.mutateAsync({ ...scope, staffId: slip.staffId, month: slip.month }))} testID="slip-finalise" />
        ) : slip.held && canChange ? (
          <Big title={t.release} loading={pending} onPress={release} testID="slip-release" />
        ) : can.pay && payable(slip) ? (
          <Big title={t.pay} icon="check" onPress={() => setOpen("pay")} testID="slip-pay" />
        ) : undefined
      }
    >
      <MoneyHero
        look={left <= ZERO && paise(slip.net) > ZERO && !slip.held ? "done" : "pay"}
        kicker={t.paySub(monthAndYear(slip.month))}
        value={rupees(slip.net)}
        sub={slip.held ? status.word : part ? t.part(rupees(slip.paid), rupees(slip.left)) : left <= ZERO ? (paidLine(payments, slip.id) ?? status.word) : status.word}
        bar={part ? Number((paise(slip.paid) * 1000n) / paise(slip.net)) / 1000 : null}
        testID="slip-hero"
      />
      {slip.held ? <Strip tone="neutral" icon="lock" text={t.held(slip.heldReason ?? "")} /> : null}
      <Refusal text={error ?? doc.error} />

      <CardBox style={styles.lines} testID="slip-paper">
        <SlipLines slip={slip} linesOnly />
      </CardBox>
      {slip.detail ? <Days slip={slip} detail={slip.detail} /> : null}

      {payments.length ? (
        <Section title={t.payments}>
          <CardBox>
            {payments.map((p, i) => (
              <Line
                key={p.id}
                last={i === payments.length - 1}
                title={rupees(p.amount)}
                lines={2}
                sub={p.cancelled ? [t.cancelled, p.cancelReason].filter(Boolean).join(": ") : [dayShort(p.paidOn), c.mode[p.mode], p.reference, p.by ? t.by(p.by) : null].filter(Boolean).join(" · ")}
                right={p.cancelled ? <ThemedText variant="caption" color={colors.muted}>{t.cancelled}</ThemedText> : can.pay ? <SmallButton title={c.cancel} onPress={() => setOpen(p)} accessibilityLabel={`${c.cancelPay.go}, ${rupees(p.amount)}`} testID="cancel-payment" /> : null}
              />
            ))}
          </CardBox>
        </Section>
      ) : (
        <Hint>{t.noPayments}</Hint>
      )}
      <View style={styles.acts}>
        <SmallButton grow title={t.share} icon="share" disabled={doc.busy !== null} onPress={() => void doc.run("share", load, t.shareTitle(firstName(person.name)))} testID="slip-share" />
        <SmallButton grow title={t.print} icon="print" disabled={doc.busy !== null} onPress={() => void doc.run("print", load, "")} testID="slip-print" />
      </View>
      {locked && can.manage ? <Hint>{t.own}</Hint> : null}
      <CardBox style={styles.links}>
        {canChange ? <Line title={t.change} onPress={() => setOpen("change")} testID="slip-change" /> : null}
        {next ? <Line title={c.wrong.addTo(monthOnly(next))} sub={t.fixSub} onPress={() => setOpen("fix")} testID="slip-fix" /> : null}
        {canChange && payable(slip) ? <Line title={t.hold} sub={t.holdSub} onPress={() => setOpen("hold")} testID="slip-hold" /> : null}
        {full && person.leftOn ? <Line title={c.person.settle} onPress={() => router.push({ pathname: "/payroll/settlement", params: { staffId: person.staffId } })} testID="slip-settlement" /> : null}
        <Line last title={t.ledger} onPress={() => router.push({ pathname: "/payroll/person-ledger", params: { staffId: person.staffId } })} testID="slip-ledger" />
      </CardBox>

      {open === "pay" ? <PaySheet person={person} targets={[slipTarget(slip, person.name)]} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open === "change" ? <ChangeSlipSheet slip={slip} person={person} onClose={() => setOpen(null)} /> : null}
      {open === "fix" && next ? <LineSheet person={person} month={next} fixes={slip.month} onClose={() => setOpen(null)} /> : null}
      {open === "hold" ? <HoldSheet slip={slip} name={firstName(person.name)} onClose={() => setOpen(null)} /> : null}
      {open && typeof open === "object" ? <CancelPaymentSheet payment={open} onClose={() => setOpen(null)} /> : null}
    </ScreenFrame>
  );
}

/** The sum, line by line, adding up by hand. Shared with a person's own slip. `linesOnly` where the net pay is already on top. */
export function SlipLines({ slip, linesOnly }: { slip: SlipLike; linesOnly?: boolean }) {
  const lines = slip.detail ? <DetailRows detail={slip.detail} /> : <PlainRows slip={slip} />;
  if (linesOnly) return lines;
  return (
    <View>
      <Rule />
      {lines}
      <Rule />
      <View style={styles.net}>
        <ThemedText variant="name" style={styles.grow}>
          {t.net}
        </ThemedText>
        <ThemedText variant="numeric" style={styles.netValue}>
          {rupees(slip.net)}
        </ThemedText>
      </View>
      {paise(slip.paid) > ZERO && paise(slip.left) > ZERO ? (
        <>
          <Row label={c.mine.paid} value={rupees(slip.paid)} />
          <Row strong label={t.left} value={rupees(slip.left)} tone={colors.tone.caution.fg} />
        </>
      ) : null}
    </View>
  );
}

/** Every line of a full month, with where each amount comes from under it. */
function DetailRows({ detail }: { detail: SlipDetail }) {
  return (
    <>
      {detail.earnings.map((l, i) => (
        <Row key={i} label={l.label} under={l.note} value={signedRupees(l.amount)} />
      ))}
      <Row strong label={t.earned} value={rupees(sum(detail.earnings.map((l) => l.amount)))} />
      {detail.deductions.length ? <Rule /> : null}
      {detail.deductions.map((l, i) => (
        <Row key={i} label={l.label} under={l.note} value={signedRupees(-paise(l.amount))} />
      ))}
      {detail.deductions.length > 1 ? <Row strong label={t.off} value={signedRupees(-sum(detail.deductions.map((l) => l.amount)))} /> : null}
    </>
  );
}

function PlainRows({ slip }: { slip: SlipLike }) {
  const cuts = (["pf", "esi", "professionalTax", "tds", "advance"] as const).filter((k) => paise(slip[k]) > ZERO);
  const change = paise(slip.change);
  const part = slip.payKind === "monthly" && slip.days < slip.daysInMonth;
  return (
    <>
      <Row label={slip.payKind === "daily" ? t.daily(slip.days, rupees(slip.salary)) : t.salary} note={part ? t.partDays(slip.days, slip.daysInMonth) : null} value={rupees(slip.earned)} />
      {change > ZERO ? <Row label={slip.changeReason ?? t.added} value={`+${rupees(change)}`} /> : null}
      {cuts.length || change < ZERO ? <Rule /> : null}
      {cuts.map((k) => (
        <Row key={k} label={t[k]} value={`−${rupees(slip[k])}`} />
      ))}
      {change < ZERO ? <Row label={slip.changeReason ?? t.cut} value={`−${rupees(-change)}`} /> : null}
      {cuts.length > 1 ? <Row strong label={t.off} value={`−${rupees(sum(cuts.map((k) => slip[k])) + (change < ZERO ? -change : ZERO))}`} /> : null}
    </>
  );
}

const Rule = () => <View style={styles.rule} />;
function Row({ label, note, under, value, strong, tone }: { label: string; note?: string | null; under?: string | null; value: string; strong?: boolean; tone?: string }) {
  return (
    <View style={styles.row}>
      <ThemedText variant={strong ? "bodyStrong" : "body"} color={tone ?? (strong ? colors.ink : colors.muted)} style={styles.grow}>
        {label}
        {note ? <ThemedText variant="meta">{`  ${note}`}</ThemedText> : null}
        {under ? <ThemedText variant="meta">{`\n${under}`}</ThemedText> : null}
      </ThemedText>
      <ThemedText variant="bodyStrong" color={tone} style={styles.figure}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  lines: { marginTop: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  rule: { height: 1, marginVertical: spacing.md, backgroundColor: "rgba(16, 24, 40, 0.1)" },
  row: { flexDirection: "row", alignItems: "baseline", gap: spacing.md, paddingVertical: 4 },
  figure: { fontVariant: ["tabular-nums"] },
  net: { flexDirection: "row", alignItems: "center" },
  netValue: { fontSize: 24 },
  acts: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  links: { marginTop: spacing.md },
});
