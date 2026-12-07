"use client";

import { cn } from "@/lib/utils";

import { deskCopy } from "./copy";
import { formatCount } from "./format";
import type { DeskView } from "./types";

export type ViewTab = { view: DeskView; count: number | null | undefined; danger?: boolean };

/** The saved lists over the table (mockup `.views`): a label and its count. */
export function ViewTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: ViewTab[];
  value: DeskView;
  onChange: (view: DeskView) => void;
}) {
  return (
    <div role="group" aria-label={deskCopy.views.label} className="mb-3.5 flex gap-1 border-b border-line-strong">
      {tabs.map((tab) => {
        const on = tab.view === value;
        return (
          <button
            key={tab.view}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(tab.view)}
            className={cn(
              "relative flex h-10 items-center gap-[7px] rounded-t-md px-3 font-semibold text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/20",
              on &&
                "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-foreground",
            )}
          >
            {deskCopy.views[tab.view]}
            {tab.count != null ? (
              <span
                className={cn(
                  "rounded-full px-[7px] text-xs leading-[19px] font-semibold tabular-nums",
                  tab.danger
                    ? on
                      ? "bg-danger text-white"
                      : "bg-danger-tint text-danger"
                    : on
                      ? "bg-foreground text-background"
                      : "bg-neutral-tint text-neutral",
                )}
              >
                {formatCount(tab.count)}
              </span>
            ) : tab.count === undefined ? (
              <span className="h-[19px] w-6 animate-pulse rounded-full bg-neutral-tint" aria-hidden />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
