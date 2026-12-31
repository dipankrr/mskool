import { useEffect } from "react";

import { useConnection } from "../../../lib/connection";
import { toFriendlyError } from "../../../lib/errors";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";

const isGone = (error: unknown) => Boolean(error) && toFriendlyError(error).kind === "notFound";

/**
 * One notice for the child on screen. A link does not always say which child
 * it is about, so when this one never got it the family's others are asked,
 * and the app moves to the one who did.
 */
export function useChildNotice(noticeId: string) {
  const { child, children, select, query } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  // Fresh on every open: it may have been changed, answered or taken back.
  const connected = useConnection() === "ok";
  const own = trpc.portalNotice.get.useQuery({ studentId, noticeId }, { enabled: studentId.length > 0 && noticeId.length > 0, staleTime: 0 });
  const missing = isGone(own.error);
  // Seen for this child a moment ago: it was taken back, and is nobody else's.
  const others = missing && !own.data ? children.filter((c) => c.studentId !== studentId) : [];
  const asked = trpc.useQueries((t) => others.map((c) => t.portalNotice.get({ studentId: c.studentId, noticeId }, { retry: false })));
  const owner = others[asked.findIndex((q) => q.data)]?.studentId ?? null;

  useEffect(() => {
    if (owner) select(owner);
  }, [owner, select]);

  const looking = owner !== null || asked.some((q) => q.isPending);
  return {
    studentId,
    child,
    several: children.length > 1,
    notice: missing ? null : (own.data ?? null),
    gone: missing && !looking,
    /** Nothing to show and nothing more to wait for. */
    failed: !own.data && !missing && own.isError ? own.error : !child && query.isError ? query.error : null,
    stale: Boolean(own.data) && (own.isError || !connected),
    refreshing: own.isRefetching,
    refetch: () => void (child ? own.refetch() : query.refetch()),
  };
}
