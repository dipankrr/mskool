import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { BottomSheetModal, BottomSheetView } from "../../../components/bottom-sheet";
import { ErrorCard } from "../../../components/error-card";
import { SheetScrollView } from "../../../components/sheet-scroll-view";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { Alert } from "../../../lib/alert";
import { copy } from "../../../lib/copy";
import { monthNameOf, paymentModeLabel } from "../../../lib/fees";
import { feesReportCopy as words } from "../../../lib/fees-report-copy";
import { formatMoney } from "../../../lib/money";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { radius, spacing, touch } from "../../../theme/tokens";
import { Dot } from "../home/dot";
import type { FeeMonthReport, FeeMonthStudent } from "../types";
import { dayLong, dayTaken, paise, rupees, wayColor, type ReportClass, type ReportDay } from "./figures";
import { Line } from "./parts";

type Scope = { organizationId: string; schoolId: string; academicYearId: string };

const PAGE = 100;
/** Room for a sheet's own button under what scrolls. */
const FOOTER = 72;
/** Receipts whose money never arrived, or hasn't yet: listed, but in no total. */
const NOT_IN = new Set(["pending", "bounced", "cancelled"]);

/** Mounted while open, so each opening starts fresh. `footer` stays put under what scrolls. */
export function Sheet({ title, sub, onClose, children, footer, testID }: { title: string; sub?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; testID: string }) {
  const ref = useRef<BottomSheetModal>(null);
  useEffect(() => {
    ref.current?.present();
  }, []);
  return (
    <BottomSheetModal
      ref={ref}
      enablePanDownToClose
      onDismiss={onClose}
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.grabber }}
    >
      <BottomSheetView style={styles.sheet}>
        <View style={styles.head} testID={testID}>
          <View style={styles.grow}>
            <ThemedText accessibilityRole="header" variant="name" numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.title}>
              {title}
            </ThemedText>
            {sub ? (
              <ThemedText variant="meta" maxFontSizeMultiplier={1.3}>
                {sub}
              </ThemedText>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={words.close} onPress={() => ref.current?.dismiss()} style={styles.round} testID={`${testID}-close`}>
            <AppIcon name="close" size={20} color={colors.muted} />
          </Pressable>
        </View>
        <SheetScrollView opensAt={0.6} below={footer ? spacing.xxl + FOOTER : spacing.xxl}>
          {children}
        </SheetScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </BottomSheetView>
    </BottomSheetModal>
  );
}

function Waiting() {
  return (
    <View style={styles.pad}>
      <Skeleton height={44} />
      <Skeleton height={44} />
      <Skeleton height={44} />
    </View>
  );
}

export function DaySheet({ day, scope, onClose }: { day: ReportDay; scope: Scope; onClose: () => void }) {
  const list = trpc.fees.dashboard.receipts.useQuery({ ...scope, from: day.date, to: day.date, pageSize: PAGE });
  return (
    <Sheet title={dayLong(day.date)} sub={words.dayTotal(rupees(dayTaken(day)), day.receipts)} onClose={onClose} testID="fee-report-day">
      {list.data ? (
        <>
          {list.data.rows.map((row, index) => (
            <Line
              key={row.id}
              first={index === 0}
              strong
              label={row.studentName}
              sub={[[row.className, row.sectionName].filter(Boolean).join(" "), row.receiptNumber].filter(Boolean).join(", ")}
              value={formatMoney(row.totalAmount)}
              tone={NOT_IN.has(row.status) ? "muted" : undefined}
              valueSub={
                <View style={styles.way}>
                  <Dot color={wayColor(row.mode)} />
                  <ThemedText variant="meta" maxFontSizeMultiplier={1.2}>
                    {[paymentModeLabel(row.mode), words.status[row.status]].filter(Boolean).join(", ")}
                  </ThemedText>
                </View>
              }
            />
          ))}
          {list.data.total > list.data.rows.length ? (
            <ThemedText variant="meta" style={styles.foot}>
              {words.allReceipts(list.data.rows.length)}
            </ThemedText>
          ) : null}
        </>
      ) : list.isError ? (
        <View style={styles.pad}>
          <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="fee-report-day-error" />
        </View>
      ) : (
        <Waiting />
      )}
    </Sheet>
  );
}

export function ClassSheet({ row, month, scope, onClose }: { row: ReportClass; month: string; scope: Scope; onClose: () => void }) {
  const list = trpc.fees.dashboard.monthReportClass.useQuery({ ...scope, month, classId: row.classId ?? "" });
  const students = list.data?.students ?? [];
  const anyCall = students.some(canCall);
  return (
    <Sheet
      title={row.className ?? words.noClass}
      sub={row.unpaid > 0 ? words.classTotal(row.unpaid, row.students, formatMoney(row.left), monthNameOf(month)) : words.classPaid}
      onClose={onClose}
      testID="fee-report-class"
    >
      {list.isError && !list.data ? (
        <View style={styles.pad}>
          <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="fee-report-class-error" />
        </View>
      ) : !list.data ? (
        <Waiting />
      ) : (
        <>
          {students.some((student) => student.held) ? (
            <ThemedText variant="meta" color={colors.tone.caution.fg} style={styles.foot}>
              {words.held}
            </ThemedText>
          ) : null}
          {students.map((student, index) => (
            <Student key={student.studentId} student={student} first={index === 0} room={anyCall} />
          ))}
        </>
      )}
    </Sheet>
  );
}

/** Nobody is asked for money they have since paid, or that may already be paid. */
const canCall = (student: FeeMonthStudent): boolean =>
  Boolean(student.parentPhone) && paise(student.leftNow) > 0n && !student.held;

/** `room` keeps the amounts in line when some of the class can be called and this one can't. */
function Student({ student, first, room }: { student: FeeMonthStudent; first: boolean; room: boolean }) {
  const now = paise(student.leftNow);
  const left = paise(student.left);
  const phone = student.parentPhone;
  return (
    <Line
      first={first}
      strong
      label={student.studentName}
      sub={[
        student.sectionName,
        student.rollNumber ? words.roll(student.rollNumber) : null,
        left < paise(student.fees) ? words.part : null,
        student.leftSchool ? words.leftSchool : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      value={formatMoney(student.left)}
      tone={now === 0n ? "muted" : undefined}
      valueSub={now === 0n ? words.paidSince : now < left ? words.leftNow(formatMoney(student.leftNow)) : undefined}
      after={
        canCall(student) ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={words.call(student.studentName)}
            accessibilityHint={copy.students.profile.callHint}
            onPress={() => {
              Linking.openURL(`tel:${phone}`).catch(() => Alert.alert(copy.students.profile.callFailed));
            }}
            style={styles.call}
          >
            <AppIcon name="call" size={20} color={colors.accent} />
          </Pressable>
        ) : room ? (
          <View style={styles.noCall} />
        ) : null
      }
    />
  );
}

export function MonthSheet({ report, onPick, onClose }: { report: FeeMonthReport; onPick: (month: string) => void; onClose: () => void }) {
  return (
    <Sheet title={words.chooseMonth} sub={words.chooseMonthHint} onClose={onClose} testID="fee-report-months">
      <View style={styles.months}>
        {report.months.map(({ month, received }) => {
          const on = month === report.month;
          const off = received === null;
          return (
            <Pressable
              key={month}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: off }}
              disabled={off}
              onPress={() => onPick(month)}
              style={({ pressed }) => [styles.month, on ? styles.monthOn : null, pressed ? styles.dim : null]}
              testID={`fee-report-month-${month}`}
            >
              <ThemedText variant="bodyStrong" color={off ? colors.chevron : colors.ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1}>
                {monthNameOf(month)}
              </ThemedText>
              <ThemedText variant="meta" color={off ? colors.chevron : colors.muted} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1}>
                {off ? words.notStarted : formatMoney(received)}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingBottom: spacing.xxl },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  title: { fontSize: 20 },
  grow: { flex: 1, minWidth: 0 },
  round: { width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center" },
  pad: { gap: spacing.sm, padding: spacing.lg },
  footer: { height: FOOTER, justifyContent: "center", paddingHorizontal: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  foot: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  way: { flexDirection: "row", alignItems: "center", gap: 6 },
  call: { width: touch.min, height: touch.min, marginRight: -spacing.sm, alignItems: "center", justifyContent: "center" },
  noCall: { width: touch.min - spacing.sm },
  months: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, padding: spacing.lg },
  month: { flexBasis: "30%", flexGrow: 1, height: 62, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.xs, backgroundColor: colors.canvas },
  monthOn: { borderWidth: 2, borderColor: colors.ink },
  dim: { opacity: 0.6 },
});
