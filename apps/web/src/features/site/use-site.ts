"use client";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

/**
 * The website's data (ADR-041, ADR-101). publicSite.* is addressed at the
 * organisation, so someone with access to one branch only can't open it.
 */
export function useSiteArgs() {
  const { scopeArgs } = useActiveContext();
  return { organizationId: scopeArgs().organizationId };
}

export function useSite() {
  const args = useSiteArgs();
  // The editor owns the draft once it is open: a refetch behind its back
  // would fight what is being typed.
  return trpc.publicSite.draft.useQuery(args, {
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useFacts() {
  return trpc.publicSite.facts.useQuery(useSiteArgs(), { staleTime: 5 * 60 * 1000 });
}
