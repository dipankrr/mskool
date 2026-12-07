import { requireSchoolId } from "./academic.service";
import {
  formatAdmissionNumber,
  incrementAdmissionNumber,
  splitAdmissionNumber,
} from "./admission-number";
import { clampToSession, enrollmentService } from "./enrollment.service";
import { feesBillingService } from "./fees-billing.service";
import { guardianService } from "./guardian.service";
import { refuse } from "./service-error";
import { assertStudentDates, studentService } from "./student.service";
import type { DataScope } from "@repo/authz";
import type {
  AdmissionNumberSettings,
  AdmitStudentInput,
  AdmitStudentOutput,
  PossibleDuplicate,
} from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, schools, students } from "@repo/db/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

/** How far past a taken number the sequence looks before giving up. */
const MAX_NUMBER_TRIES = 500;

async function loadSettings(
  ex: Executor,
  scope: DataScope,
  schoolId: string,
): Promise<AdmissionNumberSettings> {
  const [row] = await ex
    .select({
      auto: schools.admissionNumberAuto,
      prefix: schools.admissionNumberPrefix,
      digits: schools.admissionNumberDigits,
      start: schools.admissionNumberStart,
    })
    .from(schools)
    .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
  if (!row) throw refuse("NOT_FOUND", "That school is not in this organisation.");
  return row;
}

/**
 * The highest count among this school's numbers that are exactly `prefix`
 * followed by digits (`ADM-` matches `ADM-0043`, not `ADM-12A` or `XADM-4`).
 * Null when there is none.
 */
async function highestCount(
  ex: Executor,
  scope: DataScope,
  schoolId: string,
  prefix: string,
): Promise<bigint | null> {
  const tail = sql`substring(${students.admissionNumber} from ${prefix.length + 1}::int)`;
  const [row] = await ex
    .select({ hi: sql<string | null>`max((${tail})::numeric)::text` })
    .from(students)
    .where(
      and(
        eq(students.organizationId, scope.organizationId),
        eq(students.schoolId, schoolId),
        sql`left(${students.admissionNumber}, ${prefix.length}::int) = ${prefix}`,
        sql`${tail} ~ '^[0-9]{1,18}$'`,
      ),
    );
  return row?.hi ? BigInt(row.hi) : null;
}

/**
 * The school's next free admission number, or null when the school types its
 * numbers by hand. With a set format: one past the highest number in that
 * format, never below the start. Without one: the format of the number typed
 * last (its prefix and width), one past the highest number in it. `1` when the
 * school has no number to go on. Steps past any number already in use.
 */
async function nextFreeAdmissionNumber(
  ex: Executor,
  scope: DataScope,
  schoolId: string,
  settings?: AdmissionNumberSettings,
): Promise<string | null> {
  const s = settings ?? (await loadSettings(ex, scope, schoolId));
  if (!s.auto) return null;

  let candidate: string;
  if (s.digits !== null) {
    const hi = await highestCount(ex, scope, schoolId, s.prefix);
    const floor = BigInt(s.start ?? 1);
    const next = hi === null || hi + 1n < floor ? floor : hi + 1n;
    candidate = formatAdmissionNumber(s.prefix, next, s.digits);
  } else {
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
    const last = splitAdmissionNumber(newest?.admissionNumber);
    if (!last) {
      candidate = "1";
    } else {
      // An older number typed last must not pull the count back down.
      const hi = await highestCount(ex, scope, schoolId, last.prefix);
      candidate = formatAdmissionNumber(last.prefix, (hi ?? BigInt(last.digits)) + 1n, last.digits.length);
    }
  }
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
  async nextAdmissionNumber(
    scope: DataScope,
  ): Promise<{ auto: boolean; admissionNumber: string | null }> {
    const schoolId = requireSchoolId(scope);
    const settings = await loadSettings(db, scope, schoolId);
    return {
      auto: settings.auto,
      admissionNumber: await nextFreeAdmissionNumber(db, scope, schoolId, settings),
    };
  }

  /** How this school gives admission numbers, and the next one it would give. */
  async admissionNumberSettings(
    scope: DataScope,
  ): Promise<{ settings: AdmissionNumberSettings; next: string | null }> {
    const schoolId = requireSchoolId(scope);
    const settings = await loadSettings(db, scope, schoolId);
    return { settings, next: await nextFreeAdmissionNumber(db, scope, schoolId, settings) };
  }

  /**
   * Changes how new admission numbers are given. Numbers already given never
   * change: a child keeps theirs for life.
   */
  async setAdmissionNumberSettings(
    scope: DataScope,
    input: AdmissionNumberSettings,
  ): Promise<{ settings: AdmissionNumberSettings; next: string | null }> {
    const schoolId = requireSchoolId(scope);
    const formatted = input.digits !== null;
    const [row] = await db
      .update(schools)
      .set({
        admissionNumberAuto: input.auto,
        admissionNumberPrefix: formatted ? input.prefix.trim() : "",
        admissionNumberDigits: input.digits,
        admissionNumberStart: formatted ? input.start : null,
      })
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)))
      .returning({ id: schools.id });
    if (!row) throw refuse("NOT_FOUND", "That school is not in this organisation.");
    return this.admissionNumberSettings(scope);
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
  /**
   * The next `count` free admission numbers, for a batch saved side by side
   * (Add many). Nothing is held: a number someone else takes meanwhile fails
   * that one save on the unique index, and the row stays to be saved again.
   * Null when the school types its numbers.
   */
  async nextNumbers(scope: DataScope, count: number): Promise<string[] | null> {
    const schoolId = requireSchoolId(scope);
    if (count <= 0) return [];
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('admission-number'), hashtext(${schoolId}))`,
      );
      const first = await nextFreeAdmissionNumber(tx, scope, schoolId);
      if (first === null) return null;
      const out = [first];
      let candidate = first;
      while (out.length < count) {
        candidate = incrementAdmissionNumber(candidate);
        // One read for the next stretch instead of one per number.
        const stretch = [candidate];
        for (let i = 1; i < count - out.length + 10; i += 1) stretch.push(incrementAdmissionNumber(stretch[i - 1]!));
        const taken = await tx
          .select({ n: students.admissionNumber })
          .from(students)
          .where(
            and(
              eq(students.organizationId, scope.organizationId),
              eq(students.schoolId, schoolId),
              inArray(students.admissionNumber, stretch),
            ),
          );
        const used = new Set(taken.map((t) => t.n));
        for (const n of stretch) {
          if (out.length >= count) break;
          if (!used.has(n)) out.push(n);
        }
        candidate = stretch[stretch.length - 1]!;
      }
      return out;
    });
  }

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
        const next = await nextFreeAdmissionNumber(tx, scope, schoolId);
        if (next === null) {
          throw refuse(
            "BAD_REQUEST",
            "Type the admission number. This school gives admission numbers by hand.",
          );
        }
        admissionNumber = next;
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
