import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, Share, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SelectField } from "../../components/select-field";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveBranchName, useActiveContext } from "../../hooks/use-active-context";
import { useParentContacts, useParentMessages } from "../../hooks/use-parent-messages";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { shareDocument } from "../../lib/fee-print";
import { allocationLabel, buildReceiptText, openingBalanceLabel, paymentActions, paymentModeLabel, type PaymentActionSpec } from "../../lib/fees";
import { feesBooksCopy } from "../../lib/fees-books-copy";
import { feesCopy } from "../../lib/fees-copy";
import { formatReadableDate } from "../../lib/format";
import { formatMoney, isPositiveMoney, sumMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { openWhatsapp, WHATSAPP_GREEN } from "../../lib/whatsapp";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, gutter, radius, spacing } from "../../theme/tokens";
import { StudentFace } from "../students/list/student-face";
import { money, noteOf, paidLines, paise } from "./books/figures";
import { RefundSheet, refreshAfter, refundsOn, TransitionSheet } from "./books/payment-sheets";
import { cardStyle, ReceiptChip } from "./books/ui";
import { PrintSheet } from "./print-sheet";

const words = feesBooksCopy.payment;
const printWords = feesCopy.print;
type ReceiptLayout = keyof typeof printWords.paper;
const LAYOUTS = Object.keys(printWords.paper) as ReceiptLayout[];
const STATUS_COLOR: Record<string, string> = { cleared: colors.accentDeep, pending: colors.tone.caution.fg };
type Open = { kind: "transition"; spec: PaymentActionSpec } | { kind: "refund" } | { kind: "print" };

/**
 * One payment and its receipt, on one screen
 * (`docs/design/mobile/prototype/fees-more-screens.html`): the receipt to send,
 * what it paid for, and only the corrections its status and this login allow.
 * Collect lands here too, with `recorded: "1"`, on "Payment saved".
 */
export function PaymentScreen() {
  const params = useLocalSearchParams<{ paymentId?: string; studentName?: string; className?: string; recorded?: string }>();
  const { organizationId, schoolId, academicYear, ready, yearPending } = useActiveContext();
  const branchName = useActiveBranchName();
  const { has } = usePermissions();
  const paymentId = params.paymentId ?? "";
  const justRecorded = params.recorded === "1";
  const canRead = has("fee_payment:read");
  const canReadLedger = has("fee_report:read");
  const enabled = ready && canRead && Boolean(organizationId && schoolId && paymentId);

  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState<"pdf" | "clear" | null>(null);
  const [paper, setPaper] = useState<ReceiptLayout | null>(null);
  const utils = trpc.useUtils();
  const clear = trpc.fees.payment.clear.useMutation();

  const detail = trpc.fees.payment.detail.useQuery({ organizationId: organizationId ?? "", schoolId: schoolId ?? "", id: paymentId }, { enabled });
  const payment = detail.data?.payment ?? null;
  const inYear = { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: payment?.academicYearId ?? "" };

  // The receipt's own row in Payments: the student's name and class, and who took the money.
  const listed = trpc.fees.dashboard.receipts.useQuery({ ...inYear, search: payment?.receiptNumber, pageSize: 5 }, { enabled: enabled && payment !== null });
  const row = listed.data?.rows.find((item) => item.id === paymentId);
  const studentName = row?.studentName ?? (params.studentName || copy.fees.collect.studentFallback);
  const className = row ? [row.className, row.sectionName].filter(Boolean).join(" ") : (params.className ?? "");

  const ledger = trpc.fees.ledger.list.useQuery({ ...inYear, studentId: payment?.studentId }, { enabled: enabled && canReadLedger && payment !== null });
  const refunds = useMemo(() => refundsOn(ledger.data ?? [], payment), [ledger.data, payment]);
  const refunded = sumMoney(refunds.map((item) => item.amount));
  const held = payment ? paise(payment.amount) + paise(payment.lateFeeAmount) - paise(refunded) : 0n;
  const refundable = money(held > 0n ? held : 0n);

  const lines = useMemo(
    () => [
      ...(detail.data?.openingBalanceAllocations ?? []).map((item) => ({ key: item.openingBalanceId, name: words.previousDues(item.originAcademicYearName), span: null, amount: paise(item.amountAllocated) })),
      ...paidLines(detail.data?.allocations ?? []),
    ],
    [detail.data],
  );

  const printSettings = trpc.fees.printing.get.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled: enabled && open?.kind === "print" },
  );
  const chosenPaper: ReceiptLayout = paper ?? printSettings.data?.receiptLayout ?? "a4_half_two";

  const { m, school } = useParentMessages();
  const parent = useParentContacts(payment ? [payment.studentId] : []).get(payment?.studentId ?? "");
  // What is left to pay is only true of the payment just made, never of an old receipt.
  const standing = trpc.fees.dashboard.student.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "", studentId: payment?.studentId ?? "" },
    { enabled: justRecorded && canReadLedger && Boolean(payment && organizationId && schoolId && academicYear), staleTime: 0 },
  );

  const frame = (children: ReactNode, footer?: ReactNode) => (
    <ScreenFrame
      title={justRecorded ? words.saved : words.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={copy.common.back}
      onRefresh={enabled ? () => void Promise.all([detail.refetch(), listed.refetch(), canReadLedger ? ledger.refetch() : null]) : undefined}
      refreshing={detail.isRefetching}
      footer={footer}
      footerVariant="floating"
      titleTestID="fee-payment-title"
    >
      {children}
    </ScreenFrame>
  );

  if (ready && !canRead) return frame(<EmptyState icon="lock" title={copy.fees.payments.deniedTitle} message={copy.fees.payments.deniedBody} testID="fee-payment-denied" />);
  if (ready && !yearPending && (!organizationId || !schoolId)) return frame(<EmptyState icon="school" title={copy.fees.noBranchTitle} message={copy.fees.noBranchBody} testID="fee-payment-no-branch" />);
  if (detail.isError && !payment) return frame(<ErrorCard cause={detail.error} onRetry={() => void detail.refetch()} testID="fee-payment-error" />);
  if (!paymentId || (detail.data && !payment)) return frame(<EmptyState icon="receipt" title={copy.fees.payment.notFoundTitle} message={copy.fees.payment.notFoundBody} testID="fee-payment-not-found" />);
  if (!payment || !organizationId || !schoolId)
    return frame(
      <View style={styles.gap}>
        <Skeleton height={300} />
        <Skeleton height={140} />
      </View>,
    );

  const status = payment.paymentStatus;
  const undone = status !== "cleared" && status !== "pending";
  const total = payment.totalAmount ?? payment.amount;
  const cheque = payment.paymentMode === "cheque";
  const actions = paymentActions(status, has);
  const spec = (action: PaymentActionSpec["action"]) => actions.find((item) => item.action === action);
  const bounce = spec("bounce");
  // While it waits, Cleared and Bounced are on the receipt itself.
  const fixes = actions.filter((item) => (status === "pending" ? item.action === "cancel" : item.action !== "refund" || held > 0n)).sort((a, b) => Number(b.action === "refund") - Number(a.action === "refund"));
  const whatsapp = undone ? null : (parent?.whatsapp ?? null);

  const sendWhatsapp = () => {
    if (!whatsapp) return;
    openWhatsapp(
      whatsapp,
      m?.receipt({
        parent: parent?.name,
        child: studentName,
        school,
        amount: total,
        receipt: payment.receiptNumber,
        date: payment.paymentDate,
        // A held class's balance isn't known until its earlier payments are in (ADR-113).
        balance: justRecorded && !standing.isFetching && !standing.data?.held ? (standing.data?.totals.dueNow ?? null) : null,
      }),
    );
  };

  // Straight to the share menu on the school's usual paper.
  const sharePdf = async () => {
    setFailure(null);
    setBusy("pdf");
    try {
      await shareDocument(await utils.fees.document.receipt.fetch({ organizationId, schoolId, id: payment.id }, { staleTime: 0 }), printWords.receiptTitle);
    } catch (cause) {
      setFailure(cause);
    } finally {
      setBusy(null);
    }
  };

  const shareText = async () => {
    setFailure(null);
    try {
      await Share.share({
        title: copy.fees.receipt.shareTitle,
        message: buildReceiptText({
          schoolName: branchName ?? copy.fees.receipt.schoolFallback,
          receiptNumber: payment.receiptNumber,
          paymentDate: payment.paymentDate,
          studentName,
          className: className || "—",
          lines: [
            ...(detail.data?.openingBalanceAllocations ?? []).map((item) => ({ label: openingBalanceLabel(item), amount: item.amountAllocated })),
            ...(detail.data?.allocations ?? []).map((item) => ({ label: allocationLabel(item), amount: item.amountAllocated })),
          ],
          amount: payment.amount,
          lateFee: payment.lateFeeAmount,
          discount: payment.discountAmount ?? null,
          total,
          modeLabel: paymentModeLabel(payment.paymentMode),
          reference: payment.transactionReference,
          status,
        }),
      });
    } catch (cause) {
      setFailure(cause);
    }
  };

  const markCleared = async () => {
    setFailure(null);
    setNotice(null);
    setBusy("clear");
    try {
      await clear.mutateAsync({ organizationId, schoolId, id: payment.id, reason: feesBooksCopy.waiting.reason });
    } catch (cause) {
      setFailure(cause);
    }
    // Also after a refusal: someone else may have marked it first.
    await refreshAfter(utils);
    setBusy(null);
  };

  const changed = (message: string) => {
    setOpen(null);
    setNotice(message);
  };

  return frame(
    <View style={styles.body}>
      {notice ? <Notice tone="positive" message={notice} testID="fee-payment-notice" /> : null}
      {failure ? <Notice tone="critical" message={toFriendlyError(failure).message} testID="fee-payment-failure" /> : null}

      <View style={[cardStyle, styles.card]}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={words.openStudent}
          onPress={() => router.push({ pathname: "/fees/student/[studentId]", params: { studentId: payment.studentId } })}
          style={({ pressed }) => [styles.student, pressed ? styles.pressed : null]}
          testID="fee-payment-student"
        >
          <StudentFace id={payment.studentId} name={studentName} photo={row?.photo ?? null} size={40} />
          <View style={styles.grow}>
            <ThemedText variant="name" numberOfLines={2} maxFontSizeMultiplier={1.4}>
              {studentName}
            </ThemedText>
            {className ? (
              <ThemedText variant="meta" maxFontSizeMultiplier={1.3}>
                {className}
              </ThemedText>
            ) : null}
          </View>
          <AppIcon name="chevronRight" size={18} color={colors.chevron} />
        </Pressable>

        <View style={styles.sum}>
          {justRecorded ? (
            <View style={styles.tick}>
              <AppIcon name="check" size={28} color={colors.accentDeep} />
            </View>
          ) : null}
          <ThemedText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.15} color={undone ? colors.muted : colors.ink} style={[styles.total, undone ? styles.struck : null]} testID="fee-payment-total">
            {formatMoney(total)}
          </ThemedText>
          <ThemedText variant="body" color={colors.muted} style={styles.center}>
            {words.how(paymentModeLabel(payment.paymentMode), formatReadableDate(payment.paymentDate))}
          </ThemedText>
          <ThemedText variant="bodyStrong" color={STATUS_COLOR[status] ?? colors.tone.critical.fg} testID="fee-payment-status">
            {words.status[status] ?? status}
          </ThemedText>
          {undone ? (
            <ThemedText variant="body" style={styles.why} testID="fee-payment-why">
              {[payment.statusReason ? `${payment.statusReason.trim().replace(/\.$/, "")}.` : null, words.dueAgain].filter(Boolean).join(" ")}
            </ThemedText>
          ) : null}
        </View>

        {status === "pending" && bounce && spec("clear") ? (
          <View style={styles.pair}>
            <CapsuleButton title={feesBooksCopy.waiting.bounced} variant="destructive" size="compact" disabled={busy !== null} onPress={() => setOpen({ kind: "transition", spec: bounce })} style={styles.half} testID="fee-payment-action-bounce" />
            <CapsuleButton title={feesBooksCopy.waiting.cleared} size="compact" loading={busy === "clear"} disabled={busy !== null} onPress={() => void markCleared()} style={styles.half} testID="fee-payment-action-clear" />
          </View>
        ) : null}

        <View style={styles.send}>
          {whatsapp ? <SendButton icon="whatsapp" color={WHATSAPP_GREEN} label={words.whatsapp} onPress={sendWhatsapp} testID="fee-payment-whatsapp" /> : null}
          {undone ? null : <SendButton icon="share" label={words.pdf} busy={busy === "pdf"} onPress={() => void sharePdf()} testID="fee-payment-share-pdf" />}
          <SendButton icon="print" label={words.print} onPress={() => setOpen({ kind: "print" })} testID="fee-payment-print" />
        </View>

        <View style={styles.tear} />
        <View style={styles.lines} accessibilityLabel={words.paidFor}>
          {lines.length === 0 ? <ThemedText variant="meta">{copy.fees.payment.noAllocations}</ThemedText> : null}
          {lines.map((line) => (
            <PaidRow key={line.key} name={line.name} span={line.span} amount={formatMoney(money(line.amount))} />
          ))}
          {isPositiveMoney(payment.lateFeeAmount) ? <PaidRow name={words.lateFee} span={null} amount={formatMoney(payment.lateFeeAmount)} /> : null}
        </View>

        <View style={styles.tear} />
        <View style={styles.lines}>
          <Fact label={words.receipt}>
            <ReceiptChip testID="fee-payment-receipt-number">{payment.receiptNumber}</ReceiptChip>
          </Fact>
          {payment.bankName ? <Fact label={words.bank}>{payment.bankName}</Fact> : null}
          {payment.transactionReference ? <Fact label={cheque ? words.chequeNo : words.reference}>{payment.transactionReference}</Fact> : null}
          {payment.chequeDate ? <Fact label={words.chequeDate}>{formatReadableDate(payment.chequeDate)}</Fact> : null}
          {isPositiveMoney(payment.discountAmount) ? <Fact label={words.discount}>{formatMoney(payment.discountAmount)}</Fact> : null}
          {row?.collectedByName ? <Fact label={words.collectedBy}>{row.collectedByName}</Fact> : null}
          {payment.remarks ? <Fact label={words.remarks}>{payment.remarks}</Fact> : null}
          {!undone && payment.statusReason ? <Fact label={words.note}>{payment.statusReason}</Fact> : null}
        </View>
      </View>

      {refunds.length ? (
        <>
          <Heading title={words.refunds} hint={undone ? undefined : held > 0n ? words.canRefund(formatMoney(refundable)) : words.allRefunded} />
          <View style={[cardStyle, styles.card]}>
            {refunds.map((refund, index) => (
              <View key={refund.id} style={[styles.action, index ? styles.divider : null]}>
                <View style={styles.grow}>
                  <ThemedText variant="name">{formatReadableDate(refund.transactionDate)}</ThemedText>
                  {noteOf(refund) ? <ThemedText variant="meta">{noteOf(refund)}</ThemedText> : null}
                </View>
                <ThemedText variant="name" color={colors.tone.critical.fg} style={styles.figures}>
                  −{formatMoney(refund.amount)}
                </ThemedText>
              </View>
            ))}
          </View>
        </>
      ) : null}

      {ledger.isError && canReadLedger ? <Notice tone="caution" message={copy.fees.payment.refundsLoadError} testID="fee-payment-refunds-error" /> : null}

      {justRecorded || undone ? null : actions.length === 0 ? (
        <ThemedText variant="meta" style={styles.hint} testID="fee-payment-no-actions">
          {status === "pending" ? copy.fees.payment.noActionsPending : copy.fees.payment.noActionsCleared}
        </ThemedText>
      ) : fixes.length ? (
        <>
          <Heading title={words.fix} />
          <View style={[cardStyle, styles.card]}>
            {fixes.map((item, index) => {
              // Until earlier refunds are known, the most that can go back isn't.
              const off = item.action === "refund" && !ledger.data;
              const say = words.actions[item.action];
              return (
                <Pressable
                  key={item.action}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: off }}
                  disabled={off}
                  onPress={() => {
                    setNotice(null);
                    setOpen(item.action === "refund" ? { kind: "refund" } : { kind: "transition", spec: item });
                  }}
                  style={({ pressed }) => [styles.action, index ? styles.divider : null, off ? styles.off : null, pressed ? styles.pressed : null]}
                  testID={`fee-payment-action-${item.action}`}
                >
                  <View style={styles.grow}>
                    <ThemedText variant="name">{say.label}</ThemedText>
                    <ThemedText variant="meta">{off && ledger.isError ? words.refundUnknown : say.help}</ThemedText>
                  </View>
                  <AppIcon name="chevronRight" size={18} color={colors.chevron} />
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      {open?.kind === "transition" ? (
        <TransitionSheet organizationId={organizationId} schoolId={schoolId} spec={open.spec} paymentId={payment.id} onClose={() => setOpen(null)} onDone={changed} />
      ) : null}
      {open?.kind === "refund" ? (
        <RefundSheet
          organizationId={organizationId}
          schoolId={schoolId}
          paymentId={payment.id}
          maxAmount={refundable}
          alreadyRefunded={ledger.data ? refunded : null}
          reloadRefunded={async () => {
            const { data } = await ledger.refetch();
            return data ? sumMoney(refundsOn(data, payment).map((item) => item.amount)) : null;
          }}
          onClose={() => setOpen(null)}
          onDone={changed}
        />
      ) : null}
      {open?.kind === "print" ? (
        <PrintSheet
          title={printWords.receiptTitle}
          onClose={() => setOpen(null)}
          load={() => utils.fees.document.receipt.fetch({ organizationId, schoolId, id: payment.id, layout: paper ?? undefined }, { staleTime: 0 })}
          testIDPrefix="fee-receipt-sheet"
          extraAction={
            <CapsuleButton
              title={printWords.sendAsText}
              variant="secondary"
              size="compact"
              onPress={() => {
                setOpen(null);
                void shareText();
              }}
              testID="fee-receipt-share"
            />
          }
        >
          <SelectField
            label={printWords.paperLabel}
            valueLabel={printWords.paper[chosenPaper]}
            placeholder={printWords.paperLabel}
            options={LAYOUTS.map((id) => ({ id, label: printWords.paper[id] }))}
            currentId={chosenPaper}
            onSelect={(id) => setPaper(id as ReceiptLayout)}
            help={printWords.paperHelp[chosenPaper] || undefined}
            testID="fee-receipt-paper"
          />
        </PrintSheet>
      ) : null}
    </View>,
    justRecorded ? (
      <CapsuleButton title={words.done} onPress={() => (router.canGoBack() ? router.back() : router.replace("/fees"))} style={styles.wide} testID="fee-receipt-done" />
    ) : undefined,
  );
}

function SendButton({ icon, label, color = colors.accentDeep, busy = false, onPress, testID }: { icon: AppIconName; label: string; color?: string; busy?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ busy }} disabled={busy} onPress={onPress} style={({ pressed }) => [styles.sendButton, pressed ? styles.pressed : null]} testID={testID}>
      {busy ? <ActivityIndicator size="small" color={color} /> : <AppIcon name={icon} size={22} color={color} />}
      <ThemedText variant="chip" numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function PaidRow({ name, span, amount }: { name: string; span: string | null; amount: string }) {
  return (
    <View style={styles.paid}>
      <ThemedText variant="body" style={styles.grow}>
        {name}
        {span ? <ThemedText variant="meta">{`  ${span}`}</ThemedText> : null}
      </ThemedText>
      <ThemedText variant="bodyStrong" style={styles.figures}>
        {amount}
      </ThemedText>
    </View>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.fact}>
      <ThemedText variant="meta" style={styles.factText}>
        {label}
      </ThemedText>
      {typeof children === "string" ? <ThemedText style={[styles.factText, styles.factValue]}>{children}</ThemedText> : children}
    </View>
  );
}

function Heading({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.heading}>
      <ThemedText accessibilityRole="header" variant="name" style={styles.headingText}>
        {title}
      </ThemedText>
      {hint ? <ThemedText variant="meta">{hint}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  // The cards bring their own side space, a little less than this page's.
  body: { gap: spacing.md, marginHorizontal: spacing.lg - gutter },
  card: { marginHorizontal: 0 },
  grow: { flex: 1, minWidth: 0 },
  pressed: { backgroundColor: colors.canvas },
  student: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  sum: { alignItems: "center", gap: 3, paddingTop: spacing.xl, paddingBottom: spacing.lg, paddingHorizontal: spacing.xl },
  tick: { width: 52, height: 52, marginBottom: spacing.xs, borderRadius: radius.full, backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" },
  total: { fontSize: 38, lineHeight: 46, fontFamily: fontFamily.semibold, letterSpacing: -1.1, fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  center: { textAlign: "center" },
  why: { marginTop: spacing.sm, textAlign: "center" },
  pair: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  half: { flex: 1, minHeight: 46 },
  send: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  sendButton: { flex: 1, minHeight: 64, alignItems: "center", justifyContent: "center", gap: 4, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.cardLine },
  tear: { marginHorizontal: spacing.lg, borderTopWidth: 1.5, borderStyle: "dashed", borderColor: colors.cardLine },
  lines: { paddingVertical: 10, paddingHorizontal: spacing.lg },
  paid: { flexDirection: "row", gap: spacing.md, paddingVertical: 5 },
  figures: { fontVariant: ["tabular-nums"] },
  fact: { minHeight: 28, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.lg, paddingVertical: 3 },
  factText: { fontSize: fontSize.small },
  factValue: { flexShrink: 1, textAlign: "right", fontFamily: fontFamily.medium },
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: spacing.sm, marginTop: spacing.sm, paddingHorizontal: spacing.xs },
  headingText: { fontSize: 17 },
  action: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 9, paddingHorizontal: spacing.lg },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  off: { opacity: 0.5 },
  hint: { paddingHorizontal: spacing.xs },
  wide: { alignSelf: "stretch" },
});
