import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { keepPreviousData } from "@tanstack/react-query";

import { AppIcon } from "../../../components/app-icon";
import { EmptyState } from "../../../components/empty-state";
import { ErrorCard } from "../../../components/error-card";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { useActiveContext } from "../../../hooks/use-active-context";
import { usePermissions } from "../../../hooks/use-permissions";
import { copy } from "../../../lib/copy";
import { monthNameOf } from "../../../lib/fees";
import { feesReportCopy as words } from "../../../lib/fees-report-copy";
import { formatMoney } from "../../../lib/money";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, radius, spacing, touch } from "../../../theme/tokens";
import { Dot } from "../home/dot";
import { FeesTop, TopButton } from "../home/fees-top";
import { PrintSheet } from "../print-sheet";
import type { FeeMonthReport } from "../types";
import { against, dayLong, paise, type ReportClass, type ReportDay } from "./figures";
import { Owed } from "./owed";
import { Received } from "./received";
import { ClassSheet, DaySheet, MonthSheet } from "./sheets";

type View_ = "received" | "owed";
type Open = { kind: "month" } | { kind: "print" } | { kind: "day"; day: ReportDay } | { kind: "class"; row: ReportClass };

/**
 * One month's fee report (ADR-117, `docs/design/mobile/prototype/monthly-fee-report.html`):
 * what came in, or what parents still owed when the month ended, one at a time.
 * Every figure is the server's, the same ones the web page and the paper show.
 */
export function FeeReportScreen() {
  const { organizationId, schoolId, academicYear, yearPending, ready } = useActiveContext();
  const { has } = usePermissions();
  const insets = useSafeAreaInsets();
  const canRead = has("fee_report:read");
  const enabled = ready && canRead && Boolean(organizationId && schoolId && academicYear);
  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "" };

  const [month, setMonth] = useState<string | undefined>();
  const [view, setView] = useState<View_>("received");
  const [open, setOpen] = useState<Open | null>(null);
  const [pulling, setPulling] = useState(false);
  const query = trpc.fees.dashboard.monthReport.useQuery({ ...scope, month }, { enabled, placeholderData: keepPreviousData });
  const utils = trpc.useUtils();
  const report = query.data;
  const close = () => setOpen(null);

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("dark");
    }, []),
  );

  const refresh = () => {
    setPulling(true);
    void query.refetch().finally(() => setPulling(false));
  };

  const frame = (body: ReactNode, top?: ReactNode) => (
    <View style={styles.screen}>
      <View style={[styles.statusStrip, { height: insets.top }]} />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}
        refreshControl={
          enabled ? <RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} /> : undefined
        }
        testID="fee-report"
      >
        <FeesTop
          title={words.title}
          onBack={() => router.back()}
          overlapped={false}
          actions={report ? <TopButton icon="share" label={words.share} onPress={() => setOpen({ kind: "print" })} testID="fee-report-share" /> : null}
        >
          {top}
        </FeesTop>
        {body}
      </ScrollView>

      {report && open?.kind === "month" ? (
        <MonthSheet
          report={report}
          onClose={close}
          onPick={(next) => {
            setMonth(next);
            close();
          }}
        />
      ) : null}
      {open?.kind === "day" ? <DaySheet day={open.day} scope={scope} onClose={close} /> : null}
      {report && open?.kind === "class" ? <ClassSheet row={open.row} month={report.month} scope={scope} onClose={close} /> : null}
      {report && open?.kind === "print" ? (
        <PrintSheet
          title={words.printTitle(monthNameOf(report.month))}
          load={() =>
            utils.fees.document.monthReport.fetch(
              { organizationId: scope.organizationId, schoolId: scope.schoolId, data: { academicYearId: scope.academicYearId, month: report.month } },
              { staleTime: 0 },
            )
          }
          onClose={close}
          testIDPrefix="fee-report-print"
        >
          <ThemedText variant="meta">{words.printBody}</ThemedText>
        </PrintSheet>
      ) : null}
    </View>
  );

  if (ready && !canRead) {
    return frame(<EmptyState icon="lock" title={copy.fees.noReportTitle} message={copy.fees.noReportBody} testID="fee-report-denied" />);
  }
  if (ready && !yearPending && !academicYear) {
    return frame(<EmptyState icon="calendar" title={copy.fees.noYearTitle} message={copy.fees.noYearBody} testID="fee-report-no-year" />);
  }
  if (!report) {
    return frame(
      <View style={styles.block}>
        {query.isError ? (
          <ErrorCard cause={query.error} onRetry={() => void query.refetch()} testID="fee-report-error" />
        ) : (
          <>
            <Skeleton height={210} />
            <Skeleton height={150} />
            <Skeleton height={150} />
          </>
        )}
      </View>,
      query.isError ? null : <Skeleton height={118} style={styles.topSkeleton} />,
    );
  }

  return frame(
    <View style={query.isPlaceholderData ? styles.waiting : null} pointerEvents={query.isPlaceholderData ? "none" : "auto"}>
      {query.isError ? (
        <View style={styles.block}>
          <ErrorCard cause={query.error} onRetry={() => void query.refetch()} testID="fee-report-error" />
        </View>
      ) : null}
      {/* Keyed by month, so a day or "show all" chosen in one month isn't carried into the next. */}
      {view === "received" ? (
        <Received key={report.month} report={report} onDay={has("fee_payment:read") ? (day) => setOpen({ kind: "day", day }) : undefined} />
      ) : (
        <Owed key={report.month} report={report} onClass={(row) => setOpen({ kind: "class", row })} />
      )}
    </View>,
    <Top report={report} view={view} onView={setView} onMonth={setMonth} onChoose={() => setOpen({ kind: "month" })} />,
  );
}

function Top({
  report,
  view,
  onView,
  onMonth,
  onChoose,
}: {
  report: FeeMonthReport;
  view: View_;
  onView: (view: View_) => void;
  onMonth: (month: string) => void;
  onChoose: () => void;
}) {
  const month = monthNameOf(report.month);
  const started = report.months.filter((row) => row.received !== null);
  const at = started.findIndex((row) => row.month === report.month);
  const before = started[at - 1]?.month;
  const after = started[at + 1]?.month;
  const { net, before: last } = report.received;
  const line =
    view === "owed"
      ? against(paise(report.owed.close), paise(report.owed.open), words.onFirst(month))
      : last
        ? against(paise(net), paise(last.net), report.running ? words.byDay(dayLong(last.to)) : monthNameOf(last.month))
        : words.firstMonth;
  return (
    <View style={styles.top}>
      <View style={styles.monthBar}>
        <Arrow icon="chevronLeft" label={words.previous} month={before} onMonth={onMonth} testID="fee-report-previous" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${month} ${report.month.slice(0, 4)}`}
          accessibilityHint={words.chooseMonth}
          onPress={onChoose}
          style={({ pressed }) => [styles.monthName, pressed ? styles.dim : null]}
          testID="fee-report-month"
        >
          <ThemedText variant="name" color={colors.onFeesTop} maxFontSizeMultiplier={1.3}>
            {month} {report.month.slice(0, 4)}
          </ThemedText>
          <AppIcon name="chevronDown" size={16} color={colors.onFeesTop} />
        </Pressable>
        <Arrow icon="chevronRight" label={words.next} month={after} onMonth={onMonth} testID="fee-report-next" />
      </View>
      <View style={styles.pair} accessibilityRole="tablist">
        <Figure label={words.received} value={formatMoney(net)} dot={colors.feesReceived} on={view === "received"} onPress={() => onView("received")} testID="fee-report-tab-received" />
        <Figure label={words.owed} value={formatMoney(report.owed.close)} dot={colors.feesDue} on={view === "owed"} onPress={() => onView("owed")} testID="fee-report-tab-owed" />
      </View>
      <ThemedText variant="meta" color={colors.onFeesTopMuted} maxFontSizeMultiplier={1.3} style={styles.line}>
        {line}
      </ThemedText>
    </View>
  );
}

function Arrow({ icon, label, month, onMonth, testID }: { icon: "chevronLeft" | "chevronRight"; label: string; month?: string; onMonth: (month: string) => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !month }}
      disabled={!month}
      onPress={() => month && onMonth(month)}
      style={({ pressed }) => [styles.arrow, month ? null : styles.off, pressed ? styles.dim : null]}
      testID={testID}
    >
      <AppIcon name={icon} size={20} color={colors.onFeesTop} />
    </Pressable>
  );
}

function Figure({ label, value, dot, on, onPress, testID }: { label: string; value: string; dot: string; on: boolean; onPress: () => void; testID: string }) {
  const color = on ? colors.onFeesTop : colors.onFeesTopMuted;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${label}, ${value}`}
      onPress={onPress}
      style={[styles.figure, on ? styles.figureOn : null]}
      testID={testID}
    >
      <View style={styles.figureLabel}>
        <Dot color={dot} />
        <ThemedText variant="meta" color={color} maxFontSizeMultiplier={1.2}>
          {label}
        </ThemedText>
      </View>
      <ThemedText color={color} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.1} style={on ? styles.amountOn : styles.amount}>
        {value}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  statusStrip: { backgroundColor: colors.feesTop },
  scroll: { flex: 1 },
  block: { gap: spacing.md, marginTop: 14, marginHorizontal: spacing.lg },
  waiting: { opacity: 0.5 },
  topSkeleton: { marginBottom: spacing.md },
  top: { paddingTop: spacing.xs, paddingBottom: 10 },
  monthBar: { minHeight: 48, flexDirection: "row", alignItems: "center", marginBottom: spacing.md, borderRadius: radius.md, backgroundColor: "rgba(255, 255, 255, 0.6)" },
  arrow: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.3 },
  dim: { opacity: 0.6 },
  monthName: { flex: 1, minHeight: touch.min, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  pair: { flexDirection: "row", gap: spacing.lg, paddingHorizontal: spacing.xs },
  figure: { flex: 1, minWidth: 0, paddingBottom: spacing.sm, borderBottomWidth: 2, borderBottomColor: colors.onFeesTopLine },
  figureOn: { borderBottomColor: colors.onFeesTop },
  figureLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  amount: { fontSize: 23, lineHeight: 34, fontFamily: fontFamily.semibold, letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  amountOn: { fontSize: 27, lineHeight: 34, fontFamily: fontFamily.semibold, letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  line: { paddingTop: 9, paddingHorizontal: spacing.xs },
});
