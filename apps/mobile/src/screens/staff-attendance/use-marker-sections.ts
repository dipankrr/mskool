import { useMemo } from "react";

import { useActiveContext } from "../../hooks/use-active-context";
import { trpc } from "../../lib/trpc";

/**
 * Who marks each section on a date, as this person sees it (ADR-105): what
 * they may mark, what they may only look at, who marks the rest, and what they
 * have asked for. The server's save asks the same question, so the screen
 * never offers a mark that would be refused.
 */
export function useMarkerSections(date: string) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const query = trpc.attendance.markers.sections.useQuery(
    {
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      academicYearId: academicYear?.id ?? "",
      date,
    },
    {
      enabled: Boolean(organizationId && schoolId && academicYear),
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Another day keeps the last answer on screen until its own arrives.
      placeholderData: (old) => old,
    },
  );
  const byId = useMemo(
    () => new Map((query.data?.sections ?? []).map((row) => [row.sectionId, row])),
    [query.data],
  );
  return { query, data: query.data, byId };
}

export type MarkerSectionRow = NonNullable<ReturnType<typeof useMarkerSections>["data"]>["sections"][number];

/** Everything that shows who may mark, after any change to it. */
export function useMarkersChanged() {
  const utils = trpc.useUtils();
  return () => Promise.all([utils.attendance.markers.invalidate(), utils.home.attendanceToday.invalidate()]);
}
