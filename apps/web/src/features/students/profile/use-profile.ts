"use client";

import type { inferRouterOutputs } from "@trpc/server";
// Type-only: nothing server-side reaches the bundle.
import type { AppRouter } from "@repo/trpc";

import { soFar } from "@/features/attendance/so-far";
import { useActiveContext } from "@/features/session/active-context";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { shiftIsoDays } from "../desk-list/format";

type Outputs = inferRouterOutputs<AppRouter>;
export type StudentRecord = Outputs["student"]["byId"];
export type EnrollmentRow = Outputs["enrollment"]["list"][number]["enrollment"];
export type FeeSummary = Outputs["fees"]["dashboard"]["student"];
export type LatestResult = NonNullable<Outputs["exam"]["resultsV2"]["studentLatest"]>;
export type RecentHomework = Outputs["homework"]["studentRecent"];
export type SummaryRow = Outputs["attendance"]["summary"][number];
export type Guardian = Outputs["guardian"]["list"][number];
export type PortalLink = Outputs["portalAccess"]["status"][number];

/**
 * The profile's reads, each behind the permission it needs and each failing on
 * its own: a missing fee permission hides the fee blocks, never the page. The
 * same server reads the phone profile uses; nothing here is new on the server.
 */

const MINUTE = 60 * 1000;

export type Block<T> =
  | { state: "hidden" }
  | { state: "loading" }
  | { state: "error"; retry: () => void }
  | { state: "ready"; data: T };

function block<T>(
  allowed: boolean,
  query: { isPending: boolean; isError: boolean; data: T | undefined; refetch: () => unknown },
): Block<T> {
  if (!allowed) return { state: "hidden" };
  if (query.isError) return { state: "error", retry: () => void query.refetch() };
  if (query.isPending || query.data === undefined) return { state: "loading" };
  return { state: "ready", data: query.data };
}

export const LEFT_STATUSES = ["transferred_out", "withdrawn", "expelled"] as const;

export function useProfile(studentId: string) {
  const { scopeArgs, organizationId, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const yearArgs = { ...scopeArgs(), academicYearId: yearId, studentId };

  const can = {
    enrollment: has("enrollment:read"),
    fees: has("fee_report:read"),
    attendance: has("attendance:read"),
    results: has("exam:read"),
    homework: has("homework:read"),
    portal: has("portal_access:activate"),
  };

  const student = trpc.student.byId.useQuery(
    { ...scopeArgs(), id: studentId },
    { enabled: Boolean(studentId), staleTime: MINUTE, retry: false },
  );
  const photo = trpc.student.photo.useQuery(
    { organizationId, id: studentId },
    { enabled: Boolean(studentId), staleTime: MINUTE, retry: false },
  );
  // The year's enrollments, kept with those who left; the student's row is picked out.
  const enrollments = trpc.enrollment.list.useQuery(
    { ...scopeArgs(), academicYearId: yearId, includeLeft: true },
    { enabled: Boolean(yearId) && can.enrollment, staleTime: MINUTE },
  );
  const enrollment: EnrollmentRow | null =
    enrollments.data?.find((pair) => pair.student.id === studentId)?.enrollment ?? null;
  const sectionId = enrollment?.sectionId ?? null;

  const classes = trpc.academic.class.list.useQuery(scopeArgs(), { staleTime: 5 * MINUTE });
  const sections = trpc.academic.section.list.useQuery(
    { ...scopeArgs(), academicYearId: yearId },
    { enabled: Boolean(yearId), staleTime: 5 * MINUTE },
  );

  const today = todayIso();
  const fromDate = shiftIsoDays(today, -29);
  const history = trpc.attendance.statusHistory.useQuery(
    { ...scopeArgs(), sectionId: sectionId ?? "", fromDate, toDate: today },
    { enabled: can.attendance && Boolean(sectionId), staleTime: MINUTE },
  );
  const summary = trpc.attendance.summary.useQuery(yearArgs, {
    enabled: can.attendance && Boolean(yearId),
    staleTime: MINUTE,
  });
  const fees = trpc.fees.dashboard.student.useQuery(yearArgs, {
    enabled: can.fees && Boolean(yearId),
    staleTime: MINUTE,
    retry: false,
  });
  const result = trpc.exam.resultsV2.studentLatest.useQuery(yearArgs, {
    enabled: can.results && Boolean(yearId),
    staleTime: 5 * MINUTE,
  });
  const homework = trpc.homework.studentRecent.useQuery(yearArgs, {
    enabled: can.homework && Boolean(yearId),
    staleTime: MINUTE,
  });
  const guardians = trpc.guardian.list.useQuery(
    { ...scopeArgs(), id: studentId },
    { enabled: Boolean(studentId), staleTime: MINUTE },
  );
  const portal = trpc.portalAccess.status.useQuery(
    { ...scopeArgs(), studentId },
    { enabled: can.portal && Boolean(studentId), staleTime: MINUTE },
  );

  const days = (() => {
    const mine = new Map<string, string>();
    for (const r of history.data ?? []) if (r.studentId === studentId) mine.set(r.date, r.status);
    return Array.from({ length: 30 }, (_, i) => {
      const date = shiftIsoDays(fromDate, i);
      return { date, status: mine.get(date) ?? "none" };
    });
  })();

  const summaryRows = (summary.data ?? []).map(soFar);
  const months = summaryRows
    .filter((r) => r.periodType === "monthly" && r.month != null && r.year != null)
    .sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || (a.month ?? 0) - (b.month ?? 0));
  const session =
    summaryRows.find((r) => r.periodType === "annual") ??
    [...summaryRows.filter((r) => r.periodType === "term")].sort((a, b) => b.workingDays - a.workingDays)[0] ??
    null;

  const attendance = block(can.attendance && Boolean(yearId), {
    isPending: summary.isPending || (Boolean(sectionId) && history.isPending),
    isError: summary.isError || history.isError,
    data: summary.data && (history.data || !sectionId) ? { days, months, session, hasSection: Boolean(sectionId) } : undefined,
    refetch: () => {
      void summary.refetch();
      void history.refetch();
    },
  });

  const className = classes.data?.find((c) => c.id === enrollment?.classId)?.name ?? null;
  const sectionName = sections.data?.find((s) => s.id === sectionId)?.name ?? null;

  return {
    can,
    yearId,
    student,
    photo: photo.data?.photo ?? null,
    enrollment,
    enrollmentLoading: can.enrollment && Boolean(yearId) && enrollments.isPending,
    className,
    sectionName,
    classes: classes.data ?? [],
    sections: sections.data ?? [],
    todayStatus: days[days.length - 1]?.status ?? "none",
    attendance,
    fees: block(can.fees && Boolean(yearId), fees),
    result: block(can.results && Boolean(yearId), result),
    homework: block(can.homework && Boolean(yearId), homework),
    guardians: block(true, guardians),
    portal: block(can.portal, portal),
  };
}

export type ProfileData = ReturnType<typeof useProfile>;
