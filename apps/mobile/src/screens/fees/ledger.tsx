import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { keepPreviousData } from "@tanstack/react-query";

import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { useDebounced } from "../../hooks/use-debounced";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { feesBooksCopy } from "../../lib/fees-books-copy";
import { todayIso } from "../../lib/format";
import { formatMoney } from "../../lib/money";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { byDate, ledgerDays, ledgerSums, money, type Effect } from "./books/figures";
import { entryType, FoldingDay, OpenDay, SIGN } from "./books/ledger-day";
import { firstPeriod, rangeOf, type Period } from "./books/period";
import { periodLabel, PeriodSheet, periodWhen } from "./books/period-sheet";
import { ShareSheet, type LedgerAsked } from "./books/share-sheet";
import { BookPage, BookTabs, cardStyle, FilterChips, Finder, MoneyTile, PickRow, TopPill } from "./books/ui";
import { Sheet } from "./report/sheets";

const words = feesBooksCopy.ledger;
const PAGE = 60;
type Tab = "cash" | "adjust";
type EntryType = NonNullable<LedgerAsked["types"]>[number];

const GROUPS: { id: "in" | "out" | "dues"; tab: Tab; types: readonly EntryType[] }[] = [
  { id: "in", tab: "cash", types: ["fee_payment", "late_fee_charged", "opening_balance_payment", "advance_payment", "security_deposit_received"] },
  { id: "out", tab: "cash", types: ["fee_refund", "cheque_bounce_charge", "payment_cancelled", "security_deposit_refunded"] },
  { id: "dues", tab: "adjust", types: ["concession_applied", "waiver_applied", "opening_balance"] },
];

/**
 * The session's money book, day by day, or one student's
 * (`docs/design/mobile/prototype/fees-more-screens.html`). It is only ever
 * added to, so nothing here edits: an entry that came from a payment opens it.
 */
export function LedgerScreen() {
  const { organizationId, schoolId, academicYear, yearPending, ready } = useActiveContext();
  const params = useLocalSearchParams<{ studentId?: string; studentName?: string }>();
  const { has } = usePermissions();
  const canRead = has("fee_report:read");
  const canOpen = has("fee_payment:read");
  const studentId = params.studentId || undefined;
  const student = studentId ? { id: studentId, name: params.studentName || copy.fees.collect.studentFallback } : undefined;
  const today = todayIso();

  const [picked, setPicked] = useState<{ year: string; period: Period } | null>(null);
  const period = picked && picked.year === academicYear?.id ? picked.period : academicYear && !student ? firstPeriod(academicYear, today) : "session";
  const [tab, setTab] = useState<Tab>("cash");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 300);
  const [types, setTypes] = useState<EntryType[]>([]);
  // Days opened or shut by hand; until then only the newest is open.
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<"period" | "types" | "share" | null>(null);
  const [pulling, setPulling] = useState(false);
  const close = (which: "period" | "types") => setOpen((now) => (now === which ? null : now));

  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "" };
  const enabled = ready && canRead && Boolean(organizationId && schoolId && academicYear);
  const asked: LedgerAsked = {
    ...scope,
    ...rangeOf(period, today),
    kind: student ? "all" : tab,
    types: types.length ? types : undefined,
    search: search || undefined,
    studentId,
  };
  const narrowed = Boolean(search || types.length);
  // A month of money folds into days; anything shorter is shown open, page by page.
  const folded = !student && !narrowed && tab === "cash";

  const book = trpc.fees.dashboard.ledger.useQuery({ ...asked, days: true, pageSize: 5 }, { enabled, placeholderData: keepPreviousData });
  const list = trpc.fees.dashboard.ledger.useInfiniteQuery(
    { ...asked, pageSize: PAGE },
    {
      enabled: enabled && !folded,
      getNextPageParam: (last, pages) => (pages.length * PAGE < last.total ? pages.length + 1 : undefined),
      placeholderData: keepPreviousData,
    },
  );
  const utils = trpc.useUtils();

  const days = useMemo(() => ledgerDays(book.data?.dayTypes ?? []), [book.data]);
  const dayOf = useMemo(() => new Map(days.map((day) => [day.date, day])), [days]);
  const sums = useMemo(() => ledgerSums(book.data?.dayTypes ?? []), [book.data]);
  const rows = useMemo(() => byDate(list.data?.pages.flatMap((page) => page.rows) ?? [], (row) => row.date), [list.data]);

  const toggle = useCallback((date: string, next: boolean) => setTouched((now) => ({ ...now, [date]: next })), []);
  const openPayment = useCallback(
    (id: string) => {
      if (canOpen) router.push({ pathname: "/fees/payments/[paymentId]", params: { paymentId: id } });
    },
    [canOpen],
  );

  const plain = (body: ReactNode) => (
    <ScreenFrame title={words.title} backAccessibilityLabel={copy.common.back} titleTestID="fee-ledger-title">
      {body}
    </ScreenFrame>
  );
  if (ready && !canRead) return plain(<EmptyState icon="lock" title={copy.fees.ledger.deniedTitle} message={copy.fees.ledger.deniedBody} testID="fee-ledger-denied" />);
  if (ready && !organizationId) return plain(<EmptyState icon="school" title={copy.fees.noBranchTitle} message={copy.fees.noBranchBody} testID="fee-ledger-no-branch" />);
  if (ready && !yearPending && !academicYear) return plain(<EmptyState icon="calendar" title={copy.fees.ledger.noYearTitle} message={copy.fees.ledger.noYearBody} testID="fee-ledger-no-year" />);

  const refresh = () => {
    setPulling(true);
    void utils.fees.dashboard.ledger.invalidate().finally(() => setPulling(false));
  };
  const setPeriod = (next: Period) => {
    if (academicYear) setPicked({ year: academicYear.id, period: next });
    setTouched({});
    setOpen(null);
  };
  const failed = (book.isError && !book.data) || (!folded && list.isError && !list.data);
  const waiting = !book.data || (!folded && !list.data);
  const total = book.data?.total ?? 0;

  const line = (label: string, effect: Effect, testID: string) => (
    <View style={styles.line}>
      <ThemedText variant="body" color={colors.muted} maxFontSizeMultiplier={1.3} style={styles.grow}>
        {label}
      </ThemedText>
      <MoneyTile tone={effect} big testID={testID}>
        {`${sums[effect] === 0n ? "" : SIGN[effect]}${formatMoney(money(sums[effect]))}`}
      </MoneyTile>
    </View>
  );

  const head = (
    <>
      {student ? null : (
        <BookTabs
          value={tab}
          options={[
            { value: "cash", label: words.money },
            { value: "adjust", label: words.dues },
          ]}
          onChange={(next) => {
            setTab(next);
            // The types belong to the tab, so they go with it.
            setTypes([]);
          }}
          testID="fee-ledger-tab"
        />
      )}
      {failed ? (
        <View style={styles.block}>
          <ErrorCard
            cause={book.error ?? list.error}
            onRetry={() => {
              void book.refetch();
              if (!folded) void list.refetch();
            }}
            testID="fee-ledger-error"
          />
        </View>
      ) : !book.data ? (
        <Skeleton width="auto" height={146} style={styles.block} />
      ) : (
        <View style={[cardStyle, styles.bill, book.isPlaceholderData ? styles.stale : null]}>
          {student || tab === "cash" ? (
            <>
              {line(student ? words.paid : words.in, "in", "fee-ledger-in")}
              {line(student ? words.returned : words.out, "out", "fee-ledger-out")}
              <View style={[styles.line, styles.net]}>
                <ThemedText variant="bodyStrong" maxFontSizeMultiplier={1.3} style={styles.grow}>
                  {student ? words.netPaid : words.net}
                </ThemedText>
                <ThemedText numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.netAmount} testID="fee-ledger-net">
                  {formatMoney(money(sums.in - sums.out))}
                </ThemedText>
              </View>
            </>
          ) : null}
          {tab === "adjust" || sums.off > 0n ? line(words.off, "off", "fee-ledger-off") : null}
          {tab === "adjust" || sums.added > 0n ? line(words.added, "added", "fee-ledger-added") : null}
        </View>
      )}
      {failed ? null : (
        <>
          <Finder value={typed} onChange={setTyped} placeholder={student ? words.searchStudent : words.search} filterOn={types.length > 0} onFilter={() => setOpen("types")} testID="fee-ledger" />
          <FilterChips chips={types.map((type) => ({ id: type, label: entryType(type) }))} onRemove={(id) => setTypes((now) => now.filter((type) => type !== id))} testID="fee-ledger-chip" />
          {narrowed && book.data ? (
            <ThemedText variant="meta" style={styles.count} testID="fee-ledger-count">
              {words.entries(total)}
            </ThemedText>
          ) : null}
          {waiting ? (
            <View style={[styles.block, styles.gap]}>
              <Skeleton height={70} />
              <Skeleton height={70} />
              <Skeleton height={70} />
            </View>
          ) : total === 0 ? (
            <View style={styles.block}>
              {narrowed ? (
                <EmptyState icon="search" title={words.noMatchTitle} message={words.noMatchBody} testID="fee-ledger-filtered-empty">
                  <CapsuleButton
                    title={feesBooksCopy.payments.clearFilters}
                    variant="secondary"
                    size="compact"
                    onPress={() => {
                      setTyped("");
                      setTypes([]);
                    }}
                    testID="fee-ledger-clear-filters"
                  />
                </EmptyState>
              ) : (
                <EmptyState icon="ledger" title={words.noneTitle(periodWhen(period))} message={words.noneBody} testID="fee-ledger-empty">
                  {period === "session" ? null : <CapsuleButton title={feesBooksCopy.payments.seeSession} variant="secondary" size="compact" onPress={() => setPeriod("session")} testID="fee-ledger-see-session" />}
                </EmptyState>
              )}
            </View>
          ) : null}
        </>
      )}
    </>
  );

  const dates = failed || waiting ? [] : folded ? days.map((day) => day.date) : rows.map((day) => day.date);
  const rowsOf = new Map(rows.map((day) => [day.date, day]));

  return (
    <>
      <BookPage
        title={student ? student.name : words.title}
        sub={student ? words.title : undefined}
        actions={
          <>
            {academicYear ? <TopPill label={periodLabel(period)} after="chevronDown" onPress={() => setOpen("period")} testID="fee-ledger-period" /> : null}
            {academicYear ? <TopPill icon="share" say={words.share} onPress={() => setOpen("share")} testID="fee-ledger-share" /> : null}
          </>
        }
        head={head}
        days={dates}
        dayKey={(date) => date}
        renderDay={(date) => {
          const day = dayOf.get(date);
          const mine = rowsOf.get(date);
          return (
            <View style={book.isPlaceholderData || (!folded && list.isPlaceholderData) ? styles.stale : null}>
              {folded && day ? (
                <FoldingDay day={day} today={date === today} open={touched[date] ?? date === days[0]?.date} asked={asked} onToggle={toggle} onPayment={openPayment} />
              ) : mine ? (
                <OpenDay day={day} today={date === today} rows={mine} named={!student} onPayment={openPayment} />
              ) : null}
            </View>
          );
        }}
        foot={
          failed || waiting ? null : (
            <>
              {!folded && list.isFetchNextPageError ? (
                <View style={styles.block}>
                  <ErrorCard cause={list.error} onRetry={() => void list.fetchNextPage()} testID="fee-ledger-more-error" />
                </View>
              ) : !folded && list.isFetchingNextPage ? (
                <ActivityIndicator color={colors.accent} accessibilityLabel={feesBooksCopy.loadingMore} style={styles.more} />
              ) : null}
              <ThemedText variant="meta" style={styles.foot}>
                {[narrowed || total === 0 ? null : `${words.entries(total)}.`, words.note, tab === "cash" && !student ? words.chequeNote : null].filter(Boolean).join(" ")}
              </ThemedText>
            </>
          )
        }
        onEnd={() => {
          if (!folded && list.hasNextPage && !list.isFetching) void list.fetchNextPage();
        }}
        onRefresh={enabled ? refresh : undefined}
        refreshing={pulling}
        testID="fee-ledger"
      />

      {academicYear && open === "period" ? <PeriodSheet session={academicYear} value={period} onPick={setPeriod} onClose={() => close("period")} testID="fee-ledger-periods" /> : null}
      {open === "types" ? (
        <Sheet
          title={words.typeTitle}
          onClose={() => close("types")}
          footer={
            <View style={styles.pair}>
              <CapsuleButton title={feesBooksCopy.clearAll} variant="secondary" size="compact" disabled={!types.length} onPress={() => setTypes([])} style={styles.grow} testID="fee-ledger-types-clear" />
              <CapsuleButton title={feesBooksCopy.done} size="compact" onPress={() => close("types")} style={styles.grow} testID="fee-ledger-types-done" />
            </View>
          }
          testID="fee-ledger-types"
        >
          {GROUPS.filter((group) => student || group.tab === tab).map((group) => (
            <View key={group.id}>
              <ThemedText variant="chip" color={colors.muted} style={styles.group}>
                {words.groups[group.id]}
              </ThemedText>
              {group.types.map((type) => (
                <PickRow
                  key={type}
                  many
                  label={entryType(type)}
                  on={types.includes(type)}
                  onPress={() => setTypes((now) => (now.includes(type) ? now.filter((id) => id !== type) : [...now, type]))}
                  testID={`fee-ledger-type-${type}`}
                />
              ))}
            </View>
          ))}
        </Sheet>
      ) : null}
      {academicYear && open === "share" ? (
        <ShareSheet scope={scope} session={academicYear} period={period} asked={{ entries: asked }} student={student} canReport={canRead} onClose={() => setOpen(null)} testID="fee-ledger-share-sheet" />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: spacing.md, marginHorizontal: spacing.lg },
  gap: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  stale: { opacity: 0.5 },
  bill: { marginTop: spacing.md, paddingVertical: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.md },
  line: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: spacing.md },
  net: { minHeight: 48, marginTop: 4, borderTopWidth: 1, borderTopColor: colors.ink },
  netAmount: { fontSize: 26, fontFamily: fontFamily.semibold, letterSpacing: -0.6, paddingRight: 8, fontVariant: ["tabular-nums"] },
  count: { marginTop: spacing.md, marginHorizontal: spacing.xl },
  more: { marginTop: spacing.xl },
  foot: { marginTop: spacing.lg, marginHorizontal: spacing.xl },
  group: { paddingTop: spacing.md, paddingHorizontal: spacing.xl },
  pair: { flexDirection: "row", gap: spacing.sm },
});
