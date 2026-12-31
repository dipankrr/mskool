import { useMemo, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ChoiceSheet } from "../../components/choice-sheet";
import { ConfirmSheet } from "../../components/confirm-sheet";
import { EmptyState } from "../../components/empty-state";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { copy } from "../../lib/copy";
import { errorMessage } from "../../lib/errors";
import { examCopy } from "../../lib/exam-copy";
import { isEntryOpen } from "../../lib/exams";
import {
  DEFAULT_COMPONENT,
  DEFAULT_DURATION_MINUTES,
  MARKING_PRESETS,
  collapsibleSubject,
  layDates,
  mergeToClassWide,
  paperKey,
  paperSubjects,
  sameParts,
  schedulePartitionViolations,
  shiftDates,
  splitClassWide,
  subjectOrder,
} from "../../lib/exam-setup";
import type { DateRhythm, MappingRow, PaperDraft, PartCopy } from "../../lib/exam-setup";
import { classesLine, outOf, partTags, partsPass, plainNumber, shortRange, subjectCards, timeLine, weightsFollowMax } from "../../lib/exam-view";
import { formatClock } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { ChipRow } from "./chip-row";
import { FreshClasses, FreshMarking, FreshSubjects } from "./fresh-steps";
import type { FreshSubject } from "./fresh-steps";
import { StartChoices } from "./hub-views";
import { PaperListCard } from "./paper-list-card";
import { PaperSheet } from "./paper-sheet";
import type { SheetTab } from "./paper-sheet";
import { CopySheet, FillDatesSheet, MarkAllSheet, SameAsSheet } from "./setup-sheets";
import type { CopySource } from "./setup-sheets";
import { useSetupActions, useSubjectTypes } from "./use-setup";
import { useClassSubjectNames, useExamDetail, useExamList, useExamScope, useExamSections } from "./use-exam-data";
import { useActiveContext } from "../../hooks/use-active-context";

import { pal } from "./palette";
const c = examCopy.papers;
const ADD_CLASS_CHIP = "__add_class__";
const START_TIME = "09:00";

const rowKey = (subjectId: string, sectionId: string | null) => paperKey(subjectId, sectionId);
const sittingOf = (row: PaperDraft) => [row.examDate, row.startTime, row.durationMinutes, row.venue.trim()].join("|");

type Mode = { kind: "list" } | { kind: "fresh"; step: 1 | 2 | 3 };

/**
 * Papers (the blueprint): one class at a time, its papers as ONE list in date
 * order, each card saying when the paper is and how it is marked. Tapping a
 * card opens its sheet on the Schedule or Marking tab. One Save sends the
 * whole thing.
 *
 * An exam with no papers has two starts: copy an earlier exam (its papers,
 * times and marking, dates moved to a new first day or left empty), or start
 * fresh in three steps (classes, subjects, one marking). Papers without a day
 * sort first and a "Fill dates" card lays them out at once; Save waits until
 * every paper has a day, because the server needs one.
 *
 * From marks entry the screen is read-only: no tools, no Save, cards don't
 * open. The server freezes the papers then; this only stops offering edits.
 */
/**
 * What the exam screen hands over when a draft or scheduled exam opens: the
 * exam's own title, stage line, menu, next step and sheets. Papers is then
 * the exam screen itself; Save shows while there are changes, the next step
 * once everything is saved.
 */
export type EmbeddedExam = {
  title: string;
  meta: string | null;
  header: ReactNode;
  overflowAction?: ComponentProps<typeof ScreenFrame>["overflowAction"];
  nextStep: ReactNode;
  extras: ReactNode;
};

export function ExamSetupScreen({ embedded }: { embedded?: EmbeddedExam } = {}) {
  const { examId = "", start } = useLocalSearchParams<{ examId: string; start?: "copy" | "fresh" }>();
  const scope = useExamScope();
  const { years } = useActiveContext();
  const detail = useExamDetail(examId);
  const list = useExamList();
  const names = useClassSubjectNames();
  const types = useSubjectTypes();
  const sections = useExamSections(true, detail.data?.exam.academicYearId);
  const actions = useSetupActions(examId);
  const utils = trpc.useUtils();

  const exam = detail.data?.exam ?? null;
  const frozen =
    exam !== null &&
    (isEntryOpen(exam.status) || exam.status === "ongoing" || exam.status === "published" || exam.status === "locked");

  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [drafts, setDrafts] = useState<Record<string, PaperDraft[]>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const [activeClass, setActiveClass] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ classId: string; subjectId: string; tab: SheetTab } | null>(null);
  const [removingPaper, setRemovingPaper] = useState<{ classId: string; subjectId: string } | null>(null);
  const [removingClass, setRemovingClass] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"copy" | "fill" | "markAll" | "sameAs" | "addClass" | "addPaper" | null>(null);
  const [addPaperOptions, setAddPaperOptions] = useState<{ id: string; label: string }[]>([]);
  const [banner, setBanner] = useState<{ title: string; message?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Start fresh
  const [freshClasses, setFreshClasses] = useState<string[]>([]);
  const [freshActive, setFreshActive] = useState<string | null>(null);
  const [freshUnticked, setFreshUnticked] = useState<Record<string, string[]>>({});
  const [freshPreset, setFreshPreset] = useState<string>("theory80internal20");

  const typeById = useMemo(() => new Map((types.data ?? []).map((row) => [row.id, row])), [types.data]);
  const serverPapers = useMemo(() => detail.data?.schedules ?? [], [detail.data]);

  // The opening ask from the exam screen ("Copy an earlier exam" / "Start fresh").
  // Handled once, during render (not in an effect), as soon as the exam is in.
  const [startHandled, setStartHandled] = useState(false);
  if (!startHandled && detail.data) {
    setStartHandled(true);
    if (serverPapers.length === 0 && !frozen) {
      if (start === "copy") setSheet("copy");
      if (start === "fresh") setMode({ kind: "fresh", step: 1 });
    }
  }

  const classIds = useMemo(() => {
    const ids = new Set(serverPapers.map((row) => row.classId));
    for (const id of Object.keys(drafts)) ids.add(id);
    for (const id of removed) ids.delete(id);
    return [...ids].sort((a, b) => names.classOrder(a) - names.classOrder(b));
  }, [serverPapers, drafts, removed, names]);
  const activeId = activeClass && classIds.includes(activeClass) ? activeClass : (classIds[0] ?? null);

  const sectionsOf = (classId: string) =>
    (sections.data ?? []).filter((row) => row.classId === classId).sort((a, b) => a.name.localeCompare(b.name));
  const shortClass = (classId: string) => (names.className(classId) ?? "").replace(/^Class\s+/i, "");
  const sectionLabel = (classId: string, sectionId: string) =>
    `${shortClass(classId)}-${sectionsOf(classId).find((row) => row.id === sectionId)?.name ?? ""}`;

  // ---- drafts ----------------------------------------------------------------
  const serverRowsOf = (classId: string): PaperDraft[] =>
    serverPapers
      .filter((row) => row.classId === classId)
      .map((row) => ({
        subjectId: row.subjectId,
        sectionId: row.sectionId ?? null,
        examDate: row.examDate.slice(0, 10),
        startTime: row.startTime.slice(0, 5),
        durationMinutes: row.durationMinutes,
        venue: row.venue ?? "",
        passMarks: row.passMarksOwn ? row.passMarks : null,
        isNew: false,
        partsFrom: null,
      }));
  const rowsOf = (classId: string): PaperDraft[] => drafts[classId] ?? serverRowsOf(classId);
  const setRows = (classId: string, rows: PaperDraft[]) => setDrafts((current) => ({ ...current, [classId]: rows }));

  const scheduleOf = (classId: string, row: PaperDraft) =>
    serverPapers.find(
      (candidate) =>
        candidate.classId === classId && candidate.subjectId === row.subjectId && (candidate.sectionId ?? null) === row.sectionId,
    );
  const serverPartsOf = (classId: string, row: PaperDraft): PartCopy[] | null => {
    const saved = scheduleOf(classId, row);
    if (!saved || saved.components.length === 0) return null;
    return saved.components.map((part, index) => ({
      name: part.name,
      maxMarks: part.maxMarks,
      passMarks: part.passMarks,
      weightagePercentage: part.weightagePercentage,
      isMandatoryPass: part.isMandatoryPass,
      sequenceNumber: part.sequenceNumber ?? index,
    }));
  };
  /** What a row will be marked by: the parts queued on it, else the saved ones. Null = the default part. */
  const partsOfRow = (classId: string, row: PaperDraft): PartCopy[] | null =>
    row.partsFrom ? [...row.partsFrom] : row.isNew ? null : serverPartsOf(classId, row);
  const shownParts = (classId: string, row: PaperDraft): PartCopy[] =>
    partsOfRow(classId, row) ?? [{ ...DEFAULT_COMPONENT }];

  const changedFromServer = (classId: string, row: PaperDraft): boolean => {
    if (row.isNew) return true;
    const server = scheduleOf(classId, row);
    if (!server) return true;
    if (row.partsFrom && !sameParts(row.partsFrom, serverPartsOf(classId, row))) return true;
    return (
      row.examDate !== server.examDate.slice(0, 10) ||
      row.startTime !== server.startTime.slice(0, 5) ||
      row.durationMinutes !== server.durationMinutes ||
      row.venue !== (server.venue ?? "") ||
      Number(row.passMarks ?? -1) !== (server.passMarksOwn ? Number(server.passMarks) : -1)
    );
  };

  const dirty = useMemo(() => {
    if (removed.length > 0) return true;
    return Object.entries(drafts).some(([classId, rows]) => {
      const serverRows = serverPapers.filter((row) => row.classId === classId);
      const keys = new Set(rows.map((row) => rowKey(row.subjectId, row.sectionId)));
      return (
        serverRows.some((row) => !keys.has(rowKey(row.subjectId, row.sectionId ?? null))) ||
        rows.some((row) => changedFromServer(classId, row))
      );
    });
    // changedFromServer reads serverPapers, which is a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, removed, serverPapers]);
  useUnsavedChanges(dirty && !frozen, {
    title: copy.exams.setup.unsavedTitle,
    body: copy.exams.setup.unsavedBody,
    keepEditing: copy.exams.setup.keepEditing,
    discard: copy.exams.setup.leave,
  });

  // ---- edits on one subject ------------------------------------------------
  const subjectRows = (classId: string, subjectId: string) => rowsOf(classId).filter((row) => row.subjectId === subjectId);
  const baseOf = (rows: readonly PaperDraft[]) =>
    rows.find((row) => row.sectionId === null) ??
    [...rows].sort((a, b) => `${a.examDate || "0"}${a.startTime}`.localeCompare(`${b.examDate || "0"}${b.startTime}`))[0] ??
    null;

  /** The sheet's top fields: the class-wide paper, or every section still "Same" as the first. */
  const patchBase = (classId: string, subjectId: string, patch: Partial<PaperDraft>) => {
    const rows = rowsOf(classId);
    const base = baseOf(rows.filter((row) => row.subjectId === subjectId));
    if (!base) return;
    const same = sittingOf(base);
    setRows(
      classId,
      rows.map((row) =>
        row.subjectId === subjectId && (row.sectionId === null || sittingOf(row) === same) ? { ...row, ...patch } : row,
      ),
    );
  };

  /** One section's own day or time: a class-wide paper splits into sections first. */
  const patchSection = (classId: string, subjectId: string, sectionId: string, patch: Partial<PaperDraft>) => {
    let rows = rowsOf(classId);
    const classWide = rows.find((row) => row.subjectId === subjectId && row.sectionId === null);
    if (classWide) {
      rows = splitClassWide(rows, subjectId, sectionsOf(classId).map((row) => row.id), partsOfRow(classId, classWide));
    }
    setRows(
      classId,
      rows.map((row) => (row.subjectId === subjectId && row.sectionId === sectionId ? { ...row, ...patch } : row)),
    );
  };

  const setSits = (classId: string, subjectId: string, sectionId: string, sits: boolean) => {
    let rows = rowsOf(classId);
    if (!sits) {
      const classWide = rows.find((row) => row.subjectId === subjectId && row.sectionId === null);
      if (classWide) {
        rows = splitClassWide(rows, subjectId, sectionsOf(classId).map((row) => row.id), partsOfRow(classId, classWide));
      }
      const left = rows.filter((row) => !(row.subjectId === subjectId && row.sectionId === sectionId));
      // The last section leaving is the paper leaving: ask first, via the ✕.
      if (!left.some((row) => row.subjectId === subjectId)) {
        setRemovingPaper({ classId, subjectId });
        return;
      }
      setRows(classId, left);
      return;
    }
    const template = baseOf(rows.filter((row) => row.subjectId === subjectId));
    if (!template || rows.some((row) => row.subjectId === subjectId && row.sectionId === sectionId)) return;
    setRows(classId, [...rows, { ...template, sectionId, isNew: true, partsFrom: partsOfRow(classId, template) }]);
  };

  const setParts = (classId: string, subjectId: string, parts: PartCopy[], passMarks: string | null) => {
    setRows(
      classId,
      rowsOf(classId).map((row) => (row.subjectId === subjectId ? { ...row, partsFrom: parts, passMarks } : row)),
    );
  };

  const removeSubject = (classId: string, subjectId: string) => {
    const rows = rowsOf(classId).filter((row) => row.subjectId !== subjectId);
    setDrafts((current) => ({ ...current, [classId]: rows }));
    if (rows.length === 0 && serverPapers.some((row) => row.classId === classId)) {
      setRemoved((current) => (current.includes(classId) ? current : [...current, classId]));
    }
    setRemovingPaper(null);
    setEditing(null);
  };

  const removeClass = (classId: string) => {
    if (serverPapers.some((row) => row.classId === classId)) {
      setRemoved((current) => (current.includes(classId) ? current : [...current, classId]));
    }
    setDrafts((current) => {
      const next = { ...current };
      delete next[classId];
      return next;
    });
    setRemovingClass(null);
  };

  /** A new paper with no day yet: Fill dates or its sheet gives it one. */
  const blankRow = (subjectId: string, parts: PartCopy[] | null): PaperDraft => ({
    subjectId,
    sectionId: null,
    examDate: "",
    startTime: START_TIME,
    durationMinutes: DEFAULT_DURATION_MINUTES,
    venue: "",
    passMarks: null,
    isNew: true,
    partsFrom: parts,
  });

  const fetchMappings = (classId: string) =>
    utils.assignment.subjectMapping.list.fetch({
      schoolId: scope.schoolId ?? "",
      organizationId: scope.organizationId ?? "",
      academicYearId: scope.academicYear?.id ?? "",
      classId,
    });

  const addClass = async (classId: string) => {
    setSheet(null);
    setBanner(null);
    try {
      const mappings = await fetchMappings(classId);
      const subjects = paperSubjects({ mappings, typeById, existingSubjectIds: new Set() });
      if (subjects.length === 0) {
        setBanner({ title: copy.exams.setup.noMappingsBody });
        return;
      }
      setRows(classId, subjects.map((mapping) => blankRow(mapping.subjectId, null)));
      setRemoved((current) => current.filter((id) => id !== classId));
      setActiveClass(classId);
    } catch {
      setBanner({ title: copy.exams.setup.loadError });
    }
  };

  const openAddPaper = async (classId: string) => {
    setBanner(null);
    try {
      const mappings = await fetchMappings(classId);
      const taken = new Set(rowsOf(classId).map((row) => row.subjectId));
      const options = paperSubjects({ mappings, typeById, existingSubjectIds: taken }).map((mapping) => ({
        id: mapping.subjectId,
        label: names.subjectName(mapping.subjectId) ?? mapping.subjectId,
      }));
      if (options.length === 0) {
        setBanner({ title: copy.exams.setup.allMapped });
        return;
      }
      setAddPaperOptions(options);
      setSheet("addPaper");
    } catch {
      setBanner({ title: copy.exams.setup.loadError });
    }
  };

  // ---- the bulk tools ------------------------------------------------------
  const fillDates = (args: { order: string[]; from: string; startTime: string; rhythm: DateRhythm; allClasses: boolean }) => {
    if (!activeId) return;
    const dates = layDates(args.order.length, args.from, args.rhythm);
    const dayOf = new Map(args.order.map((subjectId, index) => [subjectId, dates[index]!]));
    const apply = (classId: string) => {
      const own = subjectOrder(rowsOf(classId));
      const extra = own.filter((subjectId) => !dayOf.has(subjectId));
      const after = extra.length > 0 ? layDates(extra.length + 1, dates[dates.length - 1] ?? args.from, args.rhythm).slice(1) : [];
      const local = new Map(dayOf);
      extra.forEach((subjectId, index) => local.set(subjectId, after[index]!));
      setRows(
        classId,
        rowsOf(classId).map((row) =>
          local.has(row.subjectId) ? { ...row, examDate: local.get(row.subjectId)!, startTime: args.startTime } : row,
        ),
      );
    };
    if (args.allClasses) classIds.forEach(apply);
    else apply(activeId);
    setSheet(null);
    setBanner({ title: c.filled(args.allClasses ? null : (names.className(activeId) ?? "")) });
  };

  const markAll = (parts: PartCopy[], allClasses: boolean) => {
    const targets = allClasses ? classIds : activeId ? [activeId] : [];
    for (const classId of targets) {
      setRows(classId, rowsOf(classId).map((row) => ({ ...row, partsFrom: parts.map((part) => ({ ...part })), passMarks: null })));
    }
    setSheet(null);
    setBanner({ title: c.marked(allClasses ? null : (names.className(activeId ?? "") ?? "")) });
  };

  const sameAs = (targets: string[]) => {
    if (!activeId) return;
    const source = rowsOf(activeId);
    for (const classId of targets) {
      setRows(
        classId,
        rowsOf(classId).map((row) => {
          const twin = baseOf(source.filter((candidate) => candidate.subjectId === row.subjectId));
          if (!twin) return row;
          return {
            ...row,
            examDate: twin.examDate,
            startTime: twin.startTime,
            durationMinutes: twin.durationMinutes,
            venue: twin.venue,
            partsFrom: shownParts(activeId, twin),
            passMarks: twin.passMarks,
          };
        }),
      );
    }
    setSheet(null);
    setBanner({ title: c.madeSame(names.className(activeId) ?? "", targets.length) });
  };

  // ---- copy an earlier exam ------------------------------------------------
  const thisYear = years.find((year) => year.id === exam?.academicYearId) ?? null;
  const lastYear =
    [...years]
      .filter((year) => thisYear && year.startDate < thisYear.startDate)
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ?? null;
  const lastYearList = trpc.exam.exam.list.useQuery(
    { schoolId: scope.schoolId ?? "", organizationId: scope.organizationId ?? "", academicYearId: lastYear?.id },
    { enabled: Boolean(lastYear) && sheet === "copy" && scope.addressable, staleTime: 60_000 },
  );
  const copySources: CopySource[] = [
    ...(lastYearList.data ?? []).map((row) => ({ row, session: lastYear?.name ?? null })),
    ...(list.data ?? []).filter((row) => row.id !== examId).map((row) => ({ row, session: null as string | null })),
  ]
    .filter(({ row }) => row.paperCount > 0)
    .sort((a, b) => (b.row.firstDate ?? "").localeCompare(a.row.firstDate ?? ""))
    .map(({ row, session }) => ({
      id: row.id,
      name: session ? `${row.name} · ${session}` : row.name,
      meta: [
        session ? c.lastSession : shortRange(row.firstDate, row.lastDate),
        classesLine(
          [...row.scheduledClassIds]
            .sort((a, b) => names.classOrder(a) - names.classOrder(b))
            .map((id) => names.className(id) ?? "")
            .filter(Boolean),
        ),
        c.paperCount(row.paperCount),
      ]
        .filter(Boolean)
        .join(" · "),
      papers: row.paperCount,
    }));

  const copyFrom = async (sourceId: string, firstDate: string | null) => {
    setCopyBusy(true);
    setCopyError(null);
    try {
      const source = await utils.exam.exam.byId.fetch({
        organizationId: scope.organizationId ?? "",
        ...(scope.schoolId ? { schoolId: scope.schoolId } : {}),
        id: sourceId,
      });
      if (!source) throw new Error(c.copyGone);
      // The hidden term-grade entries are made by the toggle, never copied as papers.
      source.schedules = source.schedules.filter((row) => !row.isTermGrade);
      const sourceYear = source.exam.academicYearId;
      const sourceSections =
        sourceYear === scope.academicYear?.id
          ? (sections.data ?? [])
          : await utils.academic.section.list.fetch({
              schoolId: scope.schoolId ?? "",
              organizationId: scope.organizationId ?? "",
              academicYearId: sourceYear,
            });
      const shifted = shiftDates(
        source.schedules.map((row) => row.examDate.slice(0, 10)),
        firstDate,
      );
      const dateOf = new Map(source.schedules.map((row, index) => [row.id, shifted[index]!]));
      const skipped: string[] = [];
      const next: Record<string, PaperDraft[]> = {};
      const sourceClasses = [...new Set(source.schedules.map((row) => row.classId))];
      for (const classId of sourceClasses) {
        const mappings = await fetchMappings(classId);
        const allowed = new Set(paperSubjects({ mappings, typeById, existingSubjectIds: new Set() }).map((row) => row.subjectId));
        const here = sectionsOf(classId);
        const rows: PaperDraft[] = [];
        for (const paper of source.schedules.filter((row) => row.classId === classId)) {
          if (!allowed.has(paper.subjectId)) {
            skipped.push(`${names.subjectName(paper.subjectId) ?? ""} (${names.className(classId) ?? ""})`);
            continue;
          }
          // A section paper follows its section by name into this session.
          let sectionId: string | null = null;
          if (paper.sectionId) {
            const oldName = sourceSections.find((row) => row.id === paper.sectionId)?.name;
            const match = here.find((row) => row.name === oldName);
            if (!match) {
              skipped.push(`${names.subjectName(paper.subjectId) ?? ""} (${oldName ?? ""})`);
              continue;
            }
            sectionId = match.id;
          }
          rows.push({
            subjectId: paper.subjectId,
            sectionId,
            examDate: dateOf.get(paper.id) ?? "",
            startTime: paper.startTime.slice(0, 5),
            durationMinutes: paper.durationMinutes,
            venue: paper.venue ?? "",
            passMarks: null,
            isNew: true,
            partsFrom:
              paper.components.length > 0
                ? paper.components.map((part, index) => ({
                    name: part.name,
                    maxMarks: part.maxMarks,
                    passMarks: part.passMarks,
                    weightagePercentage: part.weightagePercentage,
                    isMandatoryPass: part.isMandatoryPass,
                    sequenceNumber: part.sequenceNumber ?? index + 1,
                  }))
                : null,
          });
        }
        if (rows.length > 0) next[classId] = rows;
      }
      if (Object.keys(next).length === 0) throw new Error(c.copyNothing);
      setDrafts(next);
      setRemoved([]);
      setActiveClass(Object.keys(next).sort((a, b) => names.classOrder(a) - names.classOrder(b))[0] ?? null);
      setSheet(null);
      setBanner({
        title: c.copied(source.exam.name),
        message: [firstDate ? c.checkHolidays : c.noDatesYet, skipped.length > 0 ? c.skipped(skipped.join(", ")) : null]
          .filter(Boolean)
          .join(" "),
      });
    } catch (cause) {
      setCopyError(errorMessage(cause));
    } finally {
      setCopyBusy(false);
    }
  };

  // ---- start fresh ---------------------------------------------------------
  const allClasses = (names.classes.data ?? []).slice().sort((a, b) => (a.numericOrder ?? 0) - (b.numericOrder ?? 0));
  const freshMappings = trpc.useQueries((t) =>
    (mode.kind === "fresh" ? allClasses : []).map((klass) =>
      t.assignment.subjectMapping.list(
        {
          schoolId: scope.schoolId ?? "",
          organizationId: scope.organizationId ?? "",
          academicYearId: scope.academicYear?.id ?? "",
          classId: klass.id,
        },
        { staleTime: 60_000, enabled: scope.addressable },
      ),
    ),
  );
  const mappingsOf = (classId: string): MappingRow[] | null => {
    const index = allClasses.findIndex((row) => row.id === classId);
    return freshMappings[index]?.data ?? null;
  };
  const freshSubjectsOf = (classId: string): FreshSubject[] | null => {
    const mappings = mappingsOf(classId);
    if (!mappings) return null;
    const papers = new Set(paperSubjects({ mappings, typeById, existingSubjectIds: new Set() }).map((row) => row.subjectId));
    return mappings
      .map((mapping) => {
        const type = mapping.subjectTypeId ? typeById.get(mapping.subjectTypeId) : undefined;
        const paper = papers.has(mapping.subjectId);
        return {
          id: mapping.subjectId,
          name: names.subjectName(mapping.subjectId) ?? "",
          paper,
          why: paper ? null : type && type.assessmentMode !== "exam" ? examCopy.fresh.notPaper : examCopy.fresh.notCounted,
        };
      })
      .sort((a, b) => Number(b.paper) - Number(a.paper) || a.name.localeCompare(b.name));
  };
  const freshTicked = (classId: string) =>
    (freshSubjectsOf(classId) ?? []).filter((row) => row.paper && !(freshUnticked[classId] ?? []).includes(row.id)).map((row) => row.id);
  const freshCount = freshClasses.reduce((n, classId) => n + freshTicked(classId).length, 0);

  const makeFresh = () => {
    const preset = MARKING_PRESETS.find((row) => row.key === freshPreset) ?? MARKING_PRESETS[0]!;
    const next: Record<string, PaperDraft[]> = {};
    for (const classId of freshClasses) {
      const ticked = freshTicked(classId);
      if (ticked.length > 0) next[classId] = ticked.map((subjectId) => blankRow(subjectId, preset.parts.map((part) => ({ ...part }))));
    }
    setDrafts(next);
    setRemoved([]);
    setActiveClass(freshClasses[0] ?? null);
    setMode({ kind: "list" });
    setBanner({ title: c.made(freshCount), message: freshPreset === "other" ? c.madeOther : c.madeBody });
  };

  // ---- save ----------------------------------------------------------------
  const allRows = classIds.flatMap((classId) => rowsOf(classId).map((row) => ({ classId, row })));
  const missingDates = allRows.filter(({ row }) => !row.examDate).length;

  const save = async () => {
    setBanner(null);
    setError(null);
    if (missingDates > 0) {
      setError(c.needDates(missingDates));
      return;
    }
    // Papers identical in every section are one class paper: fold them back
    // (only subjects touched this session, so an old grid is never rewritten).
    const grids = classIds.map((classId) => {
      let rows = rowsOf(classId);
      const sectionIds = sectionsOf(classId).map((row) => row.id);
      for (const subjectId of subjectOrder(rows)) {
        const own = rows.filter((row) => row.subjectId === subjectId);
        if (!own.some((row) => changedFromServer(classId, row))) continue;
        const keep = collapsibleSubject(rows, subjectId, sectionIds, (row) => partsOfRow(classId, row));
        if (!keep) continue;
        rows = mergeToClassWide(rows, subjectId, keep, (row) => partsOfRow(classId, row));
      }
      return { classId, rows };
    });
    const violations = grids.flatMap(({ rows }) =>
      schedulePartitionViolations(rows.map((row) => ({ subjectId: row.subjectId, sectionId: row.sectionId }))),
    );
    if (violations.length > 0) {
      setError(
        copy.exams.setup.partitionRefuse(
          [...new Set(violations.map((v) => names.subjectName(v.subjectId) ?? ""))].join(", "),
        ),
      );
      return;
    }
    const wanted = new Map<string, readonly PartCopy[]>();
    for (const { classId, rows } of grids) {
      for (const row of rows) {
        if (row.partsFrom) wanted.set(`${classId}|${rowKey(row.subjectId, row.sectionId)}`, row.partsFrom);
      }
    }
    const schedules = grids.flatMap(({ classId, rows }) =>
      rows.map((row) => ({
        classId,
        subjectId: row.subjectId,
        sectionId: row.sectionId,
        examDate: row.examDate,
        startTime: row.startTime,
        durationMinutes: row.durationMinutes,
        ...(row.venue.trim() ? { venue: row.venue.trim() } : {}),
        // A value = the school's own pass mark; null = follow the parts' pass marks.
        passMarks: row.passMarks || null,
      })),
    );
    setSaving(true);
    try {
      await actions.saveSchedules({ schedules, removeClassIds: removed });
      // Parts ride a second call per paper: every paper that has parts queued
      // (copied, preset, edited) or none at all (the default part, so a paper
      // never blocks scheduling for being empty).
      const { data } = await detail.refetch();
      for (const row of data?.schedules ?? []) {
        const want = wanted.get(`${row.classId}|${rowKey(row.subjectId, row.sectionId ?? null)}`);
        const has = row.components.map((part, index) => ({
          name: part.name,
          maxMarks: part.maxMarks,
          passMarks: part.passMarks,
          weightagePercentage: part.weightagePercentage,
          isMandatoryPass: part.isMandatoryPass,
          sequenceNumber: part.sequenceNumber ?? index,
        }));
        if (want && !sameParts(want, has)) {
          await actions.saveComponents({
            scheduleId: row.id,
            components: want.map((part, index) => ({ ...part, sequenceNumber: index + 1 })),
          });
        } else if (!want && row.components.length === 0) {
          await actions.saveComponents({ scheduleId: row.id, components: [{ ...DEFAULT_COMPONENT, sequenceNumber: 1 }] });
        }
      }
      await detail.refetch();
      await utils.exam.exam.list.invalidate();
      setDrafts({});
      setRemoved([]);
      setBanner({ title: copy.exams.setup.saved });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  // ---- frame ---------------------------------------------------------------
  const frame = (children: ReactNode, footer?: ReactNode, title: string = c.title) => {
    // Embedded in the exam screen, the list wears the exam's title and menu;
    // the Start fresh steps keep their own title and no exam header.
    const asExam = embedded !== undefined && title === c.title;
    return (
      <ScreenFrame
        title={asExam ? embedded.title : title}
        meta={
          asExam
            ? (embedded.meta ?? undefined)
            : exam
              ? [exam.name, frozen ? c.readOnly : null].filter(Boolean).join(" · ")
              : undefined
        }
        backAccessibilityLabel={copy.common.back}
        backTestID={asExam ? "exam-hub-back" : "exam-setup-back"}
        titleTestID={asExam ? "exam-hub-title" : "exam-setup-title"}
        overflowAction={asExam ? embedded.overflowAction : undefined}
        onRefresh={mode.kind === "list" ? () => void detail.refetch() : undefined}
        refreshing={detail.isRefetching}
        footer={footer}
        footerVariant="bar"
      >
        {asExam ? (
          <View style={styles.embedded}>
            {embedded.header}
            {children}
          </View>
        ) : (
          children
        )}
        {asExam ? embedded.extras : null}
      </ScreenFrame>
    );
  };

  if (!scope.canUpdate) {
    return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} testID="exam-setup-denied" />);
  }
  if (!scope.ready || detail.isPending) {
    return frame(
      <View style={styles.body} testID="exam-setup-loading">
        <Skeleton height={44} />
        <Skeleton height={300} />
      </View>,
    );
  }
  if (detail.isError) {
    return frame(
      <Notice tone="critical" title={copy.exams.setup.loadError} message={errorMessage(detail.error)} icon="info" testID="exam-setup-error" />,
    );
  }
  if (!exam) {
    return frame(<EmptyState icon="exams" title={copy.exams.gone} message={copy.exams.goneBody} testID="exam-setup-gone" />);
  }

  // ---- Start fresh steps ---------------------------------------------------
  if (mode.kind === "fresh") {
    const back = () => setMode(mode.step === 1 ? { kind: "list" } : { kind: "fresh", step: (mode.step - 1) as 1 | 2 });
    const footerFor = (label: string, disabled: boolean, onPress: () => void) => (
      <View style={styles.footerRow}>
        <CapsuleButton title={examCopy.fresh.back} variant="secondary" onPress={back} testID="fresh-back" style={styles.backBtn} />
        <CapsuleButton title={label} disabled={disabled} onPress={onPress} testID="fresh-next" style={styles.grow} />
      </View>
    );
    if (mode.step === 1) {
      return frame(
        <FreshClasses
          examName={exam.name}
          classes={allClasses.map((klass) => ({
            id: klass.id,
            name: klass.name,
            sections: sectionsOf(klass.id).length,
            subjects: freshSubjectsOf(klass.id)?.filter((row) => row.paper).length ?? null,
          }))}
          picked={freshClasses}
          onToggle={(id) => setFreshClasses((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]))}
          onAll={() => setFreshClasses(allClasses.map((row) => row.id))}
          onClear={() => setFreshClasses([])}
        />,
        footerFor(examCopy.fresh.next(examCopy.fresh.classesCount(freshClasses.length)), freshClasses.length === 0, () => {
          setFreshActive(freshClasses[0] ?? null);
          setMode({ kind: "fresh", step: 2 });
        }),
        c.startFresh,
      );
    }
    if (mode.step === 2) {
      const ordered = allClasses.filter((row) => freshClasses.includes(row.id));
      const active = freshActive && freshClasses.includes(freshActive) ? freshActive : (ordered[0]?.id ?? "");
      return frame(
        <FreshSubjects
          classes={ordered.map((row) => {
            const all = (freshSubjectsOf(row.id) ?? []).filter((s) => s.paper).length;
            const ticked = freshTicked(row.id).length;
            return { id: row.id, name: row.name, count: ticked === all ? String(all) : `${ticked}/${all}` };
          })}
          activeClass={active}
          onClass={setFreshActive}
          subjects={freshSubjectsOf(active)}
          ticked={freshTicked(active)}
          onToggle={(subjectId) =>
            setFreshUnticked((current) => {
              const list = current[active] ?? [];
              return { ...current, [active]: list.includes(subjectId) ? list.filter((id) => id !== subjectId) : [...list, subjectId] };
            })
          }
        />,
        footerFor(examCopy.fresh.next(examCopy.fresh.papersCount(freshCount)), freshCount === 0, () =>
          setMode({ kind: "fresh", step: 3 }),
        ),
        c.startFresh,
      );
    }
    return frame(
      <FreshMarking count={freshCount} value={freshPreset} onChange={setFreshPreset} />,
      footerFor(examCopy.fresh.make(freshCount), freshCount === 0, makeFresh),
      c.startFresh,
    );
  }

  // ---- the list ------------------------------------------------------------
  const classOptions = (names.classes.data ?? []).filter((row) => !classIds.includes(row.id));
  const rows = activeId ? rowsOf(activeId) : [];
  const cards = activeId
    ? subjectCards(rows, {
        classSectionIds: sectionsOf(activeId).map((row) => row.id),
        sectionName: (id) => sectionLabel(activeId, id),
        subjectName: (id) => names.subjectName(id) ?? "",
        clock: formatClock,
      })
    : [];
  const classMissing = rows.filter((row) => !row.examDate);
  const missingSubjects = new Set(classMissing.map((row) => row.subjectId)).size;

  const footer =
    embedded && !dirty && !saving ? (
      embedded.nextStep
    ) : !frozen && classIds.length > 0 ? (
      <CapsuleButton
        title={saving ? copy.exams.setup.saving : missingDates > 0 ? c.saveNeedsDates(missingDates) : c.save}
        onPress={() => void save()}
        loading={saving}
        disabled={saving || !dirty}
        testID="exam-setup-save"
        style={styles.cta}
      />
    ) : undefined;

  const editingRows = editing ? subjectRows(editing.classId, editing.subjectId) : [];
  const editingBase = baseOf(editingRows);
  const editingParts = editing && editingBase ? shownParts(editing.classId, editingBase) : [];

  return frame(
    <View style={styles.body}>
      {frozen ? (
        <Notice tone="caution" icon="lock" title={c.lockedTitle} message={c.lockedBody} testID="exam-setup-frozen" />
      ) : null}
      {banner ? (
        <Notice tone="positive" icon="checkCircle" title={banner.title} message={banner.message} testID="exam-setup-banner" />
      ) : null}
      {error ? <Notice tone="critical" icon="info" title={copy.exams.setup.failed} message={error} testID="exam-setup-error" /> : null}

      {classIds.length === 0 ? (
        frozen ? (
          <EmptyState icon="exams" title={copy.exams.setup.noPapersTitle} message={copy.exams.setup.noPapersBody} testID="exam-setup-empty" />
        ) : (
          <StartChoices onCopy={() => setSheet("copy")} onFresh={() => setMode({ kind: "fresh", step: 1 })} />
        )
      ) : (
        <>
          <ChipRow
            label={copy.exams.setup.classChipsLabel}
            value={activeId ?? ""}
            options={[
              ...classIds.map((id) => ({
                value: id,
                label: names.className(id) ?? "",
                testID: `exam-setup-chip-${id}`,
              })),
              ...(!frozen && classOptions.length > 0
                ? [{ value: ADD_CLASS_CHIP, label: c.addClassChip, testID: "exam-setup-add-class" }]
                : []),
            ]}
            onChange={(next) => {
              if (next === ADD_CLASS_CHIP) {
                setSheet("addClass");
                return;
              }
              setActiveClass(next);
            }}
          />

          {!frozen && activeId ? (
            <View style={styles.tools}>
              <Tool label={c.markAll} icon="rubric" onPress={() => setSheet("markAll")} testID="exam-setup-mark-all" />
              {classIds.length > 1 ? (
                <Tool label={c.sameAsFor(names.className(activeId) ?? "")} icon="copySession" onPress={() => setSheet("sameAs")} testID="exam-setup-same-as" />
              ) : null}
              {classMissing.length === 0 && rows.length > 1 ? (
                <Tool label={c.reDate} icon="calendar" onPress={() => setSheet("fill")} testID="exam-setup-redate" />
              ) : null}
            </View>
          ) : null}

          {!frozen && missingSubjects > 0 ? (
            <View style={styles.fillCard} testID="exam-setup-fill-card">
              <View style={styles.fillIcon}>
                <AppIcon name="calendar" size={20} color={pal.date.fg} />
              </View>
              <View style={styles.grow}>
                <ThemedText variant="bodyStrong">{c.needADate(missingSubjects)}</ThemedText>
                <ThemedText variant="meta" color={colors.muted}>
                  {c.layOut}
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSheet("fill")}
                style={({ pressed }) => [styles.fillBtn, pressed ? styles.pressed : null]}
                testID="exam-setup-fill"
              >
                <ThemedText variant="caption" color={colors.onAccent}>
                  {c.fillDates}
                </ThemedText>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.card} testID={activeId ? `exam-setup-class-${activeId}` : undefined}>
            {cards.map((card, index) => {
              const parts = activeId ? shownParts(activeId, card.base) : [];
              const open = (tab: SheetTab) => activeId && setEditing({ classId: activeId, subjectId: card.subjectId, tab });
              return (
                <PaperListCard
                  key={card.subjectId}
                  first={index === 0}
                  subject={names.subjectName(card.subjectId) ?? ""}
                  examDate={card.base.examDate || null}
                  outOf={plainNumber(outOf(parts))}
                  timeLine={timeLine(card.base, formatClock)}
                  tags={partTags(parts)}
                  passLabel={examCopy.hub.pass(plainNumber(partsPass(parts)))}
                  exception={card.exception}
                  onSchedule={frozen ? undefined : () => open("schedule")}
                  onMarking={frozen ? undefined : () => open("marking")}
                  testID={`exam-setup-paper-${card.subjectId}`}
                />
              );
            })}
            {!frozen && activeId ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void openAddPaper(activeId)}
                style={({ pressed }) => [styles.addRow, cards.length > 0 ? styles.rule : null, pressed ? styles.pressed : null]}
                testID={`exam-setup-add-paper-${activeId}`}
              >
                <AppIcon name="add" size={16} color={pal.act.fg} />
                <ThemedText variant="bodyStrong" color={pal.act.fg}>
                  {copy.exams.setup.addPaper}
                </ThemedText>
              </Pressable>
            ) : null}
          </View>

          {!frozen && activeId ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setRemovingClass(activeId)}
              style={({ pressed }) => [styles.removeClass, pressed ? styles.pressed : null]}
              testID={`exam-setup-remove-${activeId}`}
            >
              <ThemedText variant="meta" color={colors.tone.critical.fg}>
                {copy.exams.setup.removeClassAction(names.className(activeId) ?? "")}
              </ThemedText>
            </Pressable>
          ) : null}
        </>
      )}

      {editing && editingBase ? (
        <PaperSheet
          key={`${editing.classId}-${editing.subjectId}`}
          title={`${names.subjectName(editing.subjectId) ?? ""} · ${names.className(editing.classId) ?? ""}`}
          rows={editingRows}
          classSections={sectionsOf(editing.classId).map((row) => ({ id: row.id, name: sectionLabel(editing.classId, row.id) }))}
          initialTab={editing.tab}
          parts={editingParts}
          onPatchBase={(patch) => patchBase(editing.classId, editing.subjectId, patch)}
          onPatchSection={(sectionId, patch) => patchSection(editing.classId, editing.subjectId, sectionId, patch)}
          onSits={(sectionId, sits) => setSits(editing.classId, editing.subjectId, sectionId, sits)}
          onParts={(parts, pass) => setParts(editing.classId, editing.subjectId, parts, pass)}
          onRemove={() => setRemovingPaper({ classId: editing.classId, subjectId: editing.subjectId })}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {sheet === "copy" ? (
        <CopySheet
          sources={copySources}
          loading={list.isPending || (Boolean(lastYear) && lastYearList.isPending)}
          failed={list.isError ? list : lastYearList.isError ? lastYearList : null}
          busy={copyBusy}
          error={copyError}
          onCopy={(sourceId, first) => void copyFrom(sourceId, first)}
          onClose={() => {
            setSheet(null);
            setCopyError(null);
          }}
        />
      ) : null}

      {sheet === "fill" && activeId ? (
        <FillDatesSheet
          className={names.className(activeId) ?? ""}
          subjects={cards.map((card) => ({ id: card.subjectId, name: names.subjectName(card.subjectId) ?? "" }))}
          otherClasses={classIds.length - 1}
          initialFrom={cards.find((card) => card.base.examDate)?.base.examDate ?? null}
          onFill={fillDates}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet === "markAll" && activeId ? (
        <MarkAllSheet
          className={names.className(activeId) ?? ""}
          count={cards.length}
          otherClasses={classIds.length - 1}
          onApply={(preset, every) => markAll([...preset.parts], every)}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet === "sameAs" && activeId ? (
        <SameAsSheet
          className={names.className(activeId) ?? ""}
          others={classIds.filter((id) => id !== activeId).map((id) => ({ id, name: names.className(id) ?? "" }))}
          onApply={sameAs}
          onClose={() => setSheet(null)}
        />
      ) : null}

      <ChoiceSheet
        visible={sheet === "addClass"}
        title={copy.exams.setup.classSheetTitle}
        options={classOptions.map((row) => ({ id: row.id, label: row.name }))}
        currentId=""
        onSelect={(id) => void addClass(id)}
        onDismiss={() => setSheet(null)}
        testIDPrefix="exam-setup-add"
      />

      <ChoiceSheet
        visible={sheet === "addPaper"}
        title={copy.exams.setup.addPaperSubjectTitle}
        options={addPaperOptions}
        currentId=""
        onSelect={(subjectId) => {
          if (activeId) setRows(activeId, [...rowsOf(activeId), blankRow(subjectId, null)]);
          setSheet(null);
        }}
        onDismiss={() => setSheet(null)}
        testIDPrefix="exam-setup-add-paper"
      />

      {removingPaper ? (
        <ConfirmSheet
          title={copy.exams.setup.removePaperTitle(names.subjectName(removingPaper.subjectId) ?? "", null)}
          body={copy.exams.setup.removePaperBody}
          confirmLabel={copy.exams.setup.removeConfirm}
          keepLabel={copy.exams.setup.removeKeep}
          tone="destructive"
          submitting={false}
          error={null}
          onConfirm={() => removeSubject(removingPaper.classId, removingPaper.subjectId)}
          onClose={() => setRemovingPaper(null)}
          testIDPrefix="exam-setup-remove-paper"
        />
      ) : null}

      {removingClass ? (
        <ConfirmSheet
          title={copy.exams.setup.removeClassTitle(names.className(removingClass) ?? "")}
          body={copy.exams.setup.removeClassBody}
          confirmLabel={copy.exams.setup.removeConfirm}
          keepLabel={copy.exams.setup.removeKeep}
          tone="destructive"
          submitting={false}
          error={null}
          onConfirm={() => removeClass(removingClass)}
          onClose={() => setRemovingClass(null)}
          testIDPrefix="exam-setup-remove"
        />
      ) : null}
    </View>,
    footer,
  );
}

function Tool({ label, icon, onPress, testID }: { label: string; icon: "rubric" | "copySession" | "calendar"; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.tool, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <AppIcon name={icon} size={15} color={pal.act.fg} />
      <ThemedText variant="caption" color={colors.ink} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  embedded: {
    gap: spacing.md,
  },
  body: {
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },
  grow: {
    flex: 1,
  },
  cta: {
    alignSelf: "stretch",
  },
  footerRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  backBtn: {
    minWidth: 96,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  rule: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: {
    opacity: 0.7,
  },
  tools: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  tool: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  fillCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
  },
  fillIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: pal.date.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  fillBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
  },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 50,
  },
  removeClass: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: radius.sm,
  },
});
