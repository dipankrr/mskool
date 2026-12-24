"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Dragging a lesson or a tray subject, with the pointer (mouse, pen or finger).
 * A press that moves less than a few pixels stays a click. The cell under the
 * pointer gets `data-over` straight in the page: drawing the grid again on
 * every move would be too slow.
 */
export function useCellDrag(args: {
  enabled: boolean;
  /** A finger on a cell scrolls the grid; only the tray drags by touch. */
  onStart: (source: { key?: string; tray?: string }) => boolean;
  onDrop: (key: string | null) => void;
  onCancel: () => void;
  ghost: RefObject<HTMLDivElement | null>;
}) {
  const latest = useRef(args);
  latest.current = args;
  useEffect(() => {
    let down: { x: number; y: number; key?: string; tray?: string } | null = null;
    let dragging = false;
    let over: Element | null = null;
    const cellAt = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-k]") ?? null;
    const setOver = (el: Element | null) => {
      if (el === over) return;
      over?.removeAttribute("data-over");
      over = el;
      over?.setAttribute("data-over", "");
    };
    const stop = () => {
      down = null;
      dragging = false;
      setOver(null);
      document.body.style.removeProperty("cursor");
    };
    const onDown = (e: PointerEvent) => {
      down = null;
      if (!latest.current.enabled || e.button || !(e.target instanceof Element)) return;
      const tray = e.target.closest<HTMLElement>("[data-tray]")?.dataset.tray;
      const cell = e.target.closest<HTMLElement>("[data-k][data-filled]");
      if (tray) down = { x: e.clientX, y: e.clientY, tray };
      else if (cell && e.pointerType !== "touch") down = { x: e.clientX, y: e.clientY, key: cell.dataset.k };
      if (down && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (down && !dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        dragging = latest.current.onStart(down);
        if (!dragging) down = null;
        else document.body.style.cursor = "grabbing";
      }
      if (!dragging) return;
      const ghost = latest.current.ghost.current;
      if (ghost) ghost.style.translate = `${e.clientX + 12}px ${e.clientY + 10}px`;
      setOver(cellAt(e));
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging) return void (down = null);
      const key = cellAt(e)?.getAttribute("data-k") ?? null;
      stop();
      // The browser still sends a click after a drag; it isn't one.
      const swallow = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      latest.current.onDrop(key);
    };
    const onCancel = () => {
      const was = dragging;
      stop();
      if (was) latest.current.onCancel();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragging) onCancel();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    return () => {
      stop();
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
}
