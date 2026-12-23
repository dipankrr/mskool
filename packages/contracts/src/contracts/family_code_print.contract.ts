import { z } from "zod";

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

export const familyCodePrintInput = z.object({
  pick,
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
  expiresAt: z.string(),
});
export type FamilyCodePrint = z.infer<typeof familyCodePrintSchema>;
