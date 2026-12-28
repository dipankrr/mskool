import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { CapsuleButton } from "../../components/capsule-button";
import { DateField } from "../../components/date-field";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { SelectField } from "../../components/select-field";
import { SwitchRow } from "../../components/switch-row";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { todayIso } from "../../lib/format";
import { parseMoney, sanitizeAmountInput } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import type { Tone } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";

type Head = inferRouterOutputs<AppRouter>["fees"]["head"]["list"][number];
type Year = inferRouterOutputs<AppRouter>["academic"]["year"]["list"][number];
export type Done = { tone: Tone; message: string };

/** One student starts a service: what it is, its price, and from when. */
export function SubscribeSheet({
  studentId,
  academicYearId,
  organizationId,
  schoolId,
  heads,
  assignmentId,
  canGenerate,
  onClose,
  onDone,
}: {
  studentId: string;
  academicYearId: string;
  organizationId: string;
  schoolId: string;
  heads: Head[];
  assignmentId: string | null;
  canGenerate: boolean;
  onClose: () => void;
  onDone: (done: Done | null) => void;
}) {
  const [feeHeadId, setFeeHeadId] = useState<string | null>(null);
  const [serviceDetail, setServiceDetail] = useState("");
  const [monthlyAmount, setMonthlyAmount] = useState("");
  const [annualAmount, setAnnualAmount] = useState("");
  const [subscribedFrom, setSubscribedFrom] = useState(todayIso());
  const [hasEnd, setHasEnd] = useState(false);
  const [subscribedTo, setSubscribedTo] = useState(todayIso());
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const create = trpc.fees.subscription.create.useMutation();
  const generate = trpc.fees.assignment.generateInstallments.useMutation();
  const utils = trpc.useUtils();

  const pending = create.isPending || generate.isPending;
  const headName = heads.find((head) => head.id === feeHeadId)?.name ?? null;
  const monthly = parseMoney(monthlyAmount);
  const annual = parseMoney(annualAmount);

  const headError =
    submitted && !feeHeadId ? copy.fees.setup.services.headRequired : undefined;
  const monthlyError =
    submitted && (monthly === null || monthly <= 0n)
      ? copy.fees.setup.services.amountError
      : undefined;
  const annualError =
    submitted && (annual === null || annual <= 0n)
      ? copy.fees.setup.services.amountError
      : undefined;
  const dateError =
    submitted && hasEnd && subscribedTo < subscribedFrom
      ? copy.fees.setup.services.dateError
      : undefined;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!feeHeadId) return;
    if (monthly === null || monthly <= 0n) return;
    if (annual === null || annual <= 0n) return;
    if (hasEnd && subscribedTo < subscribedFrom) return;

    try {
      await create.mutateAsync({
        organizationId,
        schoolId,
        data: {
          studentId,
          academicYearId,
          feeHeadId,
          serviceDetail:
            serviceDetail.trim().length > 0 ? serviceDetail.trim() : null,
          monthlyAmount,
          annualAmount,
          subscribedFrom,
          subscribedTo: hasEnd ? subscribedTo : null,
        },
      });

      let done: Done = {
        tone: "positive",
        message: copy.fees.setup.services.subscribedNotBilled,
      };

      if (assignmentId && canGenerate) {
        try {
          await generate.mutateAsync({
            organizationId,
            schoolId,
            id: assignmentId,
          });
          done = {
            tone: "positive",
            message: copy.fees.setup.services.subscribedBilled,
          };
        } catch {
          done = {
            tone: "caution",
            message: copy.fees.setup.services.subscribedGenerateFailed,
          };
        }
      }

      await Promise.all([
        utils.fees.subscription.list.invalidate(),
        utils.fees.matrix.list.invalidate(),
        utils.fees.matrix.cell.invalidate(),
        utils.fees.installment.dues.invalidate(),
        utils.fees.dashboard.invalidate(),
      ]);
      onDone(done);
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FormSheet
      title={copy.fees.setup.services.subscriptionSheetTitle}
      onClose={onClose}
      testIDPrefix="fee-subscribe-sheet"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={copy.fees.setup.services.subscribe}
            icon="check"
            size="compact"
            loading={pending}
            onPress={() => void submit()}
            testID="fee-subscribe-save"
          />
        </View>
      }
    >
      {heads.length === 0 ? (
        <Notice
          tone="caution"
          message={copy.fees.setup.services.headEmpty}
          testID="fee-subscribe-no-heads"
        />
      ) : null}

      <SelectField
        label={copy.fees.setup.services.headLabel}
        valueLabel={headName}
        placeholder={copy.fees.setup.services.headPlaceholder}
        options={heads.map((head) => ({ id: head.id, label: head.name }))}
        currentId={feeHeadId ?? ""}
        onSelect={setFeeHeadId}
        error={headError}
        testID="fee-subscribe-head"
      />

      <FormField
        label={copy.fees.setup.services.detailLabel}
        value={serviceDetail}
        onChangeText={setServiceDetail}
        placeholder={copy.fees.setup.services.detailPlaceholder}
        maxLength={255}
        testID="fee-subscribe-detail"
      />

      <FormField
        label={copy.fees.setup.services.monthlyAmountLabel}
        value={monthlyAmount}
        onChangeText={(next) => setMonthlyAmount(sanitizeAmountInput(next))}
        placeholder="1500"
        keyboardType="decimal-pad"
        error={monthlyError}
        maxLength={10}
        testID="fee-subscribe-monthly"
      />

      <FormField
        label={copy.fees.setup.services.annualAmountLabel}
        value={annualAmount}
        onChangeText={(next) => setAnnualAmount(sanitizeAmountInput(next))}
        placeholder="18000"
        keyboardType="decimal-pad"
        error={annualError}
        maxLength={10}
        testID="fee-subscribe-annual"
      />

      <DateField
        label={copy.fees.setup.services.fromLabel}
        value={subscribedFrom}
        onChange={setSubscribedFrom}
        testID="fee-subscribe-from"
      />

      <SwitchRow
        label={copy.fees.setup.services.toLabel}
        value={hasEnd}
        onChange={setHasEnd}
        help={copy.fees.setup.services.toHelp}
        testID="fee-subscribe-has-end"
      />

      {hasEnd ? (
        <DateField
          label={copy.fees.setup.services.toLabel}
          value={subscribedTo}
          onChange={setSubscribedTo}
          error={dateError}
          minimumDate={subscribedFrom}
          testID="fee-subscribe-to"
        />
      ) : null}

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-subscribe-error"
        />
      ) : null}
    </FormSheet>
  );
}

export function OpeningSheet({
  studentId,
  academicYearId,
  organizationId,
  schoolId,
  originYears,
  onClose,
  onDone,
}: {
  studentId: string;
  academicYearId: string;
  organizationId: string;
  schoolId: string;
  originYears: Year[];
  onClose: () => void;
  onDone: (done: Done | null) => void;
}) {
  const [originId, setOriginId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const record = trpc.fees.ledger.recordOpeningBalance.useMutation();
  const utils = trpc.useUtils();

  const parsed = parseMoney(amount);
  const originName =
    originYears.find((year) => year.id === originId)?.name ?? null;

  const originError =
    submitted && !originId
      ? copy.fees.setup.services.originRequired
      : undefined;
  const amountError =
    submitted && (parsed === null || parsed <= 0n)
      ? copy.fees.setup.services.openingAmountError
      : undefined;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!originId) return;
    if (parsed === null || parsed <= 0n) return;

    try {
      await record.mutateAsync({
        organizationId,
        schoolId,
        data: {
          studentId,
          academicYearId,
          originAcademicYearId: originId,
          amount,
          description:
            description.trim().length > 0 ? description.trim() : null,
        },
      });
      await Promise.all([
        utils.fees.ledger.listOpeningBalances.invalidate(),
        utils.fees.ledger.list.invalidate(),
        utils.fees.matrix.list.invalidate(),
        utils.fees.matrix.cell.invalidate(),
        utils.fees.installment.dues.invalidate(),
        utils.fees.dashboard.invalidate(),
      ]);
      onDone({
        tone: "positive",
        message: copy.fees.setup.services.recorded,
      });
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FormSheet
      title={copy.fees.setup.services.openingSheetTitle}
      onClose={onClose}
      testIDPrefix="fee-opening-sheet"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={copy.fees.setup.services.recordBalance}
            icon="check"
            size="compact"
            loading={record.isPending}
            onPress={() => void submit()}
            testID="fee-opening-save"
          />
        </View>
      }
    >
      {originYears.length === 0 ? (
        <Notice
          tone="caution"
          message={copy.fees.setup.services.originNone}
          testID="fee-opening-no-origin"
        />
      ) : null}

      <SelectField
        label={copy.fees.setup.services.originLabel}
        valueLabel={originName}
        placeholder={copy.fees.setup.services.originPlaceholder}
        options={originYears.map((year) => ({
          id: year.id,
          label: year.name,
        }))}
        currentId={originId ?? ""}
        onSelect={setOriginId}
        error={originError}
        testID="fee-opening-origin"
      />

      <FormField
        label={copy.fees.setup.services.amountLabel}
        value={amount}
        onChangeText={(next) => setAmount(sanitizeAmountInput(next))}
        placeholder="12000"
        keyboardType="decimal-pad"
        error={amountError}
        maxLength={10}
        testID="fee-opening-amount"
      />

      <FormField
        label={copy.fees.setup.services.descriptionLabel}
        value={description}
        onChangeText={setDescription}
        placeholder={copy.fees.setup.services.descriptionPlaceholder}
        maxLength={255}
        testID="fee-opening-description"
      />

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-opening-error"
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  sheetFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
});
