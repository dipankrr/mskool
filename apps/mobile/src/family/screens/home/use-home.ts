import { useMemo, useState } from "react";

import { useConnection } from "../../../lib/connection";
import { ALONE, trpc } from "../../../lib/trpc";
import { monthKeyOf, shiftMonth } from "../../lib/attendance";
import { addDays, isoOf } from "../../lib/home";
import { withReady } from "../../lib/homework";
import { useLocalTicks } from "../../lib/use-local-ticks";
import { useNow } from "../../lib/use-now";
import type { Paper } from "../exams/types";
import { useSeenResults } from "../exams/use-seen-results";
import { aheadFrom, examOn } from "./model";
import type { HomeData } from "./model";

const NO_PAPERS: readonly Paper[] = [];

/**
 * Everything Home reads. Apart from the timetable these are the same reads
 * the tabs use, so opening a tab from Home is instant. Homework is the only
 * one Home cannot do without; the rest leave their part out when they fail.
 */
export function useHome(studentId: string) {
  const enabled = studentId.length > 0;
  const now = useNow();
  const today = isoOf(now);
  const month = monthKeyOf(today);
  // The next school day can be in next month (the 30th, a Sunday, a holiday).
  const crossesMonth = monthKeyOf(addDays(today, 10)) !== month;

  const connected = useConnection() === "ok";
  const homework = trpc.portalHomework.list.useQuery({ studentId, filter: "all" }, { enabled });
  const session = trpc.portalAttendance.session.useQuery({ studentId }, { enabled });
  const following = trpc.portalAttendance.month.useQuery({ studentId, month: shiftMonth(month, 1) }, { enabled: enabled && crossesMonth, retry: false });
  const timetable = trpc.portalTimetable.days.useQuery({ studentId }, { enabled });
  const exams = trpc.portalExam.schedule.list.useQuery({ studentId }, { enabled });
  const results = trpc.portalExam.results.session.useQuery({ studentId }, { enabled });
  const fees = trpc.portalFees.summary.useQuery({ studentId }, { enabled, trpc: ALONE });
  const { seen, ready: seenReady } = useSeenResults(studentId);
  const { ticks, toggle } = useLocalTicks(studentId);
  const [pulled, setPulled] = useState(false);

  // Date sheets only for an exam on today or on the next school day.
  const nextDate = aheadFrom(session.data, following.data?.days ?? [], today).next?.date ?? null;
  const examToday = examOn(exams.data ?? [], today);
  const examNext = nextDate ? examOn(exams.data ?? [], nextDate) : null;
  const sheetA = trpc.portalExam.schedule.detail.useQuery({ studentId, examId: examToday?.id ?? "" }, { enabled: enabled && examToday !== null });
  const sheetB = trpc.portalExam.schedule.detail.useQuery({ studentId, examId: examNext?.id ?? "" }, { enabled: enabled && examNext !== null });

  const items = useMemo(() => withReady(homework.data ?? [], ticks), [homework.data, ticks]);
  const data = useMemo<HomeData>(
    () => ({
      now,
      items,
      session: session.data,
      nextMonth: following.data?.days ?? [],
      timetable: timetable.data,
      exams: exams.data ?? [],
      papers: new Map([
        ...(examToday ? [[examToday.id, sheetA.data?.papers ?? NO_PAPERS] as const] : []),
        ...(examNext ? [[examNext.id, sheetB.data?.papers ?? NO_PAPERS] as const] : []),
      ]),
      results: seenReady ? (results.data?.results ?? []) : [],
      seen,
      fees: fees.data,
      feesPending: fees.isPending,
    }),
    [now, items, session.data, following.data, timetable.data, exams.data, examToday, examNext, sheetA.data, sheetB.data, results.data, seenReady, seen, fees.data, fees.isPending],
  );

  const reads = [homework, session, timetable, exams, results, fees];
  return {
    data,
    tick: toggle,
    /** The top would change its mind if it were drawn before these. Fees, the slowest, only fill a tile. */
    ready:
      homework.data !== undefined &&
      !session.isPending &&
      !timetable.isPending &&
      !exams.isPending &&
      !results.isPending &&
      seenReady &&
      !(crossesMonth && following.isPending) &&
      !(examToday && sheetA.isPending) &&
      !(examNext && sheetB.isPending),
    failed: homework.isError && homework.data === undefined,
    error: homework.error,
    offline: !connected || reads.some((q) => q.isError && q.data !== undefined),
    /** Only after a pull: opening on the kept Home updates it quietly. */
    refreshing: pulled,
    refetch: () => {
      setPulled(true);
      const all = [...reads, ...(crossesMonth ? [following] : []), ...(examToday ? [sheetA] : []), ...(examNext ? [sheetB] : [])];
      void Promise.allSettled(all.map((q) => q.refetch())).then(() => setPulled(false));
    },
  };
}
