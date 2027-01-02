import { ENROLLED_STATUSES } from "./enrollment-status";
import {
  atSchoolLevel,
  requireSchoolId,
  yearVisibilityWhere,
} from "./academic.service";
import { refuse } from "./service-error";
import { inPaperClass, loadTakers, sitsPaper, type Taker } from "./subject-lookup";
import { secondChanceOf } from "./second-chance";
import { examMarksService } from "./exam-marks.service";
import { notificationService } from "./notify/notification.service";
import { scopeWhere, type DataScope } from "@repo/authz";
import { fromHundredths, toHundredths, weightedDefaultPassMark, describeSchedulePartitionViolations, findSchedulePartitionViolations } from "./exams-maths";
import type {
  CreateExamInput,
  CreateGradingScaleInput,
  CreatePassCriteriaInput,
  CreateSubjectTypeInput,
  ExamTransitionInput,
  SaveExamComponentsInput,
  SaveExamSchedulesInput,
  UpdateExamInput,
  UpdatePassCriteriaInput,
  UpdateSubjectTypeInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  classSubjectMappings,
  examClassPublication,
  examComponents,
  examSubjectSchedules,
  exams,
  gradingScaleBands,
  schools,
  gradingScales,
  passCriteria,
  studentComponentResults,
  studentEnrollments,
  sections,
  subjectTypes,
  subjects,
  terms,
} from "@repo/db/schema";
import { and, asc, eq, inArray, sql, type AnyColumn } from "drizzle-orm";
import { ensureTermGradeEntries } from "./term-grade-entries";

/** "2025-04-01" as "1 Apr 2025". */
const dayInWords = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * EXAM CONFIG + BLUEPRINT + LIFECYCLE — B4a of Phase 5 (ADR-032).
 *
 * Knows nothing about HTTP. Every read takes a DataScope / DataScope[] as a
 * REQUIRED first argument and filters by it (hard rule 1); input types come
 * from `@repo/contracts`. School-level scope widening (`atSchoolLevel`) is
 * used for entities without a class dimension; schedules/components inherit
 * the exam's school and are filtered by their own denormalized columns.
 *
 * **Template locks (ADR-032 §4).** Blueprint facts (weightages, coverage,
 * components, pass criteria) must not change under a live exam: schedule and
 * component writes are refused once the exam's entry has opened (status
 * marks_entry+) or any component result exists; exam weight/count changes
 * are refused once component results exist. The subject-type flag/mode lock
 * is the same principle one level up.
 *
 * **Lifecycle.** The 7-state exam status moves ONLY through `transition`,
 * which consults the explicit transition map below — preconditions are
 * checked, illegal moves throw with the reason. Publication itself is NOT a
 * transition here: `exam-publication.service.ts` writes per-class
 * publication records and flips the exam to `published` when the last class
 * is done.
 *
 * **No delete, ever** (hard rule 2): subject types, scales, criteria and
 * exams deactivate via `isActive`/status; components are replaced by the
 * batch save while the blueprint is still editable.
 */

const EXAM_SCOPE_COLUMNS = {
  organizationId: exams.organizationId,
  schoolId: exams.schoolId,
} as const;

const SUBJECT_TYPE_SCOPE_COLUMNS = {
  organizationId: subjectTypes.organizationId,
  schoolId: subjectTypes.schoolId,
} as const;

const SCALE_SCOPE_COLUMNS = {
  organizationId: gradingScales.organizationId,
  schoolId: gradingScales.schoolId,
} as const;

const CRITERIA_SCOPE_COLUMNS = {
  organizationId: passCriteria.organizationId,
  schoolId: passCriteria.schoolId,
} as const;

const SCHEDULE_SCOPE_COLUMNS = {
  organizationId: examSubjectSchedules.organizationId,
  schoolId: examSubjectSchedules.schoolId,
} as const;

const COMPONENT_SCOPE_COLUMNS = {
  organizationId: examComponents.organizationId,
  schoolId: examComponents.schoolId,
} as const;

/** States at or past marks entry — the blueprint is frozen from here. */
const ENTRY_OPEN_STATES = ["marks_entry", "under_verification", "published", "locked"] as const;

export class ExamConfigService {
  // -------------------------------------------------------------------------
  // Subject types (ADR-032 §1)
  // -------------------------------------------------------------------------

  async listSubjectTypes(scopes: DataScope[]) {
    const rows = await db
      .select()
      .from(subjectTypes)
      .where(
        and(
          eq(subjectTypes.isActive, true),
          scopeWhere(scopes.map(atSchoolLevel), SUBJECT_TYPE_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(subjectTypes.sequence), asc(subjectTypes.name));
    if (rows.length === 0) return [];
    // Lock flags, batched: type ids with assessment data behind them —
    // component results AND term assessments (term_grade types never touch
    // the exam pipeline). Any history counts, deliberately: the flags feed
    // frozen snapshots, so repurposing a used type rewrites the past.
    const schoolIds = [...new Set(scopes.map((s) => s.schoolId).filter((id): id is string => id != null))];
    const orgIds = [...new Set(scopes.map((s) => s.organizationId))];
    const tenantFilter = (orgCol: AnyColumn, schoolCol: AnyColumn) =>
      schoolIds.length > 0
        ? inArray(schoolCol, schoolIds)
        : inArray(orgCol, orgIds);
    const viaExams = await db
      .selectDistinct({ typeId: classSubjectMappings.subjectTypeId })
      .from(studentComponentResults)
      .innerJoin(
        examSubjectSchedules,
        eq(studentComponentResults.scheduleId, examSubjectSchedules.id),
      )
      .innerJoin(
        classSubjectMappings,
        and(
          eq(classSubjectMappings.subjectId, examSubjectSchedules.subjectId),
          eq(classSubjectMappings.classId, examSubjectSchedules.classId),
        ),
      )
      .where(
        tenantFilter(
          studentComponentResults.organizationId,
          studentComponentResults.schoolId,
        ),
      );
    // ADR-079: term grades are marks on the carrying exam's hidden entries, so viaExams covers them.
    const locked = new Set(viaExams.map((r) => r.typeId));
    return rows.map((row) => ({
      ...row,
      hasAssessmentData: locked.has(row.id),
    }));
  }

  async getSubjectTypeById(scope: DataScope, id: string) {
    const [row] = await db
      .select()
      .from(subjectTypes)
      .where(
        and(
          eq(subjectTypes.id, id),
          scopeWhere(atSchoolLevel(scope), SUBJECT_TYPE_SCOPE_COLUMNS),
        ),
      );
    return row ?? null;
  }

  async createSubjectType(scope: DataScope, input: CreateSubjectTypeInput) {
    const schoolId = requireSchoolId(scope);
    impossibleTypeFlags(input);
    return db
      .insert(subjectTypes)
      .values({
        ...input,
        organizationId: scope.organizationId,
        schoolId,
      })
      .returning()
      .then((rows) => rows[0] ?? null);
  }

  /**
   * Name/sequence are always editable; `countsTowardResult`, `isGradedOnly`
   * and `assessmentMode` lock the first time any (class, year, subject)
   * mapped to this type has assessment data — the ADR-032 §1 flag lock.
   */
  /**
   * Whether any (class, year, subject) mapped to this type has assessment
   * data — the fact the ADR-032 §1 flag lock rests on. One definition, two
   * callers: the update guard and the preset's revive, which must not
   * overwrite the flags of a type the school's history already uses.
   */
  private async typeHasAssessmentData(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db,
    typeId: string,
    schoolId: string,
  ): Promise<boolean> {
    const [used] = await tx
      .select({ id: studentComponentResults.id })
      .from(studentComponentResults)
      .innerJoin(
        examSubjectSchedules,
        eq(studentComponentResults.scheduleId, examSubjectSchedules.id),
      )
      .innerJoin(
        classSubjectMappings,
        and(
          eq(classSubjectMappings.subjectId, examSubjectSchedules.subjectId),
          eq(classSubjectMappings.classId, examSubjectSchedules.classId),
        ),
      )
      .where(
        and(
          eq(classSubjectMappings.subjectTypeId, typeId),
          eq(studentComponentResults.schoolId, schoolId),
        ),
      )
      .limit(1);
    // ADR-079: term grades are marks on hidden exam entries, so the check above covers them.
    return used != null;
  }

  async updateSubjectType(scope: DataScope, id: string, input: UpdateSubjectTypeInput) {
    const schoolId = requireSchoolId(scope);
    const touchesFlags =
      input.countsTowardResult !== undefined ||
      input.isGradedOnly !== undefined ||
      input.assessmentMode !== undefined;

    return db.transaction(async (tx) => {
      if (touchesFlags && (await this.typeHasAssessmentData(tx, id, schoolId))) {
        throw new Error(
          "This subject type already has assessment data — its result flags and assessment mode are locked. Assign a different type to the class instead.",
        );
      }

      if (touchesFlags) {
        const [before] = await tx.select().from(subjectTypes).where(and(eq(subjectTypes.id, id), eq(subjectTypes.schoolId, schoolId)));
        if (before) impossibleTypeFlags({ ...before, ...input });
      }
      const [row] = await tx
        .update(subjectTypes)
        .set(input.isActive === false ? { ...input, isDefault: false } : input)
        .where(
          and(
            eq(subjectTypes.id, id),
            eq(subjectTypes.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), SUBJECT_TYPE_SCOPE_COLUMNS),
          ),
        )
        .returning();
      return row ?? null;
    });
  }

  /**
   * Makes a type the one new class subjects start on (ADR-055): unset + set in
   * one transaction, the grading-scale pattern. A retired type can't be it.
   */
  async makeDefaultSubjectType(scope: DataScope, id: string) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [type] = await tx
        .select({ id: subjectTypes.id })
        .from(subjectTypes)
        .where(
          and(
            eq(subjectTypes.id, id),
            eq(subjectTypes.schoolId, schoolId),
            eq(subjectTypes.isActive, true),
          ),
        );
      if (!type) return null;
      await tx
        .update(subjectTypes)
        .set({ isDefault: false })
        .where(and(eq(subjectTypes.schoolId, schoolId), eq(subjectTypes.isDefault, true)));
      const [row] = await tx
        .update(subjectTypes)
        .set({ isDefault: true })
        .where(eq(subjectTypes.id, id))
        .returning();
      return row ?? null;
    });
  }

  async deactivateSubjectType(scope: DataScope, id: string) {
    const [row] = await db
      .update(subjectTypes)
      // Retiring the default leaves the school with none (ADR-055).
      .set({ isActive: false, isDefault: false })
      .where(
        and(
          eq(subjectTypes.id, id),
          scopeWhere(atSchoolLevel(scope), SUBJECT_TYPE_SCOPE_COLUMNS),
        ),
      )
      .returning();
    return row ?? null;
  }

  /**
   * The CBSE-flavored starter set (ADR-032 §1): Main Subjects (marked,
   * counted), Co-curricular (graded-only, not counted), and Personality
   * (term-grade areas — Discipline/Life Skills class of subjects). Idempotent
   * per name: existing types are left alone. Main Subjects becomes the default
   * when the school has none (ADR-055).
   */
  async applyCbsePreset(scope: DataScope, userId?: string) {
    const schoolId = requireSchoolId(scope);
    const preset = [
      { name: "Main Subjects", countsTowardResult: true, isGradedOnly: false, assessmentMode: "exam" as const, sequence: 0 },
      { name: "Co-curricular", countsTowardResult: false, isGradedOnly: true, assessmentMode: "exam" as const, sequence: 1 },
      { name: "Personality", countsTowardResult: false, isGradedOnly: true, assessmentMode: "term_grade" as const, sequence: 2 },
    ];
    const created = [];
    for (const p of preset) {
      const [existing] = await db
        .select({ id: subjectTypes.id, isActive: subjectTypes.isActive })
        .from(subjectTypes)
        .where(and(eq(subjectTypes.schoolId, schoolId), eq(subjectTypes.name, p.name)));
      // A deactivated preset row reactivates instead of blocking silently.
      if (existing?.isActive) continue;
      if (existing) {
        // The flag lock holds on revive too: a retired type whose history
        // uses its flags comes back with them untouched — the preset's
        // flags would silently restate every result computed against it.
        const reviveFlags = await this.typeHasAssessmentData(db, existing.id, schoolId)
          ? { isActive: true }
          : { ...p, isActive: true };
        const [revived] = await db
          .update(subjectTypes)
          .set(reviveFlags)
          .where(eq(subjectTypes.id, existing.id))
          .returning();
        if (revived) created.push(revived);
        continue;
      }
      created.push(
        await db
          .insert(subjectTypes)
          .values({ ...p, organizationId: scope.organizationId, schoolId, createdBy: userId ?? null })
          .returning(),
      );
    }
    const [currentDefault] = await db
      .select({ id: subjectTypes.id })
      .from(subjectTypes)
      .where(and(eq(subjectTypes.schoolId, schoolId), eq(subjectTypes.isDefault, true)));
    if (!currentDefault) {
      await db
        .update(subjectTypes)
        .set({ isDefault: true })
        .where(
          and(
            eq(subjectTypes.schoolId, schoolId),
            eq(subjectTypes.name, "Main Subjects"),
            eq(subjectTypes.isActive, true),
          ),
        );
    }
    return created.flat();
  }

  // -------------------------------------------------------------------------
  // Grading scales + bands (ADR-032 §5)
  // -------------------------------------------------------------------------

  async listGradingScales(scopes: DataScope[]) {
    const scales = await db
      .select()
      .from(gradingScales)
      .where(
        and(
          eq(gradingScales.isActive, true),
          scopeWhere(scopes.map(atSchoolLevel), SCALE_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(gradingScales.name));
    if (scales.length === 0) return [];

    const bands = await db
      .select()
      .from(gradingScaleBands)
      .where(
        inArray(
          gradingScaleBands.gradingScaleId,
          scales.map((s) => s.id),
        ),
      )
      .orderBy(asc(gradingScaleBands.sequenceNumber));

    return scales.map((s) => ({
      ...s,
      bands: bands.filter((b) => b.gradingScaleId === s.id),
    }));
  }

  /**
   * A scale is created WITH its bands, atomically. v1 refuses
   * `percentile_rank` (ADR-032 §5) and validates that the bands are
   * contiguous 0–100 with no gaps or overlaps — a percentage must land in
   * exactly one band, or grades become arbitrary.
   */
  async createGradingScale(scope: DataScope, input: CreateGradingScaleInput) {
    const schoolId = requireSchoolId(scope);
    const isDefault = input.isDefault ?? false;

    const sorted = input.bands
      // Exact integer-hundredths — binary float makes "90.10"*100 ≠ 9010
      // and valid decimal bands fail contiguity on dust.
      .map((b) => ({
        ...b,
        min: Number(toHundredths(b.minMarks)),
        max: Number(toHundredths(b.maxMarks)),
      }))
      .sort((a, b) => a.min - b.min);
    if (sorted[0]!.min !== 0) {
      throw new Error("Bands must start at 0.");
    }
    for (let i = 0; i < sorted.length; i++) {
      const band = sorted[i]!;
      if (i > 0 && band.min !== sorted[i - 1]!.max) {
        throw new Error("Bands must be contiguous — no gaps or overlaps between bands.");
      }
    }
    if (sorted[sorted.length - 1]!.max !== 10000) {
      throw new Error("Bands must end at 100.");
    }

    return db.transaction(async (tx) => {
      // The default swap lives INSIDE the insert transaction: a failure
      // after an outside unset used to leave the school with no default.
      if (isDefault) {
        await tx
          .update(gradingScales)
          .set({ isDefault: false })
          .where(and(eq(gradingScales.schoolId, schoolId), eq(gradingScales.isDefault, true)));
      }
      const [scale] = await tx
        .insert(gradingScales)
        .values({
          organizationId: scope.organizationId,
          schoolId,
          name: input.name,
          description: input.description,
          isDefault,
        })
        .returning();
      if (!scale) throw new Error("Failed to create grading scale.");

      await tx.insert(gradingScaleBands).values(
        input.bands.map((b, i) => ({
          organizationId: scope.organizationId,
          schoolId,
          gradingScaleId: scale.id,
          minMarks: b.minMarks,
          maxMarks: b.maxMarks,
          gradeLabel: b.gradeLabel,
          gradePoint: b.gradePoint ?? null,
          descriptor: b.descriptor ?? null,
          sequenceNumber: b.sequenceNumber ?? i,
        })),
      );
      return { ...scale, bands: await tx.select().from(gradingScaleBands).where(eq(gradingScaleBands.gradingScaleId, scale.id)) };
    });
  }

  /**
   * Makes a scale the school default — unset + set in one transaction, so
   * the school never sits with none (or two). Safe on locked scales: the
   * switch only steers FUTURE computes; frozen results keep grading as
   * they did.
   */
  async makeDefaultGradingScale(scope: DataScope, id: string) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [scale] = await tx
        .select()
        .from(gradingScales)
        .where(and(eq(gradingScales.id, id), eq(gradingScales.schoolId, schoolId)));
      if (!scale) return null;
      // A retired scale must not quietly become the default: the compute
      // grades against the default without checking isActive, so the school
      // would print grades from a scale its setup screen no longer lists.
      if (!scale.isActive) {
        throw new Error("A retired scale cannot be the school default — activate it first.");
      }
      await tx
        .update(gradingScales)
        .set({ isDefault: false })
        .where(and(eq(gradingScales.schoolId, schoolId), eq(gradingScales.isDefault, true)));
      const [row] = await tx
        .update(gradingScales)
        .set({ isDefault: true })
        .where(eq(gradingScales.id, id))
        .returning();
      if (!row) return null;
      const bands = await tx
        .select()
        .from(gradingScaleBands)
        .where(eq(gradingScaleBands.gradingScaleId, id))
        .orderBy(asc(gradingScaleBands.sequenceNumber));
      return { ...row, bands };
    });
  }

  /**
   * A used (locked) scale changes NOTHING — name/description excepted —
   * because any result computed against it must grade the same way forever.
   */
  async updateGradingScale(
    scope: DataScope,
    id: string,
    input: { name?: string; description?: string; isActive?: boolean },
  ) {
    const [scale] = await db
      .select()
      .from(gradingScales)
      .where(
        and(
          eq(gradingScales.id, id),
          scopeWhere(atSchoolLevel(scope), SCALE_SCOPE_COLUMNS),
        ),
      );
    if (!scale) return null;
    if (scale.isLocked && (input.isActive === false)) {
      throw new Error("A locked scale cannot be deactivated — results reference it.");
    }
    // The compute grades against the default without checking isActive, so
    // retiring it would leave every future result ungraded (and the setup
    // screen listing nothing to fix).
    if (input.isActive === false && scale.isDefault) {
      throw new Error(
        "The school's default scale cannot be retired — make another scale the default first.",
      );
    }
    const [row] = await db
      .update(gradingScales)
      .set(input)
      .where(eq(gradingScales.id, id))
      .returning();
    return row ?? null;
  }

  /**
   * Replaces ALL bands of an unlocked scale (the edit surface mirrors
   * create — contiguity is re-validated). Locked scales refuse.
   */
  async replaceGradingScaleBands(
    scope: DataScope,
    id: string,
    input: { bands: CreateGradingScaleInput["bands"] },
  ) {
    const schoolId = requireSchoolId(scope);
    const [scale] = await db
      .select()
      .from(gradingScales)
      .where(
        and(
          eq(gradingScales.id, id),
          scopeWhere(atSchoolLevel(scope), SCALE_SCOPE_COLUMNS),
        ),
      );
    if (!scale) return null;
    if (scale.isLocked) {
      throw new Error(
        "This grading scale is locked — results have been computed against it. Create a new scale instead.",
      );
    }
    const sorted = input.bands
      .map((b) => ({
        min: Number(toHundredths(b.minMarks)),
        max: Number(toHundredths(b.maxMarks)),
      }))
      .sort((a, b) => a.min - b.min);
    if (sorted[0]!.min !== 0 || sorted[sorted.length - 1]!.max !== 10000) {
      throw new Error("Bands must be contiguous and cover 0-100.");
    }
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.min !== sorted[i - 1]!.max) {
        throw new Error("Bands must be contiguous — no gaps or overlaps between bands.");
      }
    }

    return db.transaction(async (tx) => {
      await tx.delete(gradingScaleBands).where(eq(gradingScaleBands.gradingScaleId, id));
      await tx.insert(gradingScaleBands).values(
        input.bands.map((b, i) => ({
          organizationId: scope.organizationId,
          schoolId,
          gradingScaleId: id,
          minMarks: b.minMarks,
          maxMarks: b.maxMarks,
          gradeLabel: b.gradeLabel,
          gradePoint: b.gradePoint ?? null,
          descriptor: b.descriptor ?? null,
          sequenceNumber: b.sequenceNumber ?? i,
        })),
      );
      const bands = await tx.select().from(gradingScaleBands).where(eq(gradingScaleBands.gradingScaleId, id));
      return { ...scale, bands };
    });
  }

  // -------------------------------------------------------------------------
  // Pass criteria (school default + class overrides, per year)
  // -------------------------------------------------------------------------

  async listPassCriteria(scopes: DataScope[], academicYearId: string) {
    return db
      .select()
      .from(passCriteria)
      .where(
        and(
          eq(passCriteria.academicYearId, academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), CRITERIA_SCOPE_COLUMNS),
        ),
      );
  }

  async createPassCriteria(scope: DataScope, academicYearId: string, input: CreatePassCriteriaInput) {
    const schoolId = requireSchoolId(scope);
    return db
      .insert(passCriteria)
      .values({
        ...input,
        organizationId: scope.organizationId,
        schoolId,
        academicYearId,
      })
      .returning()
      .then((rows) => rows[0] ?? null);
  }

  async updatePassCriteria(scope: DataScope, id: string, input: UpdatePassCriteriaInput) {
    const [row] = await db
      .update(passCriteria)
      .set(input)
      .where(
        and(
          eq(passCriteria.id, id),
          scopeWhere(atSchoolLevel(scope), CRITERIA_SCOPE_COLUMNS),
        ),
      )
      .returning();
    return row ?? null;
  }

  // -------------------------------------------------------------------------
  // Exams + the lifecycle state machine
  // -------------------------------------------------------------------------

  async listExams(scopes: DataScope[], academicYearId?: string) {
    const rows = await db
      .select()
      .from(exams)
      .where(
        and(
          academicYearId ? eq(exams.academicYearId, academicYearId) : undefined,
          scopeWhere(scopes.map(atSchoolLevel), EXAM_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(exams.name));
    if (rows.length === 0) return [];
    // Hub progress: scheduled vs published classes per exam, batched.
    const ids = rows.map((e) => e.id);
    // One row per paper: the list shows each exam's dates, classes and
    // paper count without a read per exam.
    const scheduled = await db
      .select({
        examId: examSubjectSchedules.examId,
        classId: examSubjectSchedules.classId,
        examDate: examSubjectSchedules.examDate,
      })
      .from(examSubjectSchedules)
      // ADR-079: hidden term-grade entries are not papers on the date sheet.
      .where(and(inArray(examSubjectSchedules.examId, ids), eq(examSubjectSchedules.isTermGrade, false)));
    const published = await db
      .selectDistinct({
        examId: examClassPublication.examId,
        classId: examClassPublication.classId,
      })
      .from(examClassPublication)
      .where(inArray(examClassPublication.examId, ids));
    const termRows = await db
      .select({ id: terms.id, name: terms.name })
      .from(terms)
      .where(
        inArray(
          terms.id,
          [...new Set(rows.map((e) => e.termId))],
        ),
      );
    const termById = new Map(termRows.map((t) => [t.id, t.name]));
    return rows.map((exam) => {
      const papers = scheduled.filter((s) => s.examId === exam.id);
      const dates = papers.map((s) => s.examDate).sort();
      const classIds = [...new Set(papers.map((s) => s.classId))];
      return {
        ...exam,
        termName: termById.get(exam.termId) ?? "",
        scheduledClasses: classIds.length,
        scheduledClassIds: classIds,
        paperCount: papers.length,
        firstDate: dates[0] ?? null,
        lastDate: dates[dates.length - 1] ?? null,
        publishedClasses: new Set(
          published.filter((p) => p.examId === exam.id).map((p) => p.classId),
        ).size,
      };
    });
  }

  /** One exam with its schedules and each schedule's components — the detail screen's shape. */
  async getExamById(scope: DataScope, examId: string) {
    const [exam] = await db
      .select()
      .from(exams)
      .where(
        and(
          eq(exams.id, examId),
          scopeWhere(atSchoolLevel(scope), EXAM_SCOPE_COLUMNS),
        ),
      );
    if (!exam) return null;

    const schedules = await db
      .select()
      .from(examSubjectSchedules)
      .where(eq(examSubjectSchedules.examId, examId))
      .orderBy(asc(examSubjectSchedules.examDate), asc(examSubjectSchedules.id));
    const components = schedules.length
      ? await db
          .select()
          .from(examComponents)
          .where(
            inArray(
              examComponents.scheduleId,
              schedules.map((s) => s.id),
            ),
          )
          .orderBy(asc(examComponents.sequenceNumber))
      : [];

    const [term] = await db.select({ name: terms.name }).from(terms).where(eq(terms.id, exam.termId));
    return {
      exam,
      termName: term?.name ?? null,
      schedules: schedules.map((s) => ({
        ...s,
        components: components.filter((c) => c.scheduleId === s.id),
      })),
    };
  }

  async createExam(scope: DataScope, input: CreateExamInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      // Parent verification (the section-service pattern): the term must
      // belong to this school AND to the named year — the FK alone would
      // accept another branch's term.
      const [term] = await tx
        .select({ id: terms.id, academicYearId: terms.academicYearId })
        .from(terms)
        .innerJoin(academicYears, eq(terms.academicYearId, academicYears.id))
        .where(
          and(
            eq(terms.id, input.termId),
            eq(terms.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), { organizationId: terms.organizationId, schoolId: terms.schoolId }),
            yearVisibilityWhere(true),
          ),
        );
      if (!term) {
        throw new Error("Term not found in this school and year.");
      }
      // The exam's year is DERIVED from its term — the client never supplies
      // it, so an exam can never claim a year its term does not belong to.
      // Mock and test papers run the full pipeline but never count toward
      // the term: the server forces the flag rather than trusting the
      // client, so a crafted request cannot smuggle a practice paper into
      // the term aggregate.
      const countsTowardTermResult =
        input.examType === "mock" || input.examType === "test"
          ? false
          : (input.countsTowardTermResult ?? true);
      // A supplementary/improvement exam redeems a paper of the SAME term —
      // the FK alone would accept another branch's exam id here.
      if (input.linkedExamId) {
        const [linked] = await tx
          .select({ id: exams.id })
          .from(exams)
          .where(and(eq(exams.id, input.linkedExamId), eq(exams.schoolId, schoolId), eq(exams.termId, input.termId)));
        if (!linked) {
          throw new Error("The linked exam was not found in this school and term.");
        }
      }
      // ADR-078: checking follows the school's default unless the caller says.
      let checkMarks = input.checkMarks;
      if (checkMarks === undefined) {
        const [school] = await tx
          .select({ on: schools.checkMarksDefault })
          .from(schools)
          .where(eq(schools.id, schoolId));
        checkMarks = school?.on ?? false;
      }
      const [exam] = await tx
        .insert(exams)
        .values({ ...input, organizationId: scope.organizationId, schoolId, academicYearId: term.academicYearId, countsTowardTermResult, checkMarks })
        .returning();
      return exam ?? null;
    });
  }

  async updateExam(scope: DataScope, examId: string, input: UpdateExamInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [exam] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId)))
        // Held until this save ends: publishing, marks and other changes to the exam wait their turn.
        .for("no key update");
      if (!exam) return null;

      // Weight/count changes move every future result's denominator — once
      // marks exist, they are frozen (the revision window is the correction
      // path, not this). The lock keys on the RESULTING counting state, not
      // the stored one: flipping a non-counting exam to counting with a new
      // weight restates history exactly as badly as editing a counting one.
      // Dropping OUT of the term restates the aggregate by renormalization,
      // so the counting flip is frozen in both directions. The
      // negative-marking floor is frozen independently of counting: moving
      // it restates every existing mark, mock or not.
      const willCount =
        input.countsTowardTermResult ?? exam.countsTowardTermResult;
      // Create forces mocks and tests out of the term; the same rule holds
      // on update — a practice paper promoted to counting escapes the
      // sum-to-100 validation the scheduled transition already ran.
      if (
        willCount &&
        input.countsTowardTermResult === true &&
        (exam.examType === "mock" || exam.examType === "test")
      ) {
        throw new Error(
          "A mock or class test never counts toward the term result — create a regular exam instead.",
        );
      }
      // ADR-078: the checking switch is about how Results open, so it stays
      // changeable until they do; after that it would rewrite the past.
      if (
        input.checkMarks !== undefined &&
        input.checkMarks !== exam.checkMarks &&
        ["under_verification", "published", "locked"].includes(exam.status)
      ) {
        throw new Error("Checking can't change once results are open.");
      }
      const touchesWeight =
        input.weightageInTerm !== undefined ||
        input.countsTowardTermResult !== undefined;
      const dropsOutOfTerm =
        exam.countsTowardTermResult === true &&
        input.countsTowardTermResult === false;
      const togglesNegativeFloor =
        input.allowsNegativeMarking !== undefined &&
        input.allowsNegativeMarking !== exam.allowsNegativeMarking;
      if ((touchesWeight && willCount) || dropsOutOfTerm || togglesNegativeFloor) {
        const [anyResult] = await tx
          .select({ id: studentComponentResults.id })
          .from(studentComponentResults)
          .where(eq(studentComponentResults.examId, examId))
          .limit(1);
        if (anyResult) {
          if (togglesNegativeFloor && !touchesWeight && !dropsOutOfTerm) {
            throw new Error(
              "This exam already has marks — negative marking can no longer be toggled.",
            );
          }
          throw new Error(
            "This exam already has marks — its weight in the term can no longer change.",
          );
        }
      }

      const [row] = await tx
        .update(exams)
        .set(input)
        .where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId)))
        .returning();
      return row ?? null;
    });
  }

  /**
   * THE STATE MACHINE. Legal transitions and their preconditions; anything
   * else throws with the reason. `published` and `locked` are reached
   * through the publication service (per-class records), not this map —
   * attempting them here is refused with that explanation.
   */
  private static readonly TRANSITIONS: Record<string, string[]> = {
    draft: ["scheduled"],
    scheduled: ["ongoing", "draft"],
    ongoing: ["marks_entry"],
    marks_entry: ["under_verification"],
    under_verification: ["marks_entry"], // back to entry = refused corrections found
    published: ["locked"],
    locked: [],
  };

  async transition(scope: DataScope, input: ExamTransitionInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [exam] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, input.id), eq(exams.schoolId, schoolId)))
        // Held until this save ends: publishing, marks and other changes to the exam wait their turn.
        .for("no key update");
      if (!exam) return null;

      const allowed = ExamConfigService.TRANSITIONS[exam.status] ?? [];
      if (!allowed.includes(input.target)) {
        throw new Error(
          `Cannot move an exam from ${exam.status} to ${input.target}.`,
        );
      }

      if (input.target === "scheduled") {
        const schedules = await tx
          .select({
            id: examSubjectSchedules.id,
            subjectId: examSubjectSchedules.subjectId,
          })
          .from(examSubjectSchedules)
          .where(eq(examSubjectSchedules.examId, exam.id));
        if (schedules.length === 0) {
          throw new Error("Schedule at least one subject before scheduling the exam.");
        }
        // BUG-10 fix: a scheduled paper with NO components passed
        // verification trivially (cohort × 0 components = 0 expected
        // entries) and then blocked publish with an untranslated refusal —
        // the gates disagreed about what an empty paper means. A paper
        // with no parts is a BLUEPRINT error; it is refused here, at
        // scheduling time, with words.
        const componentCounts = await tx
          .select({
            scheduleId: examSubjectSchedules.id,
            subjectName: subjects.name,
            components: sql<number>`count(${examComponents.id})::int`,
          })
          .from(examSubjectSchedules)
          .innerJoin(subjects, eq(examSubjectSchedules.subjectId, subjects.id))
          .leftJoin(examComponents, eq(examComponents.scheduleId, examSubjectSchedules.id))
          .where(eq(examSubjectSchedules.examId, exam.id))
          .groupBy(examSubjectSchedules.id, subjects.name);
        const emptyPapers = componentCounts.filter((p) => p.components === 0);
        if (emptyPapers.length > 0) {
          throw new Error(
            `Every scheduled paper needs at least one component — add the parts (e.g. Theory, Internal) for ${emptyPapers
              .map((p) => p.subjectName)
              .join(", ")}.`,
          );
        }
        const gaps = await this.findCoverageGaps(tx, exam.id, exam.academicYearId);
        if (gaps.length > 0) {
          throw new Error(
            `Coverage incomplete: ${gaps.length} counted subject(s) of some class(es) are missing from this exam. Every counted subject must be scheduled.`,
          );
        }
        // ADR-079: an exam has no weight in its term any more (how a term's
        // exams join is the term result's setup), so nothing is summed here.
        // The old "counting exams weigh exactly 100" check blocked a second
        // exam in a term, and the v2 engine never read the weights.
      }

      if (input.target === "under_verification") {
        const { gaps, nobody } = await this.findEntryGaps(tx, exam.schoolId, exam.id, exam.academicYearId);
        if (nobody.length > 0) {
          throw new Error(
            `Nobody is picked yet for ${nobody.slice(0, 3).join(", ")}${nobody.length > 3 ? ` and ${nobody.length - 3} more` : ""}. Choose which students take it in Exam setup, then try again.`,
          );
        }
        if (gaps > 0) {
          throw new Error(
            `${gaps} mark entries are still missing — every student must have every component entered (or marked absent) before results.`,
          );
        }
        // ADR-078: an exam that asks for checking opens Results only when
        // every entered mark is verified.
        if (exam.checkMarks) {
          const { gaps: unchecked } = await this.findEntryGaps(tx, exam.schoolId, exam.id, exam.academicYearId, true);
          if (unchecked > 0) {
            throw new Error(
              `${unchecked} marks are not checked yet — this exam asks for every mark to be checked before results.`,
            );
          }
        }
      }

      // Locking closes corrections forever — a class with a live revision
      // window still owes its ledgered marks a recompute and a re-issue, so
      // the windows must drain (close → re_issued) before the lock lands.
      if (input.target === "locked") {
        const [openWindow] = await tx
          .select({ classId: examClassPublication.classId })
          .from(examClassPublication)
          .where(and(eq(examClassPublication.examId, exam.id), eq(examClassPublication.state, "revision_open")))
          .limit(1);
        if (openWindow) {
          throw new Error(
            "A revision window is still open on this exam — close it (and re-issue the corrected cards) before locking.",
          );
        }
      }

      const [row] = await tx
        .update(exams)
        .set({ status: input.target })
        .where(eq(exams.id, exam.id))
        .returning();
      // ADR-032 §9: eligibility recomputes on state transitions. marks_entry
      // is the moment the advisory must be fresh — the readiness screen and
      // the below-bar list read it from here on. Same transaction: a failed
      // recompute rolls the transition back, never a moved exam with stale
      // advice. It is also the moment the blueprint lock stops being a
      // promise: every paper of the exam locks, so the component save's
      // isLocked check bites even before the first mark row exists.
      if (input.target === "marks_entry") {
        await tx
          .update(examSubjectSchedules)
          .set({ isLocked: true })
          .where(eq(examSubjectSchedules.examId, exam.id));
        await examMarksService.recomputeCohortEligibility(
          tx,
          exam.id,
          exam.termId,
          exam.academicYearId,
          schoolId,
          scope.organizationId,
        );
      }
      // The date sheet is out: families of children sitting a paper hear it
      // once (the key holds across a scheduled → draft → scheduled round trip).
      if (input.target === "scheduled" && exam.status === "draft") {
        await notificationService.emit(tx, {
          kind: "exams.scheduled",
          organizationId: scope.organizationId,
          schoolId: exam.schoolId,
          sourceId: exam.id,
          params: { label: exam.name, academicYearId: exam.academicYearId },
          dedupeKey: `exams.scheduled:${exam.id}`,
        });
      }
      // Marks entry opens: the subject teachers hear it once. Only the
      // forward move from ongoing — a send-back from under_verification is
      // a correction, not a new opening.
      if (input.target === "marks_entry" && exam.status === "ongoing") {
        await notificationService.emit(tx, {
          kind: "exams.marks_open",
          organizationId: scope.organizationId,
          schoolId: exam.schoolId,
          sourceId: exam.id,
          params: { label: exam.name },
          dedupeKey: `exams.marks_open:${exam.id}`,
        });
      }
      return row ?? null;
    });
  }

  /**
   * Coverage gaps: counted subjects mapped to a class that has schedules in
   * this exam, but no schedule row of its own (strict validation, ADR-032
   * §4 — relaxable later only additively).
   */
  private async findCoverageGaps(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    examId: string,
    academicYearId: string,
  ): Promise<{ classId: string; subjectId: string }[]> {
    const scheduled = await tx
      .select({
        classId: examSubjectSchedules.classId,
        subjectId: examSubjectSchedules.subjectId,
      })
      .from(examSubjectSchedules)
      .where(eq(examSubjectSchedules.examId, examId));
    if (scheduled.length === 0) return [];

    const classIds = [...new Set(scheduled.map((s) => s.classId))];
    const mappings = await tx
      .select({
        classId: classSubjectMappings.classId,
        subjectId: classSubjectMappings.subjectId,
        counts: subjectTypes.countsTowardResult,
        mode: subjectTypes.assessmentMode,
      })
      .from(classSubjectMappings)
      .innerJoin(subjectTypes, eq(classSubjectMappings.subjectTypeId, subjectTypes.id))
      .where(
        and(
          eq(classSubjectMappings.academicYearId, academicYearId),
          inArray(classSubjectMappings.classId, classIds),
        ),
      );

    const scheduledKeys = new Set(scheduled.map((s) => `${s.classId}:${s.subjectId}`));
    return mappings
      .filter(
        (m) =>
          m.counts &&
          m.mode === "exam" &&
          !scheduledKeys.has(`${m.classId}:${m.subjectId}`),
      )
      .map((m) => ({ classId: m.classId, subjectId: m.subjectId }));
  }

  /** ADR-078: the school's default for new exams' checking switch. */
  async examDefaults(scope: DataScope) {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select({ checkMarksDefault: schools.checkMarksDefault })
      .from(schools)
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    return { checkMarksDefault: row?.checkMarksDefault ?? false };
  }

  async setCheckMarksDefault(scope: DataScope, enabled: boolean) {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .update(schools)
      .set({ checkMarksDefault: enabled })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)))
      .returning({ checkMarksDefault: schools.checkMarksDefault });
    return { checkMarksDefault: row?.checkMarksDefault ?? false };
  }

  /**
   * Marks still missing: for each paper, the parts not entered for every
   * student who takes the subject (ADR-079). A student who left it out, or who
   * has left the school, is neither expected nor counted. `nobody` names the
   * papers whose class has students but none of them picked the subject: with
   * nobody to wait for, such a paper would otherwise pass as finished.
   */
  private async findEntryGaps(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    schoolId: string,
    examId: string,
    academicYearId: string,
    /** Count only checked (verified or later) rows as done. */
    checkedOnly = false,
  ): Promise<{ gaps: number; nobody: string[] }> {
    const papers = await tx
      .select({
        id: examSubjectSchedules.id,
        classId: examSubjectSchedules.classId,
        sectionId: examSubjectSchedules.sectionId,
        subjectId: examSubjectSchedules.subjectId,
        examDate: examSubjectSchedules.examDate,
        className: classes.name,
        subjectName: subjects.name,
      })
      .from(examSubjectSchedules)
      .innerJoin(classes, eq(classes.id, examSubjectSchedules.classId))
      .innerJoin(subjects, eq(subjects.id, examSubjectSchedules.subjectId))
      .where(eq(examSubjectSchedules.examId, examId));
    if (papers.length === 0) return { gaps: 0, nobody: [] };

    const paperIds = papers.map((p) => p.id);
    const takers = await loadTakers(tx, { schoolId, academicYearId, classIds: [...new Set(papers.map((p) => p.classId))] });
    const parts = await tx
      .select({ scheduleId: examComponents.scheduleId, count: sql<number>`count(*)::int`, firstDate: sql<string | null>`min(${examComponents.partDate})::text`, undated: sql<number>`count(*) filter (where ${examComponents.partDate} is null)::int` })
      .from(examComponents)
      .where(inArray(examComponents.scheduleId, paperIds))
      .groupBy(examComponents.scheduleId);
    const entered = await tx
      .select({ scheduleId: studentComponentResults.scheduleId, studentId: studentComponentResults.studentId, count: sql<number>`count(*)::int` })
      .from(studentComponentResults)
      .where(
        and(
          inArray(studentComponentResults.scheduleId, paperIds),
          checkedOnly
            ? sql`${studentComponentResults.resultStatus} IN ('verified', 'published', 'locked')`
            : sql`${studentComponentResults.resultStatus} <> 'draft'`,
        ),
      )
      .groupBy(studentComponentResults.scheduleId, studentComponentResults.studentId);

    // Anything typed at all, checked or not: it says who sat which paper.
    const typed = checkedOnly
      ? await tx
          .selectDistinct({ scheduleId: studentComponentResults.scheduleId, studentId: studentComponentResults.studentId })
          .from(studentComponentResults)
          .where(and(inArray(studentComponentResults.scheduleId, paperIds), sql`${studentComponentResults.resultStatus} <> 'draft'`))
      : entered;
    const sat = new Set(typed.map((e) => `${e.scheduleId}|${e.studentId}`));
    const chance = await secondChanceOf(tx, { schoolId, academicYearId, examId, classIds: papers.map((p) => p.classId) });

    const partsOf = new Map(parts.map((p) => [p.scheduleId, p.count]));
    const writtenOn = new Map(papers.map((p) => {
      const c = parts.find((x) => x.scheduleId === p.id);
      return [p.id, [c?.firstDate, !c || c.undated > 0 ? p.examDate : null].filter((d): d is string => !!d).sort()[0] ?? p.examDate];
    }));
    /** Who owes a mark on this paper: not a child who joined after it, wrote another section's, or has no second chance to take. */
    const owes = (t: Taker, p: (typeof papers)[number]) => {
      if (!sitsPaper(t, p)) return false;
      if (sat.has(`${p.id}|${t.studentId}`)) return true;
      if (t.enrollmentDate > writtenOn.get(p.id)!) return false;
      if (chance?.kind === "improvement") return false;
      if (chance && !chance.failed.has(`${p.subjectId}|${t.studentId}`)) return false;
      return !papers.some((o) => o.id !== p.id && o.classId === p.classId && o.subjectId === p.subjectId && sat.has(`${o.id}|${t.studentId}`));
    };
    const done = new Map(entered.map((e) => [`${e.scheduleId}|${e.studentId}`, e.count]));
    let gaps = 0;
    const nobody = new Set<string>();
    // PARTS, not students: one part entered per student is still a half-empty
    // grid, and a partly entered class must not move on.
    for (const p of papers) {
      const there = takers.filter((t) => inPaperClass(t, p));
      if (!chance && there.length > 0 && !there.some((t) => sitsPaper(t, p))) nobody.add(`${p.subjectName} (${p.className})`);
      for (const t of there) {
        if (owes(t, p)) gaps += Math.max(0, (partsOf.get(p.id) ?? 0) - (done.get(`${p.id}|${t.studentId}`) ?? 0));
      }
    }
    return { gaps, nobody: [...nobody] };
  }

  // -------------------------------------------------------------------------
  // Schedules + components (batch saves; the screens edit grids)
  // -------------------------------------------------------------------------

  async listSchedules(scopes: DataScope[], examId: string) {
    return db
      .select()
      .from(examSubjectSchedules)
      .where(
        and(
          eq(examSubjectSchedules.examId, examId),
          scopeWhere(scopes.map(atSchoolLevel), SCHEDULE_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(examSubjectSchedules.examDate));
  }

  /**
   * Replaces a class's schedules for the exam. Refused once entry is open or
   * any component result exists (the template lock). Coverage is NOT
   * re-validated here (partial saves are legitimate while drafting); the
   * `scheduled` transition validates the whole exam.
   */
  async saveSchedules(scope: DataScope, input: SaveExamSchedulesInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [exam] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, input.id), eq(exams.schoolId, schoolId)))
        // Held until this save ends: publishing, marks and other changes to the exam wait their turn.
        .for("no key update");
      if (!exam) return null;
      if ((ENTRY_OPEN_STATES as readonly string[]).includes(exam.status)) {
        throw new Error("Marks entry has opened — the exam blueprint is frozen.");
      }

      // Removal is explicit (`removeClassIds`): the replace works per
      // class PRESENT in the payload, so an empty array used to be a
      // silent no-op that "Remove class" rode on and quietly did nothing.
      const removeClassIds = [...new Set(input.removeClassIds ?? [])];
      if (removeClassIds.some((id) => input.schedules.some((s) => s.classId === id))) {
        throw new Error(
          "A class cannot be both removed and saved in one pass — remove it, then re-add its papers.",
        );
      }
      // One shape per (class, subject): one class-wide paper or one paper
      // per section — never both, never a section twice (ADR-052). Mixed
      // shapes are what made the old compute pick a schedule arbitrarily,
      // so they are refused here, at the write, with names.
      const partitionViolations = findSchedulePartitionViolations(input.schedules);
      if (partitionViolations.length > 0) {
        const names = await tx
          .select({ id: subjects.id, name: subjects.name })
          .from(subjects)
          .where(
            inArray(
              subjects.id,
              [...new Set(partitionViolations.map((v) => v.subjectId))],
            ),
          );
        const nameOf = new Map(names.map((n) => [n.id, n.name]));
        throw new Error(
          `Ambiguous date sheet: ${describeSchedulePartitionViolations(
            partitionViolations,
            (id) => nameOf.get(id) ?? "a subject",
          )}. A subject is either one class-wide paper or one paper per section — never both.`,
        );
      }
      const classIds = [...new Set([...input.schedules.map((s) => s.classId), ...removeClassIds])];
      const existing = await tx
        .select()
        .from(examSubjectSchedules)
        .where(
          and(
            eq(examSubjectSchedules.examId, input.id),
            inArray(examSubjectSchedules.classId, classIds),
            // ADR-079: the hidden term-grade entries are not part of the date sheet.
            eq(examSubjectSchedules.isTermGrade, false),
          ),
        );
      const [anyResult] = existing.length
        ? await tx
            .select({ id: studentComponentResults.id })
            .from(studentComponentResults)
            .where(
              inArray(
                studentComponentResults.scheduleId,
                existing.map((s) => s.id),
              ),
            )
            .limit(1)
        : [];
      if (anyResult) {
        throw new Error("Marks exist for this exam's schedules — they can no longer be restructured.");
      }

      // Identity-keyed sync, not delete-all/insert-all: a paper IS its
      // (class, subject, section), and its components (and lock, and any
      // marks references) belong to that identity. Editing the date sheet
      // used to delete and recreate every row — silently wiping the parts
      // the prefill had just created. A row whose identity survives the
      // save is UPDATED in place; only identities that vanish are deleted
      // (their components first — no cascade on the FK).
      const keyOf = (classId: string, subjectId: string, sectionId: string | null | undefined) =>
        `${classId}|${subjectId}|${sectionId ?? "*"}`;
      await this.assertPapersFit(tx, schoolId, exam.academicYearId, input.schedules.filter((s) => !existing.some((r) => r.classId === s.classId && r.subjectId === s.subjectId && (r.sectionId ?? null) === (s.sectionId ?? null) && r.examDate === s.examDate)));
      const existingByKey = new Map(
        existing.map((r) => [keyOf(r.classId, r.subjectId, r.sectionId), r] as const),
      );
      const payloadKeys = new Set(
        input.schedules.map((s) => keyOf(s.classId, s.subjectId, s.sectionId)),
      );
      const toDelete = existing.filter(
        (r) => !payloadKeys.has(keyOf(r.classId, r.subjectId, r.sectionId)),
      );
      if (toDelete.length > 0) {
        await tx
          .delete(examComponents)
          .where(inArray(examComponents.scheduleId, toDelete.map((r) => r.id)));
        await tx
          .delete(examSubjectSchedules)
          .where(inArray(examSubjectSchedules.id, toDelete.map((r) => r.id)));
      }
      for (const s of input.schedules) {
        const match = existingByKey.get(keyOf(s.classId, s.subjectId, s.sectionId));
        const { passMarks, ...rest } = s;
        if (match) {
          // passMarks: a value is the school's override; null clears it back
          // to the weighted default of the paper's parts, derived HERE (the
          // old reset to 0.00 waited for a component save that a date-sheet
          // edit never makes, and 0.00 passes everyone — ledger gap 50);
          // omitted leaves the stored pass mark alone.
          const nextPassMarks =
            passMarks === undefined
              ? undefined
              : passMarks ?? (await this.derivedPassMark(tx, match.id));
          await tx
            .update(examSubjectSchedules)
            .set({
              examDate: s.examDate,
              startTime: s.startTime,
              durationMinutes: s.durationMinutes,
              venue: s.venue ?? null,
              ...(nextPassMarks !== undefined ? { passMarks: nextPassMarks, passMarksOwn: passMarks != null } : {}),
            })
            .where(eq(examSubjectSchedules.id, match.id));
        } else {
          // A new paper has no parts yet: no override = the not-yet-
          // snapshotted 0.00 the first component save derives from.
          await tx.insert(examSubjectSchedules).values({
            ...rest,
            ...(passMarks != null ? { passMarks, passMarksOwn: true } : {}),
            organizationId: scope.organizationId,
            schoolId,
            examId: input.id,
          });
        }
      }
      // ADR-079: classes added to an exam that carries term grades get their hidden entries.
      if (exam.carriesTermGrades) await ensureTermGradeEntries(tx, scope.organizationId, schoolId, input.id);

      // Families already saw the date sheet once the exam is scheduled: a
      // paper added, removed, or moved in date or time tells them again.
      // One notice per 10-minute window (the kind itself waits 10 minutes,
      // so a sitting of edits lands as one). Parts, marks and venue do not.
      if (exam.status === "scheduled" || exam.status === "ongoing") {
        const hhmm = (t: string) => t.slice(0, 5);
        const visibleChange =
          toDelete.length > 0 ||
          input.schedules.some((s) => {
            const old = existingByKey.get(keyOf(s.classId, s.subjectId, s.sectionId));
            return (
              !old ||
              old.examDate !== s.examDate ||
              hhmm(old.startTime) !== hhmm(s.startTime) ||
              old.durationMinutes !== s.durationMinutes
            );
          });
        if (visibleChange) {
          await notificationService.emit(tx, {
            kind: "exams.schedule_changed",
            organizationId: scope.organizationId,
            schoolId,
            sourceId: exam.id,
            params: { label: exam.name },
            dedupeKey: `exams.schedule_changed:${exam.id}:${Math.floor(Date.now() / 600000)}`,
          });
        }
      }

      // Read back through the TRANSACTION's connection: a db.select() here
      // would borrow a second pool connection that cannot see this
      // transaction's uncommitted rows — the save looked like it returned
      // nothing, and the UI re-fetched into the same race. Same class as
      // the applyRevision fix (Phase 5 B6).
      return tx
        .select()
        .from(examSubjectSchedules)
        .where(eq(examSubjectSchedules.examId, input.id));
    });
  }

  async listComponents(scopes: DataScope[], scheduleId: string) {
    return db
      .select()
      .from(examComponents)
      .where(
        and(
          eq(examComponents.scheduleId, scheduleId),
          scopeWhere(scopes.map(atSchoolLevel), COMPONENT_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(examComponents.sequenceNumber));
  }

  /**
   * Replaces a schedule's components. Weightages must sum to exactly 100 —
   * a cross-row rule the service owns (a CHECK cannot span rows). Refused
   * once the schedule is locked or any component result exists.
   */
  async saveComponents(scope: DataScope, input: SaveExamComponentsInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [schedule] = await tx
        .select()
        .from(examSubjectSchedules)
        .where(
          and(eq(examSubjectSchedules.id, input.id), eq(examSubjectSchedules.schoolId, schoolId)),
        );
      if (!schedule) return null;
      await tx.select({ id: exams.id }).from(exams).where(eq(exams.id, schedule.examId)).for("no key update");
      // The paper-level lock — set for every paper that went through
      // marks_entry (the transition now writes it) — is the freeze. A
      // schedule created after entry opened cannot exist through the API
      // (saveSchedules refuses ENTRY_OPEN states), so a mark-free unlocked
      // paper here is a late-arriving paper whose parts may still be
      // arranged; the row-exists check below freezes it at first mark.
      if (schedule.isLocked) {
        throw new Error("This schedule is locked — marks entry has begun.");
      }

      const weightSum = input.components.reduce(
        (acc, c) => acc + toHundredths(c.weightagePercentage),
        0n,
      );
      if (weightSum !== 10000n) {
        throw new Error(
          `Component weightages must sum to exactly 100 (currently ${fromHundredths(weightSum)}).`,
        );
      }

      // A per-component grading scale must belong to this school — the FK
      // alone accepts another branch's scale id, and the compute would grade
      // the class against that school's bands.
      const scaleIds = [
        ...new Set(
          input.components
            .map((c) => c.gradingScaleId)
            .filter((id): id is string => id != null),
        ),
      ];
      if (scaleIds.length > 0) {
        const known = await tx
          .select({ id: gradingScales.id })
          .from(gradingScales)
          .where(and(inArray(gradingScales.id, scaleIds), eq(gradingScales.schoolId, schoolId)));
        if (known.length !== scaleIds.length) {
          throw new Error("A grading scale on these parts was not found in this school.");
        }
      }

      const [anyResult] = await tx
        .select({ id: studentComponentResults.id })
        .from(studentComponentResults)
        .where(eq(studentComponentResults.scheduleId, input.id))
        .limit(1);
      if (anyResult) {
        throw new Error("Marks exist against these components — they can no longer be restructured.");
      }

      await tx.delete(examComponents).where(eq(examComponents.scheduleId, input.id));
      await tx.insert(examComponents).values(
        input.components.map((c, i) => ({
          ...c,
          organizationId: scope.organizationId,
          schoolId,
          scheduleId: input.id,
          sequenceNumber: c.sequenceNumber ?? i,
        })),
      );
      // ADR-079: each part links to the class subject's part of the same name, so a
      // rename follows and "Theory over the year" finds it. One statement.
      await tx.execute(sql`
        UPDATE exam_components c SET part_id = p.id
        FROM subject_parts p
        JOIN class_subject_mappings m ON m.id = p.mapping_id
        JOIN exams e ON e.id = ${schedule.examId}
        WHERE c.schedule_id = ${input.id}
          AND p.is_active
          AND m.class_id = ${schedule.classId}
          AND m.subject_id = ${schedule.subjectId}
          AND m.academic_year_id = e.academic_year_id
          AND lower(trim(p.name)) = lower(trim(c.name))`);
      // Same as saveSchedules: read back through tx, not db — the borrowed
      // second connection cannot see uncommitted rows.
      const rows = await tx
        .select()
        .from(examComponents)
        .where(eq(examComponents.scheduleId, input.id))
        .orderBy(asc(examComponents.sequenceNumber));
      // The paper's pass mark follows its parts (Σ(passᵢ/maxᵢ × weightᵢ))
      // until the school types its own. An explicit school override
      // is the school's word and is never recomputed behind its back.
      if (!schedule.passMarksOwn) {
        await tx
          .update(examSubjectSchedules)
          .set({ passMarks: await this.derivedPassMark(tx, input.id) })
          .where(eq(examSubjectSchedules.id, input.id));
      }
      return rows;
    });
  }

  /** New or moved papers: this school's class, a subject that class has this session, its own section, a date in the session. */
  private async assertPapersFit(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    schoolId: string,
    academicYearId: string,
    papers: SaveExamSchedulesInput["schedules"],
  ) {
    if (papers.length === 0) return;
    // Share locks: taking the subject off the class, or retiring the class or
    // section, waits for this save and then sees its papers.
    const classIds = [...new Set(papers.map((p) => p.classId))];
    const [[year], running, taught, ownSections] = await Promise.all([
      tx.select({ name: academicYears.name, startDate: academicYears.startDate, endDate: academicYears.endDate }).from(academicYears).where(eq(academicYears.id, academicYearId)).for("share"),
      tx.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true), inArray(classes.id, classIds))).for("share"),
      tx
        .select({ classId: classSubjectMappings.classId, subjectId: classSubjectMappings.subjectId })
        .from(classSubjectMappings)
        .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.academicYearId, academicYearId), inArray(classSubjectMappings.classId, classIds)))
        .for("share"),
      tx
        .select({ id: sections.id, classId: sections.classId, status: sections.status })
        .from(sections)
        .where(and(eq(sections.schoolId, schoolId), eq(sections.academicYearId, academicYearId), inArray(sections.classId, classIds)))
        .for("share"),
    ]);
    if (running.length < classIds.length) {
      throw refuse("CONFLICT", "One of these classes has been retired. Take it off the exam, or bring the class back first.");
    }
    for (const p of papers) {
      if (!taught.some((m) => m.classId === p.classId && m.subjectId === p.subjectId)) {
        throw refuse("BAD_REQUEST", "One of these papers is for a subject its class doesn't have this session. Add the subject to the class first.");
      }
      if (p.sectionId && !ownSections.some((s) => s.id === p.sectionId && s.classId === p.classId)) {
        throw refuse("BAD_REQUEST", "One of these papers names a section of another class.");
      }
      if (p.sectionId && ownSections.some((s) => s.id === p.sectionId && s.status !== "active")) {
        throw refuse("CONFLICT", "One of these papers is for a section that has been closed. Take it off, or bring the section back first.");
      }
      if (year && (p.examDate < year.startDate || p.examDate > year.endDate)) {
        throw refuse("BAD_REQUEST", `An exam date is outside session ${year.name} (${dayInWords(year.startDate)} to ${dayInWords(year.endDate)}). Check the dates.`);
      }
    }
  }

  /**
   * The paper's default pass mark from its parts: Σ(passᵢ/maxᵢ × weightᵢ).
   * A paper with no parts yet answers the not-yet-snapshotted "0.00", which
   * the first component save replaces.
   */
  private async derivedPassMark(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    scheduleId: string,
  ): Promise<string> {
    const parts = await tx
      .select({
        passMarks: examComponents.passMarks,
        maxMarks: examComponents.maxMarks,
        weightagePercentage: examComponents.weightagePercentage,
      })
      .from(examComponents)
      .where(eq(examComponents.scheduleId, scheduleId));
    if (parts.length === 0) return "0.00";
    return fromHundredths(
      weightedDefaultPassMark(
        parts.map((c) => ({
          marks: toHundredths(c.passMarks),
          maxMarks: toHundredths(c.maxMarks),
          weightagePercentage: toHundredths(c.weightagePercentage),
        })),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Owner resolvers — the B6/B5 single-resource adapters (getTermOwnerId shape)
  // -------------------------------------------------------------------------

  async getExamOwnerId(organizationId: string, examId: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: exams.schoolId })
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.organizationId, organizationId)));
    return row?.schoolId ?? null;
  }

  async getPassCriteriaOwnerId(organizationId: string, id: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: passCriteria.schoolId })
      .from(passCriteria)
      .where(and(eq(passCriteria.id, id), eq(passCriteria.organizationId, organizationId)));
    return row?.schoolId ?? null;
  }

  async getSubjectTypeOwnerId(organizationId: string, id: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: subjectTypes.schoolId })
      .from(subjectTypes)
      .where(and(eq(subjectTypes.id, id), eq(subjectTypes.organizationId, organizationId)));
    return row?.schoolId ?? null;
  }

  async getGradingScaleOwnerId(organizationId: string, id: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: gradingScales.schoolId })
      .from(gradingScales)
      .where(and(eq(gradingScales.id, id), eq(gradingScales.organizationId, organizationId)));
    return row?.schoolId ?? null;
  }

  async getScheduleOwnerId(organizationId: string, id: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: examSubjectSchedules.schoolId })
      .from(examSubjectSchedules)
      .where(and(eq(examSubjectSchedules.id, id), eq(examSubjectSchedules.organizationId, organizationId)));
    return row?.schoolId ?? null;
  }

  async getComponentOwnerId(organizationId: string, id: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: examComponents.schoolId })
      .from(examComponents)
      .where(and(eq(examComponents.id, id), eq(examComponents.organizationId, organizationId)));
    return row?.schoolId ?? null;
  }
}

export const examConfigService = new ExamConfigService();

/**
 * ADR-079 (rules page §2.4): a grade can't be added into marks, so a grade
 * never counts in the total. A once-a-term subject may be marks or a grade.
 */
function impossibleTypeFlags(t: { assessmentMode?: string | null; isGradedOnly?: boolean | null; countsTowardResult?: boolean | null }) {
  if (t.isGradedOnly && t.countsTowardResult) throw refuse("BAD_REQUEST", "A grade can't count in the total. Turn off 'counts' or use marks.");
}
