import { reportCardDesignSchema, type ReportCardDesign, type ReportCardDesignInput } from "./contracts/report_card_design.contract";

/**
 * STARTER DESIGNS (ADR-080): what a school copies instead of starting from an
 * empty page. Blank is always offered. Positions are mm inside the margins of
 * an A4 portrait page (186 mm wide). Parsed through the schema, so defaults
 * fill in and a starter can never be a shape the editor can't open.
 */

const W = 186;

const blank: ReportCardDesignInput = {
  v: 1,
  pages: [{ header: { heightMm: 20, elements: [] }, body: [], footer: { heightMm: 15, elements: [] } }],
};

const signatures = (y: number) => [
  { id: "sig-ct", type: "text" as const, field: "custom" as const, text: "Class teacher", x: 0, y, w: 50, h: 6, align: "center" as const, sizePt: 9 },
  { id: "sig-pr", type: "text" as const, field: "custom" as const, text: "Principal", x: W / 2 - 25, y, w: 50, h: 6, align: "center" as const, sizePt: 9 },
  { id: "sig-pa", type: "text" as const, field: "custom" as const, text: "Parent", x: W - 50, y, w: 50, h: 6, align: "center" as const, sizePt: 9 },
  { id: "sig-l1", type: "line" as const, x: 5, y: y - 1, w: 40, h: 0 },
  { id: "sig-l2", type: "line" as const, x: W / 2 - 20, y: y - 1, w: 40, h: 0 },
  { id: "sig-l3", type: "line" as const, x: W - 45, y: y - 1, w: 40, h: 0 },
];

const studentLines = (y: number) => [
  { id: "f-name", type: "text" as const, field: "studentName" as const, text: "Name:", x: 0, y, w: 110, h: 6, sizePt: 11, bold: true },
  { id: "f-class", type: "text" as const, field: "classSection" as const, text: "Class:", x: 120, y, w: 66, h: 6, sizePt: 10 },
  { id: "f-adm", type: "text" as const, field: "admissionNumber" as const, text: "Adm. no.:", x: 0, y: y + 7, w: 60, h: 6, sizePt: 9 },
  { id: "f-roll", type: "text" as const, field: "rollNumber" as const, text: "Roll no.:", x: 62, y: y + 7, w: 50, h: 6, sizePt: 9 },
  { id: "f-dob", type: "text" as const, field: "dateOfBirth" as const, text: "Date of birth:", x: 120, y: y + 7, w: 66, h: 6, sizePt: 9 },
  { id: "f-father", type: "text" as const, field: "fatherName" as const, text: "Father:", x: 0, y: y + 13, w: 90, h: 6, sizePt: 9 },
  { id: "f-mother", type: "text" as const, field: "motherName" as const, text: "Mother:", x: 92, y: y + 13, w: 94, h: 6, sizePt: 9 },
];

const classic: ReportCardDesignInput = {
  v: 1,
  pages: [
    {
      header: {
        heightMm: 52,
        elements: [
          { id: "logo", type: "image", source: "logo", x: 0, y: 0, w: 22, h: 22 },
          { id: "school", type: "text", field: "schoolName", x: 26, y: 1, w: W - 52, h: 9, sizePt: 17, bold: true, align: "center" },
          { id: "address", type: "text", field: "schoolAddress", x: 26, y: 10, w: W - 52, h: 5, sizePt: 9, align: "center" },
          { id: "result", type: "text", field: "resultName", text: "Report card ·", x: 26, y: 16, w: W - 52, h: 6, sizePt: 11, bold: true, align: "center" },
          { id: "session", type: "text", field: "session", text: "Session", x: 26, y: 22, w: W - 52, h: 5, sizePt: 9, align: "center" },
          { id: "rule", type: "line", x: 0, y: 28, w: W, h: 0, thicknessPt: 1.2 },
          ...studentLines(31),
        ],
      },
      body: [
        { id: "marks", type: "marks", columns: [{ kind: "sources" }, { kind: "marks", label: "Total" }, { kind: "grade" }], footerRows: ["total", "percent"] },
        { id: "co", type: "marks", title: "Co-scholastic areas", subjects: "graded", columns: [{ kind: "grade" }] },
        { id: "sum", type: "summary", fields: ["percent", "grade", "rank", "attendance", "outcome"] },
        { id: "rem", type: "remarks" },
        { id: "key", type: "gradeKey" },
      ],
      footer: { heightMm: 18, elements: [...signatures(10), { id: "issued", type: "text", field: "issueDate", text: "Issued", x: 0, y: 0, w: 70, h: 5, sizePt: 8 }] },
    },
  ],
};

const modern: ReportCardDesignInput = {
  v: 1,
  style: { accent: "#0f766e" },
  pages: [
    {
      header: {
        heightMm: 50,
        elements: [
          { id: "band", type: "box", x: 0, y: 0, w: W, h: 26, borderPt: 0, fill: "#0f766e", radiusMm: 3 },
          { id: "logo", type: "image", source: "logo", x: 4, y: 3, w: 20, h: 20, radiusMm: 10 },
          { id: "school", type: "text", field: "schoolName", x: 28, y: 4, w: 110, h: 8, sizePt: 16, bold: true, color: "#ffffff" },
          { id: "result", type: "text", field: "resultName", x: 28, y: 13, w: 110, h: 6, sizePt: 10, color: "#ccfbf1" },
          { id: "session", type: "text", field: "session", x: 28, y: 19, w: 110, h: 5, sizePt: 9, color: "#ccfbf1" },
          { id: "photo", type: "image", source: "photo", x: W - 22, y: 28, w: 22, h: 22, fit: "cover", radiusMm: 2 },
          { id: "f-name", type: "text", field: "studentName", x: 0, y: 30, w: 140, h: 7, sizePt: 13, bold: true },
          { id: "f-class", type: "text", field: "classSection", text: "Class", x: 0, y: 38, w: 70, h: 5, sizePt: 9 },
          { id: "f-roll", type: "text", field: "rollNumber", text: "Roll", x: 70, y: 38, w: 40, h: 5, sizePt: 9 },
          { id: "f-adm", type: "text", field: "admissionNumber", text: "Adm.", x: 110, y: 38, w: 50, h: 5, sizePt: 9 },
        ],
      },
      body: [
        { id: "sum", type: "summary", fields: ["total", "percent", "grade", "rank", "outcome"] },
        { id: "marks", type: "marks", borders: "rows", headerFill: "#ccfbf1", columns: [{ kind: "sources" }, { kind: "marks" }, { kind: "grade" }, { kind: "highest" }] },
        { id: "two", type: "row", children: [{ id: "att", type: "attendance" }, { id: "key", type: "gradeKey" }] },
        { id: "rem", type: "remarks" },
      ],
      footer: { heightMm: 16, elements: signatures(9) },
    },
  ],
};

const board: ReportCardDesignInput = {
  v: 1,
  pages: [
    {
      header: {
        heightMm: 52,
        elements: [
          { id: "logo", type: "image", source: "logo", x: 0, y: 0, w: 20, h: 20 },
          { id: "school", type: "text", field: "schoolName", x: 22, y: 0, w: W - 44, h: 8, sizePt: 15, bold: true, align: "center" },
          { id: "aff", type: "text", field: "schoolAffiliation", text: "Affiliation no.", x: 22, y: 8, w: W - 44, h: 5, sizePt: 8, align: "center" },
          { id: "result", type: "text", field: "custom", text: "RECORD OF ACADEMIC PERFORMANCE", x: 22, y: 14, w: W - 44, h: 6, sizePt: 11, bold: true, align: "center" },
          { id: "session", type: "text", field: "session", text: "Session", x: 22, y: 20, w: W - 44, h: 5, sizePt: 9, align: "center" },
          { id: "frame", type: "box", x: 0, y: 28, w: W, h: 22, borderPt: 0.6 },
          ...studentLines(30).map((e) => ({ ...e, x: e.x + 2 })),
        ],
      },
      body: [
        { id: "t1", type: "row", children: [
          { id: "m1", type: "marks", title: "Term 1", result: { kind: "term", position: 1 }, columns: [{ kind: "sources" }, { kind: "marks", label: "Total" }, { kind: "grade" }] },
          { id: "m2", type: "marks", title: "Term 2", result: { kind: "term", position: 2 }, showSubjectNames: false, columns: [{ kind: "sources" }, { kind: "marks", label: "Total" }, { kind: "grade" }] },
        ] },
        { id: "co", type: "marks", title: "Co-scholastic areas (on a 3-point scale)", subjects: "graded", columns: [{ kind: "terms" }] },
        { id: "sum", type: "summary", fields: ["total", "percent", "grade", "outcome"], layout: "row" },
        { id: "att", type: "attendance" },
        { id: "rem", type: "remarks" },
      ],
      footer: { heightMm: 16, elements: signatures(9) },
    },
    {
      header: { heightMm: 10, elements: [{ id: "back-t", type: "text", field: "custom", text: "Instructions", x: 0, y: 0, w: W, h: 8, sizePt: 12, bold: true, align: "center" }] },
      body: [
        { id: "key", type: "gradeKey", title: "Grading scale" },
        { id: "ins", type: "text", text: "Grades are awarded on an 8-point scale.\nA student must get at least 33% in each subject to pass.", sizePt: 10 },
      ],
      footer: { heightMm: 10, elements: [] },
    },
  ],
};

const preprinted: ReportCardDesignInput = {
  v: 1,
  paper: { margins: { top: 0, right: 0, bottom: 0, left: 0 } },
  pages: [
    {
      header: {
        heightMm: 70,
        elements: [
          { id: "f-name", type: "text", field: "studentName", x: 45, y: 52, w: 100, h: 6, sizePt: 11 },
          { id: "f-class", type: "text", field: "classSection", x: 160, y: 52, w: 45, h: 6, sizePt: 11 },
          { id: "f-roll", type: "text", field: "rollNumber", x: 45, y: 60, w: 40, h: 6, sizePt: 11 },
        ],
      },
      body: [
        { id: "marks", type: "marks", borders: "none", showHeader: false, showSubjectNames: false, rows: { mode: "fixed", rowHeightMm: 9, count: 8 }, columns: [{ kind: "marks", widthPct: 25 }, { kind: "grade", widthPct: 15 }] },
      ],
      footer: { heightMm: 30, elements: [] },
    },
  ],
};

export const REPORT_CARD_STARTERS: { key: string; name: string; description: string; design: ReportCardDesign }[] = [
  { key: "blank", name: "Blank", description: "An empty A4 page to build on.", design: reportCardDesignSchema.parse(blank) },
  { key: "classic", name: "Classic", description: "Logo and school centred, student details, one marks table, summary, remarks and signatures.", design: reportCardDesignSchema.parse(classic) },
  { key: "modern", name: "Modern", description: "A coloured band, the student's photo, a summary first and class highest beside each mark.", design: reportCardDesignSchema.parse(modern) },
  { key: "board", name: "Board style", description: "Term 1 and Term 2 side by side, co-scholastic areas, and a back page with the grade key.", design: reportCardDesignSchema.parse(board) },
  { key: "preprinted", name: "Pre-printed paper", description: "Data only, no lines or labels: marks land in a pre-printed sheet's rows.", design: reportCardDesignSchema.parse(preprinted) },
];
