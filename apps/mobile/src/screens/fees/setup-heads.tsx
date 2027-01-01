import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";
import type { ReactNode } from "react";
import { useLocalSearchParams } from "expo-router";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ChoicePills } from "../../components/choice-pills";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { feesSetupCopy } from "../../lib/fees-setup-copy";
import { feesWarningCopy } from "../../lib/fees-warning-copy";
import { formatAmountDigits, parseMoney, sanitizeAmountInput } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { BookPage, cardStyle, TopPill } from "./books/ui";
import { GroupHead } from "./setup-parts";

const words = feesSetupCopy.heads;
type Head = inferRouterOutputs<AppRouter>["fees"]["head"]["list"][number];
type HeadCategory = Head["category"];

const CATEGORY_ORDER = ["regular", "one_time", "optional", "fine"] as const satisfies readonly HeadCategory[];
const GROUPS: { id: HeadCategory; icon: AppIconName; tint: { fg: string; bg: string } }[] = [
  { id: "regular", icon: "students", tint: colors.entry.in },
  { id: "one_time", icon: "receipt", tint: colors.blueTile },
  { id: "optional", icon: "bus", tint: colors.entry.off },
  { id: "fine", icon: "warning", tint: colors.entry.added },
  { id: "refundable", icon: "swap", tint: colors.entry.none },
];

/**
 * The names a school gives its fees, grouped by who pays them
 * (`docs/design/mobile/prototype/fees-more-screens.html`).
 *
 * A fee type is retired, never deleted: old bills and ledger rows keep
 * pointing at it. `head.list` returns the ones in use only.
 */
export function FeeHeadsScreen() {
  const { organizationId, schoolId, academicYear, ready, yearPending } = useActiveContext();
  const { has } = usePermissions();
  const canRead = has("fee_head:read");
  const canCreate = has("fee_head:create");
  const canUpdate = has("fee_head:update");
  const { create } = useLocalSearchParams<{ create?: string }>();

  const [sheet, setSheet] = useState<{ mode: "create" } | { mode: "edit"; head: Head } | null>(
    // The sidebar's "Add a fee head" lands here with the sheet already open.
    () => (create === "1" && canCreate ? { mode: "create" } : null),
  );
  const [notice, setNotice] = useState<string | null>(null);

  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  const enabled = ready && canRead && Boolean(organizationId && schoolId);
  const list = trpc.fees.head.list.useQuery(scope, { enabled });
  // Where each is used. Without the right to see it, the names still show.
  const desk = trpc.fees.dashboard.setupDesk.useQuery({ ...scope, academicYearId: academicYear?.id ?? "" }, { enabled: enabled && has("fee_structure:read") && Boolean(academicYear), staleTime: 30_000 });
  const use = useMemo(() => (desk.data ? new Map(desk.data.headUse.map((row) => [row.feeHeadId, row])) : null), [desk.data]);

  const plain = (body: ReactNode) => (
    <ScreenFrame title={copy.fees.setup.heads.title} backAccessibilityLabel={copy.common.back} titleTestID="fee-heads-title">
      {body}
    </ScreenFrame>
  );
  if (!canRead) return plain(<EmptyState icon="lock" title={copy.fees.setup.deniedTitle} message={copy.fees.setup.deniedBody} testID="fee-heads-denied" />);
  if (ready && !yearPending && (!organizationId || !schoolId)) return plain(<EmptyState icon="school" title={copy.fees.noBranchTitle} message={copy.fees.noBranchBody} testID="fee-heads-no-branch" />);

  const heads = list.data ?? [];
  const groups = GROUPS.map((group) => ({ ...group, rows: heads.filter((head) => head.category === group.id) })).filter((group) => group.rows.length > 0);
  const add = () => setSheet({ mode: "create" });

  return (
    <>
      <BookPage
        title={copy.fees.setup.heads.title}
        actions={canCreate ? <TopPill label={words.add} say={copy.fees.setup.heads.add} icon="add" onPress={add} testID="fee-heads-add" /> : null}
        head={
          <View style={styles.head}>
            {notice ? <Notice tone="positive" message={notice} testID="fee-heads-notice" /> : null}
            {list.isError && !list.data ? (
              <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="fee-heads-error" />
            ) : !list.data ? (
              <>
                <Skeleton height={190} />
                <Skeleton height={130} />
              </>
            ) : heads.length === 0 ? (
              <EmptyState icon="fees" title={copy.fees.setup.heads.emptyTitle} message={copy.fees.setup.heads.emptyBody} testID="fee-heads-empty">
                {canCreate ? <CapsuleButton title={copy.fees.setup.heads.add} icon="add" variant="secondary" size="compact" onPress={add} testID="fee-heads-empty-add" /> : null}
              </EmptyState>
            ) : null}
          </View>
        }
        days={groups}
        dayKey={(group) => group.id}
        renderDay={(group) => (
          <View style={cardStyle} testID={`fee-heads-group-${group.id}`}>
            <GroupHead icon={group.icon} tint={group.tint} title={words.groups[group.id].title} sub={words.groups[group.id].sub} />
            {group.rows.map((head) => (
              <HeadRow key={head.id} head={head} use={use ? (use.get(head.id) ?? NOT_USED) : null} onPress={canUpdate ? () => setSheet({ mode: "edit", head }) : undefined} />
            ))}
          </View>
        )}
        onRefresh={enabled ? () => void Promise.all([list.refetch(), desk.refetch()]) : undefined}
        refreshing={list.isRefetching}
        testID="fee-heads"
      />
      {sheet && organizationId && schoolId ? (
        <HeadSheet
          mode={sheet.mode}
          head={sheet.mode === "edit" ? sheet.head : undefined}
          organizationId={organizationId}
          schoolId={schoolId}
          canRetire={canUpdate}
          onClose={() => setSheet(null)}
          onDone={(message) => {
            setSheet(null);
            setNotice(message);
          }}
        />
      ) : null}
    </>
  );
}

const NOT_USED = { structures: 0, services: 0 };

function HeadRow({ head, use, onPress }: { head: Head; use: { structures: number; services: number } | null; onPress?: () => void }) {
  const tax = head.taxPercentage && parseMoney(head.taxPercentage) !== null ? formatAmountDigits(head.taxPercentage) : null;
  const facts = [head.partOfAdmission ? words.admission : null, head.shortCode, head.isTaxable ? words.gst(tax) : null].filter(Boolean).join(" · ");
  const uses = use ? [use.structures > 0 ? words.used(use.structures) : null, use.services > 0 ? words.students(use.services) : null].filter(Boolean).join(", ") : null;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      testID={`fee-head-row-${head.id}`}
    >
      <View style={styles.grow}>
        <ThemedText variant="name" numberOfLines={2} maxFontSizeMultiplier={1.4}>
          {head.name}
        </ThemedText>
        {facts ? <ThemedText variant="meta">{facts}</ThemedText> : null}
        {head.description ? (
          <ThemedText variant="meta" numberOfLines={2}>
            {head.description}
          </ThemedText>
        ) : null}
      </View>
      {uses === null ? null : (
        <ThemedText variant="meta" color={uses ? colors.muted : colors.tone.caution.fg} style={styles.use}>
          {uses || words.unused}
        </ThemedText>
      )}
      {onPress ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : null}
    </Pressable>
  );
}

function HeadSheet({
  mode,
  head,
  organizationId,
  schoolId,
  canRetire,
  onClose,
  onDone,
}: {
  mode: "create" | "edit";
  head?: Head;
  organizationId: string;
  schoolId: string;
  canRetire: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(head?.name ?? "");
  const [shortCode, setShortCode] = useState(head?.shortCode ?? "");
  const [description, setDescription] = useState(head?.description ?? "");
  const [category, setCategory] = useState<HeadCategory>(
    (head?.category as HeadCategory | undefined) ?? "regular",
  );
  // Only a fee paid once can be one of the admission fees (ADR-133).
  const [admission, setAdmission] = useState(head?.partOfAdmission ?? false);
  const [isTaxable, setIsTaxable] = useState(head?.isTaxable ?? false);
  const [tax, setTax] = useState(
    head?.taxPercentage ? head.taxPercentage.replace(/\.00$/, "") : "",
  );
  // Open when any of it is filled in, so nothing saved is out of sight.
  const [more, setMore] = useState(Boolean(head?.shortCode || head?.description || head?.isTaxable));
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const create = trpc.fees.head.create.useMutation();
  const update = trpc.fees.head.update.useMutation();
  const deactivate = trpc.fees.head.deactivate.useMutation();
  const utils = trpc.useUtils();

  const [checking, setChecking] = useState(false);
  const pending =
    create.isPending || update.isPending || deactivate.isPending || checking;

  const taxValue = parseMoney(tax);
  const nameError =
    submitted && name.trim().length === 0
      ? copy.fees.setup.heads.nameRequired
      : undefined;
  const taxError =
    submitted &&
    isTaxable &&
    (taxValue === null || taxValue < 0n || taxValue > 10000n)
      ? copy.fees.setup.heads.taxError
      : undefined;

  const invalidate = async () => {
    await Promise.all([
      utils.fees.head.list.invalidate(),
      utils.fees.structure.list.invalidate(),
      utils.fees.structure.listLines.invalidate(),
      utils.fees.matrix.list.invalidate(),
      utils.fees.matrix.cell.invalidate(),
      utils.fees.installment.dues.invalidate(),
      utils.fees.dashboard.invalidate(),
    ]);
  };

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (name.trim().length === 0) return;
    if (
      isTaxable &&
      (taxValue === null || taxValue < 0n || taxValue > 10000n)
    ) {
      return;
    }

    const data = {
      name: name.trim(),
      shortCode: shortCode.trim().length > 0 ? shortCode.trim() : null,
      description: description.trim().length > 0 ? description.trim() : null,
      category,
      partOfAdmission: category === "one_time" && admission,
      isTaxable,
      taxPercentage: isTaxable ? tax.trim() : null,
    };

    try {
      if (mode === "create") {
        await create.mutateAsync({ organizationId, schoolId, data });
      } else if (head) {
        await update.mutateAsync({
          organizationId,
          schoolId,
          id: head.id,
          data,
        });
      }
      await invalidate();
      onDone(
        mode === "create"
          ? copy.fees.setup.heads.created
          : copy.fees.setup.heads.updated,
      );
    } catch (cause) {
      setError(cause);
    }
  };

  const retire = async () => {
    if (!head) return;
    setError(null);
    setChecking(true);
    let body: string = copy.fees.setup.heads.retireBody;
    try {
      const warning = await utils.fees.beforeEdit.fetch(
        { organizationId, schoolId, edit: { kind: "retire_fee", feeHeadId: head.id } },
        { staleTime: 0 },
      );
      if (warning.students > 0) body = feesWarningCopy.retire(warning);
    } catch (cause) {
      setError(cause);
      return;
    } finally {
      setChecking(false);
    }
    Alert.alert(
      copy.fees.setup.heads.retireTitle,
      body,
      [
        { text: copy.common.cancel, style: "cancel" },
        {
          text: copy.fees.setup.heads.retireConfirm,
          style: "destructive",
          onPress: () => {
            void (async () => {
              setError(null);
              try {
                await deactivate.mutateAsync({
                  organizationId,
                  schoolId,
                  id: head.id,
                });
                await invalidate();
                onDone(copy.fees.setup.heads.retired);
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
      title={
        mode === "create"
          ? copy.fees.setup.heads.createTitle
          : copy.fees.setup.heads.editTitle
      }
      onClose={onClose}
      testIDPrefix="fee-head-sheet"
      footer={
        <View style={styles.sheetFooter}>
          {mode === "edit" && canRetire ? (
            <CapsuleButton
              title={copy.fees.setup.heads.retireAction}
              variant="destructive"
              size="compact"
              onPress={() => void retire()}
              disabled={pending}
              testID="fee-head-retire"
            />
          ) : null}
          <CapsuleButton
            title={copy.fees.setup.heads.save}
            icon="check"
            size="compact"
            loading={pending}
            onPress={() => void submit()}
            testID="fee-head-save"
          />
        </View>
      }
    >
      <FormField
        label={copy.fees.setup.heads.nameLabel}
        value={name}
        onChangeText={setName}
        placeholder={copy.fees.setup.heads.namePlaceholder}
        error={nameError}
        maxLength={150}
        testID="fee-head-name"
      />
      <ChoicePills
        label={copy.fees.setup.heads.categoryLabel}
        value={category}
        options={(category === "refundable" ? (["refundable"] as const) : CATEGORY_ORDER).map((value) => ({
          value,
          label: copy.fees.setup.heads.categories[value],
        }))}
        onChange={setCategory}
        help={copy.fees.setup.heads.categoryHelp}
        testIDPrefix="fee-head-category"
      />
      {category === "one_time" ? (
        <SwitchRow label={words.admission} value={admission} onChange={setAdmission} help={words.admissionHint} testID="fee-head-admission" />
      ) : null}
      {more ? (
        <>
      <FormField
        label={copy.fees.setup.heads.shortCodeLabel}
        value={shortCode}
        onChangeText={setShortCode}
        placeholder={copy.fees.setup.heads.shortCodePlaceholder}
        help={copy.fees.setup.heads.shortCodeHelp}
        autoCapitalize="characters"
        maxLength={20}
        testID="fee-head-short-code"
      />
      <SwitchRow
        label={copy.fees.setup.heads.taxableLabel}
        value={isTaxable}
        onChange={setIsTaxable}
        help={copy.fees.setup.heads.taxableHelp}
        testID="fee-head-taxable"
      />
      {isTaxable ? (
        <FormField
          label={copy.fees.setup.heads.taxLabel}
          value={tax}
          onChangeText={(next) => setTax(sanitizeAmountInput(next))}
          placeholder={copy.fees.setup.heads.taxPlaceholder}
          keyboardType="decimal-pad"
          suffix="%"
          error={taxError}
          maxLength={6}
          testID="fee-head-tax"
        />
      ) : null}
      <FormField
        label={copy.fees.setup.heads.descriptionLabel}
        value={description}
        onChangeText={setDescription}
        placeholder={copy.fees.setup.heads.descriptionPlaceholder}
        multiline
        numberOfLines={3}
        maxLength={255}
        testID="fee-head-description"
      />
        </>
      ) : (
        <CapsuleButton title={words.more} icon="chevronDown" variant="secondary" size="compact" onPress={() => setMore(true)} style={styles.more} testID="fee-head-more" />
      )}

      {error ? (
        <Notice
          tone="critical"
          message={toFriendlyError(error).message}
          testID="fee-head-sheet-error"
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  head: { gap: spacing.md, marginTop: spacing.xs, marginHorizontal: spacing.lg },
  row: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 9, paddingLeft: spacing.lg, paddingRight: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.canvas },
  grow: { flex: 1, minWidth: 0 },
  use: { flexShrink: 0, maxWidth: "42%", textAlign: "right" },
  more: { alignSelf: "flex-start" },
  sheetFooter: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
});
