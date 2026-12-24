"use client";

import { useActiveContext } from "@/features/session/active-context";
import { ALONE, trpc } from "@/lib/trpc/client";

/**
 * The school's one marking policy — null before the first save, which every
 * screen reads as the defaults (daily, late counts as present).
 */
export function usePolicy(schoolId: string) {
  const { scopeArgs } = useActiveContext();
  return trpc.attendance.policy.get.useQuery({ ...scopeArgs(), schoolId }, { ...ALONE, enabled: Boolean(schoolId), staleTime: 30_000 });
}
