"use client";

import { useEffect, useRef, useState } from "react";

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
  // On a narrow window the tabs scroll sideways instead of wrapping; a soft
  // fade on the clipped edge says there is more.
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [tabs.length]);
  const fade =
    edges.left && edges.right
      ? "[mask-image:linear-gradient(to_right,transparent,black_40px,black_calc(100%-40px),transparent)]"
      : edges.right
        ? "[mask-image:linear-gradient(to_right,black_calc(100%-40px),transparent)]"
        : edges.left
          ? "[mask-image:linear-gradient(to_right,transparent,black_40px)]"
          : "";

  return (
    <div
      ref={ref}
      role="group"
      aria-label={deskCopy.views.label}
      className={cn("mb-3.5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line-strong [scrollbar-width:none]", fade)}
    >
      {tabs.map((tab) => {
        const on = tab.view === value;
        return (
          <button
            key={tab.view}
            type="button"
            aria-pressed={on}
            onClick={(e) => {
              onChange(tab.view);
              e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            className={cn(
              "relative flex h-10 shrink-0 items-center gap-[7px] rounded-t-md px-3 font-semibold whitespace-nowrap text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/20",
              on &&
                "text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground",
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
