"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

export type SetupStatus = inferRouterOutputs<AppRouter>["setup"]["status"];
export type SetupStepRow = SetupStatus["steps"][number];

/** The setup hub's one read (ADR-087). Off for anyone who can't set the school up. */
export function useSetupStatus() {
  const { scopeArgs, schoolId, has } = useActiveContext();
  const allowed = has("academic_year:create");
  const query = trpc.setup.status.useQuery(scopeArgs(), {
    enabled: Boolean(schoolId) && allowed,
    staleTime: 30_000,
    // Work happens on other pages; coming back must show it, not a 30-second-old list.
    refetchOnMount: "always",
  });
  return { ...query, allowed };
}
