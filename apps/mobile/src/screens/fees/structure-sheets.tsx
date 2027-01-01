import { readBreakup, type BreakupRow } from "@repo/contracts/fee-breakup";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { CapsuleButton } from "../../components/capsule-button";
import { ChoicePills } from "../../components/choice-pills";
import { DateField } from "../../components/date-field";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { SelectField } from "../../components/select-field";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { feesCopy } from "../../lib/fees-copy";
import { feesSetupCopy } from "../../lib/fees-setup-copy";
import { feesWarningCopy } from "../../lib/fees-warning-copy";
import { todayIso } from "../../lib/format";
import { formatAmountDigits, formatMoney, parseMoney, sanitizeAmountInput, toInputAmount, toMoneyString } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { BreakupEditor } from "./breakup-editor";

type Fees = inferRouterOutputs<AppRouter>["fees"];
export type Structure = Fees["structure"]["byId"];
export type Line = Fees["structure"]["listLines"][number];
export type Period = Line["periods"][number];
export type Rule = Fees["structure"]["listLateFeeRules"][number];
type Head = Fees["head"]["list"][number];
export type Frequency = "monthly" | "quarterly" | "half_yearly" | "term_wise" | "once";
type RuleType = "flat" | "percentage" | "per_day";
type ApplyPer = "fee" | "month";
type RuleScope = "structure" | "school";

const FREQUENCY_ORDER: Frequency[] = ["monthly", "quarterly", "half_yearly", "term_wise", "once"];

/** A late fee in words: "₹50 for each late month". */
export function ruleWords(rule: { calculationType: string; value: string; applyPer: string }): string {
  const value = rule.calculationType === "percentage" ? `${formatAmountDigits(rule.value)}%` : formatMoney(rule.value);
  return feesSetupCopy.structure.rule(value, rule.calculationType, rule.applyPer);
}

/** "After 5 days, up to ₹100". */
export function ruleLimits(rule: { gracePeriodDays: number; maxLateFee: string | null }): string {
  const words = feesSetupCopy.structure;
  return [words.after(rule.gracePeriodDays), rule.maxLateFee ? words.upTo(formatMoney(rule.maxLateFee)) : null].filter(Boolean).join(", ");
}

/** The class's name, its sections, and Stop using. */
export function StructureEditSheet({
  structure,
  organizationId,
  schoolId,
  canRetire,
  onClose,
  onDone,
  onRetired,
}: {
  structure: Structure;
  organizationId: string;
  schoolId: string;
  canRetire: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  onRetired: () => void;
}) {
  const [name, setName] = useState(structure.name);
  const classSections = trpc.academic.section.list.useQuery({
    organizationId,
    schoolId,
    academicYearId: structure.academicYearId,
  });
  const linked = trpc.fees.structure.listSections.useQuery({
    organizationId,
    schoolId,
    id: structure.id,
  });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const chosen = picked ?? new Set(linked.data ?? []);
  const sectionRows = (classSections.data ?? []).filter(
    (row) => row.classId === structure.classId,
  );
  const setSections = trpc.fees.structure.setSections.useMutation();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const update = trpc.fees.structure.update.useMutation();
  const deactivate = trpc.fees.structure.deactivate.useMutation();
  const utils = trpc.useUtils();

  const pending = update.isPending || setSections.isPending || deactivate.isPending;
  const nameError =
    submitted && name.trim().length === 0
      ? copy.fees.setup.structures.nameRequired
      : undefined;

  const invalidate = async () => {
    await Promise.all([
      utils.fees.structure.list.invalidate(),
      utils.fees.structure.byId.invalidate(),
      utils.fees.dashboard.invalidate(),
    ]);
  };

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (name.trim().length === 0) return;
    try {
      await update.mutateAsync({
        organizationId,
        schoolId,
        id: structure.id,
        data: { name: name.trim() },
      });
      if (picked) {
        await setSections.mutateAsync({
          organizationId,
          schoolId,
          id: structure.id,
          sectionIds: [...picked],
        });
        await utils.fees.structure.listSections.invalidate();
      }
      await invalidate();
      onDone(copy.fees.setup.structures.updated);
    } catch (cause) {
      setError(cause);
    }
  };

  const retire = () => {
    Alert.alert(
      copy.fees.setup.structures.retireTitle,
      copy.fees.setup.structures.retireBody,
      [
        { text: copy.common.cancel, style: "cancel" },
        {
          text: copy.fees.setup.structures.retireConfirm,
          style: "destructive",
          onPress: () => {
            void (async () => {
              setError(null);
              try {
                await deactivate.mutateAsync({
                  organizationId,
                  schoolId,
                  id: structure.id,
                });
                await invalidate();
                onRetired();
              } catch (cause) {
                setError(cause);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <FormSheet
      title={copy.fees.setup.structures.editTitle}
      onClose={onClose}
      testIDPrefix="fee-structure-edit-sheet"
      footer={
        <View style={styles.sheetFooter}>
          {canRetire && structure.isActive ? (
            <CapsuleButton
              title={copy.fees.setup.structures.retireAction}
              variant="destructive"
              size="compact"
              onPress={retire}
              disabled={pending}
              testID="fee-structure-retire"
            />
          ) : null}
          <CapsuleButton
            title={copy.fees.setup.structures.save}
            icon="check"
            size="compact"
            loading={pending}
            onPress={() => void submit()}
            testID="fee-structure-save"
          />
        </View>
      }
    >
      <FormField
        label={copy.fees.setup.structures.nameLabel}
        value={name}
        onChangeText={setName}
        placeholder={copy.fees.setup.structures.namePlaceholder}
        error={nameError}
        maxLength={150}
        testID="fee-structure-edit-name"
      />

      {sectionRows.length > 0 ? (
        <View style={styles.periods}>
          <ThemedText variant="sectionLabel">{feesCopy.line.sectionsLabel}</ThemedText>
          <View style={styles.chips}>
            {sectionRows.map((section) => {
              const on = chosen.has(section.id);
              return (
                <Pressable
                  key={section.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={section.name}
                  onPress={() => {
                    const next = new Set(chosen);
                    if (on) next.delete(section.id);
                    else next.add(section.id);
                    setPicked(next);
                  }}
                  style={[styles.chip, on ? styles.chipOn : null]}
                  testID={`fee-structure-section-${section.id}`}
                >
                  <ThemedText
                    variant="meta"
                    color={on ? colors.accentDeep : colors.muted}
                  >
                    {section.name}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          <ThemedText variant="caption">{feesCopy.line.sectionsHelp}</ThemedText>
        </View>
      ) : null}

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-structure-edit-error"
        />
      ) : null}
    </FormSheet>
  );
}

export function LineSheet({
  structureId,
  academicYearId,
  line,
  organizationId,
  schoolId,
  heads,
  usedHeadIds,
  started,
  frequencyLocked = false,
  onClose,
  onDone,
}: {
  structureId: string;
  academicYearId: string;
  line?: Line;
  organizationId: string;
  schoolId: string;
  heads: Head[];
  usedHeadIds: Set<string>;
  /** The plan is already billing, so a new fee reaches students at once. */
  started: boolean;
  /** Billing has started, so how often it charges can't change (fee rules R1). */
  frequencyLocked?: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const words = feesCopy.line;
  const editing = Boolean(line);
  const [feeHeadId, setFeeHeadId] = useState<string | null>(
    line?.feeHeadId ?? null,
  );
  const [frequency, setFrequency] = useState<Frequency>(
    (line?.frequency as Frequency | undefined) ?? "monthly",
  );
  const [amount, setAmount] = useState(line ? toInputAmount(line.amount) : "");
  // Null: no breakup. Only a fee charged once can have one (ADR-133).
  const [parts, setParts] = useState<BreakupRow[] | null>(
    line?.breakup.length ? line.breakup.map((part) => ({ name: part.name, amount: toInputAmount(part.amount) })) : null,
  );
  const split = frequency === "once" && parts ? readBreakup(parts) : null;
  const price = split ? split.total : amount;
  const [whoPays, setWhoPays] = useState<"everyone" | "new_students">(
    (line?.whoPays as "everyone" | "new_students" | undefined) ?? "everyone",
  );
  const [picked, setPicked] = useState<Set<string> | null>(
    line && line.frequency === frequency
      ? new Set(line.periods.map((period) => period.periodKey))
      : null,
  );
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const addLine = trpc.fees.structure.addLine.useMutation();
  const updateLine = trpc.fees.structure.updateLine.useMutation();
  const utils = trpc.useUtils();

  const options = trpc.fees.structure.periodOptions.useQuery({
    organizationId,
    schoolId,
    academicYearId,
    frequency,
  });
  const settings = trpc.fees.settings.getSession.useQuery({
    organizationId,
    schoolId,
    academicYearId,
  });

  // New lines start from the months the school charges, set once in setup.
  const charged = settings.data?.chargedMonths ?? [];
  const optionKeys = (options.data ?? []).map((option) => option.key);
  // On a plan already billing, a month ticked by default would charge everyone
  // for time already gone: those wait for someone to tick them.
  const today = todayIso();
  const begun = new Set(
    started && !editing && frequency !== "once"
      ? (options.data ?? [])
          .filter((option) => option.startDate <= today)
          .map((option) => option.key)
      : [],
  );
  const selected =
    picked ??
    new Set(
      (frequency === "monthly" && charged.length > 0
        ? optionKeys.filter((key) => charged.includes(key))
        : optionKeys
      ).filter((key) => !begun.has(key)),
    );

  const [checking, setChecking] = useState(false);
  const pending = addLine.isPending || updateLine.isPending || checking;
  const parsed = parseMoney(price);
  const headOptions = heads
    .filter(
      (head) =>
        head.category !== "optional" &&
        (!usedHeadIds.has(head.id) || head.id === line?.feeHeadId),
    )
    .map((head) => ({ id: head.id, label: head.name }));
  const headName =
    heads.find((head) => head.id === feeHeadId)?.name ??
    (editing ? copy.fees.setup.structure.headUnknown : null);

  const onChooseHead = (id: string) => {
    setFeeHeadId(id);
    // A one-time fee type starts as a one-time line, and changing to a regular one
    // takes "once" off again, or tuition is billed a single time. Both can be changed.
    const oneTime = (headId: string | null) => heads.find((head) => head.id === headId)?.category === "one_time";
    if (!editing && oneTime(id) !== oneTime(feeHeadId)) {
      setFrequency(oneTime(id) ? "once" : "monthly");
      setPicked(null);
    }
  };

  const headError =
    submitted && !editing && !feeHeadId ? copy.fees.setup.structure.headRequired : undefined;
  const amountError =
    submitted && (parsed === null || parsed < 0n) ? words.amountError : undefined;
  const periodError = submitted && selected.size === 0 ? words.periodError : undefined;

  const keys = optionKeys.filter((key) => selected.has(key));
  const total =
    parsed !== null && parsed >= 0n && keys.length > 0 ? formatMoney(toMoneyString(parsed * BigInt(keys.length))) : null;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!editing && !feeHeadId) return;
    if (parsed === null || parsed < 0n || split?.problem || keys.length === 0) return;

    // Dues already made for a month taken off stay owed: say so first.
    if (line?.periods.some((period) => !selected.has(period.periodKey))) {
      setChecking(true);
      try {
        const warning = await utils.fees.beforeEdit.fetch(
          { organizationId, schoolId, edit: { kind: "drop_months", lineId: line.id, keep: keys } },
          { staleTime: 0 },
        );
        if (warning.students > 0) {
          Alert.alert(feesWarningCopy.dropTitle, feesWarningCopy.drop(warning), [
            { text: copy.common.cancel, style: "cancel" },
            { text: feesWarningCopy.saveAnyway, onPress: () => void save() },
          ]);
          return;
        }
      } catch (cause) {
        setError(cause);
        return;
      } finally {
        setChecking(false);
      }
    }
    await save();
  };

  const save = async () => {
    try {
      if (editing && line) {
        await updateLine.mutateAsync({
          organizationId,
          schoolId,
          id: line.id,
          data: { amount: price, frequency, whoPays, periodKeys: keys, breakup: split?.parts ?? [] },
        });
      } else if (feeHeadId) {
        await addLine.mutateAsync({
          organizationId,
          schoolId,
          id: structureId,
          data: { feeHeadId, amount: price, frequency, whoPays, periodKeys: keys, breakup: split?.parts ?? [] },
        });
      }
      await Promise.all([
        utils.fees.structure.listLines.invalidate(),
        utils.fees.structure.list.invalidate(),
        utils.fees.dashboard.invalidate(),
        utils.fees.correct.oldPrices.invalidate(),
      ]);
      onDone(
        editing
          ? copy.fees.setup.structure.lineUpdated
          : copy.fees.setup.structure.lineCreated,
      );
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FormSheet
      title={
        editing
          ? copy.fees.setup.structure.lineSheetEditTitle
          : copy.fees.setup.structure.lineSheetAddTitle
      }
      onClose={onClose}
      testIDPrefix="fee-line-sheet"
      footer={
        <View style={styles.sheetFooter}>
          {/* Beside Save: a long list would hide it anywhere else. */}
          {submitted && split?.problem ? (
            <ThemedText
              variant="meta"
              color={colors.tone.critical.fg}
              style={styles.splitText}
              accessibilityLiveRegion="polite"
              testID="fee-breakup-error"
            >
              {words.breakup.problem[split.problem]}
            </ThemedText>
          ) : null}
          <CapsuleButton
            title={copy.fees.setup.structure.lineSave}
            icon="check"
            size="compact"
            loading={pending}
            onPress={() => void submit()}
            testID="fee-line-save"
          />
        </View>
      }
    >
      <SelectField
        label={copy.fees.setup.structure.headLabel}
        valueLabel={headName}
        placeholder={copy.fees.setup.structure.headPlaceholder}
        options={headOptions}
        currentId={feeHeadId ?? ""}
        onSelect={onChooseHead}
        error={headError}
        disabled={editing}
        testID="fee-line-head"
      />

      <ChoicePills
        label={words.howOften}
        value={frequency}
        options={(frequencyLocked ? [frequency] : FREQUENCY_ORDER).map((value) => ({
          value,
          label: words.frequencies[value],
        }))}
        help={frequencyLocked ? words.frequencyLocked : undefined}
        onChange={(next) => {
          if (frequencyLocked) return;
          setFrequency(next);
          setPicked(null);
        }}
        testIDPrefix="fee-line-frequency"
      />

      {split ? (
        <View style={styles.split} testID="fee-line-amount-locked">
          <View style={styles.splitText}>
            <ThemedText variant="caption">{words.amountLabel[frequency]}</ThemedText>
            <ThemedText variant="meta">
              {(parseMoney(amount) ?? 0n) > 0n && parseMoney(amount) !== parsed
                ? words.breakup.was(formatMoney(amount))
                : words.breakup.locked}
            </ThemedText>
          </View>
          <ThemedText variant="name">{formatMoney(split.total)}</ThemedText>
        </View>
      ) : (
        <FormField
          label={words.amountLabel[frequency]}
          value={amount}
          onChangeText={(next) => setAmount(sanitizeAmountInput(next))}
          placeholder="1000"
          keyboardType="decimal-pad"
          error={amountError}
          maxLength={11}
          testID="fee-line-amount"
        />
      )}

      {frequency === "once" ? (
        parts ? (
          <BreakupEditor
            rows={parts}
            onChange={setParts}
            onRemove={() => {
              if (split?.parts.length) setAmount(toInputAmount(split.total));
              setParts(null);
            }}
          />
        ) : (
          <CapsuleButton
            title={words.breakup.add}
            icon="add"
            variant="secondary"
            size="compact"
            onPress={() => setParts([])}
            style={styles.start}
            testID="fee-breakup-add"
          />
        )
      ) : null}

      {frequency !== "once" ? (
        <View style={styles.periods}>
          <ThemedText variant="sectionLabel">{words.periodsLabel[frequency]}</ThemedText>
          {begun.size > 0 ? (
            <ThemedText variant="meta" testID="fee-line-begun">
              {feesWarningCopy.newLineBegun}
            </ThemedText>
          ) : null}
          <View style={styles.chips}>
            {(options.data ?? []).map((option) => {
              const on = selected.has(option.key);
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={option.label}
                  onPress={() => {
                    const next = new Set(selected);
                    if (on) next.delete(option.key);
                    else next.add(option.key);
                    setPicked(next);
                  }}
                  style={[styles.chip, on ? styles.chipOn : null]}
                  testID={`fee-line-period-${option.key}`}
                >
                  <ThemedText
                    variant="meta"
                    numberOfLines={1}
                    color={on ? colors.accentDeep : colors.muted}
                  >
                    {frequency === "monthly"
                      ? option.label.slice(0, 3)
                      : option.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          {periodError ? (
            <ThemedText variant="meta" color={colors.tone.critical.fg}>
              {periodError}
            </ThemedText>
          ) : null}
          {total ? (
            <ThemedText variant="meta" testID="fee-line-total">
              {words.total(keys.length, total)}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      <ChoicePills
        label={words.whoPays}
        value={whoPays}
        options={[
          { value: "everyone", label: words.whoPaysEveryone },
          { value: "new_students", label: words.whoPaysNew },
        ]}
        onChange={setWhoPays}
        help={words.whoPaysHelp}
        testIDPrefix="fee-line-who-pays"
      />

      {started && !editing && frequency === "once" ? (
        <Notice
          tone="caution"
          message={
            whoPays === "new_students" ? feesWarningCopy.newLineOnceNew : feesWarningCopy.newLineOnce
          }
          testID="fee-line-once-now"
        />
      ) : null}

      {editing ? (
        <ThemedText variant="caption" style={styles.hint}>
          {words.editHint}
        </ThemedText>
      ) : null}

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-line-sheet-error"
        />
      ) : null}
    </FormSheet>
  );
}

/** One row of a schedule: "₹1,200 from October" or a different due date. */
export function PeriodSheet({
  name,
  period,
  locked,
  organizationId,
  schoolId,
  onClose,
  onDone,
}: {
  /** The fee this month's amount belongs to. */
  name: string;
  period: Line["periods"][number];
  /** The fee has a breakup, so its amount is changed there. */
  locked: boolean;
  organizationId: string;
  schoolId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const words = feesCopy.line;
  const [amount, setAmount] = useState(toInputAmount(period.amount));
  const [dueDate, setDueDate] = useState(period.dueDate);
  const [error, setError] = useState<unknown>(null);
  const update = trpc.fees.structure.updatePeriod.useMutation();
  const utils = trpc.useUtils();

  const submit = async () => {
    setError(null);
    try {
      await update.mutateAsync({
        organizationId,
        schoolId,
        id: period.id,
        data: { ...(locked ? {} : { amount }), dueDate },
      });
      await Promise.all([
        utils.fees.structure.listLines.invalidate(),
        utils.fees.dashboard.invalidate(),
        utils.fees.correct.oldPrices.invalidate(),
      ]);
      onDone(words.periodSaved);
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FormSheet
      title={`${name}, ${period.label}`}
      onClose={onClose}
      testIDPrefix="fee-period-sheet"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={copy.fees.setup.structure.lineSave}
            icon="check"
            size="compact"
            loading={update.isPending}
            onPress={() => void submit()}
            testID="fee-period-save"
          />
        </View>
      }
    >
      <FormField
        label={words.periodAmount}
        value={amount}
        onChangeText={(next) => setAmount(sanitizeAmountInput(next))}
        keyboardType="decimal-pad"
        maxLength={11}
        editable={!locked}
        help={locked ? words.breakup.locked : undefined}
        testID="fee-period-amount"
      />
      <DateField
        label={words.periodDue}
        value={dueDate}
        onChange={setDueDate}
        testID="fee-period-due"
      />
      <ThemedText variant="caption" style={styles.hint}>
        {words.editHint}
      </ThemedText>
      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-period-error"
        />
      ) : null}
    </FormSheet>
  );
}

export function RuleSheet({
  structureId,
  organizationId,
  schoolId,
  onClose,
  onDone,
}: {
  structureId: string;
  organizationId: string;
  schoolId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [type, setType] = useState<RuleType>("flat");
  const [value, setValue] = useState("");
  const [grace, setGrace] = useState("0");
  const [max, setMax] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso());
  const [hasEnd, setHasEnd] = useState(false);
  const [effectiveTo, setEffectiveTo] = useState(todayIso());
  const [scope, setScope] = useState<RuleScope>("structure");
  const [applyPer, setApplyPer] = useState<ApplyPer>("month");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const addRule = trpc.fees.structure.addLateFeeRule.useMutation();
  const utils = trpc.useUtils();

  const parsedValue = parseMoney(value);
  const parsedMax = max.trim().length > 0 ? parseMoney(max) : null;
  const graceDays = /^\d+$/.test(grace) ? Number(grace) : null;

  const valueError =
    submitted && (parsedValue === null || parsedValue <= 0n)
      ? copy.fees.setup.structure.ruleValueError
      : undefined;
  const graceError =
    submitted && (graceDays === null || graceDays > 365)
      ? copy.fees.setup.structure.graceError
      : undefined;
  const needsMax = type === "per_day" && max.trim().length === 0;
  const maxError = !submitted
    ? undefined
    : needsMax
      ? feesSetupCopy.structure.needMax
      : max.trim().length > 0 && (parsedMax === null || parsedMax <= 0n)
        ? copy.fees.setup.structure.maxError
        : undefined;
  const dateError =
    submitted && hasEnd && effectiveTo < effectiveFrom
      ? copy.fees.setup.structure.ruleDateError
      : undefined;

  const valueLabel =
    type === "percentage"
      ? copy.fees.setup.structure.ruleValuePercent
      : type === "per_day"
        ? copy.fees.setup.structure.ruleValuePerDay
        : copy.fees.setup.structure.ruleValueFlat;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (parsedValue === null || parsedValue <= 0n) return;
    if (graceDays === null || graceDays > 365 || needsMax) return;
    if (max.trim().length > 0 && (parsedMax === null || parsedMax <= 0n)) {
      return;
    }
    if (hasEnd && effectiveTo < effectiveFrom) return;

    try {
      await addRule.mutateAsync({
        organizationId,
        schoolId,
        data: {
          feeStructureId: scope === "structure" ? structureId : null,
          calculationType: type,
          applyPer,
          value,
          gracePeriodDays: graceDays,
          maxLateFee: max.trim().length > 0 ? max : null,
          effectiveFrom,
          effectiveTo: hasEnd ? effectiveTo : null,
        },
      });
      await utils.fees.structure.listLateFeeRules.invalidate();
      onDone(copy.fees.setup.structure.ruleCreated);
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FormSheet
      title={copy.fees.setup.structure.ruleSheetTitle}
      onClose={onClose}
      testIDPrefix="late-rule-sheet"
      footer={
        <View style={styles.sheetFooter}>
          <CapsuleButton
            title={copy.fees.setup.structure.ruleSave}
            icon="check"
            size="compact"
            loading={addRule.isPending}
            onPress={() => void submit()}
            testID="late-rule-save"
          />
        </View>
      }
    >
      <ChoicePills
        label={copy.fees.setup.structure.ruleTypeLabel}
        value={type}
        options={(["flat", "percentage", "per_day"] as const).map((next) => ({
          value: next,
          label: copy.fees.setup.structure.ruleTypes[next],
        }))}
        onChange={setType}
        testIDPrefix="late-rule-type"
      />

      <FormField
        label={valueLabel}
        value={value}
        onChangeText={(next) => setValue(sanitizeAmountInput(next))}
        placeholder={type === "percentage" ? "5" : "500"}
        keyboardType="decimal-pad"
        suffix={
          type === "percentage"
            ? copy.fees.setup.structure.valueSuffix
            : undefined
        }
        help={copy.fees.setup.structure.ruleValueHelp}
        error={valueError}
        maxLength={10}
        testID="late-rule-value"
      />

      <ChoicePills
        label={feesCopy.line.applyPerLabel}
        value={applyPer}
        options={[
          { value: "month", label: feesCopy.line.applyPerMonth },
          { value: "fee", label: feesCopy.line.applyPerFee },
        ]}
        onChange={setApplyPer}
        help={feesCopy.line.applyPerHelp}
        testIDPrefix="late-rule-apply-per"
      />

      <FormField
        label={copy.fees.setup.structure.graceLabel}
        value={grace}
        onChangeText={(next) => setGrace(next.replace(/[^\d]/g, ""))}
        keyboardType="number-pad"
        help={copy.fees.setup.structure.graceHelp}
        error={graceError}
        maxLength={3}
        testID="late-rule-grace"
      />

      <FormField
        label={copy.fees.setup.structure.maxLabel}
        value={max}
        onChangeText={(next) => setMax(sanitizeAmountInput(next))}
        keyboardType="decimal-pad"
        help={copy.fees.setup.structure.maxHelp}
        error={maxError}
        maxLength={10}
        testID="late-rule-max"
      />

      <DateField
        label={copy.fees.setup.structure.effectiveFromLabel}
        value={effectiveFrom}
        onChange={setEffectiveFrom}
        testID="late-rule-from"
      />

      <SwitchRow
        label={copy.fees.setup.structure.ruleHasEnd}
        value={hasEnd}
        onChange={setHasEnd}
        testID="late-rule-has-end"
      />

      {hasEnd ? (
        <DateField
          label={copy.fees.setup.structure.effectiveToLabel}
          value={effectiveTo}
          onChange={setEffectiveTo}
          error={dateError}
          minimumDate={effectiveFrom}
          testID="late-rule-to"
        />
      ) : null}

      <ChoicePills
        label={copy.fees.setup.structure.scopeLabel}
        value={scope}
        options={[
          { value: "structure", label: copy.fees.setup.structure.scopeThis },
          { value: "school", label: copy.fees.setup.structure.scopeSchool },
        ]}
        onChange={setScope}
        help={copy.fees.setup.structure.scopeHelp}
        testIDPrefix="late-rule-scope"
      />

      {parsedValue !== null && parsedValue > 0n && graceDays !== null ? (
        <Notice
          tone="neutral"
          title={feesSetupCopy.structure.example}
          message={`${ruleWords({ calculationType: type, value, applyPer })}. ${ruleLimits({ gracePeriodDays: graceDays, maxLateFee: parsedMax && parsedMax > 0n ? max : null })}.`}
          testID="late-rule-example"
        />
      ) : null}

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="late-rule-sheet-error"
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  split: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md },
  splitText: { flex: 1, minWidth: 0 },
  start: { alignSelf: "flex-start", marginTop: spacing.sm },
  hint: { paddingHorizontal: spacing.xs },
  periods: { gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { minHeight: 40, minWidth: 52, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm, borderRadius: radius.full, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  sheetFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
});
