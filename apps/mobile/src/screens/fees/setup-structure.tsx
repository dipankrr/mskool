import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useSessionOpen } from "../../hooks/use-session-open";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { joinedMidSession, monthNameOf, monthShortOf } from "../../lib/fees";
import { feesCopy } from "../../lib/fees-copy";
import { feesSetupCopy } from "../../lib/fees-setup-copy";
import { feesWarningCopy } from "../../lib/fees-warning-copy";
import { formatReadableDate, todayIso } from "../../lib/format";
import { formatMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { money, paise } from "./books/figures";
import { BookPage, cardStyle, MoneyTile, TopPill } from "./books/ui";
import { OldPricesNotice } from "./correct-prices";
import { PrintSheet } from "./print-sheet";
import { Sheet } from "./report/sheets";
import { CardAction } from "./setup-parts";
import { monthGrid, oddFees, usualOf } from "./structure-months";
import { LineSheet, PeriodSheet, ruleLimits, RuleSheet, ruleWords, StructureEditSheet, type Frequency, type Line, type Period, type Rule } from "./structure-sheets";

const words = feesSetupCopy.structure;
type Open = { kind: "edit" | "menu" | "print" | "rule" | "rules" } | { kind: "line"; line?: Line } | { kind: "month"; month: string } | { kind: "period"; name: string; period: Period; locked: boolean };

/**
 * One class's fees for the session: what it charges, what a family pays in
 * each month, and the late fee (`docs/design/mobile/prototype/fees-more-screens.html`).
 *
 * This is a template. A due already created keeps its own amount, so a change
 * here only reaches dues not created yet, until someone corrects the old ones.
 * "Start billing" bills everyone it covers, and new admissions on their own after that.
 */
export function FeeStructureScreen() {
  const params = useLocalSearchParams<{ structureId?: string; className?: string }>();
  const structureId = params.structureId ?? "";
  const { organizationId, schoolId, ready, years, yearPending } = useActiveContext();
  const { has } = usePermissions();
  const sessionOpen = useSessionOpen();

  const canRead = has("fee_structure:read");
  const canCreate = has("fee_structure:create") && sessionOpen;
  const canUpdate = has("fee_structure:update") && sessionOpen;
  const canReadHeads = has("fee_head:read");
  // Billing is the assignment grant, not the setup one.
  const canBill = has("student_fee_assignment:create") && sessionOpen;
  const canCorrect = has("student_fee_assignment:update") && sessionOpen;

  const [open, setOpen] = useState<Open | null>(null);
  const close = (kind: Open["kind"]) => setOpen((now) => (now?.kind === kind ? null : now));
  const [fresh, setFresh] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState<unknown>(null);
  const [checkingRule, setCheckingRule] = useState(false);
  const [billResult, setBillResult] = useState<{ tone: "positive" | "caution" | "critical"; message: string } | null>(null);
  const startBilling = trpc.fees.structure.startBilling.useMutation();
  const removeRule = trpc.fees.structure.removeLateFeeRule.useMutation();
  const utils = trpc.useUtils();

  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  const enabled = ready && canRead && Boolean(organizationId && schoolId && structureId);
  const structure = trpc.fees.structure.byId.useQuery({ ...scope, id: structureId, includeHistory: true }, { enabled, staleTime: 60_000 });
  const plan = structure.data;
  const lines = trpc.fees.structure.listLines.useQuery({ ...scope, id: structureId }, { enabled: enabled && Boolean(plan), staleTime: 60_000 });
  const heads = trpc.fees.head.list.useQuery(scope, { enabled: enabled && canReadHeads, staleTime: 5 * 60_000 });
  const rules = trpc.fees.structure.listLateFeeRules.useQuery(scope, { enabled: enabled && Boolean(plan), staleTime: 60_000 });
  const inYear = { ...scope, academicYearId: plan?.academicYearId ?? "" };
  // Which sections it covers, who is billed, and who joined later and isn't.
  const desk = trpc.fees.dashboard.setupDesk.useQuery(inYear, { enabled: enabled && Boolean(plan), staleTime: 30_000 });
  const status = trpc.fees.dashboard.setup.useQuery(inYear, { enabled: enabled && Boolean(plan), staleTime: 30_000 });
  // A deep link arrives without the list's className; the class register fills the gap.
  const classes = trpc.academic.class.list.useQuery(scope, { enabled: enabled && has("class:read") && !params.className && Boolean(plan), staleTime: 5 * 60_000 });

  const headName = (id: string) => heads.data?.find((row) => row.id === id)?.name ?? copy.fees.setup.structure.headUnknown;
  const rows = useMemo(() => lines.data ?? [], [lines.data]);
  const hasFresh = rows.some((line) => line.whoPays === "new_students");
  const grid = useMemo(() => monthGrid(rows, fresh), [rows, fresh]);
  const usual = useMemo(() => usualOf(grid), [grid]);
  /** Each month, and why it differs from a usual one. */
  const months = grid.map((month) => {
    if (!usual || month.total === usual.total) return { month, note: null };
    const why = oddFees(month, usual);
    const names = (list: typeof rows) => list.map((line) => headName(line.feeHeadId)).join(", ");
    return { month, note: why.added.length ? words.plus(names(why.added)) : why.missing.length ? words.less(names(rows.filter((line) => why.missing.includes(line.id)))) : words.other };
  });
  const reasons = [...months.reduce((map, { month, note }) => (note ? map.set(note, [...(map.get(note) ?? []), month.key]) : map), new Map<string, string[]>())];

  const plain = (body: ReactNode) => (
    <ScreenFrame title={copy.fees.setup.structure.title} backAccessibilityLabel={copy.common.back} titleTestID="fee-structure-title">
      {body}
    </ScreenFrame>
  );
  if (!canRead) return plain(<EmptyState icon="lock" title={copy.fees.setup.deniedTitle} message={copy.fees.setup.deniedBody} testID="fee-structure-denied" />);
  if (!structureId || structure.error?.data?.code === "NOT_FOUND")
    return plain(<EmptyState icon="stack" title={copy.fees.setup.structure.notFoundTitle} message={copy.fees.setup.structure.notFoundBody} testID="fee-structure-not-found" />);
  if (ready && !yearPending && (!organizationId || !schoolId)) return plain(<EmptyState icon="school" title={copy.fees.noBranchTitle} message={copy.fees.noBranchBody} testID="fee-structure-no-branch" />);
  if (structure.isError && !plan) return plain(<ErrorCard cause={structure.error} onRetry={() => void structure.refetch()} testID="fee-structure-error" />);
  if (!plan || !organizationId || !schoolId)
    return plain(
      <View style={styles.gap}>
        <Skeleton height={220} />
        <Skeleton height={180} />
      </View>,
    );

  const className = params.className || (classes.data?.find((row) => row.id === plan.classId)?.name ?? copy.fees.setup.structures.classNameUnknown);
  const info = desk.data?.structures.find((row) => row.id === plan.id);
  const sectionNames = (desk.data?.classes.find((row) => row.id === plan.classId)?.sections ?? []).filter((row) => info?.sectionIds.includes(row.id)).map((row) => row.name);
  const started = Boolean(plan.billingStartedAt);
  const active = plan.isActive;
  const waiting = started ? (status.data?.structures.find((row) => row.id === plan.id)?.waitingStudents ?? 0) : 0;
  const sub = [
    info ? (sectionNames.length ? words.sections(className, sectionNames.join(", ")) : words.allSections(className)) : className,
    !active ? null : !started ? words.notStarted : info ? words.billed(info.billedStudents) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const usedHeadIds = new Set(rows.map((row) => row.feeHeadId));
  const freeHeads = (heads.data ?? []).filter((row) => !usedHeadIds.has(row.id) && row.category !== "optional");
  const canAddLine = canCreate && canReadHeads && active;
  const canBillClass = canBill && active && rows.length > 0;
  const canEdit = canUpdate && active;

  const today = todayIso();
  const mine = (rules.data ?? [])
    .filter((row) => row.feeStructureId === null || row.feeStructureId === structureId)
    // The newest start wins; for the same day, the class's own rule does.
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || Number(Boolean(b.feeStructureId)) - Number(Boolean(a.feeStructureId)));
  const inForce = mine.find((row) => row.effectiveFrom <= today && (!row.effectiveTo || row.effectiveTo >= today));

  // The server skips anyone already billed, so pressing it twice is harmless.
  const bill = async () => {
    setBillResult(null);
    try {
      const result = await startBilling.mutateAsync({ organizationId, schoolId, id: plan.id });
      await Promise.all([
        utils.fees.dashboard.invalidate(),
        utils.fees.structure.byId.invalidate(),
        utils.fees.matrix.list.invalidate(),
        utils.fees.matrix.cell.invalidate(),
        utils.fees.installment.dues.invalidate(),
        utils.fees.assignment.byStudent.invalidate(),
      ]);
      if (result.refusal) {
        setBillResult({ tone: "caution", message: result.refusal });
        return;
      }
      setBillResult({
        tone: result.refusedCount > 0 ? "caution" : "positive",
        message: [copy.fees.setup.structure.billResult(result.billedCount, result.skippedCount, result.refusedCount), ...result.refused.map((row) => `${row.studentName}: ${row.reason}`)].join("\n"),
      });
    } catch (cause) {
      setBillResult({ tone: "critical", message: toFriendlyError(cause).message });
    }
  };

  const confirmBill = () => {
    const year = years.find((row) => row.id === plan.academicYearId);
    Alert.alert(
      copy.fees.setup.structure.billConfirmTitle,
      [copy.fees.setup.structure.billConfirmBody(className), joinedMidSession(year) ? feesCopy.setup.steps.billing.paidFirst : null].filter(Boolean).join("\n\n"),
      [
        { text: copy.common.cancel, style: "cancel" },
        { text: copy.fees.setup.structure.billConfirmAction, onPress: () => void bill() },
      ],
    );
  };

  const switchOffRule = async (rule: Rule) => {
    if (checkingRule || removeRule.isPending) return;
    setRuleError(null);
    setCheckingRule(true);
    let title: string = feesCopy.line.ruleOffTitle;
    let body: string = feesCopy.line.ruleOffBody;
    try {
      const warning = await utils.fees.beforeEdit.fetch({ organizationId, schoolId, edit: { kind: "late_fee_rule", ruleIds: [rule.id] } }, { staleTime: 0 });
      if (warning.students > 0) {
        title = feesWarningCopy.lateFeeTitle;
        body = feesWarningCopy.lateFee(warning);
      }
    } catch (cause) {
      setRuleError(cause);
      return;
    } finally {
      setCheckingRule(false);
    }
    Alert.alert(title, body, [
      { text: copy.common.cancel, style: "cancel" },
      {
        text: feesCopy.line.ruleOffConfirm,
        style: "destructive",
        onPress: () => {
          void removeRule
            .mutateAsync({ organizationId, schoolId, id: rule.id })
            .then(() => utils.fees.structure.listLateFeeRules.invalidate())
            .then(() => {
              setOpen(null);
              setNotice(feesCopy.line.ruleOffDone);
            })
            .catch((cause: unknown) => setRuleError(cause));
        },
      },
    ]);
  };

  const saved = (message: string) => {
    setOpen(null);
    setNotice(message);
  };

  const yearOf = (withNew: boolean) => formatMoney(money(monthGrid(rows, withNew).reduce((sum, month) => sum + month.total, 0n)));
  const monthOpen = open?.kind === "month" ? grid.find((month) => month.key === open.month) : undefined;

  const fees = (
    <View style={cardStyle}>
      {rows.length === 0 ? (
        <View style={styles.pad}>
          <ThemedText variant="name">{copy.fees.setup.structure.noLinesTitle}</ThemedText>
          <ThemedText variant="meta">{copy.fees.setup.structure.noLinesBody}</ThemedText>
        </View>
      ) : null}
      {rows.map((line, index) => {
        const frequency = line.frequency as Frequency;
        const total = formatMoney(money(line.periods.reduce((sum, period) => sum + paise(period.amount), 0n)));
        const detail = [
          feesCopy.line.perPeriod[frequency](formatMoney(line.amount)),
          frequency === "once" ? null : feesCopy.line.periodCount[frequency](line.periods.length),
          line.whoPays === "new_students" ? feesCopy.line.whoPaysNew : null,
          line.breakup.length ? feesCopy.line.breakup.count(line.breakup.length) : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Pressable
            key={line.id}
            accessibilityRole={canEdit ? "button" : "text"}
            accessibilityLabel={`${headName(line.feeHeadId)}, ${detail}, ${total}`}
            disabled={!canEdit}
            onPress={() => setOpen({ kind: "line", line })}
            style={({ pressed }) => [styles.row, index ? styles.divider : null, pressed ? styles.pressed : null]}
            testID={`fee-structure-line-${line.id}`}
          >
            <View style={styles.grow}>
              <ThemedText variant="name" numberOfLines={2} maxFontSizeMultiplier={1.4}>
                {headName(line.feeHeadId)}
              </ThemedText>
              <ThemedText variant="meta">{detail}</ThemedText>
            </View>
            <ThemedText variant="name" maxFontSizeMultiplier={1.2} style={styles.figures}>
              {total}
            </ThemedText>
            {canEdit ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : null}
          </Pressable>
        );
      })}
      {canAddLine ? (
        freeHeads.length ? (
          <CardAction label={words.addFee} onPress={() => setOpen({ kind: "line" })} testID="fee-structure-add-line" />
        ) : heads.data ? (
          <ThemedText variant="meta" style={[styles.pad, styles.divider]}>
            {copy.fees.setup.structure.allHeadsUsed}
          </ThemedText>
        ) : null
      ) : null}
      {rows.length ? (
        <View style={styles.totals}>
          <Total label={hasFresh ? words.returning : words.everyone} amount={yearOf(false)} testID="fee-structure-year" />
          {hasFresh ? <Total label={words.fresh} amount={yearOf(true)} testID="fee-structure-year-new" /> : null}
        </View>
      ) : null}
    </View>
  );

  const head = (
    <View style={styles.page}>
      <View style={styles.notes}>
        {notice ? <Notice tone="positive" message={notice} testID="fee-structure-notice" /> : null}
        {billResult ? <Notice tone={billResult.tone} message={billResult.message} testID="fee-structure-bill-result" /> : null}
        {active ? null : <Notice tone="caution" message={copy.fees.setup.structure.retiredNotice} testID="fee-structure-retired" />}
        {started && sessionOpen ? <OldPricesNotice organizationId={organizationId} schoolId={schoolId} feeStructureId={structureId} canCorrect={canCorrect} onDone={setNotice} /> : null}
        {waiting > 0 && active ? (
          <View style={styles.waiting} testID="fee-structure-waiting">
            <ThemedText variant="body" color={colors.waiting.fg} style={styles.grow}>
              {words.waiting(waiting)}
            </ThemedText>
            {canBillClass ? <CapsuleButton title={words.billThem} variant="secondary" size="compact" loading={startBilling.isPending} onPress={confirmBill} testID="fee-structure-bill-waiting" /> : null}
          </View>
        ) : null}
      </View>
      {!started && canBillClass ? (
        <View style={[cardStyle, styles.pad, styles.start]}>
          <ThemedText variant="name">{feesCopy.line.billingOffTitle}</ThemedText>
          <ThemedText variant="meta">{feesCopy.line.billingOffBody(className)}</ThemedText>
          <CapsuleButton title={feesCopy.line.billingOffAction} size="compact" loading={startBilling.isPending} onPress={confirmBill} style={styles.wide} testID="fee-structure-bill-class" />
        </View>
      ) : null}

      <Heading>{words.fees}</Heading>
      {lines.data ? fees : lines.isError ? <Failed error={lines.error} retry={() => void lines.refetch()} testID="fee-structure-lines-error" /> : <Skeleton width="auto" height={200} style={styles.side} />}

      {grid.length ? (
        <>
          <Heading
            side={
              hasFresh ? (
                <View style={styles.swap} accessibilityRole="tablist">
                  {[false, true].map((next) => (
                    <Pressable key={String(next)} accessibilityRole="tab" accessibilityState={{ selected: fresh === next }} hitSlop={6} onPress={() => setFresh(next)} style={[styles.swapPart, fresh === next ? styles.swapOn : null]} testID={`fee-structure-who-${next ? "new" : "returning"}`}>
                      <ThemedText variant="chip" color={fresh === next ? colors.onAccent : colors.ink}>
                        {next ? words.freshTab : words.returningTab}
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              ) : undefined
            }
          >
            {words.months}
          </Heading>
          <View style={cardStyle}>
            <View style={styles.grid}>
              {months.map(({ month, note }) => {
                const tint = note ? colors.waiting : colors.blueTile;
                return (
                  <Pressable
                    key={month.key}
                    accessibilityRole="button"
                    accessibilityLabel={[monthNameOf(month.key), formatMoney(money(month.total)), note].filter(Boolean).join(", ")}
                    onPress={() => setOpen({ kind: "month", month: month.key })}
                    style={({ pressed }) => [styles.month, pressed ? styles.dim : null]}
                    testID={`fee-structure-month-${month.key}`}
                  >
                    <View style={[styles.monthTop, { backgroundColor: tint.bg }]}>
                      <ThemedText color={tint.fg} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.monthName}>
                        {monthShortOf(month.key)}
                      </ThemedText>
                    </View>
                    <ThemedText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={month.total === 0n ? colors.muted : colors.ink} style={styles.monthSum}>
                      {formatMoney(money(month.total))}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            {reasons.map(([note, keys]) => (
              <View key={note} style={[styles.reason, styles.divider]}>
                <ThemedText variant="meta" color={colors.waiting.fg} style={styles.reasonMonths}>
                  {keys.map(monthShortOf).join(", ")}
                </ThemedText>
                <ThemedText variant="meta" style={styles.grow}>
                  {note}
                </ThemedText>
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Heading>{words.late}</Heading>
      {ruleError ? (
        <View style={styles.side}>
          <Notice tone="critical" message={toFriendlyError(ruleError).message} testID="fee-structure-rule-off-error" />
        </View>
      ) : null}
      {rules.data ? (
        <View style={cardStyle}>
          <Pressable accessibilityRole={mine.length ? "button" : "text"} disabled={!mine.length} onPress={() => setOpen({ kind: "rules" })} style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]} testID="fee-structure-late-fee">
            <View style={styles.grow}>
              <ThemedText variant="name" color={inForce ? colors.waiting.fg : colors.ink}>
                {inForce ? ruleWords(inForce) : words.noLate}
              </ThemedText>
              <ThemedText variant="meta">{inForce ? [ruleLimits(inForce), inForce.feeStructureId ? words.oneClass : words.allClasses].join(" · ") : words.noLateHelp}</ThemedText>
            </View>
            {mine.length ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : null}
          </Pressable>
          {mine.length > 1 || (mine.length === 1 && !inForce) ? (
            <Pressable accessibilityRole="button" onPress={() => setOpen({ kind: "rules" })} style={({ pressed }) => [styles.row, styles.small, styles.divider, pressed ? styles.pressed : null]} testID="fee-structure-rules">
              <ThemedText style={styles.grow}>{words.allRules(mine.length)}</ThemedText>
              <AppIcon name="chevronRight" size={18} color={colors.chevron} />
            </Pressable>
          ) : null}
          {canCreate && active ? <CardAction icon={inForce ? "edit" : "add"} label={inForce ? words.changeLate : words.addLate} onPress={() => setOpen({ kind: "rule" })} testID="fee-structure-add-rule" /> : null}
        </View>
      ) : rules.isError ? (
        <Failed error={rules.error} retry={() => void rules.refetch()} testID="fee-structure-rules-error" />
      ) : (
        <Skeleton width="auto" height={90} style={styles.side} />
      )}
    </View>
  );

  const canMenu = canUpdate || (started && canBillClass);
  return (
    <>
      <BookPage
        title={plan.name}
        sub={sub}
        actions={
          <>
            <TopPill icon="print" say={words.print} onPress={() => setOpen({ kind: "print" })} testID="fee-structure-print" />
            {canMenu ? <TopPill icon="moreVertical" say={words.more} onPress={() => setOpen({ kind: "menu" })} testID="fee-structure-menu" /> : null}
          </>
        }
        head={head}
        days={NONE}
        dayKey={String}
        renderDay={() => <View />}
        onRefresh={() => {
          void Promise.all([structure.refetch(), lines.refetch(), rules.refetch(), desk.refetch(), status.refetch(), utils.fees.correct.oldPrices.invalidate()]);
        }}
        refreshing={structure.isRefetching || lines.isRefetching}
        testID="fee-structure"
      />

      {open?.kind === "menu" ? (
        <Sheet title={words.menuTitle} onClose={() => close("menu")} testID="fee-structure-menu-sheet">
          {canUpdate ? <MenuRow label={words.edit} help={words.editHelp} onPress={() => setOpen({ kind: "edit" })} testID="fee-structure-edit" /> : null}
          {started && canBillClass ? (
            <MenuRow
              label={words.missed}
              help={words.missedHelp}
              onPress={() => {
                setOpen(null);
                confirmBill();
              }}
              testID="fee-structure-bill-missed"
            />
          ) : null}
        </Sheet>
      ) : null}
      {open?.kind === "edit" ? (
        <StructureEditSheet structure={plan} organizationId={organizationId} schoolId={schoolId} canRetire={canUpdate} onClose={() => close("edit")} onDone={saved} onRetired={() => (router.canGoBack() ? router.back() : router.replace("/fees/setup/structures"))} />
      ) : null}
      {open?.kind === "print" ? (
        <PrintSheet title={feesCopy.print.structureTitle} onClose={() => close("print")} load={() => utils.fees.document.structureSheet.fetch({ organizationId, schoolId, id: structureId }, { staleTime: 0 })} testIDPrefix="fee-structure-print-sheet" />
      ) : null}
      {open?.kind === "line" ? (
        <LineSheet
          structureId={structureId}
          academicYearId={plan.academicYearId}
          line={open.line}
          organizationId={organizationId}
          schoolId={schoolId}
          heads={heads.data ?? []}
          usedHeadIds={usedHeadIds}
          started={started}
          frequencyLocked={Boolean(open.line && started)}
          onClose={() => close("line")}
          onDone={saved}
        />
      ) : null}
      {open?.kind === "month" ? (
        <Sheet title={monthNameOf(open.month)} sub={monthOpen ? formatMoney(money(monthOpen.total)) : undefined} onClose={() => close("month")} testID="fee-structure-month-sheet">
          {monthOpen?.fees.length ? null : (
            <ThemedText variant="body" style={styles.sheetText}>
              {words.noMonth}
            </ThemedText>
          )}
          {monthOpen?.fees.map(({ line, period }, index) => (
            <Pressable
              key={period.id}
              accessibilityRole={canEdit ? "button" : "text"}
              disabled={!canEdit}
              onPress={() => setOpen({ kind: "period", name: headName(line.feeHeadId), period, locked: line.breakup.length > 0 })}
              style={({ pressed }) => [styles.row, styles.sheetRow, index ? styles.divider : null, pressed ? styles.pressed : null]}
              testID={`fee-period-${period.id}`}
            >
              <View style={styles.grow}>
                <ThemedText variant="name">{headName(line.feeHeadId)}</ThemedText>
                <ThemedText variant="meta">{words.due(formatReadableDate(period.dueDate))}</ThemedText>
                {period.amountEdited ? (
                  <ThemedText variant="meta" color={colors.blueTile.fg}>
                    {words.changed}
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText variant="name" style={styles.figures}>
                {formatMoney(period.amount)}
              </ThemedText>
              {canEdit ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : null}
            </Pressable>
          ))}
          {canEdit && monthOpen?.fees.length ? (
            <ThemedText variant="meta" style={styles.sheetText}>
              {words.monthHelp}
            </ThemedText>
          ) : null}
        </Sheet>
      ) : null}
      {open?.kind === "period" ? <PeriodSheet name={open.name} period={open.period} locked={open.locked} organizationId={organizationId} schoolId={schoolId} onClose={() => close("period")} onDone={saved} /> : null}
      {open?.kind === "rule" ? <RuleSheet structureId={structureId} organizationId={organizationId} schoolId={schoolId} onClose={() => close("rule")} onDone={saved} /> : null}
      {open?.kind === "rules" ? (
        <Sheet title={words.rulesTitle} onClose={() => close("rules")} testID="fee-structure-rules-sheet">
          {ruleError ? (
            <View style={styles.sheetText}>
              <Notice tone="critical" message={toFriendlyError(ruleError).message} />
            </View>
          ) : null}
          {mine.map((rule, index) => (
            <View key={rule.id} style={[styles.row, styles.sheetRow, index ? styles.divider : null]}>
              <View style={styles.grow}>
                <ThemedText variant="chip" color={rule === inForce ? colors.accentDeep : colors.muted}>
                  {rule === inForce ? words.inForce : rule.effectiveFrom > today ? words.later : words.older}
                </ThemedText>
                <ThemedText variant="name">{ruleWords(rule)}</ThemedText>
                <ThemedText variant="meta">{ruleLimits(rule)}</ThemedText>
                <ThemedText variant="meta">{copy.fees.setup.structure.ruleDates(formatReadableDate(rule.effectiveFrom), rule.effectiveTo ? formatReadableDate(rule.effectiveTo) : null)}</ThemedText>
                <ThemedText variant="meta">{rule.feeStructureId ? words.oneClass : words.allClasses}</ThemedText>
              </View>
              {canUpdate ? <CapsuleButton title={feesCopy.line.ruleOffAction} variant="destructive" size="mini" disabled={checkingRule || removeRule.isPending} onPress={() => void switchOffRule(rule)} testID={`late-rule-off-${rule.id}`} /> : null}
            </View>
          ))}
          <ThemedText variant="meta" style={styles.sheetText}>
            {copy.fees.setup.structure.rulesImmutable}
          </ThemedText>
          {checkingRule ? <ActivityIndicator color={colors.accent} /> : null}
        </Sheet>
      ) : null}
    </>
  );
}

const NONE: string[] = [];

function Heading({ children, side }: { children: string; side?: ReactNode }) {
  return (
    <View style={styles.heading}>
      <ThemedText accessibilityRole="header" variant="name" style={styles.headingText}>
        {children}
      </ThemedText>
      {side}
    </View>
  );
}

function Total({ label, amount, testID }: { label: string; amount: string; testID: string }) {
  return (
    <View style={styles.total}>
      <ThemedText variant="body" style={styles.grow}>
        {label}
      </ThemedText>
      <MoneyTile tone="in" big testID={testID}>
        {amount}
      </MoneyTile>
    </View>
  );
}

function Failed({ error, retry, testID }: { error: unknown; retry: () => void; testID: string }) {
  return (
    <View style={styles.side}>
      <ErrorCard cause={error} onRetry={retry} testID={testID} />
    </View>
  );
}

function MenuRow({ label, help, onPress, testID }: { label: string; help: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, styles.sheetRow, pressed ? styles.pressed : null]} testID={testID}>
      <View style={styles.grow}>
        <ThemedText variant="name">{label}</ThemedText>
        <ThemedText variant="meta">{help}</ThemedText>
      </View>
      <AppIcon name="chevronRight" size={18} color={colors.chevron} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.md },
  page: { gap: spacing.md },
  notes: { gap: spacing.md, marginHorizontal: spacing.lg },
  side: { marginHorizontal: spacing.lg },
  grow: { flex: 1, minWidth: 0 },
  wide: { alignSelf: "stretch" },
  pad: { padding: spacing.lg, gap: 3 },
  start: { gap: spacing.sm },
  waiting: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 10, paddingLeft: spacing.lg, paddingRight: 10, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.waiting.line, backgroundColor: colors.waiting.bg },
  heading: { minHeight: 34, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, marginTop: 4, marginBottom: -4, marginHorizontal: spacing.xl },
  headingText: { fontSize: 17 },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 9, paddingLeft: spacing.lg, paddingRight: spacing.md },
  small: { minHeight: 48 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.canvas },
  dim: { opacity: 0.6 },
  figures: { fontVariant: ["tabular-nums"] },
  totals: { gap: 6, paddingVertical: spacing.md, paddingLeft: spacing.lg, paddingRight: spacing.md, borderTopWidth: 1, borderTopColor: colors.ink },
  total: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: spacing.md },
  swap: { flexDirection: "row", padding: 3, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.cardLine, backgroundColor: colors.surface },
  swapPart: { minHeight: 28, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: 9 },
  swapOn: { backgroundColor: colors.accent },
  /* Four a row, like a wall calendar. */
  grid: { flexDirection: "row", flexWrap: "wrap", padding: spacing.sm },
  month: { width: "25%", padding: 4 },
  monthTop: { alignItems: "center", paddingVertical: 3, borderTopLeftRadius: 9, borderTopRightRadius: 9 },
  monthName: { fontSize: fontSize.caption, lineHeight: 17, fontFamily: fontFamily.semibold },
  monthSum: { paddingVertical: 9, paddingHorizontal: 4, textAlign: "center", fontSize: fontSize.small, fontFamily: fontFamily.semibold, fontVariant: ["tabular-nums"], borderWidth: 1, borderTopWidth: 0, borderColor: colors.cardLine, borderBottomLeftRadius: 9, borderBottomRightRadius: 9 },
  reason: { flexDirection: "row", gap: spacing.md, paddingVertical: 10, paddingHorizontal: spacing.lg },
  reasonMonths: { minWidth: 46, maxWidth: "45%", fontFamily: fontFamily.semibold },
  sheetRow: { paddingHorizontal: spacing.xl },
  sheetText: { paddingVertical: spacing.md, paddingHorizontal: spacing.xl },
});
