import type { PrintableDocument } from "./fee-print";

/**
 * RESULTS v2 REPORT CARDS as printable pages (ADR-079): one A4 page per card,
 * drawn only from the frozen snapshot the publish wrote (hard rule 8), so a
 * printed card never disagrees with what families see. The layout is a plain
 * placeholder in black and white; a designed marksheet replaces only this file.
 */

const A4 = { width: 595, height: 842 };

/** The parts of a v2 snapshot this page reads (results-publish.service writeCards). */
export type CardSnapshotV2 = {
  v: 2;
  result: { label: string };
  subjects: { subjectId: string; name: string; counts: boolean; partOf: string | null }[];
  student: {
    firstName: string;
    lastName: string;
    admissionNumber: string;
    rollNumber: string | null;
    sectionName: string | null;
    total: string | null;
    fullMarks: string | null;
    percent: string | null;
    grade: string | null;
    passed: boolean | null;
    outcome: string | null;
    ranks: { class: number | null };
    attendancePercent: string | null;
    remark: string | null;
    subjects: { subjectId: string; marks: string | null; fullMarks: string | null; grade: string | null; passed: boolean | null; absent: boolean; counts: boolean }[];
  };
};

export type PrintableCard = { snapshot: CardSnapshotV2; version: number; publishedAt: string };

const OUTCOME: Record<string, string> = {
  promoted: "Promoted",
  not_promoted: "Not promoted",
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

export const isCardSnapshotV2 = (value: unknown): value is CardSnapshotV2 =>
  typeof value === "object" && value !== null && (value as { v?: unknown }).v === 2 && typeof (value as { student?: unknown }).student === "object";

function page(card: PrintableCard, schoolName: string, className: string): string {
  const { snapshot } = card;
  const s = snapshot.student;
  const byId = new Map(s.subjects.map((x) => [x.subjectId, x]));
  const rows = snapshot.subjects
    .filter((sub) => byId.has(sub.subjectId))
    .map((sub) => {
      const x = byId.get(sub.subjectId)!;
      const value = x.absent ? "Absent" : x.marks != null && x.fullMarks != null ? `${num(x.marks)}/${num(x.fullMarks)}` : (x.grade ?? "");
      const verdict = x.passed === null ? "" : x.passed ? "Pass" : "Fail";
      const name = `${sub.partOf ? "&nbsp;&nbsp;&nbsp;" : ""}${esc(sub.name)}${sub.counts ? "" : ' <i>(not counted)</i>'}`;
      return `<tr${sub.partOf ? ' class="sub"' : ""}><td>${name}</td><td class="r">${esc(value)}</td><td class="r">${esc(x.grade)}</td><td class="r">${verdict}</td></tr>`;
    })
    .join("");
  const total = s.total != null && s.fullMarks != null ? `${num(s.total)}/${num(s.fullMarks)}` : (s.grade ?? "");
  const line = [s.percent != null ? `${num(s.percent)}%` : null, s.grade, s.ranks.class != null ? `Rank ${s.ranks.class} in class` : null].filter(Boolean).join(" · ");
  const verdict = s.outcome ? (OUTCOME[s.outcome] ?? s.outcome) : s.passed === null ? "" : s.passed ? "Pass" : "Fail";
  const klass = [className, s.sectionName].filter(Boolean).join("-");
  const att = s.attendancePercent ? `<p class="note">Attendance: ${num(s.attendancePercent)}%</p>` : "";
  const remark = s.remark ? `<h3>Remark</h3><p class="remark">${esc(s.remark)}</p>` : "";
  const issued = new Date(card.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return `<section class="page">
  <header><div class="logo">${esc(schoolName.slice(0, 1))}</div><div><b>${esc(schoolName)}</b><span>${esc(snapshot.result.label)}</span></div></header>
  <div class="who"><b>${esc(`${s.firstName} ${s.lastName}`.trim())}</b><span>${esc([klass, s.rollNumber ? `roll ${s.rollNumber}` : null, s.admissionNumber].filter(Boolean).join(" · "))}</span></div>
  <table><tr><th>Subject</th><th class="r">Marks</th><th class="r">Grade</th><th class="r">Result</th></tr>${rows}</table>
  <div class="tot"><div><b>${esc(total)}</b><span>${esc(line)}</span></div>${verdict ? `<em>${esc(verdict)}</em>` : ""}</div>
  ${remark}${att}
  <p class="foot">Issued ${esc(issued)}${card.version > 1 ? ` · version ${card.version}` : ""}</p>
</section>`;
}

export function reportCardsV2Document(cards: PrintableCard[], schoolName: string, className: string, fileName: string): PrintableDocument {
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
  th { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .5pt; color: #5d6674; text-align: left; padding: 6pt 0; }
  td { padding: 7pt 0; border-top: 0.6pt solid #e4e7ec; }
  tr.sub td { font-size: 9.5pt; color: #5d6674; padding: 4pt 0; }
  i { font-size: 8.5pt; color: #5d6674; font-style: normal; }
  .r { text-align: right; }
  .tot { margin-top: 12pt; padding: 12pt; border: 1pt solid #d0d5dd; border-radius: 10pt; display: flex; align-items: center; }
  .tot b { font-size: 17pt; display: block; } .tot span { font-size: 10pt; color: #5d6674; }
  .tot em { margin-left: auto; font-style: normal; font-weight: 700; font-size: 12pt; }
  h3 { font-size: 11pt; margin-top: 18pt; } .remark { font-size: 10.5pt; margin-top: 4pt; }
  .note { margin-top: 14pt; font-size: 10pt; color: #5d6674; }
  .foot { position: absolute; bottom: 30pt; left: 44pt; font-size: 8.5pt; color: #98a2b3; }
  </style></head><body>${cards.map((c) => page(c, schoolName, className)).join("")}</body></html>`;
  return { html, fileName, width: A4.width, height: A4.height };
}
