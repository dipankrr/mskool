import { z } from "zod";
import { madeFamilyCodeSchema } from "./family_code_print.contract";
import { imageRefSchema } from "./storage.contract";

/**
 * ADMISSION SLIPS (ADR-083) — the paper a parent takes home on admission day.
 * Printed from the admit flow's Done screen, the student's profile, or many at
 * once from the Print screen. The server draws the pages; the phone turns them
 * into a PDF (ADR-059's pattern). Nothing is stored.
 *
 * The fee table reads the student's whole session: dues already raised, with
 * what was paid on them, and the rest of the fee plan not raised yet. So a
 * school that raises dues month by month still prints the year.
 */

const isoDate = z.iso.date();
const money = z.string();

/**
 * Two copies (parent + office) on half A4 each, one full page, or the parent's
 * copy on a receipt roll, which leaves out what the office keeps (ADR-132).
 */
export const admissionSlipLayoutSchema = z.enum(["two", "one", "thermal_58", "thermal_80"]);
export type AdmissionSlipLayout = z.infer<typeof admissionSlipLayoutSchema>;

/**
 * What the fee table shows:
 *   admission_only  one-time fees at admission with their breakup, no monthly fees
 *   admission    fees due by today line by line, later ones grouped by fee
 *   instalments  one line per fee and period, with due dates
 *   none         no fee table
 */
export const admissionSlipFeesSchema = z.enum(["admission_only", "admission", "instalments", "none"]);
export type AdmissionSlipFees = z.infer<typeof admissionSlipFeesSchema>;

/**
 * The family app's joining code on the parent's copy (ADR-100):
 *   none     no code; the slip says to ask the office
 *   new      a code for parents with none; one already out is left working
 *   replace  a new code for every parent who hasn't joined; old ones stop
 */
export const admissionSlipCodeSchema = z.enum(["none", "new", "replace"]);
export type AdmissionSlipCode = z.infer<typeof admissionSlipCodeSchema>;

/** One student, for the Done screen and the profile: what the slip will say about fees. */
export const admissionSlipSummaryInput = z.object({ studentId: z.uuid() });

export const admissionSlipSummarySchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNumber: z.string(),
  admissionDate: isoDate.nullable(),
  className: z.string().nullable(),
  sectionName: z.string().nullable(),
  hasPhoto: z.boolean(),
  /** Null when the caller may not see fee amounts; the slip then prints without fees. */
  fees: z
    .object({
      /** False when no fee structure is assigned yet: there is nothing to put in the table. */
      hasPlan: z.boolean(),
      total: money,
      paid: money,
      balance: money,
      /** Open dues falling due by today, previous-session dues included. */
      dueNow: money,
      /** Receipts dated today, oldest first. */
      receiptsToday: z.array(z.string()),
      lines: z.object({ admission_only: z.number().int(), admission: z.number().int(), instalments: z.number().int() }),
      /** Whether two copies on half A4 can hold each choice; when not, that student prints a full page. */
      fitsHalf: z.object({ admission_only: z.boolean(), admission_first_month: z.boolean(), admission: z.boolean(), instalments: z.boolean() }),
    })
    .nullable(),
});
export type AdmissionSlipSummary = z.infer<typeof admissionSlipSummarySchema>;

/** The Print screen's list: everyone admitted between two days, optionally in one class. */
export const admissionSlipListInput = z.object({
  from: isoDate,
  to: isoDate,
  classId: z.uuid().optional(),
});

export const admissionSlipRowSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNumber: z.string(),
  admissionDate: isoDate,
  className: z.string().nullable(),
  sectionName: z.string().nullable(),
  rollNumber: z.string().nullable(),
  photo: imageRefSchema.nullable(),
  /** What is left for the session, with the fee plan; null when the caller may not see amounts. */
  balance: money.nullable(),
});
export type AdmissionSlipRow = z.infer<typeof admissionSlipRowSchema>;

export const admissionSlipListSchema = z.object({
  students: z.array(admissionSlipRowSchema),
  /** Whether the caller sees fee amounts (and so the fee choices). */
  canSeeFees: z.boolean(),
  /** More than the list holds: the newest are shown, narrow the days. */
  truncated: z.boolean(),
});
export type AdmissionSlipList = z.infer<typeof admissionSlipListSchema>;

/** The most slips one PDF holds. */
export const ADMISSION_SLIP_PRINT_LIMIT = 200;

export const admissionSlipDocumentInput = z.object({
  studentIds: z.array(z.uuid()).min(1).max(ADMISSION_SLIP_PRINT_LIMIT),
  layout: admissionSlipLayoutSchema,
  fees: admissionSlipFeesSchema,
  /** With `admission_only`: the student's first billed month too, in the same total. */
  firstMonth: z.boolean().optional(),
  /** Left out by phones on an older version: no code. */
  code: admissionSlipCodeSchema.optional(),
  /** Codes this caller was given for these slips, to print again unchanged. */
  made: z.array(madeFamilyCodeSchema).max(ADMISSION_SLIP_PRINT_LIMIT).optional(),
});
export type AdmissionSlipDocumentInput = z.infer<typeof admissionSlipDocumentInput>;

export const admissionSlipDocumentSchema = z.object({
  html: z.string(),
  width: z.number(),
  height: z.number(),
  fileName: z.string(),
  slips: z.number().int(),
  sheets: z.number().int(),
  /** Students asked for on half A4 whose fees needed a full page. */
  fullPage: z.number().int(),
  codes: z.array(madeFamilyCodeSchema),
  /** Parents whose slip says "use the code you were given": it still works. */
  codesOut: z.number().int(),
});
export type AdmissionSlipDocument = z.infer<typeof admissionSlipDocumentSchema>;
