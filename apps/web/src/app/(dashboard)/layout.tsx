import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { ActiveContextProvider } from "@/features/session/active-context";
import { hasServerSession } from "@/lib/auth-server";

/**
 * Never prerender or cache this subtree. Session validity must be evaluated per
 * request — see the note on `hasServerSession`.
 */
export const dynamic = "force-dynamic";

/**
 * Gate and chrome for every route under (dashboard).
 *
 * Bounces to /login when the incoming cookie is not a valid session, then hands off
 * to the client shell. Three layers, in this order for a reason:
 *
 *   session gate     — server-side; it streams in beside the page rather than ahead of it, so
 *                      the shell shows at once and a signed-out visitor is sent to /login
 *                      when the answer comes. No school data is in the shell; the API checks
 *                      every read for itself.
 *   context provider — calls `me.get`, resolves organization, branch and session
 *   AppShell         — navigation and switchers, visible in every context state
 *
 * The provider wraps the shell rather than the other way round because the shell
 * displays the context; the shell wraps the page because the page must not render
 * until the context resolves, and `ActiveContextGate` inside the shell is what
 * enforces that.
 */
export default function ProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <SessionGate />
      </Suspense>
      <ActiveContextProvider>
        <AppShell>{children}</AppShell>
      </ActiveContextProvider>
    </>
  );
}

async function SessionGate() {
  if (!(await hasServerSession())) redirect("/login");
  return null;
}
