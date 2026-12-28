import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { CapsuleButton } from "../../components/capsule-button";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { SelectField } from "../../components/select-field";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { parseMoney, sanitizeAmountInput } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import type { Done } from "./services-sheets";

type Year = inferRouterOutputs<AppRouter>["academic"]["year"]["list"][number];

/** One student's previous dues, with the session they are from and a note. */
export function OpeningSheet({
  studentId,
  studentName,
  academicYearId,
  organizationId,
  schoolId,
  originYears,
  onClose,
  onDone,
}: {
  studentId: string;
  studentName: string;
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
      <ThemedText variant="name">{studentName}</ThemedText>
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
