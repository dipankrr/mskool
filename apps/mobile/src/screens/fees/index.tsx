import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { router, useFocusEffect, type Href } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { keepPreviousData } from "@tanstack/react-query";

import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { Skeleton } from "../../components/skeleton";
import { useHideTabBarOnScroll, useTabBarSpace } from "../../components/tab-bar";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useSessionOpen } from "../../hooks/use-session-open";
import { copy } from "../../lib/copy";
import { monthNameOf } from "../../lib/fees";
import { feesCopy } from "../../lib/fees-copy";
import { feesCheckCopy, isMoneyKind, titleOfGroup } from "../../lib/fees-check-copy";
import { feesHomeCopy as words } from "../../lib/fees-home-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { AnchoredMenu, MenuRow, useAnchoredMenu } from "../students/list/menu";
import { DuesSheet } from "./dues-sheet";
import { FeesPrintSheet } from "./fees-print-sheet";
import { DueHero, DueHeroSkeleton, type DueView } from "./home/due-hero";
import { FeesTop, TopButton } from "./home/fees-top";
import { monthBars } from "./home/figures";
import { HighestDues } from "./home/highest-dues";
import { PayField } from "./home/pay-field";
import { Today } from "./home/today";
import { UrgentBlock, type UrgentItem } from "./home/urgent-block";
import type { DashboardRowData, FeesCheck, FeesDesk, FeesOverview } from "./types";

const HIGHEST_SHOWN = 5;

const openPayments = () => router.push("/fees/payments");
const openCollect = (params?: Record<string, string>) =>
  router.push({ pathname: "/fees/collect", params } as Href);
const openStudent = (row: DashboardRowData) =>
  router.push({
    pathname: "/fees/student/[studentId]",
    params: {
      studentId: row.studentId,
      admissionNumber: row.admissionNumber,
      studentName: row.studentName,
    },
  });

/**
 * The Fees tab (2026-12, `docs/design/mobile/prototype/fees-tab-colors.html`,
 * "Mint"): what's due as two figures that switch the picture under them, the
 * Collect field, anything losing the school money in solid red, who owes most,
 * and today's payments. Finding a student happens behind Collect, not here.
 *
 * Green is always money received and red is always money due. Every figure comes
 * from the server, so no two screens can add up differently.
 */
export function FeesScreen({ variant = "pushed" }: { variant?: "pushed" | "tab" }) {
  const { organizationId, schoolId, academicYear, yearPending, ready } = useActiveContext();
  const { has, hasAny } = usePermissions();
  const sessionOpen = useSessionOpen();
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const hideTabBarOnScroll = useHideTabBarOnScroll();
  const menu = useAnchoredMenu();

  const canReadDesk = hasAny("fee_report:read", "student_fee_assignment:read");
  const canReadReport = has("fee_report:read");
  const canReadPayments = has("fee_payment:read");
  const canSetup = hasAny("fee_structure:read", "fee_head:read");
  const canCheck = has("fee_structure:read") && Boolean(schoolId);
  const canFilter = has("class:read") && has("section:read");
  const canCollect = has("fee_payment:create") && sessionOpen;
  const canCreateDues = has("student_fee_assignment:update") && sessionOpen;

  const [view, setView] = useState<DueView>("month");
  const [chosenMonth, setChosenMonth] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"dues" | "print" | null>(null);
  const [pulling, setPulling] = useState(false);

  // Dark text on the mint. No cleanup: dark is the app's default, and the next
  // tab may already have set its own by the time this one blurs.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("dark");
    }, []),
  );

  const enabled = ready && canReadReport && Boolean(organizationId) && Boolean(academicYear?.id);
  const input = {
    schoolId: schoolId ?? "",
    organizationId: organizationId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const overview = trpc.fees.dashboard.overview.useQuery(input, { enabled });
  const desk = trpc.fees.dashboard.desk.useQuery(input, { enabled });
  const data = overview.data;

  const bars = useMemo(
    () => (data && desk.data ? monthBars(desk.data, data.month) : null),
    [data, desk.data],
  );
  // A month chosen before the branch or session changed may no longer have a bar.
  const month =
    view === "total" && bars?.some((bar) => bar.key === chosenMonth) ? chosenMonth : null;

  const highest = trpc.fees.dashboard.list.useQuery(
    {
      ...input,
      view: "year",
      sort: "highest",
      show: "owes",
      month: month ?? undefined,
      pageSize: HIGHEST_SHOWN,
    },
    { enabled, placeholderData: keepPreviousData },
  );

  const check = trpc.fees.check.list.useQuery(input, { enabled: enabled && canCheck });

  const printing = sheet === "print";
  const classes = trpc.academic.class.list.useQuery(
    { organizationId: input.organizationId, schoolId: input.schoolId },
    { enabled: enabled && canFilter && printing, staleTime: 5 * 60_000 },
  );
  const sections = trpc.academic.section.list.useQuery(input, {
    enabled: enabled && canFilter && printing,
    staleTime: 5 * 60_000,
  });

  const canPrint = enabled && Boolean(schoolId);
  const showPay = canCollect && enabled;

  const menuRows = [
    {
      key: "print",
      label: words.menu.print,
      // Print sits beside Collect; the menu keeps it only when that field is hidden.
      show: canPrint && !showPay,
      onPress: () => setSheet("print"),
    },
    {
      key: "report",
      label: words.menu.report,
      show: canReadReport,
      onPress: () => router.push("/fees/report"),
    },
    {
      key: "ledger",
      label: words.menu.ledger,
      show: canReadReport,
      onPress: () => router.push("/fees/ledger"),
    },
    {
      key: "check",
      label: words.menu.check,
      show: canCheck,
      onPress: () => router.push("/fees/check"),
    },
    {
      key: "setup",
      label: words.menu.setup,
      show: canSetup,
      onPress: () => router.push("/fees/setup"),
    },
  ].filter((row) => row.show);

  const refresh = () => {
    setPulling(true);
    void Promise.all([overview.refetch(), desk.refetch(), highest.refetch(), ...(canCheck ? [check.refetch()] : [])]).finally(() =>
      setPulling(false),
    );
  };

  const frame = (body: ReactNode, hero?: ReactNode) => (
    <View style={styles.screen}>
      {/* The page scrolls under this, so the Collect field stops below the clock. */}
      <View style={[styles.statusStrip, { height: insets.top }]} />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingBottom: variant === "tab" ? tabBarSpace : insets.bottom + spacing.xl,
        }}
        stickyHeaderIndices={showPay ? [1] : undefined}
        onScroll={variant === "tab" ? hideTabBarOnScroll : undefined}
        scrollEventThrottle={16}
        refreshControl={
          enabled ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={refresh}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          ) : undefined
        }
        testID="fees-home"
      >
        <FeesTop
          onBack={variant === "pushed" ? () => router.back() : undefined}
          overlapped={showPay}
          actions={
            <>
              {canReadPayments ? (
                <TopButton
                  icon="receipt"
                  label={words.payments}
                  onPress={openPayments}
                  testID="fees-payments"
                />
              ) : null}
              {menuRows.length > 0 ? (
                <TopButton
                  icon="more"
                  label={words.more}
                  attach={menu.attach}
                  onPress={menu.open}
                  testID="fees-more"
                />
              ) : null}
            </>
          }
        >
          {hero}
        </FeesTop>
        {showPay ? (
          <View>
            <PayField
              onFind={() => openCollect({ focus: "1" })}
              onCollect={() => openCollect()}
              onPrint={canPrint ? () => setSheet("print") : undefined}
            />
          </View>
        ) : null}
        <View>{body}</View>
      </ScrollView>

      <AnchoredMenu
        anchor={menu.anchor}
        span="end"
        minWidth={190}
        onClose={menu.close}
        testID="fees-more-menu"
      >
        {menuRows.map((row) => (
          <MenuRow
            key={row.key}
            label={row.label}
            onPress={() => {
              menu.close();
              row.onPress();
            }}
            testID={`fees-more-${row.key}`}
          />
        ))}
      </AnchoredMenu>
      {printing && organizationId && schoolId && academicYear ? (
        <FeesPrintSheet
          organizationId={organizationId}
          schoolId={schoolId}
          academicYearId={academicYear.id}
          sessionStart={academicYear.startDate}
          sessionEnd={academicYear.endDate}
          classes={(classes.data ?? []).map((row) => ({ id: row.id, name: row.name }))}
          sections={(sections.data ?? []).map((row) => ({
            id: row.id,
            name: row.name,
            classId: row.classId,
          }))}
          canReadPayments={canReadPayments}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "dues" && organizationId && schoolId && academicYear ? (
        <DuesSheet
          organizationId={organizationId}
          schoolId={schoolId}
          academicYearId={academicYear.id}
          sessionEnd={academicYear.endDate}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );

  if (!canReadDesk) {
    return frame(
      <EmptyState
        icon="shield"
        title={copy.fees.noAccessTitle}
        message={copy.fees.noAccessBody}
        testID="fees-no-access"
      />,
    );
  }

  if (!ready || yearPending) {
    return frame(<LoadingBody />, <DueHeroSkeleton />);
  }

  if (!organizationId) {
    return frame(
      <EmptyState
        icon="school"
        title={copy.fees.noBranchTitle}
        message={copy.fees.noBranchBody}
        testID="fees-no-branch"
      />,
    );
  }

  if (!academicYear) {
    return frame(
      <EmptyState
        icon="calendar"
        title={copy.fees.noYearTitle}
        message={copy.fees.noYearBody}
        testID="fees-no-year"
      />,
    );
  }

  if (!canReadReport) {
    return frame(
      <EmptyState
        icon="lock"
        title={copy.fees.noReportTitle}
        message={copy.fees.noReportBody}
        testID="fees-no-report"
      >
        {canReadPayments ? (
          <CapsuleButton
            title={copy.fees.openPayments}
            variant="secondary"
            size="compact"
            onPress={openPayments}
            testID="fees-open-payments"
          />
        ) : null}
      </EmptyState>,
    );
  }

  if (!data) {
    return overview.isError
      ? frame(
          <View style={styles.block}>
            <ErrorCard
              cause={overview.error}
              onRetry={() => void overview.refetch()}
              testID="fees-error"
            />
          </View>,
        )
      : frame(<LoadingBody />, <DueHeroSkeleton />);
  }

  const noSetup = !data.setup.hasFeeTypes || data.setup.structures === 0;

  return frame(
    <>
      {sessionOpen ? (
        <UrgentBlock
          items={urgentItems(data, desk.data, check.data, {
            canSetup,
            canSeePlans: has("fee_structure:read"),
            canCreateDues,
            onCreateDues: () => setSheet("dues"),
          })}
        />
      ) : (
        <View style={styles.block}>
          <Notice tone="caution" message={copy.fees.sessionClosed} testID="fees-session-closed" />
        </View>
      )}

      {noSetup && highest.data?.rows.length === 0 ? (
        <EmptyState
          icon="fees"
          title={feesCopy.dashboard.emptySetupTitle}
          message={feesCopy.dashboard.emptySetupBody}
          testID="fees-empty-setup"
        />
      ) : (
        <HighestDues
          month={month}
          data={highest.data}
          waiting={highest.isPlaceholderData}
          error={highest.data ? null : highest.error}
          onRetry={() => void highest.refetch()}
          onAll={() =>
            openCollect({
              mode: "browse",
              show: "owes",
              sort: "highest",
              ...(month ? { month } : null),
            })
          }
          onOpen={openStudent}
        />
      )}

      {canReadPayments ? (
        <Today
          overview={data}
          today={desk.data?.today}
          failed={desk.isError}
          onAll={openPayments}
          onOpen={(paymentId) =>
            router.push({ pathname: "/fees/payments/[paymentId]", params: { paymentId } })
          }
        />
      ) : null}

      {desk.isError && !desk.data ? (
        <View style={styles.block}>
          <ErrorCard
            cause={desk.error}
            onRetry={() => void desk.refetch()}
            testID="fees-desk-error"
          />
        </View>
      ) : null}
    </>,
    <DueHero
      overview={data}
      bars={bars}
      barsFailed={desk.isError}
      view={view}
      selected={month}
      onView={(next) => {
        setView(next);
        setChosenMonth(null);
      }}
      onSelect={setChosenMonth}
    />,
  );
}

/** What is losing the school money right now, worst first. */
function urgentItems(
  overview: FeesOverview,
  desk: FeesDesk | undefined,
  check: FeesCheck | undefined,
  can: {
    canSetup: boolean;
    canSeePlans: boolean;
    canCreateDues: boolean;
    onCreateDues: () => void;
  },
): UrgentItem[] {
  const items: UrgentItem[] = [];
  const { setup, paused, studentsNotBilled } = overview;
  const hasPlans = setup.structures > 0;

  // With no plan at all, "finish fee setup" says it once for every class.
  // The Fees check covers the two plain counts below, with the reason for each.
  const losing = check?.groups.filter((group) => isMoneyKind(group.kind)) ?? [];
  if (hasPlans && losing.length > 0) {
    items.push({
      key: "check",
      icon: "warning",
      title: feesCheckCopy.home(losing.length),
      body: losing.map(titleOfGroup).join(" · "),
      onPress: () => router.push("/fees/check"),
    });
  }
  if (!check && hasPlans && studentsNotBilled > 0) {
    items.push({
      key: "not-billed",
      icon: "warning",
      title: words.urgent.notBilled(studentsNotBilled),
      body: words.urgent.notBilledBody,
      onPress: () => openCollect({ mode: "browse", show: "not_billed" }),
    });
  }
  const noPlan = desk?.classesWithoutPlan ?? [];
  if (!check && hasPlans && noPlan.length > 0 && can.canSeePlans) {
    items.push({
      key: "no-plan",
      icon: "warning",
      title: words.urgent.noPlan(noPlan.map((row) => row.name)),
      body: words.urgent.noPlanBody,
      onPress: () => router.push("/fees/setup/structures"),
    });
  }
  // Automatic is paused, so nobody else will add these.
  if (paused && paused.missingDues > 0 && can.canCreateDues) {
    items.push({
      key: "paused",
      icon: "clock",
      title: words.urgent.paused(monthNameOf(overview.month)),
      body: words.urgent.pausedBody(paused.missingDues),
      onPress: can.onCreateDues,
    });
  }
  const steps = [setup.hasFeeTypes, hasPlans, hasPlans && setup.structuresNotStarted === 0];
  const done = steps.filter(Boolean).length;
  if (can.canSetup && done < steps.length) {
    items.push({
      key: "setup",
      icon: "settings",
      title: feesCopy.dashboard.setupCardTitle,
      body: feesCopy.dashboard.setupCardBody(done, steps.length),
      onPress: () => router.push("/fees/setup"),
    });
  }
  return items;
}

function LoadingBody() {
  return (
    <View style={styles.loading}>
      <Skeleton width={140} height={22} />
      <Skeleton height={252} />
      <Skeleton width={110} height={22} />
      <Skeleton height={150} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  statusStrip: { backgroundColor: colors.feesTop },
  scroll: { flex: 1 },
  block: { marginTop: 14, marginHorizontal: spacing.lg },
  loading: { gap: spacing.md, paddingTop: 18, paddingHorizontal: spacing.lg },
});
