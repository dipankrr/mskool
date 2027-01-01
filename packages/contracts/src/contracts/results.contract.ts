import { z } from "zod";

/**
 * RESULTS v2 setup (ADR-079, docs/design/exam-result-rules.md): named pass
 * rules, the class defaults, and how a term or final result is made. Numbers
 * are decimal strings; percentages 0-100.
 */

const percent = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, "A percentage like 33 or 33.5");
const marks = z.string().regex(/^-?\d{1,4}(\.\d{1,2})?$/, "Marks like 5 or 2.5");

// ---------------------------------------------------------------------------
// Named pass rules
// ---------------------------------------------------------------------------

export const passRuleFields = z.object({
  name: z.string().trim().min(1).max(100),
  subjectPassPercent: percent.nullable(),
  minSubjects: z.number().int().min(1).max(30).nullable(),
  mustPassSubjectIds: z.array(z.uuid()).max(30),
  failingGrades: z.array(z.string().trim().min(1).max(10)).max(20),
  overallPercentMin: percent.nullable(),
  grace: z.object({ perSubject: marks, total: marks }).nullable(),
  absentFailsPaper: z.boolean(),
  exemptLeavesFullMarks: z.boolean(),
});

export const savePassRuleInput = passRuleFields.extend({ id: z.uuid().optional() });
export type SavePassRuleInput = z.infer<typeof savePassRuleInput>;

export const passRuleOutputSchema = passRuleFields.extend({ id: z.uuid(), isActive: z.boolean() });
export type PassRuleOutput = z.infer<typeof passRuleOutputSchema>;

export const passRulePresetSchema = z.enum(["simple_33", "icse_9", "isc_11", "cbse_9_11"]);

// ---------------------------------------------------------------------------
// Class defaults (school default when classId is null)
// ---------------------------------------------------------------------------

export const saveClassResultDefaultsInput = z.object({
  academicYearId: z.uuid(),
  forClassId: z.uuid().nullable(),
  passRuleId: z.uuid().nullable(),
  /** Nobody passes or fails, in any exam, term or final. Not together with a rule. */
  noPassFail: z.boolean().optional(),
  gradingScaleId: z.uuid().nullable(),
});
export type SaveClassResultDefaultsInput = z.infer<typeof saveClassResultDefaultsInput>;

// ---------------------------------------------------------------------------
// How a result is made
// ---------------------------------------------------------------------------

export const resultSourceSchema = z.union([z.object({ examId: z.uuid() }), z.object({ termId: z.uuid() })]);
export type ResultSourceInput = z.infer<typeof resultSourceSchema>;

export const resultLineInput = z.object({
  sources: z.array(resultSourceSchema).min(1).max(12),
  best: z.number().int().min(1).nullable(),
  partNames: z.array(z.string().trim().min(1).max(100)).max(10).nullable(),
  /** Only these subjects use the line; null = every subject no other line names. */
  subjectIds: z.array(z.uuid()).min(1).max(30).nullable().optional(),
  weight: percent.nullable(),
  mustPass: z.boolean(),
});
export type ResultLineInput = z.infer<typeof resultLineInput>;

export const resultChoiceSchema = z.enum(["weighted", "average", "add_up", "one_only", "best_n", "custom"]);

export const resultSetupKeySchema = z.object({
  academicYearId: z.uuid(),
  forClassId: z.uuid().nullable(),
  kind: z.enum(["exam", "term", "final"]),
  termId: z.uuid().nullable(),
  examId: z.uuid().nullable(),
});
export type ResultSetupKey = z.infer<typeof resultSetupKeySchema>;

export const saveResultSetupInput = resultSetupKeySchema.extend({
  choice: resultChoiceSchema,
  /** The lines as the school chose them. For the five plain choices the app sends one line per source (best_n: one line). */
  lines: z.array(resultLineInput).max(20),
  display: z.enum(["full_marks", "percent"]),
  rankBy: z.enum(["percent", "total", "grade_point"]),
  rankTies: z.enum(["competition", "dense"]),
  showRank: z.boolean(),
  passRuleId: z.uuid().nullable(),
  noPassFail: z.boolean(),
  final: z
    .object({
      whenFailed: z.enum(["not_promoted", "compartment", "re_exam", "promote_anyway"]),
      compartmentMaxSubjects: z.number().int().min(1).max(10).nullable(),
      minAttendancePercent: percent.nullable(),
    })
    .nullable(),
  /** Records the one-tap confirm of a default on its first publish. */
  confirm: z.boolean().optional(),
});
export type SaveResultSetupInput = z.infer<typeof saveResultSetupInput>;

export const resultSetupOutputSchema = z
  .object({
    id: z.uuid(),
    choice: resultChoiceSchema,
    method: z.enum(["weighted", "add_up"]),
    display: z.enum(["full_marks", "percent"]),
    rankBy: z.enum(["percent", "total", "grade_point"]),
    rankTies: z.enum(["competition", "dense"]),
    showRank: z.boolean(),
    passRuleId: z.uuid().nullable(),
    noPassFail: z.boolean(),
    whenFailed: z.enum(["not_promoted", "compartment", "re_exam", "promote_anyway"]).nullable(),
    compartmentMaxSubjects: z.number().nullable(),
    minAttendancePercent: z.string().nullable(),
    confirmed: z.boolean(),
    lines: z.array(resultLineInput),
  })
  .nullable();
export type ResultSetupOutput = z.infer<typeof resultSetupOutputSchema>;

export const classResultDefaultsListSchema = z.array(
  z.object({ classId: z.uuid().nullable(), passRuleId: z.uuid().nullable(), noPassFail: z.boolean(), gradingScaleId: z.uuid().nullable() }),
);

export const classResultDefaultsOutputSchema = z.object({
  id: z.uuid(),
  passRuleId: z.uuid().nullable(),
  noPassFail: z.boolean(),
  gradingScaleId: z.uuid().nullable(),
});

// ---------------------------------------------------------------------------
// Class subject setup: parts, combined subjects, the subject's scale
// ---------------------------------------------------------------------------

export const subjectPartInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(100),
  defaultMaxMarks: marks.nullable(),
  defaultPassPercent: percent,
  mustPassOnOwn: z.boolean(),
  gradingScaleId: z.uuid().nullable(),
});
export const saveSubjectPartsInput = z.object({
  mappingId: z.uuid(),
  parts: z.array(subjectPartInput).min(1).max(10),
});
export type SaveSubjectPartsInput = z.infer<typeof saveSubjectPartsInput>;

export const subjectPartOutputSchema = subjectPartInput.extend({ id: z.uuid(), sequence: z.number() });

export const saveCombinedSubjectInput = z.object({
  mappingId: z.uuid(),
  /** null = not a combined subject any more; its members become normal subjects. */
  combine: z.object({ method: z.enum(["average", "add_up"]), memberMappingIds: z.array(z.uuid()).min(2).max(10) }).nullable(),
});
export type SaveCombinedSubjectInput = z.infer<typeof saveCombinedSubjectInput>;

export const saveSubjectScaleInput = z.object({ mappingId: z.uuid(), gradingScaleId: z.uuid().nullable() });

export const classSubjectSetupInput = z.object({ academicYearId: z.uuid(), classId: z.uuid() });

export const classSubjectSetupOutputSchema = z.array(
  z.object({
    mappingId: z.uuid(),
    subjectId: z.uuid(),
    name: z.string(),
    isElective: z.boolean(),
    subjectTypeId: z.uuid().nullable(),
    combineMethod: z.enum(["average", "add_up"]).nullable(),
    combinedIntoMappingId: z.uuid().nullable(),
    gradingScaleId: z.uuid().nullable(),
    parts: z.array(subjectPartOutputSchema),
  }),
);

// ---------------------------------------------------------------------------
// Who takes which subject, and stream
// ---------------------------------------------------------------------------

export const setStudentSubjectsInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  /** takes true/false. The server stores only what differs from the class list. */
  changes: z.array(z.object({ studentId: z.uuid(), mappingId: z.uuid(), takes: z.boolean() })).min(1).max(5000),
});
export type SetStudentSubjectsInput = z.infer<typeof setStudentSubjectsInput>;

export const setStudentStreamInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  studentIds: z.array(z.uuid()).min(1).max(1000),
  /** null = follow the section's stream. */
  stream: z.string().trim().min(1).max(50).nullable(),
});
export type SetStudentStreamInput = z.infer<typeof setStudentStreamInput>;

export const studentSubjectsOutputSchema = z.object({
  subjects: z.array(z.object({ mappingId: z.uuid(), subjectId: z.uuid(), name: z.string(), isElective: z.boolean() })),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      firstName: z.string(),
      lastName: z.string(),
      rollNumber: z.string().nullable(),
      sectionId: z.uuid().nullable(),
      sectionName: z.string().nullable(),
      ownStream: z.string().nullable(),
      sectionStream: z.string().nullable(),
      takes: z.array(z.uuid()),
    }),
  ),
  /** Students with no optional subject picked, when the class has optional subjects. */
  noOptionalPicked: z.number(),
});
export type StudentSubjectsOutput = z.infer<typeof studentSubjectsOutputSchema>;

// ---------------------------------------------------------------------------
// Batch marks save (rules page §13): the cells typed in the last moment, one call
// ---------------------------------------------------------------------------

export const marksCellInput = z
  .object({
    componentId: z.uuid(),
    studentId: z.uuid(),
    marks: z.string().regex(/^-?\d{1,4}(\.\d{1,2})?$/).nullable().optional(),
    grade: z.string().trim().max(10).nullable().optional(),
    isAbsent: z.boolean().default(false),
    isExempted: z.boolean().default(false),
    /** Absent for a medical reason: zero until a medical retest. Implies absent. */
    isMedical: z.boolean().default(false),
    exemptionType: z.enum(["medical", "disability", "board_approved", "other"]).nullable().optional(),
    exemptionNote: z.string().max(200).nullable().optional(),
    remark: z.string().trim().max(500).nullable().optional(),
    expectedUpdatedAt: z.string().optional(),
  })
  .refine((v) => !v.isExempted || v.exemptionType != null, { message: "An exemption needs its type.", path: ["exemptionType"] });

export const saveMarksBatchInput = z.object({
  examId: z.uuid(),
  scheduleId: z.uuid(),
  // The grid's section + the paper's subject: the subject gate answers the
  // assignment fact on this pair, and every cell must belong to it.
  sectionId: z.uuid(),
  subjectId: z.uuid(),
  cells: z.array(marksCellInput).min(1).max(300),
});
export type SaveMarksBatchInput = z.infer<typeof saveMarksBatchInput>;

export const saveMarksBatchOutputSchema = z.object({
  saved: z.array(
    z.object({
      id: z.uuid(),
      studentId: z.uuid(),
      componentId: z.uuid(),
      resultStatus: z.string(),
      marksObtained: z.string().nullable(),
      gradeObtained: z.string().nullable(),
      isAbsent: z.boolean(),
      isExempted: z.boolean(),
      isMedical: z.boolean(),
      remark: z.string().nullable(),
      updatedAt: z.date(),
    }),
  ),
  /** Cells not saved, each with its reason. The rest of the batch is saved. */
  failed: z.array(z.object({ studentId: z.uuid(), componentId: z.uuid(), reason: z.string() })),
});
export type SaveMarksBatchOutput = z.infer<typeof saveMarksBatchOutputSchema>;

// ---------------------------------------------------------------------------
// Publish, re-issue, correct, lock (rules page §6)
// ---------------------------------------------------------------------------

const resultTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("exam"), examId: z.uuid() }),
  z.object({ kind: z.literal("term"), termId: z.uuid() }),
  z.object({ kind: z.literal("final") }),
]);

export const publishResultInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  target: resultTarget,
  digest: z.string().min(8).max(64),
  confirmDefault: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500).nullable().optional(),
});
export type PublishResultInput = z.infer<typeof publishResultInput>;
export const publishResultOutputSchema = z.object({ issued: z.number(), unchanged: z.number() });

export const correctMarkInput = z.object({
  componentResultId: z.uuid(),
  marks: z.string().regex(/^-?\d{1,4}(\.\d{1,2})?$/).nullable(),
  grade: z.string().trim().max(10).nullable(),
  isAbsent: z.boolean(),
  isMedical: z.boolean(),
  isExempted: z.boolean(),
  exemptionType: z.enum(["medical", "disability", "board_approved", "other"]).nullable(),
  reason: z.string().trim().min(3).max(500),
  revisionType: z.enum(["marks_correction", "re_evaluation", "data_entry_error", "other"]),
});
export type CorrectMarkInput = z.infer<typeof correctMarkInput>;

export const unlockExamInput = z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(500) });

// ---------------------------------------------------------------------------
// Per-student notes on a result: remarks, holds, adjustments
// ---------------------------------------------------------------------------

export const saveResultRemarksInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  target: resultTarget,
  /** The students' section: a class teacher writes for her own section, not the whole class. */
  sectionId: z.uuid().optional(),
  /** null clears the remark. */
  remarks: z.array(z.object({ studentId: z.uuid(), remark: z.string().trim().min(1).max(1000).nullable() })).min(1).max(500),
});
export type SaveResultRemarksInput = z.infer<typeof saveResultRemarksInput>;

export const holdResultInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  target: resultTarget,
  studentIds: z.array(z.uuid()).min(1).max(500),
  reason: z.string().trim().min(3).max(500),
});
export const releaseResultInput = holdResultInput.omit({ reason: true });

export const setAdjustmentInput = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  target: resultTarget,
  studentId: z.uuid(),
  subjectId: z.uuid(),
  /** Marks on the subject's full marks; null removes the adjustment. */
  marks: z.string().regex(/^-?\d{1,4}(\.\d{1,2})?$/).nullable(),
  reason: z.string().trim().min(3).max(500),
});
export type SetAdjustmentInput = z.infer<typeof setAdjustmentInput>;
