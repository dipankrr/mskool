import type {
  ReportCardBlock,
  ReportCardDesign,
  ReportCardElement,
  ReportCardLeafBlock,
  ReportCardPage,
} from "@repo/contracts";

/**
 * Pure edits on a design, for the editor (ADR-080). Every edit returns a new
 * design; the editor keeps them on an undo stack. Nothing here knows about
 * React or the network.
 */

export type Zone = "header" | "footer";

export type Selection =
  | { kind: "element"; page: number; zone: Zone; id: string }
  /** `column`: one column of a marks table, by its place in the design ("sub" = the subject names). */
  | { kind: "block"; page: number; id: string; childId?: string; column?: number | "sub" }
  | { kind: "page"; page: number }
  | { kind: "style" }
  | null;

export const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
export const MM_PX = 96 / 25.4;
export const round = (mm: number) => Math.round(mm * 2) / 2;

const mapPage = (design: ReportCardDesign, page: number, f: (p: ReportCardPage) => ReportCardPage): ReportCardDesign => ({
  ...design,
  pages: design.pages.map((p, i) => (i === page ? f(p) : p)),
});

// ---- Elements

export function elementsOf(design: ReportCardDesign, page: number, zone: Zone) {
  return design.pages[page]?.[zone].elements ?? [];
}

export function findElement(design: ReportCardDesign, sel: Extract<Selection, { kind: "element" }>) {
  return elementsOf(design, sel.page, sel.zone).find((e) => e.id === sel.id) ?? null;
}

export function updateElement(design: ReportCardDesign, page: number, zone: Zone, id: string, patch: Partial<ReportCardElement>): ReportCardDesign {
  return mapPage(design, page, (p) => ({
    ...p,
    [zone]: { ...p[zone], elements: p[zone].elements.map((e) => (e.id === id ? ({ ...e, ...patch } as ReportCardElement) : e)) },
  }));
}

export function addElement(design: ReportCardDesign, page: number, zone: Zone, el: ReportCardElement): ReportCardDesign {
  return mapPage(design, page, (p) => ({ ...p, [zone]: { ...p[zone], elements: [...p[zone].elements, el] } }));
}

export function removeElement(design: ReportCardDesign, page: number, zone: Zone, id: string): ReportCardDesign {
  return mapPage(design, page, (p) => ({ ...p, [zone]: { ...p[zone], elements: p[zone].elements.filter((e) => e.id !== id) } }));
}

export function newElement(type: ReportCardElement["type"], zoneWidthMm: number): ReportCardElement {
  const base = { id: newId(type), x: 0, y: 0 };
  switch (type) {
    case "text":
      return { ...base, type, field: "custom", text: "Text", w: 60, h: 6, sizePt: 10, bold: false, italic: false, align: "left" };
    case "image":
      return { ...base, type, source: "logo", w: 20, h: 20, fit: "contain", radiusMm: 0 };
    case "line":
      return { ...base, type, w: Math.min(80, zoneWidthMm), h: 0, thicknessPt: 0.75 };
    case "box":
      return { ...base, type, w: 60, h: 20, borderPt: 0.75, radiusMm: 0, fill: null };
  }
}

/** Draw order within a zone: later is on top. */
export function reorderElement(design: ReportCardDesign, page: number, zone: Zone, id: string, by: -1 | 1): ReportCardDesign {
  return mapPage(design, page, (p) => {
    const list = [...p[zone].elements];
    const i = list.findIndex((e) => e.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return p;
    [list[i], list[j]] = [list[j]!, list[i]!];
    return { ...p, [zone]: { ...p[zone], elements: list } };
  });
}

export type Align = "left" | "hcenter" | "right" | "top" | "vmiddle" | "bottom" | "spreadX" | "spreadY";

/** Lines several elements up on the first one's edge (or spreads them evenly between the outer two). */
export function alignElements(design: ReportCardDesign, page: number, zone: Zone, ids: string[], how: Align): ReportCardDesign {
  const els = elementsOf(design, page, zone).filter((e) => ids.includes(e.id) && !e.locked);
  if (els.length < 2) return design;
  const minX = Math.min(...els.map((e) => e.x));
  const maxR = Math.max(...els.map((e) => e.x + e.w));
  const minY = Math.min(...els.map((e) => e.y));
  const maxB = Math.max(...els.map((e) => e.y + e.h));
  const at = new Map<string, Partial<ReportCardElement>>();
  if (how === "spreadX" || how === "spreadY") {
    const horiz = how === "spreadX";
    const sorted = [...els].sort((a, b) => (horiz ? a.x - b.x : a.y - b.y));
    const total = sorted.reduce((n, e) => n + (horiz ? e.w : e.h), 0);
    const gap = ((horiz ? maxR - minX : maxB - minY) - total) / (sorted.length - 1);
    let cur = horiz ? minX : minY;
    for (const e of sorted) {
      at.set(e.id, horiz ? { x: round(cur) } : { y: round(cur) });
      cur += (horiz ? e.w : e.h) + gap;
    }
  } else {
    for (const e of els) {
      const patch =
        how === "left" ? { x: minX }
        : how === "right" ? { x: round(maxR - e.w) }
        : how === "hcenter" ? { x: round((minX + maxR) / 2 - e.w / 2) }
        : how === "top" ? { y: minY }
        : how === "bottom" ? { y: round(maxB - e.h) }
        : { y: round((minY + maxB) / 2 - e.h / 2) };
      at.set(e.id, patch);
    }
  }
  return mapPage(design, page, (p) => ({
    ...p,
    [zone]: { ...p[zone], elements: p[zone].elements.map((e) => (at.has(e.id) ? ({ ...e, ...at.get(e.id) } as ReportCardElement) : e)) },
  }));
}

// ---- Blocks

export function findBlock(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>): ReportCardBlock | ReportCardLeafBlock | null {
  const block = design.pages[sel.page]?.body.find((b) => b.id === sel.id) ?? null;
  if (!block || !sel.childId) return block;
  return block.type === "row" ? (block.children.find((c) => c.id === sel.childId) ?? null) : null;
}

export function updateBlock(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>, patch: Partial<ReportCardBlock> | Partial<ReportCardLeafBlock>): ReportCardDesign {
  return mapPage(design, sel.page, (p) => ({
    ...p,
    body: p.body.map((b) => {
      if (b.id !== sel.id) return b;
      if (!sel.childId) return { ...b, ...patch } as ReportCardBlock;
      if (b.type !== "row") return b;
      return { ...b, children: b.children.map((c) => (c.id === sel.childId ? ({ ...c, ...patch } as ReportCardLeafBlock) : c)) };
    }),
  }));
}

export function moveBlock(design: ReportCardDesign, page: number, id: string, by: -1 | 1): ReportCardDesign {
  return mapPage(design, page, (p) => {
    const i = p.body.findIndex((b) => b.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= p.body.length) return p;
    const body = [...p.body];
    [body[i], body[j]] = [body[j]!, body[i]!];
    return { ...p, body };
  });
}

/** Takes a block out and puts it back at  (its place among the body's blocks, counted before the move). */
export function moveBlockTo(design: ReportCardDesign, page: number, id: string, to: number): ReportCardDesign {
  return mapPage(design, page, (p) => {
    const i = p.body.findIndex((b) => b.id === id);
    if (i < 0) return p;
    const at = to > i ? to - 1 : to;
    if (at === i) return p;
    const body = p.body.filter((b) => b.id !== id);
    body.splice(Math.max(0, Math.min(at, body.length)), 0, p.body[i]!);
    return { ...p, body };
  });
}

type MarksBlock = Extract<ReportCardLeafBlock, { type: "marks" }>;

/** The marks table a block selection points at, or null. */
export function findMarks(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>): MarksBlock | null {
  const b = findBlock(design, sel);
  return b?.type === "marks" ? b : null;
}

/** Sets a table's column widths (% of the table) at once: the subject column's and each design column's (undefined = leave it). */
export function setColumnWidths(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>, sub: number | null | undefined, cols: (number | null | undefined)[]): ReportCardDesign {
  const t = findMarks(design, sel);
  if (!t) return design;
  const pct = (n: number | null | undefined, old: number | null | undefined) => (n === undefined ? old : n === null ? null : Math.round(n * 10) / 10);
  return updateBlock(design, { ...sel, column: undefined }, {
    subjectWidthPct: pct(sub, t.subjectWidthPct),
    columns: t.columns.map((c, i) => ({ ...c, widthPct: pct(cols[i], c.widthPct) })),
  } as Partial<ReportCardLeafBlock>);
}

export function updateColumn(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>, index: number, patch: Partial<MarksBlock["columns"][number]>): ReportCardDesign {
  const t = findMarks(design, sel);
  if (!t) return design;
  return updateBlock(design, sel, { columns: t.columns.map((c, i) => (i === index ? { ...c, ...patch } : c)) } as Partial<ReportCardLeafBlock>);
}

export function removeColumn(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>, index: number): ReportCardDesign {
  const t = findMarks(design, sel);
  if (!t || t.columns.length < 2) return design;
  return updateBlock(design, sel, { columns: t.columns.filter((_, i) => i !== index) } as Partial<ReportCardLeafBlock>);
}

export function moveColumn(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>, index: number, by: -1 | 1): ReportCardDesign {
  const t = findMarks(design, sel);
  const j = index + by;
  if (!t || j < 0 || j >= t.columns.length) return design;
  const columns = [...t.columns];
  [columns[index], columns[j]] = [columns[j]!, columns[index]!];
  return updateBlock(design, sel, { columns } as Partial<ReportCardLeafBlock>);
}

export function removeBlock(design: ReportCardDesign, sel: Extract<Selection, { kind: "block" }>): ReportCardDesign {
  return mapPage(design, sel.page, (p) => ({
    ...p,
    body: sel.childId
      ? p.body.flatMap((b) => {
          if (b.id !== sel.id || b.type !== "row") return [b];
          const children = b.children.filter((c) => c.id !== sel.childId);
          // A row left with one block is just that block.
          return children.length === 0 ? [] : children.length === 1 ? [children[0]!] : [{ ...b, children }];
        })
      : p.body.filter((b) => b.id !== sel.id),
  }));
}

export function addBlock(design: ReportCardDesign, page: number, block: ReportCardBlock, afterId?: string): ReportCardDesign {
  return mapPage(design, page, (p) => {
    const i = afterId ? p.body.findIndex((b) => b.id === afterId) : -1;
    const body = [...p.body];
    body.splice(i < 0 ? body.length : i + 1, 0, block);
    return { ...p, body };
  });
}

/** Puts a block into a row beside the given one (or joins its row). */
export function addBeside(design: ReportCardDesign, page: number, id: string, child: ReportCardLeafBlock): ReportCardDesign {
  return mapPage(design, page, (p) => ({
    ...p,
    body: p.body.map((b) => {
      if (b.id !== id) return b;
      if (b.type === "row") return b.children.length >= 3 ? b : { ...b, children: [...b.children, child] };
      return { id: newId("row"), type: "row", gapMm: 4, children: [b, child] } satisfies ReportCardBlock;
    }),
  }));
}

export const BLOCK_TYPES = ["marks", "summary", "attendance", "remarks", "gradeKey", "text", "spacer"] as const;
export type LeafType = (typeof BLOCK_TYPES)[number];

export function newBlock(type: LeafType): ReportCardLeafBlock {
  const id = newId(type);
  switch (type) {
    case "marks":
      return { id, type, title: "", result: { kind: "this" }, columns: [{ kind: "sources", label: "" }, { kind: "marks", label: "" }, { kind: "grade", label: "" }], subjects: "counted", showSubjectNames: true, footerRows: ["total"], rows: { mode: "flow" }, borders: "all", showHeader: true };
    case "summary":
      return { id, type, fields: ["total", "percent", "grade", "rank", "outcome"], layout: "box" };
    case "attendance":
      return { id, type, label: "Attendance" };
    case "remarks":
      return { id, type, label: "Class teacher's remark", lines: 2 };
    case "gradeKey":
      return { id, type, title: "Grading scale" };
    case "text":
      return { id, type, text: "Write something here.", sizePt: 10, bold: false, italic: false, align: "left" };
    case "spacer":
      return { id, type, heightMm: 6 };
  }
}

// ---- Pages

export function updatePage(design: ReportCardDesign, page: number, patch: Partial<ReportCardPage>): ReportCardDesign {
  return mapPage(design, page, (p) => ({ ...p, ...patch }));
}

export function addBackPage(design: ReportCardDesign): ReportCardDesign {
  if (design.pages.length >= 2) return design;
  return { ...design, pages: [...design.pages, { backgroundFit: "fill", header: { heightMm: 12, elements: [] }, body: [], footer: { heightMm: 12, elements: [] } }] };
}

export function removeBackPage(design: ReportCardDesign): ReportCardDesign {
  return design.pages.length < 2 ? design : { ...design, pages: [design.pages[0]!] };
}
