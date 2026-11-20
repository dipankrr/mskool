import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { planAdmitCards } from "@repo/contracts/admit-plan";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import {
  dayMonth,
  defaultExam,
  examGroups,
  filterStudents,
  type AdmitFilter,
  type DuesDayChoice,
} from "../../lib/admit-print";
import { setAdmitPrefs, useAdmitPrefs, type AdmitDuesChoice } from "../../lib/admit-print-prefs";
import { printDocument, shareDocument } from "../../lib/fee-print";
import { todayIso } from "../../lib/format";
import { formatMoney } from "../../lib/money";
import { printCopy as c } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { useClassSubjectNames, useExamList, useExamScope, useExamSections } from "../exams/use-exam-data";
import { ContextBar, FilterChips, ListBar, PrintFooter, PrintHeader, StudentRow, styles as ps } from "./parts";
import {
  DocSheet,
  DuesDaySheet,
  ExamSheet,
  PickSheet,
  PrintAdmitSheet,
  StudentDuesSheet,
  type DocRow,
  type Who,
} from "./sheets";

type SheetState =
  | { kind: "doc" }
  | { kind: "exam" }
  | { kind: "class" }
  | { kind: "section" }
  | { kind: "print" }
  | { kind: "date" }
  | { kind: "student"; studentId: string }
  | null;

const ALL = "all";

/**
 * PRINT (ADR-077). One screen for printed documents; the title is a menu of
 * document types. Admit cards live here: one exam, one class, one section (or
 * all), students in roll order with their dues as of a day, and a sheet that asks
 * who to print and what students with dues get. The server draws the pages.
 *
 * Built to the approved mockup, docs/design/mobile/prototype/print-admit-cards.html.
 */
export function PrintScreen({ examId: initialExamId }: { examId?: string }) {
  const insets = useSafeAreaInsets();
  const scope = useExamScope();
  const { has } = usePermissions();
  const exams = useExamList();
  const names = useClassSubjectNames();
  const sections = useExamSections();
  const prefs = useAdmitPrefs(scope.schoolId);
  const today = todayIso();

  const [pickedExamId, setExamId] = useState<string | null>(initialExamId ?? null);
  const [pickedClassId, setClassId] = useState<string | null>(null);
  // undefined: the class's first section; null: all sections.
  const [pickedSectionId, setSectionId] = useState<string | null | undefined>(undefined);
  const [filter, setFilter] = useState<AdmitFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [who, setWho] = useState<Who>("everyone");
  const [noTimetable, setNoTimetable] = useState(false);
  const [busy, setBusy] = useState<"print" | "share" | null>(null);
  const [printError, setPrintError] = useState<unknown>(null);
  const [paidToast, setPaidToast] = useState<{ name: string; amount: string } | null>(null);
  const collecting = useRef<{ studentId: string; name: string; due: string } | null>(null);

  const office = scope.canUpdate;
  const rows = useMemo(() => exams.data ?? [], [exams.data]);
  // The exam the screen opens on, until one is picked.
  const examId = pickedExamId ?? defaultExam(rows, today)?.id ?? null;
  const exam = rows.find((row) => row.id === examId) ?? null;

  // The exam's classes in school order, and the sections this caller sees.
  const classIds = useMemo(
    () => [...(exam?.scheduledClassIds ?? [])].sort((a, b) => names.classOrder(a) - names.classOrder(b)),
    [exam, names],
  );
  const sectionsOf = useCallback(
    (id: string | null) =>
      (sections.data ?? [])
        .filter((row) => row.classId === id)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    [sections.data],
  );
  const classId =
    pickedClassId && classIds.includes(pickedClassId)
      ? pickedClassId
      : (classIds.find((id) => sectionsOf(id).length > 0) ?? classIds[0] ?? null);

  const classSections = sectionsOf(classId);
  const sectionId =
    pickedSectionId === null
      ? null
      : pickedSectionId && classSections.some((row) => row.id === pickedSectionId)
        ? pickedSectionId
        : (classSections[0]?.id ?? null);
  const locked = !office && classSections.length === 1;
  const sectionName =
    sectionId === null ? c.ctx.allSections : (classSections.find((row) => row.id === sectionId)?.name ?? "");
  const className = (classId ? names.className(classId) : null)?.replace(/^Class\s+/i, "") ?? "";

  const duesChoice: DuesDayChoice = (examId ? prefs.duesDay[examId] : undefined) ?? { kind: "exam" };
  const asOfInput = duesChoice.kind === "exam" ? undefined : duesChoice.kind === "today" ? today : duesChoice.date;

  const base = {
    organizationId: scope.organizationId ?? "",
    schoolId: scope.schoolId ?? "",
    classId: classId ?? "",
    ...(sectionId ? { sectionId } : {}),
    examId: examId ?? "",
  };
  const ready = Boolean(scope.organizationId && scope.schoolId && classId && examId);
  const list = trpc.exam.admitCards.list.useQuery(
    { ...base, ...(asOfInput ? { duesAsOf: asOfInput } : {}) },
    { enabled: ready, staleTime: 15_000 },
  );
  // The date sheet's two counts, read only while it is open.
  const atExam = trpc.exam.admitCards.list.useQuery(base, { enabled: ready && sheet?.kind === "date", staleTime: 15_000 });
  const atToday = trpc.exam.admitCards.list.useQuery(
    { ...base, duesAsOf: today },
    { enabled: ready && sheet?.kind === "date", staleTime: 15_000 },
  );
  const documentMutation = trpc.exam.admitCards.document.useMutation();

  const data = list.data;
  const students = useMemo(() => data?.students ?? [], [data]);
  const visible = filterStudents(students, filter);
  const withDues = students.filter((row) => row.hasDues === true).length;
  const fees = data?.fees ?? "none";


  // Back from Collect: a student who was owing and now isn't gets the toast.
  useFocusEffect(
    useCallback(() => {
      if (collecting.current) void list.refetch();
    }, [list]),
  );
  useEffect(() => {
    const pending = collecting.current;
    if (!pending || !data) return;
    const row = data.students.find((student) => student.studentId === pending.studentId);
    if (row && row.hasDues === false) {
      setPaidToast({ name: pending.name.split(" ")[0] ?? pending.name, amount: pending.due });
      collecting.current = null;
    }
  }, [data]);
  useEffect(() => {
    if (!paidToast) return;
    const timer = setTimeout(() => setPaidToast(null), 6000);
    return () => clearTimeout(timer);
  }, [paidToast]);

  // ---- printing ---------------------------------------------------------------------
  const selectedIds = students.filter((row) => selected.has(row.studentId)).map((row) => row.studentId);
  const timetable = noTimetable ? false : prefs.timetable;
  const plan = planAdmitCards({
    students,
    who,
    dues: prefs.dues,
    alsoNotices: prefs.alsoNotices,
    layout: prefs.layout,
    selected: selectedIds,
  });

  const run = async (
    kind: "print" | "share",
    input: { who: Who; dues: AdmitDuesChoice; alsoNotices: boolean; studentIds?: string[] },
  ) => {
    if (!data || !examId) return;
    setPrintError(null);
    setBusy(kind);
    try {
      const doc = await documentMutation.mutateAsync({
        ...base,
        duesAsOf: data.duesAsOf,
        who: input.who,
        dues: input.dues,
        alsoNotices: input.alsoNotices,
        layout: prefs.layout,
        timetable,
        ...(input.studentIds ? { studentIds: input.studentIds } : {}),
      });
      if (kind === "print") await printDocument(doc);
      else await shareDocument(doc, c.sheet.title);
    } catch (cause) {
      setPrintError(cause);
    } finally {
      setBusy(null);
    }
  };

  const openPrint = () => {
    setPrintError(null);
    setWho(selectedIds.length > 0 ? "selected" : "everyone");
    setSheet({ kind: "print" });
  };

  const printOne = (studentId: string) => {
    const row = students.find((student) => student.studentId === studentId);
    if (!row) return;
    setPrintError(null);
    if (row.hasDues === true) {
      setSheet({ kind: "student", studentId });
      return;
    }
    void run("print", { who: "selected", dues: "card", alsoNotices: false, studentIds: [studentId] });
  };

  // ---- the one student's lines --------------------------------------------------------
  const studentId = sheet?.kind === "student" ? sheet.studentId : null;
  const studentRow = students.find((row) => row.studentId === studentId) ?? null;
  const studentDues = trpc.exam.admitCards.studentDues.useQuery(
    {
      organizationId: scope.organizationId ?? "",
      id: studentId ?? "",
      academicYearId: scope.academicYear?.id ?? "",
      duesAsOf: data?.duesAsOf ?? today,
    },
    { enabled: Boolean(studentId && fees === "amounts" && scope.academicYear?.id), staleTime: 15_000 },
  );

  // ---- states -----------------------------------------------------------------------------
  const frame = (body: React.ReactNode, footer?: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <PrintHeader docName={c.docs.admit} onBack={() => router.back()} onDoc={() => setSheet({ kind: "doc" })} />
      {body}
      {footer}
      {sheet?.kind === "doc" ? <DocSheet rows={docRows()} current="admit" onClose={() => setSheet(null)} /> : null}
    </SafeAreaView>
  );

  function docRows(): DocRow[] {
    const close = (go: () => void) => () => {
      setSheet(null);
      go();
    };
    const out: DocRow[] = [
      { key: "admit", label: c.docs.admit, meta: c.docs.admitMeta, icon: "admitCard", hue: colors.area.exams, group: "students", onPress: () => setSheet(null) },
    ];
    if (has("id_card:print")) {
      out.push({ key: "id", label: c.docs.idCards, meta: c.docs.idCardsMeta, icon: "profileCard", hue: { fg: "#1D58B8", bg: "#EAF2FF" }, group: "students", onPress: close(() => router.push("/students")) });
    }
    out.push({ key: "report", label: c.docs.reportCards, meta: c.docs.reportCardsMeta, icon: "reportCard", hue: colors.tone.neutral, group: "students", later: true });
    if (has("fee_report:read")) {
      out.push(
        { key: "notices", label: c.docs.notices, meta: c.docs.noticesMeta, icon: "dueNotice", hue: colors.tone.caution, group: "fees", onPress: close(() => router.push("/fees")) },
        { key: "owes", label: c.docs.whoOwes, meta: c.docs.whoOwesMeta, icon: "ledger", hue: colors.tone.caution, group: "fees", onPress: close(() => router.push("/fees")) },
        { key: "nodues", label: c.docs.noDues, meta: c.docs.noDuesMeta, icon: "grade", hue: colors.tone.positive, group: "fees", onPress: close(() => router.push("/fees")) },
      );
    }
    return out;
  }

  if (exams.isError) {
    return frame(<View style={styles.pad}><ErrorCard cause={exams.error} onRetry={() => void exams.refetch()} testID="print-exams-error" /></View>);
  }
  if (exams.isPending) {
    return frame(
      <View style={styles.loading} testID="print-loading">
        <Skeleton height={46} />
        <Skeleton height={36} />
        <Skeleton height={420} />
      </View>,
    );
  }
  if (!exam) {
    return frame(
      <View style={styles.pad}>
        <EmptyState icon="exams" title={c.noExams.title} message={c.noExams.body} testID="print-no-exams" />
      </View>,
    );
  }

  const examMeta = [exam.termName, data?.firstDate ? shortRangeOf(data.firstDate, data.lastDate) : null, data ? c.ctx.papers(data.papers.length) : null]
    .filter(Boolean)
    .join(" · ");
  const header = (
    <>
      <ContextBar
        examName={exam.name}
        onExam={() => setSheet({ kind: "exam" })}
        className={className}
        sectionName={sectionName}
        locked={locked}
        onClass={() => setSheet({ kind: "class" })}
        onSection={() => setSheet({ kind: "section" })}
        meta={examMeta}
      />
    </>
  );

  const sheets = (
    <>
      {sheet?.kind === "exam" ? (
        <ExamSheet
          session={scope.academicYear?.name ?? ""}
          {...(() => {
            const groups = examGroups(rows, today);
            const option = (row: (typeof rows)[number]) => ({
              id: row.id,
              name: row.name,
              meta:
                row.paperCount === 0
                  ? `${row.termName} · ${c.ctx.noPapersMeta}`
                  : [row.termName, shortRangeOf(row.firstDate, row.lastDate), c.ctx.papers(row.paperCount)].filter(Boolean).join(" · "),
              firstDate: row.firstDate,
              live: row.id === examId,
              dim: row.paperCount === 0,
            });
            return { ahead: groups.ahead.map(option), held: groups.held.map(option) };
          })()}
          current={examId}
          onPick={(id) => {
            setExamId(id);
            setClassId(null);
            setSelected(new Set());
            setNoTimetable(false);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === "class" ? (
        <PickSheet
          title={c.ctx.classSheet}
          options={classIds.map((id) => ({ id, label: names.className(id) ?? "" }))}
          current={classId ?? ""}
          onPick={(id) => {
            setClassId(id);
            setSectionId(undefined);
            setSelected(new Set());
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="print-class-sheet"
        />
      ) : null}
      {sheet?.kind === "section" ? (
        <PickSheet
          title={c.ctx.sectionSheet}
          options={[
            ...classSections.map((row) => ({ id: row.id, label: row.name })),
            ...(office && classSections.length > 1 ? [{ id: ALL, label: c.ctx.allSectionsLong }] : []),
          ]}
          current={sectionId ?? ALL}
          onPick={(id) => {
            setSectionId(id === ALL ? null : id);
            setSelected(new Set());
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="print-section-sheet"
        />
      ) : null}
      {sheet?.kind === "date" && data ? (
        <DuesDaySheet
          choice={duesChoice}
          examStart={data.defaultDuesAsOf}
          today={data.today}
          counts={{
            exam: atExam.data?.withDues != null ? { n: atExam.data.withDues, total: atExam.data.duesTotal ?? "0" } : null,
            today: atToday.data?.withDues != null ? { n: atToday.data.withDues, total: atToday.data.duesTotal ?? "0" } : null,
          }}
          onChoose={(next) => {
            if (examId && scope.schoolId) setAdmitPrefs(scope.schoolId, { duesDay: { ...prefs.duesDay, [examId]: next } });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === "print" && data ? (
        <PrintAdmitSheet
          sub={c.sheet.sub(exam.name, `${names.className(classId ?? "") ?? ""}${sectionId ? ` ${sectionName}` : ""}`, fees === "none" ? null : dayMonth(data.duesAsOf))}
          counts={{ everyone: students.length, clear: students.length - withDues, dues: withDues, selected: selectedIds.length }}
          fees={fees}
          who={who}
          onWho={setWho}
          dues={fees === "amounts" || prefs.dues === "card" || prefs.dues === "hold" ? prefs.dues : "card"}
          onDues={(next) => scope.schoolId && setAdmitPrefs(scope.schoolId, { dues: next })}
          alsoNotices={prefs.alsoNotices}
          onAlsoNotices={(next) => scope.schoolId && setAdmitPrefs(scope.schoolId, { alsoNotices: next })}
          layout={prefs.layout}
          onLayout={(next) => scope.schoolId && setAdmitPrefs(scope.schoolId, { layout: next })}
          timetable={timetable}
          onTimetable={(next) => {
            setNoTimetable(false);
            if (scope.schoolId) setAdmitPrefs(scope.schoolId, { timetable: next });
          }}
          paperCount={data.papers.length}
          plan={{ ...plan, pieces: plan.pieces.length }}
          busy={busy}
          error={printError}
          onPrint={() => void run("print", { who, dues: prefs.dues, alsoNotices: prefs.alsoNotices, studentIds: who === "selected" ? selectedIds : undefined })}
          onShare={() => void run("share", { who, dues: prefs.dues, alsoNotices: prefs.alsoNotices, studentIds: who === "selected" ? selectedIds : undefined })}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === "student" && studentRow && data ? (
        <StudentDuesSheet
          name={studentRow.name}
          meta={[names.className(classId ?? "") ?? "", studentRow.sectionName, c.list.adm(studentRow.admissionNumber)].filter(Boolean).join(" · ").replace(/ · (?=[A-Z0-9]{1,3} ·)/, " ")}
          photo={studentRow.photo}
          roll={studentRow.rollNumber}
          due={studentRow.due}
          asOf={data.duesAsOf}
          today={data.today}
          lines={studentDues.data?.lines ?? null}
          canCollect={has("fee_payment:create") && Boolean(studentRow.due)}
          options={fees === "amounts" ? ["card_notice", "amount", "card", "notice"] : ["card"]}
          busy={busy !== null}
          error={printError}
          onCollect={() => {
            collecting.current = { studentId: studentRow.studentId, name: studentRow.name, due: studentRow.due ?? "0" };
            setSheet(null);
            router.push({
              pathname: "/fees/collect/[studentId]",
              params: {
                studentId: studentRow.studentId,
                studentName: studentRow.name,
                className: [names.className(classId ?? ""), studentRow.sectionName].filter(Boolean).join(" · "),
              },
            });
          }}
          onPrint={(kind) => void run("print", { who: "selected", dues: kind, alsoNotices: false, studentIds: [studentRow.studentId] })}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );

  if (list.isError) {
    return frame(
      <>
        {header}
        <View style={styles.pad}>
          <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="print-list-error" />
        </View>
        {sheets}
      </>,
    );
  }
  if (!data) {
    return frame(
      <>
        {header}
        <View style={styles.loading} testID="print-list-loading">
          <Skeleton height={36} />
          <Skeleton height={420} />
        </View>
        {sheets}
      </>,
    );
  }

  // ---- no papers for this class ---------------------------------------------------------------
  if (data.papers.length === 0) {
    return frame(
      <>
        {header}
        <View style={[ps.list, styles.blk]} testID="print-not-ready">
          <View style={styles.ill}>
            <AppIcon name="calendar" size={30} color={colors.tone.caution.fg} />
          </View>
          <ThemedText style={styles.blkTitle}>{c.notReady.title(names.className(classId ?? "") ?? "")}</ThemedText>
          <ThemedText style={styles.blkBody}>{c.notReady.body}</ThemedText>
          {students.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setNoTimetable(true);
                openPrint();
              }}
              style={({ pressed }) => [styles.ghost, pressed ? ps.pressedFill : null]}
              testID="print-without-timetable"
            >
              <AppIcon name="print" size={20} color={colors.ink} />
              <ThemedText style={styles.ghostText}>{c.notReady.printWithout}</ThemedText>
            </Pressable>
          ) : null}
        </View>
        {sheets}
      </>,
      office ? (
        <PrintFooter
          label={c.notReady.openExam}
          icon="exams"
          tone="accent"
          onPress={() => router.push({ pathname: "/exams/[examId]", params: { examId: exam.id } })}
          bottomInset={insets.bottom}
        />
      ) : null,
    );
  }

  // ---- the list -------------------------------------------------------------------------------
  const allTicked = visible.length > 0 && visible.every((row) => selected.has(row.studentId));
  const someTicked = visible.some((row) => selected.has(row.studentId));
  const tickAll = () =>
    setSelected((current) => {
      const next = new Set(current);
      if (allTicked) for (const row of visible) next.delete(row.studentId);
      else for (const row of visible) next.add(row.studentId);
      return next;
    });

  const chips =
    fees === "none"
      ? [{ key: "all", label: c.filter.all, count: students.length }]
      : [
          { key: "all", label: c.filter.all, count: students.length },
          { key: "clear", label: c.filter.clear, count: students.length - withDues, dot: "clear" as const },
          { key: "dues", label: c.filter.dues, count: withDues, dot: "dues" as const, amount: fees === "amounts" ? data.duesTotal : null },
        ];

  const dueRight =
    fees === "none" ? (
      <View style={styles.right}>
        <AppIcon name="sort" size={13} color={colors.muted} />
        <ThemedText style={styles.rightText}>{c.list.roll}</ThemedText>
      </View>
    ) : fees === "amounts" ? (
      <Pressable accessibilityRole="button" onPress={() => setSheet({ kind: "date" })} style={styles.right} hitSlop={8} testID="print-dues-day">
        <ThemedText style={styles.rightText}>
          {`${c.list.duesAsOf} `}
          <ThemedText style={styles.rightDay}>{dayMonth(data.duesAsOf)}</ThemedText>
        </ThemedText>
        <AppIcon name="chevronDown" size={14} color={colors.ink} />
      </Pressable>
    ) : (
      <ThemedText style={styles.rightText}>{`${c.list.duesAsOf} ${dayMonth(data.duesAsOf)}`}</ThemedText>
    );

  const tickedDues = students.filter((row) => selected.has(row.studentId) && row.hasDues === true).length;
  const footer =
    selectedIds.length > 0 ? (
      <PrintFooter
        label={c.footer.printSelected(selectedIds.length)}
        onPress={openPrint}
        selection={{ count: selectedIds.length, dues: fees === "none" ? null : tickedDues, onClear: () => setSelected(new Set()) }}
        bottomInset={insets.bottom}
      />
    ) : (
      <PrintFooter
        label={c.footer.printAll(filter === "all" ? students.length : visible.length)}
        onPress={() => {
          if (filter === "dues") setWho("dues");
          openPrint();
          if (filter === "dues") setWho("dues");
          else if (filter === "clear") setWho("clear");
        }}
        disabled={students.length === 0}
        bottomInset={insets.bottom}
      />
    );

  return frame(
    <>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }} testID="print-scroll">
        {header}
        <FilterChips
          chips={chips}
          value={filter}
          onChange={(key) => setFilter(key as AdmitFilter)}
          split={fees === "none" ? null : { clear: students.length - withDues, dues: withDues }}
        />
        <ListBar
          left={
            someTicked && !allTicked
              ? c.list.selected(selectedIds.length)
              : filter === "dues"
                ? c.list.selectThese(visible.length)
                : c.list.selectAll
          }
          tick={allTicked ? "on" : someTicked ? "part" : "off"}
          onTick={tickAll}
          right={dueRight}
        />
        {visible.length === 0 ? (
          <View style={[ps.list, styles.empty]}>
            <ThemedText style={styles.rightText}>{c.list.empty}</ThemedText>
          </View>
        ) : (
          <View style={ps.list} testID="print-list">
            {visible.map((row, index) => {
              const meta =
                row.previousDues && filter === "dues"
                  ? `${row.admissionNumber} · ${c.list.lastYear}`
                  : [sectionId === null && row.sectionName ? row.sectionName : null, c.list.adm(row.admissionNumber)].filter(Boolean).join(" · ");
              return (
                <StudentRow
                  key={row.studentId}
                  name={row.name}
                  meta={meta}
                  photo={row.photo}
                  roll={row.rollNumber}
                  due={row.hasDues ? (row.due ? formatMoney(row.due) : c.list.dues) : null}
                  selected={selected.has(row.studentId)}
                  first={index === 0}
                  onTick={() =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (next.has(row.studentId)) next.delete(row.studentId);
                      else next.add(row.studentId);
                      return next;
                    })
                  }
                  onPrint={() => printOne(row.studentId)}
                  testID={`print-row-${row.studentId}`}
                />
              );
            })}
          </View>
        )}
      </ScrollView>
      {paidToast ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setPaidToast(null)}
          style={[styles.toast, { bottom: 92 + insets.bottom }]}
          testID="print-paid-toast"
        >
          <AppIcon name="check" size={20} color="#8FE3B5" />
          <ThemedText style={styles.toastText}>
            <ThemedText style={[styles.toastText, { fontFamily: fontFamily.semibold }]}>{c.paid(paidToast.name, paidToast.amount)}</ThemedText>
            {` ${c.paidTail}`}
          </ThemedText>
        </Pressable>
      ) : null}
      {sheets}
    </>,
    footer,
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "14 to 22 Dec", as the mockup writes it. */
function shortRangeOf(first: string | null, last: string | null): string | null {
  if (!first) return null;
  const [, am, ad] = first.split("-").map(Number);
  if (!last || last === first) return `${ad} ${MONTHS[(am ?? 1) - 1]}`;
  const [, bm, bd] = last.split("-").map(Number);
  if (am === bm) return `${ad} to ${bd} ${MONTHS[(bm ?? 1) - 1]}`;
  return `${ad} ${MONTHS[(am ?? 1) - 1]} to ${bd} ${MONTHS[(bm ?? 1) - 1]}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: spacing.lg },
  loading: { padding: spacing.lg, gap: spacing.md },
  right: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: spacing.xs },
  rightText: { marginLeft: "auto", fontFamily: fontFamily.regular, fontSize: fontSize.small, color: colors.muted },
  rightDay: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.ink, textDecorationLine: "underline", textDecorationStyle: "dotted" },
  empty: { padding: spacing.xl, alignItems: "center" },
  blk: { marginTop: 14, paddingVertical: 22, paddingHorizontal: 18, alignItems: "center" },
  ill: { width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.tone.caution.bg, marginBottom: spacing.md },
  blkTitle: { fontFamily: fontFamily.bold, fontSize: fontSize.title, letterSpacing: -0.3, color: colors.ink, textAlign: "center" },
  blkBody: { fontFamily: fontFamily.regular, fontSize: fontSize.small, lineHeight: 20, color: colors.muted, textAlign: "center", marginTop: 6 },
  ghost: { marginTop: 14, alignSelf: "stretch", height: 46, borderRadius: radius.full, borderWidth: 1, borderColor: "rgba(16, 24, 40, 0.16)", backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  ghostText: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink },
  toast: { position: "absolute", left: spacing.lg, right: spacing.lg, zIndex: 6, backgroundColor: colors.ink, borderRadius: radius.lg, paddingVertical: spacing.md, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10, boxShadow: "0 8px 22px rgba(16, 24, 40, 0.25)" },
  toastText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.small, color: colors.onAccent },
});
