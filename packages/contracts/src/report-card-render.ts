import {
  REPORT_CARD_PAPER,
  type ReportCardBlock,
  type ReportCardColumn,
  type ReportCardDesign,
  type ReportCardElement,
  type ReportCardField,
  type ReportCardLeafBlock,
  type ReportCardPage,
  type ReportCardResultRef,
} from "./contracts/report_card_design.contract";

/**
 * THE REPORT CARD RENDERER (ADR-080) — one design + one student's frozen
 * card, the class sheet and their live details → exact HTML pages in mm.
 * Plain TypeScript with no imports beyond the design types: the web editor
 * previews with it and the API draws printed cards with it, so what is
 * designed is what prints. It invents nothing: every number comes from a
 * published card (or, in the editor, the live result shaped the same way).
 *
 * Text fits the page by shrinking from the design's base size down to its
 * minimum; the body's height is estimated from its rows, so the result is
 * the same on every device. A page that still does not fit is reported in
 * `overflow` for the editor's warning, and its body is clipped, never
 * pushed onto a second sheet.
 */

// ---------------------------------------------------------------------------
// Input: the shapes publish freezes (results-v2 CardData / SheetData), read structurally
// ---------------------------------------------------------------------------

export type RenderCell = {
  column: string;
  marks: string | null;
  fullMarks: string | null;
  percent: string | null;
  grade: string | null;
  absent: boolean;
  used: boolean;
  cells?: RenderCell[];
};

export type RenderCardData = {
  total: string | null;
  fullMarks: string | null;
  percent: string | null;
  grade: string | null;
  gradePoint: string | null;
  passed: boolean | null;
  outcome: string | null;
  attendance: { attended: number; working: number; percent: string } | null;
  /** ADR-087: set when the school's first day on mskool falls after the period's start. */
  attendanceCoverage?: { coverage: "none" | "partly"; since: string };
  remark: string | null;
  subjects: {
    subjectId: string;
    marks: string | null;
    fullMarks: string | null;
    percent: string | null;
    grade: string | null;
    gradePoint: string | null;
    passed: boolean | null;
    absent: boolean;
    counts: boolean;
    parts: { partId: string; marks: string; fullMarks: string }[];
    cells: RenderCell[];
  }[];
};

type Figure = { highest: string | null; average: string | null };
export type RenderSheet = {
  result: { kind: "exam" | "term" | "final"; label: string };
  columns: { key: string; label: string; parts: string[] | null }[];
  subjects: { subjectId: string; name: string; counts: boolean; marks: "number" | "grade"; partOf: string | null; parts: { partId: string; name: string }[] }[];
  gradeKey: { defaultScaleId: string | null; scales: Record<string, { name: string; bands: { label: string; min: string; max: string; gradePoint: string | null }[] }> };
  stats: { subjects: { subjectId: string; class: Figure }[] };
  ranks: Record<string, { class: number | null; section: number | null; stream?: number | null }>;
};

/** One result for this student: their card and the class sheet it reads. */
export type RenderResult = { card: RenderCardData; sheet: RenderSheet };

export type RenderStudent = {
  studentId: string;
  name: string;
  admissionNumber: string;
  rollNumber: string | null;
  className: string;
  sectionName: string | null;
  dateOfBirth: string | null;
  fatherName: string | null;
  motherName: string | null;
  photoUrl: string | null;
};

export type RenderSchool = { name: string; address: string | null; affiliation: string | null; logoUrl: string | null };

export type RenderInput = {
  school: RenderSchool;
  student: RenderStudent;
  session: string;
  /** ISO date-time the card was published (or now, in a preview). */
  issuedAt: string;
  /** The result being printed. */
  main: RenderResult;
  /** The year's terms in order; null where a term isn't published for this student. */
  terms: (RenderResult | null)[];
  /** The year's final, when published. */
  final: RenderResult | null;
};

export type RenderOptions = {
  /** Storage object id → image link (uploads, backgrounds, guides). */
  images?: Record<string, string>;
  /** The editor's view: shows the pre-printed sheet's scan and marks empty image slots. Print never does. */
  showGuide?: boolean;
  /** Two-sided: front, back, front, back… or every front then every back. */
  order?: "interleaved" | "fronts-then-backs";
  /** @font-face rules carrying the fonts themselves (the server's print), in place of a link to Google Fonts. */
  fontCss?: string;
};

export type RenderOutput = {
  html: string;
  widthMm: number;
  heightMm: number;
  pages: number;
  /** Pages whose body didn't fit even at the smallest text size. */
  overflow: { studentId: string; page: number; neededMm: number; availableMm: number }[];
  /** The text size each card was drawn at (pt), per student. */
  sizes: Record<string, number>;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PT_MM = 0.3528;
const round2 = (n: number) => Math.round(n * 100) / 100;

const esc = (value: string | null | undefined) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const DIGITS: Record<string, string> = { bengali: "০১২৩৪৫৬৭৮৯", devanagari: "०१२३४५६७८९" };
const digitsOf = (style: ReportCardDesign["style"]) => (text: string) =>
  style.digits === "latin" ? text : text.replace(/[0-9]/g, (d) => DIGITS[style.digits]![Number(d)]!);

/** "72.50" → "72.5", "70.00" → "70". */
export const num = (value: string | null | undefined) => {
  if (value == null || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : value;
};

const OUTCOME: Record<string, string> = {
  promoted: "Promoted",
  passed: "Passed",
  promoted_needs_support: "Promoted",
  re_exam: "Re-exam",
  compartment: "Compartment",
  not_promoted: "Not promoted",
  not_promoted_attendance: "Not promoted",
};

const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const fontFamily = (font: ReportCardDesign["style"]["font"]) =>
  font === "anek-bangla"
    ? `"Anek Bangla", "Anek Latin", sans-serif`
    : font === "anek-devanagari"
      ? `"Anek Devanagari", "Anek Latin", sans-serif`
      : font === "anek-latin"
        ? `"Anek Latin", sans-serif`
        : font === "serif"
          ? `Georgia, "Times New Roman", serif`
          : `-apple-system, Roboto, "Segoe UI", "Noto Sans", sans-serif`;

const FONT_LINKS: Record<string, string> = {
  "anek-latin": "Anek+Latin:wght@400;600",
  "anek-bangla": "Anek+Bangla:wght@400;600&family=Anek+Latin:wght@400;600",
  "anek-devanagari": "Anek+Devanagari:wght@400;600&family=Anek+Latin:wght@400;600",
};

/** The paper in mm, after orientation. */
export function paperSize(design: ReportCardDesign) {
  const p = design.paper;
  const base = p.size === "custom" ? { widthMm: p.widthMm, heightMm: p.heightMm } : REPORT_CARD_PAPER[p.size];
  return p.orientation === "landscape" ? { widthMm: base.heightMm, heightMm: base.widthMm } : base;
}

function resultFor(input: RenderInput, ref: ReportCardResultRef): RenderResult | null {
  if (ref.kind === "this") return input.main;
  if (ref.kind === "final") return input.final;
  return input.terms[ref.position - 1] ?? null;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

export function fieldValue(field: ReportCardField, input: RenderInput): string {
  const { student, school, main } = input;
  const c = main.card;
  const rank = main.sheet.ranks[student.studentId];
  switch (field) {
    case "schoolName":
      return school.name;
    case "schoolAddress":
      return school.address ?? "";
    case "schoolAffiliation":
      return school.affiliation ?? "";
    case "resultName":
      return main.sheet.result.label;
    case "session":
      return input.session;
    case "studentName":
      return student.name;
    case "admissionNumber":
      return student.admissionNumber;
    case "rollNumber":
      return student.rollNumber ?? "";
    case "className":
      return student.className;
    case "sectionName":
      return student.sectionName ?? "";
    case "classSection":
      return [student.className, student.sectionName].filter(Boolean).join(" – ");
    case "dateOfBirth":
      return student.dateOfBirth ? dateText(student.dateOfBirth) : "";
    case "fatherName":
      return student.fatherName ?? "";
    case "motherName":
      return student.motherName ?? "";
    case "issueDate":
      return dateText(input.issuedAt);
    case "total":
      return c.total != null && c.fullMarks != null ? `${num(c.total)} / ${num(c.fullMarks)}` : "";
    case "percent":
      return c.percent != null ? `${num(c.percent)}%` : "";
    case "grade":
      return c.grade ?? "";
    case "gradePoint":
      return num(c.gradePoint);
    case "rank":
      return rank?.class != null ? String(rank.class) : "";
    case "outcome":
      return c.outcome ? (OUTCOME[c.outcome] ?? c.outcome) : c.passed == null ? "" : c.passed ? "Pass" : "Fail";
    case "attendance":
      return c.attendance ? `${c.attendance.attended} / ${c.attendance.working} (${num(c.attendance.percent)}%)` : "";
    case "custom":
      return "";
  }
}

function dateText(iso: string) {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

// ---------------------------------------------------------------------------
// Marks tables
// ---------------------------------------------------------------------------

type Col = { col?: number; label: string; widthPct: number | null; value: (row: SubjectRow) => string; struck?: (row: SubjectRow) => boolean; foot?: (kind: FootKind) => string | null };
type SubjectRow = { subjectId: string; name: string; partOf: string | null; card: RenderCardData["subjects"][number] | null };
type FootKind = "total" | "percent" | "grade" | "result";

const shown = (x: { marks: string | null; fullMarks?: string | null; grade: string | null; absent: boolean } | null | undefined, withFull = true) =>
  !x ? "" : x.absent ? "AB" : x.marks != null ? (withFull && x.fullMarks != null ? `${num(x.marks)}/${num(x.fullMarks)}` : num(x.marks)) : (x.grade ?? "");

/** One column per source and part, merged across lines (the sciences' Theory line and the plain line name the same exam). */
function sourceColumns(result: RenderResult) {
  const used = new Set(result.card.subjects.flatMap((x) => x.cells.map((c) => c.column)));
  const merged = new Map<string, { label: string; keys: string[] }>();
  for (const c of result.sheet.columns) {
    if (!used.has(c.key)) continue;
    const source = c.key.slice(c.key.indexOf(":") + 1);
    const id = `${source}|${(c.parts ?? []).join(",")}`;
    const label = c.parts?.length ? `${c.label} · ${c.parts.map(title).join(" + ")}` : c.label;
    merged.set(id, { label, keys: [...(merged.get(id)?.keys ?? []), c.key] });
  }
  return [...merged.values()];
}

function columnsFor(block: Extract<ReportCardLeafBlock, { type: "marks" }>, result: RenderResult, input: RenderInput): Col[] {
  const statOf = (id: string) => result.sheet.stats.subjects.find((s) => s.subjectId === id)?.class;
  const c = result.card;
  const out: Col[] = [];
  // Each printed column knows which design column it came from (the editor picks it), and a
  // width given to a column that expands (one per source, term or part) is shared between them.
  block.columns.forEach((col, i) => {
    const cols = expand(col);
    const w = col.widthPct ?? null;
    out.push(...cols.map((x) => ({ ...x, col: i, widthPct: w ? w / cols.length : x.widthPct })));
  });
  return out;

  function expand(col: ReportCardColumn): Col[] {
    const w = col.widthPct ?? null;
    switch (col.kind) {
      case "sources":
        return sourceColumns(result).map((s) => ({
          label: s.label,
          widthPct: null,
          value: (r) => shown(s.keys.map((k) => r.card?.cells.find((x) => x.column === k)).find(Boolean)),
          struck: (r) => s.keys.map((k) => r.card?.cells.find((x) => x.column === k)).find(Boolean)?.used === false,
        }));
      case "terms":
        return input.terms.map((t, i) => ({
          label: t?.sheet.result.label ?? `Term ${i + 1}`,
          widthPct: null,
          value: (r) => shown(t?.card.subjects.find((x) => x.subjectId === r.subjectId)),
          // Always the term's own figure, or blank: never this result's under a term's heading.
          foot: (k) => (t ? footValue(k, t.card) : ""),
        }));
      case "parts": {
        const ids = [...new Map(result.sheet.subjects.flatMap((s) => s.parts.map((p) => [p.partId, p.name] as const))).entries()];
        return ids.map(([partId, name]) => ({
          label: col.label || name,
          widthPct: null,
          value: (r) => {
            const p = r.card?.parts.find((x) => x.partId === partId);
            return p ? `${num(p.marks)}/${num(p.fullMarks)}` : "";
          },
        }));
      }
      case "marks":
        return [{ label: col.label || "Marks", widthPct: w, value: (r) => shown(r.card), foot: (k) => (k === "total" ? (c.total != null ? `${num(c.total)}/${num(c.fullMarks)}` : "") : k === "percent" && c.percent ? `${num(c.percent)}%` : null) }];
      case "fullMarks":
        return [{ label: col.label || "Max", widthPct: w, value: (r) => num(r.card?.fullMarks), foot: (k) => (k === "total" ? num(c.fullMarks) : null) }];
      case "percent":
        return [{ label: col.label || "%", widthPct: w, value: (r) => num(r.card?.percent), foot: (k) => (k === "percent" && c.percent ? num(c.percent) : null) }];
      case "grade":
        return [{ label: col.label || "Grade", widthPct: w, value: (r) => r.card?.grade ?? "", foot: (k) => (k === "grade" ? (c.grade ?? "") : null) }];
      case "gradePoint":
        return [{ label: col.label || "GP", widthPct: w, value: (r) => num(r.card?.gradePoint), foot: (k) => (k === "grade" ? num(c.gradePoint) : null) }];
      case "result":
        return [
          {
            label: col.label || "Result",
            widthPct: w,
            value: (r) => (r.card?.passed == null ? "" : r.card.passed ? "Pass" : "Fail"),
            foot: (k) => (k === "result" ? (c.outcome ? (OUTCOME[c.outcome] ?? c.outcome) : c.passed == null ? "" : c.passed ? "Pass" : "Fail") : null),
          },
        ];
      case "highest":
        return [{ label: col.label || "Highest", widthPct: w, value: (r) => num(statOf(r.subjectId)?.highest) }];
      case "average":
        return [{ label: col.label || "Average", widthPct: w, value: (r) => num(statOf(r.subjectId)?.average) }];
    }
  }
}

const FOOT_LABEL: Record<FootKind, string> = { total: "Total", percent: "Percentage", grade: "Grade", result: "Result" };

function marksTable(block: Extract<ReportCardLeafBlock, { type: "marks" }>, input: RenderInput, d: (t: string) => string): { html: string; rows: number; fixedMm: number | null; tooMany: boolean } {
  const result = resultFor(input, block.result);
  const titleHtml = block.title ? `<div class="bt">${esc(block.title)}</div>` : "";
  if (!result) {
    return { html: `${titleHtml}<div class="missing">${esc(block.title || "This result")} isn't published yet.</div>`, rows: 2, fixedMm: null, tooMany: false };
  }
  const bySubject = new Map(result.card.subjects.map((s) => [s.subjectId, s]));
  const subjects: SubjectRow[] = result.sheet.subjects
    .filter((s) => bySubject.has(s.subjectId))
    .filter((s) => (block.subjects === "all" ? true : block.subjects === "graded" ? s.marks === "grade" : s.counts && !s.partOf))
    .map((s) => ({ subjectId: s.subjectId, name: s.name, partOf: s.partOf, card: bySubject.get(s.subjectId) ?? null }));
  // A flowing table with nothing to list (no graded subjects in this class) leaves itself out.
  if (subjects.length === 0 && block.rows.mode === "flow") return { html: "", rows: 0, fixedMm: null, tooMany: false };
  const cols = columnsFor(block, result, input);
  // The first row carries the widths (and `data-col`, so the editor can find each column on the page).
  const widthOf = (pct: number | null | undefined) => (pct ? ` style="width:${round2(pct)}%"` : "");
  const subAttr = ` data-col="sub"${widthOf(block.subjectWidthPct)}`;
  const colAttr = (c: Col) => ` data-col="${c.col}"${widthOf(c.widthPct)}`;
  const sized = !!block.subjectWidthPct || cols.some((c) => c.widthPct);
  const head = block.showHeader
    ? `<tr><th class="sub"${subAttr}>${block.showSubjectNames ? "Subject" : ""}</th>${cols.map((c) => `<th${colAttr(c)}>${esc(c.label)}</th>`).join("")}</tr>`
    : "";
  const fixed = block.rows.mode === "fixed" ? block.rows : null;
  const rowStyle = fixed ? ` style="height:${fixed.rowHeightMm}mm"` : "";
  const body = subjects
    .map((r, i) => {
      const name = block.showSubjectNames ? `${r.partOf ? "&nbsp;&nbsp;" : ""}${esc(r.name)}` : "";
      const first = !block.showHeader && i === 0;
      return `<tr${rowStyle}><td class="sub"${first ? subAttr : ""}>${name}</td>${cols.map((c) => `<td${first ? colAttr(c) : ""}>${c.struck?.(r) ? `<s>${esc(d(c.value(r)))}</s>` : esc(d(c.value(r)))}</td>`).join("")}</tr>`;
    })
    .join("");
  const blanks = fixed ? Math.max(0, fixed.count - subjects.length) : 0;
  const blankRows = Array.from({ length: blanks }, () => `<tr${rowStyle}><td class="sub"></td>${cols.map(() => "<td></td>").join("")}</tr>`).join("");
  const foot = block.footerRows
    .map((k) => {
      const cells: (string | null)[] = cols.map((c) => c.foot?.(k) ?? null);
      // A footer value with no column of its own runs the row's width: under one column it would read as that column's.
      if (!cells.some((x) => x !== null)) return `<tr class="foot"><td class="sub">${esc(FOOT_LABEL[k])}</td><td colspan="${cols.length}">${esc(d(footValue(k, result.card)))}</td></tr>`;
      return `<tr class="foot"><td class="sub">${esc(FOOT_LABEL[k])}</td>${cells.map((x) => `<td>${esc(d(x ?? ""))}</td>`).join("")}</tr>`;
    })
    .join("");
  const fill = block.headerFill ? ` style="--hf:${block.headerFill}"` : "";
  const size = block.sizePt ? ` style="font-size:${block.sizePt}pt"` : "";
  const html = `${titleHtml}<table class="mt b-${block.borders}${block.headerFill ? " hf" : ""}${sized ? " fx" : ""}"${fill || size}>${head}${body}${blankRows}${foot}</table>`;
  return {
    html,
    rows: (block.showHeader ? 1 : 0) + subjects.length + blanks + block.footerRows.length + (block.title ? 1 : 0),
    fixedMm: fixed ? (fixed.count + block.footerRows.length) * fixed.rowHeightMm + (block.showHeader ? fixed.rowHeightMm : 0) : null,
    tooMany: !!fixed && subjects.length > fixed.count,
  };
}

function footValue(k: FootKind, c: RenderCardData) {
  if (k === "total") return c.total != null ? `${num(c.total)}/${num(c.fullMarks)}` : "";
  if (k === "percent") return c.percent ? `${num(c.percent)}%` : "";
  if (k === "grade") return c.grade ?? "";
  return c.outcome ? (OUTCOME[c.outcome] ?? c.outcome) : c.passed == null ? "" : c.passed ? "Pass" : "Fail";
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

type Drawn = { html: string; heightMm: (sizePt: number, widthMm: number) => number; tooMany?: boolean };

const lineMm = (pt: number) => pt * PT_MM * 1.35;
const rowMm = (pt: number) => lineMm(pt) + 2.4;

function textLines(text: string, pt: number, widthMm: number) {
  const perLine = Math.max(8, Math.floor(widthMm / (pt * PT_MM * 0.5)));
  return text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0);
}

function drawLeaf(block: ReportCardLeafBlock, input: RenderInput, design: ReportCardDesign, d: (t: string) => string): Drawn {
  const c = input.main.card;
  switch (block.type) {
    case "marks": {
      const t = marksTable(block, input, d);
      return { html: `<div class="blk">${t.html}</div>`, heightMm: (pt) => t.fixedMm ?? t.rows * rowMm(block.sizePt ?? pt), tooMany: t.tooMany };
    }
    case "summary": {
      const rank = input.main.sheet.ranks[input.student.studentId];
      const items = block.fields.map((f) => {
        const [label, value] =
          f === "total"
            ? ["Total", fieldValue("total", input)]
            : f === "percent"
              ? ["Percentage", fieldValue("percent", input)]
              : f === "grade"
                ? ["Grade", c.grade ?? ""]
                : f === "gradePoint"
                  ? ["CGPA", num(c.gradePoint)]
                  : f === "rank"
                    ? ["Rank in class", rank?.class != null ? String(rank.class) : ""]
                    : f === "sectionRank"
                      ? ["Rank in section", rank?.section != null ? String(rank.section) : ""]
                      : f === "outcome"
                        ? ["Result", fieldValue("outcome", input)]
                        : ["Attendance", fieldValue("attendance", input)];
        return `<div class="si"><span>${esc(label)}</span><b>${esc(d(value))}</b></div>`;
      });
      return { html: `<div class="blk sum s-${block.layout}">${items.join("")}</div>`, heightMm: (pt) => (block.layout === "box" ? lineMm(pt) * 2 + 4 : lineMm(pt) + 2) };
    }
    case "attendance": {
      const a = c.attendance;
      const text = a ? `${a.attended} of ${a.working} days (${num(a.percent)}%)` : "—";
      return { html: `<div class="blk kv"><span>${esc(block.label)}</span><b>${esc(d(text))}</b></div>`, heightMm: (pt) => lineMm(pt) + 2 };
    }
    case "remarks": {
      const body = c.remark ? `<p>${esc(c.remark)}</p>` : `<div class="lines">${"<i></i>".repeat(block.lines)}</div>`;
      return {
        html: `<div class="blk rem"><div class="bt">${esc(block.label)}</div>${body}</div>`,
        heightMm: (pt, w) => lineMm(pt) + 1 + (c.remark ? textLines(c.remark, pt, w) * lineMm(pt) : block.lines * (lineMm(pt) + 2)),
      };
    }
    case "gradeKey": {
      const g = input.main.sheet.gradeKey;
      const scale = g.defaultScaleId ? g.scales[g.defaultScaleId] : Object.values(g.scales)[0];
      if (!scale || scale.bands.length === 0) return { html: "", heightMm: () => 0 };
      const bands = [...scale.bands].sort((a, b) => Number(b.min) - Number(a.min));
      const html = `<div class="blk"><div class="bt">${esc(block.title)}</div><table class="mt b-all gk"><tr>${bands.map((b) => `<th>${esc(b.label)}</th>`).join("")}</tr><tr>${bands.map((b) => `<td>${esc(d(`${num(b.min)}–${num(b.max)}`))}</td>`).join("")}</tr></table></div>`;
      return { html, heightMm: (pt) => lineMm(pt) + 1 + 2 * rowMm(pt) };
    }
    case "text": {
      const style = `font-size:${block.sizePt}pt;text-align:${block.align};${block.bold ? "font-weight:600;" : ""}${block.italic ? "font-style:italic;" : ""}${block.color ? `color:${block.color};` : ""}`;
      return { html: `<div class="blk txt" style="${style}">${esc(block.text).replace(/\n/g, "<br>")}</div>`, heightMm: (_pt, w) => textLines(block.text, block.sizePt, w) * lineMm(block.sizePt) + 1 };
    }
    case "spacer":
      return { html: `<div style="height:${block.heightMm}mm"></div>`, heightMm: () => block.heightMm };
  }
  return { html: "", heightMm: () => 0 };
}

function drawBlock(block: ReportCardBlock, input: RenderInput, design: ReportCardDesign, d: (t: string) => string): Drawn {
  // `data-block` lets the editor find each block on the page (it has no effect on print).
  if (block.type !== "row") {
    const leaf = drawLeaf(block, input, design, d);
    return { ...leaf, html: `<div data-block="${esc(block.id)}">${leaf.html}</div>` };
  }
  const kids = block.children.map((k) => drawLeaf(k, input, design, d));
  const n = kids.length;
  return {
    html: `<div class="row" data-block="${esc(block.id)}" style="gap:${block.gapMm}mm">${kids.map((k, i) => `<div class="col" data-block="${esc(block.children[i]!.id)}" data-row="${esc(block.id)}">${k.html}</div>`).join("")}</div>`,
    heightMm: (pt, w) => Math.max(...kids.map((k) => k.heightMm(pt, (w - block.gapMm * (n - 1)) / n))) + 2,
    tooMany: kids.some((k) => k.tooMany),
  };
}

// ---------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------

function drawElement(el: ReportCardElement, input: RenderInput, design: ReportCardDesign, opts: RenderOptions, d: (t: string) => string) {
  const pos = `left:${el.x}mm;top:${el.y}mm;width:${el.w}mm;height:${el.h}mm;`;
  switch (el.type) {
    case "text": {
      const value = el.field === "custom" ? el.text : [el.text, d(fieldValue(el.field, input))].filter(Boolean).join(" ");
      const style = `${pos}font-size:${el.sizePt}pt;text-align:${el.align};${el.bold ? "font-weight:600;" : ""}${el.italic ? "font-style:italic;" : ""}color:${el.color ?? design.style.text};`;
      return `<div class="el t" style="${style}">${esc(value)}</div>`;
    }
    case "image": {
      const src = el.source === "logo" ? input.school.logoUrl : el.source === "photo" ? input.student.photoUrl : el.assetId ? (opts.images?.[el.assetId] ?? null) : null;
      // An empty slot is marked in the editor only; a printed card leaves it blank.
      if (!src) return opts.showGuide ? `<div class="el img-empty" style="${pos}border-radius:${el.radiusMm}mm"></div>` : "";
      return `<img class="el" src="${esc(src)}" style="${pos}object-fit:${el.fit};border-radius:${el.radiusMm}mm" alt="">`;
    }
    case "line": {
      const vertical = el.h > el.w;
      const border = `${el.thicknessPt}pt solid ${el.color ?? design.style.text}`;
      return `<div class="el" style="${pos}${vertical ? `border-left:${border}` : `border-top:${border}`}"></div>`;
    }
    case "box":
      return `<div class="el" style="${pos}border:${el.borderPt}pt solid ${el.color ?? design.style.text};border-radius:${el.radiusMm}mm;${el.fill ? `background:${el.fill};` : ""}"></div>`;
  }
}

// ---------------------------------------------------------------------------
// Pages and the document
// ---------------------------------------------------------------------------

function drawPage(design: ReportCardDesign, page: ReportCardPage, pageIndex: number, input: RenderInput, opts: RenderOptions, overflow: RenderOutput["overflow"]) {
  const { widthMm, heightMm } = paperSize(design);
  const m = design.paper.margins;
  const innerW = widthMm - m.left - m.right;
  const bodyMm = heightMm - m.top - m.bottom - page.header.heightMm - page.footer.heightMm;
  const d = digitsOf(design.style);
  const blocks = page.body.map((b) => drawBlock(b, input, design, d));
  // Shrink from the base size to the minimum in half points until the body fits.
  const need = (pt: number) => blocks.reduce((a, b) => a + b.heightMm(pt, innerW) + 2, 0);
  let pt = design.style.baseSizePt;
  while (pt > design.style.minSizePt && need(pt) > bodyMm) pt -= 0.5;
  const needed = need(pt);
  if (needed > bodyMm + 0.5 || blocks.some((b) => b.tooMany)) {
    overflow.push({ studentId: input.student.studentId, page: pageIndex + 1, neededMm: Math.round(needed), availableMm: Math.round(bodyMm) });
  }
  const bg = page.backgroundAssetId && opts.images?.[page.backgroundAssetId] ? `<img class="bg" src="${esc(opts.images[page.backgroundAssetId])}" style="object-fit:${page.backgroundFit}" alt="">` : "";
  const guide = opts.showGuide && page.guideAssetId && opts.images?.[page.guideAssetId] ? `<img class="guide" src="${esc(opts.images[page.guideAssetId])}" alt="">` : "";
  const zone = (z: ReportCardPage["header"], cls: string) =>
    `<div class="${cls}" style="height:${z.heightMm}mm">${z.elements.map((e) => drawElement(e, input, design, opts, d)).join("")}</div>`;
  return {
    pt,
    html: `<section class="page">${bg}${guide}<div class="in" style="left:${m.left}mm;top:${m.top}mm;width:${innerW}mm;height:${heightMm - m.top - m.bottom}mm">${zone(page.header, "hd")}<div class="body" style="height:${bodyMm}mm;font-size:${pt}pt">${blocks.map((b) => b.html).join("")}</div>${zone(page.footer, "ft")}</div></section>`,
  };
}

/** Every card's pages as one printable HTML document. */
export function renderReportCards(design: ReportCardDesign, inputs: RenderInput[], opts: RenderOptions = {}): RenderOutput {
  const { widthMm, heightMm } = paperSize(design);
  const overflow: RenderOutput["overflow"] = [];
  const sizes: Record<string, number> = {};
  const perCard = inputs.map((input) =>
    design.pages.map((page, i) => {
      const drawn = drawPage(design, page, i, input, opts, overflow);
      sizes[input.student.studentId] = Math.min(sizes[input.student.studentId] ?? 99, drawn.pt);
      return drawn.html;
    }),
  );
  const pages =
    opts.order === "fronts-then-backs" && design.pages.length > 1
      ? design.pages.flatMap((_, i) => perCard.map((card) => card[i]!))
      : perCard.flat();
  const s = design.style;
  const link = FONT_LINKS[s.font] ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${FONT_LINKS[s.font]}&display=block">` : "";
  const fonts = opts.fontCss != null ? (opts.fontCss ? `<style>${opts.fontCss}</style>` : "") : link;
  const html = `<!doctype html><html><head><meta charset="utf-8">${fonts}<style>
@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: ${fontFamily(s.font)}; color: ${s.text}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: ${widthMm}mm; height: ${heightMm}mm; position: relative; overflow: hidden; page-break-after: always; break-after: page; background: #fff; }
.page:last-child { page-break-after: auto; break-after: auto; }
.bg, .guide { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; }
.guide { opacity: .35; }
.in { position: absolute; display: flex; flex-direction: column; }
.hd, .ft { position: relative; flex: none; }
.body { flex: none; overflow: hidden; line-height: 1.35; }
.el { position: absolute; overflow: hidden; }
.el.t { line-height: 1.2; white-space: pre-wrap; }
.img-empty { border: 0.5pt dashed #c0c6d0; }
.blk { margin-bottom: 2mm; }
.bt { font-weight: 600; color: ${s.accent}; margin-bottom: 1mm; }
.missing { color: #98a2b3; font-style: italic; }
table.mt { width: 100%; border-collapse: collapse; }
.mt th, .mt td { padding: 1.2mm 1.5mm; text-align: center; vertical-align: middle; }
.mt th { font-weight: 600; font-size: .9em; }
.mt .sub { text-align: left; }
.mt.fx { table-layout: fixed; }
.mt.fx th, .mt.fx td { overflow-wrap: anywhere; }
.mt.hf th { background: var(--hf); }
.mt.b-all th, .mt.b-all td { border: 0.6pt solid #667085; }
.mt.b-outer { border: 0.8pt solid #667085; }
.mt.b-rows tr + tr td, .mt.b-rows th { border-bottom: 0.5pt solid #c0c6d0; }
.mt tr.foot td { font-weight: 600; }
.mt s { color: #98a2b3; }
.gk td, .gk th { font-size: .85em; }
.sum.s-box { display: flex; border: 0.6pt solid #667085; border-radius: 1.5mm; }
.sum.s-box .si { flex: 1; padding: 1.5mm 2mm; border-left: 0.6pt solid #d0d5dd; display: flex; flex-direction: column; }
.sum.s-box .si:first-child { border-left: none; }
.sum.s-box .si span { font-size: .8em; color: #5d6674; }
.sum.s-row { display: flex; flex-wrap: wrap; gap: 6mm; }
.sum.s-row .si span::after { content: ": "; }
.kv span { color: #5d6674; } .kv span::after { content: ": "; }
.rem p { min-height: 1em; }
.rem .lines i { display: block; height: 1.35em; border-bottom: 0.5pt solid #c0c6d0; margin-top: 2mm; }
.row { display: flex; }
.row .col { flex: 1; min-width: 0; }
</style></head><body>${pages.join("")}</body></html>`;
  return { html, widthMm, heightMm, pages: pages.length, overflow, sizes };
}
