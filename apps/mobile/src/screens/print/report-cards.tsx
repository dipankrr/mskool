import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { alertError } from "../exams/stage-ui";
import { Alert } from "../../lib/alert";
import { printDocument } from "../../lib/fee-print";
import { printCopy as c } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { useExamScope } from "../exams/use-exam-data";
import { docRows, type PrintDoc } from "./doc-rows";
import { ContextBar, ListBar, PrintFooter, PrintHeader, StudentRow, styles as ps } from "./parts";
import { DocSheet, PickSheet } from "./sheets";

type Target = { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" };
type Entry = { classId: string; className: string; target: Target; label: string; publishedAt: Date | string };
type SheetState = { kind: "doc" } | { kind: "result" } | { kind: "class" } | { kind: "section" } | { kind: "design" } | null;

const AUTO = "auto";
const ALL = "all";
const resultKey = (t: Target) => (t.kind === "exam" ? `exam:${t.examId}` : t.kind === "term" ? `term:${t.termId}` : "final");
const KIND_ORDER = { final: 0, term: 1, exam: 2 } as const;

/**
 * REPORT CARDS ON THE PRINT SCREEN (ADR-080): a published result of one class,
 * its students in roll order with ticks, and the school's design (the one
 * meant for this class and result unless another is picked). The API draws
 * the cards from the frozen published cards; the phone makes the PDF. Held
 * results are left out and named after printing.
 */
export function ReportCardsPrint({ onSwitch, initial }: { onSwitch: (doc: PrintDoc) => void; initial?: { classId: string; target: Target } }) {
  const insets = useSafeAreaInsets();
  const scope = useExamScope();
  const { has } = usePermissions();
  const base = { organizationId: scope.organizationId ?? "", schoolId: scope.schoolId ?? "" };
  const yearId = scope.academicYear?.id ?? "";
  const ready = scope.addressable && Boolean(scope.schoolId && yearId);

  const published = trpc.exam.reportCards.published.useQuery({ ...base, academicYearId: yearId }, { enabled: ready, staleTime: 15_000 });
  const designs = trpc.exam.reportCards.list.useQuery(base, { enabled: ready, staleTime: 60_000 });
  // Result first, then a class it's published for, then a section.
  const [pickedResult, setPickedResult] = useState<string | null>(initial ? resultKey(initial.target) : null);
  const [pickedClass, setPickedClass] = useState<string | null>(initial?.classId ?? null);
  const [sectionName, setSectionName] = useState<string>(ALL);
  const [designId, setDesignId] = useState<string>(AUTO);
  const [order, setOrder] = useState<"interleaved" | "fronts-then-backs">("interleaved");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [busy, setBusy] = useState(false);

  const entries = useMemo(() => (published.data ?? []) as Entry[], [published.data]);
  // Each published result once: finals, then terms, then exams, newest first; with how many classes have it.
  const results = useMemo(() => {
    const byKey = new Map<string, { key: string; label: string; kind: Target["kind"]; classes: number; at: number }>();
    for (const e of entries) {
      const key = resultKey(e.target);
      const at = new Date(e.publishedAt).getTime();
      const had = byKey.get(key);
      byKey.set(key, { key, label: e.label, kind: e.target.kind, classes: (had?.classes ?? 0) + 1, at: Math.max(had?.at ?? 0, at) });
    }
    return [...byKey.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.at - a.at);
  }, [entries]);
  const result = results.find((r) => r.key === pickedResult) ?? results[0] ?? null;
  const classEntries = entries.filter((e) => result && resultKey(e.target) === result.key);
  const entry = classEntries.find((e) => e.classId === pickedClass) ?? classEntries[0] ?? null;
  const cards = trpc.exam.resultsV2.cards.useQuery(
    { ...base, academicYearId: yearId, classId: entry?.classId ?? "", target: entry?.target ?? { kind: "final" } },
    { enabled: ready && Boolean(entry), staleTime: 15_000 },
  );
  const document = trpc.exam.reportCards.document.useMutation();

  const all = cards.data?.cards ?? [];
  const sectionNames = [...new Set(all.map((s) => s.student.sectionName).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const section = sectionNames.includes(sectionName) ? sectionName : ALL;
  const students = section === ALL ? all : all.filter((s) => s.student.sectionName === section);
  const selectedIds = students.filter((s) => selected.has(s.studentId)).map((s) => s.studentId);
  const chosen = designId === AUTO ? null : (designs.data ?? []).find((d) => d.id === designId) ?? null;
  // What Automatic resolves to, said on the bar: the same rule as the server's.
  const autoName = (() => {
    if (!entry) return "";
    const list = designs.data ?? [];
    const fits = (d: (typeof list)[number]) => (d.applicableClassIds.length === 0 || d.applicableClassIds.includes(entry.classId)) && (d.resultKinds.length === 0 || d.resultKinds.includes(entry.target.kind));
    const named = list.filter((d) => d.applicableClassIds.includes(entry.classId) && fits(d));
    return (named.find((d) => d.isDefault) ?? named[0] ?? list.find((d) => d.isDefault && fits(d)) ?? list.find(fits) ?? list.find((d) => d.isDefault))?.name ?? "Classic";
  })();
  const designName = chosen?.name ?? autoName;
  const twoSided = (chosen ?? (designs.data ?? []).find((d) => d.name === autoName))?.design.pages.length === 2;

  const print = async (ids: string[]) => {
    if (!entry || busy) return;
    setBusy(true);
    try {
      const out = await document.mutateAsync({
        ...base,
        academicYearId: yearId,
        classId: entry.classId,
        target: entry.target,
        ...(chosen ? { designId: chosen.id } : {}),
        ...(ids.length ? { studentIds: ids } : {}),
        ...(twoSided ? { order } : {}),
      });
      await printDocument({ html: out.html, fileName: out.fileName, width: out.widthPt, height: out.heightPt });
      const notes = [out.held.length ? c.report.held(out.held) : null, out.overflow ? c.report.overflow(out.overflow) : null].filter(Boolean);
      if (notes.length) Alert.alert(c.report.printed, notes.join("\n\n"));
    } catch (cause) {
      alertError(cause);
    } finally {
      setBusy(false);
    }
  };

  const frame = (body: React.ReactNode, footer?: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <PrintHeader docName={c.docs.reportCards} onBack={() => router.back()} onDoc={() => setSheet({ kind: "doc" })} />
      {body}
      {footer}
      {sheet?.kind === "doc" ? <DocSheet rows={docRows({ has, closeSheet: () => setSheet(null), onSwitch })} current="report" onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "result" ? (
        <PickSheet
          title={c.report.resultSheet}
          options={results.map((r) => ({ id: r.key, label: r.label, meta: c.report.resultMeta(r.kind, r.classes) }))}
          current={result?.key ?? ""}
          onPick={(id) => {
            setPickedResult(id);
            setPickedClass(null);
            setSectionName(ALL);
            setSelected(new Set());
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="print-rc-result-sheet"
        />
      ) : null}
      {sheet?.kind === "class" ? (
        <PickSheet
          title={c.ctx.classSheet}
          options={classEntries.map((e) => ({ id: e.classId, label: e.className }))}
          current={entry?.classId ?? ""}
          onPick={(id) => {
            setPickedClass(id);
            setSectionName(ALL);
            setSelected(new Set());
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="print-rc-class-sheet"
        />
      ) : null}
      {sheet?.kind === "section" ? (
        <PickSheet
          title={c.ctx.sectionSheet}
          options={[...sectionNames.map((n) => ({ id: n, label: n })), { id: ALL, label: c.ctx.allSectionsLong }]}
          current={section}
          onPick={(id) => {
            setSectionName(id);
            setSelected(new Set());
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="print-rc-section-sheet"
        />
      ) : null}
      {sheet?.kind === "design" ? (
        <PickSheet
          title={c.report.designSheet}
          options={[{ id: AUTO, label: c.report.automatic, meta: `${c.report.automaticMeta}: ${autoName}` }, ...(designs.data ?? []).map((d) => ({ id: d.id, label: d.name, meta: d.isDefault ? "Default" : null }))]}
          current={designId}
          onPick={(id) => {
            setDesignId(id);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          testID="print-rc-design-sheet"
        />
      ) : null}
    </SafeAreaView>
  );

  if (published.isError) {
    return frame(
      <View style={styles.pad}>
        <ErrorCard cause={published.error} onRetry={() => void published.refetch()} testID="print-rc-error" />
      </View>,
    );
  }
  if (published.isPending) {
    return frame(
      <View style={styles.loading} testID="print-rc-loading">
        <Skeleton height={46} />
        <Skeleton height={420} />
      </View>,
    );
  }
  if (!entry || !result) {
    return frame(
      <View style={styles.pad}>
        <EmptyState icon="reportCard" title={c.report.none} message={c.report.noneBody} testID="print-rc-none" />
      </View>,
    );
  }

  const header = (
    <>
      <ContextBar
        examName={result.label}
        onExam={() => setSheet({ kind: "result" })}
        className={entry.className.replace(/^Class\s+/i, "")}
        sectionName={section === ALL ? c.ctx.allSections : section}
        locked={sectionNames.length < 2}
        onClass={() => setSheet({ kind: "class" })}
        onSection={() => setSheet({ kind: "section" })}
        meta={cards.data ? c.report.meta(students.length, designName) : " "}
      />
      <View style={styles.opts}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${c.report.design}: ${designName}`} onPress={() => setSheet({ kind: "design" })} style={({ pressed }) => [styles.opt, pressed ? styles.pressed : null]} testID="print-rc-design">
          <ThemedText style={styles.optLabel}>{c.report.design}</ThemedText>
          <ThemedText style={styles.optValue} numberOfLines={1}>
            {designId === AUTO ? `${c.report.automatic} · ${autoName}` : designName}
          </ThemedText>
        </Pressable>
        {twoSided ? (
          <View style={styles.sides}>
            {(["interleaved", "fronts-then-backs"] as const).map((o) => (
              <Pressable key={o} accessibilityRole="button" accessibilityState={{ selected: order === o }} onPress={() => setOrder(o)} style={[styles.chip, order === o ? styles.chipOn : null]} testID={`print-rc-order-${o}`}>
                <ThemedText style={[styles.chipText, order === o ? styles.chipTextOn : null]}>{o === "interleaved" ? c.report.interleaved : c.report.frontsFirst}</ThemedText>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </>
  );

  if (cards.isError) {
    return frame(
      <>
        {header}
        <View style={styles.pad}>
          <ErrorCard cause={cards.error} onRetry={() => void cards.refetch()} testID="print-rc-list-error" />
        </View>
      </>,
    );
  }
  if (!cards.data) {
    return frame(
      <>
        {header}
        <View style={styles.loading}>
          <Skeleton height={420} />
        </View>
      </>,
    );
  }

  const allTicked = students.length > 0 && students.every((s) => selected.has(s.studentId));
  const someTicked = students.some((s) => selected.has(s.studentId));
  const footer =
    selectedIds.length > 0 ? (
      <PrintFooter
        label={busy ? "…" : c.footer.printSelected(selectedIds.length)}
        onPress={() => void print(selectedIds)}
        disabled={busy}
        selection={{ count: selectedIds.length, dues: null, onClear: () => setSelected(new Set()) }}
        bottomInset={insets.bottom}
      />
    ) : (
      <PrintFooter label={busy ? "…" : c.report.printAll(students.length)} onPress={() => void print(section === ALL ? [] : students.map((s) => s.studentId))} disabled={busy || students.length === 0} bottomInset={insets.bottom} />
    );

  return frame(
    <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }} testID="print-rc-scroll">
      {header}
      <ListBar
        left={someTicked && !allTicked ? c.list.selected(selectedIds.length) : c.list.selectAll}
        tick={allTicked ? "on" : someTicked ? "part" : "off"}
        onTick={() => setSelected(allTicked ? new Set() : new Set(students.map((s) => s.studentId)))}
        right={null}
      />
      <View style={ps.list} testID="print-rc-list">
        {students.map((s, index) => {
          const name = `${s.student.firstName} ${s.student.lastName}`.trim();
          return (
            <StudentRow
              key={s.studentId}
              name={name}
              meta={[section === ALL ? s.student.sectionName : null, c.list.adm(s.student.admissionNumber), s.version > 1 ? `v${s.version}` : null].filter(Boolean).join(" · ")}
              photo={null}
              roll={s.student.rollNumber}
              due={null}
              selected={selected.has(s.studentId)}
              first={index === 0}
              onTick={() =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (next.has(s.studentId)) next.delete(s.studentId);
                  else next.add(s.studentId);
                  return next;
                })
              }
              onPrint={() => void print([s.studentId])}
              printLabel={c.report.printOne(name)}
              testID={`print-rc-row-${s.studentId}`}
            />
          );
        })}
      </View>
    </ScrollView>,
    footer,
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: spacing.lg },
  loading: { padding: spacing.lg, gap: spacing.md },
  opts: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
  opt: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.inputLine },
  optLabel: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.muted },
  optValue: { flex: 1, textAlign: "right", fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink },
  pressed: { opacity: 0.7 },
  sides: { flexDirection: "row", gap: spacing.sm },
  chip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.ink },
  chipTextOn: { color: colors.surface },
});
