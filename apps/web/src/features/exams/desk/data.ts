"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { useMemo } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

type Out = inferRouterOutputs<AppRouter>;
export type ExamRow = Out["exam"]["exam"]["list"][number];
export type ExamDetail = NonNullable<Out["exam"]["exam"]["byId"]>;
export type Paper = ExamDetail["schedules"][number];
export type PaperPart = Paper["components"][number];
export type ProgressRow = NonNullable<Out["exam"]["exam"]["progress"]>["rows"][number];
export type TermRow = Out["academic"]["term"]["list"][number];
export type ClassRow = Out["academic"]["class"]["list"][number];
export type SectionRow = Out["academic"]["section"]["list"][number];
export type SubjectRow = Out["subject"]["list"][number];
export type MappingRow = Out["assignment"]["subjectMapping"]["listYear"][number];
export type SubjectTypeRow = Out["exam"]["subjectTypes"]["list"][number];
export type ScaleRow = Out["exam"]["gradingScales"]["list"][number];
export type PassRule = Out["exam"]["resultsV2"]["passRules"]["list"][number];
export type ClassResult = Out["exam"]["resultsV2"]["class"];
export type ResultStudent = ClassResult["students"][number];
export type EntryGrid = NonNullable<Out["exam"]["marks"]["entry"]>;

const MIN = 60_000;

/** The org + branch every exam call carries, the session, and the permission check. */
export function useExamBase() {
  const { scopeArgs, activeSession, has, schoolId, organizationId } = useActiveContext();
  const base = scopeArgs();
  const yearId = activeSession?.id ?? "";
  return { base, yearId, has, schoolId, organizationId, session: activeSession, ready: Boolean(schoolId) };
}

export function useExamList() {
  const { base, yearId, has, ready } = useExamBase();
  return trpc.exam.exam.list.useQuery({ ...base, academicYearId: yearId || undefined }, { enabled: ready && Boolean(yearId) && has("exam:read"), staleTime: 15_000 });
}

/**
 * One exam. Term-grade entries (ADR-079) ride along as hidden papers with no
 * date; they are split off so the date sheet never shows them, but marks entry
 * and progress still do.
 */
export function useExam(examId: string) {
  const { base, has, ready } = useExamBase();
  const q = trpc.exam.exam.byId.useQuery({ ...base, id: examId }, { enabled: ready && Boolean(examId) && has("exam:read"), staleTime: 10_000 });
  const split = useMemo(() => {
    const rows = q.data?.schedules ?? [];
    return { papers: rows.filter((r) => !r.isTermGrade), termGrades: rows.filter((r) => r.isTermGrade) };
  }, [q.data]);
  return { ...q, exam: q.data?.exam ?? null, termName: q.data?.termName ?? null, ...split };
}

export function useProgress(examId: string, enabled = true) {
  const { base, has, ready } = useExamBase();
  return trpc.exam.exam.progress.useQuery({ ...base, id: examId }, { enabled: enabled && ready && Boolean(examId) && has("exam:read"), staleTime: 10_000 });
}

export function useTerms() {
  const { base, yearId, ready } = useExamBase();
  const q = trpc.academic.term.list.useQuery({ ...base, academicYearId: yearId }, { enabled: ready && Boolean(yearId), staleTime: MIN });
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber), [q.data]);
  return { ...q, rows };
}

/** Class, section and subject names, and class order, in one place. */
export function useNames() {
  const { base, yearId, has, ready } = useExamBase();
  const classes = trpc.academic.class.list.useQuery(base, { enabled: ready && has("class:read"), staleTime: MIN });
  const sections = trpc.academic.section.list.useQuery({ ...base, academicYearId: yearId }, { enabled: ready && Boolean(yearId) && has("section:read"), staleTime: MIN });
  const subjects = trpc.subject.list.useQuery(base, { enabled: ready && has("subject:read"), staleTime: MIN });
  return useMemo(() => {
    const classById = new Map((classes.data ?? []).map((c) => [c.id, c]));
    const sectionById = new Map((sections.data ?? []).map((s) => [s.id, s]));
    const subjectById = new Map((subjects.data ?? []).map((s) => [s.id, s]));
    const sectionsOf = new Map<string, SectionRow[]>();
    for (const s of sections.data ?? []) {
      if (s.status !== "active") continue;
      const list = sectionsOf.get(s.classId) ?? [];
      list.push(s);
      sectionsOf.set(s.classId, list);
    }
    for (const list of sectionsOf.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const classOrder = (id: string) => classById.get(id)?.numericOrder ?? 999;
    return {
      loading: classes.isLoading || subjects.isLoading,
      classes: [...(classes.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder || a.name.localeCompare(b.name)),
      className: (id: string) => classById.get(id)?.name ?? "",
      sectionName: (id: string | null) => (id ? (sectionById.get(id)?.name ?? "") : ""),
      subjectName: (id: string) => subjectById.get(id)?.name ?? "",
      sectionsOf: (classId: string) => sectionsOf.get(classId) ?? [],
      classOrder,
      byClassOrder: (a: string, b: string) => classOrder(a) - classOrder(b) || (classById.get(a)?.name ?? "").localeCompare(classById.get(b)?.name ?? ""),
    };
  }, [classes.data, classes.isLoading, sections.data, subjects.data, subjects.isLoading]);
}
export type Names = ReturnType<typeof useNames>;

export function useYearMappings() {
  const { base, yearId, has, ready } = useExamBase();
  const q = trpc.assignment.subjectMapping.listYear.useQuery({ ...base, academicYearId: yearId }, { enabled: ready && Boolean(yearId) && has("subject:read"), staleTime: MIN });
  const byClass = useMemo(() => {
    const map = new Map<string, MappingRow[]>();
    for (const m of q.data ?? []) {
      const list = map.get(m.classId) ?? [];
      list.push(m);
      map.set(m.classId, list);
    }
    return map;
  }, [q.data]);
  return { ...q, byClass };
}

export function useSubjectTypes() {
  const { base, has, ready } = useExamBase();
  const q = trpc.exam.subjectTypes.list.useQuery(base, { enabled: ready && has("exam:read"), staleTime: MIN });
  const byId = useMemo(() => new Map((q.data ?? []).map((t) => [t.id, t])), [q.data]);
  return { ...q, byId };
}

export function useScales() {
  const { base, has, ready } = useExamBase();
  return trpc.exam.gradingScales.list.useQuery(base, { enabled: ready && has("exam:read"), staleTime: MIN });
}

export function usePassRules() {
  const { base, has, ready } = useExamBase();
  // The input is an empty object merged with the scope; its index signature rejects the alias (the phone casts the same way).
  return trpc.exam.resultsV2.passRules.list.useQuery(base as never, { enabled: ready && has("exam:read"), staleTime: MIN });
}

export function useYearDefaults() {
  const { base, yearId, has, ready } = useExamBase();
  return trpc.exam.resultsV2.defaults.useQuery({ ...base, academicYearId: yearId }, { enabled: ready && Boolean(yearId) && has("exam:read"), staleTime: MIN });
}

/**
 * The subjects of a class that sit a paper: the type counts and is entered in
 * papers. Term-grade and once-a-term subjects ride the "term grades" toggle.
 */
export function paperSubjectIds(mappings: readonly MappingRow[], typeById: ReadonlyMap<string, SubjectTypeRow>): string[] {
  return mappings
    .filter((m) => {
      const type = m.subjectTypeId ? typeById.get(m.subjectTypeId) : undefined;
      if (!type) return true;
      return type.assessmentMode === "exam";
    })
    .map((m) => m.subjectId);
}

/** The exam's classes, in class order, from its papers. */
export function classesOf(papers: readonly { classId: string }[], names: Names): string[] {
  return [...new Set(papers.map((p) => p.classId))].sort(names.byClassOrder);
}

/** The one rule a school set before named rules; results read it until the school picks a named one. */
export function useOlderRule() {
  const { base, yearId, has, ready } = useExamBase();
  const list = trpc.exam.passCriteria.list.useQuery({ ...base, academicYearId: yearId }, { enabled: ready && Boolean(yearId) && has("exam:read"), staleTime: MIN });
  return (list.data ?? []).find((r) => r.classId === null) ?? null;
}
