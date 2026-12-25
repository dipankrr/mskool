import { weekdayOf } from "@repo/contracts/timetable";
import type { Board } from "@repo/contracts/timetable-board";
import { applyCovers, type Cover } from "@repo/contracts/timetable-cover";

import { trpc } from "../../lib/trpc";

type Ids = { organizationId: string; schoolId: string; academicYearId: string };

/** Who takes whose period between two dates (ADR-109). */
export function useCovers(ids: Ids, from: string, to: string, enabled = true) {
  return trpc.timetable.covers.useQuery({ ...ids, from, to }, { enabled: enabled && Boolean(ids.schoolId && ids.academicYearId), staleTime: 30_000, retry: false });
}

/** The timetable as it really is on one date: that day's covers laid over it. */
export function boardOn(board: Board, covers: readonly (Cover & { date: string })[], date: string): Board {
  const today = covers.filter((c) => c.date === date);
  if (!today.length) return board;
  const keys = [...board.doc.lessons.keys()];
  const lessons = applyCovers([...board.doc.lessons.values()], today, weekdayOf(date));
  return board.with({ setup: board.setup, lessons: new Map(lessons.map((l, i) => [keys[i]!, l])) });
}

/** After covers change, everything that shows a day reads it again. */
export function useCoverRefresh() {
  const utils = trpc.useUtils();
  return () =>
    Promise.all([
      utils.timetable.coverDay.invalidate(),
      utils.timetable.covers.invalidate(),
      utils.home.attendanceToday.invalidate(),
      utils.attendance.markers.invalidate(),
    ]);
}
