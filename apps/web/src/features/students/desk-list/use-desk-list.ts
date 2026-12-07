"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { useClasses } from "@/features/classes/use-classes";
import { useSections } from "@/features/sections/use-sections";
import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

import { firstOfThisMonth } from "./format";
import type { DeskFilters, DeskView, RosterRow } from "./types";

/**
 * THE DESK LIST'S STATE AND READS.
 *
 * One page of `student.roster` at a time (100 rows, the contract's cap), driven
 * by the view tab, the class and section pickers, the search box and the
 * Filters panel. Every change goes back to the first page. The tab counts come
 * from `student.rosterSummary`; the section counts from `student.photoCoverage`
 * (its per-section `total` is the section's strength).
 *
 * Figures the caller may not read (attendance, dues) come back null from the
 * server; `can` says so ahead of time from the permission hints, so the columns
 * and the dues tab are simply not drawn.
 */

export const PAGE_SIZE = 100;
const SEARCH_DEBOUNCE_MS = 250;
const THIRTY_SECONDS = 30 * 1000;

function laterDate(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

export function useDeskList() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const academicYearId = activeSession?.id ?? "";

  const can = {
    attendance: has("attendance:read"),
    dues: has("fee_report:read"),
  };

  const [view, setViewState] = useState<DeskView>("all");
  const [classId, setClassIdState] = useState<string | null>(null);
  const [sectionId, setSectionIdState] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [filters, setFiltersState] = useState<DeskFilters>({});
  const [page, setPage] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const setView = (next: DeskView) => {
    setViewState(next);
    setPage(0);
  };
  const setClassId = (next: string | null) => {
    if (next !== classId) setSectionIdState(null);
    setClassIdState(next);
    setPage(0);
  };
  const setSectionId = (next: string | null) => {
    setSectionIdState(next);
    setPage(0);
  };
  const setFilters = (next: DeskFilters) => {
    setFiltersState(next);
    setPage(0);
  };
  const clearEverything = () => {
    setSearch("");
    setQ("");
    setClassIdState(null);
    setSectionIdState(null);
    setFiltersState({});
    setPage(0);
  };

  const classes = useClasses();
  const sections = useSections();
  const summary = trpc.student.rosterSummary.useQuery(
    { ...scopeArgs(), academicYearId },
    { enabled: Boolean(academicYearId), staleTime: THIRTY_SECONDS },
  );
  const coverage = trpc.student.photoCoverage.useQuery(
    { ...scopeArgs(), academicYearId },
    { enabled: Boolean(academicYearId), staleTime: THIRTY_SECONDS },
  );

  const monthStart = firstOfThisMonth();
  const admittedFrom = laterDate(
    view === "new" ? monthStart : undefined,
    filters.admitted?.kind === "thisSession" ? activeSession?.startDate : undefined,
  );

  const rosterInput = {
    ...scopeArgs(),
    academicYearId,
    view:
      view === "left"
        ? ("left" as const)
        : view === "notPlaced"
          ? ("notPlaced" as const)
          : ("current" as const),
    sort: "class" as const,
    limit: PAGE_SIZE,
    cursor: page * PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(classId ? { classId } : {}),
    ...(sectionId ? { sectionId } : {}),
    ...(filters.gender ? { gender: filters.gender } : {}),
    ...(filters.attendanceBelow && can.attendance
      ? { attendanceBelow: filters.attendanceBelow }
      : {}),
    ...(filters.admitted?.kind === "year" ? { admissionYear: filters.admitted.year } : {}),
    ...(admittedFrom ? { admittedFrom } : {}),
    ...(view === "dues" ? { hasDues: true } : {}),
    ...(view === "nophoto" ? { noPhoto: true } : {}),
  };

  const roster = trpc.student.roster.useQuery(rosterInput, {
    enabled: Boolean(academicYearId),
    staleTime: THIRTY_SECONDS,
    placeholderData: keepPreviousData,
  });

  /**
   * The server sorts by class, section and roll. With dues is the one list read
   * by who owes most, and the roster has no amount sort, so the loaded page is
   * ordered here (largest first). Across pages the order is per page.
   */
  const rows: RosterRow[] = useMemo(() => {
    const loaded = roster.data?.rows ?? [];
    if (view !== "dues") return loaded;
    const amount = (row: RosterRow) => Number(row.dues?.amount ?? "0");
    return [...loaded].sort((a, b) => amount(b) - amount(a));
  }, [roster.data, view]);

  const activeFilterCount =
    (filters.gender ? 1 : 0) + (filters.attendanceBelow ? 1 : 0) + (filters.admitted ? 1 : 0);
  const narrowed = Boolean(q) || Boolean(classId) || activeFilterCount > 0;

  return {
    can,
    academicYearId,
    activeSession,
    view,
    setView,
    classId,
    setClassId,
    sectionId,
    setSectionId,
    search,
    setSearch,
    q,
    filters,
    setFilters,
    activeFilterCount,
    narrowed,
    clearEverything,
    page,
    setPage,
    classes,
    sections,
    summary,
    coverage,
    roster,
    rows,
    hasNext: roster.data?.nextCursor != null,
    monthStart,
  };
}

export type DeskList = ReturnType<typeof useDeskList>;
