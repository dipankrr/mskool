import { z } from "zod";
import type { OldFeeRow, OldFeeStudent } from "../old-fees";

/**
 * FEES ALREADY PAID (ADR-113): the class sheet of money taken before billing
 * started. The rules both ends share are in "@repo/contracts/old-fees".
 */

const isoDate = z.iso.date();
/** Whole paise. A crore on one line is a slip, not a school fee. */
const paise = z.number().int().min(0).max(1_000_000_000);

export const oldFeeReceiptSchema = z.object({
  id: z.string().min(1).max(40),
  date: isoDate.nullable(),
  mode: z.enum(["cash", "upi", "card", "neft_rtgs", "cheque"]),
  number: z.string().max(50).optional(),
  chequeNo: z.string().max(50).optional(),
  bank: z.string().max(100).optional(),
  waiting: z.boolean().optional(),
  items: z.record(z.string().max(100), paise),
  other: z.object({ what: z.string().max(100), amount: paise }).optional(),
});

export const oldFeeRowSchema = z.object({
  receipts: z
    .array(oldFeeReceiptSchema)
    .max(60)
    .refine((rs) => new Set(rs.map((r) => r.id)).size === rs.length, "Two receipts share one id."),
  off: z.record(z.string().max(100), z.enum(["once", "monthly"])),
  prices: z.record(z.string().max(100), paise),
  oldDue: paise,
  isNew: z.boolean().nullable(),
  free: z.enum(["rte", "staff", "other"]).nullable(),
  nothingPaid: z.boolean(),
  ok: z.array(z.string().max(150)).max(200),
}) satisfies z.ZodType<OldFeeRow>;

const oldFeeDueSchema = z.object({
  key: z.string(),
  headId: z.uuid(),
  head: z.string(),
  label: z.string(),
  month: z.string().nullable(),
  dueDate: isoDate,
  net: z.number(),
  paid: z.number(),
  closed: z.boolean(),
  service: z.boolean(),
  ahead: z.boolean(),
  only: z.enum(["new", "old"]).nullable(),
});

const oldFeeStudentSchema = z.object({
  newUnknown: z.boolean(),
  isNew: z.boolean(),
  billed: z.boolean(),
  dues: z.array(oldFeeDueSchema),
  oldDueInApp: z.number().nullable(),
}) satisfies z.ZodType<OldFeeStudent>;

/**
 * Where a class stands.
 *   no_plan   no fee plan, so there is nothing to fill in against
 *   filling   not billing yet; the sheet is only notes
 *   started   billing, and old payments are still being added: families see no amount
 *   finished  everything is in
 *   billing   billing without ever using the sheet
 */
export const oldFeeClassStateSchema = z.enum(["no_plan", "filling", "started", "finished", "billing"]);

const atClass = { academicYearId: z.uuid(), classId: z.uuid() };

export const oldFeeBoardSchema = z.object({
  session: z.object({
    id: z.uuid(),
    name: z.string(),
    startDate: isoDate,
    /** The first day on mskool; null when it is the session's first day. */
    joinedOn: isoDate.nullable(),
    closed: z.boolean(),
  }),
  /** True from the session's start, false from the day it joined, null not answered. */
  billFromStart: z.boolean().nullable(),
  /** Whether the answer can change either way: not once any student is billed. After that it can only go back to the session's start. */
  canChangeFrom: z.boolean(),
  classes: z.array(
    z.object({
      classId: z.uuid(),
      name: z.string(),
      state: oldFeeClassStateSchema,
      students: z.number(),
      /** Somebody entered something, or said they paid nothing. */
      looked: z.number(),
      /** In the sheet, in paise. */
      received: z.number(),
      /** Entered but not saved as real payments yet. */
      waiting: z.number(),
      failed: z.number(),
      billed: z.number(),
      lastEdit: z.object({ at: z.string(), by: z.string().nullable() }).nullable(),
    }),
  ),
});
export type OldFeeBoard = z.infer<typeof oldFeeBoardSchema>;

export const oldFeeSheetSchema = z.object({
  session: z.object({
    id: z.uuid(),
    name: z.string(),
    startDate: isoDate,
    endDate: isoDate,
    joinedOn: isoDate.nullable(),
    closed: z.boolean(),
  }),
  today: isoDate,
  /** The first day a paper receipt can carry. */
  earliest: isoDate,
  billFromStart: z.boolean().nullable(),
  className: z.string(),
  state: oldFeeClassStateSchema,
  /** In paise. */
  registerTotal: z.number().nullable(),
  /** Whether this person may let fees off. */
  canLetOff: z.boolean(),
  sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNumber: z.string(),
      rollNumber: z.string().nullable(),
      sectionId: z.uuid().nullable(),
      /** Why they can't be billed: no plan fits them. */
      noPlan: z.boolean(),
      facts: oldFeeStudentSchema,
      row: oldFeeRowSchema.nullable(),
      version: z.number(),
      saveError: z.string().nullable(),
      /** Payments already in mskool, newest first. */
      saved: z.array(
        z.object({
          id: z.uuid(),
          receiptNumber: z.string(),
          paperNumber: z.string().nullable(),
          date: isoDate,
          mode: z.string(),
          amount: z.number(),
          status: z.string(),
        }),
      ),
    }),
  ),
});
export type OldFeeSheet = z.infer<typeof oldFeeSheetSchema>;

export const oldFeeBoardInput = z.object({ academicYearId: z.uuid() });
export const oldFeeClassInput = z.object(atClass);

export const oldFeeSaveInput = z.object({
  ...atClass,
  rows: z.array(z.object({ studentId: z.uuid(), version: z.number().int().min(0), row: oldFeeRowSchema })).min(1).max(200),
});
export type OldFeeSaveInput = z.infer<typeof oldFeeSaveInput>;

export const oldFeeSaveOutput = z.object({
  saved: z.array(z.object({ studentId: z.uuid(), version: z.number() })),
  /** Somebody else saved these first: theirs is here, ours was not kept. */
  conflicts: z.array(
    z.object({ studentId: z.uuid(), version: z.number(), row: oldFeeRowSchema.nullable(), by: z.string().nullable() }),
  ),
});
export type OldFeeSaveOutput = z.infer<typeof oldFeeSaveOutput>;

export const oldFeeFromInput = z.object({ academicYearId: z.uuid(), billFromStart: z.boolean() });
export const oldFeeRegisterInput = z.object({ ...atClass, total: paise.nullable() });

export const oldFeeStartInput = z.object({
  ...atClass,
  /** Students that already failed in this run, so the next call moves on. */
  skip: z.array(z.uuid()).max(500).default([]),
});
export type OldFeeStartInput = z.infer<typeof oldFeeStartInput>;

export const oldFeeStartOutput = z.object({
  /** Saved in this call. */
  done: z.number(),
  /** Still to go: call again until it is 0. */
  left: z.number(),
  failed: z.array(z.object({ studentId: z.uuid(), name: z.string(), reason: z.string() })),
});
export type OldFeeStartOutput = z.infer<typeof oldFeeStartOutput>;
