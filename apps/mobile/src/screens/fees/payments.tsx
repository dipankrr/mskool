import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { keepPreviousData } from "@tanstack/react-query";

import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { useActiveContext } from "../../hooks/use-active-context";
import { useDebounced } from "../../hooks/use-debounced";
import { usePermissions } from "../../hooks/use-permissions";
import { copy } from "../../lib/copy";
import { useCollectedIncludesLateFees } from "../../lib/fee-prefs";
import { paymentActions, paymentModeLabel } from "../../lib/fees";
import { feesBooksCopy } from "../../lib/fees-books-copy";
import { todayIso } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { byDate, litWay, MODES, WAY_MODES, type Mode, type Tab } from "./books/figures";
import { PaymentDay } from "./books/payment-day";
import { TransitionSheet } from "./books/payment-sheets";
import { CountSheet, PaymentTop } from "./books/payment-top";
import { firstPeriod, rangeOf, type Period } from "./books/period";
import { periodLabel, PeriodSheet, periodWhen } from "./books/period-sheet";
import { ShareSheet } from "./books/share-sheet";
import { BookPage, BookTabs, FilterChips, Finder, PickRow, TopPill } from "./books/ui";
import { WaitingCard, WaitingSheet } from "./books/waiting";
import { Sheet } from "./report/sheets";
import type { FeePaymentDay } from "./types";

const words = feesBooksCopy.payments;
const TABS: readonly Tab[] = ["all", "pending", "cleared", "undone"];
const PAGE = 40;

type Open = { kind: "period" | "count" | "modes" | "share" | "waiting" | "cheques" } | { kind: "bounce"; id: string };

/**
 * Every payment taken, day by day: what came in and how, then the payments
 * (`docs/design/mobile/prototype/fees-more-screens.html`). Every total is the
 * server's, over the whole list and not just the part that is loaded.
 */
export function PaymentsScreen() {
  const { organizationId, schoolId, academicYear, yearPending, ready } = useActiveContext();
  const { has } = usePermissions();
  const canRead = has("fee_payment:read");
  const canReport = has("fee_report:read");
  const lateFees = useCollectedIncludesLateFees();
  const today = todayIso();

  const [picked, setPicked] = useState<{ year: string; period: Period } | null>(null);
  // A month of one session means nothing in another, so changing session starts again.
  const period = academicYear ? (picked?.year === academicYear.id ? picked.period : firstPeriod(academicYear, today)) : "session";
  const [tab, setTab] = useState<Tab>("all");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 300);
  const [modes, setModes] = useState<Mode[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [pulling, setPulling] = useState(false);
  const close = (kind: Open["kind"]) => setOpen((now) => (now?.kind === kind ? null : now));

  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "" };
  const enabled = ready && canRead && Boolean(organizationId && schoolId && academicYear);
  const range = rangeOf(period, today);
  const asked = { ...scope, ...range, status: tab, search: search || undefined, modes: modes.length ? modes : undefined };

  // The card at the top keeps the whole period's money while the list below is narrowed.
  const top = trpc.fees.dashboard.receipts.useQuery({ ...scope, ...range, pageSize: 5, days: true }, { enabled, placeholderData: keepPreviousData });
  const list = trpc.fees.dashboard.receipts.useInfiniteQuery(
    { ...asked, pageSize: PAGE, days: true },
    {
      enabled,
      getNextPageParam: (last, pages) => (pages.length * PAGE < last.total ? pages.length + 1 : undefined),
      placeholderData: keepPreviousData,
    },
  );
  // A cheque from an earlier month still needs clearing, whichever month is showing.
  const waiting = trpc.fees.dashboard.receipts.useQuery({ ...scope, status: "pending", pageSize: 100 }, { enabled });

  const first = list.data?.pages[0];
  const days = useMemo(() => byDate(list.data?.pages.flatMap((page) => page.rows) ?? [], (row) => row.paymentDate), [list.data]);
  const totals = useMemo(() => {
    const map = new Map<string, FeePaymentDay[]>();
    for (const day of first?.byDay ?? []) map.set(day.date, [...(map.get(day.date) ?? []), day]);
    return map;
  }, [first]);

  const openPayment = useCallback((id: string) => {
    router.push({ pathname: "/fees/payments/[paymentId]", params: { paymentId: id } });
  }, []);

  const plain = (body: ReactNode) => (
    <ScreenFrame title={words.title} backAccessibilityLabel={copy.common.back} titleTestID="fee-payments-title">
      {body}
    </ScreenFrame>
  );
  if (ready && !canRead) return plain(<EmptyState icon="lock" title={copy.fees.payments.deniedTitle} message={copy.fees.payments.deniedBody} testID="fee-payments-denied" />);
  if (ready && !organizationId) return plain(<EmptyState icon="school" title={copy.fees.noBranchTitle} message={copy.fees.noBranchBody} testID="fee-payments-no-branch" />);
  if (ready && !yearPending && !academicYear) return plain(<EmptyState icon="calendar" title={copy.fees.payments.noYearTitle} message={copy.fees.payments.noYearBody} testID="fee-payments-no-year" />);

  const refresh = () => {
    setPulling(true);
    void Promise.all([top.refetch(), list.refetch(), waiting.refetch()]).finally(() => setPulling(false));
  };
  const setPeriod = (next: Period) => {
    if (academicYear) setPicked({ year: academicYear.id, period: next });
    setOpen(null);
  };
  const failed = (top.isError && !top.data) || (list.isError && !first);
  const lit = litWay(modes);
  const narrowed = Boolean(search || modes.length);
  const held = waiting.data;
  const bounce = paymentActions("pending", has).find((action) => action.action === "bounce");

  const head = (
    <>
      {top.data ? (
        <PaymentTop
          days={top.data.byDay}
          lateFees={lateFees}
          lit={lit}
          onWay={(way) => setModes(lit === way ? [] : [...WAY_MODES[way]])}
          onCount={() => setOpen({ kind: "count" })}
          onShare={() => setOpen({ kind: "share" })}
        />
      ) : failed ? null : (
        <Skeleton width="auto" height={148} style={styles.block} />
      )}
      {failed ? null : (
        <>
          <BookTabs value={tab} options={TABS.map((id) => ({ value: id, label: words.tabs[id], count: first?.tabs[id] }))} onChange={setTab} testID="fee-payments-filter" />
          <Finder value={typed} onChange={setTyped} placeholder={words.search} filterOn={modes.length > 0} onFilter={() => setOpen({ kind: "modes" })} testID="fee-payments" />
          <FilterChips
            chips={lit ? [{ id: lit, label: words.ways[lit] }] : modes.map((mode) => ({ id: mode, label: paymentModeLabel(mode) }))}
            onRemove={(id) => setModes((now) => (id === lit ? [] : now.filter((mode) => mode !== id)))}
            testID="fee-payments-chip"
          />
          {held && held.total > 0 && tab === "all" && !narrowed ? (
            <WaitingCard rows={held.rows} count={held.total} amount={held.pendingAmount} onPress={() => setOpen({ kind: "waiting" })} />
          ) : null}
        </>
      )}
      {failed ? (
        <View style={styles.block}>
          <ErrorCard
            cause={top.error ?? list.error}
            onRetry={() => {
              void top.refetch();
              void list.refetch();
            }}
            testID="fee-payments-error"
          />
        </View>
      ) : !first ? (
        <View style={[styles.block, styles.gap]}>
          <Skeleton height={190} />
          <Skeleton height={190} />
        </View>
      ) : days.length === 0 ? (
        <View style={styles.block}>
          {narrowed || tab !== "all" ? (
            <EmptyState icon="search" title={words.noMatchTitle} message={words.noMatchBody} testID="fee-payments-filter-empty">
              <CapsuleButton
                title={words.clearFilters}
                variant="secondary"
                size="compact"
                onPress={() => {
                  setTyped("");
                  setModes([]);
                  setTab("all");
                }}
                testID="fee-payments-clear-filters"
              />
            </EmptyState>
          ) : (
            <EmptyState icon="receipt" title={words.noneTitle(periodWhen(period))} message={words.noneBody} testID="fee-payments-empty">
              {period === "session" ? null : <CapsuleButton title={words.seeSession} variant="secondary" size="compact" onPress={() => setPeriod("session")} testID="fee-payments-see-session" />}
            </EmptyState>
          )}
        </View>
      ) : null}
    </>
  );

  return (
    <>
      <BookPage
        title={words.title}
        actions={
          <>
            {academicYear ? <TopPill label={periodLabel(period)} after="chevronDown" onPress={() => setOpen({ kind: "period" })} testID="fee-payments-period" /> : null}
            {canReport ? <TopPill icon="ledger" say={words.ledger} onPress={() => router.push("/fees/ledger")} testID="fee-payments-ledger" /> : null}
          </>
        }
        head={head}
        days={days}
        dayKey={(day) => day.date}
        renderDay={(day) => (
          <View style={list.isPlaceholderData ? styles.stale : null}>
            <PaymentDay date={day.date} today={day.date === today} rows={day.rows} days={totals.get(day.date) ?? NO_DAYS} tab={tab} lateFees={lateFees} narrowed={modes.length > 0} onOpen={openPayment} />
          </View>
        )}
        foot={
          list.isFetchNextPageError ? (
            <View style={styles.block}>
              <ErrorCard cause={list.error} onRetry={() => void list.fetchNextPage()} testID="fee-payments-more-error" />
            </View>
          ) : list.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent} accessibilityLabel={feesBooksCopy.loadingMore} style={styles.more} />
          ) : null
        }
        onEnd={() => {
          if (list.hasNextPage && !list.isFetching) void list.fetchNextPage();
        }}
        onRefresh={enabled ? refresh : undefined}
        refreshing={pulling}
        testID="fee-payments"
      />

      {academicYear && open?.kind === "period" ? <PeriodSheet session={academicYear} value={period} onPick={setPeriod} onClose={() => close("period")} testID="fee-payments-periods" /> : null}
      {top.data && open?.kind === "count" ? <CountSheet days={top.data.byDay} refunded={top.data.refunded} lateFees={lateFees} onClose={() => close("count")} /> : null}
      {open?.kind === "modes" ? (
        <Sheet
          title={words.typeTitle}
          onClose={() => close("modes")}
          footer={
            <View style={styles.pair}>
              <CapsuleButton title={feesBooksCopy.clearAll} variant="secondary" size="compact" disabled={!modes.length} onPress={() => setModes([])} style={styles.half} testID="fee-payments-modes-clear" />
              <CapsuleButton title={feesBooksCopy.done} size="compact" onPress={() => close("modes")} style={styles.half} testID="fee-payments-modes-done" />
            </View>
          }
          testID="fee-payments-modes"
        >
          {MODES.map((mode) => (
            <PickRow
              key={mode}
              many
              label={paymentModeLabel(mode)}
              on={modes.includes(mode)}
              onPress={() => setModes((now) => (now.includes(mode) ? now.filter((id) => id !== mode) : [...now, mode]))}
              testID={`fee-payments-mode-${mode}`}
            />
          ))}
        </Sheet>
      ) : null}
      {organizationId && schoolId && held && open?.kind === "waiting" ? (
        <WaitingSheet
          organizationId={organizationId}
          schoolId={schoolId}
          rows={held.rows}
          canMark={bounce !== undefined}
          onOpen={(id) => {
            setOpen(null);
            openPayment(id);
          }}
          onBounced={(id) => setOpen({ kind: "bounce", id })}
          onPrint={() => setOpen({ kind: "cheques" })}
          onClose={() => close("waiting")}
        />
      ) : null}
      {organizationId && schoolId && bounce && open?.kind === "bounce" ? (
        <TransitionSheet organizationId={organizationId} schoolId={schoolId} spec={bounce} paymentId={open.id} onClose={() => setOpen({ kind: "waiting" })} onDone={() => setOpen({ kind: "waiting" })} />
      ) : null}
      {academicYear && (open?.kind === "share" || open?.kind === "cheques") ? (
        <ShareSheet scope={scope} session={academicYear} period={period} asked={{ payments: asked }} canReport={canReport} only={open.kind === "cheques" ? "cheques" : undefined} onClose={() => setOpen(null)} testID="fee-payments-share-sheet" />
      ) : null}
    </>
  );
}

const NO_DAYS: FeePaymentDay[] = [];

const styles = StyleSheet.create({
  block: { marginTop: spacing.md, marginHorizontal: spacing.lg },
  gap: { gap: spacing.md },
  stale: { opacity: 0.5 },
  more: { marginTop: spacing.xl },
  pair: { flexDirection: "row", gap: spacing.sm },
  half: { flex: 1 },
});
