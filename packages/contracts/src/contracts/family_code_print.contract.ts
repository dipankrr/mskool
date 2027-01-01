import { z } from "zod";
import { thermalPaperSchema } from "./fees.contract";

/**
 * FAMILY CODE SLIPS (ADR-100): joining codes for a class, printed as cut-out
 * slips. One row, one slip and one code per family login (a phone number),
 * however many children it has at the branch.
 *
 * Only a hash of a code is kept (ADR-097), so a print makes new codes: they
 * cannot be read back, and a second print replaces them.
 */

/** The most slips one print makes. */
export const FAMILY_CODE_PRINT_LIMIT = 200;

/**
 * Nested, not top-level `classId`: the call is the branch's office work, and
 * a top-level class would move the permission check to that class.
 */
const pick = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  sectionId: z.uuid().optional(),
});

export const familyCodeListInput = z.object({ pick });

export const familyCodeChildSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  className: z.string().nullable(),
  sectionName: z.string().nullable(),
  rollNumber: z.string().nullable(),
});
export type FamilyCodeChild = z.infer<typeof familyCodeChildSchema>;

/**
 *   new     no working code yet
 *   code    a code is out and still works; a new one cancels it
 *   joined  has a password and sees every child here; nothing to print
 */
export const familyCodeStateSchema = z.enum(["new", "code", "joined"]);
export type FamilyCodeState = z.infer<typeof familyCodeStateSchema>;

export const familyCodeRowSchema = z.object({
  /** 10 digits: the login itself. */
  phone: z.string(),
  parentName: z.string(),
  /** The picked class's children first, then brothers and sisters at this branch. */
  children: z.array(familyCodeChildSchema),
  state: familyCodeStateSchema,
  codeExpiresAt: z.string().nullable(),
  /** Already signs in; the code only adds a child, the password stays. */
  hasPassword: z.boolean(),
});
export type FamilyCodeRow = z.infer<typeof familyCodeRowSchema>;

export const familyCodeListSchema = z.object({
  families: z.array(familyCodeRowSchema),
  /** Students of the class no slip can be printed for, and why. */
  missing: z.array(
    familyCodeChildSchema.extend({ reason: z.enum(["no_phone", "switched_off"]) }),
  ),
});
export type FamilyCodeList = z.infer<typeof familyCodeListSchema>;

/** How the slips look. The office picks; the browser remembers. */
export const familySlipLookSchema = z.object({
  language: z.enum(["en", "bn"]),
  perSheet: z.literal([4, 6, 8, 10, 12]),
  colour: z.boolean(),
  /** A row naming homework, attendance, fees and results. */
  features: z.boolean(),
  /** A hand-out list to sign, after the slips. It never shows a code. */
  list: z.boolean(),
  /** On a receipt roll, one family a strip: no colour, no list (ADR-132). */
  paper: thermalPaperSchema.optional(),
});
export type FamilySlipLook = z.infer<typeof familySlipLookSchema>;

/**
 * A code the caller has just been given, sent back to print the same slip
 * again. The server checks it against the stored hash; one that no longer
 * works is ignored.
 */
export const madeFamilyCodeSchema = z.object({
  phone: z.string().regex(/^\d{10}$/),
  code: z.string().regex(/^\d{6}$/),
});
export type MadeFamilyCode = z.infer<typeof madeFamilyCodeSchema>;
const madeCodes = z.array(madeFamilyCodeSchema).max(FAMILY_CODE_PRINT_LIMIT);

export const familyCodePrintInput = z.object({
  pick,
  look: familySlipLookSchema,
  made: madeCodes.optional(),
  phones: z.array(z.string().regex(/^\d{10}$/)).min(1).max(FAMILY_CODE_PRINT_LIMIT),
  /** Also make codes for parents whose code still works, cancelling it. */
  replaceOpen: z.boolean(),
});
export type FamilyCodePrintInput = z.infer<typeof familyCodePrintInput>;

export const familyCodePrintSchema = z.object({
  html: z.string(),
  width: z.number(),
  height: z.number(),
  fileName: z.string(),
  slips: z.number().int(),
  sheets: z.number().int(),
  /** Asked for but left out: joined, or given a code, since the list was read. */
  skipped: z.number().int(),
  /** The codes on these pages, to send back for a reprint. Never stored. */
  codes: z.array(madeFamilyCodeSchema),
});
export type FamilyCodePrint = z.infer<typeof familyCodePrintSchema>;

/** One sheet of made-up families in the chosen look: dots for the code, nothing made. */
export const familySlipPreviewInput = z.object({ look: familySlipLookSchema });
export const familySlipPreviewSchema = z.object({ html: z.string(), width: z.number(), height: z.number() });

/**
 * The code just made from a parent's row, on a receipt roll (ADR-132). Sent
 * back because only its hash is kept; printing it makes and cancels nothing.
 */
export const familyCodeStripInput = z.object({
  studentId: z.uuid(),
  guardianId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
  paper: thermalPaperSchema,
});
export type FamilyCodeStripInput = z.infer<typeof familyCodeStripInput>;
export const familyCodeStripSchema = z.object({ html: z.string(), width: z.number(), height: z.number(), fileName: z.string() });
export type FamilyCodeStrip = z.infer<typeof familyCodeStripSchema>;
