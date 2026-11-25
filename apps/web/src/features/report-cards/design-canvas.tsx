"use client";

import {
  AlignCenterIcon,
  AlignCenterHorizontalIcon,
  AlignCenterVerticalIcon,
  AlignEndHorizontalIcon,
  AlignEndVerticalIcon,
  AlignHorizontalSpaceAroundIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignStartHorizontalIcon,
  AlignStartVerticalIcon,
  AlignVerticalSpaceAroundIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BoldIcon,
  BringToFrontIcon,
  CopyIcon,
  GripVerticalIcon,
  ItalicIcon,
  LockIcon,
  MinusIcon,
  PlusIcon,
  SendToBackIcon,
  Trash2Icon,
  UnlockIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ReportCardDesign, ReportCardElement, ReportCardLeafBlock } from "@repo/contracts";
import { paperSize, renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";

import { cn } from "@/lib/utils";

import { RC } from "./copy";
import { MM_PX, round, type Align, type Selection, type Zone } from "./design-state";

/**
 * THE PAGE (ADR-080): the active page drawn by the same renderer that prints,
 * in an iframe loaded once and patched in place (no reload, no flicker), with
 * a layer on top that makes everything on it pickable:
 * - body blocks: hover shows the name and a small toolbar; click selects;
 *   drag one up or down to move it; a block the page cuts off shows red;
 * - marks tables: hover a column's heading to pick it, double-click to
 *   rename it, drag the line between two columns to share their width;
 * - header and footer elements: drag to move, side and corner handles to
 *   resize, snapping to the zone's edges and centre and to other elements
 *   (Alt turns snapping off), double-click a text to type into it.
 */

type Box = { x: number; y: number; w: number; h: number };
type Mode = "move" | "e" | "s" | "se";
type Drag = { zone: Zone; id: string; mode: Mode; startX: number; startY: number; box: Box };
type BlockRect = { id: string; row: string | null; x: number; y: number; w: number; h: number };
/** One printed heading cell, in the iframe's own pixels, with its table's box. */
type CellRect = { block: string; col: string; x: number; y: number; w: number; h: number; tx: number; ty: number; tw: number; th: number };
type ColGroup = { key: string; x: number; r: number; y: number; h: number };
type BlockSel = Extract<Selection, { kind: "block" }>;
type ColDrag = { sel: BlockSel; keys: string[]; start: number[]; k: number; startX: number; tw: number };
type BlockPress = { id: string; startX: number; startY: number; dragging: boolean };

const SNAP_MM = 1.5;
const MIN_COL_PCT = 4;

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
  canEdit: boolean;
  onFitScale?: (scale: number) => void;
  onSelect: (s: Selection) => void;
  onBeginChange: () => void;
  onMoveElement: (zone: Zone, id: string, box: Box) => void;
  onEditText: (zone: Zone, id: string, text: string) => void;
  /** Widths in % of the table: the subject column's and each design column's (undefined = unchanged). Live while dragging. */
  onColumnWidths: (sel: BlockSel, sub: number | undefined, cols: (number | undefined)[]) => void;
  onColumnLabel: (sel: BlockSel, index: number, label: string) => void;
  onMoveBlockTo: (id: string, to: number) => void;
  onBlockAction: (sel: BlockSel, action: "up" | "down" | "delete") => void;
  /** Other elements picked with Shift-click, in the selected element's zone. */
  multi: string[];
  onToggleMulti: (zone: Zone, id: string) => void;
  onPatchElement: (zone: Zone, id: string, patch: Partial<ReportCardElement>) => void;
  onElementAction: (zone: Zone, id: string, action: ElementAction) => void;
  onAlign: (zone: Zone, ids: string[], how: Align) => void;
};

export type ElementAction = "duplicate" | "delete" | "forward" | "backward";
type MenuBody = { kind: "element"; zone: Zone; el: ReportCardElement } | { kind: "block"; sel: BlockSel; top: boolean };
type Menu = { x: number; y: number } & MenuBody;

export function DesignCanvas(props: Props) {
  const { design, page, input, images, selection, zoom, canEdit, onFitScale, onSelect, onBeginChange, onMoveElement, onEditText } = props;
  const stage = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [space, setSpace] = useState({ w: 900, h: 700 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [guides, setGuides] = useState<{ x: number[]; y: number[]; zone: Zone } | null>(null);
  const [blocks, setBlocks] = useState<BlockRect[]>([]);
  const [cells, setCells] = useState<CellRect[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [hoverCol, setHoverCol] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ zone: Zone; id: string; text: string } | null>(null);
  const [editingCol, setEditingCol] = useState<{ sel: BlockSel; index: number; text: string; box: ColGroup } | null>(null);
  const [colDrag, setColDrag] = useState<ColDrag | null>(null);
  const [press, setPress] = useState<BlockPress | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);
  const openMenu = (e: React.MouseEvent, m: MenuBody) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ ...m, x: e.clientX, y: e.clientY });
  };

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
    const heads = [...doc.querySelectorAll<HTMLElement>("[data-col]")].flatMap((el) => {
      const owner = el.closest<HTMLElement>("[data-block]");
      const table = el.closest("table");
      if (!owner || !table) return [];
      const r = el.getBoundingClientRect();
      const t = table.getBoundingClientRect();
      return [{ block: owner.dataset.block!, col: el.dataset.col!, x: r.left, y: r.top, w: r.width, h: r.height, tx: t.left, ty: t.top, tw: t.width, th: t.height }];
    });
    // Only when they moved: a new array every frame would render forever.
    setBlocks((old) => (JSON.stringify(old) === JSON.stringify(list) ? old : list));
    setCells((old) => (JSON.stringify(old) === JSON.stringify(heads) ? old : heads));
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
      // Fonts arriving change the layout once more.
      void frame.current?.contentDocument?.fonts?.ready.then(measure);
    });
    // apply reads the latest html; scale is here so the picks re-measure after a zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, scale]);

  // ---- Geometry helpers (mm, inside the margins)
  const zoneTop = (zone: Zone) => (zone === "header" ? m.top : m.top + p.header.heightMm + bodyMm);
  const zoneH = (zone: Zone) => p[zone].heightMm;
  const bodyBottomPx = (m.top + p.header.heightMm + bodyMm) * MM_PX;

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

  // ---- Blocks: which is which, and where a dragged one would land
  const tops = blocks.filter((b) => !b.row);
  const blockSelOf = (b: BlockRect): BlockSel => (b.row ? { kind: "block", page, id: b.row, childId: b.id } : { kind: "block", page, id: b.id });
  const leafOf = (id: string): ReportCardLeafBlock | null => {
    for (const b of p.body) {
      if (b.id === id && b.type !== "row") return b;
      if (b.type === "row") for (const c of b.children) if (c.id === id) return c;
    }
    return null;
  };
  const dropIndex = (clientY: number) => {
    const top = sheet.current?.getBoundingClientRect().top ?? 0;
    const y = (clientY - top) / scale;
    return tops.filter((b) => b.y + b.h / 2 < y).length;
  };

  // ---- Columns of a table, grouped (a "sources" column prints as several)
  const groupsOf = (blockId: string): { groups: ColGroup[]; table: { x: number; y: number; w: number; h: number } | null } => {
    const mine = cells.filter((c) => c.block === blockId);
    const groups: ColGroup[] = [];
    for (const c of mine) {
      const g = groups.find((x) => x.key === c.col);
      if (g) g.r = Math.max(g.r, c.x + c.w);
      else groups.push({ key: c.col, x: c.x, r: c.x + c.w, y: c.y, h: c.h });
    }
    const t = mine[0];
    return { groups, table: t ? { x: t.tx, y: t.ty, w: t.tw, h: t.th } : null };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (colDrag) {
      const d = (((e.clientX - colDrag.startX) / scale) / colDrag.tw) * 100;
      const pair = colDrag.start[colDrag.k]! + colDrag.start[colDrag.k + 1]!;
      const left = Math.min(pair - MIN_COL_PCT, Math.max(MIN_COL_PCT, colDrag.start[colDrag.k]! + d));
      const now = colDrag.start.map((v, i) => (i === colDrag.k ? left : i === colDrag.k + 1 ? pair - left : v));
      emitWidths(colDrag.sel, colDrag.keys, now);
      return;
    }
    if (press) {
      const moved = Math.abs(e.clientY - press.startY) + Math.abs(e.clientX - press.startX) > 5;
      if (!press.dragging && moved && canEdit) setPress({ ...press, dragging: true });
      if (press.dragging || moved) setDropAt(dropIndex(e.clientY));
      return;
    }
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
    if (press?.dragging && dropAt !== null) {
      const from = tops.findIndex((b) => b.id === press.id);
      if (from >= 0 && dropAt !== from && dropAt !== from + 1) {
        onBeginChange();
        props.onMoveBlockTo(press.id, dropAt);
      }
    }
    setPress(null);
    setDropAt(null);
    setColDrag(null);
    setDrag(null);
    setGuides(null);
  };

  const emitWidths = (sel: BlockSel, keys: string[], pct: number[]) => {
    const n = leafOf(sel.childId ?? sel.id);
    const count = n?.type === "marks" ? n.columns.length : 0;
    const cols: (number | undefined)[] = Array.from({ length: count }, () => undefined);
    let sub: number | undefined;
    keys.forEach((k, i) => {
      if (k === "sub") sub = pct[i];
      else cols[Number(k)] = pct[i];
    });
    props.onColumnWidths(sel, sub, cols);
  };

  const commitEdit = () => {
    if (editing) onEditText(editing.zone, editing.id, editing.text);
    setEditing(null);
  };
  const commitCol = () => {
    if (editingCol) props.onColumnLabel(editingCol.sel, editingCol.index, editingCol.text);
    setEditingCol(null);
  };

  const handle = (zone: Zone, el: ReportCardElement) => {
    const selected = selection?.kind === "element" && selection.zone === zone && selection.id === el.id;
    const inMulti = selection?.kind === "element" && selection.zone === zone && props.multi.includes(el.id);
    const start = (mode: Mode) => (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (e.shiftKey && selection?.kind === "element" && selection.zone === zone && selection.id !== el.id) {
        props.onToggleMulti(zone, el.id);
        return;
      }
      onSelect({ kind: "element", page, zone, id: el.id });
      if (!canEdit || el.locked) return;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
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
        title={el.locked ? RC.lockedHint : el.type === "text" ? RC.hoverText : RC.hoverElement}
        className={cn("group absolute rounded-[2px] ring-sky-500/70 hover:ring-1", el.locked ? "cursor-pointer" : "cursor-move", selected && "ring-2 ring-sky-500 hover:ring-2", inMulti && "ring-2 ring-sky-400 ring-offset-1")}
        style={{ left: px(left), top: px(top), width: Math.max(px(el.w), 8), height: Math.max(px(el.h), 8) }}
        onPointerEnter={() => setHover(`el:${el.id}`)}
        onPointerLeave={() => setHover((h) => (h === `el:${el.id}` ? null : h))}
        onPointerDown={start("move")}
        onContextMenu={(e) => {
          onSelect({ kind: "element", page, zone, id: el.id });
          if (canEdit) openMenu(e, { kind: "element", zone, el });
        }}
        onDoubleClick={() => {
          if (el.type === "text" && canEdit) setEditing({ zone, id: el.id, text: el.text });
        }}
      >
        {el.locked && (selected || hover === `el:${el.id}`) ? <LockIcon className="absolute -top-2 -left-2 size-3.5 rounded-full bg-sky-500 p-0.5 text-white" /> : null}
        {drag?.id === el.id && drag.zone === zone ? (
          <span className="pointer-events-none absolute -bottom-5 left-0 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white tabular-nums">
            {drag.mode === "move" ? `x ${el.x} · y ${el.y} mm` : `${el.w} × ${el.h} mm`}
          </span>
        ) : null}
        {selected && canEdit && !el.locked ? (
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
  const selectedCol = selection?.kind === "block" && selection.column !== undefined ? String(selection.column) : null;
  const blockName = (id: string) => {
    const top = p.body.find((b) => b.id === id);
    const child = p.body.flatMap((b) => (b.type === "row" ? b.children : [])).find((c) => c.id === id);
    const b = top ?? child;
    return b ? RC.blockTitle[b.type as keyof typeof RC.blockTitle] : "";
  };
  const colName = (blockId: string, key: string) => {
    if (key === "sub") return RC.subjectColumn;
    const b = leafOf(blockId);
    const c = b?.type === "marks" ? b.columns[Number(key)] : undefined;
    return c ? c.label || RC.columns[c.kind] : "";
  };
  const cut = (b: BlockRect) => !b.row && b.h > 0 && b.y + b.h > bodyBottomPx + 2;
  const anyCut = tops.some(cut);
  // Tables whose columns are shown: the hovered one and the selected one.
  const liveTables = [...new Set([hover, selectedBlock].filter((x): x is string => !!x && leafOf(x)?.type === "marks"))];

  // ---- The bar over a picked element: text styling, order, lock — or, with several picked, aligning them.
  function elementBar() {
    if (selection?.kind !== "element" || !canEdit) return null;
    const zone = selection.zone;
    const el = p[zone].elements.find((e) => e.id === selection.id);
    if (!el) return null;
    const ids = [el.id, ...props.multi];
    const group = p[zone].elements.filter((e) => ids.includes(e.id));
    const top = Math.min(...group.map((e) => e.y));
    const left = Math.min(...group.map((e) => e.x));
    const set = (patch: Partial<ReportCardElement>) => props.onPatchElement(zone, el.id, patch);
    const bar = (children: React.ReactNode) => (
      <div
        className="bg-background absolute z-30 flex items-center gap-0.5 rounded-lg border p-0.5 shadow-md"
        style={{ left: px(m.left + left), top: Math.max(4, px(zoneTop(zone) + top) - 34) }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    );
    if (group.length > 1) {
      const a = (how: Align, label: string, Icon: typeof AlignLeftIcon) => (
        <MiniButton key={how} label={label} onClick={() => props.onAlign(zone, ids, how)}>
          <Icon />
        </MiniButton>
      );
      return bar(
        <>
          <span className="text-muted-foreground px-1.5 text-[11px]">{RC.picked(group.length)}</span>
          <Sep />
          {a("left", RC.alignLeft, AlignStartVerticalIcon)}
          {a("hcenter", RC.alignHCenter, AlignCenterVerticalIcon)}
          {a("right", RC.alignRight, AlignEndVerticalIcon)}
          <Sep />
          {a("top", RC.alignTop, AlignStartHorizontalIcon)}
          {a("vmiddle", RC.alignVMiddle, AlignCenterHorizontalIcon)}
          {a("bottom", RC.alignBottom, AlignEndHorizontalIcon)}
          {group.length > 2 ? (
            <>
              <Sep />
              {a("spreadX", RC.spreadX, AlignHorizontalSpaceAroundIcon)}
              {a("spreadY", RC.spreadY, AlignVerticalSpaceAroundIcon)}
            </>
          ) : null}
        </>,
      );
    }
    return bar(
      <>
        {el.type === "text" ? (
          <>
            <MiniButton label={RC.smaller} onClick={() => set({ sizePt: Math.max(4, el.sizePt - 1) })}>
              <MinusIcon />
            </MiniButton>
            <span className="w-7 text-center text-[11px] tabular-nums">{el.sizePt}</span>
            <MiniButton label={RC.bigger} onClick={() => set({ sizePt: Math.min(48, el.sizePt + 1) })}>
              <PlusIcon />
            </MiniButton>
            <Sep />
            <MiniButton label={RC.bold} pressed={el.bold} onClick={() => set({ bold: !el.bold })}>
              <BoldIcon />
            </MiniButton>
            <MiniButton label={RC.italic} pressed={el.italic} onClick={() => set({ italic: !el.italic })}>
              <ItalicIcon />
            </MiniButton>
            <Sep />
            {(
              [
                ["left", AlignLeftIcon],
                ["center", AlignCenterIcon],
                ["right", AlignRightIcon],
              ] as const
            ).map(([v, Icon]) => (
              <MiniButton key={v} label={RC.alignTo(v)} pressed={el.align === v} onClick={() => set({ align: v })}>
                <Icon />
              </MiniButton>
            ))}
            <Sep />
          </>
        ) : null}
        {el.type !== "image" ? (
          <label title={RC.colour} className="hover:bg-muted flex size-6 cursor-pointer items-center justify-center rounded">
            <span className="size-3.5 rounded-full border" style={{ background: el.color ?? design.style.text }} />
            <input type="color" className="sr-only" value={el.color ?? design.style.text} onChange={(e) => set({ color: e.target.value })} />
          </label>
        ) : null}
        <MiniButton label={RC.duplicate} onClick={() => props.onElementAction(zone, el.id, "duplicate")}>
          <CopyIcon />
        </MiniButton>
        <MiniButton label={el.locked ? RC.unlock : RC.lock} pressed={!!el.locked} onClick={() => set({ locked: !el.locked })}>
          {el.locked ? <LockIcon /> : <UnlockIcon />}
        </MiniButton>
        <MiniButton label={RC.remove} danger onClick={() => props.onElementAction(zone, el.id, "delete")}>
          <Trash2Icon />
        </MiniButton>
      </>,
    );
  }

  const contextMenu = menu ? (
    <div
      className="bg-popover text-popover-foreground fixed z-50 w-48 rounded-lg border p-1 shadow-lg"
      style={{ left: Math.min(menu.x, (typeof window === "undefined" ? 2000 : window.innerWidth) - 200), top: menu.y }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => setMenu(null)}
    >
      {menu.kind === "element" ? (
        <>
          <MenuItem label={RC.duplicate} keys="Ctrl+D" onClick={() => props.onElementAction(menu.zone, menu.el.id, "duplicate")}>
            <CopyIcon />
          </MenuItem>
          <MenuItem label={RC.bringForward} onClick={() => props.onElementAction(menu.zone, menu.el.id, "forward")}>
            <BringToFrontIcon />
          </MenuItem>
          <MenuItem label={RC.sendBackward} onClick={() => props.onElementAction(menu.zone, menu.el.id, "backward")}>
            <SendToBackIcon />
          </MenuItem>
          <MenuItem label={menu.el.locked ? RC.unlock : RC.lock} onClick={() => props.onPatchElement(menu.zone, menu.el.id, { locked: !menu.el.locked })}>
            {menu.el.locked ? <UnlockIcon /> : <LockIcon />}
          </MenuItem>
          <div className="bg-border my-1 h-px" />
          <MenuItem label={RC.remove} keys="Del" danger onClick={() => props.onElementAction(menu.zone, menu.el.id, "delete")}>
            <Trash2Icon />
          </MenuItem>
        </>
      ) : (
        <>
          {menu.top ? (
            <>
              <MenuItem label={RC.up} onClick={() => props.onBlockAction(menu.sel, "up")}>
                <ArrowUpIcon />
              </MenuItem>
              <MenuItem label={RC.down} onClick={() => props.onBlockAction(menu.sel, "down")}>
                <ArrowDownIcon />
              </MenuItem>
              <div className="bg-border my-1 h-px" />
            </>
          ) : null}
          <MenuItem label={RC.remove} keys="Del" danger onClick={() => props.onBlockAction(menu.sel, "delete")}>
            <Trash2Icon />
          </MenuItem>
        </>
      )}
    </div>
  ) : null;

  return (
    <div ref={stage} className="relative h-full w-full overflow-auto" onPointerDown={() => onSelect({ kind: "page", page })}>
      {contextMenu}
      <div className="flex min-h-full min-w-full items-start justify-center p-8">
        <div
          ref={sheet}
          className={cn("relative shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,.2),0_12px_40px_rgba(0,0,0,.18)]", press?.dragging && "cursor-grabbing", colDrag && "cursor-col-resize")}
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
            const on = selectedBlock === b.id && selectedCol === null;
            const lifted = press?.dragging && press.id === b.id;
            const isCut = cut(b);
            return (
              <div
                key={b.id}
                className={cn(
                  "absolute rounded-[3px]",
                  canEdit ? "cursor-grab" : "cursor-pointer",
                  isCut ? "ring-2 ring-red-500" : on ? "ring-2 ring-violet-500" : hover === b.id ? "ring-1 ring-violet-400/80" : "",
                  lifted && "bg-violet-500/10",
                )}
                style={{ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: Math.max(b.h * scale, 6) }}
                onPointerEnter={() => setHover(b.id)}
                onPointerLeave={() => setHover((h) => (h === b.id ? null : h))}
                onContextMenu={(e) => {
                  onSelect(blockSelOf(b));
                  if (canEdit) openMenu(e, { kind: "block", sel: blockSelOf(b), top: !b.row });
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  onSelect(blockSelOf(b));
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setPress({ id: b.row ?? b.id, startX: e.clientX, startY: e.clientY, dragging: false });
                }}
              >
                {on || hover === b.id || isCut ? (
                  <span className={cn("pointer-events-none absolute -top-5 left-0 flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white", isCut ? "bg-red-500" : on ? "bg-violet-500" : "bg-violet-400")}>
                    {canEdit && !b.row ? <GripVerticalIcon className="size-3" /> : null}
                    {blockName(b.id)}
                    {isCut ? ` · ${RC.cutOff}` : canEdit && !b.row && hover === b.id && !on ? ` · ${RC.dragToMove}` : ""}
                  </span>
                ) : null}
                {/* The cut-off part, striped */}
                {isCut ? (
                  <span
                    className="pointer-events-none absolute right-0 left-0 bg-[repeating-linear-gradient(135deg,rgba(239,68,68,.25)_0_4px,transparent_4px_8px)]"
                    style={{ top: Math.max(0, (bodyBottomPx - b.y) * scale), bottom: 0 }}
                  />
                ) : null}
                {/* Hover toolbar: up, down, delete */}
                {canEdit && (on || hover === b.id) && !press?.dragging ? (
                  <span className="bg-background absolute -top-6 right-0 flex items-center rounded-md border shadow-sm" onPointerDown={(e) => e.stopPropagation()}>
                    {!b.row ? (
                      <>
                        <MiniButton label={RC.up} onClick={() => props.onBlockAction(blockSelOf(b), "up")}>
                          <ArrowUpIcon />
                        </MiniButton>
                        <MiniButton label={RC.down} onClick={() => props.onBlockAction(blockSelOf(b), "down")}>
                          <ArrowDownIcon />
                        </MiniButton>
                      </>
                    ) : null}
                    <MiniButton label={RC.remove} danger onClick={() => props.onBlockAction(blockSelOf(b), "delete")}>
                      <Trash2Icon />
                    </MiniButton>
                  </span>
                ) : null}
              </div>
            );
          })}

          {/* Where the page cuts the body off */}
          {anyCut ? (
            <div className="pointer-events-none absolute border-t-2 border-dashed border-red-500" style={{ left: px(m.left), top: bodyBottomPx * scale, width: px(innerW) }}>
              <span className="absolute -top-2.5 right-0 translate-x-full rounded bg-red-500 px-1 text-[10px] font-medium text-white">{RC.pageEnds}</span>
            </div>
          ) : null}

          {/* Where a dragged block lands */}
          {press?.dragging && dropAt !== null && tops.length ? (
            <div
              className="pointer-events-none absolute h-0.5 rounded bg-violet-500 shadow-[0_0_0_2px_rgba(139,92,246,.25)]"
              style={{ left: px(m.left), width: px(innerW), top: (dropAt < tops.length ? tops[dropAt]!.y - 3 : tops[tops.length - 1]!.y + tops[tops.length - 1]!.h + 3) * scale }}
            />
          ) : null}

          {/* Marks tables' columns: headings to pick, lines to drag */}
          {liveTables.map((blockId) => {
            const { groups, table } = groupsOf(blockId);
            if (!table) return null;
            const rect = blocks.find((b) => b.id === blockId);
            const sel = rect ? blockSelOf(rect) : ({ kind: "block", page, id: blockId } as BlockSel);
            return (
              <div key={`cols-${blockId}`}>
                {groups.map((g) => {
                  const picked = selectedBlock === blockId && selectedCol === g.key;
                  const hovered = hoverCol === `${blockId}:${g.key}`;
                  return (
                    <div key={g.key}>
                      {picked ? <div className="pointer-events-none absolute rounded-[2px] bg-emerald-500/10 ring-2 ring-emerald-500" style={{ left: g.x * scale, top: table.y * scale, width: (g.r - g.x) * scale, height: table.h * scale }} /> : null}
                      <div
                        role="button"
                        aria-label={`${RC.column}: ${colName(blockId, g.key)}`}
                        className={cn("absolute cursor-pointer rounded-[2px]", hovered && !picked && "bg-emerald-500/10 ring-1 ring-emerald-500/70")}
                        style={{ left: g.x * scale, top: g.y * scale, width: (g.r - g.x) * scale, height: Math.max(g.h * scale, 8) }}
                        onPointerEnter={() => {
                          setHover(blockId);
                          setHoverCol(`${blockId}:${g.key}`);
                        }}
                        onPointerLeave={() => setHoverCol((h) => (h === `${blockId}:${g.key}` ? null : h))}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSelect({ ...sel, column: g.key === "sub" ? "sub" : Number(g.key) });
                        }}
                        onDoubleClick={() => {
                          const b = leafOf(blockId);
                          if (!canEdit || g.key === "sub" || b?.type !== "marks") return;
                          const c = b.columns[Number(g.key)];
                          if (!c || c.kind === "sources" || c.kind === "terms") return;
                          setEditingCol({ sel, index: Number(g.key), text: c.label, box: g });
                        }}
                      >
                        {hovered || picked ? (
                          <span className={cn("pointer-events-none absolute -top-5 left-0 rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white", picked ? "bg-emerald-600" : "bg-emerald-500")}>
                            {colName(blockId, g.key)}
                            {hovered && !picked ? ` · ${RC.clickToEdit}` : ""}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {canEdit
                  ? groups.slice(0, -1).map((g, k) => {
                      const active = colDrag?.sel.id === sel.id && colDrag.sel.childId === sel.childId && colDrag.k === k;
                      return (
                        <div
                          key={`grip-${g.key}`}
                          title={RC.dragWidth}
                          className="group/grip absolute z-10 flex cursor-col-resize justify-center"
                          style={{ left: g.r * scale - 4, top: table.y * scale, width: 8, height: table.h * scale }}
                          onPointerEnter={() => setHover(blockId)}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                            onSelect(sel);
                            onBeginChange();
                            setColDrag({ sel, keys: groups.map((x) => x.key), start: groups.map((x) => ((x.r - x.x) / table.w) * 100), k, startX: e.clientX, tw: table.w });
                          }}
                        >
                          <span className={cn("h-full w-0.5 rounded bg-sky-500 transition-opacity", active ? "opacity-100" : "opacity-0 group-hover/grip:opacity-100")} />
                          {active ? (
                            <span className="pointer-events-none absolute -top-5 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white tabular-nums">
                              {Math.round(((g.r - g.x) / table.w) * 100)}% · {Math.round(((groups[k + 1]!.r - groups[k + 1]!.x) / table.w) * 100)}%
                            </span>
                          ) : null}
                        </div>
                      );
                    })
                  : null}
              </div>
            );
          })}

          {p.header.elements.map((el) => handle("header", el))}
          {p.footer.elements.map((el) => handle("footer", el))}

          {selection?.kind === "element" && !drag && !editing ? elementBar() : null}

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
          {editingCol ? (
            <input
              autoFocus
              aria-label={RC.heading}
              placeholder={RC.headingPlaceholder}
              className="absolute z-20 rounded-[2px] border-0 bg-white px-1 text-center text-black ring-2 ring-emerald-500 outline-none"
              style={{ left: editingCol.box.x * scale, top: editingCol.box.y * scale, width: Math.max((editingCol.box.r - editingCol.box.x) * scale, 70), height: Math.max(editingCol.box.h * scale, 18), fontSize: 11 * scale }}
              value={editingCol.text}
              onChange={(e) => setEditingCol({ ...editingCol, text: e.target.value })}
              onBlur={commitCol}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitCol();
                if (e.key === "Escape") setEditingCol(null);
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

function MenuItem({ label, keys, onClick, danger, children }: { label: string; keys?: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs [&_svg]:size-3.5", danger ? "text-destructive hover:bg-destructive/10" : "hover:bg-muted")}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      {children}
      <span className="flex-1">{label}</span>
      {keys ? <span className="text-muted-foreground">{keys}</span> : null}
    </button>
  );
}

function Sep() {
  return <span className="bg-border mx-0.5 h-4 w-px" />;
}

function MiniButton({ label, onClick, danger, pressed, children }: { label: string; onClick: () => void; danger?: boolean; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      className={cn("text-muted-foreground flex size-6 items-center justify-center rounded [&_svg]:size-3.5", pressed && "bg-primary/10 text-primary", danger ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-muted hover:text-foreground")}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
