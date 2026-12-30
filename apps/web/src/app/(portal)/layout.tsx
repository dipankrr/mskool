import type { ReactNode } from "react";

import { LanguageGate } from "@/components/language-gate";
import { PortalGate } from "@/components/portal-gate";

/** Static files, same contract as (dashboard): nothing here may read the request. */
export const dynamic = "force-static";

/**
 * Gate and chrome for every route under (portal) — the family's half of
 * the product (ADR-007/008).
 *
 * The session gate runs in the browser (`PortalGate`). The MUST-CHANGE gate is the
 * portal's own: a family login whose credential is still the school's
 * temporary password goes straight to the change screen and stays there
 * for every portal route until the flag clears — better-auth's
 * /change-password proves possession of the current password, so the
 * change is the family's first real act, not a detour.
 *
 * Identity itself (which children this login owns) is NOT decided here:
 * the shell asks `me.get`, which returns the ownership list, and every
 * portal.* procedure re-asserts it per request. A staff login wandering
 * into /portal gets the shell with no children and empty states, never
 * someone else's data.
 */
export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <LanguageGate>
      <PortalGate>{children}</PortalGate>
    </LanguageGate>
  );
}
