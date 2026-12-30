import { useCallback } from "react";
import { useFocusEffect } from "expo-router";

import { ALONE, trpc } from "../../../lib/trpc";
import { useNoticeVisits } from "../../lib/notice-visits";
import { noticeForHome } from "../../lib/notices";
import type { NoticeRow } from "../../lib/notices";

/** The newest notice, while it is news. Home never waits for it, and leaves it out when it can't be read. */
export function useHomeNotice(studentId: string, now: Date): NoticeRow | null {
  const { visits } = useNoticeVisits(studentId);
  const list = trpc.portalNotice.list.useQuery({ studentId }, { enabled: studentId.length > 0, trpc: ALONE });
  const { refetch, isStale } = list;
  useFocusEffect(
    useCallback(() => {
      if (studentId && isStale) void refetch();
      // On coming back to Home, not each time the answer ages.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [studentId, refetch]),
  );
  return visits && list.data ? noticeForHome(list.data.rows, visits, now) : null;
}
