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

// The page plan has no zod in it, so the phone imports it at runtime from
// "@repo/contracts/admit-plan" without pulling the rest of this package.
export * from "../admit-plan";
