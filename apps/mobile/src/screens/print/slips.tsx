import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { DateField } from "../../components/date-field";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { setSlipPrefs, useSlipPrefs, type SlipRange } from "../../lib/admission-slip-prefs";
import { formatReadableDate, todayIso } from "../../lib/format";
import { isPositiveMoney } from "../../lib/money";
import { printCopy } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { useClassSubjectNames, useExamScope } from "../exams/use-exam-data";
import { AdmissionSlipSheet } from "./admission-slip-sheet";
import { docRows, type PrintDoc } from "./doc-rows";
import { FilterChips, ListBar, PrintFooter, PrintHeader, Sheet, SheetTitle, StudentRow, ink, styles as ps } from "./parts";
import { DocSheet, PickSheet } from "./sheets";

const c = printCopy.slip;
const ALL = "all";
/** The server's ADMISSION_SLIP_PRINT_LIMIT: the most slips one PDF holds. */
const ADMISSION_SLIP_PRINT_LIMIT = 200;
/** The slip type's own hue, as in the mockup's menu. */
export const SLIP_HUE = { fg: "#6941C6", bg: "#F4EBFF" };

type Range = SlipRange | "custom";
type BalanceFilter = "all" | "dues" | "clear";
type SheetState =
  | { kind: "doc" }
  | { kind: "range" }
  | { kind: "class" }
  | { kind: "print"; ids: string[]; sub: string; single: boolean }
  | null;

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const dateOf = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** The days a quick pick covers, ending today (or the session's last day, once it is over). */
export function rangeDays(range: SlipRange, today: string, session: { startDate: string; endDate: string } | null) {
  const day = dateOf(today);
  if (range === "today") return { from: today, to: today };
  if (range === "week") {
    // Monday to today.
    const back = (day.getDay() + 6) % 7;
    return { from: isoOf(new Date(day.getFullYear(), day.getMonth(), day.getDate() - back)), to: today };
  }
  if (range === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  if (!session) return { from: today, to: today };
  const to = today > session.endDate ? session.endDate : today < session.startDate ? session.startDate : today;
  return { from: session.startDate, to };
}

/**
 * ADMISSION SLIPS ON THE PRINT SCREEN (ADR-083). Everyone admitted between two
 * dates, newest first, all ticked; tap a row to leave it out. Chips split on a
 * balance left this session (only for fee readers). Print opens the same sheet
 * as one slip.
 */
export function AdmissionSlipsPrint({ onSwitch }: { onSwitch: (doc: PrintDoc) => void }) {
  const insets = useSafeAreaInsets();
  const scope = useExamScope();
  const { has } = usePermissions();
  const names = useClassSubjectNames();
  const prefs = useSlipPrefs(scope.schoolId);
  const today = todayIso();

  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const [filter, setFilter] = useState<BalanceFilter>("all");
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<SheetState>(null);

  const session = scope.academicYear ? { startDate: scope.academicYear.startDate, endDate: scope.academicYear.endDate } : null;
  const range: Range = custom ? "custom" : prefs.range;
  const days = custom ?? rangeDays(prefs.range, today, session);

  const list = trpc.student.admissionSlip.list.useQuery(
    {
      organizationId: scope.organizationId ?? "",
      schoolId: scope.schoolId ?? "",
      from: days.from,
      to: days.to,
      ...(classId ? { classId } : {}),
    },
    { enabled: scope.ready && Boolean(scope.organizationId && scope.schoolId), staleTime: 15_000 },
  );

  const classes = useMemo(
    () => [...(names.classes.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder),
    [names.classes.data],
  );
  const students = list.data?.students ?? [];
  const canSeeFees = list.data?.canSeeFees ?? false;
  const owing = students.filter((row) => isPositiveMoney(row.balance)).length;
  const visible =
    filter === "all" || !canSeeFees
      ? students
      : students.filter((row) => (filter === "dues" ? isPositiveMoney(row.balance) : !isPositiveMoney(row.balance)));
  const ticked = visible.filter((row) => !unticked.has(row.studentId));
  const rangeLabel = range === "custom" ? c.range.custom : c.range[range];
  const className = classId ? (names.className(classId) ?? "") : c.allClasses;

  const reset = () => setUnticked(new Set());
  const openPrint = (ids: string[], sub: string, single: boolean) => setSheet({ kind: "print", ids, sub, single });

  const frame = (body: React.ReactNode, footer?: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <PrintHeader docName={c.titleMany} onBack={() => router.back()} onDoc={() => setSheet({ kind: "doc" })} />
      {body}
      {footer}
      {sheet?.kind === "doc" ? (
        <DocSheet rows={docRows({ has, closeSheet: () => setSheet(null), onSwitch })} current="slip" onClose={() => setSheet(null)} />
      ) : null}
      {sheet?.kind === "range" ? (
        <RangeSheet
          range={range}
          days={days}
          today={today}
          session={session}
          onApply={(next, picked) => {
            if (next === "custom") setCustom(picked);
            else {
              setCustom(null);
              if (scope.schoolId) setSlipPrefs(scope.schoolId, { range: next });
            }
            reset();
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === "class" ? (
        <PickSheet
          title={printCopy.ctx.classSheet}
          options={[{ id: ALL, label: c.allClasses }, ...classes.map((row) => ({ id: row.id, label: row.name }))]}
          current={classId ?? ALL}
          onPick={(id) => {
            setClassId(id === ALL ? null : id);
            reset();
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="slip-class-sheet"
        />
      ) : null}
      {sheet?.kind === "print" && scope.organizationId && scope.schoolId ? (
        sheet.single ? (
          <SingleSlip
            organizationId={scope.organizationId}
            schoolId={scope.schoolId}
            studentId={sheet.ids[0]!}
            sub={sheet.sub}
            canSeeFees={canSeeFees}
            onClose={() => setSheet(null)}
          />
        ) : (
          <AdmissionSlipSheet
            organizationId={scope.organizationId}
            schoolId={scope.schoolId}
            studentIds={sheet.ids}
            sub={sheet.sub}
            single={null}
            canSeeFees={canSeeFees}
            onClose={() => setSheet(null)}
          />
        )
      ) : null}
    </SafeAreaView>
  );

  const bar = (
    <View>
      <View style={styles.flt}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${c.admitted}: ${rangeLabel}`}
          onPress={() => setSheet({ kind: "range" })}
          style={({ pressed }) => [styles.fc, styles.grow, pressed ? styles.pressed : null]}
          testID="slip-range"
        >
          <View style={styles.fi}>
            <AppIcon name="calendar" size={17} color={SLIP_HUE.fg} />
          </View>
          <View style={styles.grow}>
            <ThemedText style={styles.fcSmall} maxFontSizeMultiplier={1.2}>
              {c.admitted}
            </ThemedText>
            <ThemedText style={styles.fcText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {rangeLabel}
            </ThemedText>
          </View>
          <AppIcon name="chevronDown" size={16} color={colors.muted} />
        </Pressable>
        {names.classes.data ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${printCopy.ctx.klass}: ${className}`}
            onPress={() => setSheet({ kind: "class" })}
            style={({ pressed }) => [styles.fc, pressed ? styles.pressed : null]}
            testID="slip-class"
          >
            <ThemedText style={styles.fcText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {className}
            </ThemedText>
            <AppIcon name="chevronDown" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      <ThemedText style={styles.fmeta} maxFontSizeMultiplier={1.3} testID="slip-range-meta">
        {c.rangeMeta(formatReadableDate(days.from), formatReadableDate(days.to), formatReadableDate(today))}
      </ThemedText>
    </View>
  );

  if (list.isError) {
    return frame(
      <>
        {bar}
        <View style={styles.pad}>
          <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="slip-list-error" />
        </View>
      </>,
    );
  }
  if (!list.data) {
    return frame(
      <>
        {bar}
        <View style={styles.loading} testID="slip-list-loading">
          <Skeleton height={36} />
          <Skeleton height={420} />
        </View>
      </>,
    );
  }
  if (students.length === 0) {
    return frame(
      <>
        {bar}
        <View style={styles.pad}>
          <EmptyState icon="profileCard" title={c.empty} message={c.emptyBody} testID="slip-list-empty" />
        </View>
      </>,
    );
  }

  const allTicked = ticked.length === visible.length && visible.length > 0;
  const tickAll = () =>
    setUnticked((current) => {
      const next = new Set(current);
      if (allTicked) for (const row of visible) next.add(row.studentId);
      else for (const row of visible) next.delete(row.studentId);
      return next;
    });
  const tooMany = ticked.length > ADMISSION_SLIP_PRINT_LIMIT;

  const chips = [
    { key: "all", label: printCopy.filter.all, count: students.length },
    { key: "dues", label: c.balanceLeft, count: owing, dot: "dues" as const },
    { key: "clear", label: c.paidUp, count: students.length - owing, dot: "clear" as const },
  ];

  return frame(
    <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }} testID="slip-scroll">
      {bar}
      {canSeeFees ? (
        <FilterChips
          chips={chips}
          value={filter}
          onChange={(key) => setFilter(key as BalanceFilter)}
          split={{ clear: students.length - owing, dues: owing }}
        />
      ) : null}
      <ListBar
        left={allTicked ? c.allSelected(visible.length) : printCopy.list.selected(ticked.length)}
        tick={allTicked ? "on" : ticked.length > 0 ? "part" : "off"}
        onTick={tickAll}
        right={<ThemedText style={styles.rightText}>{c.newest}</ThemedText>}
      />
      {list.data.truncated ? (
        <ThemedText style={styles.trunc} testID="slip-truncated">
          {c.truncated(students.length)}
        </ThemedText>
      ) : null}
      <View style={ps.list} testID="slip-list">
        {visible.map((row, index) => {
          const klass = [row.className?.replace(/^Class\s+/i, ""), row.sectionName].filter(Boolean).join(" ");
          const left = isPositiveMoney(row.balance);
          return (
            <StudentRow
              key={row.studentId}
              name={row.name}
              meta={[klass || null, row.admissionNumber, formatReadableDate(row.admissionDate).replace(/ \d{4}$/, "")].filter(Boolean).join(" · ")}
              photo={row.photo}
              roll={row.rollNumber}
              due={canSeeFees && row.balance !== null ? (left ? c.left(row.balance) : c.paidUp) : null}
              dueClear={!left}
              selected={!unticked.has(row.studentId)}
              first={index === 0}
              onTick={() =>
                setUnticked((current) => {
                  const next = new Set(current);
                  if (next.has(row.studentId)) next.delete(row.studentId);
                  else next.add(row.studentId);
                  return next;
                })
              }
              onPrint={() => openPrint([row.studentId], [row.name, klass].filter(Boolean).join(" · "), true)}
              printLabel={c.printOne(row.name)}
              testID={`slip-row-${row.studentId}`}
            />
          );
        })}
      </View>
    </ScrollView>,
    <PrintFooter
      label={tooMany ? c.tooMany(ADMISSION_SLIP_PRINT_LIMIT) : ticked.length === 0 ? c.noneTicked : c.printAll(ticked.length)}
      onPress={() => openPrint(ticked.map((row) => row.studentId), [c.forMany(ticked.length), c.rangeMeta(formatReadableDate(days.from), formatReadableDate(days.to), formatReadableDate(today))].join(" · "), ticked.length === 1)}
      disabled={ticked.length === 0 || tooMany}
      bottomInset={insets.bottom}
    />,
  );
}

/** One row's print icon: the single-student sheet, with its fee amounts. */
function SingleSlip(props: {
  organizationId: string;
  schoolId: string;
  studentId: string;
  sub: string;
  canSeeFees: boolean;
  onClose: () => void;
}) {
  const summary = trpc.student.admissionSlip.summary.useQuery(
    { organizationId: props.organizationId, schoolId: props.schoolId, studentId: props.studentId },
    { staleTime: 0 },
  );
  if (!summary.data) return null;
  return (
    <AdmissionSlipSheet
      organizationId={props.organizationId}
      schoolId={props.schoolId}
      studentIds={[props.studentId]}
      sub={props.sub}
      single={summary.data}
      canSeeFees={props.canSeeFees && summary.data.fees !== null}
      onClose={props.onClose}
    />
  );
}

function RangeSheet({
  range,
  days,
  today,
  session,
  onApply,
  onClose,
}: {
  range: Range;
  days: { from: string; to: string };
  today: string;
  session: { startDate: string; endDate: string } | null;
  onApply: (range: Range, days: { from: string; to: string }) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Range>(range);
  const [picked, setPicked] = useState(days);
  const shown = draft === "custom" ? picked : rangeDays(draft, today, session);
  const keys: Range[] = ["today", "week", "month", ...(session ? (["session"] as const) : []), "custom"];
  const bad = shown.from > shown.to;

  return (
    <Sheet onClose={onClose} testID="slip-range-sheet">
      <SheetTitle title={c.rangeTitle} sub={c.rangeSub} />
      <View style={styles.chips}>
        {keys.map((key) => {
          const on = key === draft;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (key === "custom" && draft !== "custom") setPicked(shown);
                setDraft(key);
              }}
              style={[styles.chip, on ? styles.chipOn : null]}
              testID={`slip-range-${key}`}
            >
              <ThemedText style={[styles.chipText, on ? styles.chipTextOn : null]} maxFontSizeMultiplier={1.2}>
                {key === "custom" ? c.range.custom : c.range[key]}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      {draft === "custom" ? (
        <View style={styles.dates}>
          <DateField
            label={c.from}
            value={picked.from}
            onChange={(from) => setPicked((current) => ({ ...current, from }))}
            maximumDate={today}
            testID="slip-range-from"
          />
          <DateField
            label={c.to}
            value={picked.to}
            onChange={(to) => setPicked((current) => ({ ...current, to }))}
            minimumDate={picked.from}
            testID="slip-range-to"
          />
        </View>
      ) : (
        <View style={styles.span}>
          <View style={styles.grow}>
            <ThemedText style={styles.fcSmall}>{c.from}</ThemedText>
            <ThemedText style={styles.spanText}>{formatReadableDate(shown.from)}</ThemedText>
          </View>
          <ThemedText style={styles.fcSmall}>→</ThemedText>
          <View style={[styles.grow, styles.spanRight]}>
            <ThemedText style={styles.fcSmall}>{c.to}</ThemedText>
            <ThemedText style={styles.spanText}>{formatReadableDate(shown.to)}</ThemedText>
          </View>
        </View>
      )}
      {draft === "session" ? (
        <View style={styles.info}>
          <AppIcon name="info" size={16} color={colors.muted} />
          <ThemedText style={styles.infoText}>
            <ThemedText style={[styles.infoText, styles.bold]}>{`${c.range.session} `}</ThemedText>
            {c.sessionHint.replace(/^This session /, "")}
          </ThemedText>
        </View>
      ) : null}
      <CapsuleButton
        title={c.show(null)}
        onPress={() => onApply(draft, shown)}
        disabled={bad}
        style={styles.show}
        testID="slip-range-show"
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: spacing.lg },
  loading: { padding: spacing.lg, gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  bold: { fontFamily: fontFamily.semibold, color: ink },
  pressed: { backgroundColor: colors.field },
  flt: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  fc: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 52, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine },
  fi: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: SLIP_HUE.bg },
  fcSmall: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.muted },
  fcText: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink },
  fmeta: { paddingTop: 6, paddingHorizontal: spacing.xl, fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted },
  rightText: { marginLeft: "auto", fontFamily: fontFamily.regular, fontSize: fontSize.small, color: colors.muted },
  trunc: { paddingHorizontal: spacing.xl, paddingBottom: spacing.sm, fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.full, backgroundColor: colors.canvas, justifyContent: "center" },
  chipOn: { backgroundColor: ink },
  chipText: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: ink },
  chipTextOn: { color: colors.onAccent },
  dates: { marginTop: spacing.md, gap: spacing.sm },
  span: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.canvas },
  spanRight: { alignItems: "flex-end" },
  spanText: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: ink },
  info: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", marginTop: spacing.md, paddingVertical: 9, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.canvas },
  infoText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.fine, lineHeight: 18, color: colors.muted },
  show: { marginTop: spacing.lg, alignSelf: "stretch" },
});
