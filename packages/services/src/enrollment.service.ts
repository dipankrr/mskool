import { moneySave } from "./fees-guard";
import { byRoll } from "./roll-order";
import { atSchoolLevel } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst, type LeftStatus } from "./enrollment-status";
import { feesBillingService } from "./fees-billing.service";
import { feesCorrectionService } from "./fees-correction.service";
import { feesOldService } from "./fees-old.service";
import { invalidateUserAuthCache, scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  CreateEnrollmentInput,
  LeaveEnrollmentInput,
  MovePlanInput,
  UpdateEnrollmentInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  enrollmentStatusEnum,
  exams,
  publishedReportCards,
  sections,
  studentComponentResults,
  studentEnrollments,
  studentFeeAssignments,
  studentSubjectExceptionEvents,
  studentSubjectExceptions,
  students,
} from "@repo/db/schema";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { giveOpenHomework } from "./homework-joiners";
import { notificationService } from "./notify/notification.service";
import { portalAccessService } from "./portal-access.service";
import { rollKey, rollKeySql } from "./same-name";
import { refuse, ServiceRefusal } from "./service-error";

/**
 * STUDENT ENROLLMENTS — the year anchor. Phase 2 slice 5.
 *
 * Knows nothing about HTTP. The staff track takes a DataScope as a REQUIRED
 * argument and filters by it (hard rule 1); the portal track filters by owned
 * `studentId`s only (ADR-005 — guardians have no login, and a student's rows
 * are read through ownership, never through `can()`).
 *
 * **Hard rule 6 — never mutate year-over-year.** The unique index makes a
 * second (student, year) row unrepresentable; this service is the interface
 * half: creation derives the initial status, identity fields are absent from
 * the update contract, and the only sanctioned section change is the FIRST
 * assignment (`assignSection`, allowed while `sectionId` is still NULL).
 * Mid-year MOVES are transfers — they must land in `section_transfer_log`,
 * which does not exist yet, so this service simply has no way to re-point a
 * section that already has one. A silent re-point is unrepresentable rather
 * than forbidden.
 *
 * **Scope shape: NO widening, deliberately.** Unlike years/subjects/mappings,
 * an enrollment has a REAL class and section dimension — the academic
 * service's widening warning names this exact case. The scope columns carry
 * all four levels, so a section-scoped teacher sees exactly her section's
 * students and a class teacher hers, without any helper deciding otherwise.
 *
 * **Parent verification (the section-service pattern, fourth repetition).**
 * The FKs to student/year/class/section do not mention `school_id`, so
 * Postgres would happily link an enrollment in school A to a student in
 * school B. Every write re-reads each parent through the caller's scope
 * INSIDE the transaction. Scope columns are per-TABLE (the S2.4 lesson): a
 * column set borrowed from another table is a runtime "missing FROM-clause
 * entry" error that `tsc` cannot see.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The joining date an enrollment gets when none is typed: today in India (the
 * database's CURRENT_DATE is UTC, a day behind before 5:30 am), but never
 * before the session starts or after it ends.
 */
export function defaultEnrollmentDate(year: { startDate: string; endDate: string }): string {
  return clampToSession(todayInIst(), year);
}

/**
 * A child placed in a section of the running session: the class teacher hears
 * of the new student, and on a move the family hears of the new section too.
 * Another session's rows (setting up next year, old records) are not news.
 * Inside the save's transaction; emitting never throws.
 */
async function joinedSectionNotices(
  tx: Tx,
  joined: {
    id: string;
    organizationId: string;
    schoolId: string;
    studentId: string;
    academicYearId: string;
    sectionId: string;
  }[],
  moved: boolean,
): Promise<void> {
  const [first] = joined;
  if (!first) return;
  // Every section beside every student; each enrollment picks its own pair.
  const rows = await tx
    .select({
      sectionId: sections.id,
      studentId: students.id,
      isCurrent: academicYears.isCurrent,
      className: classes.name,
      sectionName: sections.name,
      firstName: students.firstName,
      lastName: students.lastName,
    })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(academicYears, eq(academicYears.id, sections.academicYearId))
    .innerJoin(students, inArray(students.id, joined.map((j) => j.studentId)))
    .where(
      and(
        inArray(sections.id, [...new Set(joined.map((j) => j.sectionId))]),
        eq(sections.schoolId, first.schoolId),
      ),
    );
  const pair = new Map(rows.map((r) => [`${r.studentId}|${r.sectionId}`, r]));
  await notificationService.emitMany(
    tx,
    joined.flatMap((enrollment) => {
      const row = pair.get(`${enrollment.studentId}|${enrollment.sectionId}`);
      if (!row?.isCurrent) return [];
      const section = `${row.className} ${row.sectionName}`;
      const student = [row.firstName, row.lastName].filter(Boolean).join(" ");
      const base = {
        organizationId: enrollment.organizationId,
        schoolId: enrollment.schoolId,
        studentId: enrollment.studentId,
      };
      return [
        ...(moved
          ? [
              {
                ...base,
                kind: "student.section_moved" as const,
                params: { section },
                dedupeKey: `student.section_moved:${enrollment.id}:${enrollment.sectionId}`,
              },
            ]
          : []),
        {
          ...base,
          kind: "staff.new_student" as const,
          params: { sectionId: enrollment.sectionId, section, student },
          dedupeKey: `staff.new_student:${enrollment.studentId}:${enrollment.sectionId}`,
        },
      ];
    }),
  );
}

/** A date pulled inside a session's start and end. */
export function clampToSession(date: string, year: { startDate: string; endDate: string }): string {
  if (date < year.startDate) return year.startDate;
  if (date > year.endDate) return year.endDate;
  return date;
}

/** Refuses a joining date outside the session. */
export function assertDateInSession(
  date: string,
  year: { name: string; startDate: string; endDate: string },
) {
  if (date < year.startDate) {
    throw refuse(
      "BAD_REQUEST",
      `The joining date is before session ${year.name} starts (${year.startDate}). Choose a date in the session.`,
    );
  }
  if (date > year.endDate) {
    throw refuse(
      "BAD_REQUEST",
      `The joining date is after session ${year.name} ends (${year.endDate}). Choose a date in the session.`,
    );
  }
}

/**
 * Refuses a roll number another enrolled child already has in this section.
 * Locks the section row first, so two saves giving out the same number at
 * once queue up and the second one sees the first.
 */
export async function assertRollNumberFree(
  tx: Tx,
  input: { sectionId: string; rollNumber: string | null | undefined; exceptEnrollmentId?: string },
) {
  const roll = input.rollNumber?.trim();
  if (!roll) return;
  await tx
    .select({ id: sections.id })
    .from(sections)
    .where(eq(sections.id, input.sectionId))
    .for("update");
  const [holder] = await tx
    .select({ firstName: students.firstName, lastName: students.lastName })
    .from(studentEnrollments)
    .innerJoin(students, eq(students.id, studentEnrollments.studentId))
    .where(
      and(
        eq(studentEnrollments.sectionId, input.sectionId),
        inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        eq(rollKeySql(studentEnrollments.rollNumber), rollKey(roll)),
        input.exceptEnrollmentId ? ne(studentEnrollments.id, input.exceptEnrollmentId) : undefined,
      ),
    )
    .limit(1);
  if (holder) {
    throw refuse(
      "CONFLICT",
      `Roll number ${roll} is already used by ${holder.firstName} ${holder.lastName} in this section. Choose another number.`,
    );
  }
}

/**
 * Read again after the row is written. Writing it makes a retirement of the
 * class or section wait; if one got in first, this sees it and undoes the save.
 */
export async function assertStillOpen(tx: Tx, placed: { classId: string; sectionId: string | null }) {
  const [cls] = await tx.select({ isActive: classes.isActive }).from(classes).where(eq(classes.id, placed.classId));
  if (!cls?.isActive) throw refuse("CONFLICT", "That class has just been retired. Choose another class.");
  if (!placed.sectionId) return;
  const [section] = await tx.select({ status: sections.status }).from(sections).where(eq(sections.id, placed.sectionId));
  if (section?.status !== "active") throw refuse("CONFLICT", "That section has just been closed. Choose another section.");
}

/**
 * `assertRollNumberFree` for several children joining one section at once.
 * Two of them wanting the same number are refused too.
 */
async function assertRollNumbersFree(tx: Tx, sectionId: string, wanted: (string | null | undefined)[]) {
  const rolls = wanted.map(rollKey).filter(Boolean);
  if (rolls.length === 0) return;
  if (new Set(rolls).size < rolls.length) {
    throw refuse("CONFLICT", "Two of these students have the same roll number.");
  }
  await tx.select({ id: sections.id }).from(sections).where(eq(sections.id, sectionId)).for("update");
  const [holder] = await tx
    .select({
      roll: studentEnrollments.rollNumber,
      firstName: students.firstName,
      lastName: students.lastName,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(students.id, studentEnrollments.studentId))
    .where(
      and(
        eq(studentEnrollments.sectionId, sectionId),
        inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        inArray(rollKeySql(studentEnrollments.rollNumber), rolls),
      ),
    )
    .limit(1);
  if (holder) {
    throw refuse(
      "CONFLICT",
      `Roll number ${holder.roll?.trim()} is already used by ${holder.firstName} ${holder.lastName} in this section. Choose another number.`,
    );
  }
}

/**
 * Why this enrollment's class can no longer be corrected, or null when it can:
 * the class has been priced (a live fee record), marked (any component result
 * in this session's exams) or carded. Subject choices don't block: the move
 * clears them (`clearSubjectChoices`), since they belong to the old class.
 */
export async function classCorrectionBlocker(
  tx: Tx,
  enrollment: { id: string; studentId: string; academicYearId: string },
  feesMove: boolean,
): Promise<string | null> {
  const [fee] = feesMove ? [] : await tx
    .select({ id: studentFeeAssignments.id })
    .from(studentFeeAssignments)
    .where(
      and(
        eq(studentFeeAssignments.enrollmentId, enrollment.id),
        ne(studentFeeAssignments.status, "cancelled"),
      ),
    )
    .limit(1);
  if (fee) return "This student is already on this class's fees. Correcting the class would leave their fees wrong.";

  const [mark] = await tx
    .select({ id: studentComponentResults.id })
    .from(studentComponentResults)
    .innerJoin(exams, eq(studentComponentResults.examId, exams.id))
    .where(
      and(
        eq(studentComponentResults.studentId, enrollment.studentId),
        eq(exams.academicYearId, enrollment.academicYearId),
      ),
    )
    .limit(1);
  if (mark) return "This student already has marks in this class. Correcting the class would strand them.";

  const [card] = await tx
    .select({ id: publishedReportCards.id })
    .from(publishedReportCards)
    .where(
      and(
        eq(publishedReportCards.studentId, enrollment.studentId),
        eq(publishedReportCards.academicYearId, enrollment.academicYearId),
      ),
    )
    .limit(1);
  if (card) return "This student already has a report card in this class.";

  return null;
}

/**
 * A class correction takes the child's subject choices for this session with
 * it: they name the old class's subjects. Each one is switched off and the
 * clearing recorded, the same history the subject-choice screen writes.
 */
export async function clearSubjectChoices(
  tx: Tx,
  enrollment: { organizationId: string; schoolId: string; studentId: string; academicYearId: string },
  actorUserId: string | null,
) {
  const cleared = await tx
    .update(studentSubjectExceptions)
    .set({ isActive: false })
    .where(
      and(
        eq(studentSubjectExceptions.organizationId, enrollment.organizationId),
        eq(studentSubjectExceptions.studentId, enrollment.studentId),
        eq(studentSubjectExceptions.academicYearId, enrollment.academicYearId),
        eq(studentSubjectExceptions.isActive, true),
      ),
    )
    .returning({
      mappingId: studentSubjectExceptions.mappingId,
      takes: studentSubjectExceptions.takes,
    });
  if (cleared.length === 0) return;
  await tx.insert(studentSubjectExceptionEvents).values(
    cleared.map((row) => ({
      organizationId: enrollment.organizationId,
      schoolId: enrollment.schoolId,
      studentId: enrollment.studentId,
      mappingId: row.mappingId,
      action: "cleared" as const,
      takes: row.takes,
      changedBy: actorUserId,
    })),
  );
}

const ENROLLMENT_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: studentEnrollments.organizationId,
  schoolId: studentEnrollments.schoolId,
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
} as const;

const STUDENT_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: students.organizationId,
  schoolId: students.schoolId,
} as const;

const YEAR_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
} as const;

const CLASS_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: classes.organizationId,
  schoolId: classes.schoolId,
} as const;

const SECTION_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: sections.organizationId,
  schoolId: sections.schoolId,
} as const;

/**
 * The legal ways out of each status, derived from the schema's enum so a new
 * state cannot be added without this map answering for it (ADR-057). ADMITTED
 * becomes STUDYING through `assignSection`, and the promotion flow will own
 * COMPLETED and GRADUATED. A student who left comes back only by rejoining,
 * which reopens the row (`StudentService.rejoinStudent`).
 */
export type EnrollmentStatus = (typeof enrollmentStatusEnum.enumValues)[number];

export const ENROLLMENT_TRANSITIONS: Record<EnrollmentStatus, EnrollmentStatus[]> =
  {
    admitted: ["transferred_out", "withdrawn", "expelled"],
    studying: ["completed", "graduated", "transferred_out", "withdrawn", "expelled"],
    completed: ["graduated", "transferred_out", "withdrawn", "expelled"],
    graduated: [],
    transferred_out: [],
    withdrawn: [],
    expelled: [],
  };

export class EnrollmentService {
  /**
   * Admits a student into a year (and optionally a section, in which case the
   * row is born `studying` — the status is DERIVED from whether a
   * section was named, never client-supplied). Re-reads all four parents
   * through the caller's scope inside the transaction, and verifies the
   * section agrees with the year AND the class it is being enrolled under:
   * an enrollment claiming Class 6 while pointing at a Class 7 section would
   * pass every FK.
   *
   * A duplicate (student, year) is refused by the unique index, not
   * pre-checked (ADR-022) — the constraint holds by construction and
   * `translateErrors` words it.
   */
  async createEnrollment(
    scope: DataScope,
    input: CreateEnrollmentInput,
    /** The admission's transaction, when this is part of one save. */
    tx?: Tx,
    /**
     * Set only by `StudentService.rejoinStudent`: the child is coming back,
     * and this new session's row is what makes them active again.
     */
    options: { rejoining?: boolean } = {},
  ) {
    if (tx) return this.insertEnrollment(tx, scope, input, options);
    return db.transaction((own) => this.insertEnrollment(own, scope, input, options));
  }

  /**
   * The checks and the insert, inside the caller's transaction. Refuses a
   * student who has left, a retired class, a closed section, a joining date
   * outside the session, and a roll number another child in the section has.
   * No date typed: today in India, kept inside the session.
   */
  private async insertEnrollment(
    tx: Tx,
    scope: DataScope,
    input: CreateEnrollmentInput,
    options: { rejoining?: boolean },
  ) {
    const schoolId = scope.schoolId;
    if (!schoolId) {
      throw new Error(
        "A school is required to enroll a student. The caller's scope must resolve to a school node.",
      );
    }
    const organizationId = scope.organizationId;

    {
      const [student] = await tx
        .select({ id: students.id, status: students.status })
        .from(students)
        .where(
          and(
            eq(students.id, input.studentId),
            eq(students.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS),
          ),
        );
      if (!student) {
        throw new Error(
          "Student not found in this school. A student cannot be enrolled across branches.",
        );
      }
      if (student.status !== "active" && !options.rejoining) {
        throw refuse(
          "CONFLICT",
          "This student has left the school. Bring them back from their record before placing them in a class.",
        );
      }

      const [year] = await tx
        .select({
          id: academicYears.id,
          name: academicYears.name,
          startDate: academicYears.startDate,
          endDate: academicYears.endDate,
        })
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
          "Academic year not found in this school. A student cannot be enrolled into another school's year.",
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
        );
      if (!cls) {
        throw new Error(
          "Class not found in this school. A student cannot be enrolled into another school's class.",
        );
      }
      if (!cls.isActive) {
        throw refuse(
          "CONFLICT",
          "That class has been retired. Choose a class the school still runs.",
        );
      }

      let section:
        | { id: string; academicYearId: string; classId: string; status: string }
        | undefined;
      if (input.sectionId) {
        [section] = await tx
          .select({
            id: sections.id,
            academicYearId: sections.academicYearId,
            classId: sections.classId,
            status: sections.status,
          })
          .from(sections)
          .where(
            and(
              eq(sections.id, input.sectionId),
              eq(sections.schoolId, schoolId),
              scopeWhere(atSchoolLevel(scope), SECTION_SCOPE_COLUMNS),
            ),
          );
        if (!section) {
          throw new Error(
            "Section not found in this school. A student cannot be enrolled into another school's section.",
          );
        }
        if (section.academicYearId !== input.academicYearId) {
          throw new Error(
            "The section's year does not match the enrollment's year. Enroll into the year the section belongs to.",
          );
        }
        if (section.classId !== input.classId) {
          throw new Error(
            "The section belongs to a different class than the enrollment. Enroll under the class the section teaches.",
          );
        }
        if (section.status !== "active") {
          throw refuse(
            "CONFLICT",
            "That section has been closed. Choose another section, or decide the section later.",
          );
        }
      }

      const enrollmentDate = input.enrollmentDate ?? defaultEnrollmentDate(year);
      assertDateInSession(enrollmentDate, year);
      if (section) {
        await assertRollNumberFree(tx, { sectionId: section.id, rollNumber: input.rollNumber });
      }

      const [enrollment] = await tx
        .insert(studentEnrollments)
        .values({
          ...input,
          rollNumber: input.rollNumber?.trim() || null,
          enrollmentDate,
          organizationId,
          schoolId,
          // Derived, never supplied: a section named at admission means the
          // student already has somewhere to sit.
          enrollmentStatus: input.sectionId ? "studying" : "admitted",
        })
        .returning();
      if (!enrollment) {
        throw new Error("Failed to create enrollment.");
      }
      await assertStillOpen(tx, enrollment);
      if (enrollment.sectionId) {
        await joinedSectionNotices(tx, [{ ...enrollment, sectionId: enrollment.sectionId }], false);
        await giveOpenHomework(tx, [{ id: enrollment.id, sectionId: enrollment.sectionId }]);
      }
      return enrollment;
    }
  }

  /**
   * `createEnrollment` for students admitted together (ADR-124): one class of one
   * session, the same checks and the same rows, one trip per step. All or none.
   * The students were made in this same transaction, so they are not read again.
   */
  async createEnrollments(
    tx: Tx,
    scope: DataScope,
    at: { academicYearId: string; classId: string },
    rows: {
      studentId: string;
      sectionId: string | null;
      rollNumber: string | null;
      isNewAdmission: boolean | null;
      admissionDate: string | null;
    }[],
  ) {
    const schoolId = scope.schoolId;
    if (!schoolId) throw new Error("A school is required to enroll a student.");
    const sectionIds = [...new Set(rows.map((r) => r.sectionId).filter((s): s is string => s !== null))].sort();
    const [[year], [cls], found] = await Promise.all([
      tx
        .select({ name: academicYears.name, startDate: academicYears.startDate, endDate: academicYears.endDate })
        .from(academicYears)
        .where(
          and(
            eq(academicYears.id, at.academicYearId),
            eq(academicYears.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), YEAR_SCOPE_COLUMNS),
          ),
        ),
      tx
        .select({ isActive: classes.isActive })
        .from(classes)
        .where(
          and(
            eq(classes.id, at.classId),
            eq(classes.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), CLASS_SCOPE_COLUMNS),
          ),
        ),
      sectionIds.length === 0
        ? []
        : tx
            .select({ id: sections.id, status: sections.status })
            .from(sections)
            .where(
              and(
                inArray(sections.id, sectionIds),
                eq(sections.schoolId, schoolId),
                eq(sections.academicYearId, at.academicYearId),
                eq(sections.classId, at.classId),
                scopeWhere(atSchoolLevel(scope), SECTION_SCOPE_COLUMNS),
              ),
            ),
    ]);
    if (!year) throw refuse("NOT_FOUND", "That session is not in this school.");
    if (!cls) throw refuse("NOT_FOUND", "That class is not in this school.");
    if (!cls.isActive) {
      throw refuse("CONFLICT", "That class has been retired. Choose a class the school still runs.");
    }
    if (found.length < sectionIds.length) throw refuse("NOT_FOUND", "That section is not in this class.");
    if (found.some((s) => s.status !== "active")) {
      throw refuse(
        "CONFLICT",
        "That section has been closed. Choose another section, or decide the section later.",
      );
    }
    // In one order for everybody, so two saves can't each wait for the other.
    for (const sectionId of sectionIds) {
      await assertRollNumbersFree(
        tx,
        sectionId,
        rows.filter((r) => r.sectionId === sectionId).map((r) => r.rollNumber),
      );
    }

    const made = await tx
      .insert(studentEnrollments)
      .values(
        rows.map((r) => ({
          organizationId: scope.organizationId,
          schoolId,
          studentId: r.studentId,
          academicYearId: at.academicYearId,
          classId: at.classId,
          sectionId: r.sectionId,
          rollNumber: r.rollNumber,
          isNewAdmission: r.isNewAdmission,
          enrollmentDate: r.admissionDate ? clampToSession(r.admissionDate, year) : defaultEnrollmentDate(year),
          enrollmentStatus: r.sectionId ? ("studying" as const) : ("admitted" as const),
        })),
      )
      .returning();
    for (const sectionId of new Set(rows.map((r) => r.sectionId))) {
      await assertStillOpen(tx, { classId: at.classId, sectionId });
    }
    const seated = made.flatMap((m) => (m.sectionId ? [{ ...m, sectionId: m.sectionId }] : []));
    await joinedSectionNotices(tx, seated, false);
    await giveOpenHomework(tx, seated);
    return new Map(made.map((m) => [m.studentId, m]));
  }

  /**
   * One year's roster, optionally narrowed to a class or a section. NO
   * widening: the table carries all four scope levels, so each caller sees
   * exactly the students their grant reaches — a section teacher her section,
   * a class teacher her class, a principal the whole year.
   *
   * Returns the enrollment JOINED to its student: a roster is the year anchor
   * read through the identity registry (DOMAIN.md — attendance, fees, and
   * results all hang off the anchor), and every screen that lists
   * enrollments needs the child's name beside the row. The portal's own list
   * does not join — the caller there already knows whose rows they are.
   */
  async listEnrollments(
    scopes: DataScope[],
    academicYearId: string,
    classId?: string,
    sectionId?: string,
    /** Also return students who left; only screens showing them on purpose want this. */
    includeLeft = false,
  ) {
    const rows = await db
      .select({ enrollment: studentEnrollments, student: students })
      .from(studentEnrollments)
      .innerJoin(students, eq(studentEnrollments.studentId, students.id))
      .where(
        and(
          eq(studentEnrollments.academicYearId, academicYearId),
          classId ? eq(studentEnrollments.classId, classId) : undefined,
          sectionId ? eq(studentEnrollments.sectionId, sectionId) : undefined,
          includeLeft
            ? undefined
            : inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          scopeWhere(scopes, ENROLLMENT_SCOPE_COLUMNS),
        ),
      )
      .orderBy(...byRoll(studentEnrollments.rollNumber), asc(studentEnrollments.id));

    return rows.map((r) => ({ enrollment: r.enrollment, student: r.student }));
  }

  /**
   * Reads one enrollment. Same no-widening filter as the list: an out-of-scope
   * id is null, and the router makes that the same NOT_FOUND as a made-up one.
   */
  async getEnrollmentById(scope: DataScope, enrollmentId: string) {
    const [enrollment] = await db
      .select()
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.id, enrollmentId),
          scopeWhere(scope, ENROLLMENT_SCOPE_COLUMNS),
        ),
      );

    return enrollment ?? null;
  }

  /**
   * Labels only (the contract omits everything else — see its docstring for
   * what is deliberately unpatchable and why).
   */
  async updateEnrollment(
    scope: DataScope,
    enrollmentId: string,
    input: UpdateEnrollmentInput,
  ) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(studentEnrollments.id, enrollmentId),
        scopeWhere(scope, ENROLLMENT_SCOPE_COLUMNS),
      );
      const set =
        input.rollNumber === undefined ? input : { ...input, rollNumber: input.rollNumber?.trim() || null };
      let sectionId: string | null = null;
      if (set.rollNumber) {
        const [current] = await tx
          .select({ sectionId: studentEnrollments.sectionId })
          .from(studentEnrollments)
          .where(where);
        if (!current) return null;
        sectionId = current.sectionId;
        if (sectionId) {
          await assertRollNumberFree(tx, {
            sectionId,
            rollNumber: input.rollNumber,
            exceptEnrollmentId: enrollmentId,
          });
        }
      }
      const [enrollment] = await tx
        .update(studentEnrollments)
        .set(set)
        // The roll was checked in this section; a move since then needs a new check.
        .where(and(where, sectionId ? eq(studentEnrollments.sectionId, sectionId) : undefined))
        .returning();
      if (!enrollment && sectionId) {
        throw refuse("CONFLICT", "This student changed a moment ago. Refresh and try again.");
      }

      return enrollment ?? null;
    });
  }

  /**
   * New roll numbers for several children of one section (ADR-125), judged by how
   * the section ends up: two children can swap, and a whole class can move down by
   * one. Whoever still shares a number at the end keeps their old one and gets the
   * reason, by enrollment; everybody else is saved.
   */
  async setRollNumbers(
    scope: DataScope,
    sectionId: string,
    rows: { enrollmentId: string; rollNumber: string | null }[],
  ): Promise<Map<string, string>> {
    const refused = new Map<string, string>();
    if (rows.length === 0) return refused;
    await db.transaction(async (tx) => {
      await tx.select({ id: sections.id }).from(sections).where(eq(sections.id, sectionId)).for("update");
      const inSection = await tx
        .select({
          id: studentEnrollments.id,
          roll: studentEnrollments.rollNumber,
          status: studentEnrollments.enrollmentStatus,
          firstName: students.firstName,
          lastName: students.lastName,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .where(and(eq(studentEnrollments.sectionId, sectionId), scopeWhere(scope, ENROLLMENT_SCOPE_COLUMNS)));
      const wanted = new Map(rows.map((r) => [r.enrollmentId, r.rollNumber?.trim() || null]));
      const here = new Set(inSection.map((e) => e.id));
      for (const id of wanted.keys()) if (!here.has(id)) refused.set(id, "Not in this section any more.");

      const enrolled = inSection.filter((e) => (ENROLLED_STATUSES as readonly string[]).includes(e.status));
      // Refusing one child gives them their old number back, which can meet
      // another child's new one: look again until nobody is refused.
      for (let again = true; again; ) {
        again = false;
        const holders = new Map<string, (typeof enrolled)[number]>();
        const changing = (id: string) => wanted.has(id) && !refused.has(id);
        // Those who keep their number come first: it is theirs.
        for (const e of [...enrolled].sort((x, y) => Number(changing(x.id)) - Number(changing(y.id)))) {
          const roll = changing(e.id) ? wanted.get(e.id)! : e.roll;
          const k = rollKey(roll);
          if (!k) continue;
          const holder = holders.get(k);
          if (!holder) {
            holders.set(k, e);
          } else if (changing(e.id)) {
            refused.set(
              e.id,
              `Roll number ${roll} is already used by ${holder.firstName} ${holder.lastName} in this section. Choose another number.`,
            );
            again = true;
          }
        }
      }
      await Promise.all(
        [...wanted]
          .filter(([id]) => !refused.has(id))
          .map(([id, rollNumber]) =>
            tx.update(studentEnrollments).set({ rollNumber }).where(eq(studentEnrollments.id, id)),
          ),
      );
    });
    return refused;
  }

  /**
   * FIRST section assignment — allowed only while `sectionId` is still NULL.
   * Sets the section and moves the status to `studying` in one
   * transaction, verifying the section through the caller's scope and against
   * the enrollment's own year and class (the same consistency checks creation
   * makes; an enrollment cannot be assigned into a section of another year or
   * class any more than it could be created that way).
   *
   * A row that ALREADY has a section is refused: changing it is a mid-year
   * TRANSFER, which must land in `section_transfer_log` before this service
   * will perform one. The refusal is the hard rule 6 spirit made operational —
   * the history-preserving path is unrepresentable to skip.
   */
  async assignSection(
    scope: DataScope,
    enrollmentId: string,
    input: { sectionId: string; rollNumber?: string },
  ) {
    const schoolId = scope.schoolId;
    if (!schoolId) {
      throw new Error(
        "A school is required to assign a section. The caller's scope must resolve to a school node.",
      );
    }
    const organizationId = scope.organizationId;

    return db.transaction(async (tx) => {
      const [enrollment] = await tx
        .select()
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.id, enrollmentId),
            eq(studentEnrollments.schoolId, schoolId),
            scopeWhere(scope, ENROLLMENT_SCOPE_COLUMNS),
          ),
        );
      if (!enrollment) {
        throw new Error("Enrollment not found in this school.");
      }
      if (enrollment.sectionId) {
        throw new Error(
          "This enrollment already has a section. Moving a student mid-year is a transfer, and transfers are logged — that flow is not built yet.",
        );
      }
      if (enrollment.enrollmentStatus !== "admitted") {
        throw new Error(
          "Only an admitted enrollment can be assigned a section. This enrollment has left the admission flow.",
        );
      }

      const [section] = await tx
        .select({
          id: sections.id,
          academicYearId: sections.academicYearId,
          classId: sections.classId,
          status: sections.status,
        })
        .from(sections)
        .where(
          and(
            eq(sections.id, input.sectionId),
            eq(sections.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), SECTION_SCOPE_COLUMNS),
          ),
        );
      if (!section) {
        throw new Error(
          "Section not found in this school. A student cannot be assigned into another school's section.",
        );
      }
      if (section.status !== "active") {
        throw refuse("CONFLICT", "That section has been closed. Choose another section.");
      }
      if (section.academicYearId !== enrollment.academicYearId) {
        throw new Error(
          "The section's year does not match the enrollment's year. Assign a section from the year the student is enrolled in.",
        );
      }
      if (section.classId !== enrollment.classId) {
        throw new Error(
          "The section belongs to a different class than the enrollment. Assign a section of the class the student is enrolled under.",
        );
      }
      // A roll typed before the section was chosen is checked now too.
      const rollNumber = (input.rollNumber ?? enrollment.rollNumber)?.trim() || null;
      await assertRollNumberFree(tx, {
        sectionId: section.id,
        rollNumber,
        exceptEnrollmentId: enrollmentId,
      });

      const [updated] = await tx
        .update(studentEnrollments)
        .set({
          sectionId: input.sectionId,
          rollNumber,
          enrollmentStatus: "studying",
        })
        .where(
          and(
            eq(studentEnrollments.id, enrollmentId),
            // Re-checked in the UPDATE itself: two concurrent assignments race
            // on the NULL, and the loser must update nothing.
            isNull(studentEnrollments.sectionId),
          ),
        )
        .returning();
      if (!updated) {
        throw new Error(
          "This enrollment was assigned a section a moment ago. Refresh to see the current state.",
        );
      }
      await assertStillOpen(tx, updated);
      await joinedSectionNotices(tx, [{ ...updated, sectionId: input.sectionId }], false);
      await giveOpenHomework(tx, [{ id: updated.id, sectionId: input.sectionId }]);
      return updated;
    });
  }

  /**
   * Records a student leaving. The date is what keeps them on the roster for
   * earlier days, so it can't be in the future or before they joined. The
   * database moves `students.status` along with this row (ADR-057).
   */
  /**
   * Moves a child within this session: to another section of the same class
   * (any time), or corrects the class itself. Past days keep the section they
   * were marked in, because attendance rows carry their own section; homework
   * already set stays with the child. The roll number clears unless a new one
   * is given, because it belongs to the old section.
   *
   * A class correction is refused once the class has been priced or marked
   * for this session: fees are set per class, and marks and report cards are
   * stored against it. (With `feePlan` their fees move along, so being billed
   * is no reason to refuse.) The child's subject choices hang off the old class's
   * subjects, so a correction clears them (recorded as cleared by the actor).
   */
  async moveEnrollment(
    scope: DataScope,
    enrollmentId: string,
    input: {
      classId: string;
      sectionId: string | null;
      rollNumber?: string;
      /** Moves their fees to the new class or section's plan in the same save. */
      feePlan?: MovePlanInput & { expected?: string };
    },
    actorUserId: string | null = null,
  ) {
    const schoolId = scope.schoolId;
    if (!schoolId) {
      throw new Error("A school is required to move a student.");
    }

    return moneySave("move class", schoolId, async (tx, touch) => {
      const [enrollment] = await tx
        .select()
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.id, enrollmentId),
            eq(studentEnrollments.schoolId, schoolId),
            scopeWhere(scope, ENROLLMENT_SCOPE_COLUMNS),
          ),
        )
        // A mark being typed for them holds this row; wait, then see the mark.
        .for("update");
      if (!enrollment) {
        throw new ServiceRefusal("NOT_FOUND", "Enrollment not found in this school.");
      }
      if (!(["admitted", "studying"] as string[]).includes(enrollment.enrollmentStatus)) {
        throw new ServiceRefusal(
          "BAD_REQUEST",
          "Only a student who is studying can be moved. Bring them back first.",
        );
      }
      if (enrollment.classId === input.classId && enrollment.sectionId === input.sectionId) {
        throw new ServiceRefusal("BAD_REQUEST", "They are already in that class and section.");
      }

      const [cls] = await tx
        .select({ id: classes.id })
        .from(classes)
        .where(
          and(
            eq(classes.id, input.classId),
            eq(classes.schoolId, schoolId),
            eq(classes.isActive, true),
          ),
        );
      if (!cls) {
        throw new ServiceRefusal("NOT_FOUND", "That class is not open in this school.");
      }

      if (input.sectionId) {
        const [section] = await tx
          .select({
            academicYearId: sections.academicYearId,
            classId: sections.classId,
            status: sections.status,
          })
          .from(sections)
          .where(and(eq(sections.id, input.sectionId), eq(sections.schoolId, schoolId)));
        if (!section || section.status !== "active") {
          throw new ServiceRefusal("NOT_FOUND", "That section is not open in this school.");
        }
        if (section.academicYearId !== enrollment.academicYearId) {
          throw new ServiceRefusal("BAD_REQUEST", "That section belongs to another session.");
        }
        if (section.classId !== input.classId) {
          throw new ServiceRefusal("BAD_REQUEST", "That section belongs to a different class.");
        }
      }

      if (input.sectionId) {
        await assertRollNumberFree(tx, {
          sectionId: input.sectionId,
          rollNumber: input.rollNumber,
          exceptEnrollmentId: enrollmentId,
        });
      }

      if (input.classId !== enrollment.classId) {
        const blocker = await classCorrectionBlocker(tx, enrollment, input.feePlan !== undefined);
        if (blocker) throw new ServiceRefusal("CONFLICT", blocker);
        await clearSubjectChoices(tx, enrollment, actorUserId);
      }

      const [moved] = await tx
        .update(studentEnrollments)
        .set({
          classId: input.classId,
          sectionId: input.sectionId,
          rollNumber: input.rollNumber?.trim() || null,
          enrollmentStatus: input.sectionId ? "studying" : "admitted",
        })
        .where(
          and(
            eq(studentEnrollments.id, enrollmentId),
            // Re-checked in the write: a concurrent move or leave updates nothing.
            eq(studentEnrollments.enrollmentStatus, enrollment.enrollmentStatus),
          ),
        )
        .returning();
      if (!moved) {
        throw new ServiceRefusal("CONFLICT", "This student changed a moment ago. Refresh and try again.");
      }
      await assertStillOpen(tx, moved);
      if (input.feePlan) {
        touch(moved.studentId);
        await feesCorrectionService.moveWithin(tx, scope, moved.id, input.feePlan, actorUserId, {
          expected: input.feePlan.expected,
        });
      }
      if (moved.classId !== enrollment.classId) {
        await feesOldService.movedClass(tx, { ...moved, from: enrollment.classId, to: moved.classId }, actorUserId);
      }
      // A new section is news; a class corrected with no section yet is not.
      if (moved.sectionId && moved.sectionId !== enrollment.sectionId) {
        await joinedSectionNotices(tx, [{ ...moved, sectionId: moved.sectionId }], enrollment.sectionId !== null);
        await giveOpenHomework(tx, [{ id: moved.id, sectionId: moved.sectionId }]);
      }
      return moved;
    });
  }

  async leaveEnrollment(
    scope: DataScope,
    actorUserId: string,
    enrollmentId: string,
    input: LeaveEnrollmentInput,
  ) {
    const [enrollment] = await db
      .select()
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.id, enrollmentId),
          scopeWhere(scope, ENROLLMENT_SCOPE_COLUMNS),
        ),
      );
    if (!enrollment) {
      throw new Error("Enrollment not found in this school.");
    }

    const to: LeftStatus = input.to;
    if (!ENROLLMENT_TRANSITIONS[enrollment.enrollmentStatus].includes(to)) {
      throw new Error(
        `An enrollment cannot move from ${enrollment.enrollmentStatus} to ${to}. Check the student's current state.`,
      );
    }
    const leftOn = input.leftOn ?? todayInIst();
    if (leftOn > todayInIst()) {
      throw new Error("A leaving date cannot be in the future.");
    }
    if (leftOn < enrollment.enrollmentDate) {
      throw new Error("A leaving date cannot be before the student joined.");
    }

    const { updated, pausedUserIds } = await moneySave("leave school", enrollment.schoolId, async (tx, touch) => {
      const [updated] = await tx
        .update(studentEnrollments)
        .set({
          enrollmentStatus: to,
          leftOn,
          leavingReason: input.reason?.trim() || null,
          leftBy: actorUserId,
        })
        .where(
          and(
            eq(studentEnrollments.id, enrollmentId),
            eq(studentEnrollments.enrollmentStatus, enrollment.enrollmentStatus),
          ),
        )
        .returning();
      if (!updated) {
        throw new Error(
          "This enrollment changed state a moment ago. Refresh to see the current state.",
        );
      }
      touch(updated.studentId);
      // Dues after the leaving date stop being owed.
      await feesBillingService.cancelDuesAfterLeaving(tx, enrollmentId, leftOn);
      // The database moved the student along if this was their latest session;
      // a child who is no longer with the school drops off the family app.
      const [student] = await tx
        .select({ status: students.status })
        .from(students)
        .where(eq(students.id, updated.studentId));
      const pausedUserIds =
        student?.status === "inactive"
          ? await portalAccessService.pauseForStudent(
              tx,
              updated.organizationId,
              actorUserId,
              updated.studentId,
              `Left the school (${to}).`,
            )
          : [];
      return { updated, pausedUserIds };
    });
    await Promise.all(pausedUserIds.map((userId) => invalidateUserAuthCache(userId)));
    return updated;
  }

  /**
   * The owning NODE of an enrollment — the B6 adapter S5.3's byId gate
   * resolves with. Deliberately the DEEPEST node the row lives under, not its
   * school: an enrollment's authorizing node is its SECTION (the row's own
   * place in the scope tree), and before a section is assigned, its CLASS.
   * Returning the school would make the overlap gate ask "does any
   * enrollment:read grant reach this school" — which every staff grant does —
   * and the row-level discrimination would be lost. The node id IS the
   * entity's id (hard rule 12 gives every class and section a scope node
   * keyed by its own id), so this is a column read, not a join.
   */
  async getEnrollmentOwnerNode(
    organizationId: string,
    enrollmentId: string,
  ): Promise<{ type: "section" | "class"; id: string } | null> {
    const [row] = await db
      .select({
        classId: studentEnrollments.classId,
        sectionId: studentEnrollments.sectionId,
      })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.id, enrollmentId),
          eq(studentEnrollments.organizationId, organizationId),
        ),
      );
    if (!row) return null;

    return row.sectionId
      ? { type: "section", id: row.sectionId }
      : { type: "class", id: row.classId };
  }

  /**
   * The PORTAL track: every enrollment of the given students, filtered by the
   * owned-`studentId` list and NOTHING else. No DataScope — ownership is the
   * filter (ADR-005), and the router has already asserted the caller owns
   * every id on this list. A student's own enrollments are the one view of
   * this table that never passes through `can()`.
   */
  async listEnrollmentsForStudents(studentIds: string[]) {
    if (studentIds.length === 0) return [];

    return db
      .select()
      .from(studentEnrollments)
      .where(inArray(studentEnrollments.studentId, studentIds))
      .orderBy(asc(studentEnrollments.academicYearId));
  }
}

export const enrollmentService = new EnrollmentService();
