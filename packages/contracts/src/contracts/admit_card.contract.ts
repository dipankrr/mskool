import { z } from "zod";
import { imageRefSchema } from "./storage.contract";

/**
 * ADMIT CARDS (ADR-077) — one exam, one class, one section (or all of them),
 * printed from the phone's Print screen. The server draws the pages; the phone
 * turns them into a PDF (ADR-059's pattern).
 *
 * Nothing is stored. Whether a student "has dues" is worked out on every read
 * from the fee tables, as of a day the caller picks (the exam's first paper by
 * default), so a parent who pays at the counter is clear on the next read.
 *
 * `planAdmitCards` is shared by the phone (to count cards, notices and sheets
 * before printing) and the server (to lay the pages out), so the two agree.
 */

const isoDate = z.iso.date();

/** Who goes in the stack. `selected` takes `studentIds`. */
export const admitWhoSchema = z.enum(["everyone", "clear", "dues", "selected"]);
export type AdmitWho = z.infer<typeof admitWhoSchema>;

/**
 * What prints for a student with dues:
 *   card_notice  the card on the top half of a sheet, the due notice on the bottom half
 *   amount       the card with one boxed "Fees due" line
 *   card         the card as if nothing were due
 *   notice       the notice instead of the card (the card is held)
 *   hold         nothing
 */
export const admitDuesTreatmentSchema = z.enum(["card_notice", "amount", "card", "notice", "hold"]);
export type AdmitDuesTreatment = z.infer<typeof admitDuesTreatmentSchema>;

export const admitLayoutSchema = z.enum(["two", "one"]);
export type AdmitLayout = z.infer<typeof admitLayoutSchema>;

/** How much of the fee picture the caller may see. */
export const admitFeeVisibilitySchema = z.enum(["amounts", "flag", "none"]);
export type AdmitFeeVisibility = z.infer<typeof admitFeeVisibilitySchema>;

/** The list read: which exam, and (through the procedure) which class and section. */
export const admitCardListInput = z.object({
  examId: z.uuid(),
  /** Count dues falling due on or before this day. Defaults to the class's first paper. */
  duesAsOf: isoDate.optional(),
});

export const admitPaperSchema = z.object({
  subjectName: z.string(),
  /** Null: the paper is for every section of the class. */
  sectionId: z.uuid().nullable(),
  examDate: z.string(),
  startTime: z.string(),
  durationMinutes: z.number().int(),
  venue: z.string().nullable(),
});
export type AdmitPaper = z.infer<typeof admitPaperSchema>;

export const admitStudentSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNumber: z.string(),
  rollNumber: z.string().nullable(),
  sectionId: z.uuid().nullable(),
  sectionName: z.string().nullable(),
  photo: imageRefSchema.nullable(),
  /** The amount due as of `duesAsOf`; null unless the caller may see amounts. */
  due: z.string().nullable(),
  /** Null when the caller may not see fees at all. */
  hasDues: z.boolean().nullable(),
  /** Part of what is due was carried from an earlier session. Null without amounts. */
  previousDues: z.boolean().nullable(),
});
export type AdmitStudent = z.infer<typeof admitStudentSchema>;

export const admitCardListSchema = z.object({
  exam: z.object({
    id: z.uuid(),
    name: z.string(),
    termName: z.string().nullable(),
  }),
  className: z.string(),
  /** This class's papers, in date order. Empty: nothing is scheduled for it yet. */
  papers: z.array(admitPaperSchema),
  /** The class's first and last paper, or null when it has none. */
  firstDate: z.string().nullable(),
  lastDate: z.string().nullable(),
  duesAsOf: z.string(),
  /** The day the list falls back to: the class's first paper, else today. */
  defaultDuesAsOf: z.string(),
  today: z.string(),
  fees: admitFeeVisibilitySchema,
  students: z.array(admitStudentSchema),
  /** Null when the caller may not see fees. */
  withDues: z.number().int().nullable(),
  /** Null unless the caller may see amounts. */
  duesTotal: z.string().nullable(),
});
export type AdmitCardList = z.infer<typeof admitCardListSchema>;

/** One student's dues, line by line, for the sheet behind a row's print button. */
export const admitStudentDuesInput = z.object({
  id: z.uuid(),
  academicYearId: z.uuid(),
  duesAsOf: isoDate,
});
export const admitDueLineSchema = z.object({
  label: z.string(),
  dueDate: z.string().nullable(),
  amount: z.string(),
});
export const admitStudentDuesSchema = z.object({
  lines: z.array(admitDueLineSchema),
  total: z.string(),
});
export type AdmitStudentDues = z.infer<typeof admitStudentDuesSchema>;

export const admitCardDocumentInput = z.object({
  examId: z.uuid(),
  duesAsOf: isoDate,
  who: admitWhoSchema,
  dues: admitDuesTreatmentSchema,
  /** With `clear`: also print notices for the students whose cards are held. */
  alsoNotices: z.boolean().default(false),
  layout: admitLayoutSchema,
  timetable: z.boolean(),
  /** With `selected`: the ticked students. */
  studentIds: z.array(z.uuid()).max(500).optional(),
});
export type AdmitCardDocumentInput = z.infer<typeof admitCardDocumentInput>;

export const admitCardDocumentSchema = z.object({
  html: z.string(),
  fileName: z.string(),
  width: z.number(),
  height: z.number(),
  cards: z.number().int(),
  notices: z.number().int(),
  sheets: z.number().int(),
});
export type AdmitCardDocument = z.infer<typeof admitCardDocumentSchema>;

// ---------------------------------------------------------------------------
// The plan: who gets what, in which order, on how many sheets.
// ---------------------------------------------------------------------------

/** A half-A4 card, a half-A4 card with the dues line, a whole sheet of card + notice, a half-A4 notice. */
export type AdmitPieceKind = "card" | "card_amount" | "card_notice" | "notice";
export type AdmitPiece = { studentId: string; kind: AdmitPieceKind };

export type AdmitPlan = {
  /** Cards first (roll order), then card-and-notice sheets, then notices. */
  pieces: AdmitPiece[];
  cards: number;
  notices: number;
  /** Students with dues who get nothing printed. */
  held: number;
  sheets: number;
};

/**
 * Students arrive in roll order. A student with `hasDues` not true is clear
 * (that includes a caller who may not see fees). Halves pair up on a sheet in
 * "two" layout; a card + notice always fills one sheet by itself.
 */
export function planAdmitCards(input: {
  students: readonly { studentId: string; hasDues: boolean | null }[];
  who: AdmitWho;
  dues: AdmitDuesTreatment;
  alsoNotices: boolean;
  layout: AdmitLayout;
  selected?: readonly string[];
}): AdmitPlan {
  const picked = new Set(input.selected ?? []);
  const cards: AdmitPiece[] = [];
  const sheets: AdmitPiece[] = [];
  const notices: AdmitPiece[] = [];
  let held = 0;

  for (const student of input.students) {
    const owes = student.hasDues === true;
    if (input.who === "selected" && !picked.has(student.studentId)) continue;
    if (input.who === "dues" && !owes) continue;
    if (!owes) {
      cards.push({ studentId: student.studentId, kind: "card" });
      continue;
    }
    if (input.who === "clear") {
      if (input.alsoNotices) notices.push({ studentId: student.studentId, kind: "notice" });
      else held += 1;
      continue;
    }
    switch (input.dues) {
      case "card_notice":
        sheets.push({ studentId: student.studentId, kind: "card_notice" });
        break;
      case "amount":
        cards.push({ studentId: student.studentId, kind: "card_amount" });
        break;
      case "card":
        cards.push({ studentId: student.studentId, kind: "card" });
        break;
      case "notice":
        notices.push({ studentId: student.studentId, kind: "notice" });
        held += 1;
        break;
      case "hold":
        held += 1;
        break;
    }
  }

  const halves = (count: number) => (input.layout === "two" ? Math.ceil(count / 2) : count);
  return {
    pieces: [...cards, ...sheets, ...notices],
    cards: cards.length + sheets.length,
    notices: sheets.length + notices.length,
    held,
    sheets: halves(cards.length) + sheets.length + halves(notices.length),
  };
}
