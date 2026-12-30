import { describe, expect, it } from "vitest";
import { reportCardDesignSchema, type ReportCardDesignInput } from "@repo/contracts";
import { renderReportCards, type RenderInput, type RenderResult } from "@repo/contracts/report-card-render";
import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";

/**
 * The one renderer behind the web editor's preview and the phone's print
 * (ADR-080): designs + frozen cards → pages. Pure, so no database here.
 */

const subject = (subjectId: string, marks: string | null, o: Partial<RenderResult["card"]["subjects"][number]> = {}) => ({
  subjectId,
  marks,
  fullMarks: marks === null ? null : "100.00",
  percent: marks,
  grade: marks === null ? "A" : Number(marks) >= 60 ? "B1" : "C2",
  gradePoint: null,
  passed: marks === null ? true : Number(marks) >= 33,
  absent: false,
  counts: marks !== null,
  parts: [],
  cells: [],
  ...o,
});

const sheet = (label: string, kind: "exam" | "term" | "final" = "term"): RenderResult["sheet"] => ({
  result: { kind, label },
  columns: [
    { key: "0:exam:pt", label: "PT 1", parts: null },
    { key: "1:exam:hy", label: "Half-yearly", parts: null },
  ],
  subjects: [
    { subjectId: "en", name: "English <lit>", counts: true, marks: "number", partOf: null, parts: [] },
    { subjectId: "ma", name: "Maths", counts: true, marks: "number", partOf: null, parts: [] },
    { subjectId: "art", name: "Art", counts: false, marks: "grade", partOf: null, parts: [] },
  ],
  gradeKey: { defaultScaleId: "s", scales: { s: { name: "CBSE", bands: [{ label: "A1", min: "91", max: "100", gradePoint: "10" }, { label: "E", min: "0", max: "32", gradePoint: null }] } } },
  stats: { subjects: [{ subjectId: "en", class: { highest: "92.00", average: "71.50" } }] },
  ranks: { s1: { class: 3, section: 1 } },
});

const term1: RenderResult = {
  card: {
    total: "150.00",
    fullMarks: "200.00",
    percent: "75.00",
    grade: "B1",
    gradePoint: "8.00",
    passed: true,
    outcome: null,
    attendance: { attended: 90, working: 100, percent: "90.00" },
    remark: "Keeps trying.",
    subjects: [
      subject("en", "80.00", { cells: [{ column: "0:exam:pt", marks: "16.00", fullMarks: "20.00", percent: "80.00", grade: null, absent: false, used: true }, { column: "1:exam:hy", marks: "64.00", fullMarks: "80.00", percent: "80.00", grade: null, absent: false, used: false }] }),
      subject("ma", "70.00"),
      subject("art", null),
    ],
  },
  sheet: sheet("Term 1"),
};

const input = (o: Partial<RenderInput> = {}): RenderInput => ({
  school: { name: "Demo School", address: "MG Road", affiliation: null, logoUrl: null },
  student: { studentId: "s1", name: "Asha Roy", admissionNumber: "A-1", rollNumber: "4", className: "Class 6", sectionName: "A", dateOfBirth: "2014-04-12", fatherName: "Ravi Roy", motherName: null, photoUrl: null },
  session: "2026-27",
  issuedAt: "2027-03-20T05:00:00Z",
  main: term1,
  terms: [term1, null],
  final: null,
  ...o,
});

const design = (d: Partial<ReportCardDesignInput> & { pages: ReportCardDesignInput["pages"] }) => reportCardDesignSchema.parse({ v: 1, ...d });

describe("report card renderer", () => {
  it("draws header fields, a marks table from the frozen card, and escapes text", () => {
    const out = renderReportCards(
      design({
        pages: [
          {
            header: { heightMm: 20, elements: [{ id: "n", type: "text", field: "studentName", text: "Name:", x: 0, y: 0, w: 80, h: 6 }, { id: "r", type: "text", field: "rank", text: "Rank", x: 90, y: 0, w: 40, h: 6 }] },
            body: [{ id: "m", type: "marks", columns: [{ kind: "sources" }, { kind: "marks" }, { kind: "grade" }, { kind: "highest" }], footerRows: ["total"] }],
          },
        ],
      }),
      [input()],
    );
    expect(out.pages).toBe(1);
    expect(out.html).toContain("Name: Asha Roy");
    expect(out.html).toContain("Rank 3");
    expect(out.html).toContain("English &lt;lit&gt;");
    expect(out.html).toContain('<th data-col="0">PT 1</th><th data-col="0">Half-yearly</th><th data-col="1">Marks</th><th data-col="2">Grade</th><th data-col="3">Highest</th>');
    // Best N left the Half-yearly out: struck, still shown.
    expect(out.html).toContain("<td>16/20</td><td><s>64/80</s></td><td>80/100</td><td>B1</td><td>92</td>");
    expect(out.html).toContain('<td class="sub">Total</td><td></td><td></td><td>150/200</td>');
    expect(out.html).not.toContain(">Art<");
    expect(out.overflow).toEqual([]);
  });

  it("prints a missing term as not published, and other terms beside this result", () => {
    const out = renderReportCards(
      design({ pages: [{ body: [{ id: "t2", type: "marks", title: "Term 2", result: { kind: "term", position: 2 }, columns: [{ kind: "marks" }] }, { id: "co", type: "marks", subjects: "graded", columns: [{ kind: "terms" }] }] }] }),
      [input()],
    );
    expect(out.html).toContain("Term 2 isn&#39;t published yet.".replace("&#39;", "'"));
    expect(out.html).toContain('<th data-col="0">Term 1</th><th data-col="0">Term 2</th>');
    expect(out.html).toContain('<td class="sub">Art</td><td>A</td><td></td>');
  });

  it("never puts this result's total under another column's heading", () => {
    const foot = (columns: { kind: "terms" | "highest" | "grade" }[]) =>
      renderReportCards(design({ pages: [{ body: [{ id: "m", type: "marks", columns, footerRows: ["total", "result"] }] }] }), [input()]).html.match(/<tr class="foot">.*?<\/tr>/g);
    // Term 2 isn't published: blank, not this result's figures.
    expect(foot([{ kind: "terms" }])).toEqual(['<tr class="foot"><td class="sub">Total</td><td>150/200</td><td></td></tr>', '<tr class="foot"><td class="sub">Result</td><td>Pass</td><td></td></tr>']);
    // No column for a total: it runs the row's width.
    expect(foot([{ kind: "grade" }, { kind: "highest" }])![0]).toBe('<tr class="foot"><td class="sub">Total</td><td colspan="2">150/200</td></tr>');
  });

  it("fills a pre-printed sheet's fixed rows, and warns when the class has more subjects than rows", () => {
    const fixed = (count: number) =>
      design({ pages: [{ body: [{ id: "m", type: "marks", showHeader: false, showSubjectNames: false, borders: "none", rows: { mode: "fixed", rowHeightMm: 9, count }, columns: [{ kind: "marks" }] }] }] });
    const ok = renderReportCards(fixed(4), [input()]);
    expect(ok.html.match(/<tr style="height:9mm">/g)).toHaveLength(4);
    expect(ok.html).not.toContain("Maths");
    expect(ok.overflow).toEqual([]);
    expect(renderReportCards(fixed(1), [input()]).overflow).toHaveLength(1);
  });

  it("writes data in Bangla digits when the design asks", () => {
    const out = renderReportCards(design({ style: { digits: "bengali" }, pages: [{ body: [{ id: "m", type: "marks", columns: [{ kind: "marks" }] }] }] }), [input()]);
    expect(out.html).toContain("<td>৮০/১০০</td>");
  });

  it("shrinks text to fit, then reports a page that still doesn't", () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `m${i}`, type: "marks" as const, columns: [{ kind: "marks" as const }] }));
    const fits = renderReportCards(design({ pages: [{ body: many }] }), [input()]);
    expect(fits.overflow).toEqual([]);
    const crowded = renderReportCards(design({ style: { baseSizePt: 12, minSizePt: 7 }, pages: [{ body: Array.from({ length: 14 }, (_, i) => ({ ...many[0]!, id: `x${i}` })) }] }), [input()]);
    expect(crowded.sizes.s1).toBeLessThan(12);
    const tooMuch = renderReportCards(design({ pages: [{ body: Array.from({ length: 40 }, (_, i) => ({ ...many[0]!, id: `y${i}` })) }] }), [input()]);
    expect(tooMuch.overflow[0]).toMatchObject({ studentId: "s1", page: 1 });
    expect(tooMuch.sizes.s1).toBe(7);
  });

  it("orders two-sided cards front, back… or all fronts then all backs", () => {
    const two = design({ pages: [{ body: [{ id: "a", type: "text", text: "FRONT" }] }, { body: [{ id: "b", type: "text", text: "BACK" }] }] });
    const second = input({ student: { ...input().student, studentId: "s2" } });
    const order = (html: string) => [...html.matchAll(/FRONT|BACK/g)].map((m) => m[0]);
    expect(order(renderReportCards(two, [input(), second]).html)).toEqual(["FRONT", "BACK", "FRONT", "BACK"]);
    expect(order(renderReportCards(two, [input(), second], { order: "fronts-then-backs" }).html)).toEqual(["FRONT", "FRONT", "BACK", "BACK"]);
  });

  it("leaves out a flowing table with no subjects to list", () => {
    const noGraded: RenderResult = { ...term1, card: { ...term1.card, subjects: term1.card.subjects.filter((x) => x.subjectId !== "art") } };
    const out = renderReportCards(design({ pages: [{ body: [{ id: "co", type: "marks", title: "Co-scholastic", subjects: "graded", columns: [{ kind: "grade" }] }] }] }), [input({ main: noGraded })]);
    expect(out.html).not.toContain("Co-scholastic");
  });

  it("never prints the pre-printed sheet's guide scan", () => {
    const d = design({ pages: [{ guideAssetId: "00000000-0000-4000-8000-000000000001", body: [] }] });
    const images = { "00000000-0000-4000-8000-000000000001": "https://x/scan.png" };
    expect(renderReportCards(d, [input()], { images }).html).not.toContain("scan.png");
    expect(renderReportCards(d, [input()], { images, showGuide: true }).html).toContain("scan.png");
  });

  it("opens every starter design and draws it without overflow", () => {
    for (const s of REPORT_CARD_STARTERS) {
      const out = renderReportCards(s.design, [input()]);
      expect(out.pages, s.key).toBe(s.design.pages.length);
      expect(out.overflow, s.key).toEqual([]);
    }
  });

  it("tags each column for the editor and shares a width between the columns one expands into", () => {
    const out = renderReportCards(
      design({ pages: [{ body: [{ id: "m", type: "marks", subjectWidthPct: 40, columns: [{ kind: "terms", widthPct: 30 }, { kind: "grade", widthPct: 10 }] }] }] }),
      [input()],
    );
    expect(out.html).toContain('class="mt b-all fx"');
    expect(out.html).toContain('<th class="sub" data-col="sub" style="width:40%">Subject</th>');
    expect(out.html.match(/<th data-col="0" style="width:15%">/g)).toHaveLength(2);
    expect(out.html).toContain('<th data-col="1" style="width:10%">Grade</th>');
  });

  it("carries its own fonts when given them, in place of the Google Fonts link", () => {
    const d = design({ style: { font: "anek-bangla" }, pages: [{ body: [] }] });
    expect(renderReportCards(d, [input()]).html).toContain("fonts.googleapis.com");
    const own = renderReportCards(d, [input()], { fontCss: "@font-face{x}" }).html;
    expect(own).toContain("<style>@font-face{x}</style>");
    expect(own).not.toContain("fonts.googleapis.com");
  });
});
