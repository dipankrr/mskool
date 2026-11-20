import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { printCopy as c } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { useClassSubjectNames, useExamScope, useExamSections } from "../exams/use-exam-data";
import { IdCardPrintSheet, type PrintList } from "../students/id-card-print-sheet";
import { docRows, type PrintDoc } from "./doc-rows";
import { ContextBar, FilterChips, ListBar, PrintFooter, PrintHeader, StudentRow, styles as ps } from "./parts";
import { DocSheet, PickSheet } from "./sheets";

/** "clear" has a photo, "dues" has none: the chips' own keys, so the bar fades the same way. */
type PhotoFilter = "all" | "clear" | "dues";

type SheetState =
  | { kind: "doc" }
  | { kind: "class" }
  | { kind: "section" }
  | { kind: "print"; list: PrintList; forWho: string }
  | null;

const ALL = "all";
/** The server's ID_CARD_PRINT_LIMIT: the most cards one PDF holds. */
const ID_CARD_PRINT_LIMIT = 200;

const nameOf = (row: { firstName: string; middleName: string | null; lastName: string }) =>
  [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");

/**
 * ID CARDS ON THE PRINT SCREEN (ADR-077, owner 2026-11-20). The admit card list
 * without the exam: class | section, students in roll order, ticks, and a chip
 * for who has no photo yet. Printing opens the same sheet the Students list
 * uses (design, paper, gaps), sent class, section and the ticked ids.
 */
export function IdCardsPrint({ onSwitch }: { onSwitch: (doc: PrintDoc) => void }) {
  const insets = useSafeAreaInsets();
  const scope = useExamScope();
  const { has } = usePermissions();
  const names = useClassSubjectNames();
  const sections = useExamSections();

  const [pickedClassId, setClassId] = useState<string | null>(null);
  // undefined: the class's first section; null: all sections.
  const [pickedSectionId, setSectionId] = useState<string | null | undefined>(undefined);
  const [filter, setFilter] = useState<PhotoFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<SheetState>(null);

  // Classes this caller sees a section of, in school order.
  const classIds = useMemo(
    () =>
      [...new Set((sections.data ?? []).map((row) => row.classId))].sort(
        (a, b) => names.classOrder(a) - names.classOrder(b),
      ),
    [sections.data, names],
  );
  const sectionsOf = useCallback(
    (id: string | null) =>
      (sections.data ?? [])
        .filter((row) => row.classId === id)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    [sections.data],
  );
  const classId = pickedClassId && classIds.includes(pickedClassId) ? pickedClassId : (classIds[0] ?? null);
  const classSections = sectionsOf(classId);
  const sectionId =
    pickedSectionId === null
      ? null
      : pickedSectionId && classSections.some((row) => row.id === pickedSectionId)
        ? pickedSectionId
        : (classSections[0]?.id ?? null);
  // One section in all the caller sees: a class teacher's own, nothing to pick.
  const locked = (sections.data ?? []).length === 1;
  const sectionName =
    sectionId === null ? c.ctx.allSections : (classSections.find((row) => row.id === sectionId)?.name ?? "");
  const classLong = classId ? (names.className(classId) ?? "") : "";
  const className = classLong.replace(/^Class\s+/i, "");
  const where = `${classLong}${sectionId ? ` ${sectionName}` : ""}`;

  const yearId = scope.academicYear?.id ?? "";
  const listBase: PrintList = {
    academicYearId: yearId,
    view: "current",
    sort: "class",
    ...(classId ? { classId } : {}),
    ...(sectionId ? { sectionId } : {}),
  };
  const roster = trpc.student.roster.useInfiniteQuery(
    {
      organizationId: scope.organizationId ?? "",
      schoolId: scope.schoolId ?? "",
      ...listBase,
      limit: 100,
    },
    {
      enabled: scope.addressable && Boolean(scope.schoolId && classId),
      getNextPageParam: (page) => page.nextCursor,
      staleTime: 15_000,
    },
  );
  // A class is one list: read every page, not only the first.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = roster;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const students = useMemo(() => (roster.data?.pages ?? []).flatMap((page) => page.rows), [roster.data]);
  const noPhoto = students.filter((row) => !row.photo).length;
  const visible = filter === "all" ? students : students.filter((row) => (filter === "dues" ? !row.photo : Boolean(row.photo)));
  const selectedIds = students.filter((row) => selected.has(row.id)).map((row) => row.id);

  // ---- printing ---------------------------------------------------------------------
  const openPrint = (list: PrintList, forWho: string) => setSheet({ kind: "print", list, forWho });
  const printShown = () => {
    if (selectedIds.length > 0) {
      openPrint({ ...listBase, studentIds: selectedIds }, c.id.forSelected(selectedIds.length, where));
    } else if (filter === "dues") {
      openPrint({ ...listBase, noPhoto: true }, c.id.forNoPhoto(where));
    } else if (filter === "clear") {
      openPrint({ ...listBase, studentIds: visible.map((row) => row.id) }, c.id.forPhotoOnly(where));
    } else {
      openPrint(listBase, c.id.forClass(where));
    }
  };

  // ---- frame ------------------------------------------------------------------------
  const frame = (body: React.ReactNode, footer?: React.ReactNode) => (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <PrintHeader docName={c.docs.idCards} onBack={() => router.back()} onDoc={() => setSheet({ kind: "doc" })} />
      {body}
      {footer}
      {sheet?.kind === "doc" ? (
        <DocSheet rows={docRows({ has, closeSheet: () => setSheet(null), onSwitch })} current="id" onClose={() => setSheet(null)} />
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
            ...(classSections.length > 1 ? [{ id: ALL, label: c.ctx.allSectionsLong }] : []),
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
      {sheet?.kind === "print" && scope.organizationId && scope.schoolId ? (
        <IdCardPrintSheet
          organizationId={scope.organizationId}
          schoolId={scope.schoolId}
          list={sheet.list}
          forWho={sheet.forWho}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </SafeAreaView>
  );

  if (sections.isError) {
    return frame(
      <View style={styles.pad}>
        <ErrorCard cause={sections.error} onRetry={() => void sections.refetch()} testID="print-id-sections-error" />
      </View>,
    );
  }
  if (sections.isPending) {
    return frame(
      <View style={styles.loading} testID="print-id-loading">
        <Skeleton height={46} />
        <Skeleton height={36} />
        <Skeleton height={420} />
      </View>,
    );
  }
  if (!classId) {
    return frame(
      <View style={styles.pad}>
        <EmptyState icon="profileCard" title={c.id.noClasses} message={c.id.noClassesBody} testID="print-id-no-classes" />
      </View>,
    );
  }

  const header = (
    <ContextBar
      className={className}
      sectionName={sectionName}
      locked={locked}
      onClass={() => setSheet({ kind: "class" })}
      onSection={() => setSheet({ kind: "section" })}
      meta={roster.data ? c.id.meta(students.length, noPhoto) : " "}
    />
  );

  if (roster.isError) {
    return frame(
      <>
        {header}
        <View style={styles.pad}>
          <ErrorCard cause={roster.error} onRetry={() => void roster.refetch()} testID="print-id-list-error" />
        </View>
      </>,
    );
  }
  if (!roster.data || hasNextPage) {
    return frame(
      <>
        {header}
        <View style={styles.loading} testID="print-id-list-loading">
          <Skeleton height={36} />
          <Skeleton height={420} />
        </View>
      </>,
    );
  }

  // ---- the list -------------------------------------------------------------------------------
  const allTicked = visible.length > 0 && visible.every((row) => selected.has(row.id));
  const someTicked = visible.some((row) => selected.has(row.id));
  const tickAll = () =>
    setSelected((current) => {
      const next = new Set(current);
      if (allTicked) for (const row of visible) next.delete(row.id);
      else for (const row of visible) next.add(row.id);
      return next;
    });

  const chips = [
    { key: "all", label: c.filter.all, count: students.length },
    { key: "clear", label: c.id.hasPhoto, count: students.length - noPhoto, dot: "clear" as const },
    { key: "dues", label: c.id.noPhoto, count: noPhoto, dot: "dues" as const },
  ];

  const tooMany =
    selectedIds.length > ID_CARD_PRINT_LIMIT || (selectedIds.length === 0 && filter === "clear" && visible.length > ID_CARD_PRINT_LIMIT);
  const footer =
    selectedIds.length > 0 ? (
      <PrintFooter
        label={tooMany ? c.id.tooMany(ID_CARD_PRINT_LIMIT) : c.footer.printSelected(selectedIds.length)}
        onPress={printShown}
        disabled={tooMany}
        selection={{ count: selectedIds.length, dues: null, onClear: () => setSelected(new Set()) }}
        bottomInset={insets.bottom}
      />
    ) : (
      <PrintFooter
        label={tooMany ? c.id.tooMany(ID_CARD_PRINT_LIMIT) : c.id.printAll(visible.length)}
        onPress={printShown}
        disabled={visible.length === 0 || tooMany}
        bottomInset={insets.bottom}
      />
    );

  return frame(
    <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }} testID="print-id-scroll">
      {header}
      <FilterChips
        chips={chips}
        value={filter}
        onChange={(key) => setFilter(key as PhotoFilter)}
        split={{ clear: students.length - noPhoto, dues: noPhoto }}
      />
      <ListBar
        left={
          someTicked && !allTicked
            ? c.list.selected(selectedIds.length)
            : filter === "all"
              ? c.list.selectAll
              : c.list.selectThese(visible.length)
        }
        tick={allTicked ? "on" : someTicked ? "part" : "off"}
        onTick={tickAll}
        right={
          <View style={styles.right}>
            <AppIcon name="sort" size={13} color={colors.muted} />
            <ThemedText style={styles.rightText}>{c.id.roll}</ThemedText>
          </View>
        }
      />
      {visible.length === 0 ? (
        <View style={[ps.list, styles.empty]}>
          <ThemedText style={styles.rightText}>{c.list.empty}</ThemedText>
        </View>
      ) : (
        <View style={ps.list} testID="print-id-list">
          {visible.map((row, index) => {
            const name = nameOf(row);
            return (
              <StudentRow
                key={row.id}
                name={name}
                meta={[sectionId === null && row.sectionName ? row.sectionName : null, c.list.adm(row.admissionNumber)].filter(Boolean).join(" · ")}
                photo={row.photo}
                roll={row.rollNumber}
                due={row.photo ? null : c.id.noPhoto}
                selected={selected.has(row.id)}
                first={index === 0}
                onTick={() =>
                  setSelected((current) => {
                    const next = new Set(current);
                    if (next.has(row.id)) next.delete(row.id);
                    else next.add(row.id);
                    return next;
                  })
                }
                onPrint={() => openPrint({ ...listBase, studentId: row.id }, c.id.forOne(name))}
                printLabel={c.id.printOne(name)}
                testID={`print-id-row-${row.id}`}
              />
            );
          })}
        </View>
      )}
    </ScrollView>,
    footer,
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: spacing.lg },
  loading: { padding: spacing.lg, gap: spacing.md },
  right: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: spacing.xs },
  rightText: { fontFamily: fontFamily.regular, fontSize: fontSize.small, color: colors.muted },
  empty: { padding: spacing.xl, alignItems: "center" },
});
