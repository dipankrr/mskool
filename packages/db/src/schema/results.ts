import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { academicYears, classSubjectMappings, classes, subjects, terms } from "./academic";
import { exams, gradingScales } from "./exam";
import { organizations, schools } from "./organization";
import { students } from "./people";

/**
 * RESULTS v2 (ADR-079, docs/design/exam-result-rules.md). Results are worked
 * out when opened by the pure engine (packages/services/src/result-engine.ts);
 * these tables hold only what people set: how results are made, the named
 * pass rules, who takes which subject, and the per-student notes on a result
 * (remarks, holds, adjustments). Nothing here is a computed number.
 *
 * Every table carries organization_id and school_id (hard rule 1). Nothing is
 * hard-deleted (hard rule 2): rows deactivate or are superseded.
 */

const audit = () => ({
  createdBy: text().references(() => user.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

const tenant = () => ({
  organizationId: uuid()
    .notNull()
    .references(() => organizations.id),
  schoolId: uuid()
    .notNull()
    .references(() => schools.id),
});

// ---------------------------------------------------------------------------
// Class subject settings: combined subjects and the subject's scale
// ---------------------------------------------------------------------------

export const combineMethodEnum = pgEnum("combine_method", ["average", "add_up"]);

/**
 * Per class subject (one row per mapping, only when something is set).
 * `combineMethod` set = this subject is COMBINED (ICSE Science) and has no
 * papers of its own; `combinedIntoMappingId` set = this subject is a MEMBER
 * of one. Never both.
 */
export const classSubjectResultSettings = pgTable(
  "class_subject_result_settings",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    mappingId: uuid()
      .notNull()
      .references(() => classSubjectMappings.id),
    combineMethod: combineMethodEnum(),
    combinedIntoMappingId: uuid().references(() => classSubjectMappings.id),
    gradingScaleId: uuid().references(() => gradingScales.id),
    ...audit(),
  },
  (t) => [
    uniqueIndex("class_subject_result_settings_mapping_uq").on(t.mappingId),
    index("class_subject_result_settings_into_idx").on(t.combinedIntoMappingId),
    index("class_subject_result_settings_org_idx").on(t.organizationId),
    check(
      "class_subject_result_settings_not_both",
      sql`combine_method IS NULL OR combined_into_mapping_id IS NULL`,
    ),
    check(
      "class_subject_result_settings_not_self",
      sql`combined_into_mapping_id IS NULL OR combined_into_mapping_id <> mapping_id`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Who takes which subject: exceptions to the class subject list, both ways
// ---------------------------------------------------------------------------

/**
 * `takes = true` on an OPTIONAL subject: the student takes it. `takes =
 * false` on a COMPULSORY subject: the student does not. Compulsory subjects
 * with no row are taken; optional ones with no row are not. One live row per
 * student per class subject; clearing deactivates (the event log keeps why).
 */
export const studentSubjectExceptions = pgTable(
  "student_subject_exceptions",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    academicYearId: uuid()
      .notNull()
      .references(() => academicYears.id),
    studentId: uuid()
      .notNull()
      .references(() => students.id),
    mappingId: uuid()
      .notNull()
      .references(() => classSubjectMappings.id),
    takes: boolean().notNull(),
    isActive: boolean().notNull().default(true),
    ...audit(),
  },
  (t) => [
    uniqueIndex("student_subject_exceptions_live_uq")
      .on(t.studentId, t.mappingId)
      .where(sql`is_active = true`),
    index("student_subject_exceptions_year_idx").on(t.academicYearId),
    index("student_subject_exceptions_mapping_idx").on(t.mappingId),
    index("student_subject_exceptions_org_idx").on(t.organizationId),
  ],
);

export const subjectChoiceActionEnum = pgEnum("subject_choice_action", ["set", "cleared"]);

/** Append-only: who changed a student's subjects, when. Never read by the calculation. */
export const studentSubjectExceptionEvents = pgTable(
  "student_subject_exception_events",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    studentId: uuid()
      .notNull()
      .references(() => students.id),
    mappingId: uuid()
      .notNull()
      .references(() => classSubjectMappings.id),
    action: subjectChoiceActionEnum().notNull(),
    takes: boolean().notNull(),
    changedBy: text().references(() => user.id),
    changedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("student_subject_exception_events_student_idx").on(t.studentId, t.changedAt),
    index("student_subject_exception_events_org_idx").on(t.organizationId),
  ],
);

// ---------------------------------------------------------------------------
// Named pass rules and the class defaults
// ---------------------------------------------------------------------------

/** Named and reusable, like a grading scale. Edit freely: results are worked out when opened. */
export const passRules = pgTable(
  "pass_rules",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    name: varchar({ length: 100 }).notNull(),
    // Term and final only; NULL = the pass line comes from the papers.
    subjectPassPercent: numeric({ precision: 5, scale: 2 }),
    // NULL = every subject that counts must pass.
    minSubjects: smallint(),
    mustPassSubjectIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    failingGrades: varchar({ length: 10 }).array().notNull().default(sql`'{}'::varchar[]`),
    overallPercentMin: numeric({ precision: 5, scale: 2 }),
    graceAllowed: boolean().notNull().default(false),
    gracePerSubject: numeric({ precision: 5, scale: 2 }),
    graceTotal: numeric({ precision: 5, scale: 2 }),
    absentFailsPaper: boolean().notNull().default(true),
    exemptLeavesFullMarks: boolean().notNull().default(true),
    isActive: boolean().notNull().default(true),
    ...audit(),
  },
  (t) => [
    uniqueIndex("pass_rules_school_name_uq").on(t.schoolId, t.name).where(sql`is_active = true`),
    index("pass_rules_school_idx").on(t.schoolId),
    index("pass_rules_org_idx").on(t.organizationId),
    check(
      "pass_rules_grace_caps_present",
      sql`NOT grace_allowed OR (grace_per_subject IS NOT NULL AND grace_total IS NOT NULL)`,
    ),
    check(
      "pass_rules_percent_ranges",
      sql`(subject_pass_percent IS NULL OR subject_pass_percent BETWEEN 0 AND 100) AND (overall_percent_min IS NULL OR overall_percent_min BETWEEN 0 AND 100)`,
    ),
  ],
);

/** Per school year: the default pass rule and grading scale, per class or for the school (class NULL). */
export const classResultDefaults = pgTable(
  "class_result_defaults",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    academicYearId: uuid()
      .notNull()
      .references(() => academicYears.id),
    classId: uuid().references(() => classes.id),
    passRuleId: uuid().references(() => passRules.id),
    /** Nobody passes or fails here, in any exam, term or final (Nursery, LKG, UKG). Never with a rule. */
    noPassFail: boolean().notNull().default(false),
    gradingScaleId: uuid().references(() => gradingScales.id),
    ...audit(),
  },
  (t) => [
    uniqueIndex("class_result_defaults_school_uq")
      .on(t.schoolId, t.academicYearId)
      .where(sql`class_id IS NULL`),
    uniqueIndex("class_result_defaults_class_uq")
      .on(t.schoolId, t.academicYearId, t.classId)
      .where(sql`class_id IS NOT NULL`),
    index("class_result_defaults_org_idx").on(t.organizationId),
  ],
);

// ---------------------------------------------------------------------------
// How a result is made: the setup, its lines and their sources
// ---------------------------------------------------------------------------

export const resultKindEnum = pgEnum("result_kind", ["exam", "term", "final"]);
export const resultChoiceEnum = pgEnum("result_choice", [
  "weighted",
  "average",
  "add_up",
  "one_only",
  "best_n",
  "custom", // lines set by hand (Class 11 Theory / Practical)
]);
export const resultMethodEnum = pgEnum("result_method", ["weighted", "add_up"]);
export const resultDisplayEnum = pgEnum("result_display", ["full_marks", "percent"]);
export const rankByEnum = pgEnum("rank_by", ["percent", "total", "grade_point"]);
export const rankTiesEnum = pgEnum("rank_ties", ["competition", "dense"]);
export const whenFailedEnum = pgEnum("when_failed", [
  "not_promoted",
  "compartment",
  "re_exam",
  "promote_anyway",
]);

/**
 * One saved setup per result, at school level (class NULL) or for one class.
 * No row = the default: a term is its last counting exam, a final its last
 * term. `confirmedAt` records the one-tap confirm on the first publish of a
 * default.
 */
export const resultSetups = pgTable(
  "result_setups",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    academicYearId: uuid()
      .notNull()
      .references(() => academicYears.id),
    classId: uuid().references(() => classes.id),
    kind: resultKindEnum().notNull(),
    termId: uuid().references(() => terms.id),
    examId: uuid().references(() => exams.id),

    choice: resultChoiceEnum().notNull(),
    method: resultMethodEnum().notNull(),
    display: resultDisplayEnum().notNull().default("full_marks"),
    rankBy: rankByEnum().notNull().default("percent"),
    rankTies: rankTiesEnum().notNull().default("competition"),
    showRank: boolean().notNull().default(true),

    // NULL with noPassFail false = the class default pass rule.
    passRuleId: uuid().references(() => passRules.id),
    noPassFail: boolean().notNull().default(false),

    // Final only.
    whenFailed: whenFailedEnum(),
    compartmentMaxSubjects: smallint(),
    minAttendancePercent: numeric({ precision: 5, scale: 2 }),

    confirmedAt: timestamp({ withTimezone: true }),
    confirmedBy: text().references(() => user.id),
    ...audit(),
  },
  (t) => [
    index("result_setups_year_idx").on(t.schoolId, t.academicYearId),
    index("result_setups_org_idx").on(t.organizationId),
    uniqueIndex("result_setups_term_school_uq")
      .on(t.schoolId, t.termId)
      .where(sql`kind = 'term' AND class_id IS NULL`),
    uniqueIndex("result_setups_term_class_uq")
      .on(t.schoolId, t.termId, t.classId)
      .where(sql`kind = 'term' AND class_id IS NOT NULL`),
    uniqueIndex("result_setups_final_school_uq")
      .on(t.schoolId, t.academicYearId)
      .where(sql`kind = 'final' AND class_id IS NULL`),
    uniqueIndex("result_setups_final_class_uq")
      .on(t.schoolId, t.academicYearId, t.classId)
      .where(sql`kind = 'final' AND class_id IS NOT NULL`),
    uniqueIndex("result_setups_exam_school_uq")
      .on(t.schoolId, t.examId)
      .where(sql`kind = 'exam' AND class_id IS NULL`),
    uniqueIndex("result_setups_exam_class_uq")
      .on(t.schoolId, t.examId, t.classId)
      .where(sql`kind = 'exam' AND class_id IS NOT NULL`),
    check(
      "result_setups_kind_keys",
      sql`(kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (kind = 'final' AND term_id IS NULL AND exam_id IS NULL) OR (kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL)`,
    ),
    check(
      "result_setups_final_only",
      sql`kind = 'final' OR (when_failed IS NULL AND compartment_max_subjects IS NULL AND min_attendance_percent IS NULL)`,
    ),
    check(
      "result_setups_compartment_max",
      sql`when_failed IS DISTINCT FROM 'compartment' OR compartment_max_subjects IS NOT NULL`,
    ),
  ],
);

export const resultSetupLines = pgTable(
  "result_setup_lines",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    setupId: uuid()
      .notNull()
      .references(() => resultSetups.id),
    sequence: smallint().notNull(),
    // Weighted only; NULL = equal weights.
    weight: numeric({ precision: 5, scale: 2 }),
    best: smallint(),
    // Part NAMES ("Theory"), matched case-insensitively across subjects. NULL = all parts.
    partNames: varchar({ length: 100 }).array(),
    // Only these subjects use this line (Class 11: the Theory/Practical lines for the sciences).
    // NULL = every subject that no other line of this setup names.
    subjectIds: uuid().array(),
    mustPass: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("result_setup_lines_setup_seq_uq").on(t.setupId, t.sequence),
    index("result_setup_lines_org_idx").on(t.organizationId),
    check("result_setup_lines_best_positive", sql`best IS NULL OR best >= 1`),
  ],
);

/** A line's sources: exams, or terms (the term's result). Exactly one of the two. */
export const resultSetupLineSources = pgTable(
  "result_setup_line_sources",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    lineId: uuid()
      .notNull()
      .references(() => resultSetupLines.id),
    sequence: smallint().notNull(),
    examId: uuid().references(() => exams.id),
    termId: uuid().references(() => terms.id),
  },
  (t) => [
    uniqueIndex("result_setup_line_sources_line_seq_uq").on(t.lineId, t.sequence),
    index("result_setup_line_sources_org_idx").on(t.organizationId),
    check(
      "result_setup_line_sources_one",
      sql`(exam_id IS NULL) <> (term_id IS NULL)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Per-student notes on one result: remarks, holds, adjustments
// ---------------------------------------------------------------------------

/**
 * Which result a note is on: an exam's (examId), a term's (termId) or the
 * year's final (both NULL). The student's class that year is implied.
 */
const resultKey = () => ({
  academicYearId: uuid()
    .notNull()
    .references(() => academicYears.id),
  resultKind: resultKindEnum().notNull(),
  examId: uuid().references(() => exams.id),
  termId: uuid().references(() => terms.id),
});
const resultKeyCheck = (name: string) =>
  check(
    name,
    sql`(result_kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL) OR (result_kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (result_kind = 'final' AND exam_id IS NULL AND term_id IS NULL)`,
  );

/** The class teacher's remark for a student on a result ("Good progress, keep it up"). */
export const resultRemarks = pgTable(
  "result_remarks",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    studentId: uuid()
      .notNull()
      .references(() => students.id),
    ...resultKey(),
    remark: varchar({ length: 1000 }).notNull(),
    ...audit(),
  },
  (t) => [
    uniqueIndex("result_remarks_student_result_uq").on(
      t.studentId,
      t.academicYearId,
      t.resultKind,
      sql`coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
    index("result_remarks_org_idx").on(t.organizationId),
    resultKeyCheck("result_remarks_key"),
  ],
);

/** A manual hold: the card is frozen but families see "Result withheld" until released. */
export const resultHolds = pgTable(
  "result_holds",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    studentId: uuid()
      .notNull()
      .references(() => students.id),
    ...resultKey(),
    reason: varchar({ length: 500 }).notNull(),
    heldBy: text().references(() => user.id),
    heldAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    releasedBy: text().references(() => user.id),
    releasedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex("result_holds_live_uq")
      .on(
        t.studentId,
        t.academicYearId,
        t.resultKind,
        sql`coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
      )
      .where(sql`released_at IS NULL`),
    index("result_holds_org_idx").on(t.organizationId),
    resultKeyCheck("result_holds_key"),
  ],
);

/** Marks added or removed on one subject of one result, with a reason (sports, moderation). */
export const resultAdjustments = pgTable(
  "result_adjustments",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    studentId: uuid()
      .notNull()
      .references(() => students.id),
    ...resultKey(),
    subjectId: uuid()
      .notNull()
      .references(() => subjects.id),
    marks: numeric({ precision: 6, scale: 2 }).notNull(),
    reason: varchar({ length: 500 }).notNull(),
    isActive: boolean().notNull().default(true),
    ...audit(),
  },
  (t) => [
    uniqueIndex("result_adjustments_live_uq")
      .on(
        t.studentId,
        t.academicYearId,
        t.resultKind,
        t.subjectId,
        sql`coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
      )
      .where(sql`is_active = true`),
    index("result_adjustments_org_idx").on(t.organizationId),
    resultKeyCheck("result_adjustments_key"),
  ],
);

// ---------------------------------------------------------------------------
// Lock and unlock, logged
// ---------------------------------------------------------------------------

export const examLockActionEnum = pgEnum("exam_lock_action", ["lock", "unlock"]);

export const examLockEvents = pgTable(
  "exam_lock_events",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    examId: uuid()
      .notNull()
      .references(() => exams.id),
    action: examLockActionEnum().notNull(),
    reason: varchar({ length: 500 }),
    actedBy: text().references(() => user.id),
    actedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("exam_lock_events_exam_idx").on(t.examId, t.actedAt),
    index("exam_lock_events_org_idx").on(t.organizationId),
    check("exam_lock_events_unlock_reason", sql`action = 'lock' OR reason IS NOT NULL`),
  ],
);

// ---------------------------------------------------------------------------
// The class sheet: one result's class-wide figures, frozen at publish (ADR-080)
// ---------------------------------------------------------------------------

/**
 * What a published result says about the whole class: the columns and their
 * names, the subjects in print order with their parts, the grade key, class
 * and section highest and average, grade counts, outcome counts and every
 * student's ranks. A card (`published_report_cards`) holds only its own
 * student's result and always reads the class's CURRENT sheet, so a
 * correction re-issues one card and the ranks move here without re-issuing
 * the rest. Older versions stay, so what any print showed can be rebuilt.
 *
 * Families never read this row whole: it holds every student's rank.
 */
export const publishedResultSheets = pgTable(
  "published_result_sheets",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ...tenant(),
    classId: uuid()
      .notNull()
      .references(() => classes.id),
    ...resultKey(),
    version: integer().notNull(),
    isCurrent: boolean().notNull().default(true),
    replacesVersion: integer(),
    sheetData: jsonb().notNull(),
    /** Fingerprint of `sheetData`: a publish writes a new version only when it moved. */
    digest: varchar({ length: 64 }).notNull(),
    revisionReason: varchar({ length: 500 }),
    publishedBy: text()
      .notNull()
      .references(() => user.id),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("published_result_sheets_version_uq").on(
      t.classId,
      t.academicYearId,
      t.resultKind,
      sql`coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
      t.version,
    ),
    uniqueIndex("published_result_sheets_current_uq")
      .on(t.classId, t.academicYearId, t.resultKind, sql`coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`is_current = true`),
    index("published_result_sheets_school_idx").on(t.schoolId, t.academicYearId),
    index("published_result_sheets_org_idx").on(t.organizationId),
    resultKeyCheck("published_result_sheets_key"),
  ],
);
