"use client";

import { useMemo } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

export type RosterEntry = { studentId: string; name: string; roll: string | null; enrolledOn: string | null; leftOn: string | null };

type Pair = {
  enrollment: { sectionId: string | null; rollNumber: string | null; enrollmentStatus?: string; leftOn?: string | null; enrollmentDate?: string | null };
  student: { id: string; firstName: string; middleName: string | null; lastName: string | null };
};

/** Same rule as the phone's roster: whoever was on the roll that day. */
function onRollOn(e: Pair["enrollment"], date: string): boolean {
  const status = e.enrollmentStatus;
  if (status === "studying" || status === "completed" || status === undefined) return true;
  return Boolean(e.leftOn && e.leftOn > date);
}

/**
 * A section's students in roll order, from `enrollment.list` — the read the
 * phone's marking uses, so the two never disagree about who is on the roll.
 * Students who left stay on the days before they did; omit `date` to get
 * everyone who was in the section this session (the month's register).
 */
export function useSectionRoster(sectionId: string, date?: string) {
  const { scopeArgs, activeSession } = useActiveContext();
  const query = trpc.enrollment.list.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "", sectionId, includeLeft: true },
    { enabled: Boolean(activeSession?.id && sectionId), staleTime: 60_000 },
  );
  const roster = useMemo(() => entries((query.data ?? []) as unknown as Pair[], sectionId, date), [query.data, sectionId, date]);
  return { roster, query };
}

/**
 * The names for MARKING one day. Someone named for a day marks a section they
 * can't otherwise open, so this asks for that day's names and nothing more
 * (ADR-105).
 */
export function useMarkingRoster(sectionId: string, date: string) {
  const { scopeArgs } = useActiveContext();
  const query = trpc.attendance.roster.useQuery({ ...scopeArgs(), sectionId, date }, { enabled: Boolean(sectionId), staleTime: 60_000 });
  const roster = useMemo(() => entries(query.data ?? [], sectionId, date), [query.data, sectionId, date]);
  return { roster, query };
}

function entries(rows: readonly Pair[], sectionId: string, date: string | undefined): RosterEntry[] {
    return rows
      .filter((p) => p.enrollment.sectionId === sectionId && (date === undefined || onRollOn(p.enrollment, date)))
      .map((p) => ({
        studentId: p.student.id,
        name: [p.student.firstName, p.student.middleName, p.student.lastName].filter(Boolean).join(" "),
        roll: p.enrollment.rollNumber,
        enrolledOn: p.enrollment.enrollmentDate ?? null,
        leftOn: p.enrollment.leftOn ?? null,
      }))
      .sort((a, b) => {
        if (a.roll === null && b.roll === null) return a.name.localeCompare(b.name);
        if (a.roll === null) return 1;
        if (b.roll === null) return -1;
        return a.roll.localeCompare(b.roll, undefined, { numeric: true });
      });
}
