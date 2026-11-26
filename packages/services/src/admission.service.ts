import { requireSchoolId } from "./academic.service";
import { incrementAdmissionNumber } from "./admission-number";
import { clampToSession, enrollmentService } from "./enrollment.service";
import { feesBillingService } from "./fees-billing.service";
import { guardianService } from "./guardian.service";
import { refuse } from "./service-error";
import { assertStudentDates, studentService } from "./student.service";
import type { DataScope } from "@repo/authz";
import type { AdmitStudentInput, AdmitStudentOutput, PossibleDuplicate } from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, students } from "@repo/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

/** How far past a taken number the sequence looks before giving up. */
const MAX_NUMBER_TRIES = 500;

/**
 * The school's next free admission number: one past the number of the student
 * created most recently whose number ends in digits, stepping past any number
 * already in use. `1` when the school has no such number yet.
 */
async function nextFreeAdmissionNumber(ex: Executor, scope: DataScope, schoolId: string) {
  const [newest] = await ex
    .select({ admissionNumber: students.admissionNumber })
    .from(students)
    .where(
      and(
        eq(students.organizationId, scope.organizationId),
        eq(students.schoolId, schoolId),
        sql`${students.admissionNumber} ~ '[0-9]\\s*$'`,
      ),
    )
    .orderBy(desc(students.createdAt), desc(students.admissionNumber))
    .limit(1);

  let candidate = incrementAdmissionNumber(newest?.admissionNumber ?? null);
  for (let tries = 0; tries < MAX_NUMBER_TRIES; tries += 1) {
    const [taken] = await ex
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.admissionNumber, candidate),
        ),
      )
      .limit(1);
    if (!taken) return candidate;
    candidate = incrementAdmissionNumber(candidate);
  }
  throw refuse(
    "CONFLICT",
    "Couldn't find a free admission number in this school's sequence. Type the admission number.",
  );
}

/**
 * ADMISSION — the admit flow's one save. The student, their place in a
 * session and their family are written in ONE transaction by the services that
 * own each piece (`createStudent`, `createEnrollment`, `addGuardian`, each
 * handed the transaction), so every rule those services apply still applies,
 * and a refusal anywhere saves nothing. Billing and the photo follow the save.
 */
export class AdmissionService {
  /**
   * The number the admit form fills in. A suggestion: the save checks the
   * number again, and a blank number is given the next one under a lock.
   */
  async nextAdmissionNumber(scope: DataScope): Promise<string> {
    return nextFreeAdmissionNumber(db, scope, requireSchoolId(scope));
  }

  /**
   * Active students of the school with the same first name, last name
   * (ignoring case and spaces) and birth date. Twins and namesakes are real,
   * so the admit flow warns and lets the desk decide.
   */
  async possibleDuplicates(
    scope: DataScope,
    input: { firstName: string; lastName: string; dateOfBirth: string },
  ): Promise<PossibleDuplicate[]> {
    const schoolId = requireSchoolId(scope);
    return db
      .select({
        id: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        dateOfBirth: students.dateOfBirth,
      })
      .from(students)
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
          eq(students.dateOfBirth, input.dateOfBirth),
          sql`lower(trim(${students.firstName})) = lower(${input.firstName.trim()})`,
          sql`lower(trim(${students.lastName})) = lower(${input.lastName.trim()})`,
        ),
      )
      .orderBy(students.admissionNumber)
      .limit(10);
  }

  /**
   * Admits a student in one save. The admission date is kept as typed (any
   * past date); the enrollment's joining date is the admission date moved
   * inside the session (not before it starts, not after it ends), or the
   * enrollment's own default when no admission date is given.
   */
  async admit(
    scope: DataScope,
    actorUserId: string,
    input: AdmitStudentInput,
  ): Promise<AdmitStudentOutput> {
    const schoolId = requireSchoolId(scope);
    assertStudentDates(input.student);
    const typed = input.student.admissionNumber?.trim() ?? "";

    const saved = await db.transaction(async (tx) => {
      let admissionNumber = typed;
      if (!admissionNumber) {
        // One number at a time per school: a second blank admission waits here
        // and then sees the first one's number as taken.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext('admission-number'), hashtext(${schoolId}))`,
        );
        admissionNumber = await nextFreeAdmissionNumber(tx, scope, schoolId);
      }

      const student = await studentService.createStudent(
        scope,
        { ...input.student, admissionNumber },
        tx,
      );

      let enrollment: AdmitStudentOutput["enrollment"] = null;
      if (input.enrollment) {
        const [year] = await tx
          .select({ startDate: academicYears.startDate, endDate: academicYears.endDate })
          .from(academicYears)
          .where(
            and(
              eq(academicYears.id, input.enrollment.academicYearId),
              eq(academicYears.organizationId, scope.organizationId),
              eq(academicYears.schoolId, schoolId),
            ),
          );
        if (!year) {
          throw refuse("NOT_FOUND", "That session is not in this school.");
        }
        const admissionDate = input.student.admissionDate ?? null;
        enrollment = await enrollmentService.createEnrollment(
          scope,
          {
            studentId: student.id,
            academicYearId: input.enrollment.academicYearId,
            classId: input.enrollment.classId,
            sectionId: input.enrollment.sectionId ?? null,
            rollNumber: input.enrollment.rollNumber ?? null,
            isNewAdmission: input.enrollment.isNewAdmission ?? null,
            ...(admissionDate ? { enrollmentDate: clampToSession(admissionDate, year) } : {}),
          },
          tx,
        );
      }

      const guardians: AdmitStudentOutput["guardians"] = [];
      for (const guardian of input.guardians ?? []) {
        const view = await guardianService.addGuardian(
          scope,
          actorUserId,
          { ...guardian, studentId: student.id },
          tx,
        );
        if (view) guardians.push(view);
      }

      return { student, enrollment, guardians };
    });

    // Billing follows admission once the class has started billing. It never
    // fails the admission; the student stays on "not billed" if it can't decide.
    if (saved.enrollment) {
      await feesBillingService.billIfReady(scope, saved.enrollment.id, actorUserId);
    }
    return saved;
  }
}

export const admissionService = new AdmissionService();
