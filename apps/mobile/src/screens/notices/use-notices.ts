import { useCallback } from "react";

import { useActiveContext } from "../../hooks/use-active-context";
import { queryClient } from "../../lib/query";
import { trpc } from "../../lib/trpc";

/** Key of the paged list (a tanstack infinite query, not a tRPC hook). */
export const NOTICES_KEY = ["notices"] as const;

export function useNoticeScope() {
  const { organizationId, schoolId } = useActiveContext();
  return { scope: { organizationId: organizationId ?? "", schoolId: schoolId ?? "" }, ready: Boolean(organizationId && schoolId) };
}

/** After any change: lists, counts and open notices read again. */
export function useRefreshNotices() {
  const utils = trpc.useUtils();
  return useCallback(
    () => Promise.all([utils.notice.invalidate(), queryClient.invalidateQueries({ queryKey: NOTICES_KEY })]),
    [utils],
  );
}
