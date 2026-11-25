import type { PrintableDocument } from "./fee-print";

/**
 * REPORT CARDS as printable pages (ADR-080): one A4 page per card, drawn
 * only from what publish froze (hard rule 8), so a printed card never
 * disagrees with what families see:
 * - the CARD: the student's own result (marks, columns, attendance, remark);
 * - the class SHEET: column and subject names, ranks;
 * - the student's name, roll and section, read live by the API.
 * The layout is a plain placeholder in black and white; the school's own
 * design (made on the web) replaces only this file.
 */

const A4 = { width: 595, height: 842 };

type Cell = { column: string; marks: string | null; fullMarks: string | null; grade: string | null; absent: boolean; used: boolean };

/** The parts of a published card this page reads (results-publish.service `CardSnapshot`). */
export type CardSnapshot = {
  v: 3;
  result: { kind: "exam" | "term" | "final"; label: string };
  card: {
    total: string | null;
    fullMarks: string | null;
    percent: string | null;
    grade: string | null;
    passed: boolean | null;
    outcome: string | null;
    attendance: { attended: number; working: number; percent: string } | null;
    remark: string | null;
    subjects: { subjectId: string; marks: string | null; fullMarks: string | null; grade: string | null; passed: boolean | null; absent: boolean; counts: boolean; cells: Cell[] }[];
  };
};

/** The parts of the class sheet this page reads (results-v2.service `SheetData`). */
export type CardSheet = {
  v: 3;
  columns: { key: string; label: string; parts: string[] | null }[];
  subjects: { subjectId: string; name: string; counts: boolean; partOf: string | null }[];
  ranks: Record<string, { class: number | null; section: number | null }>;
};

export type CardSet = {
  schoolName: string;
  className: string;
  sheet?: unknown;
  cards: {
    studentId: string;
    student: { firstName: string; lastName: string; admissionNumber: string; rollNumber: string | null; sectionName: string | null };
    version: number;
    publishedAt: string;
    snapshot?: unknown;
  }[];
};

const OUTCOME: Record<string, string> = {
  promoted: "Promoted",
  not_promoted: "Not promoted",
  not_promoted_attendance: "Not promoted (attendance)",
  promoted_needs_support: "Promoted",
  compartment: "Compartment",
  re_exam: "Re-exam",
  passed: "Passed",
};

const esc = (value: string | null | undefined) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const num = (value: string | null) => {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : value;
};

export const isCardSnapshot = (value: unknown): value is CardSnapshot =>
  typeof value === "object" && value !== null && (value as { v?: unknown }).v === 3 && typeof (value as { card?: unknown }).card === "object";

const isSheet = (value: unknown): value is CardSheet =>
  typeof value === "object" && value !== null && (value as { v?: unknown }).v === 3 && Array.isArray((value as { columns?: unknown }).columns);

const shown = (x: { marks: string | null; fullMarks: string | null; grade: string | null; absent: boolean }) =>
  x.absent ? "Absent" : x.marks != null && x.fullMarks != null ? `${num(x.marks)}/${num(x.fullMarks)}` : (x.grade ?? "");

type Page = { card: CardSet["cards"][number]; snapshot: CardSnapshot };

const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * The card's columns: one per source and part, merged across lines. Lines
 * for different subjects (Class 11: the sciences' Theory and Practical lines,
 * the plain lines for the rest) name the same exam, so "PT 1" prints once.
 * A column no subject on this card has is left out; a result with one
 * column (an exam) prints none, as its marks are the column.
 */
export function cardColumns(sheet: CardSheet, subjects: { cells: Cell[] }[]): { label: string; keys: string[] }[] {
  const used = new Set(subjects.flatMap((x) => x.cells.map((c) => c.column)));
  const merged = new Map<string, { label: string; keys: string[] }>();
  for (const c of sheet.columns) {
    if (!used.has(c.key)) continue;
    const source = c.key.slice(c.key.indexOf(":") + 1);
    const id = `${source}|${(c.parts ?? []).join(",")}`;
    const label = c.parts?.length ? `${c.label} · ${c.parts.map(title).join(" + ")}` : c.label;
    merged.set(id, { label, keys: [...(merged.get(id)?.keys ?? []), c.key] });
  }
  const list = [...merged.values()];
  return list.length > 1 ? list : [];
}

function page({ card, snapshot }: Page, sheet: CardSheet, schoolName: string, className: string): string {
  const s = snapshot.card;
  const byId = new Map(s.subjects.map((x) => [x.subjectId, x]));
  const columns = cardColumns(sheet, s.subjects);
  const head = `<tr><th>Subject</th>${columns.map((c) => `<th class="r">${esc(c.label)}</th>`).join("")}<th class="r">${columns.length ? "Total" : "Marks"}</th><th class="r">Grade</th><th class="r">Result</th></tr>`;
  const rows = sheet.subjects
    .filter((sub) => byId.has(sub.subjectId))
    .map((sub) => {
      const x = byId.get(sub.subjectId)!;
      const cellOf = new Map(x.cells.map((c) => [c.column, c]));
      const cols = columns
        .map((c) => {
          const cell = c.keys.map((k) => cellOf.get(k)).find(Boolean);
          const text = cell ? shown(cell) : "";
          return `<td class="r">${cell && !cell.used ? `<s>${esc(text)}</s>` : esc(text)}</td>`;
        })
        .join("");
      const verdict = x.passed === null ? "" : x.passed ? "Pass" : "Fail";
      const name = `${sub.partOf ? "&nbsp;&nbsp;&nbsp;" : ""}${esc(sub.name)}${sub.counts ? "" : ' <i>(not counted)</i>'}`;
      return `<tr${sub.partOf ? ' class="sub"' : ""}><td>${name}</td>${cols}<td class="r">${esc(shown(x))}</td><td class="r">${esc(x.grade)}</td><td class="r">${verdict}</td></tr>`;
    })
    .join("");
  const rank = sheet.ranks[card.studentId]?.class ?? null;
  const total = s.total != null && s.fullMarks != null ? `${num(s.total)}/${num(s.fullMarks)}` : (s.grade ?? "");
  const line = [s.percent != null ? `${num(s.percent)}%` : null, s.grade, rank != null ? `Rank ${rank} in class` : null].filter(Boolean).join(" · ");
  const verdict = s.outcome ? (OUTCOME[s.outcome] ?? s.outcome) : s.passed === null ? "" : s.passed ? "Pass" : "Fail";
  const who = card.student;
  const klass = [className, who.sectionName].filter(Boolean).join("-");
  const att = s.attendance ? `<p class="note">Attendance: ${s.attendance.attended} of ${s.attendance.working} days (${num(s.attendance.percent)}%)</p>` : "";
  const remark = s.remark ? `<h3>Remark</h3><p class="remark">${esc(s.remark)}</p>` : "";
  const issued = new Date(card.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return `<section class="page">
  <header><div class="logo">${esc(schoolName.slice(0, 1))}</div><div><b>${esc(schoolName)}</b><span>${esc(snapshot.result.label)}</span></div></header>
  <div class="who"><b>${esc(`${who.firstName} ${who.lastName}`.trim())}</b><span>${esc([klass, who.rollNumber ? `roll ${who.rollNumber}` : null, who.admissionNumber].filter(Boolean).join(" · "))}</span></div>
  <table>${head}${rows}</table>
  <div class="tot"><div><b>${esc(total)}</b><span>${esc(line)}</span></div>${verdict ? `<em>${esc(verdict)}</em>` : ""}</div>
  ${remark}${att}
  <p class="foot">Issued ${esc(issued)}${card.version > 1 ? ` · version ${card.version}` : ""}</p>
</section>`;
}

/** The class's cards in the order the API gives (roll order), or one student's; `count` is how many pages. */
export function reportCardsDocument(set: CardSet, fileName: string, studentId?: string): { document: PrintableDocument; count: number } {
  const sheet = isSheet(set.sheet) ? set.sheet : null;
  const pages: Page[] = sheet
    ? set.cards.filter((c) => !studentId || c.studentId === studentId).flatMap((card) => (isCardSnapshot(card.snapshot) ? [{ card, snapshot: card.snapshot }] : []))
    : [];
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, Roboto, "Segoe UI", sans-serif; color: #101828; }
  .page { width: ${A4.width}pt; height: ${A4.height - 2}pt; padding: 40pt 44pt; page-break-after: always; position: relative; overflow: hidden; }
  .page:last-child { page-break-after: auto; }
  header { display: flex; gap: 12pt; align-items: center; padding-bottom: 14pt; border-bottom: 1pt solid #ddd; }
  .logo { width: 34pt; height: 34pt; border-radius: 8pt; background: #101828; color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; font-size: 15pt; }
  header b { display: block; font-size: 14pt; } header span { font-size: 10pt; color: #5d6674; }
  .who { padding: 16pt 0 10pt; } .who b { font-size: 18pt; display: block; } .who span { font-size: 10pt; color: #5d6674; }
  table { width: 100%; border-collapse: collapse; font-size: 11pt; margin-top: 6pt; }
  th { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .5pt; color: #5d6674; text-align: left; padding: 6pt 0 6pt 6pt; }
  td { padding: 7pt 0 7pt 6pt; border-top: 0.6pt solid #e4e7ec; }
  th:first-child, td:first-child { padding-left: 0; }
  tr.sub td { font-size: 9.5pt; color: #5d6674; padding-top: 4pt; padding-bottom: 4pt; }
  i { font-size: 8.5pt; color: #5d6674; font-style: normal; }
  s { color: #98a2b3; }
  .r { text-align: right; }
  .tot { margin-top: 12pt; padding: 12pt; border: 1pt solid #d0d5dd; border-radius: 10pt; display: flex; align-items: center; }
  .tot b { font-size: 17pt; display: block; } .tot span { font-size: 10pt; color: #5d6674; }
  .tot em { margin-left: auto; font-style: normal; font-weight: 700; font-size: 12pt; }
  h3 { font-size: 11pt; margin-top: 18pt; } .remark { font-size: 10.5pt; margin-top: 4pt; }
  .note { margin-top: 14pt; font-size: 10pt; color: #5d6674; }
  .foot { position: absolute; bottom: 30pt; left: 44pt; font-size: 8.5pt; color: #98a2b3; }
  </style></head><body>${sheet ? pages.map((p) => page(p, sheet, set.schoolName, set.className)).join("") : ""}</body></html>`;
  return { document: { html, fileName, width: A4.width, height: A4.height }, count: pages.length };
}
