"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { ReportCardDesign, ReportCardElement } from "@repo/contracts";
import { paperSize, renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";

import { cn } from "@/lib/utils";

import { MM_PX, round, type Selection, type Zone } from "./design-state";

/**
 * THE PAGE (ADR-080): the active page drawn by the same renderer that prints
 * (in an iframe, so the card's styles never touch the app's), with the
 * header and footer elements as handles on top. Dragging moves an element in
 * mm; the corner handle resizes it; arrow keys nudge (Shift = 5 mm). Body
 * blocks are picked from the outline, so a click in the body selects the page.
 */

type Props = {
  design: ReportCardDesign;
  page: number;
  input: RenderInput;
  images: Record<string, string>;
  selection: Selection;
  onSelect: (s: Selection) => void;
  /** Called once before a drag or nudge changes anything: the editor saves an undo step. */
  onBeginChange: () => void;
  onMoveElement: (zone: Zone, id: string, box: { x: number; y: number; w: number; h: number }) => void;
};

/** What sits between `<tag>` and `</tag>` in the renderer's document. */
function between(html: string, tag: "head" | "body") {
  const open = html.indexOf(`<${tag}>`);
  const close = html.lastIndexOf(`</${tag}>`);
  return open < 0 || close < 0 ? "" : html.slice(open + tag.length + 2, close);
}

type Drag = { zone: Zone; id: string; mode: "move" | "size"; startX: number; startY: number; box: { x: number; y: number; w: number; h: number } };

export function DesignCanvas({ design, page, input, images, selection, onSelect, onBeginChange, onMoveElement }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<Drag | null>(null);
  const { widthMm, heightMm } = paperSize(design);
  const p = design.pages[page]!;
  const m = design.paper.margins;
  const bodyMm = heightMm - m.top - m.bottom - p.header.heightMm - p.footer.heightMm;

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(1.6, Math.max(0.3, (width - 32) / (widthMm * MM_PX)));
  const px = (mm: number) => mm * MM_PX * scale;

  const html = useMemo(
    () => renderReportCards({ ...design, pages: [p] }, [input], { images, showGuide: true }).html,
    [design, p, input, images],
  );

  // Load the page once, then patch it in place (styles and body) at most once a frame:
  // replacing the whole document on every drag step blanked and reloaded it (the flicker).
  const frame = useRef<HTMLIFrameElement>(null);
  const [firstHtml] = useState(html);
  const pending = useRef<number | null>(null);
  const lastHead = useRef<string | null>(between(firstHtml, "head"));
  const lastBody = useRef<string>(between(firstHtml, "body"));
  useEffect(() => {
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(() => {
      pending.current = null;
      const doc = frame.current?.contentDocument;
      if (!doc?.body) return;
      const head = between(html, "head");
      const body = between(html, "body");
      // Only when the styles or fonts really changed: re-adding the font link would flash the text.
      if (lastHead.current !== head) {
        if (lastHead.current !== null) doc.head.innerHTML = head;
        lastHead.current = head;
      }
      if (lastBody.current !== body) {
        doc.body.innerHTML = body;
        lastBody.current = body;
      }
    });
  }, [html]);

  const zoneTop = (zone: Zone) => (zone === "header" ? m.top : m.top + p.header.heightMm + bodyMm);

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / (MM_PX * scale);
    const dy = (e.clientY - drag.startY) / (MM_PX * scale);
    const b = drag.box;
    const box =
      drag.mode === "move"
        ? { ...b, x: round(Math.max(0, b.x + dx)), y: round(Math.max(0, b.y + dy)) }
        : { ...b, w: round(Math.max(1, b.w + dx)), h: round(Math.max(0, b.h + dy)) };
    onMoveElement(drag.zone, drag.id, box);
  };
  const endDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    onPointerMove(e);
    setDrag(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (selection?.kind !== "element") return;
    const el = p[selection.zone].elements.find((x) => x.id === selection.id);
    if (!el) return;
    const step = e.shiftKey ? 5 : 0.5;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) {
      if (e.key === "Escape") onSelect({ kind: "page", page });
      return;
    }
    e.preventDefault();
    onBeginChange();
    onMoveElement(selection.zone, el.id, { x: round(Math.max(0, el.x + d[0]!)), y: round(Math.max(0, el.y + d[1]!)), w: el.w, h: el.h });
  };

  const handle = (zone: Zone, el: ReportCardElement) => {
    const selected = selection?.kind === "element" && selection.zone === zone && selection.id === el.id;
    const start = (mode: Drag["mode"]) => (e: React.PointerEvent) => {
      e.stopPropagation();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      onSelect({ kind: "element", page, zone, id: el.id });
      onBeginChange();
      setDrag({ zone, id: el.id, mode, startX: e.clientX, startY: e.clientY, box: { x: el.x, y: el.y, w: el.w, h: el.h } });
    };
    return (
      <div
        key={`${zone}-${el.id}`}
        role="button"
        aria-label={el.type === "text" ? `Text: ${el.field === "custom" ? el.text : el.field}` : el.type}
        className={cn("absolute cursor-move rounded-[2px] outline-1 outline-transparent hover:outline-sky-400 hover:outline-dashed", selected && "outline-2 outline-sky-500 outline-solid hover:outline-solid")}
        style={{ left: px(m.left + el.x), top: px(zoneTop(zone) + el.y), width: Math.max(px(el.w), 6), height: Math.max(px(el.h), 6) }}
        onPointerDown={start("move")}
      >
        {selected ? (
          <span className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-sky-500" onPointerDown={start("size")} />
        ) : null}
      </div>
    );
  };

  return (
    <div ref={stage} className="bg-muted/60 flex min-h-[60vh] justify-center overflow-auto rounded-lg p-4" onKeyDown={onKeyDown} tabIndex={0}>
      <div className="relative shrink-0 shadow-lg" style={{ width: px(widthMm), height: px(heightMm) }} onPointerMove={onPointerMove} onPointerUp={endDrag}>
        <iframe
          ref={frame}
          title="Report card preview"
          srcDoc={firstHtml}
          onLoad={() => {
            // The first load may land after edits: bring it up to date.
            const doc = frame.current?.contentDocument;
            const body = between(html, "body");
            if (doc?.body && lastBody.current !== body) {
              doc.body.innerHTML = body;
              lastBody.current = body;
            }
          }}
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
          style={{ width: widthMm * MM_PX, height: heightMm * MM_PX, transform: `scale(${scale})` }}
        />
        {/* Zone guides: where the header ends and the footer begins. */}
        <div className="pointer-events-none absolute border-b border-dashed border-sky-300/70" style={{ left: px(m.left), top: px(m.top), width: px(widthMm - m.left - m.right), height: px(p.header.heightMm) }} />
        <div className="pointer-events-none absolute border-t border-dashed border-sky-300/70" style={{ left: px(m.left), top: px(zoneTop("footer")), width: px(widthMm - m.left - m.right), height: px(p.footer.heightMm) }} />
        <div
          className={cn("absolute", selection?.kind === "block" && "bg-sky-400/5")}
          style={{ left: px(m.left), top: px(m.top + p.header.heightMm), width: px(widthMm - m.left - m.right), height: px(bodyMm) }}
          onPointerDown={() => onSelect({ kind: "page", page })}
        />
        {p.header.elements.map((el) => handle("header", el))}
        {p.footer.elements.map((el) => handle("footer", el))}
      </div>
    </div>
  );
}
