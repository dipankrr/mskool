"use client";

import { useMemo } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

import { withRights, type SetupStatus } from "./rights";

export type { SetupStatus, SetupStepRow } from "./rights";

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
  const data = useMemo<SetupStatus | undefined>(() => query.data && { ...query.data, steps: withRights(query.data.steps, has) }, [query.data, has]);
  return { ...query, data, allowed };
}
