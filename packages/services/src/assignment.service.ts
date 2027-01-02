import { scopeWhere, type DataScope } from "@repo/authz";
import type {
  CreateClassSubjectMappingInput,
  CreateSectionTeacherAssignmentInput,
  UpdateClassSubjectMappingInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  classSubjectResultSettings,
  classes,
  examComponents,
  examSubjectSchedules,
  exams,
  resultAdjustments,
  sectionTeacherAssignments,
  schools,
  sections,
  staff as staffTable,
  studentEnrollments,
  studentSubjectExceptionEvents,
  studentSubjectExceptions,
  subjectParts,
  subjects,
  subjectTypes,
} from "@repo/db/schema";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { togetherOrOne } from "./in-halves";
import { ServiceRefusal } from "./service-error";
import { notificationService } from "./notify/notification.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import {
  assignmentAccessService,
  assignmentIsCurrent,
  todayUtc,
} from "./assignment-access.service";
import { chunks, type Branch, type Tx } from "./timetable-store";
import { assertNoPeriods, lockTimetables, takeOffTimetable } from "./timetable-teaching";

/**
 * THE TEACHING-ASSIGNMENT LAYER — Phase 2 slice 2.
 *
 * Two tables, one workflow: map subjects onto classes for a year
 * (`class_subject_mappings`), then staff the sections
 * (`section_teacher_assignments`). Knows nothing about HTTP; every read takes
 * a DataScope as a REQUIRED argument and filters by it (hard rule 1).
 *
 * Scope shape: both tables are SCHOOL-level — a mapping is (year, class,
 * subject), all of which are school-scoped and none of which is a scope node,
 * so the scope widens with `atSchoolLevel` (same entity-shape reasoning as
 * `academic_years`, documented there). A section-scoped teacher answering
 * "which subjects does my class take?" is asking about the class's set, not a
 * wider one.
 *
 * **Parent verification (the section-service pattern, now repeated here).** A
 * foreign key proves a parent EXISTS, not that it belongs to your school. A
 * School-B class id pointed at a School-A subject id would pass both FKs and
 * create a cross-tenant mapping invisible to every scope. So every write
 * re-reads its parents through the caller's scope INSIDE the transaction —
 * the same shape as `createSection` in academic.service.ts — and the schoolId
 * comes from the caller's own school node, never the input.
 *
 * **Append-on-change.** Ending an assignment closes the open row
 * (`effectiveTo` = today) and inserts the successor — the one sanctioned
 * UPDATE, owned by `endAssignment`. The date-range model means "who taught
 * this in September" is answerable without ever touching the past.
 */

// ---------------------------------------------------------------------------
// Scope helper
// ---------------------------------------------------------------------------

/** School-level tables: widen a section/class scope to its school. */
function atSchoolLevel(scope: DataScope): DataScope {
  return { ...scope, classId: null, sectionId: null };
}

const MAPPING_SCOPE_COLUMNS = {
  organizationId: classSubjectMappings.organizationId,
  schoolId: classSubjectMappings.schoolId,
} as const;

const ASSIGNMENT_SCOPE_COLUMNS = {
  organizationId: sectionTeacherAssignments.organizationId,
  schoolId: sectionTeacherAssignments.schoolId,
} as const;

// The parent re-reads filter the PARENT's own table, so each needs its own
// column set — scopeWhere compiles the columns it is handed into that query's
// SQL, and a column from the wrong table is a "missing FROM-clause entry"
// error at runtime, invisible to the type checker. (Caught live by the first
// integration run of the create path.)
const YEAR_SCOPE_COLUMNS = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
} as const;

const CLASS_SCOPE_COLUMNS = {
  organizationId: classes.organizationId,
  schoolId: classes.schoolId,
} as const;

const SUBJECT_SCOPE_COLUMNS = {
  organizationId: subjects.organizationId,
  schoolId: subjects.schoolId,
} as const;

const SECTION_SCOPE_COLUMNS = {
  organizationId: sections.organizationId,
  schoolId: sections.schoolId,
} as const;

const M = classSubjectMappings;
const STA = sectionTeacherAssignments;

const NOT_CURRENT = "Only current staff can be given classes.";
const SECTION_RETIRED = "This section is retired. Bring the section back before giving it a teacher.";
const notOnList = (subject: string) =>
  `${subject} isn't on this class's subject list this session. Add it to the class first, then choose its teacher.`;

/** "Maths, Science and 2 more" */
function shortList(names: string[]): string {
  const all = [...new Set(names)];
  const shown = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

export class AssignmentService {
  // -------------------------------------------------------------------------
  // Class-subject mappings
  // -------------------------------------------------------------------------

  /** Creates a mapping, verifying the year/class/subject all belong to the caller's school. */
  async createClassSubjectMapping(
    scope: DataScope,
    input: CreateClassSubjectMappingInput,
  ) {
    const schoolId = atSchoolLevel(scope).schoolId;
    if (!schoolId) {
      throw new Error(
        "A school is required to map a subject onto a class. The caller's scope must resolve to a school node.",
      );
    }
    const organizationId = scope.organizationId;

    return db.transaction(async (tx) => {
      // Re-read every parent through the caller's scope inside the transaction.
      const [year] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(
            eq(academicYears.id, input.academicYearId),
            eq(academicYears.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), YEAR_SCOPE_COLUMNS),
          ),
        );
      if (!year) {
        throw new Error(
          "Academic year not found in this school. A mapping cannot reference another school's year.",
        );
      }

      const [cls] = await tx
        .select({ id: classes.id, isActive: classes.isActive })
        .from(classes)
        .where(
          and(
            eq(classes.id, input.classId),
            eq(classes.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), CLASS_SCOPE_COLUMNS),
          ),
        )
        .for("share");
      if (!cls) {
        throw new Error(
          "Class not found in this school. A mapping cannot reference another school's class.",
        );
      }
      if (!cls.isActive) {
        throw new ServiceRefusal(
          "CONFLICT",
          "This class is retired. Bring the class back before adding subjects to it.",
        );
      }

      const [subject] = await tx
        .select({ id: subjects.id, name: subjects.name, isActive: subjects.isActive })
        .from(subjects)
        .where(
          and(
            eq(subjects.id, input.subjectId),
            eq(subjects.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), SUBJECT_SCOPE_COLUMNS),
          ),
        )
        // Shared lock: retiring the subject (which locks it for update) waits
        // for this row, then counts it.
        .for("share");
      if (!subject) {
        throw new Error(
          "Subject not found in this school. A mapping cannot reference another school's subject.",
        );
      }
      if (!subject.isActive) {
        throw new ServiceRefusal(
          "CONFLICT",
          `${subject.name} is retired. Bring the subject back before adding it to a class.`,
        );
      }

      const [type] = await tx
        .select({ id: subjectTypes.id })
        .from(subjectTypes)
        .where(
          and(
            eq(subjectTypes.id, input.subjectTypeId),
            eq(subjectTypes.schoolId, schoolId),
            eq(subjectTypes.isActive, true),
          ),
        );
      if (!type) {
        throw new ServiceRefusal(
          "BAD_REQUEST",
          "That subject type isn't available in this school.",
        );
      }

      const [mapping] = await tx
        .insert(classSubjectMappings)
        .values({ ...input, organizationId, schoolId })
        .returning();
      if (!mapping) {
        throw new Error("Failed to create class-subject mapping.");
      }
      return mapping;
    });
  }

  /** Many subjects onto classes at once. Says which could not be added. */
  async createClassSubjectMappings(scope: DataScope, inputs: CreateClassSubjectMappingInput[]) {
    const { organizationId, schoolId } = atSchoolLevel(scope);
    if (!schoolId) {
      throw new Error("A school is required to map a subject onto a class. The caller's scope must resolve to a school node.");
    }
    return togetherOrOne(
      inputs,
      100,
      (group) =>
        db.transaction(async (tx) => {
          const ids = (key: "academicYearId" | "classId" | "subjectId" | "subjectTypeId") => [...new Set(group.map((g) => g[key]))];
          const own = <C extends typeof classes | typeof subjects | typeof academicYears | typeof subjectTypes>(t: C) =>
            and(eq(t.organizationId, organizationId), eq(t.schoolId, schoolId));
          // The same checks as one mapping, asked of the whole group. Anything
          // missing or retired is refused here and worded by the single save.
          const [years, classRows, subjectRows, typeRows] = await Promise.all([
            tx.select({ id: academicYears.id }).from(academicYears).where(and(own(academicYears), inArray(academicYears.id, ids("academicYearId")))),
            tx
              .select({ id: classes.id })
              .from(classes)
              .where(and(own(classes), eq(classes.isActive, true), inArray(classes.id, ids("classId"))))
              .orderBy(asc(classes.id))
              .for("share"),
            tx
              .select({ id: subjects.id })
              .from(subjects)
              .where(and(own(subjects), eq(subjects.isActive, true), inArray(subjects.id, ids("subjectId"))))
              .orderBy(asc(subjects.id))
              .for("share"),
            tx
              .select({ id: subjectTypes.id })
              .from(subjectTypes)
              .where(and(own(subjectTypes), eq(subjectTypes.isActive, true), inArray(subjectTypes.id, ids("subjectTypeId")))),
          ]);
          const all =
            years.length === ids("academicYearId").length &&
            classRows.length === ids("classId").length &&
            subjectRows.length === ids("subjectId").length &&
            typeRows.length === ids("subjectTypeId").length;
          if (!all) throw new Error("Not all of these can be added together.");
          await tx.insert(classSubjectMappings).values(group.map((g) => ({ ...g, organizationId, schoolId })));
        }),
      (input) => this.createClassSubjectMapping(scope, input),
    );
  }

  /** Puts a class's subjects in the order given: 1, 2, 3. The list must be the class's whole list. */
  async orderClassSubjects(scope: DataScope, input: { academicYearId: string; classId: string; mappingIds: string[] }) {
    return db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(classSubjectMappings)
        .where(
          and(
            eq(classSubjectMappings.academicYearId, input.academicYearId),
            eq(classSubjectMappings.classId, input.classId),
            scopeWhere(atSchoolLevel(scope), MAPPING_SCOPE_COLUMNS),
          ),
        )
        .orderBy(asc(classSubjectMappings.id))
        .for("update");
      const wanted = new Map(input.mappingIds.map((id, i) => [id, i + 1]));
      if (rows.length !== input.mappingIds.length || rows.some((r) => !wanted.has(r.id))) {
        throw new ServiceRefusal("CONFLICT", "This class's subjects changed after you opened them. Look again, then move it.");
      }
      const moved = await Promise.all(
        rows
          .filter((r) => r.sequenceNumber !== wanted.get(r.id))
          .map((r) =>
            tx.update(classSubjectMappings).set({ sequenceNumber: wanted.get(r.id)! }).where(eq(classSubjectMappings.id, r.id)).returning(),
          ),
      );
      return moved.flat();
    });
  }

  /** The open mappings for a class in a year, ordered for the report card. */
  async listClassSubjectMappings(
    scopes: DataScope[],
    academicYearId: string,
    classId: string,
  ) {
    return db
      .select()
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.academicYearId, academicYearId),
          eq(classSubjectMappings.classId, classId),
          scopeWhere(scopes.map(atSchoolLevel), MAPPING_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(classSubjectMappings.sequenceNumber));
  }

  /**
   * Every mapping of a year, every class at once (web Subjects grid). The
   * same rows as `listClassSubjectMappings` without the one-class filter.
   */
  async listYearSubjectMappings(scopes: DataScope[], academicYearId: string) {
    return db
      .select()
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.academicYearId, academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), MAPPING_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(classSubjectMappings.sequenceNumber));
  }

  /**
   * Which classes take which subjects in a year, for screens that need the
   * whole picture: mappings are otherwise listed one class at a time.
   */
  async listSubjectCoverage(scopes: DataScope[], academicYearId: string) {
    return db
      .select({
        subjectId: classSubjectMappings.subjectId,
        classId: classSubjectMappings.classId,
      })
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.academicYearId, academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), MAPPING_SCOPE_COLUMNS),
        ),
      );
  }

  async getClassSubjectMappingById(scope: DataScope, mappingId: string) {
    const [mapping] = await db
      .select()
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.id, mappingId),
          scopeWhere(atSchoolLevel(scope), MAPPING_SCOPE_COLUMNS),
        ),
      );
    return mapping ?? null;
  }

  /** `isElective`/`sequenceNumber` are patchable; the (year, class, subject) triple is not (contract). */
  async updateClassSubjectMapping(
    scope: DataScope,
    mappingId: string,
    input: UpdateClassSubjectMappingInput,
  ) {
    if (input.subjectTypeId) {
      // Ownership only: a row may keep a type that has since been retired.
      const [type] = await db
        .select({ id: subjectTypes.id })
        .from(subjectTypes)
        .where(
          and(
            eq(subjectTypes.id, input.subjectTypeId),
            scopeWhere(atSchoolLevel(scope), {
              organizationId: subjectTypes.organizationId,
              schoolId: subjectTypes.schoolId,
            }),
          ),
        );
      if (!type) {
        throw new ServiceRefusal(
          "BAD_REQUEST",
          "That subject type isn't available in this school.",
        );
      }
    }

    return db.transaction(async (tx) => {
      const where = and(eq(classSubjectMappings.id, mappingId), scopeWhere(atSchoolLevel(scope), MAPPING_SCOPE_COLUMNS));
      const [before] = await tx.select({ isElective: classSubjectMappings.isElective }).from(classSubjectMappings).where(where).for("update");
      const [mapping] = await tx.update(classSubjectMappings).set(input).where(where).returning();
      if (!mapping || !before || input.isElective === undefined || input.isElective === before.isElective) return mapping ?? null;
      // ADR-079: who takes a subject is the class list plus exceptions. Turning a
      // subject optional keeps everyone who was taking it (a tick each), so
      // nobody silently drops out of its marks sheet, and keeps the excused
      // ones out (no tick). Turning it compulsory retires the ticks.
      const tenant = { organizationId: mapping.organizationId, schoolId: mapping.schoolId };
      const excused = mapping.isElective
        ? await tx
            .select({ studentId: studentSubjectExceptions.studentId })
            .from(studentSubjectExceptions)
            .where(and(eq(studentSubjectExceptions.mappingId, mapping.id), eq(studentSubjectExceptions.isActive, true), eq(studentSubjectExceptions.takes, false)))
        : [];
      await tx
        .update(studentSubjectExceptions)
        .set({ isActive: false })
        .where(and(eq(studentSubjectExceptions.mappingId, mapping.id), eq(studentSubjectExceptions.isActive, true)));
      if (mapping.isElective) {
        const out = new Set(excused.map((e) => e.studentId));
        const enrolled = (
          await tx
            .select({ studentId: studentEnrollments.studentId })
            .from(studentEnrollments)
            .where(and(eq(studentEnrollments.schoolId, mapping.schoolId), eq(studentEnrollments.classId, mapping.classId), eq(studentEnrollments.academicYearId, mapping.academicYearId), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])))
        ).filter((e) => !out.has(e.studentId));
        if (enrolled.length) {
          await tx.insert(studentSubjectExceptions).values(enrolled.map((e) => ({ ...tenant, academicYearId: mapping.academicYearId, studentId: e.studentId, mappingId: mapping.id, takes: true })));
          await tx.insert(studentSubjectExceptionEvents).values(enrolled.map((e) => ({ ...tenant, studentId: e.studentId, mappingId: mapping.id, takes: true, action: "set" as const })));
        }
      }
      return mapping;
    });
  }

  /**
   * END a mapping: remove the class's (year, subject) pair. The old stance —
   * "no DELETE, ever" — is superseded (ADR-033): a wrongly mapped subject in
   * the UI's pickers is worse than an honest removal, and the mapping is
   * template data, not the ledger. TWO guards matter: term-grade entries
   * hang off the mapping (they FK it directly), and exam papers hang off
   * the SUBJECT — ending the mapping while papers exist leaves entered
   * marks no pipeline can publish or compute (M2). Both refuse with the
   * reason; that data is the record, not the template.
   *
   * Only THIS class's papers in THIS session count: Maths papers of another
   * class, or of last session, say nothing about this list. Once nothing real
   * hangs off the mapping, its setup rows go with it in the same transaction:
   * who was picked or excused (and that log), its parts, and its combined-
   * subject settings. Those reference the mapping with no ON DELETE, so
   * leaving them would fail the delete on a foreign key.
   */
  async endClassSubjectMapping(scope: DataScope, mappingId: string, actorUserId: string | null = null) {
    const result = await db.transaction(async (tx) => {
      // The timetable's lock first: a publish going on now must finish before
      // its periods are counted.
      if (scope.schoolId) await lockTimetables(tx, { organizationId: scope.organizationId, schoolId: scope.schoolId });
      const [mapping] = await tx
        .select({
          id: classSubjectMappings.id,
          subjectId: classSubjectMappings.subjectId,
          schoolId: classSubjectMappings.schoolId,
          classId: classSubjectMappings.classId,
          academicYearId: classSubjectMappings.academicYearId,
        })
        .from(classSubjectMappings)
        .where(
          and(
            eq(classSubjectMappings.id, mappingId),
            scopeWhere(atSchoolLevel(scope), MAPPING_SCOPE_COLUMNS),
          ),
        )
        .for("update");
      if (!mapping) return null;
      const [subject] = await tx
        .select({ name: subjects.name })
        .from(subjects)
        .where(eq(subjects.id, mapping.subjectId));
      const subjectName = subject?.name ?? "This subject";

      // Papers of this class and session (marks only ever sit on papers).
      const [paper] = await tx
        .select({ id: examSubjectSchedules.id })
        .from(examSubjectSchedules)
        .innerJoin(exams, eq(exams.id, examSubjectSchedules.examId))
        .where(
          and(
            eq(examSubjectSchedules.schoolId, mapping.schoolId),
            eq(examSubjectSchedules.subjectId, mapping.subjectId),
            eq(examSubjectSchedules.classId, mapping.classId),
            eq(exams.academicYearId, mapping.academicYearId),
          ),
        )
        .limit(1);
      if (paper) {
        throw new ServiceRefusal(
          "CONFLICT",
          `${subjectName} has exam papers for this class this session, so it can't be taken off the list. Remove those papers first; if marks are already entered, keep the subject.`,
        );
      }

      // Marks added or taken away on a result (sports, moderation) are
      // results too.
      const [adjusted] = await tx
        .select({ id: resultAdjustments.id })
        .from(resultAdjustments)
        .innerJoin(
          studentEnrollments,
          and(
            eq(studentEnrollments.studentId, resultAdjustments.studentId),
            eq(studentEnrollments.academicYearId, mapping.academicYearId),
            eq(studentEnrollments.classId, mapping.classId),
          ),
        )
        .where(
          and(
            eq(resultAdjustments.schoolId, mapping.schoolId),
            eq(resultAdjustments.subjectId, mapping.subjectId),
            eq(resultAdjustments.academicYearId, mapping.academicYearId),
            eq(resultAdjustments.isActive, true),
          ),
        )
        .limit(1);
      if (adjusted) {
        throw new ServiceRefusal(
          "CONFLICT",
          `${subjectName} has marks added to results for this class this session, so it can't be taken off the list. Remove those changes first.`,
        );
      }

      // A part a paper uses means marks may hang off it.
      const parts = await tx
        .select({ id: subjectParts.id })
        .from(subjectParts)
        .where(eq(subjectParts.mappingId, mapping.id));
      if (parts.length > 0) {
        const [usedPart] = await tx
          .select({ id: examComponents.id })
          .from(examComponents)
          .where(inArray(examComponents.partId, parts.map((p) => p.id)))
          .limit(1);
        if (usedPart) {
          throw new ServiceRefusal(
            "CONFLICT",
            `${subjectName} has parts used by exam papers, so it can't be taken off the list. Remove those papers first.`,
          );
        }
      }

      await assertNoPeriods(tx, { organizationId: scope.organizationId, schoolId: mapping.schoolId }, mapping);

      // Setup only from here: who takes it, its parts, combined settings.
      await tx
        .delete(studentSubjectExceptions)
        .where(eq(studentSubjectExceptions.mappingId, mapping.id));
      await tx
        .delete(studentSubjectExceptionEvents)
        .where(eq(studentSubjectExceptionEvents.mappingId, mapping.id));
      // Members of a combined subject being removed go back to normal subjects.
      await tx
        .update(classSubjectResultSettings)
        .set({ combinedIntoMappingId: null })
        .where(eq(classSubjectResultSettings.combinedIntoMappingId, mapping.id));
      await tx
        .delete(classSubjectResultSettings)
        .where(eq(classSubjectResultSettings.mappingId, mapping.id));
      if (parts.length > 0) {
        await tx.delete(subjectParts).where(eq(subjectParts.mappingId, mapping.id));
      }

      // Nobody teaches a subject the class no longer has: its teachers' seats
      // end today, and with them the access those seats gave.
      const ended = await tx
        .update(sectionTeacherAssignments)
        .set({ effectiveTo: todayUtc() })
        .where(
          and(
            eq(sectionTeacherAssignments.schoolId, mapping.schoolId),
            eq(sectionTeacherAssignments.academicYearId, mapping.academicYearId),
            eq(sectionTeacherAssignments.subjectId, mapping.subjectId),
            inArray(
              sectionTeacherAssignments.sectionId,
              tx.select({ id: sections.id }).from(sections).where(and(eq(sections.classId, mapping.classId), eq(sections.academicYearId, mapping.academicYearId))),
            ),
            assignmentIsCurrent(),
          ),
        )
        .returning({ staffId: sectionTeacherAssignments.staffId, sectionId: sectionTeacherAssignments.sectionId });

      const [removed] = await tx
        .delete(classSubjectMappings)
        .where(eq(classSubjectMappings.id, mappingId))
        .returning();
      return { removed: removed ?? null, ended };
    });
    if (!result) return null;
    if (result.ended.length > 0) {
      const people = await db
        .select({ id: staffTable.id, userId: staffTable.userId })
        .from(staffTable)
        .where(inArray(staffTable.id, [...new Set(result.ended.map((e) => e.staffId))]));
      const userOf = new Map(people.map((p) => [p.id, p.userId]));
      await assignmentAccessService.syncSections(
        scope.organizationId,
        result.ended.flatMap((e) => {
          const userId = userOf.get(e.staffId);
          return userId ? [{ userId, sectionId: e.sectionId }] : [];
        }),
        actorUserId,
      );
    }
    return result.removed;
  }

  /**
   * The owning branch of a mapping (B6 adapter) — its schoolId column.
   * Removal now exists as `endClassSubjectMapping` (ADR-033 superseded the
   * old "no DELETE" stance) — guarded, never a tombstone flip.
   */
  async getClassSubjectMappingOwnerId(
    organizationId: string,
    mappingId: string,
  ): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: classSubjectMappings.schoolId })
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.id, mappingId),
          eq(classSubjectMappings.organizationId, organizationId),
        ),
      );
    return row?.schoolId ?? null;
  }

// -------------------------------------------------------------------------
  // Section-teacher assignments
  // -------------------------------------------------------------------------

  /**
   * Assigns a teacher to a section — the delivery-layer insert. Verifies the
   * section (and, for a subject_teacher, the subject) belongs to the caller's
   * school inside the transaction, like `createClassSubjectMapping`. The
   * subject/role pairing is the database's CHECK, not re-checked here.
   */
  async createSectionTeacherAssignment(
    scope: DataScope,
    input: CreateSectionTeacherAssignmentInput,
    actorUserId: string | null = null,
  ) {
    const row = await db.transaction((tx) =>
      this.insertAssignment(tx, scope, input, actorUserId),
    );
    // ADR-068: assigning is the access. After commit, so a rollback never
    // leaves a grant behind.
    await this.syncAccess(scope.organizationId, row.staffId, row.sectionId, actorUserId);
    return row;
  }

  /**
   * Hands many seats to teachers at once: when somebody leaves, or a class is
   * staffed. Subject seats go together, a class teacher's one by one
   * before them (in one group they would split it every time). Says which
   * seats could not be given.
   */
  async createSectionTeacherAssignments(
    scope: DataScope,
    input: {
      academicYearId: string;
      seats: { sectionId: string; staffId: string; role: CreateSectionTeacherAssignmentInput["role"]; subjectId?: string | null }[];
    },
    actorUserId: string | null,
  ) {
    const { organizationId, schoolId } = atSchoolLevel(scope);
    if (!schoolId) {
      throw new Error("A school is required to assign a teacher. The caller's scope must resolve to a school node.");
    }
    const { academicYearId } = input;
    type Seat = (typeof input.seats)[number];
    const one = (seat: Seat) =>
      this.createSectionTeacherAssignment(scope, { ...seat, academicYearId } as CreateSectionTeacherAssignmentInput, actorUserId);
    const placed = input.seats.map((seat, index) => ({ ...seat, index }));
    const subjectSeats = placed.flatMap((x) => (x.role === "subject_teacher" && x.subjectId ? [{ ...x, subjectId: x.subjectId }] : []));
    const others = placed.filter((x) => x.role !== "subject_teacher" || !x.subjectId);
    const seatOf = ({ sectionId, staffId, role, subjectId }: Seat): Seat => ({ sectionId, staffId, role, subjectId });
    const alone = await togetherOrOne(others, 1, async () => undefined, (x) => one(seatOf(x)));
    const grouped = await togetherOrOne(
      subjectSeats,
      100,
      async (group) => {
        const seats = group.map(({ sectionId, subjectId, staffId }) => ({ sectionId, subjectId, staffId }));
        await db.transaction(async (tx) => {
          const made = await this.insertSubjectTeachers(tx, { organizationId, schoolId }, academicYearId, seats, actorUserId, randomUUID());
          if (made.length !== seats.length) throw new Error("Somebody already has one of these seats.");
        });
        const people = await db
          .select({ id: staffTable.id, userId: staffTable.userId })
          .from(staffTable)
          .where(inArray(staffTable.id, [...new Set(seats.map((x) => x.staffId))]));
        const userOf = new Map(people.map((p) => [p.id, p.userId]));
        await assignmentAccessService.syncSections(
          organizationId,
          seats.flatMap((x) => {
            const userId = userOf.get(x.staffId);
            return userId ? [{ userId, sectionId: x.sectionId }] : [];
          }),
          actorUserId,
        );
      },
      (x) => one(seatOf(x)),
    );
    return [
      ...alone.map((f) => ({ ...f, index: others[f.index]!.index })),
      ...grouped.map((f) => ({ ...f, index: subjectSeats[f.index]!.index })),
    ].sort((a, b) => a.index - b.index);
  }

  /** Brings the staff member's grants on this section in line (ADR-068). */
  private async syncAccess(
    organizationId: string,
    staffId: string,
    sectionId: string,
    actorUserId: string | null,
  ) {
    const [person] = await db
      .select({ userId: staffTable.userId })
      .from(staffTable)
      .where(eq(staffTable.id, staffId));
    if (person?.userId) {
      await assignmentAccessService.syncSection(
        organizationId,
        person.userId,
        sectionId,
        actorUserId,
      );
    }
  }

  /**
   * The transactional core both callers share. Takes the OPEN transaction
   * rather than opening its own: a nested `db.transaction` on postgres.js is
   * an INDEPENDENT transaction on another connection, so if `endAssignment`
   * inserted its successor that way, the successor could commit while the
   * close rolls back — two open rows for one seat, and "atomically" a lie.
   */
  private async insertAssignment(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    scope: DataScope,
    input: CreateSectionTeacherAssignmentInput,
    actorUserId: string | null,
  ) {
    const schoolId = atSchoolLevel(scope).schoolId;
    if (!schoolId) {
      throw new Error(
        "A school is required to assign a teacher. The caller's scope must resolve to a school node.",
      );
    }

    // ADR-068: the teacher is a current staff record of this organisation.
    const [person] = await tx
      .select({ id: staffTable.id, status: staffTable.status, userId: staffTable.userId })
      .from(staffTable)
      .where(
        and(
          eq(staffTable.id, input.staffId),
          eq(staffTable.organizationId, scope.organizationId),
        ),
      );
    if (!person) {
      throw new ServiceRefusal("NOT_FOUND", "Staff member not found.");
    }
    if (person.status !== "active") {
      throw new ServiceRefusal("BAD_REQUEST", NOT_CURRENT);
    }
    if (input.role === "class_teacher") {
      const [school] = await tx
        .select({ on: schools.classTeachersEnabled })
        .from(schools)
        .where(eq(schools.id, schoolId));
      if (!school?.on) {
        throw new ServiceRefusal(
          "BAD_REQUEST",
          "This school doesn't use class teachers. Turn them on in Teaching settings first.",
        );
      }
    }
    if (input.effectiveTo && input.effectiveTo <= todayUtc()) {
      throw new ServiceRefusal("BAD_REQUEST", "A substitute's last day can't be in the past.");
    }
    const organizationId = scope.organizationId;

    const [section] = await tx
      .select({
        id: sections.id,
        academicYearId: sections.academicYearId,
        classId: sections.classId,
        status: sections.status,
        name: sections.name,
      })
      .from(sections)
      .where(
        and(
          eq(sections.id, input.sectionId),
          eq(sections.schoolId, schoolId),
          scopeWhere(atSchoolLevel(scope), SECTION_SCOPE_COLUMNS),
        ),
      )
      .for("share");
    if (!section) {
      throw new Error(
        "Section not found in this school. A teacher cannot be assigned to another school's section.",
      );
    }
    if (section.status !== "active") {
      throw new ServiceRefusal("CONFLICT", SECTION_RETIRED);
    }

    // The year denormalised alongside the section's own — verify the input
    // does not disagree with the section it points at.
    if (input.academicYearId && input.academicYearId !== section.academicYearId) {
      throw new Error(
        "Academic year does not match the section's year. An assignment's year must equal its section's.",
      );
    }

    let subjectName: string | null = null;
    if (input.subjectId) {
      const [subject] = await tx
        .select({ id: subjects.id, name: subjects.name })
        .from(subjects)
        .where(
          and(
            eq(subjects.id, input.subjectId),
            eq(subjects.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), SUBJECT_SCOPE_COLUMNS),
          ),
        );
      if (!subject) {
        throw new Error(
          "Subject not found in this school. A subject_teacher cannot be assigned another school's subject.",
        );
      }
      // A subject teacher teaches a subject the class actually has this
      // session; otherwise the seat appears on no marks sheet.
      const [onList] = await tx
        .select({ id: classSubjectMappings.id })
        .from(classSubjectMappings)
        .where(
          and(
            eq(classSubjectMappings.schoolId, schoolId),
            eq(classSubjectMappings.academicYearId, section.academicYearId),
            eq(classSubjectMappings.classId, section.classId),
            eq(classSubjectMappings.subjectId, input.subjectId),
          ),
        )
        // Taking the subject off the class waits, then ends this seat too.
        .for("share");
      if (!onList) {
        throw new ServiceRefusal("BAD_REQUEST", notOnList(subject.name));
      }
      subjectName = subject.name;
    }

    const [assignment] = await tx
      .insert(sectionTeacherAssignments)
      .values({ ...input, organizationId, schoolId, createdBy: actorUserId })
      .returning();
    if (!assignment) {
      throw new Error("Failed to create section-teacher assignment.");
    }
    // The teacher hears it, unless they gave the class to themselves.
    if (person.userId && person.userId !== actorUserId) {
      const [klass] = await tx.select({ name: classes.name }).from(classes).where(eq(classes.id, section.classId));
      await notificationService.emit(tx, {
        kind: "staff.teaching",
        organizationId,
        schoolId,
        recipientUserId: person.userId,
        sourceId: assignment.id,
        params: {
          role: assignment.role,
          section: [klass?.name, section.name].filter(Boolean).join(" "),
          subject: subjectName,
        },
        dedupeKey: `staff.teaching:${assignment.id}`,
      });
    }
    return assignment;
  }

  /**
   * Subject teachers for many seats at once, for publishing a timetable
   * (ADR-104). The same rules as `insertAssignment`, asked of the whole set, so
   * 300 seats are a handful of statements. A seat someone else filled a moment
   * ago is left as it is. The caller syncs access after its commit.
   */
  async insertSubjectTeachers(
    tx: Tx,
    branch: Branch,
    academicYearId: string,
    seats: readonly { sectionId: string; subjectId: string; staffId: string }[],
    actorUserId: string | null,
    /** Names this batch, so a teacher hears of it once. */
    batchKey: string,
  ) {
    if (seats.length === 0) return [];
    const ids = (key: "sectionId" | "subjectId" | "staffId") => [...new Set(seats.map((s) => s[key]))];
    const people = await tx
      .select({ id: staffTable.id, status: staffTable.status, userId: staffTable.userId })
      .from(staffTable)
      .where(
        and(
          eq(staffTable.organizationId, branch.organizationId),
          eq(staffTable.schoolId, branch.schoolId),
          inArray(staffTable.id, ids("staffId")),
        ),
      );
    const personOf = new Map(people.map((p) => [p.id, p]));
    const sectionRows = await tx
      .select({ id: sections.id, name: sections.name, status: sections.status, classId: sections.classId })
      .from(sections)
      .where(
        and(
          eq(sections.organizationId, branch.organizationId),
          eq(sections.schoolId, branch.schoolId),
          eq(sections.academicYearId, academicYearId),
          inArray(sections.id, ids("sectionId")),
        ),
      )
      .orderBy(asc(sections.id))
      .for("share");
    const classNames = new Map(
      (
        await tx
          .select({ id: classes.id, name: classes.name })
          .from(classes)
          .where(and(eq(classes.schoolId, branch.schoolId), inArray(classes.id, [...new Set(sectionRows.map((s) => s.classId))])))
      ).map((c) => [c.id, c.name]),
    );
    const sectionOf = new Map(sectionRows.map((s) => [s.id, s]));
    const subjectNames = new Map(
      (
        await tx
          .select({ id: subjects.id, name: subjects.name })
          .from(subjects)
          .where(
            and(
              eq(subjects.organizationId, branch.organizationId),
              eq(subjects.schoolId, branch.schoolId),
              inArray(subjects.id, ids("subjectId")),
            ),
          )
      ).map((s) => [s.id, s.name]),
    );
    const onList = new Set(
      (
        await tx
          .select({ classId: classSubjectMappings.classId, subjectId: classSubjectMappings.subjectId })
          .from(classSubjectMappings)
          .where(
            and(
              eq(classSubjectMappings.organizationId, branch.organizationId),
              eq(classSubjectMappings.schoolId, branch.schoolId),
              eq(classSubjectMappings.academicYearId, academicYearId),
              inArray(classSubjectMappings.subjectId, ids("subjectId")),
            ),
          )
          .for("share")
      ).map((m) => `${m.classId}|${m.subjectId}`),
    );
    for (const seat of seats) {
      const section = sectionOf.get(seat.sectionId);
      const subjectName = subjectNames.get(seat.subjectId);
      if (personOf.get(seat.staffId)?.status !== "active") throw new ServiceRefusal("BAD_REQUEST", NOT_CURRENT);
      if (!section || !subjectName) throw new ServiceRefusal("NOT_FOUND", "That class or subject isn't in this branch.");
      if (section.status !== "active") throw new ServiceRefusal("CONFLICT", SECTION_RETIRED);
      if (!onList.has(`${section.classId}|${seat.subjectId}`)) throw new ServiceRefusal("BAD_REQUEST", notOnList(subjectName));
    }

    const made: (typeof sectionTeacherAssignments.$inferSelect)[] = [];
    for (const part of chunks(seats)) {
      made.push(
        ...(await tx
          .insert(sectionTeacherAssignments)
          .values(
            part.map(({ sectionId, subjectId, staffId }) => ({
              ...branch,
              academicYearId,
              sectionId,
              subjectId,
              staffId,
              role: "subject_teacher" as const,
              createdBy: actorUserId,
            })),
          )
          .onConflictDoNothing()
          .returning()),
      );
    }

    // One message a teacher, however many classes: nobody's phone should buzz twelve times.
    const byStaff = new Map<string, typeof made>();
    for (const row of made) byStaff.set(row.staffId, [...(byStaff.get(row.staffId) ?? []), row]);
    await notificationService.emitMany(
      tx,
      [...byStaff].flatMap(([staffId, rows]) => {
        const userId = personOf.get(staffId)?.userId;
        if (!userId || userId === actorUserId) return [];
        const label = (row: (typeof made)[number]) => {
          const section = sectionOf.get(row.sectionId)!;
          return [classNames.get(section.classId), section.name].filter(Boolean).join(" ");
        };
        return [
          {
            kind: "staff.teaching" as const,
            ...branch,
            recipientUserId: userId,
            sourceId: rows[0]!.id,
            params: {
              role: "subject_teacher",
              section: shortList(rows.map(label)),
              subject: shortList(rows.map((r) => subjectNames.get(r.subjectId!)!)),
            },
            dedupeKey: `staff.teaching:${batchKey}:${staffId}`,
          },
        ];
      }),
    );
    return made;
  }

  /** The open assignments for a section — "who teaches here now". */
  async listSectionTeacherAssignments(scopes: DataScope[], sectionId: string) {
    const rows = await db
      .select({
        row: sectionTeacherAssignments,
        firstName: staffTable.firstName,
        lastName: staffTable.lastName,
        userId: staffTable.userId,
      })
      .from(sectionTeacherAssignments)
      .innerJoin(staffTable, eq(sectionTeacherAssignments.staffId, staffTable.id))
      .where(
        and(
          eq(sectionTeacherAssignments.sectionId, sectionId),
          scopeWhere(scopes.map(atSchoolLevel), ASSIGNMENT_SCOPE_COLUMNS),
          assignmentIsCurrent(),
        ),
      )
      .orderBy(asc(sectionTeacherAssignments.createdAt));
    return rows.map(({ row, firstName, lastName, userId }) => ({
      ...row,
      teacherName: `${firstName} ${lastName}`.trim(),
      userId,
    }));
  }

  /**
   * The staffing picker's data (S2's curriculum straggler): the branch's
   * active staff WITH a login, as (userId, name) pairs — the assignment
   * row keys on the user id, so the picker must offer exactly those.
   * Scope-filtered like every other read (hard rule 1); a section teacher
   * does not receive the branch directory, only a school-scoped caller
   * does.
   */
  async listTeacherDirectory(scopes: DataScope[]) {
    // ADR-068: every current staff member of the branch, login or not (the
    // office assigns before people join), with whether they teach and how
    // much they already hold, so pickers can spread the work.
    const people = await db
      .select({
        staffId: staffTable.id,
        userId: staffTable.userId,
        firstName: staffTable.firstName,
        lastName: staffTable.lastName,
        designation: staffTable.designation,
        teachesClasses: staffTable.teachesClasses,
      })
      .from(staffTable)
      .where(
        and(
          eq(staffTable.status, "active"),
          scopeWhere(scopes.map(atSchoolLevel), {
            organizationId: staffTable.organizationId,
            schoolId: staffTable.schoolId,
          }),
        ),
      )
      .orderBy(asc(staffTable.firstName), asc(staffTable.lastName));
    const loads = await db
      .select({
        staffId: sectionTeacherAssignments.staffId,
        slots: sql<number>`count(*)::int`,
        sections: sql<number>`count(distinct ${sectionTeacherAssignments.sectionId})::int`,
      })
      .from(sectionTeacherAssignments)
      // The running session only: last session's rows that were never
      // ended must not count as load (they are not on any screen).
      .innerJoin(
        academicYears,
        and(
          eq(academicYears.id, sectionTeacherAssignments.academicYearId),
          eq(academicYears.isCurrent, true),
        ),
      )
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), ASSIGNMENT_SCOPE_COLUMNS),
          assignmentIsCurrent(),
        ),
      )
      .groupBy(sectionTeacherAssignments.staffId);
    const byStaff = new Map(loads.map((row) => [row.staffId, row]));
    return people.map((person) => ({
      staffId: person.staffId,
      userId: person.userId,
      name: `${person.firstName} ${person.lastName}`.trim(),
      designation: person.designation,
      teachesClasses: person.teachesClasses,
      slots: byStaff.get(person.staffId)?.slots ?? 0,
      sections: byStaff.get(person.staffId)?.sections ?? 0,
    }));
  }

  /**
   * What each of these staff teaches this session, for the staff list:
   * the section they are class teacher of, and each subject with its
   * sections, in class order. Last session's never-ended rows don't count.
   */
  async teachingByStaff(scopes: DataScope[], staffIds: string[]) {
    type Section = { className: string; sectionName: string };
    type Summary = { classTeacherOf: Section | null; subjects: { subjectName: string; sections: Section[] }[] };
    const out = new Map<string, Summary>();
    if (staffIds.length === 0) return out;
    const rows = await db
      .select({
        staffId: sectionTeacherAssignments.staffId,
        role: sectionTeacherAssignments.role,
        className: classes.name,
        sectionName: sections.name,
        subjectName: subjects.name,
      })
      .from(sectionTeacherAssignments)
      .innerJoin(
        academicYears,
        and(
          eq(academicYears.id, sectionTeacherAssignments.academicYearId),
          eq(academicYears.isCurrent, true),
        ),
      )
      .innerJoin(sections, eq(sectionTeacherAssignments.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .leftJoin(subjects, eq(sectionTeacherAssignments.subjectId, subjects.id))
      .where(
        and(
          inArray(sectionTeacherAssignments.staffId, staffIds),
          scopeWhere(scopes.map(atSchoolLevel), ASSIGNMENT_SCOPE_COLUMNS),
          assignmentIsCurrent(),
        ),
      )
      .orderBy(asc(subjects.name), asc(classes.numericOrder), asc(sections.name));
    for (const row of rows) {
      const summary = out.get(row.staffId) ?? { classTeacherOf: null, subjects: [] };
      out.set(row.staffId, summary);
      const section = { className: row.className, sectionName: row.sectionName };
      if (row.role === "class_teacher") {
        summary.classTeacherOf ??= section;
      } else if (row.subjectName) {
        const subject = summary.subjects.find((s) => s.subjectName === row.subjectName);
        if (subject) subject.sections.push(section);
        else summary.subjects.push({ subjectName: row.subjectName, sections: [section] });
      }
    }
    return out;
  }

  async getSectionTeacherAssignmentById(scope: DataScope, assignmentId: string) {
    const [assignment] = await db
      .select()
      .from(sectionTeacherAssignments)
      .where(
        and(
          eq(sectionTeacherAssignments.id, assignmentId),
          scopeWhere(atSchoolLevel(scope), ASSIGNMENT_SCOPE_COLUMNS),
        ),
      );
    return assignment ?? null;
  }

/**
   * The one sanctioned UPDATE — append-on-change. Closes the currently-OPEN
   * assignment (`effectiveTo` = today) and, if a successor is supplied, inserts
   * it. Both happen atomically so the section is never left unmanned mid-swap.
   */
  async endAssignment(
    scope: DataScope,
    assignmentId: string,
    successor?: {
      sectionId: string;
      academicYearId: string;
      staffId: string;
      role: "class_teacher" | "subject_teacher";
      subjectId?: string | null;
      effectiveTo?: string | null;
    },
    actorUserId: string | null = null,
  ) {
    const schoolId = atSchoolLevel(scope).schoolId;
    if (!schoolId) {
      throw new Error("A school is required to end an assignment.");
    }
    const organizationId = scope.organizationId;

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(sectionTeacherAssignments)
        .where(
          and(
            eq(sectionTeacherAssignments.id, assignmentId),
            eq(sectionTeacherAssignments.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), ASSIGNMENT_SCOPE_COLUMNS),
          ),
        );
      if (!existing) {
        throw new Error("Assignment not found in this school.");
      }
      // The timetable's lock before the assignment's, as publishing takes them.
      const branch = { organizationId, schoolId };
      const draft = existing.subjectId
        ? (await lockTimetables(tx, branch)).find((t) => t.academicYearId === existing.academicYearId)
        : undefined;

      // UTC date — the same clock as effective_from's CURRENT_DATE default,
      // so a row's open and close agree on what "today" is.
      const closed = await tx
        .update(sectionTeacherAssignments)
        .set({ effectiveTo: todayUtc() })
        .where(
          and(
            eq(sectionTeacherAssignments.id, assignmentId),
            assignmentIsCurrent(),
          ),
        )
        .returning();
      if (!closed[0]) {
        throw new Error("Assignment is not currently open; nothing to end.");
      }

      let created: (typeof sectionTeacherAssignments.$inferSelect) | undefined;
      if (successor) {
        // Same transaction, same connection — see insertAssignment's comment.
        created = await this.insertAssignment(tx, scope, successor, actorUserId);
      }

      // ADR-104: their periods stay in the timetable, without them. Not if the
      // same teacher still holds this seat (a substitute's dates changed).
      if (draft && existing.subjectId) {
        const seat = { sectionId: existing.sectionId, subjectId: existing.subjectId };
        const holds = await tx
          .select({ id: sectionTeacherAssignments.id })
          .from(sectionTeacherAssignments)
          .where(
            and(
              eq(sectionTeacherAssignments.organizationId, organizationId),
              eq(sectionTeacherAssignments.schoolId, schoolId),
              eq(sectionTeacherAssignments.sectionId, seat.sectionId),
              eq(sectionTeacherAssignments.subjectId, seat.subjectId),
              eq(sectionTeacherAssignments.staffId, existing.staffId),
              assignmentIsCurrent(),
            ),
          )
          .limit(1);
        if (holds.length === 0) {
          const takesOver = created?.sectionId === seat.sectionId && created.subjectId === seat.subjectId;
          await takeOffTimetable(
            tx,
            branch,
            draft,
            { staffId: existing.staffId, seat, successorId: takesOver ? created!.staffId : null },
            actorUserId,
          );
        }
      }

      return { closed: closed[0], successor: created ?? null };
    });

    // ADR-068: access follows, for both people, after commit.
    await this.syncAccess(
      organizationId,
      result.closed.staffId,
      result.closed.sectionId,
      actorUserId,
    );
    if (result.successor) {
      await this.syncAccess(
        organizationId,
        result.successor.staffId,
        result.successor.sectionId,
        actorUserId,
      );
    }
    return result;
  }

  /** The owning branch of an assignment (B6 adapter) — schoolId column. */
  async getSectionTeacherAssignmentOwnerId(
    organizationId: string,
    assignmentId: string,
  ): Promise<{ schoolId: string; sectionId: string } | null> {
    const [row] = await db
      .select({
        schoolId: sectionTeacherAssignments.schoolId,
        sectionId: sectionTeacherAssignments.sectionId,
      })
      .from(sectionTeacherAssignments)
      .where(
        and(
          eq(sectionTeacherAssignments.id, assignmentId),
          eq(sectionTeacherAssignments.organizationId, organizationId),
        ),
      );
    return row ?? null;
  }

  /**
   * ADR-029's fact: does THIS user hold an OPEN subject_teacher assignment on
   * THIS (section, subject)? Org-filtered, so a foreign-org id and a
   * nonexistent one are the same false.
   *
   * Authorization-NEUTRAL by design (the B6 adapter shape): it answers "is
   * the fact so", never "may you act". The builder composes it AFTER the
   * permission gate and owns the refusal's wording — NOT_FOUND, generic, so
   * an unassigned pair is indistinguishable from a nonexistent one and
   * probing (section, subject) combinations reveals nothing. The role filter
   * is not paranoia: `sta_subject_matches_role` binds subject_id to
   * subject_teacher rows, but this query IS the authorization fact and states
   * its own terms rather than borrowing the schema's.
   *
   * Deliberately uncached (ADR-029): the auth cache caches ROLE grants
   * because they are slow-changing; assignment facts are timetable data that
   * changes mid-term — a teacher swapped periods must lose access
   * immediately, not in five minutes. One indexed query per write
   * (`section_teacher_assignments_active_idx` helps only the section-first
   * lookups; this one filters all sides) is the price of immediacy.
   */
  async hasSubjectAssignment(
    organizationId: string,
    userId: string,
    sectionId: string,
    subjectId: string,
  ): Promise<boolean> {
    const [row] = await db
      .select({ id: sectionTeacherAssignments.id })
      .from(sectionTeacherAssignments)
      .innerJoin(staffTable, eq(sectionTeacherAssignments.staffId, staffTable.id))
      .where(
        and(
          eq(sectionTeacherAssignments.organizationId, organizationId),
          eq(staffTable.userId, userId),
          eq(sectionTeacherAssignments.sectionId, sectionId),
          eq(sectionTeacherAssignments.subjectId, subjectId),
          eq(sectionTeacherAssignments.role, "subject_teacher"),
          assignmentIsCurrent(),
        ),
      );

    return row !== undefined;
  }
}

export const assignmentService = new AssignmentService();