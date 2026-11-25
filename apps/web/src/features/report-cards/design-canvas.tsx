"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ReportCardDesign, ReportCardElement } from "@repo/contracts";
import { paperSize, renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";

import { cn } from "@/lib/utils";

import { RC } from "./copy";
import { MM_PX, round, type Selection, type Zone } from "./design-state";

/**
 * THE PAGE (ADR-080): the active page drawn by the same renderer that prints,
 * in an iframe loaded once and patched in place (no reload, no flicker), with
 * a layer on top that makes everything on it pickable:
 * - body blocks: hover outline and name; click to select;
 * - header and footer elements: drag to move, side and corner handles to
 *   resize, snapping to the zone's edges and centre and to other elements
 *   (Alt turns snapping off), double-click a text to type into it.
 */

type Box = { x: number; y: number; w: number; h: number };
type Mode = "move" | "e" | "s" | "se";
type Drag = { zone: Zone; id: string; mode: Mode; startX: number; startY: number; box: Box };
type BlockRect = { id: string; row: string | null; x: number; y: number; w: number; h: number };

const SNAP_MM = 1.5;

function between(html: string, tag: "head" | "body") {
  const open = html.indexOf(`<${tag}>`);
  const close = html.lastIndexOf(`</${tag}>`);
  return open < 0 || close < 0 ? "" : html.slice(open + tag.length + 2, close);
}

type Props = {
  design: ReportCardDesign;
  page: number;
  input: RenderInput;
  images: Record<string, string>;
  selection: Selection;
  /** "fit" scales the page to the space; a number is a zoom factor (1 = actual size on screen). */
  zoom: "fit" | number;
  onFitScale?: (scale: number) => void;
  onSelect: (s: Selection) => void;
  onBeginChange: () => void;
  onMoveElement: (zone: Zone, id: string, box: Box) => void;
  onEditText: (zone: Zone, id: string, text: string) => void;
};

export function DesignCanvas({ design, page, input, images, selection, zoom, onFitScale, onSelect, onBeginChange, onMoveElement, onEditText }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [space, setSpace] = useState({ w: 900, h: 700 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [guides, setGuides] = useState<{ x: number[]; y: number[]; zone: Zone } | null>(null);
  const [blocks, setBlocks] = useState<BlockRect[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ zone: Zone; id: string; text: string } | null>(null);

  const { widthMm, heightMm } = paperSize(design);
  const p = design.pages[page]!;
  const m = design.paper.margins;
  const innerW = widthMm - m.left - m.right;
  const bodyMm = heightMm - m.top - m.bottom - p.header.heightMm - p.footer.heightMm;

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSpace({ w: entry!.contentRect.width, h: entry!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitScale = Math.max(0.25, Math.min((space.w - 64) / (widthMm * MM_PX), (space.h - 64) / (heightMm * MM_PX)));
  const scale = zoom === "fit" ? fitScale : zoom;
  useEffect(() => onFitScale?.(fitScale), [fitScale, onFitScale]);
  const px = (mm: number) => mm * MM_PX * scale;

  const html = useMemo(() => renderReportCards({ ...design, pages: [p] }, [input], { images, showGuide: true }).html, [design, p, input, images]);

  // ---- The page: loaded once, then patched in place, at most once a frame.
  const [firstHtml] = useState(html);
  const lastHead = useRef<string>(between(firstHtml, "head"));
  const lastBody = useRef<string>("");
  const pending = useRef<number | null>(null);
  const measure = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const list = [...doc.querySelectorAll<HTMLElement>("[data-block]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.block!, row: el.dataset.row ?? null, x: r.left, y: r.top, w: r.width, h: r.height };
    });
    // Only when they moved: a new array every frame would render forever.
    setBlocks((old) => (JSON.stringify(old) === JSON.stringify(list) ? old : list));
  };
  const apply = () => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    const head = between(html, "head");
    const body = between(html, "body");
    if (lastHead.current !== head) {
      doc.head.innerHTML = head;
      lastHead.current = head;
    }
    if (lastBody.current !== body) {
      doc.body.innerHTML = body;
      lastBody.current = body;
    }
    measure();
  };
  useLayoutEffect(() => {
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(() => {
      pending.current = null;
      apply();
    });
    // apply reads the latest html; scale is here so the picks re-measure after a zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, scale]);

  // ---- Geometry helpers (mm, inside the margins)
  const zoneTop = (zone: Zone) => (zone === "header" ? m.top : m.top + p.header.heightMm + bodyMm);
  const zoneH = (zone: Zone) => p[zone].heightMm;

  const snap = (zone: Zone, id: string, box: Box, mode: Mode, free: boolean) => {
    if (free) return { box, gx: [] as number[], gy: [] as number[] };
    const others = p[zone].elements.filter((e) => e.id !== id);
    const xs = [0, innerW / 2, innerW, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])];
    const ys = [0, zoneH(zone) / 2, zoneH(zone), ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])];
    const gx: number[] = [];
    const gy: number[] = [];
    const out = { ...box };
    const best = (points: number[], edges: number[]) => {
      let hit: { delta: number; line: number } | null = null;
      for (const edge of edges) for (const pt of points) {
        const delta = pt - edge;
        if (Math.abs(delta) <= SNAP_MM && (!hit || Math.abs(delta) < Math.abs(hit.delta))) hit = { delta, line: pt };
      }
      return hit;
    };
    if (mode === "move") {
      const hx = best(xs, [box.x, box.x + box.w / 2, box.x + box.w]);
      if (hx) { out.x = round(box.x + hx.delta); gx.push(hx.line); }
      const hy = best(ys, [box.y, box.y + box.h / 2, box.y + box.h]);
      if (hy) { out.y = round(box.y + hy.delta); gy.push(hy.line); }
    } else {
      if (mode !== "s") {
        const hx = best(xs, [box.x + box.w]);
        if (hx) { out.w = round(box.w + hx.delta); gx.push(hx.line); }
      }
      if (mode !== "e") {
        const hy = best(ys, [box.y + box.h]);
        if (hy) { out.h = round(box.h + hy.delta); gy.push(hy.line); }
      }
    }
    return { box: out, gx, gy };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / (MM_PX * scale);
    const dy = (e.clientY - drag.startY) / (MM_PX * scale);
    const b = drag.box;
    const raw: Box =
      drag.mode === "move"
        ? { ...b, x: round(Math.max(0, b.x + dx)), y: round(Math.max(0, b.y + dy)) }
        : { ...b, w: drag.mode === "s" ? b.w : round(Math.max(1, b.w + dx)), h: drag.mode === "e" ? b.h : round(Math.max(0, b.h + dy)) };
    const s = snap(drag.zone, drag.id, raw, drag.mode, e.altKey);
    setGuides(s.gx.length || s.gy.length ? { x: s.gx, y: s.gy, zone: drag.zone } : null);
    onMoveElement(drag.zone, drag.id, s.box);
  };
  const endDrag = () => {
    setDrag(null);
    setGuides(null);
  };

  const commitEdit = () => {
    if (editing) onEditText(editing.zone, editing.id, editing.text);
    setEditing(null);
  };

  const handle = (zone: Zone, el: ReportCardElement) => {
    const selected = selection?.kind === "element" && selection.zone === zone && selection.id === el.id;
    const start = (mode: Mode) => (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      onSelect({ kind: "element", page, zone, id: el.id });
      onBeginChange();
      setDrag({ zone, id: el.id, mode, startX: e.clientX, startY: e.clientY, box: { x: el.x, y: el.y, w: el.w, h: el.h } });
    };
    const top = zoneTop(zone) + el.y;
    const left = m.left + el.x;
    return (
      <div
        key={`${zone}-${el.id}`}
        role="button"
        aria-label={el.type === "text" ? `Text: ${el.field === "custom" ? el.text : el.field}` : el.type}
        className={cn("group absolute cursor-move rounded-[2px] ring-sky-500/70 hover:ring-1", selected && "ring-2 ring-sky-500 hover:ring-2")}
        style={{ left: px(left), top: px(top), width: Math.max(px(el.w), 8), height: Math.max(px(el.h), 8) }}
        onPointerDown={start("move")}
        onDoubleClick={() => {
          if (el.type === "text") setEditing({ zone, id: el.id, text: el.text });
        }}
      >
        {selected ? (
          <>
            <span className="absolute top-1/2 -right-1.5 h-4 w-2 -translate-y-1/2 cursor-ew-resize rounded-sm border border-white bg-sky-500" onPointerDown={start("e")} />
            <span className="absolute -bottom-1.5 left-1/2 h-2 w-4 -translate-x-1/2 cursor-ns-resize rounded-sm border border-white bg-sky-500" onPointerDown={start("s")} />
            <span className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-sky-500" onPointerDown={start("se")} />
          </>
        ) : null}
      </div>
    );
  };

  const editingEl = editing ? p[editing.zone].elements.find((e) => e.id === editing.id) : null;
  const selectedBlock = selection?.kind === "block" ? (selection.childId ?? selection.id) : null;
  const blockName = (id: string) => {
    const top = p.body.find((b) => b.id === id);
    const child = p.body.flatMap((b) => (b.type === "row" ? b.children : [])).find((c) => c.id === id);
    const b = top ?? child;
    return b ? RC.blockTitle[b.type as keyof typeof RC.blockTitle] : "";
  };

  return (
    <div ref={stage} className="relative h-full w-full overflow-auto" onPointerDown={() => onSelect({ kind: "page", page })}>
      <div className="flex min-h-full min-w-full items-start justify-center p-8">
        <div
          className="relative shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,.2),0_12px_40px_rgba(0,0,0,.18)]"
          style={{ width: px(widthMm), height: px(heightMm) }}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <iframe
            ref={frame}
            title="Report card preview"
            srcDoc={firstHtml}
            onLoad={() => {
              lastBody.current = between(firstHtml, "body");
              apply();
            }}
            className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
            style={{ width: widthMm * MM_PX, height: heightMm * MM_PX, transform: `scale(${scale})` }}
          />

          {/* The zones, faint: where the header ends and the footer begins. */}
          <div className="pointer-events-none absolute border-b border-dashed border-sky-400/40" style={{ left: px(m.left), top: px(m.top), width: px(innerW), height: px(p.header.heightMm) }} />
          <div className="pointer-events-none absolute border-t border-dashed border-sky-400/40" style={{ left: px(m.left), top: px(zoneTop("footer")), width: px(innerW), height: px(p.footer.heightMm) }} />

          {/* Body blocks: pick them on the page. A row's children sit above the row. */}
          <div className="absolute" style={{ left: px(m.left), top: px(m.top + p.header.heightMm), width: px(innerW), height: px(bodyMm) }} onPointerDown={() => onSelect({ kind: "page", page })} />
          {[...blocks].sort((a, b) => (a.row ? 1 : 0) - (b.row ? 1 : 0)).map((b) => {
            const on = selectedBlock === b.id;
            return (
              <div
                key={b.id}
                className={cn("absolute cursor-pointer rounded-[3px]", on ? "ring-2 ring-violet-500" : hover === b.id ? "ring-1 ring-violet-400/80" : "")}
                style={{ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: Math.max(b.h * scale, 6) }}
                onPointerEnter={() => setHover(b.id)}
                onPointerLeave={() => setHover((h) => (h === b.id ? null : h))}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelect(b.row ? { kind: "block", page, id: b.row, childId: b.id } : { kind: "block", page, id: b.id });
                }}
              >
                {on || hover === b.id ? (
                  <span className={cn("absolute -top-5 left-0 rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white", on ? "bg-violet-500" : "bg-violet-400")}>{blockName(b.id)}</span>
                ) : null}
              </div>
            );
          })}

          {p.header.elements.map((el) => handle("header", el))}
          {p.footer.elements.map((el) => handle("footer", el))}

          {/* Snap guides */}
          {guides
            ? [
                ...guides.x.map((x) => <div key={`x${x}`} className="pointer-events-none absolute w-px bg-pink-500" style={{ left: px(m.left + x), top: px(zoneTop(guides.zone)), height: px(zoneH(guides.zone)) }} />),
                ...guides.y.map((y) => <div key={`y${y}`} className="pointer-events-none absolute h-px bg-pink-500" style={{ top: px(zoneTop(guides.zone) + y), left: px(m.left), width: px(innerW) }} />),
              ]
            : null}

          {/* Typing on the page */}
          {editing && editingEl ? (
            <textarea
              autoFocus
              aria-label={RC.text}
              className="absolute resize-none rounded-[2px] border-0 bg-white p-0 text-black ring-2 ring-sky-500 outline-none"
              style={{
                left: px(m.left + editingEl.x),
                top: px(zoneTop(editing.zone) + editingEl.y),
                width: Math.max(px(editingEl.w), 80),
                height: Math.max(px(editingEl.h), 20),
                fontSize: editingEl.type === "text" ? editingEl.sizePt * 1.333 * scale : 12,
                lineHeight: 1.2,
                textAlign: editingEl.type === "text" ? editingEl.align : "left",
              }}
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitEdit();
                }
                if (e.key === "Escape") setEditing(null);
                e.stopPropagation();
              }}
              onPointerDown={(e) => e.stopPropagation()}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
