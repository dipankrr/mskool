"use client";

import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import type { StaffScopeArgs } from "@/lib/trpc/types";

type Args = {
  scope: StaffScopeArgs;
  studentId: string;
  yearId: string;
  /** Empty until a plan is chosen: nothing is asked of the server. */
  planId: string;
  /** The class they are being moved to, when it isn't the one they are in. */
  toClassId?: string;
  /** Start at the next month to come, until someone picks another start. */
  later: boolean;
};

/**
 * What moving to a plan would do, and the answer to send with the save. `plan`
 * is null whenever the amounts on screen aren't the server's latest word, so
 * nothing can be saved from an old preview.
 */
export function useMovePlan({ scope, studentId, yearId, planId, toClassId, later }: Args) {
  const target = `${toClassId ?? ""}|${planId}`;
  const [picked, setPicked] = useState<{ target: string; start?: string | null; skip: string[] }>({ target, skip: [] });
  // Another plan starts over: its months and one-time fees are its own.
  const own = picked.target === target ? picked : { target, start: undefined, skip: [] as string[] };

  const preview = trpc.fees.correct.previewMove.useQuery(
    {
      ...scope,
      studentId,
      academicYearId: yearId,
      ...(toClassId ? { toClassId } : {}),
      data: {
        feeStructureId: planId,
        skipHeads: own.skip,
        ...(own.start !== undefined ? { startsOn: own.start } : later ? { later: true } : {}),
      },
    },
    {
      enabled: Boolean(planId && yearId),
      staleTime: 0,
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      // Keeps the last amounts (dimmed) while a new start is worked out, but never another plan's.
      placeholderData: (prev) => (prev?.to.id === planId ? prev : undefined),
    },
  );
  const data = planId ? preview.data : undefined;
  const settled = Boolean(data) && !preview.isFetching && !preview.isPlaceholderData && !preview.isError;

  return {
    data,
    loading: Boolean(planId) && preview.isFetching,
    error: planId && preview.isError && !preview.isFetching ? preview.error : null,
    refetch: () => void preview.refetch(),
    skip: own.skip,
    setStart: (start: string | null) => setPicked({ ...own, start }),
    toggleSkip: (feeHeadId: string, pays: boolean) =>
      setPicked({ ...own, skip: pays ? own.skip.filter((id) => id !== feeHeadId) : [...own.skip, feeHeadId] }),
    plan:
      settled && data
        ? { feeStructureId: data.to.id, startsOn: data.startsOn, skipHeads: own.skip, expected: data.dueAfter }
        : null,
  };
}

export type MovePlan = ReturnType<typeof useMovePlan>;
