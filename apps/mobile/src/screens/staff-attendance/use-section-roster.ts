import { useMemo } from "react";

import { useActiveContext } from "../../hooks/use-active-context";
import { trpc } from "../../lib/trpc";
import { buildRoster } from "./roster";

const OPEN = { limited: false, enabled: true };

/**
 * The one enrollments read behind both attendance panels: the section's
 * enrollment pairs, the roster in roll order, and the roster ids the marking
 * draft is keyed by. The query options are chunk 1's verbatim (60 s stale) so
 * the two panels share one cache entry when both are mounted.
 */
export function useSectionRoster(sectionId: string, date?: string, access: { limited: boolean; enabled: boolean } = OPEN) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const ready = Boolean(organizationId && academicYear);

  const listQuery = trpc.enrollment.list.useQuery(
    {
      schoolId: schoolId ?? "",
      organizationId: organizationId ?? "",
      academicYearId: academicYear?.id ?? "",
      sectionId,
      // Students who left still belong on the days before they did.
      includeLeft: true,
    },
    { enabled: ready && access.enabled && !access.limited, staleTime: 60_000 },
  );
  // Someone who marks the section for a day only gets that day's names (ADR-105).
  const dayQuery = trpc.attendance.roster.useQuery(
    { schoolId: schoolId ?? "", organizationId: organizationId ?? "", sectionId, date: date ?? "" },
    { enabled: ready && access.enabled && access.limited && Boolean(date), staleTime: 60_000 },
  );
  const query = access.limited ? dayQuery : listQuery;
  const rows = access.limited ? dayQuery.data : listQuery.data;

  const roster = useMemo(
    () => buildRoster(rows ?? [], sectionId, date),
    [rows, sectionId, date],
  );
  const rosterIds = useMemo(
    () => roster.map((entry) => entry.studentId),
    [roster],
  );

  return { roster, rosterIds, query, ready };
}
