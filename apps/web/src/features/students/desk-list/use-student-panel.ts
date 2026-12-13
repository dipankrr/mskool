"use client";

import { soFar } from "@/features/attendance/so-far";
import { useActiveContext } from "@/features/session/active-context";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { shiftIsoDays } from "./format";
import type { AttendanceSummaryRow, RosterRow } from "./types";

/**
 * The side panel's reads, each behind the permission it needs, all keyed on the
 * one student. The same per-student reads the phone profile uses:
 *
 * - fees: `fees.dashboard.student` (fee_report:read)
 * - last 30 days: `attendance.statusHistory` for the student's section, picked
 *   out by student (attendance:read; the server caps a range at 45 days)
 * - this session by month: `attendance.summary` for the student
 * - latest result: `exam.resultsV2.studentLatest` (exam:read)
 * - details: `student.byId` (student:read, which the list already needs)
 */

const MINUTE = 60 * 1000;

export type PanelBlock<T> =
  | { state: "hidden" }
  | { state: "loading" }
  | { state: "error"; retry: () => void }
  | { state: "ready"; data: T };

function block<T>(
  allowed: boolean,
  query: { isPending: boolean; isError: boolean; data: T | undefined; refetch: () => unknown },
): PanelBlock<T> {
  if (!allowed) return { state: "hidden" };
  if (query.isError) return { state: "error", retry: () => void query.refetch() };
  if (query.isPending || query.data === undefined) return { state: "loading" };
  return { state: "ready", data: query.data };
}

/** The annual row, else the longest term: the same pick the reports make. */
function pickSessionRow(rows: AttendanceSummaryRow[]): AttendanceSummaryRow | null {
  const annual = rows.find((r) => r.periodType === "annual");
  if (annual) return annual;
  const terms = rows.filter((r) => r.periodType === "term");
  return terms.sort((a, b) => b.workingDays - a.workingDays)[0] ?? null;
}

export function useStudentPanel(row: RosterRow | null) {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const academicYearId = activeSession?.id ?? "";
  const studentId = row?.id ?? "";
  const base = Boolean(row) && Boolean(academicYearId);

  const can = {
    fees: has("fee_report:read"),
    attendance: has("attendance:read"),
    results: has("exam:read"),
  };

  const today = todayIso();
  const fromDate = shiftIsoDays(today, -29);

  const fees = trpc.fees.dashboard.student.useQuery(
    { ...scopeArgs(), academicYearId, studentId },
    { enabled: base && can.fees, staleTime: MINUTE, retry: false },
  );
  const history = trpc.attendance.statusHistory.useQuery(
    { ...scopeArgs(), sectionId: row?.sectionId ?? "", fromDate, toDate: today },
    { enabled: base && can.attendance && Boolean(row?.sectionId), staleTime: MINUTE },
  );
  const summary = trpc.attendance.summary.useQuery(
    { ...scopeArgs(), academicYearId, studentId },
    { enabled: base && can.attendance, staleTime: MINUTE },
  );
  const result = trpc.exam.resultsV2.studentLatest.useQuery(
    { ...scopeArgs(), academicYearId, studentId },
    { enabled: base && can.results, staleTime: 5 * MINUTE },
  );
  const record = trpc.student.byId.useQuery(
    { ...scopeArgs(), id: studentId },
    { enabled: Boolean(row), staleTime: MINUTE, retry: false },
  );

  const days = (() => {
    const mine = new Map<string, string>();
    for (const r of history.data ?? []) {
      if (r.studentId === studentId) mine.set(r.date, r.status);
    }
    return Array.from({ length: 30 }, (_, i) => {
      const date = shiftIsoDays(fromDate, i);
      return { date, status: mine.get(date) ?? "none" };
    });
  })();

  const summaryRows = (summary.data ?? []).map(soFar);
  const months = summaryRows
    .filter((r) => r.periodType === "monthly" && r.month != null && r.year != null)
    .sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || (a.month ?? 0) - (b.month ?? 0));

  const attendance = block(can.attendance, {
    isPending: summary.isPending || (Boolean(row?.sectionId) && history.isPending),
    isError: summary.isError || history.isError,
    data:
      summary.data && (history.data || !row?.sectionId)
        ? { days, session: pickSessionRow(summaryRows), months, hasSection: Boolean(row?.sectionId) }
        : undefined,
    refetch: () => {
      void summary.refetch();
      void history.refetch();
    },
  });

  return {
    fees: block(can.fees, fees),
    attendance,
    result: block(can.results, result),
    record: block(true, record),
  };
}

export type StudentPanelData = ReturnType<typeof useStudentPanel>;
