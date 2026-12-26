import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Share, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { SelectField } from "../../components/select-field";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import {
  useActiveBranchName,
  useActiveContext,
} from "../../hooks/use-active-context";
import { useParentContacts, useParentMessages } from "../../hooks/use-parent-messages";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { feesCopy } from "../../lib/fees-copy";
import {
  allocationLabel,
  buildReceiptText,
  openingBalanceLabel,
  PAYMENT_STATUS_NOTE,
  paymentModeLabel,
} from "../../lib/fees";
import type { PaymentStatus, ReceiptLine } from "../../lib/fees";
import { formatReadableDate } from "../../lib/format";
import { formatMoney, parseMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { openWhatsapp, whatsappCopy } from "../../lib/whatsapp";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { shareDocument } from "../../lib/fee-print";
import { PrintSheet } from "./print-sheet";
import { PaymentStatusPill, SectionHead } from "./status";

const printWords = feesCopy.print;
type ReceiptLayout = keyof typeof printWords.paper;
const LAYOUTS = Object.keys(printWords.paper) as ReceiptLayout[];

/**
 * The receipt (Step 5B).
 *
 * Everything printed here is server truth: the receipt number, the amount, the
 * late fee frozen at collection time, the status. The only client-supplied
 * values are the student's name and class, carried in the route from the desk
 * because `payment.detail` does not join them (documented gap).
 *
 * The API fills the printed page, so a parent gets a PDF on WhatsApp, or the
 * screen's text if they would rather not download anything.
 */
export function ReceiptScreen() {
  const params = useLocalSearchParams<{
    paymentId?: string;
    studentId?: string;
    studentName?: string;
    className?: string;
    /** "1" when collect just recorded this payment. */
    recorded?: string;
  }>();
  const { organizationId, schoolId, academicYear, ready, yearPending } = useActiveContext();
  const branchName = useActiveBranchName();
  const { has } = usePermissions();

  const paymentId = params.paymentId ?? "";
  const canRead = has("fee_payment:read");

  const [shareError, setShareError] = useState<unknown>(null);
  const [printing, setPrinting] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const justRecorded = params.recorded === "1";
  const [paper, setPaper] = useState<ReceiptLayout | null>(null);
  const utils = trpc.useUtils();

  const detail = trpc.fees.payment.detail.useQuery(
    {
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      id: paymentId,
    },
    {
      enabled:
        ready &&
        canRead &&
        Boolean(organizationId) &&
        Boolean(schoolId) &&
        Boolean(paymentId),
    },
  );

  const payment = detail.data?.payment ?? null;
  const allocations = useMemo(
    () => detail.data?.allocations ?? [],
    [detail.data?.allocations],
  );
  const openingAllocations = useMemo(
    () => detail.data?.openingBalanceAllocations ?? [],
    [detail.data?.openingBalanceAllocations],
  );

  const printSettings = trpc.fees.printing.get.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled: printing && Boolean(organizationId) && Boolean(schoolId) && canRead },
  );
  const chosenPaper: ReceiptLayout = paper ?? printSettings.data?.receiptLayout ?? "a4_half_two";

  const student = trpc.student.byId.useQuery(
    { organizationId: organizationId ?? "", id: payment?.studentId ?? "" },
    {
      enabled:
        ready &&
        Boolean(organizationId) &&
        Boolean(payment?.studentId) &&
        !params.studentName,
    },
  );

  const studentName =
    (typeof params.studentName === "string" && params.studentName.length > 0
      ? params.studentName
      : null) ??
    (student.data
      ? [student.data.firstName, student.data.middleName, student.data.lastName]
          .filter(Boolean)
          .join(" ")
      : copy.fees.collect.studentFallback);

  const classLine =
    typeof params.className === "string" && params.className.length > 0
      ? params.className
      : null;

  // Labels and amounts are both the server's: carried-forward dues first
  // (the oldest money), then installments in the order they were allocated.
  const lines: ReceiptLine[] = useMemo(() => {
    if (!payment) return [];
    return [
      ...openingAllocations.map((allocation) => ({
        label: openingBalanceLabel(allocation),
        amount: allocation.amountAllocated,
      })),
      ...allocations.map((allocation) => ({
        label: allocationLabel(allocation),
        amount: allocation.amountAllocated,
      })),
    ];
  }, [payment, allocations, openingAllocations]);

  const total = payment?.totalAmount ?? null;

  const { m, school } = useParentMessages();
  const parent = useParentContacts(payment ? [payment.studentId] : []).get(payment?.studentId ?? "");
  // What is left to pay is only true of the payment just made, never of an old receipt.
  const standing = trpc.fees.dashboard.student.useQuery(
    {
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      academicYearId: academicYear?.id ?? "",
      studentId: payment?.studentId ?? "",
    },
    { enabled: justRecorded && Boolean(payment && organizationId && schoolId && academicYear), staleTime: 0 },
  );
  const undone = ["bounced", "reversed", "cancelled"].includes(payment?.paymentStatus ?? "");
  const whatsapp = undone ? null : (parent?.whatsapp ?? null);
  const sendWhatsapp = () => {
    if (!payment || !whatsapp) return;
    openWhatsapp(
      whatsapp,
      m?.receipt({
        parent: parent?.name,
        child: studentName,
        school,
        amount: payment.totalAmount ?? payment.amount,
        receipt: payment.receiptNumber,
        date: payment.paymentDate,
        // A held class's balance isn't known until its earlier payments are in (ADR-113).
        balance: justRecorded && !standing.isFetching && !standing.data?.held ? (standing.data?.totals.dueNow ?? null) : null,
      }),
    );
  };
  const lateFee = payment?.lateFeeAmount ?? "0.00";
  const hasLateFee = (parseMoney(lateFee) ?? 0n) > 0n;

  const share = async () => {
    if (!payment) return;
    setShareError(null);
    try {
      await Share.share({
        title: copy.fees.receipt.shareTitle,
        message: buildReceiptText({
          schoolName: branchName ?? copy.fees.receipt.schoolFallback,
          receiptNumber: payment.receiptNumber,
          paymentDate: payment.paymentDate,
          studentName,
          className: classLine ?? "—",
          lines,
          amount: payment.amount,
          lateFee,
          discount: payment?.discountAmount ?? null,
          total: total ?? payment.amount,
          modeLabel: paymentModeLabel(payment.paymentMode),
          reference: payment.transactionReference,
          status: payment.paymentStatus,
        }),
      });
    } catch (cause) {
      setShareError(cause);
    }
  };

  // Straight to the share menu on the school's usual paper: WhatsApp in two taps.
  const sharePdf = async () => {
    if (!payment || !organizationId || !schoolId) return;
    setShareError(null);
    setSharingPdf(true);
    try {
      const document = await utils.fees.document.receipt.fetch(
        { organizationId, schoolId, id: payment.id },
        { staleTime: 0 },
      );
      await shareDocument(document, printWords.receiptTitle);
    } catch (cause) {
      setShareError(cause);
    } finally {
      setSharingPdf(false);
    }
  };

  const frame = (children: ReactNode, footerSlot?: ReactNode) => (
    <ScreenFrame
      title={copy.fees.receipt.title}
      meta={payment ? payment.receiptNumber : null}
      backAccessibilityLabel={copy.common.back}
      onRefresh={canRead ? () => void detail.refetch() : undefined}
      refreshing={detail.isRefetching}
      footer={footerSlot}
      titleTestID="fee-receipt-title"
    >
      {children}
    </ScreenFrame>
  );

  if (!canRead) {
    return frame(
      <EmptyState
        icon="lock"
        title={copy.fees.noAccessTitle}
        message={copy.fees.noAccessBody}
        testID="fee-receipt-denied"
      />,
    );
  }

  if (!ready || yearPending) {
    return frame(
      <View style={styles.skeletons}>
        <Skeleton height={180} />
        <Skeleton height={140} />
      </View>,
    );
  }

  if (!organizationId || !schoolId) {
    return frame(
      <EmptyState
        icon="school"
        title={copy.fees.noBranchTitle}
        message={copy.fees.noBranchBody}
        testID="fee-receipt-no-context"
      />,
    );
  }

  if (!paymentId) {
    return frame(
      <EmptyState
        icon="receipt"
        title={copy.fees.receipt.notFoundTitle}
        message={copy.fees.receipt.notFoundBody}
        testID="fee-receipt-missing"
      />,
    );
  }

  if (detail.isError) {
    return frame(
      <ErrorCard
        cause={detail.error}
        onRetry={() => void detail.refetch()}
        testID="fee-receipt-error"
      />,
    );
  }

  if (detail.isPending && !payment) {
    return frame(
      <View style={styles.skeletons}>
        <Skeleton height={180} />
        <Skeleton height={140} />
      </View>,
    );
  }

  if (!payment) {
    return frame(
      <EmptyState
        icon="receipt"
        title={copy.fees.receipt.notFoundTitle}
        message={copy.fees.receipt.notFoundBody}
        testID="fee-receipt-not-found"
      />,
    );
  }

  const statusNote =
    PAYMENT_STATUS_NOTE[payment.paymentStatus as PaymentStatus] ?? null;
  const statusTone =
    payment.paymentStatus === "bounced" || payment.paymentStatus === "reversed"
      ? "critical"
      : payment.paymentStatus === "cancelled"
        ? "neutral"
        : "caution";

  return frame(
    <View style={styles.body}>
      {justRecorded ? (
        <Card style={styles.recorded} testID="fee-receipt-recorded">
          <View style={styles.recordedBadge}>
            <AppIcon name="check" size={32} color={colors.accentDeep} />
          </View>
          <ThemedText variant="hero" numberOfLines={1} maxFontSizeMultiplier={1.15}>
            {formatMoney(total)}
          </ThemedText>
          <ThemedText variant="name" numberOfLines={2} style={styles.center}>
            {feesCopy.receipt.receivedFrom(studentName)}
          </ThemedText>
          <ThemedText variant="meta" style={styles.center}>
            {[paymentModeLabel(payment.paymentMode), formatReadableDate(payment.paymentDate), payment.receiptNumber].join(" · ")}
          </ThemedText>
          <View style={styles.recordedActions}>
            {whatsapp ? (
              <CapsuleButton
                title={whatsappCopy.receipt}
                icon="whatsapp"
                size="compact"
                onPress={sendWhatsapp}
                testID="fee-receipt-whatsapp"
              />
            ) : null}
            <CapsuleButton
              title={feesCopy.receipt.sharePdf}
              icon="share"
              variant={whatsapp ? "secondary" : "primary"}
              size="compact"
              loading={sharingPdf}
              onPress={() => void sharePdf()}
              testID="fee-receipt-share-pdf"
            />
            <CapsuleButton
              title={feesCopy.receipt.printIt}
              icon="print"
              variant="secondary"
              size="compact"
              onPress={() => setPrinting(true)}
              testID="fee-receipt-print-now"
            />
          </View>
        </Card>
      ) : null}
      <Card style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.heroText}>
            <ThemedText variant="sectionLabel">
              {copy.fees.receipt.receiptNumberLabel}
            </ThemedText>
            <ThemedText
              variant="title"
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              testID="fee-receipt-number"
            >
              {payment.receiptNumber}
            </ThemedText>
          </View>
          <PaymentStatusPill
            status={payment.paymentStatus}
            testID="fee-receipt-status"
          />
        </View>

        <View style={styles.heroStudent}>
          <ThemedText variant="name" numberOfLines={2}>
            {studentName}
          </ThemedText>
          {classLine ? (
            <ThemedText variant="meta">{classLine}</ThemedText>
          ) : null}
        </View>

        <View style={styles.heroTotal}>
          <ThemedText variant="sectionLabel">
            {copy.fees.receipt.totalLabel}
          </ThemedText>
          <ThemedText
            variant="hero"
            numberOfLines={1}
            maxFontSizeMultiplier={1.15}
            testID="fee-receipt-total"
          >
            {formatMoney(total)}
          </ThemedText>
        </View>

        {whatsapp && !justRecorded ? (
          <CapsuleButton
            title={whatsappCopy.receipt}
            icon="whatsapp"
            variant="secondary"
            size="compact"
            onPress={sendWhatsapp}
            testID="fee-receipt-whatsapp"
          />
        ) : null}

        {statusNote ? (
          <Notice
            tone={statusTone}
            message={statusNote}
            testID="fee-receipt-status-note"
          />
        ) : null}
      </Card>

      <SectionHead title={copy.fees.receipt.linesLabel} />
      <Card padless>
        {lines.length === 0 ? (
          <View style={styles.emptyLines}>
            <ThemedText variant="meta">
              {copy.fees.receipt.amountLabel}
            </ThemedText>
          </View>
        ) : (
          lines.map((line, index) => (
            <View
              key={`${line.label}-${index}`}
              style={[styles.line, index === 0 ? null : styles.divider]}
            >
              <ThemedText
                variant="body"
                numberOfLines={2}
                style={styles.lineLabel}
              >
                {line.label}
              </ThemedText>
              <ThemedText variant="numeric" numberOfLines={1}>
                {formatMoney(line.amount)}
              </ThemedText>
            </View>
          ))
        )}
      </Card>

      <Card style={styles.totals}>
        <View style={styles.totalRow}>
          <ThemedText variant="meta">
            {copy.fees.receipt.amountLabel}
          </ThemedText>
          <ThemedText variant="bodyStrong">
            {formatMoney(payment.amount)}
          </ThemedText>
        </View>
        {hasLateFee ? (
          <View style={styles.totalRow}>
            <ThemedText variant="meta">
              {copy.fees.receipt.lateFeeLabel}
            </ThemedText>
            <ThemedText variant="bodyStrong">{formatMoney(lateFee)}</ThemedText>
          </View>
        ) : null}
        <View style={[styles.totalRow, styles.grandTotal]}>
          <ThemedText variant="bodyStrong">
            {copy.fees.receipt.totalLabel}
          </ThemedText>
          <ThemedText variant="title">{formatMoney(total)}</ThemedText>
        </View>
        {/* Not money paid, so it sits below the sum rather than inside it. */}
        {payment.discountAmount && (parseMoney(payment.discountAmount) ?? 0n) > 0n ? (
          <View style={styles.totalRow}>
            <ThemedText variant="meta">{feesCopy.collect.discountGiven}</ThemedText>
            <ThemedText variant="bodyStrong">
              {formatMoney(payment.discountAmount)}
            </ThemedText>
          </View>
        ) : null}
      </Card>

      <SectionHead title={copy.fees.receipt.modeLabel} />
      <Card style={styles.facts}>
        <Fact
          label={copy.fees.receipt.modeLabel}
          value={paymentModeLabel(payment.paymentMode)}
        />
        <Fact
          label={copy.fees.receipt.dateLabel}
          value={formatReadableDate(payment.paymentDate)}
        />
        {payment.transactionReference ? (
          <Fact
            label={copy.fees.receipt.referenceLabel}
            value={payment.transactionReference}
          />
        ) : null}
        {payment.bankName ? (
          <Fact label={copy.fees.collect.bankLabel} value={payment.bankName} />
        ) : null}
        {payment.chequeDate ? (
          <Fact
            label={copy.fees.collect.chequeDateLabel}
            value={formatReadableDate(payment.chequeDate)}
          />
        ) : null}
        {payment.remarks ? (
          <Fact
            label={copy.fees.collect.remarksLabel}
            value={payment.remarks}
          />
        ) : null}
      </Card>

      <ThemedText variant="caption" style={styles.serverNote}>
        {copy.fees.receipt.serverIssued}
      </ThemedText>

      {shareError ? (
        <Notice
          tone="critical"
          message={copy.fees.receipt.shareError}
          testID="fee-receipt-share-error"
        />
      ) : null}

      {printing ? (
        <PrintSheet
          title={printWords.receiptTitle}
          onClose={() => setPrinting(false)}
          load={() =>
            utils.fees.document.receipt.fetch(
              { organizationId, schoolId, id: payment.id, layout: paper ?? undefined },
              { staleTime: 0 },
            )
          }
          testIDPrefix="fee-receipt-sheet"
          extraAction={
            <CapsuleButton
              title={printWords.sendAsText}
              variant="secondary"
              size="compact"
              onPress={() => {
                setPrinting(false);
                void share();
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
    <View style={styles.footerRow}>
      <CapsuleButton
        title={printWords.printOrShare}
        icon="print"
        variant="secondary"
        size="compact"
        onPress={() => setPrinting(true)}
        style={styles.footerButton}
        testID="fee-receipt-print"
      />
      <CapsuleButton
        title={copy.fees.receipt.done}
        size="compact"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/fees");
        }}
        style={styles.footerButton}
        testID="fee-receipt-done"
      />
    </View>,
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <ThemedText variant="meta" style={styles.factLabel}>
        {label}
      </ThemedText>
      <ThemedText variant="body" style={styles.factValue}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  recorded: {
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.xl,
  },
  recordedBadge: {
    width: 64,
    height: 64,
    marginBottom: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    textAlign: "center",
  },
  recordedActions: {
    alignSelf: "stretch",
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  body: {
    gap: spacing.lg,
  },
  skeletons: {
    gap: spacing.md,
  },
  hero: {
    gap: spacing.md,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  heroText: {
    flex: 1,
    gap: spacing.xxs,
  },
  heroStudent: {
    gap: spacing.xxs,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  heroTotal: {
    gap: spacing.xxs,
  },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  lineLabel: {
    flex: 1,
  },
  emptyLines: {
    padding: spacing.lg,
  },
  totals: {
    gap: spacing.sm,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  grandTotal: {
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  facts: {
    gap: spacing.sm,
  },
  fact: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  factLabel: {
    flexShrink: 0,
  },
  factValue: {
    flex: 1,
    textAlign: "right",
  },
  serverNote: {
    paddingHorizontal: spacing.xs,
  },
  footerRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  footerButton: {
    flex: 1,
  },
});
