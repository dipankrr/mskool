"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { PortalShell } from "@/components/portal-shell";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { authClient } from "@/lib/auth-client";
import { connection, useConnection } from "@/lib/connection";
import { copy } from "@/lib/copy";
import { lostMessage } from "@/lib/errors";

/**
 * Who may see the family pages. One session read answers both questions: is
 * anyone signed in, and is their password still the school's temporary one
 * (ADR-007). It only decides what to show; every `portal.*` call is checked
 * again by the API. A question nobody answered is not "signed out": it says so,
 * and asks again when the connection is back.
 */
export function PortalGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, isPending, error, refetch } = authClient.useSession();
  const status = useConnection();
  const unknown = !isPending && !data && Boolean(error) && error?.status !== 401;
  const user = data?.user as { mustChangePassword?: boolean | null } | undefined;
  const to = isPending || unknown ? null : !data?.session ? "/login" : user?.mustChangePassword ? "/change-password" : null;

  useEffect(() => {
    if (to) router.replace(to);
  }, [to, router]);

  useEffect(() => {
    if (!unknown) return;
    connection.noteLost();
    return connection.subscribe(() => {
      if (connection.get() === "ok") void refetch();
    });
  }, [unknown, refetch]);

  if (unknown) {
    return (
      <Empty className="min-h-svh">
        <EmptyHeader>
          <EmptyTitle>{copy.access.loadFailedTitle}</EmptyTitle>
          <EmptyDescription>{lostMessage(status)}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void refetch()}>{copy.common.retry}</Button>
        </EmptyContent>
      </Empty>
    );
  }
  if (isPending || to) return null;
  return <PortalShell>{children}</PortalShell>;
}
