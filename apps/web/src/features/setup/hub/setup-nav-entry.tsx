"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useActiveContextState } from "@/features/session/active-context";
import { cn } from "@/lib/utils";

import { setupCopy as t } from "./copy";
import { useSetupStatus } from "./use-setup-status";

const R = 10;
const C = 2 * Math.PI * R;

/**
 * The sidebar's "Set up your school" entry (mockup setup-v4.html): a ring and
 * "11 of 25 done". Shown to whoever can set the school up, until setup is done
 * or the admin hides it from the hub's ••• menu.
 */
export function SetupNavEntry({ onNavigate }: { onNavigate?: () => void }) {
  // The shell renders before the school context resolves; wait for it.
  const state = useActiveContextState();
  if (state.status !== "ready" || !state.value.schoolId) return null;
  return <Entry onNavigate={onNavigate} />;
}

function Entry({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { data } = useSetupStatus();
  if (!data || data.hidden) return null;
  const finished = data.answered && data.total > 0 && data.done >= data.total;
  if (finished) return null;
  const on = pathname.startsWith("/setup");
  const share = data.total ? data.done / data.total : 0;

  return (
    <Link
      href="/setup"
      onClick={onNavigate}
      aria-current={on ? "page" : undefined}
      className={cn(
        "mb-2.5 flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring",
        on ? "border-sidebar-primary/45 bg-sidebar-primary/18" : "border-sidebar-primary/25 bg-sidebar-primary/10 hover:bg-sidebar-primary/16",
      )}
    >
      <svg viewBox="0 0 26 26" className="size-[26px] shrink-0 -rotate-90" aria-hidden>
        <circle cx="13" cy="13" r={R} fill="none" stroke="rgb(255 255 255 / 0.14)" strokeWidth="3" />
        <circle
          cx="13"
          cy="13"
          r={R}
          fill="none"
          stroke="var(--color-sidebar-primary)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - share)}
        />
      </svg>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] font-semibold text-white">{t.navLabel}</span>
        <span className="block text-[11.5px] text-white/60">{t.navSub(data.done, data.total)}</span>
      </span>
    </Link>
  );
}
