"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Home's hover readout. One layer for the whole page: a mark carries its words
 * in `data-tip` (from `tip()`), and the layer follows the pointer or, for
 * someone on the keyboard, the focused mark.
 */

export type TipRow = readonly [value: string, label: string, color?: string];
export type TipData = { title?: string; rows?: readonly TipRow[]; note?: string };
type Shown = { data: TipData; x: number; y: number } | null;

export const tip = (data: TipData) => ({ "data-tip": JSON.stringify(data) });

let push: (s: Shown) => void = () => {};
/** For a chart that works out its own words as the pointer moves. */
export const showTip = (data: TipData, x: number, y: number) => push({ data, x, y });
export const hideTip = () => push(null);

export function TipLayer() {
  const [shown, setShown] = useState<Shown>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    push = setShown;
    const from = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null);
    const move = (e: PointerEvent) => {
      const el = from(e);
      if (el) return setShown({ data: JSON.parse(el.dataset.tip!) as TipData, x: e.clientX, y: e.clientY });
      if (!(e.target instanceof Element && e.target.closest("[data-own-tip]"))) setShown(null);
    };
    const focus = (e: FocusEvent) => {
      const el = from(e);
      if (!el || !el.matches(":focus-visible")) return;
      const r = el.getBoundingClientRect();
      setShown({ data: JSON.parse(el.dataset.tip!) as TipData, x: r.left + r.width / 2, y: r.top });
    };
    const hide = () => setShown(null);
    document.addEventListener("pointermove", move);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    window.addEventListener("scroll", hide, { passive: true });
    return () => {
      push = () => {};
      document.removeEventListener("pointermove", move);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      window.removeEventListener("scroll", hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !shown) return;
    let left = shown.x + 14;
    let top = shown.y - el.offsetHeight - 12;
    if (left + el.offsetWidth > window.innerWidth - 8) left = Math.max(8, shown.x - el.offsetWidth - 14);
    if (top < 8) top = shown.y + 18;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [shown]);

  if (!shown) return null;
  const { title, rows, note } = shown.data;
  return (
    <div
      ref={box}
      role="tooltip"
      className="pointer-events-none fixed z-50 max-w-[260px] min-w-[150px] rounded-[10px] bg-card px-[11px] py-[9px] text-[12.5px] shadow-[0_0_0_1px_var(--line-strong),0_10px_28px_rgb(16_24_40/0.16)]"
    >
      {title ? <div className="mb-1 text-xs font-semibold text-muted-foreground">{title}</div> : null}
      {rows?.map(([value, label, color], i) => (
        <div key={i} className="flex items-center gap-2 leading-[1.7]">
          {color ? <i className="h-[2.5px] w-3 shrink-0 rounded-sm" style={{ background: color }} /> : null}
          <b className="font-semibold tabular-nums">{value}</b>
          <span className="text-muted-foreground">{label}</span>
        </div>
      ))}
      {note ? <div className="mt-1 border-t pt-1 text-xs text-muted-foreground">{note}</div> : null}
    </div>
  );
}
