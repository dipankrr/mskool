"use client";

import type { PublicSiteContent } from "@repo/contracts";
import { ArrowDown, ArrowUp, Copy, EyeOff, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { SiteRenderer } from "@/components/sites/site-renderer";

import { siteCopy as t } from "./copy";

/**
 * THE PAGE VIEW (ADR-041, ADR-101). Runs in the editor's frame and draws the
 * draft with the same code visitors get. A click picks the field under it;
 * plain text can be typed over in place; the section under the pointer gets
 * its own small tool bar. Nothing here navigates.
 *
 * While a text is being typed here, drafts from the editor wait: redrawing
 * would lose the cursor. When typing ends, the page is drawn afresh, because
 * the browser may have replaced the text nodes React was holding.
 */

export type CanvasTarget = { root: "section" | "chrome" | "nav" | "footer" | "page"; index?: number; path?: string };
export type CanvasAction = "up" | "down" | "hide" | "copy" | "remove" | "add";
export type ToCanvas =
  | { type: "mskool:draft"; content: PublicSiteContent; page: string; edit: boolean; zoom: number }
  | { type: "mskool:goto"; index: number };
export type FromCanvas =
  | { type: "mskool:ready" }
  | { type: "mskool:select"; target: CanvasTarget }
  | { type: "mskool:type"; target: CanvasTarget; value: string }
  | { type: "mskool:action"; action: CanvasAction; index: number }
  | { type: "mskool:key"; key: "undo" | "redo" };

const tell = (message: FromCanvas) => window.parent?.postMessage(message, window.location.origin);

const noChange = () => () => {};

type Typing = { el: HTMLElement; target: CanvasTarget; before: string };

export function SitePreview() {
  const [draft, setDraft] = useState<Extract<ToCanvas, { type: "mskool:draft" }> | null>(null);
  const [drawn, setDrawn] = useState(0);
  const [bar, setBar] = useState<{ index: number; top: number; height: number; clear: number; under: number } | null>(null);
  const alone = useSyncExternalStore(noChange, () => window.parent === window, () => false);
  const root = useRef<HTMLDivElement>(null);
  const typing = useRef<Typing | null>(null);
  const waiting = useRef<typeof draft>(null);
  const redraw = useRef(false);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      const data = e.data as ToCanvas;
      if (data?.type === "mskool:draft") {
        if (typing.current) {
          waiting.current = data;
          return;
        }
        if (redraw.current) {
          redraw.current = false;
          setDrawn((n) => n + 1);
        }
        setDraft(data);
      }
      if (data?.type === "mskool:goto") {
        const el = root.current?.querySelector(`[data-section-index="${data.index}"]`);
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
      }
    }
    window.addEventListener("message", onMessage);
    tell({ type: "mskool:ready" });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing.current || !(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      tell({ type: "mskool:key", key: key === "y" || e.shiftKey ? "redo" : "undo" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const place = useCallback((index: number) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-section-index="${index}"]`);
    if (!el) return setBar(null);
    // The section itself, not its wrapper: a section may pull itself upward.
    const box = (el.firstElementChild ?? el).getBoundingClientRect();
    const top = box.top + window.scrollY;
    // The site's header floats over the page. Its place before scrolling is
    // under whatever stands above it; once stuck, only its own height counts.
    const header = root.current?.querySelector<HTMLElement>("header");
    const nav = header?.querySelector("nav")?.getBoundingClientRect();
    const above = header?.previousElementSibling?.getBoundingClientRect().bottom ?? header?.parentElement?.getBoundingClientRect().top ?? 0;
    const drop = header && nav ? nav.bottom - header.getBoundingClientRect().top : 0;
    const stuck = header ? (parseFloat(getComputedStyle(header).top) || 0) + drop : 0;
    setBar({ index, top, height: box.height, clear: stuck + 8, under: Math.max(12, above + window.scrollY + drop + 8 - top) });
  }, []);
  const barIndex = bar?.index;
  useLayoutEffect(() => {
    if (barIndex !== undefined) place(barIndex);
  }, [draft, barIndex, place]);

  function startTyping(el: HTMLElement, target: CanvasTarget) {
    typing.current = { el, target, before: el.innerText };
    el.setAttribute("contenteditable", "plaintext-only");
    if (el.contentEditable !== "plaintext-only") el.contentEditable = "true";
    el.dataset.typing = "";
    el.focus();
    const onInput = () => tell({ type: "mskool:type", target, value: el.innerText.replace(/\n$/, "") });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        el.innerText = typing.current?.before ?? "";
        onInput();
        el.blur();
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        el.blur();
      }
      e.stopPropagation();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (el.contentEditable === "plaintext-only") return;
      e.preventDefault();
      document.execCommand("insertText", false, e.clipboardData?.getData("text/plain") ?? "");
    };
    const stop = () => {
      el.removeEventListener("input", onInput);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("paste", onPaste);
      el.removeAttribute("contenteditable");
      delete el.dataset.typing;
      typing.current = null;
      if (waiting.current) {
        const next = waiting.current;
        waiting.current = null;
        setDrawn((n) => n + 1);
        setDraft(next);
      } else redraw.current = true;
    };
    el.addEventListener("input", onInput);
    el.addEventListener("keydown", onKey);
    el.addEventListener("paste", onPaste);
    el.addEventListener("blur", stop, { once: true });
  }

  function onClick(e: React.MouseEvent) {
    const at = e.target as HTMLElement;
    if (at.closest("[data-canvas-tools]")) return;
    // Clicking inside the text being typed moves the cursor, nothing else.
    if (at.closest("[data-typing]")) return;
    // The phone menu and the question rows still open and close.
    const works = at.closest("button[aria-controls='site-menu'], summary");
    if (!works) e.preventDefault();
    if (!works) e.stopPropagation();

    const field = at.closest<HTMLElement>("[data-cpath]");
    const region = (field ?? at).closest<HTMLElement>("[data-region]")?.dataset.region;
    const section = at.closest<HTMLElement>("[data-section-index]");
    const path = field?.dataset.cpath;
    const target: CanvasTarget | null = region
      ? { root: region as CanvasTarget["root"], path }
      : section
        ? { root: "section", index: Number(section.dataset.sectionIndex), path }
        : null;
    if (!target) return;
    if (section) place(Number(section.dataset.sectionIndex));

    const plain =
      field &&
      path &&
      !field.querySelector("[data-cpath], img, svg:not([aria-hidden])") &&
      (field.children.length === 0 || field.hasAttribute("data-edit-rich")) &&
      field.innerText.trim() !== "";
    if (field && plain) startTyping(field, target);
    tell({ type: "mskool:select", target });
  }

  if (!draft) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-[#F6F7F9] px-6 text-center font-sans text-[#475467]">
        <p className="max-w-xs text-sm leading-relaxed">{alone ? t.previewOnly : ""}</p>
      </div>
    );
  }

  const site = <SiteRenderer key={drawn} content={draft.content} page={draft.page} />;
  if (!draft.edit) return <><style>{`html{scrollbar-width:none}`}</style>{site}</>;

  const act = (action: CanvasAction, index: number) => tell({ type: "mskool:action", action, index });
  const tool = "grid size-8 place-items-center rounded-md text-white hover:bg-white/20";
  const scale = 1 / Math.max(draft.zoom, 0.3);
  return (
    <div
      ref={root}
      className="relative"
      onClickCapture={onClick}
      onSubmitCapture={(e) => e.preventDefault()}
      onMouseOver={(e) => {
        if (typing.current) return;
        const section = (e.target as HTMLElement).closest<HTMLElement>("[data-section-index]");
        const index = Number(section?.dataset.sectionIndex);
        if (section && index !== bar?.index) place(index);
      }}
    >
      <style>{`
        /* A phone's scrollbar takes no room. */
        @media (max-width:600px){html{scrollbar-width:none}}
        [data-section-index],[data-region]{cursor:pointer}
        [data-cpath]:not([data-typing]):hover{outline:2px solid #2E6BE6;outline-offset:3px}
        [data-typing]{outline:2px solid #2E6BE6;outline-offset:3px;cursor:text}
        .site-reveal,[data-look="grand"] *,[data-look="paper"] *{animation:none!important}
      `}</style>
      {site}
      {bar ? (
        <div data-canvas-tools className="pointer-events-none absolute inset-x-0 z-[45] font-sans shadow-[inset_0_0_0_2px_#2E6BE6]" style={{ top: bar.top, height: bar.height }}>
          <div className="pointer-events-auto sticky ml-auto mr-3 flex w-fit origin-top-right gap-0.5 rounded-lg bg-[#1D2939] p-1 shadow-lg" style={{ top: bar.clear, marginTop: bar.under, transform: `scale(${scale})` }}>
            <button type="button" className={tool} aria-label={t.moveUp} title={t.moveUp} onClick={() => act("up", bar.index)}><ArrowUp className="size-4" /></button>
            <button type="button" className={tool} aria-label={t.moveDown} title={t.moveDown} onClick={() => act("down", bar.index)}><ArrowDown className="size-4" /></button>
            <button type="button" className={tool} aria-label={t.duplicate} title={t.duplicate} onClick={() => act("copy", bar.index)}><Copy className="size-4" /></button>
            <button type="button" className={tool} aria-label={t.hide} title={t.hide} onClick={() => act("hide", bar.index)}><EyeOff className="size-4" /></button>
            <button type="button" className={tool} aria-label={t.remove} title={t.remove} onClick={() => act("remove", bar.index)}><Trash2 className="size-4" /></button>
          </div>
          <button
            type="button"
            onClick={() => act("add", bar.index)}
            className="pointer-events-auto absolute bottom-0 left-1/2 flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#2E6BE6] px-4 text-sm font-semibold text-white shadow-lg"
            style={{ transform: `translate(-50%, 50%) scale(${scale})` }}
          >
            <Plus className="size-4" /> {t.addSection}
          </button>
        </div>
      ) : null}
    </div>
  );
}
