import { useMemo, useState } from "react";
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
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { monthNameOf } from "../../lib/fees";
import { feesSetupCopy } from "../../lib/fees-setup-copy";
import { todayIso } from "../../lib/format";
import { parseMoney, sanitizeAmountInput } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import type { Tone } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { StudentPicker, type Picked } from "./student-picker";

type Head = inferRouterOutputs<AppRouter>["fees"]["head"]["list"][number];
type Service = inferRouterOutputs<AppRouter>["fees"]["subscription"]["list"][number];
const words = feesSetupCopy.services;
export type Done = { tone: Tone; message: string };

/**
 * One student starts a service: what it is, its price, and from when. With
 * `editing`, a running one is changed instead.
 */
export function ServiceSheet({
  student,
  onPick,
  editing,
  session,
  academicYearId,
  organizationId,
  schoolId,
  heads,
  billed,
  onClose,
  onDone,
}: {
  /** Without one yet, the sheet asks who it is for first. */
  student: Picked | null;
  onPick?: (student: Picked) => void;
  editing?: Service;
  session: { startDate: string; endDate: string };
  academicYearId: string;
  organizationId: string;
  schoolId: string;
  heads: Head[];
  /** Has a fee record this session, so the service becomes dues at once. */
  billed: boolean;
  onClose: () => void;
  onDone: (done: Done | null) => void;
}) {
  const [feeHeadId, setFeeHeadId] = useState<string | null>(editing?.feeHeadId ?? null);
  const [serviceDetail, setServiceDetail] = useState(editing?.serviceDetail ?? "");
  const [monthlyAmount, setMonthlyAmount] = useState(editing ? editing.monthlyAmount.replace(/\.00$/, "") : "");
  const [subscribedFrom, setSubscribedFrom] = useState(editing?.subscribedFrom ?? todayIso());
  const [hasEnd, setHasEnd] = useState(Boolean(editing?.subscribedTo));
  const [subscribedTo, setSubscribedTo] = useState(editing?.subscribedTo ?? todayIso());
  const months = useMemo(() => (editing ? changeMonths(editing.subscribedFrom, session) : []), [editing, session]);
  const [changeFrom, setChangeFrom] = useState(() => {
    const now = todayIso().slice(0, 7);
    return months.includes(now) ? now : (months.at(-1) ?? now);
  });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const create = trpc.fees.subscription.create.useMutation();
  const update = trpc.fees.subscription.update.useMutation();
  const utils = trpc.useUtils();

  const pending = create.isPending || update.isPending;
  const headName = heads.find((head) => head.id === feeHeadId)?.name ?? null;
  const monthly = parseMoney(monthlyAmount);
  const detail = serviceDetail.trim() || null;
  // Past months keep what they were billed, so ask from when only if something they show changes.
  const asksWhen = Boolean(editing) && billed && ((monthly !== null && monthly !== parseMoney(editing!.monthlyAmount)) || detail !== (editing!.serviceDetail ?? null));

  const headError =
    submitted && !feeHeadId ? copy.fees.setup.services.headRequired : undefined;
  const monthlyError =
    submitted && (monthly === null || monthly <= 0n)
      ? copy.fees.setup.services.amountError
      : undefined;
  const dateError =
    submitted && hasEnd && subscribedTo < subscribedFrom
      ? copy.fees.setup.services.dateError
      : undefined;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!feeHeadId || !student) return;
    if (monthly === null || monthly <= 0n) return;
    if (hasEnd && subscribedTo < subscribedFrom) return;

    try {
      const at = { organizationId, schoolId };
      const data = { serviceDetail: detail, monthlyAmount, subscribedFrom, subscribedTo: hasEnd ? subscribedTo : null };
      let done: Done = { tone: "positive", message: billed ? copy.fees.setup.services.subscribedBilled : copy.fees.setup.services.subscribedNotBilled };
      if (editing) {
        const { stayed } = await update.mutateAsync({ ...at, id: editing.id, data: { ...data, changeFrom } });
        done = { tone: "positive", message: stayed ? `${words.changed} ${words.stayed(stayed)}` : words.changed };
      } else {
        await create.mutateAsync({ ...at, data: { ...data, studentId: student.id, academicYearId, feeHeadId } });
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

  if (!student)
    return (
      <FormSheet title={words.pickTitle} onClose={onClose} testIDPrefix="fee-subscribe-sheet" footer={null}>
        <StudentPicker scope={{ organizationId, schoolId, academicYearId }} onPick={(next) => onPick?.(next)} />
      </FormSheet>
    );

  return (
    <FormSheet
      title={editing ? words.editTitle : copy.fees.setup.services.subscriptionSheetTitle}
      onClose={onClose}
      testIDPrefix="fee-subscribe-sheet"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={editing ? words.save : copy.fees.setup.services.subscribe}
            icon="check"
            size="compact"
            loading={pending}
            onPress={() => void submit()}
            testID="fee-subscribe-save"
          />
        </View>
      }
    >
      <ThemedText variant="name">{editing && headName ? `${student.name} · ${headName}` : student.name}</ThemedText>
      {!editing && heads.length === 0 ? (
        <Notice
          tone="caution"
          message={copy.fees.setup.services.headEmpty}
          testID="fee-subscribe-no-heads"
        />
      ) : null}

      {editing ? null : (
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
      )}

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

      {asksWhen ? (
        <View style={styles.when}>
          <SelectField
            label={words.changeFrom}
            valueLabel={monthNameOf(changeFrom)}
            placeholder={words.changeFrom}
            options={months.map((month) => ({ id: month, label: monthNameOf(month) }))}
            currentId={changeFrom}
            onSelect={setChangeFrom}
            testID="fee-subscribe-change-from"
          />
          <ThemedText variant="meta">{words.changeHelp}</ThemedText>
        </View>
      ) : null}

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

/** Months a change can start in: from the service's first month to next month, inside the session. */
function changeMonths(from: string, session: { startDate: string; endDate: string }): string[] {
  const first = (from > session.startDate ? from : session.startDate).slice(0, 7);
  const [y, m] = todayIso().split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const last = [next, session.endDate.slice(0, 7)].sort()[0]!;
  const out: string[] = [];
  let [year, month] = first.split("-").map(Number) as [number, number];
  for (let key = first; key <= last; key = `${year}-${String(month).padStart(2, "0")}`) {
    out.push(key);
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
  }
  return out.length ? out : [first];
}

const styles = StyleSheet.create({
  when: { gap: 6 },
  sheetFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
});
