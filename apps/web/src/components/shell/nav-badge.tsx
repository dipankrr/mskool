"use client";

import { useSetupHealth } from "@/features/academics/desk/data";
import { useActiveContextState } from "@/features/session/active-context";

import { shellCopy as t } from "./copy";
import type { NavBadgeKey } from "./nav";

/**
 * The amber count beside a sidebar page. Mounted only while its area is open,
 * so the reads run only then; they share the page's own cache, so the count
 * and the page never disagree.
 */
export function NavBadge({ id, on }: { id: NavBadgeKey; on: boolean }) {
  // The sidebar draws before the session context resolves; count only once it has.
  const state = useActiveContextState();
  if (state.status !== "ready") return null;
  return <Count id={id} on={on} />;
}

function Count({ id, on }: { id: NavBadgeKey; on: boolean }) {
  const health = useSetupHealth();
  const n =
    id === "classSetup"
      ? (health.noSections?.length ?? 0) + (health.noSubjects?.length ?? 0)
      : (health.noTeacher ?? 0) + (health.noClassTeacher ?? 0);
  if (!n) return null;
  return (
    <span
      title={t.badgeHint(n)}
      className={
        on
          ? "ml-auto rounded-full bg-[#F5B544]/25 px-[7px] text-[11px] leading-[18px] font-semibold text-[#FFD48A]"
          : "ml-auto rounded-full bg-[#F5B544]/15 px-[7px] text-[11px] leading-[18px] font-semibold text-[#F5C46A]"
      }
    >
      {n}
    </span>
  );
}
