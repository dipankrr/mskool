import { z } from "zod";

/**
 * REPORT CARD DESIGNS (ADR-080) — the document a school's card design is,
 * stored in `report_card_templates.layout_config`, written only by the web
 * editor and read by the one renderer (`@repo/contracts/report-card-render`)
 * that both the web preview and the phone's print use. What is designed is
 * what prints.
 *
 * A design is a list of PAGES (1 = one side, 2 = front and back). Each page
 * has a HEADER and a FOOTER of freely placed elements (mm, from the zone's
 * top-left) and a BODY of blocks that stack and grow with the class: marks
 * tables (one per result, as many as the card needs), co-scholastic grades,
 * the result summary, attendance, remarks, the grade key, free text,
 * spacers, and rows that put 2–3 blocks side by side.
 *
 * Results a block shows are named by position ("Term 1", "each term"),
 * never by id, so a design lasts across years.
 */

const mm = z.number().min(0).max(1000);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb colour.");
const id = z.string().min(1).max(64);

// ---------------------------------------------------------------------------
// Paper and style
// ---------------------------------------------------------------------------

export const REPORT_CARD_PAPER = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
  Legal: { widthMm: 216, heightMm: 356 },
  Letter: { widthMm: 216, heightMm: 279 },
} as const;

export const reportCardPaperSchema = z.object({
  size: z.enum(["A4", "A5", "Legal", "Letter", "custom"]).default("A4"),
  /** Used when size is "custom"; presets carry their own. */
  widthMm: z.number().min(50).max(600).default(210),
  heightMm: z.number().min(50).max(900).default(297),
  orientation: z.enum(["portrait", "landscape"]).default("portrait"),
  margins: z
    .object({ top: mm, right: mm, bottom: mm, left: mm })
    .default({ top: 12, right: 12, bottom: 12, left: 12 }),
});

export const REPORT_CARD_FONTS = ["system", "anek-latin", "anek-bangla", "anek-devanagari", "serif"] as const;

export const reportCardStyleSchema = z.object({
  font: z.enum(REPORT_CARD_FONTS).default("system"),
  /** Body text size in pt; tables and blocks scale from it. */
  baseSizePt: z.number().min(6).max(16).default(10),
  /** Text shrinks to fit the page down to this size, then the editor warns. */
  minSizePt: z.number().min(5).max(12).default(7),
  text: color.default("#111827"),
  accent: color.default("#1f3a8a"),
  /** Digits for data: 0-9, Bangla ০-৯ or Devanagari ०-९. */
  digits: z.enum(["latin", "bengali", "devanagari"]).default("latin"),
});

// ---------------------------------------------------------------------------
// Free elements (header and footer)
// ---------------------------------------------------------------------------

/** Every field a text element can show. `custom` is the element's own text. */
export const REPORT_CARD_FIELDS = [
  "schoolName",
  "schoolAddress",
  "schoolAffiliation",
  "resultName",
  "session",
  "studentName",
  "admissionNumber",
  "rollNumber",
  "className",
  "sectionName",
  "classSection",
  "dateOfBirth",
  "fatherName",
  "motherName",
  "issueDate",
  "total",
  "percent",
  "grade",
  "gradePoint",
  "rank",
  "outcome",
  "attendance",
  "custom",
] as const;
export const reportCardFieldSchema = z.enum(REPORT_CARD_FIELDS);
export type ReportCardField = z.infer<typeof reportCardFieldSchema>;

/** `locked`: the editor won't move or resize it by hand (a border, the logo). */
const box = { id, x: mm, y: mm, w: mm, h: mm, locked: z.boolean().optional() };
const textStyle = {
  sizePt: z.number().min(4).max(48).default(10),
  bold: z.boolean().default(false),
  italic: z.boolean().default(false),
  align: z.enum(["left", "center", "right"]).default("left"),
  color: color.optional(),
};

export const reportCardElementSchema = z.discriminatedUnion("type", [
  z.object({
    ...box,
    type: z.literal("text"),
    field: reportCardFieldSchema,
    /** For `custom`, the text; for a field, an optional label before it ("Roll no."). */
    text: z.string().max(300).default(""),
    ...textStyle,
  }),
  z.object({
    ...box,
    type: z.literal("image"),
    source: z.enum(["logo", "photo", "upload"]),
    /** For `upload` (a signature, a seal, an emblem): a storage object id. */
    assetId: z.uuid().nullish(),
    fit: z.enum(["contain", "cover"]).default("contain"),
    radiusMm: mm.default(0),
  }),
  z.object({
    ...box,
    type: z.literal("line"),
    thicknessPt: z.number().min(0.25).max(6).default(0.75),
    color: color.optional(),
  }),
  z.object({
    ...box,
    type: z.literal("box"),
    borderPt: z.number().min(0).max(6).default(0.75),
    color: color.optional(),
    fill: color.nullish(),
    radiusMm: mm.default(0),
  }),
]);
export type ReportCardElement = z.infer<typeof reportCardElementSchema>;

export const reportCardZoneSchema = z.object({
  heightMm: mm.default(30),
  elements: z.array(reportCardElementSchema).max(80).default([]),
});

// ---------------------------------------------------------------------------
// Body blocks
// ---------------------------------------------------------------------------

/**
 * Which result a block shows, by position: the card's own result, the year's
 * Nth term, or the final. A missing one (Term 2 not published) prints blank.
 */
export const reportCardResultRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("this") }),
  z.object({ kind: z.literal("term"), position: z.number().int().min(1).max(6) }),
  z.object({ kind: z.literal("final") }),
]);
export type ReportCardResultRef = z.infer<typeof reportCardResultRefSchema>;

/**
 * A marks table's column.
 * - `sources`: one column per source of the result (Term 1 | Term 2, or
 *   PT | Half-yearly), merged per source and part across subject lines.
 * - `terms`: the year's terms' own totals beside this result (a final made
 *   from Term 3 only can still print Term 1 and Term 2).
 * - `parts`: one column per part (Theory, Practical).
 * - the rest: this result's own number for the subject.
 */
export const REPORT_CARD_COLUMNS = ["sources", "terms", "parts", "marks", "fullMarks", "percent", "grade", "gradePoint", "result", "highest", "average"] as const;
export const reportCardColumnSchema = z.object({
  kind: z.enum(REPORT_CARD_COLUMNS),
  /** Heading; empty = the default ("Marks", "Grade", or the source's name). */
  label: z.string().max(60).default(""),
  /** Share of the table's width; columns without one share what is left. */
  widthPct: z.number().min(0).max(100).nullish(),
});
export type ReportCardColumn = z.infer<typeof reportCardColumnSchema>;

export const REPORT_CARD_SUMMARY = ["total", "percent", "grade", "gradePoint", "rank", "sectionRank", "outcome", "attendance"] as const;

const blockBase = { id };
const tableStyle = {
  borders: z.enum(["all", "outer", "rows", "none"]).default("all"),
  headerFill: color.nullish(),
  showHeader: z.boolean().default(true),
  sizePt: z.number().min(5).max(16).nullish(),
};

const leafBlocks = [
  z.object({
    ...blockBase,
    type: z.literal("marks"),
    title: z.string().max(80).default(""),
    result: reportCardResultRefSchema.default({ kind: "this" }),
    columns: z.array(reportCardColumnSchema).min(1).max(16),
    /** Which subjects: those in the total, grade-only ones, or all. */
    subjects: z.enum(["counted", "graded", "all"]).default("counted"),
    showSubjectNames: z.boolean().default(true),
    /** The subject column's share of the width; empty = as wide as its names need. */
    subjectWidthPct: z.number().min(0).max(100).nullish(),
    /** Rows under the subjects, attached to the table. */
    footerRows: z.array(z.enum(["total", "percent", "grade", "result"])).default([]),
    /** Flowing rows grow with the class; fixed rows match a pre-printed sheet, one subject per printed row. */
    rows: z
      .discriminatedUnion("mode", [
        z.object({ mode: z.literal("flow") }),
        z.object({ mode: z.literal("fixed"), rowHeightMm: z.number().min(3).max(40), count: z.number().int().min(1).max(40) }),
      ])
      .default({ mode: "flow" }),
    ...tableStyle,
  }),
  z.object({
    ...blockBase,
    type: z.literal("summary"),
    fields: z.array(z.enum(REPORT_CARD_SUMMARY)).min(1).max(8),
    layout: z.enum(["row", "box"]).default("box"),
  }),
  z.object({ ...blockBase, type: z.literal("attendance"), label: z.string().max(60).default("Attendance") }),
  z.object({ ...blockBase, type: z.literal("remarks"), label: z.string().max(60).default("Class teacher's remark"), lines: z.number().int().min(1).max(6).default(2) }),
  z.object({ ...blockBase, type: z.literal("gradeKey"), title: z.string().max(60).default("Grading scale") }),
  z.object({
    ...blockBase,
    type: z.literal("text"),
    text: z.string().max(2000).default(""),
    ...textStyle,
  }),
  z.object({ ...blockBase, type: z.literal("spacer"), heightMm: z.number().min(1).max(200).default(6) }),
] as const;

export const reportCardLeafBlockSchema = z.discriminatedUnion("type", leafBlocks);
export type ReportCardLeafBlock = z.infer<typeof reportCardLeafBlockSchema>;

export const reportCardBlockSchema = z.discriminatedUnion("type", [
  ...leafBlocks,
  z.object({
    ...blockBase,
    type: z.literal("row"),
    gapMm: mm.default(4),
    children: z.array(reportCardLeafBlockSchema).min(1).max(3),
  }),
]);
export type ReportCardBlock = z.infer<typeof reportCardBlockSchema>;

// ---------------------------------------------------------------------------
// The design
// ---------------------------------------------------------------------------

export const reportCardPageSchema = z.object({
  /** Printed behind everything (a border, a watermark). */
  backgroundAssetId: z.uuid().nullish(),
  /** How the background meets the page: stretched to it, whole inside it, or filling it (cropped). */
  backgroundFit: z.enum(["fill", "contain", "cover"]).default("fill"),
  /** A scan of a pre-printed sheet: shown faded in the editor, never printed. */
  guideAssetId: z.uuid().nullish(),
  header: reportCardZoneSchema.default({ heightMm: 30, elements: [] }),
  body: z.array(reportCardBlockSchema).max(40).default([]),
  footer: reportCardZoneSchema.default({ heightMm: 20, elements: [] }),
});
export type ReportCardPage = z.infer<typeof reportCardPageSchema>;

export const reportCardDesignSchema = z.object({
  v: z.literal(1),
  paper: reportCardPaperSchema.default({ size: "A4", widthMm: 210, heightMm: 297, orientation: "portrait", margins: { top: 12, right: 12, bottom: 12, left: 12 } }),
  style: reportCardStyleSchema.default({ font: "system", baseSizePt: 10, minSizePt: 7, text: "#111827", accent: "#1f3a8a", digits: "latin" }),
  pages: z.array(reportCardPageSchema).min(1).max(2),
});
export type ReportCardDesign = z.infer<typeof reportCardDesignSchema>;
export type ReportCardDesignInput = z.input<typeof reportCardDesignSchema>;

// ---------------------------------------------------------------------------
// The designs list and its writes
// ---------------------------------------------------------------------------

export const reportCardResultKindSchema = z.enum(["exam", "term", "final"]);

export const reportCardTemplateRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  applicableClassIds: z.array(z.uuid()),
  resultKinds: z.array(reportCardResultKindSchema),
  isDefault: z.boolean(),
  design: reportCardDesignSchema,
  updatedAt: z.date(),
  /** Image links for the design's asset ids (logo, signatures, backgrounds, guides). */
  images: z.record(z.string(), z.string()),
});
export type ReportCardTemplateRow = z.infer<typeof reportCardTemplateRowSchema>;

export const saveReportCardTemplateInput = z.object({
  /** Absent = a new design. */
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Give the design a name.").max(100),
  applicableClassIds: z.array(z.uuid()).max(100).default([]),
  resultKinds: z.array(reportCardResultKindSchema).max(3).default([]),
  isDefault: z.boolean().default(false),
  design: reportCardDesignSchema,
});
export type SaveReportCardTemplateInput = z.input<typeof saveReportCardTemplateInput>;

/** What the editor previews with: one class's live result, shaped exactly like published cards. */
export const reportCardPreviewInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("exam"), examId: z.uuid() }),
    z.object({ kind: z.literal("term"), termId: z.uuid() }),
    z.object({ kind: z.literal("final") }),
  ]),
});
