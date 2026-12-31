import { requireSchoolId } from "./academic.service";
import {
  formatAdmissionNumber,
  incrementAdmissionNumber,
  splitAdmissionNumber,
} from "./admission-number";
import { clampToSession, enrollmentService } from "./enrollment.service";
import { feesBillingService } from "./fees-billing.service";
import { guardianService } from "./guardian.service";
import { inHalves } from "./in-halves";
import { refuse } from "./service-error";
import { assertAdmissionNumbersFree, assertStudentDates, studentService } from "./student.service";
import { invalidateUserAuthCache, type DataScope } from "@repo/authz";
import type {
  AdmissionNumberSettings,
  AdmitStudentInput,
  AdmitStudentOutput,
  PossibleDuplicate,
} from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, schools, students } from "@repo/db/schema";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";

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
          sql`lower(trim(${students.admissionNumber})) = ${candidate.toLowerCase()}`,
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

/** Students admitted in one save (ADR-124). */
const ADMIT_GROUP = 25;

/** One student of a batch; `key` is the caller's own name for the row. */
export type AdmitItem = {
  key: string;
  student: AdmitStudentInput["student"];
  sectionId: string;
  rollNumber: string | null;
  isNewAdmission: boolean | null;
  guardian: NonNullable<AdmitStudentInput["guardians"]>[number] | null;
};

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
    input: { firstName: string; lastName: string; dateOfBirth: string; aadhaarNumber?: string | null },
  ): Promise<PossibleDuplicate[]> {
    const schoolId = requireSchoolId(scope);
    const sameAadhaar = input.aadhaarNumber
      ? sql<boolean>`coalesce(${students.aadhaarNumber} = ${input.aadhaarNumber}, false)`
      : sql<boolean>`false`;
    return db
      .select({
        id: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        dateOfBirth: students.dateOfBirth,
        sameAadhaar,
      })
      .from(students)
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
          or(
            sameAadhaar,
            and(
              eq(students.dateOfBirth, input.dateOfBirth),
              sql`lower(trim(${students.firstName})) = lower(${input.firstName.trim()})`,
              sql`lower(trim(${students.lastName})) = lower(${input.lastName.trim()})`,
            ),
          ),
        ),
      )
      .orderBy(students.admissionNumber)
      .limit(10);
  }

  /**
   * The next `count` free admission numbers for students saved together, under
   * the school's number lock, so nobody else is given one before this
   * transaction ends. `avoid` holds numbers typed for others in the same batch.
   * Null when the school types its numbers.
   */
  private async nextNumbers(
    tx: Tx,
    scope: DataScope,
    schoolId: string,
    count: number,
    avoid: Set<string>,
  ): Promise<string[] | null> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('admission-number'), hashtext(${schoolId}))`,
    );
    const first = await nextFreeAdmissionNumber(tx, scope, schoolId);
    if (first === null) return null;
    const out: string[] = [];
    let candidate = first;
    while (out.length < count) {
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
            inArray(sql`lower(trim(${students.admissionNumber}))`, stretch.map((n) => n.toLowerCase())),
          ),
        );
      const used = new Set(taken.map((t) => t.n.trim().toLowerCase()));
      for (const n of stretch) {
        if (out.length >= count) break;
        if (!used.has(n.toLowerCase()) && !avoid.has(n.toLowerCase())) out.push(n);
      }
      candidate = incrementAdmissionNumber(stretch[stretch.length - 1]!);
    }
    return out;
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

  /**
   * `admit` for many students of one class, up to 25 in one save (ADR-124): the
   * same checks and the same rows, one trip to the database per step instead of
   * per step per student. A group that fails is tried in halves, down to the one
   * student it stops at, whose reason is returned; everybody else is saved.
   * `student-add-many.integration.test.ts` compares the two.
   *
   * `claim` runs first inside each save and returns the keys still there to be
   * saved. The rest were taken by somebody else and are reported in `gone`.
   */
  async admitMany(
    scope: DataScope,
    actorUserId: string,
    at: { academicYearId: string; classId: string },
    items: AdmitItem[],
    claim?: (tx: Tx, keys: string[]) => Promise<Set<string>>,
  ): Promise<{
    saved: { key: string; student: AdmitStudentOutput["student"] }[];
    failed: { key: string; error: unknown }[];
    gone: string[];
  }> {
    const saved: { key: string; student: AdmitStudentOutput["student"] }[] = [];
    const failed: { key: string; error: unknown }[] = [];
    const gone: string[] = [];
    // A blank number must not take one typed further down the same sheet.
    const typed = new Set(items.map((i) => i.student.admissionNumber?.trim().toLowerCase() ?? "").filter(Boolean));
    const enrolled: string[] = [];

    await inHalves(
      items,
      ADMIT_GROUP,
      async (group) => {
        const done = await db.transaction((tx) => this.admitTogether(tx, scope, actorUserId, at, group, typed, claim));
        saved.push(...done.saved);
        gone.push(...done.gone);
        enrolled.push(...done.enrollmentIds);
        await Promise.all(done.logins.map((id) => invalidateUserAuthCache(id)));
      },
      (item, error) => failed.push({ key: item.key, error }),
    );
    await feesBillingService.billManyIfReady(scope, at, enrolled, actorUserId);
    return { saved, failed, gone };
  }

  /** One group of `admitMany`: all of them or none. */
  private async admitTogether(
    tx: Tx,
    scope: DataScope,
    actorUserId: string,
    at: { academicYearId: string; classId: string },
    group: AdmitItem[],
    typed: Set<string>,
    claim?: (tx: Tx, keys: string[]) => Promise<Set<string>>,
  ) {
    const schoolId = requireSchoolId(scope);
    const here = claim ? await claim(tx, group.map((g) => g.key)) : null;
    const items = here ? group.filter((g) => here.has(g.key)) : group;
    const gone = here ? group.filter((g) => !here.has(g.key)).map((g) => g.key) : [];
    if (items.length === 0) return { saved: [], gone, enrollmentIds: [], logins: [] };
    for (const item of items) assertStudentDates(item.student);

    await assertAdmissionNumbersFree(
      tx,
      scope,
      schoolId,
      items.map((i) => i.student.admissionNumber?.trim() ?? "").filter(Boolean),
    );
    const blank = items.filter((i) => !i.student.admissionNumber?.trim());
    const numbers = blank.length > 0 ? await this.nextNumbers(tx, scope, schoolId, blank.length, typed) : [];
    if (!numbers) {
      throw refuse(
        "BAD_REQUEST",
        "Type the admission number. This school gives admission numbers by hand.",
      );
    }
    const given = new Map(blank.map((b, i) => [b.key, numbers[i]!]));
    const numberOf = (i: AdmitItem) => given.get(i.key) ?? i.student.admissionNumber!.trim();

    const made = await tx
      .insert(students)
      .values(
        items.map((i) => ({
          ...i.student,
          admissionNumber: numberOf(i),
          organizationId: scope.organizationId,
          schoolId,
        })),
      )
      .returning();
    // The admission number is the school's own key, so it finds each row again.
    const byNumber = new Map(made.map((m) => [m.admissionNumber, m]));
    const pairs = items.map((item) => {
      const student = byNumber.get(numberOf(item));
      if (!student) throw new Error("Failed to create student.");
      return { item, student };
    });

    const enrollments = await enrollmentService.createEnrollments(
      tx,
      scope,
      at,
      pairs.map(({ item, student }) => ({
        studentId: student.id,
        sectionId: item.sectionId,
        rollNumber: item.rollNumber,
        isNewAdmission: item.isNewAdmission,
        admissionDate: item.student.admissionDate ?? null,
      })),
    );
    const logins = await guardianService.addFirstGuardians(
      tx,
      scope,
      actorUserId,
      pairs.flatMap(({ item, student }) => (item.guardian ? [{ student, guardian: item.guardian }] : [])),
    );
    return {
      saved: pairs.map(({ item, student }) => ({ key: item.key, student })),
      gone,
      enrollmentIds: [...enrollments.values()].map((e) => e.id),
      logins,
    };
  }
}

export const admissionService = new AdmissionService();
