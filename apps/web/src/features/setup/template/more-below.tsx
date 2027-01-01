"use client";

import { ArrowDownIcon } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";

import { cn } from "@/lib/utils";

import { templateCopy as t } from "./copy";

/**
 * Sits on the top edge of the bottom bar while something is hidden under it: a
 * fade, and a button that says how much (the classes, on the grid) and scrolls
 * there. Measured from the screen, so it works whether the tab scrolls on its own
 * (wide screens) or the whole page does (phones).
 */
export function MoreBelow({ foot, end }: { foot: RefObject<HTMLElement | null>; end: RefObject<HTMLElement | null> }) {
  const [hidden, setHidden] = useState<{ more: boolean; classes: number }>({ more: false, classes: 0 });

  useEffect(() => {
    const look = () => {
      const bar = foot.current;
      const last = end.current;
      const body = last?.parentElement;
      if (!bar || !last || !body) return;
      const line = bar.getBoundingClientRect().top;
      const rows = [...body.querySelectorAll("[data-class-row]")];
      // On a wide screen the grid's own frame (and its sideways scrollbar) cuts rows off before the bar does.
      const frame = rows[0]?.closest("table")?.parentElement;
      const cut = frame ? Math.min(line, frame.getBoundingClientRect().top + frame.clientHeight) : line;
      const classes = rows.filter((r) => {
        const box = r.getBoundingClientRect();
        return box.top + box.height / 2 > cut;
      }).length;
      // The grid scrolls inside its own frame, so its last row tells, not the end of the tab.
      const more = rows.length > 0 ? classes > 0 : last.getBoundingClientRect().top > line + 8;
      setHidden((h) => (h.more === more && h.classes === classes ? h : { more, classes }));
    };
    look();
    const watch = new ResizeObserver(look);
    const body = end.current?.parentElement;
    if (body) for (const el of [body, ...body.querySelectorAll("table"), ...body.children]) watch.observe(el);
    // Captured: scrolling doesn't bubble, and which box scrolls depends on the screen.
    window.addEventListener("scroll", look, true);
    window.addEventListener("resize", look);
    return () => {
      watch.disconnect();
      window.removeEventListener("scroll", look, true);
      window.removeEventListener("resize", look);
    };
  }, [foot, end]);

  const down = () => {
    const from = end.current?.parentElement?.querySelector("[data-class-row]") ?? end.current;
    let box = from?.parentElement ?? null;
    while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    box?.scrollBy({ top: box.clientHeight * 0.7, behavior: "smooth" });
  };

  return (
    <div
      className={cn("pointer-events-none absolute inset-x-0 bottom-full flex h-14 items-end justify-center bg-linear-to-t from-card to-transparent pb-2 transition-opacity", !hidden.more && "opacity-0")}
      aria-hidden={!hidden.more}
    >
      <button
        type="button"
        tabIndex={hidden.more ? 0 : -1}
        onClick={down}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-card px-3.5 text-[12.5px] font-semibold text-foreground shadow-[0_2px_8px_rgb(16_24_40/0.12)] hover:bg-sunk [&_svg]:size-3.5",
          hidden.more && "pointer-events-auto",
        )}
      >
        {hidden.classes > 0 ? t.draft.moreClasses(hidden.classes) : t.draft.moreBelow}
        <ArrowDownIcon aria-hidden />
      </button>
    </div>
  );
}
