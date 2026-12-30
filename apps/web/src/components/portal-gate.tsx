"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { PortalShell } from "@/components/portal-shell";
import { authClient } from "@/lib/auth-client";

/**
 * Who may see the family pages. One session read answers both questions: is
 * anyone signed in, and is their password still the school's temporary one
 * (ADR-007). It only decides what to show; every `portal.*` call is checked
 * again by the API.
 */
export function PortalGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, isPending } = authClient.useSession();
  const user = data?.user as { mustChangePassword?: boolean | null } | undefined;
  const to = isPending ? null : !data?.session ? "/login" : user?.mustChangePassword ? "/change-password" : null;

  useEffect(() => {
    if (to) router.replace(to);
  }, [to, router]);

  if (isPending || to) return null;
  return <PortalShell>{children}</PortalShell>;
}
