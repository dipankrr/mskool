import { imageRefSchema } from "./storage.contract";
import { z } from "zod";

/**
 * ADD MANY STUDENTS (ADR-084): the draft sheet's API. The cell rules live in
 * `../student-draft.ts` (shared with the phone); these are only the shapes.
 */

const cellValues = z.record(z.string(), z.string().max(2000));

export const draftProblemSchema = z.object({
  kind: z.enum([
    "missing",
    "unsure",
    "wrong",
    "duplicate_in_draft",
    "already_saved",
    "in_other_draft",
    "number_taken",
    "number_twice",
    "missing_line",
    "save_failed",
  ]),
  field: z.string().optional(),
  message: z.string(),
  blocks: z.boolean(),
  studentId: z.string().optional(),
  /** The other draft row of a possible duplicate. */
  otherRowId: z.string().optional(),
});
export type DraftProblemView = z.infer<typeof draftProblemSchema>;

export const draftRowViewSchema = z.object({
  id: z.uuid(),
  sectionId: z.uuid(),
  position: z.number().int(),
  page: z.number().int().nullable(),
  line: z.number().int().nullable(),
  missingLine: z.boolean(),
  values: cellValues,
  unsure: z.array(z.string()),
  notSameAs: z.array(z.string()),
  problems: z.array(draftProblemSchema),
  /** Saves as it is: no problem blocks it. */
  ready: z.boolean(),
  updatedAt: z.string(),
});
export type DraftRowView = z.infer<typeof draftRowViewSchema>;

/** One class (whole) or one section of it. */
export const draftTargetInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  /** Omitted: every section of the class. */
  sectionId: z.uuid().optional(),
});
export type DraftTargetInput = z.infer<typeof draftTargetInput>;

export const draftSheetSchema = z.object({
  classId: z.uuid(),
  className: z.string(),
  sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
  rows: z.array(draftRowViewSchema),
  /** A blank admission number gets the school's next one on save. */
  autoNumbers: z.boolean(),
  /** Students already saved in the class this session, per section. */
  savedCounts: z.record(z.string(), z.number().int()),
});
export type DraftSheet = z.infer<typeof draftSheetSchema>;

export const draftRowInput = z.object({
  /** The phone names new rows itself, so edits can follow before the save returns. */
  id: z.uuid(),
  sectionId: z.uuid(),
  position: z.number().int().min(0).max(30000),
  page: z.number().int().min(1).max(999).nullish(),
  line: z.number().int().min(1).max(999).nullish(),
  missingLine: z.boolean().default(false),
  values: cellValues,
  unsure: z.array(z.string().max(40)).max(30).default([]),
  notSameAs: z.array(z.uuid()).max(20).default([]),
});
export type DraftRowInput = z.input<typeof draftRowInput>;

export const draftApplyInput = draftTargetInput.extend({
  upserts: z.array(draftRowInput).max(500).default([]),
  deletes: z.array(z.uuid()).max(500).default([]),
  /** Re-sent chatbot pages: rows on these pages of the section not in `upserts` are deleted. */
  replacePages: z.array(z.number().int().min(1).max(999)).max(50).optional(),
});
export type DraftApplyInput = z.input<typeof draftApplyInput>;

export const draftBoardInput = z.object({ academicYearId: z.uuid() });
export const draftBoardSchema = z.object({
  classes: z.array(
    z.object({
      classId: z.uuid(),
      className: z.string(),
      sections: z.array(
        z.object({
          sectionId: z.uuid(),
          sectionName: z.string(),
          saved: z.number().int(),
          draft: z.number().int(),
          /** Who touched the draft last, and when. */
          editedBy: z.string().nullable(),
          editedAt: z.string().nullable(),
        }),
      ),
    }),
  ),
  saved: z.number().int(),
  draft: z.number().int(),
  /** For the chatbot question. */
  schoolName: z.string(),
  schoolCode: z.string(),
  sessionName: z.string(),
});
export type DraftBoard = z.infer<typeof draftBoardSchema>;

export const draftSaveInput = draftTargetInput.extend({
  /** Omitted: every ready row. */
  rowIds: z.array(z.uuid()).max(500).optional(),
});
export const draftSaveOutput = z.object({
  saved: z.array(
    z.object({
      rowId: z.uuid(),
      studentId: z.uuid(),
      admissionNumber: z.string(),
      sectionId: z.uuid(),
      name: z.string(),
    }),
  ),
  failed: z.array(z.object({ rowId: z.uuid(), message: z.string() })),
  /** Saved students whose guardian phone was already a family here. */
  siblings: z.number().int(),
});
export type DraftSaveOutput = z.infer<typeof draftSaveOutput>;

/** A section's saved students, as sheet rows (the ✏️ on a saved pill). */
export const savedSheetInput = z.object({ academicYearId: z.uuid(), sectionId: z.uuid() });
export const savedRowSchema = z.object({
  studentId: z.uuid(),
  enrollmentId: z.uuid(),
  values: cellValues,
  photo: imageRefSchema.nullable(),
  guardianId: z.uuid().nullable(),
});
export type SavedRow = z.infer<typeof savedRowSchema>;
export const savedSheetSchema = z.object({
  sectionId: z.uuid(),
  sectionName: z.string(),
  classId: z.uuid(),
  className: z.string(),
  rows: z.array(savedRowSchema),
});
export type SavedSheet = z.infer<typeof savedSheetSchema>;

export const savedUpdateInput = z.object({
  academicYearId: z.uuid(),
  sectionId: z.uuid(),
  /** Only the cells that changed. */
  changes: z.array(z.object({ studentId: z.uuid(), values: cellValues })).max(500).default([]),
  /** Rows typed at the bottom: admitted into this section at once. */
  added: z.array(z.object({ key: z.string().max(60), values: cellValues })).max(200).default([]),
});
export type SavedUpdateInput = z.input<typeof savedUpdateInput>;
export const savedUpdateOutput = z.object({
  updated: z.number().int(),
  added: z.array(z.object({ key: z.string(), studentId: z.uuid(), admissionNumber: z.string() })),
  failed: z.array(z.object({ studentId: z.string().nullable(), key: z.string().nullable(), message: z.string() })),
});
export type SavedUpdateOutput = z.infer<typeof savedUpdateOutput>;

/** Our Excel template for a class or section (mockup D3). */
export const draftTemplateOutput = z.object({
  fileName: z.string(),
  /** The .xlsx, base64. */
  base64: z.string(),
});
export type DraftTemplateOutput = z.infer<typeof draftTemplateOutput>;

/** A filled file sent back: .xlsx or .csv, base64 (about 4 MB at most). */
export const draftReadFileInput = draftTargetInput.extend({
  fileName: z.string().min(1).max(200),
  base64: z.string().min(1).max(6_000_000),
});
export type DraftReadFileInput = z.input<typeof draftReadFileInput>;

const excelTarget = z.string().max(40);
export const draftReadFileOutput = z.object({
  /** Our own template: the columns are known, no matching step. */
  ours: z.boolean(),
  /** Our template made for another class or section. */
  otherTarget: z.boolean(),
  sheetName: z.string(),
  headers: z.array(z.string()),
  /** Up to three values from each column, for the matching step. */
  samples: z.array(z.array(z.string())),
  /** The data rows, every cell as text (dates as dd-mm-yyyy). */
  rows: z.array(z.array(z.string())),
  /** Per column: one of ours (a field key or "section"), or null to skip. */
  guesses: z.array(excelTarget.nullable()),
});
export type DraftReadFileOutput = z.infer<typeof draftReadFileOutput>;
