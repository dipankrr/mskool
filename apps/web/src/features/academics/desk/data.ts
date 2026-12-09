"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { useMemo } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

import { academicsCopy } from "./copy";

type Out = inferRouterOutputs<AppRouter>;
export type ClassRow = Out["academic"]["class"]["list"][number];
export type SectionRow = Out["academic"]["section"]["list"][number];
export type SubjectRow = Out["subject"]["list"][number];
export type MappingRow = Out["assignment"]["subjectMapping"]["listYear"][number];
export type SubjectType = Out["exam"]["subjectTypes"]["list"][number];
export type Overview = Out["assignment"]["overview"];
export type OverviewSection = Overview["sections"][number];
export type TeacherRef = NonNullable<OverviewSection["classTeacher"]>;
export type DirectoryRow = Out["assignment"]["teacherDirectory"][number];
export type TermRow = Out["academic"]["term"]["list"][number];
export type Strength = { students: number; boys: number; girls: number };

const MIN = 60_000;

export type Stage = keyof typeof academicsCopy.stages;
export const STAGE_ORDER: readonly Stage[] = ["pre", "primary", "middle", "secondary", "senior"];

/** Pre-primary sits below 1 (Nursery −3 … UKG −1); then 1–5, 6–8, 9–10, 11+. */
export function stageOf(order: number): Stage {
  if (order < 1) return "pre";
  if (order <= 5) return "primary";
  if (order <= 8) return "middle";
  if (order <= 10) return "secondary";
  return "senior";
}

/** The type a new class subject starts on: the school default, else the only one. */
export function startingType(types: readonly SubjectType[]): string | null {
  return types.find((t) => t.isDefault)?.id ?? (types.length === 1 ? types[0]!.id : null);
}

/**
 * Everything the Classes & subjects desk reads, each behind its own
 * permission and cached for a minute. Pages take only what they need: a query
 * that a page never reads stays disabled because nobody calls the hook part.
 */
export function useAcademicsBase() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const orgArgs = scopeArgs();
  const yearArgs = { ...orgArgs, academicYearId: yearId };
  return { orgArgs, yearArgs, yearId, has, session: activeSession };
}

export function useClassList() {
  const { orgArgs, has } = useAcademicsBase();
  const q = trpc.academic.class.list.useQuery(orgArgs, { enabled: has("class:read"), staleTime: MIN });
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => a.numericOrder - b.numericOrder || a.name.localeCompare(b.name)), [q.data]);
  return { ...q, rows };
}

export function useSectionList() {
  const { yearArgs, yearId, has } = useAcademicsBase();
  const q = trpc.academic.section.list.useQuery(yearArgs, { enabled: Boolean(yearId) && has("section:read"), staleTime: MIN });
  const byClass = useMemo(() => {
    const map = new Map<string, SectionRow[]>();
    for (const s of q.data ?? []) {
      if (s.status !== "active") continue;
      const list = map.get(s.classId) ?? [];
      list.push(s);
      map.set(s.classId, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return map;
  }, [q.data]);
  return { ...q, byClass };
}

export function useStrength() {
  const { yearArgs, yearId, has } = useAcademicsBase();
  const q = trpc.academic.section.strength.useQuery(yearArgs, { enabled: Boolean(yearId) && has("section:read"), staleTime: MIN });
  const bySection = useMemo(() => new Map((q.data ?? []).map((r) => [r.sectionId, r as Strength])), [q.data]);
  return { ...q, bySection };
}

export function sumStrength(list: readonly (Strength | undefined)[]): Strength {
  return list.reduce<Strength>(
    (a, s) => (s ? { students: a.students + s.students, boys: a.boys + s.boys, girls: a.girls + s.girls } : a),
    { students: 0, boys: 0, girls: 0 },
  );
}

export function useSubjectList() {
  const { orgArgs, has } = useAcademicsBase();
  const q = trpc.subject.list.useQuery(orgArgs, { enabled: has("subject:read"), staleTime: MIN });
  const rows = useMemo(() => [...(q.data ?? [])].filter((s) => s.isActive).sort((a, b) => a.name.localeCompare(b.name)), [q.data]);
  const byId = useMemo(() => new Map(rows.map((s) => [s.id, s])), [rows]);
  return { ...q, rows, byId };
}

export function useYearMappings() {
  const { yearArgs, yearId, has } = useAcademicsBase();
  const q = trpc.assignment.subjectMapping.listYear.useQuery(yearArgs, { enabled: Boolean(yearId) && has("subject:read"), staleTime: MIN });
  const byClass = useMemo(() => {
    const map = new Map<string, MappingRow[]>();
    for (const m of q.data ?? []) {
      const list = map.get(m.classId) ?? [];
      list.push(m);
      map.set(m.classId, list);
    }
    return map;
  }, [q.data]);
  const byPair = useMemo(() => new Map((q.data ?? []).map((m) => [`${m.subjectId}:${m.classId}`, m])), [q.data]);
  return { ...q, byClass, byPair };
}

export function useSubjectTypes() {
  const { orgArgs, has } = useAcademicsBase();
  const q = trpc.exam.subjectTypes.list.useQuery(orgArgs, { enabled: has("exam:read"), staleTime: 5 * MIN });
  const rows = useMemo(() => (q.data ?? []).filter((t) => t.isActive).sort((a, b) => a.sequence - b.sequence || a.name.localeCompare(b.name)), [q.data]);
  const byId = useMemo(() => new Map(rows.map((t) => [t.id, t])), [rows]);
  return { ...q, rows, byId };
}

export function useTeachingOverview() {
  const { yearArgs, yearId, has } = useAcademicsBase();
  // The overview is the slow read. It waits for the section list so the batch
  // link sends it on its own, and the rest of the page doesn't wait for it.
  const sections = useSectionList();
  const sectionsIn = !has("section:read") || sections.isFetched;
  const q = trpc.assignment.overview.useQuery(yearArgs, {
    enabled: Boolean(yearId) && Boolean(yearArgs.schoolId) && has("teacher_assignment:read") && sectionsIn,
    staleTime: MIN,
    retry: false,
  });
  const bySection = useMemo(() => new Map((q.data?.sections ?? []).map((s) => [s.sectionId, s])), [q.data]);
  return { ...q, bySection };
}

export function useTerms() {
  const { yearArgs, yearId, has } = useAcademicsBase();
  const q = trpc.academic.term.list.useQuery(yearArgs, { enabled: Boolean(yearId) && has("academic_year:read"), staleTime: MIN });
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber || a.startDate.localeCompare(b.startDate)), [q.data]);
  return { ...q, rows };
}

/**
 * Writes the year's mapping list straight into the cache, so a grid click
 * shows at once; the full refresh follows in the background.
 */
export function useMappingCache() {
  const utils = trpc.useUtils();
  const { yearArgs } = useAcademicsBase();
  const refresh = useRefreshAcademics();
  const set = (fn: (rows: MappingRow[]) => MappingRow[]) => utils.assignment.subjectMapping.listYear.setData(yearArgs, (old) => fn(old ?? []));
  return {
    add: (row: MappingRow) => {
      set((rows) => [...rows.filter((r) => r.id !== row.id), row]);
      void refresh();
    },
    replace: (row: MappingRow) => {
      set((rows) => rows.map((r) => (r.id === row.id ? row : r)));
      void utils.assignment.subjectMapping.listYear.invalidate();
    },
    drop: (id: string) => {
      set((rows) => rows.filter((r) => r.id !== id));
      void refresh();
    },
  };
}

/** Invalidates every read the desk shows, after any write. */
export function useRefreshAcademics() {
  const utils = trpc.useUtils();
  return async () => {
    // The teaching overview is the slow read. It refreshes in the background, and
    // only after the rest: started in the same tick, the batch link would send it
    // in one request with the class list and the dialog would wait for it.
    await Promise.all([
      utils.academic.class.invalidate(),
      utils.academic.section.invalidate(),
      utils.subject.list.invalidate(),
      utils.assignment.subjectMapping.invalidate(),
      utils.assignment.teacherAssignment.invalidate(),
      utils.academic.term.invalidate(),
    ]);
    void utils.assignment.overview.invalidate();
    void utils.assignment.teacherDirectory.invalidate();
  };
}

/**
 * Setup gaps across the desk; each count is null until its read is allowed and
 * in. A gap counts only for someone who can fix it: a teacher reading the desk
 * gets no amber strip or sidebar badge about other people's work.
 */
export function useSetupHealth() {
  const classes = useClassList();
  const sections = useSectionList();
  const mappings = useYearMappings();
  const overview = useTeachingOverview();
  const terms = useTerms();
  const { yearId, has } = useAcademicsBase();
  const canSections = has("section:create");
  const canSubjects = has("subject:create");
  const canTeachers = has("teacher_assignment:create");
  const noSections = canSections && classes.data && sections.data ? classes.rows.filter((c) => !sections.byClass.has(c.id)) : null;
  const noSubjects = canSubjects && classes.data && mappings.data ? classes.rows.filter((c) => !mappings.byClass.has(c.id)) : null;
  const totals = canTeachers ? (overview.data?.totals ?? null) : null;
  return {
    noSections,
    noSubjects,
    noClassTeacher: totals && overview.data?.classTeachersEnabled ? totals.noClassTeacher : null,
    noTeacher: totals ? totals.noTeacher : null,
    noTerms: has("academic_year:create") && yearId && terms.data ? terms.rows.length === 0 : null,
  };
}
