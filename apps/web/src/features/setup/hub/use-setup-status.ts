"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { useMemo } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";
// Type-only: a type has no runtime, so nothing from @repo/authz reaches the browser.
import type { Permission } from "@repo/authz";

type Status = inferRouterOutputs<AppRouter>["setup"]["status"];
/** `locked`: this person can see the step but has no right to do it. */
export type SetupStepRow = Status["steps"][number] & { locked?: boolean };
export type SetupStatus = Omit<Status, "steps"> & { steps: SetupStepRow[] };

/** Fees are the one area a principal runs the school without: the rest of setup comes with the right to open it. */
const NEEDS: Record<string, readonly Permission[]> = {
  "before.oldDues": ["student_fee_assignment:create"],
  "before.feesTaken": ["fee_structure:update", "fee_structure:create"],
  "fees.settings": ["fee_structure:update", "fee_structure:create"],
  "fees.heads": ["fee_head:create"],
  "fees.plans": ["fee_structure:create"],
  "fees.receipt": ["fee_structure:update", "fee_structure:create"],
  "fees.billing": ["student_fee_assignment:create"],
};

/** Marks what this person can't do, and offers the next thing they can. */
export function withRights(steps: Status["steps"], has: (p: Permission) => boolean): SetupStepRow[] {
  const marked: SetupStepRow[] = steps.map((s) => (NEEDS[s.key] && !NEEDS[s.key]!.some(has) ? { ...s, locked: true, state: s.state === "next" ? "todo" : s.state } : s));
  if (marked.some((s) => s.state === "next")) return marked;
  const first = marked.findIndex((s) => s.state === "todo" && !s.locked && !s.later);
  return marked.map((s, i) => (i === first ? { ...s, state: "next" } : s));
}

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
