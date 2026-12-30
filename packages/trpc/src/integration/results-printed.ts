import { reportCardDesignSchema, type ReportCardDesign, type ReportCardLeafBlock } from "@repo/contracts";
import { renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";
import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";
import { reportCardDesignsService, resultsPublishService, type ClassResultView } from "@repo/services";

/**
 * THE PRINTED MARKSHEET, READ BACK. A design is made as the editor makes one
 * (any columns, any order, renamed, resized), saved, printed from the frozen
 * cards, and every number on the page is compared with the result on screen.
 * Nothing here calls the renderer's own helpers: the page is read as text.
 */
type Student = ClassResultView["students"][number];
type Subject = Student["card"]["subjects"][number];
type Marks = Extract<ReportCardLeafBlock, { type: "marks" }>;
type Cell = { text: string; struck: boolean; col: string | null };
type Card = Student["card"];
/** The saved cards of the year's terms and final, as the database holds them now. */
type Saved = { sheet: ClassResultView["sheet"]; cards: ReadonlyMap<string, Card> };
type Year = { saved: ReadonlyMap<string, Saved>; termIds: string[] };

const KINDS = ["sources", "terms", "parts", "marks", "fullMarks", "percent", "grade", "gradePoint", "result", "highest", "average"] as const;
const SUMMARY = ["total", "percent", "grade", "gradePoint", "rank", "sectionRank", "outcome", "attendance"] as const;
const SUMMARY_LABEL = { total: "Total", percent: "Percentage", grade: "Grade", gradePoint: "CGPA", rank: "Rank in class", sectionRank: "Rank in section", outcome: "Result", attendance: "Attendance" };
const OUTCOMES: Record<string, string> = { promoted: "Promoted", passed: "Passed", promoted_needs_support: "Promoted", re_exam: "Re-exam", compartment: "Compartment", not_promoted: "Not promoted", not_promoted_attendance: "Not promoted" };

/** "72.50" as "72.5", "70.00" as "70": by the text, not by arithmetic. */
const plain = (v: string | null | undefined) => (v == null ? "" : v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v);
const over = (a: string | null, b: string | null) => (a == null ? "" : b == null ? plain(a) : `${plain(a)}/${plain(b)}`);
const mark = (x: { marks: string | null; fullMarks: string | null; grade: string | null; absent: boolean } | undefined) => (!x ? "" : x.absent ? "AB" : x.marks != null ? over(x.marks, x.fullMarks) : (x.grade ?? ""));
const verdict = (c: { outcome: string | null; passed: boolean | null }) => (c.outcome ? (OUTCOMES[c.outcome] ?? c.outcome) : c.passed == null ? "" : c.passed ? "Pass" : "Fail");
const text = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").trim();

/** A design as the editor can make it. */
export function anyDesign(r: () => number): ReportCardDesign {
  const chance = (p: number) => r() < p;
  const pick = <X,>(xs: readonly X[]) => xs[Math.floor(r() * xs.length)]!;
  const shuffled = <X,>(xs: readonly X[]) => xs.map((x) => [r(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const table = (id: string) => ({
    id,
    type: "marks" as const,
    title: chance(0.5) ? `Table ${id}` : "",
    result: chance(0.7) ? { kind: "this" as const } : chance(0.5) ? { kind: "final" as const } : { kind: "term" as const, position: pick([1, 2, 3]) },
    columns: shuffled(KINDS).slice(0, 1 + Math.floor(r() * 6)).map((kind) => ({ kind, label: chance(0.3) ? `My ${kind}` : "", widthPct: chance(0.3) ? 10 : null })),
    subjects: pick(["counted", "counted", "graded", "all"] as const),
    showSubjectNames: chance(0.9),
    footerRows: shuffled(["total", "percent", "grade", "result"] as const).slice(0, Math.floor(r() * 5)),
    showHeader: chance(0.85),
    rows: chance(0.2) ? { mode: "fixed" as const, rowHeightMm: 8, count: 1 + Math.floor(r() * 14) } : { mode: "flow" as const },
  });
  return reportCardDesignSchema.parse({
    v: 1,
    pages: [
      {
        header: { heightMm: 10, elements: [{ id: "who", type: "text", field: "admissionNumber", text: "", x: 0, y: 0, w: 60, h: 6 }] },
        body: [table("a"), { id: "s", type: "summary", fields: [...SUMMARY] }, chance(0.4) ? { id: "row", type: "row", children: [table("b"), table("c")] } : table("b")],
      },
      ...(chance(0.3) ? [{ body: [table("d")] }] : []),
    ],
  });
}

/** Every number on one student's pages against the results on screen. */
function readBack(design: ReportCardDesign, html: string, student: Student, kind: string, main: ClassResultView, at: Year): string[] {
  const wrong: string[] = [];
  const same = (what: string, printed: string, real: string) => { if (printed !== real) wrong.push(`${what}: printed "${printed}", real "${real}"`); };
  const of = (key: string) => {
    const s = at.saved.get(key);
    const card = s?.cards.get(student.studentId);
    return s && card ? { sheet: s.sheet, card } : null;
  };
  const termOf = (i: number) => (at.termIds[i] ? of(at.termIds[i]!) : null);
  const blocks = design.pages.flatMap((p) => p.body).flatMap((b) => (b.type === "row" ? b.children : [b]));
  const tables = [...html.matchAll(/<table class="mt[^>]*>([\s\S]*?)<\/table>/g)].map((m) =>
    [...m[1]!.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((t) => [...t[1]!.matchAll(/<t[hd]([^>]*)>([\s\S]*?)<\/t[hd]>/g)].map((c): Cell => ({ text: text(c[2]!), struck: c[2]!.startsWith("<s>"), col: c[1]!.match(/data-col="(\w+)"/)?.[1] ?? null }))),
  );
  // The grading key is drawn as a table too; it has no columns of ours.
  if (blocks.some((b) => b.type === "gradeKey")) tables.splice(0, tables.length, ...tables.filter((t) => t[0]?.some((c) => c.col !== null)));
  let next = 0;
  for (const b of blocks.filter((x): x is Marks => x.type === "marks")) {
    const res = b.result.kind === "this" ? { sheet: main.sheet, card: student.card } : b.result.kind === "final" ? of("final") : termOf(b.result.position - 1);
    if (!res) continue; // "isn't published yet": no table
    const { card, sheet } = res;
    const has = new Map(card.subjects.map((x) => [x.subjectId, x]));
    const listed = sheet.subjects.filter((x) => has.has(x.subjectId) && (b.subjects === "all" || (b.subjects === "graded" ? x.marks === "grade" : x.counts && !x.partOf)));
    if (!listed.length && b.rows.mode === "flow") continue;
    const rows = tables[next++];
    if (!rows) { wrong.push("a table is missing"); continue; }
    const head = b.showHeader ? rows[0]! : null;
    const body = head ? rows.slice(1) : rows;
    const cols = (rows[0] ?? []).slice(1).map((c) => c.col);
    const blanks = b.rows.mode === "fixed" ? Math.max(0, b.rows.count - listed.length) : 0;
    same("rows", String(body.length), String(listed.length + blanks + b.footerRows.length));
    const statOf = (id: string) => sheet.stats.subjects.find((x) => x.subjectId === id)?.class;
    listed.forEach((sub, i) => {
      const x: Subject = has.get(sub.subjectId)!;
      const row = body[i]!;
      if (b.showSubjectNames) same("subject", row[0]!.text, sub.name);
      b.columns.forEach((col, n) => {
        const mine = row.slice(1).flatMap((c, j) => (cols[j] === String(n) ? [{ ...c, head: head?.[j + 1]!.text ?? null }] : []));
        const name = `${sub.name} ${col.kind}`;
        if (col.kind === "sources") {
          // Each source once, under its own heading, struck when best-of left it out.
          const real = x.cells.map((c) => {
            const def = sheet.columns.find((q) => q.key === c.column)!;
            const label = def.parts?.length ? `${def.label} · ${def.parts.map((p) => p[0]!.toUpperCase() + p.slice(1)).join(" + ")}` : def.label;
            return `${label}=${mark(c)}${c.used ? "" : " left out"}`;
          }).filter((t, k, all) => !/=( left out)?$/.test(t) && all.indexOf(t) === k) // two lines may read one exam alike
            .map((t) => (head ? t : t.slice(t.indexOf("="))));
          same(name, mine.filter((c) => c.text).map((c) => `${c.head ?? ""}=${c.text}${c.struck ? " left out" : ""}`).sort().join("; "), real.sort().join("; "));
        } else if (col.kind === "terms") {
          same(name, mine.map((c) => c.text).join("; "), at.termIds.map((_, t) => mark(termOf(t)?.card.subjects.find((q) => q.subjectId === sub.subjectId))).join("; "));
        } else if (col.kind === "parts") {
          same(name, mine.map((c) => c.text).filter(Boolean).sort().join("; "), x.parts.map((p) => over(p.marks, p.fullMarks)).sort().join("; "));
          if (head && !col.label) for (const p of x.parts) same(`${name} heading`, mine.find((c) => c.head === sub.parts.find((q) => q.partId === p.partId)?.name)?.text ?? "none", over(p.marks, p.fullMarks));
        } else {
          const real = { marks: mark(x), fullMarks: plain(x.fullMarks), percent: plain(x.percent), grade: x.grade ?? "", gradePoint: plain(x.gradePoint), result: x.passed == null ? "" : x.passed ? "Pass" : "Fail", highest: plain(statOf(sub.subjectId)?.highest), average: plain(statOf(sub.subjectId)?.average) }[col.kind];
          same(name, mine.map((c) => c.text).join("; "), real);
        }
      });
    });
    for (const row of body.slice(listed.length, listed.length + blanks)) if (row.some((c) => c.text)) wrong.push("a blank row has something in it");
    // With no heading and no subject, nothing on the page says which column is which.
    if (cols.length && cols.every((c) => c === null)) continue;
    b.footerRows.forEach((k, i) => {
      const row = body[listed.length + blanks + i]!;
      // With no column to sit in, the figure runs the row's width.
      const wide = row.length === 2 && cols.length > 1;
      const seen = row.slice(1).map((c, j) => ({ text: c.text, kind: wide ? null : b.columns[Number(cols[j])]!.kind })).filter((c) => c.text && c.kind !== "terms");
      const real = { total: [over(card.total, card.fullMarks), plain(card.fullMarks)], percent: [`${plain(card.percent)}%`, plain(card.percent)], grade: [card.grade ?? "", plain(card.gradePoint)], result: [verdict(card)] }[k];
      for (const c of seen) if (!real.includes(c.text)) wrong.push(`${k} row: printed "${c.text}", real "${real[0]}"`);
      const terms = wide ? [] : row.slice(1).flatMap((c, j) => (b.columns[Number(cols[j])]!.kind === "terms" ? [c.text] : []));
      if (terms.length) same(`${k} row, terms`, terms.join("; "), at.termIds.map((_, t) => { const q = termOf(t)?.card; return !q ? "" : k === "total" ? over(q.total, q.fullMarks) : k === "percent" ? (q.percent ? `${plain(q.percent)}%` : "") : k === "grade" ? (q.grade ?? "") : verdict(q); }).join("; "));
      const home: (string | null)[] = { total: ["marks", "fullMarks"], percent: ["marks", "percent"], grade: ["grade", "gradePoint"], result: ["result"] }[k];
      for (const c of seen) if (c.kind !== null && cols.length > 1 && !home.includes(c.kind)) wrong.push(`${k} row: "${c.text}" sits under ${c.kind}`);
      if (!seen.length && real[0] && real[0] !== "%" && !b.columns.some((c) => c.kind === "terms" || home.includes(c.kind))) wrong.push(`${k} row is empty, real "${real[0]}"`);
    });
  }
  if (next !== tables.length) wrong.push(`${tables.length} tables printed, ${next} expected`);

  const c = student.card;
  const ranks = main.sheet.ranks[student.studentId];
  const real = {
    total: c.total != null && c.fullMarks != null ? `${plain(c.total)} / ${plain(c.fullMarks)}` : "", percent: c.percent != null ? `${plain(c.percent)}%` : "", grade: c.grade ?? "", gradePoint: plain(c.gradePoint),
    rank: ranks?.class != null ? String(ranks.class) : "", sectionRank: ranks?.section != null ? String(ranks.section) : "", outcome: verdict(c), attendance: null,
  };
  const facts = [...html.matchAll(/<div class="si"><span>([^<]*)<\/span><b>([^<]*)<\/b>/g)].map((m) => [text(m[1]!), text(m[2]!)]);
  const summaries = blocks.flatMap((x) => (x.type === "summary" ? x.fields : []));
  same("summary facts", String(facts.length), String(summaries.length));
  summaries.forEach((f, i) => {
    same("summary heading", facts[i]?.[0] ?? "", SUMMARY_LABEL[f]);
    if (real[f] !== null) same(`summary ${f}`, facts[i]?.[1] ?? "", real[f]);
  });
  return wrong.map((x) => `${kind}: ${x}`);
}

/** Prints one published result with a random saved design and one starter, and reads every child's card back. */
export async function printedFaults(o: {
  scope: Parameters<typeof reportCardDesignsService.document>[0]; userId: string; academicYearId: string; classId: string;
  target: Parameters<typeof reportCardDesignsService.document>[1]["target"]; view: ClassResultView; termIds: string[]; r: () => number; designId?: string;
}) {
  const input = { academicYearId: o.academicYearId, classId: o.classId, target: o.target };
  const design = anyDesign(o.r);
  const { id } = await reportCardDesignsService.save(o.scope, o.userId, { id: o.designId, name: "Random", isDefault: false, applicableClassIds: [], resultKinds: [], design } as never);
  const carded = o.view.students.filter((s) => s.hasCard);
  if (!carded.length) return { id, cards: 0, faults: [] as string[] };
  const faults: string[] = [];
  const read = async (key: string, target: typeof o.target) => {
    const set = await resultsPublishService.currentCards(o.scope, { ...input, target }).catch(() => null);
    return [key, set?.sheet ? { sheet: set.sheet, cards: new Map(set.cards.map((c) => [c.studentId, (c.snapshot as { card: Card }).card])) } : null] as const;
  };
  const got = await Promise.all([...o.termIds.map((t) => read(t, { kind: "term", termId: t })), read("final", { kind: "final" })]);
  const at: Year = { saved: new Map(got.flatMap(([k, v]) => (v ? [[k, v as Saved] as const] : []))), termIds: o.termIds };
  const doc = await reportCardDesignsService.document(o.scope, { ...input, designId: id });
  const pages = doc.html.split('<section class="page">').slice(1);
  if (doc.count !== carded.length) faults.push(`${doc.count} cards printed for ${carded.length} children`);
  if (pages.length !== doc.count * design.pages.length) faults.push("a page is missing");
  const seen = new Set<string>();
  for (let i = 0; i < doc.count; i++) {
    const mine = pages.slice(i * design.pages.length, (i + 1) * design.pages.length).join("");
    const no = text(mine.match(/<div class="el t"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "");
    const s = carded.find((x) => x.admissionNumber === no);
    if (!s || seen.has(no)) { faults.push(`a card names "${no}"`); continue; }
    seen.add(no);
    faults.push(...readBack(design, mine, s, o.target.kind, o.view, at));
  }
  const starter = REPORT_CARD_STARTERS[Math.floor(o.r() * REPORT_CARD_STARTERS.length)]!;
  const { inputs } = await reportCardDesignsService.renderInputs(o.scope, input, "published");
  const few = (inputs as RenderInput[]).filter(() => o.r() < 6 / inputs.length);
  for (const one of few) {
    const s = carded.find((x) => x.studentId === one.student.studentId)!;
    const html = renderReportCards({ ...starter.design, style: { ...starter.design.style, digits: "latin" } }, [one]).html;
    faults.push(...readBack(starter.design, html, s, `${starter.key} ${o.target.kind}`, o.view, at));
  }
  return { id, cards: doc.count + few.length, faults };
}
