import { Suspense, type ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { LanguageGate } from "@/components/language-gate";
import { ActiveContextProvider } from "@/features/session/active-context";

/**
 * Every desk page is a static file: the shell with skeletons, the same for
 * everyone, with no school data in it. Nothing here may read the request
 * (cookies, headers, `searchParams`): the value would be empty.
 */
export const dynamic = "force-static";

/**
 * Gate and chrome for every route under (dashboard).
 *
 * Two layers, in this order for a reason:
 *
 *   context provider — calls `me.get`, resolves organization, branch and session. Without a
 *                      valid session that call is refused and it sends the visitor to
 *                      /login. The API checks every read for itself.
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
    <LanguageGate>
      <ActiveContextProvider>
        <AppShell>
          <Suspense>{children}</Suspense>
        </AppShell>
      </ActiveContextProvider>
    </LanguageGate>
  );
}
