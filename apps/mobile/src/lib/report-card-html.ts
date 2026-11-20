import type { ReportCardSnapshotV1 } from "@repo/contracts";

import type { PrintableDocument } from "./fee-print";

/**
 * Report cards as printable pages (ADR-078, mockup D2/D3): one A4 page per
 * card, drawn only from the frozen snapshot families see (hard rule 8), so a
 * printed card never disagrees with the app. Built on the phone because the
 * snapshot is already here; the layout is plain and prints in black and white.
 */

const A4 = { width: 595, height: 842 };

const esc = (value: string | null | undefined) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const marks = (value: string | null) => {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : value;
};

function page(card: ReportCardSnapshotV1): string {
  const s = card.student;
  const klass = [s.className.replace(/^Class\s+/i, "Class "), s.sectionName].filter(Boolean).join("-");
  const rows = card.subjects
    .map((sub) => {
      const value = sub.isAbsent
        ? "Absent"
        : sub.isExempted
          ? "Exempt"
          : sub.marksObtained != null && sub.maxMarks != null
            ? `${marks(sub.marksObtained)}/${marks(sub.maxMarks)}`
            : (sub.grade ?? "");
      return `<tr><td>${esc(sub.subjectName)}</td><td class="r">${esc(value)}</td><td class="r">${esc(sub.grade)}</td></tr>`;
    })
    .join("");
  const t = card.totals;
  const total =
    t.totalMarks != null && t.maxMarks != null ? `${marks(t.totalMarks)}/${marks(t.maxMarks)}` : (t.grade ?? "");
  const line = [
    t.percentage != null ? `${marks(t.percentage)}%` : null,
    t.grade,
    t.rankInClass != null ? `Rank ${t.rankInClass} in class` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const verdict = t.isPassed === null ? "" : t.isPassed ? "Pass" : "Fail";
  const areas = card.termAssessments.length
    ? `<h3>Other areas</h3><table>${card.termAssessments
        .map((a) => `<tr><td>${esc(a.areaName)}</td><td class="r">${esc(a.grade)}</td></tr>`)
        .join("")}</table>`
    : "";
  const att = card.attendance
    ? `<p class="att">Attendance: ${card.attendance.daysPresent} of ${card.attendance.workingDays} days${
        card.attendance.percentage ? ` (${marks(card.attendance.percentage)}%)` : ""
      }</p>`
    : "";
  return `<section class="page">
  <header><div class="logo">${esc(card.school.name.slice(0, 1))}</div><div><b>${esc(card.school.name)}</b><span>${esc(
    [card.term?.name, card.academicYear.name].filter(Boolean).join(" · "),
  )}</span></div></header>
  <div class="who"><b>${esc(s.name)}</b><span>${esc(
    [klass, s.rollNumber ? `roll ${s.rollNumber}` : null, s.admissionNumber].filter(Boolean).join(" · "),
  )}</span></div>
  <table><tr><th>Subject</th><th class="r">Marks</th><th class="r">Grade</th></tr>${rows}</table>
  <div class="tot"><div><b>${esc(total)}</b><span>${esc(line)}</span></div>${verdict ? `<em>${verdict}</em>` : ""}</div>
  ${areas}${att}
</section>`;
}

export function reportCardsDocument(cards: ReportCardSnapshotV1[], fileName: string): PrintableDocument {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, Roboto, "Segoe UI", sans-serif; color: #101828; }
  .page { width: ${A4.width}pt; height: ${A4.height}pt; padding: 40pt 44pt; page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  header { display: flex; gap: 12pt; align-items: center; padding-bottom: 14pt; border-bottom: 1pt solid #ddd; }
  .logo { width: 34pt; height: 34pt; border-radius: 8pt; background: #101828; color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; font-size: 15pt; }
  header b { display: block; font-size: 14pt; } header span { font-size: 10pt; color: #5d6674; }
  .who { padding: 16pt 0 10pt; } .who b { font-size: 18pt; display: block; } .who span { font-size: 10pt; color: #5d6674; }
  table { width: 100%; border-collapse: collapse; font-size: 11pt; margin-top: 6pt; }
  th { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .5pt; color: #5d6674; text-align: left; padding: 6pt 0; }
  td { padding: 7pt 0; border-top: 0.6pt solid #e4e7ec; }
  .r { text-align: right; }
  .tot { margin-top: 12pt; padding: 12pt; border: 1pt solid #cfe8db; border-radius: 10pt; display: flex; align-items: center; }
  .tot b { font-size: 17pt; display: block; } .tot span { font-size: 10pt; color: #0b6b3a; }
  .tot em { margin-left: auto; font-style: normal; font-weight: 700; font-size: 11pt; }
  h3 { font-size: 11pt; margin-top: 18pt; }
  .att { margin-top: 14pt; font-size: 10pt; color: #5d6674; }
  </style></head><body>${cards.map(page).join("")}</body></html>`;
  return { html, fileName, width: A4.width, height: A4.height };
}
