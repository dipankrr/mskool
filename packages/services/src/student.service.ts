import { moneySave } from "./fees-guard";
import { feesBillingService } from "./fees-billing.service";
import { feeHeldSql } from "./fees-hold";
import { dueNowMonthEnd, dueNowSql } from "./fees-dashboard.service";
import { attendanceDaysSql, attendancePercentSql, loadAttendanceSoFarContext } from "./attendance-to-date";
import { storageService } from "./storage.service";
import {
  atSchoolLevel,
  requireSchoolId,
} from "./academic.service";
import { ENROLLED_STATUSES, LEFT_STATUSES, todayInIst } from "./enrollment-status";
import { refuse } from "./service-error";
import {
  assertStillOpen,
  classCorrectionBlocker,
  clearSubjectChoices,
  enrollmentService,
} from "./enrollment.service";
import { rollKey, rollKeySql } from "./same-name";
import { giveOpenHomework } from "./homework-joiners";
import { portalAccessService } from "./portal-access.service";
import {
  escapeLike,
  invalidateUserAuthCache,
  scopeWhere,
  type DataScope,
  type ScopeColumns,
} from "@repo/authz";
import type {
  ParentContact,
  CreateStudentInput,
  StudentRosterInput,
  StudentRosterOutput,
  StudentRosterRow,
  StudentRosterSummary,
  StudentRosterSummaryInput,
  UpdateStudentInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import { mainParents } from "./parent-contact";
import {
  academicYears,
  authzAuditLog,
  classes,
  dailyAttendanceStatus,
  guardians,
  sections,
  studentEnrollments,
  studentGuardians,
  studentPhotos,
  students,
} from "@repo/db/schema";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

/**
 * STUDENTS — the identity registry. Written once at admission; a student's
 * class, section, and roll number live on `student_enrollments` (the year
 * anchor), never here. Phase 2's admission slice gives this service its CRUD;
 * it entered life with only the B6 resolution adapter (S4.2).
 *
 * Knows nothing about HTTP. The staff track takes a DataScope as a REQUIRED
 * argument and filters by it (hard rule 1); input types come from
 * `@repo/contracts`.
 *
 * **Scope shape: SCHOOL-level, `atSchoolLevel` widening.** The students table
 * has no class or section columns — those belong to the year anchor — so a
 * section-scoped teacher listing students is asking about the school's
 * registry, the same entity-shape reasoning as academic years (documented in
 * academic.service.ts). The ROSTER — "the students of 6-A this year" — is an
 * ENROLLMENT query (enrollment.service), where the class dimension is real
 * and no widening happens.
 *
 * NOT in the scope tree — no `scope_nodes` row (hard rule 12 names
 * school/class/section only). Carries the denormalised `organizationId` +
 * `schoolId` for `scopeWhere` like every academic table.
 *
 * Scope columns are per-TABLE (the S2.4 lesson): `scopeWhere` compiles the
 * columns it is handed into that query's SQL.
 */

const STUDENT_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: students.organizationId,
  schoolId: students.schoolId,
} as const;

const ROSTER_PAGE_SIZE = 50;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A birth date or an admission date can't be in the future. Any past
 * admission date is fine: it is the real date the school admitted them, which
 * can be years before the session they are being placed in.
 */
export function assertStudentDates(input: {
  dateOfBirth?: string | null;
  admissionDate?: string | null;
}) {
  const today = todayInIst();
  if (input.dateOfBirth && input.dateOfBirth > today) {
    throw refuse("BAD_REQUEST", "The date of birth can't be in the future. Check the year.");
  }
  if (input.admissionDate && input.admissionDate > today) {
    throw refuse("BAD_REQUEST", "The admission date can't be in the future.");
  }
  if (input.dateOfBirth && input.dateOfBirth < OLDEST_BIRTH_DATE) {
    throw refuse("BAD_REQUEST", "The date of birth is too long ago. Check the year.");
  }
  if (input.dateOfBirth && input.admissionDate && input.admissionDate <= input.dateOfBirth) {
    throw refuse("BAD_REQUEST", "The admission date is before the student was born. Check both dates.");
  }
}

const OLDEST_BIRTH_DATE = "1950-01-01";

/**
 * The same checks for a correction. Only a date that is being changed is
 * judged, with the other one as it stands, so an old record with a wrong date
 * can still have its phone number corrected.
 */
function assertChangedDates(
  before: { dateOfBirth: string; admissionDate: string | null },
  patch: UpdateStudentInput,
) {
  const dateOfBirth = patch.dateOfBirth ?? before.dateOfBirth;
  const admissionDate = patch.admissionDate ?? before.admissionDate;
  if (dateOfBirth === before.dateOfBirth && admissionDate === before.admissionDate) return;
  assertStudentDates({ dateOfBirth, admissionDate });
}

/**
 * Admission numbers that are free at this branch, however they are typed: X100
 * and x100 are one number on paper. The unique index stops exact repeats; saves
 * that type a number share the lock the automatic ones take.
 */
export async function assertAdmissionNumbersFree(
  tx: Tx,
  scope: DataScope,
  schoolId: string,
  numbers: string[],
  exceptStudentId?: string,
) {
  if (numbers.length === 0) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admission-number'), hashtext(${schoolId}))`);
  const keys = numbers.map((n) => n.trim().toLowerCase());
  const [taken] = await tx
    .select({ n: students.admissionNumber })
    .from(students)
    .where(
      and(
        eq(students.organizationId, scope.organizationId),
        eq(students.schoolId, schoolId),
        inArray(sql`lower(trim(${students.admissionNumber}))`, keys),
        exceptStudentId ? ne(students.id, exceptStudentId) : undefined,
      ),
    )
    .limit(1);
  const repeated = keys.find((k, i) => keys.indexOf(k) !== i);
  const number = taken?.n ?? numbers.find((n) => n.trim().toLowerCase() === repeated)?.trim();
  if (number) {
    throw refuse(
      "CONFLICT",
      `Admission number ${number} is already used at this branch. Admission numbers are never reused — check the record, or issue the next number.`,
    );
  }
}

const yearEnrollment = () => alias(studentEnrollments, "year_enrollment");
type YearEnrollment = ReturnType<typeof yearEnrollment>;

/**
 * Whole-school staff see the whole register. Anyone limited to a class or
 * section sees only the students placed in it this year. Empty scopes match
 * nobody.
 */
function studentsWithin(scopes: DataScope[], year: YearEnrollment): SQL {
  const broad = scopes.filter((scope) => !scope.classId && !scope.sectionId);
  const narrow = scopes.filter((scope) => scope.classId || scope.sectionId);
  return (
    or(
      broad.length > 0 ? scopeWhere(broad, STUDENT_SCOPE_COLUMNS) : undefined,
      narrow.length > 0
        ? scopeWhere(narrow, {
            organizationId: year.organizationId,
            schoolId: year.schoolId,
            classId: year.classId,
            sectionId: year.sectionId,
          })
        : undefined,
    ) ?? sql`false`
  );
}

/**
 * The grants behind the web desk list's attendance and dues (2026-12):
 * `attendance:read` and `fee_report:read` within the addressed branch. Empty
 * means the caller lacks it: the figure is null and its filter is ignored.
 */
export type RosterFigureScopes = { attendance: DataScope[]; fees: DataScope[] };
const NO_FIGURES: RosterFigureScopes = { attendance: [], fees: [] };

/** `123412341234` → `XXXX XXXX 1234`: the desk list never sends the whole number. */
export function maskAadhaar(value: string | null): string | null {
  const digits = value?.replace(/\D/g, "") ?? "";
  if (digits.length < 4) return null;
  return `XXXX XXXX ${digits.slice(-4)}`;
}

/**
 * Each student's attendance so far and fees due now, as SQL on the roster's
 * row, each with the students whose figure this caller may read. Null when the
 * caller holds no grant for it (or the year is not found).
 */
type RosterFigures = {
  attendance: {
    visible: SQL;
    percent: SQL<number | null>;
    days: SQL<StudentRosterRow["attendanceDays"]>;
    /** Today's mark. Null when today is outside the selected session. */
    today: SQL<StudentRosterRow["todayStatus"]> | null;
  } | null;
  fees: { visible: SQL; amount: SQL<string>; oldestDueDate: SQL<string | null> } | null;
};

async function rosterFigures(
  scopes: DataScope[],
  academicYearId: string,
  figureScopes: RosterFigureScopes,
  year: YearEnrollment,
): Promise<RosterFigures> {
  const none: RosterFigures = { attendance: null, fees: null };
  if (figureScopes.attendance.length === 0 && figureScopes.fees.length === 0) return none;
  const organizationId = scopes[0]?.organizationId;
  if (!organizationId) return none;
  const [session] = await db
    .select({
      schoolId: academicYears.schoolId,
      startDate: academicYears.startDate,
      endDate: academicYears.endDate,
    })
    .from(academicYears)
    .where(and(eq(academicYears.id, academicYearId), eq(academicYears.organizationId, organizationId)));
  if (!session) return none;

  const attendanceContext =
    figureScopes.attendance.length > 0
      ? await loadAttendanceSoFarContext(db, { schoolId: session.schoolId, academicYearId })
      : null;
  const dues =
    figureScopes.fees.length > 0
      ? dueNowSql(students.id, academicYearId, dueNowMonthEnd(session))
      : null;
  const today = todayInIst();
  return {
    attendance: attendanceContext
      ? {
          visible: studentsWithin(figureScopes.attendance, year),
          percent: attendancePercentSql(attendanceContext, students.id),
          days: attendanceDaysSql(attendanceContext, students.id),
          today:
            session.startDate <= today && today <= session.endDate
              ? sql<StudentRosterRow["todayStatus"]>`(select ${dailyAttendanceStatus.status} from ${dailyAttendanceStatus} where ${dailyAttendanceStatus.studentId} = ${students.id} and ${dailyAttendanceStatus.academicYearId} = ${academicYearId} and ${dailyAttendanceStatus.date} = ${today})`
              : null,
        }
      : null,
    fees: dues ? { visible: studentsWithin(figureScopes.fees, year), ...dues } : null,
  };
}

/** The first day of this month in India, for "New this month". */
function firstOfThisMonth(): string {
  return `${todayInIst().slice(0, 7)}-01`;
}

/**
 * The register with each student's enrollment attached: the selected year's row,
 * and their latest row for telling where they stand now. Every roster view is
 * this one query plus a filter, so the tab and its counts can't disagree.
 */
function rosterSource(scopes: DataScope[], academicYearId: string) {
  const year = yearEnrollment();
  const latestRow = alias(studentEnrollments, "latest_row");
  const latest = db
    .select({
      id: latestRow.id,
      classId: latestRow.classId,
      sectionId: latestRow.sectionId,
      rollNumber: latestRow.rollNumber,
      enrollmentStatus: latestRow.enrollmentStatus,
      leftOn: latestRow.leftOn,
    })
    .from(latestRow)
    .innerJoin(academicYears, eq(academicYears.id, latestRow.academicYearId))
    .where(eq(latestRow.studentId, students.id))
    .orderBy(desc(academicYears.startDate))
    .limit(1)
    .as("latest");

  const scopeFilter = studentsWithin(scopes, year);

  // A removed guardian (relation closed with `endedOn`) no longer counts, as on the profile.
  const hasGuardian = sql<boolean>`exists (select 1 from ${studentGuardians} where ${studentGuardians.studentId} = ${students.id} and ${studentGuardians.endedOn} is null)`;
  const views: Record<StudentRosterInput["view"], SQL | undefined> = {
    current: inArray(year.enrollmentStatus, [...ENROLLED_STATUSES]),
    notPlaced: and(eq(students.status, "active"), isNull(year.id)),
    left: and(
      eq(students.status, "inactive"),
      or(isNull(latest.id), inArray(latest.enrollmentStatus, [...LEFT_STATUSES])),
    ),
    alumni: eq(latest.enrollmentStatus, "graduated"),
    all: undefined,
  };

  return { year, latest, scopeFilter, hasGuardian, views, academicYearId };
}

type RosterSource = Omit<ReturnType<typeof rosterSource>, "academicYearId">;

/**
 * The roster's admission day. Older records carry none; the profile then shows
 * the enrolment day, so the list (column, sort, filters, counts) uses the
 * first enrolment day the same way. Except for someone typed in as already
 * studying here: that enrolment day is only when the office typed them, so the
 * day is unknown, not "this month".
 */
const admissionDay = sql<string | null>`coalesce(${students.admissionDate}, (select case when e.is_new_admission is false then null else e.enrollment_date end from ${studentEnrollments} e where e.student_id = ${students.id} order by e.enrollment_date, e.created_at limit 1))`;

/**
 * A typed full name ("Harsh Kulkarni", "Harsh Vardhan Kulkarni") matches too,
 * not only one name part at a time.
 */
function fullNameMatches(pattern: string): SQL[] {
  return [
    ilike(sql`concat_ws(' ', ${students.firstName}, ${students.lastName})`, pattern),
    ilike(sql`concat_ws(' ', ${students.firstName}, ${students.middleName}, ${students.lastName})`, pattern),
  ];
}

/** Fewer digits than this match too many phones to be a search. */
const PHONE_SEARCH_MIN_DIGITS = 4;

/**
 * A typed phone number, or part of one, against the student's phone
 * and their current guardians' phones. Nothing unless the text is a number.
 * Compared on digits, without +91, 91 or 0 in front on either side. What is left
 * after a typed prefix must start the number, so "0980…" can't match mid-number.
 */
function phoneMatches(q: string): SQL[] {
  const typed = q.replace(/[\s\-()[\]]/g, "").replace(/^\+/, "");
  if (!/^\d+$/.test(typed) || typed.length < PHONE_SEARCH_MIN_DIGITS) return [];
  const afterPrefix = /^(?:91|0)(\d+)$/.exec(typed)?.[1] ?? "";

  const matches = (phone: SQLWrapper) => {
    const number = sql`regexp_replace(regexp_replace(${phone}, '[^0-9]', '', 'g'), '^(91|0)([0-9]{10})$', '\\2')`;
    return afterPrefix.length >= PHONE_SEARCH_MIN_DIGITS
      ? sql`(${number} like ${`%${typed}%`} or ${number} like ${`${afterPrefix}%`})`
      : sql`${number} like ${`%${typed}%`}`;
  };
  return [
    matches(students.phone),
    sql`exists (select 1 from ${studentGuardians} inner join ${guardians} on ${guardians.id} = ${studentGuardians.guardianId} where ${studentGuardians.studentId} = ${students.id} and ${studentGuardians.endedOn} is null and ${matches(guardians.phone)})`,
  ];
}

/** The whole roll number, where "7" and "07" are the same number. */
function rollNumberIs(column: SQLWrapper, typed: string): SQL {
  return /^\d+$/.test(typed)
    ? sql`(${column} ~ '^[0-9]+$' and ltrim(${column}, '0') = ${typed.replace(/^0+/, "")})`
    : sql`${column} = ${typed}`;
}

/**
 * The list's conditions and order, shared by the paged list and the ID-card print,
 * so a printed list is exactly the list the screen showed. Both queries join the
 * selected year, the latest row, the class, the section and the photo the same way.
 */
function rosterQueryParts(
  { year, latest, scopeFilter, hasGuardian, views }: RosterSource,
  input: Omit<StudentRosterInput, "limit" | "cursor">,
  figures: RosterFigures = { attendance: null, fees: null },
) {
  const classId = sql<string | null>`case when ${year.id} is not null then ${year.classId} else ${latest.classId} end`;
  const sectionId = sql<string | null>`case when ${year.id} is not null then ${year.sectionId} else ${latest.sectionId} end`;
  const rollNumber = sql<string | null>`case when ${year.id} is not null then ${year.rollNumber} else ${latest.rollNumber} end`;
  const pattern = input.q ? `%${escapeLike(input.q)}%` : null;

  const byClass: SQL[] = [
    sql`${classes.numericOrder} asc nulls last`,
    sql`${sections.name} asc nulls last`,
    sql`nullif(regexp_replace(${rollNumber}, '\\D', '', 'g'), '')::numeric asc nulls last`,
    asc(students.firstName),
    asc(students.lastName),
  ];
  const orderBy: Record<StudentRosterInput["sort"], SQL[]> = {
    class: byClass,
    name: [asc(students.firstName), asc(students.lastName)],
    newest: [
      sql`${admissionDay} desc nulls last`,
      desc(students.createdAt),
    ],
    match: input.q
      ? [
          sql`case
            when concat_ws(' ', ${students.firstName}, ${students.middleName}, ${students.lastName}) ilike ${`${escapeLike(input.q)}%`} then 0
            when ${or(...fullNameMatches(pattern ?? ""))} then 1
            else 2 end`,
          ...byClass,
        ]
      : byClass,
  };

  const where = and(
    scopeFilter,
    views[input.view],
    pattern
      ? or(
          ilike(students.firstName, pattern),
          ilike(students.middleName, pattern),
          ilike(students.lastName, pattern),
          ilike(students.admissionNumber, pattern),
          ...fullNameMatches(pattern),
          ...phoneMatches(input.q ?? ""),
        )
      : undefined,
    input.rollNumber ? rollNumberIs(year.rollNumber, input.rollNumber) : undefined,
    input.classId ? eq(year.classId, input.classId) : undefined,
    input.sectionId ? eq(year.sectionId, input.sectionId) : undefined,
    input.gender ? eq(students.gender, input.gender) : undefined,
    input.admissionYear
      ? sql`extract(year from ${admissionDay}) = ${input.admissionYear}`
      : undefined,
    input.noSection
      ? and(inArray(year.enrollmentStatus, [...ENROLLED_STATUSES]), isNull(year.sectionId))
      : undefined,
    input.noGuardian ? sql`not ${hasGuardian}` : undefined,
    input.noPhoto ? isNull(studentPhotos.id) : undefined,
    input.studentId ? eq(students.id, input.studentId) : undefined,
    input.admittedFrom ? gte(admissionDay, input.admittedFrom) : undefined,
    // Filters on figures the caller may not read are ignored, never refused.
    input.hasDues && figures.fees
      ? and(figures.fees.visible, sql`${figures.fees.amount} > 0`)
      : undefined,
    input.attendanceBelow !== undefined && figures.attendance
      ? and(
          figures.attendance.visible,
          sql`${figures.attendance.percent} < ${input.attendanceBelow}`,
        )
      : undefined,
  );

  return { classId, sectionId, rollNumber, where, orderBy: orderBy[input.sort] };
}

/** Where a child who left this session comes back to, and with which roll number. */
async function rejoinPlace(
  tx: Tx,
  schoolId: string,
  row: typeof studentEnrollments.$inferSelect,
  chosen: { classId?: string; sectionId?: string },
): Promise<{ classId: string; sectionId: string | null; rollNumber: string | null }> {
  const classId = chosen.classId ?? row.classId;
  const [cls] = await tx
    .select({ isActive: classes.isActive })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.schoolId, schoolId)));
  if (!cls?.isActive) {
    throw refuse(
      "CONFLICT",
      chosen.classId
        ? "That class has been retired. Choose a class the school still runs."
        : "Their old class has been retired. Choose the class they are joining.",
    );
  }
  if (classId !== row.classId) {
    const blocker = await classCorrectionBlocker(tx, row, false);
    if (blocker) {
      throw refuse("CONFLICT", `${blocker} Bring them back into their old class first, then move them from their record.`);
    }
  }

  // Their old section only fits their old class, and only while it is open.
  const wanted = chosen.sectionId ?? (classId === row.classId ? row.sectionId : null);
  if (!wanted) return { classId, sectionId: null, rollNumber: null };
  // Locked, so nobody takes the roll number between the check and the save.
  const [section] = await tx
    .select({ status: sections.status, classId: sections.classId, academicYearId: sections.academicYearId })
    .from(sections)
    .where(and(eq(sections.id, wanted), eq(sections.schoolId, schoolId)))
    .for("update");
  const fits =
    section?.status === "active" && section.classId === classId && section.academicYearId === row.academicYearId;
  if (!fits) {
    if (chosen.sectionId) throw refuse("CONFLICT", "That section isn't open for this class. Choose another section.");
    return { classId, sectionId: null, rollNumber: null };
  }
  const roll = wanted === row.sectionId ? row.rollNumber : null;
  if (!roll) return { classId, sectionId: wanted, rollNumber: null };
  const [holder] = await tx
    .select({ id: studentEnrollments.id })
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.sectionId, wanted),
        ne(studentEnrollments.id, row.id),
        inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        eq(rollKeySql(studentEnrollments.rollNumber), rollKey(roll)),
      ),
    )
    .limit(1);
  return { classId, sectionId: wanted, rollNumber: holder ? null : roll };
}

export class StudentService {
  /**
   * Admits a student into the registry. No parent FKs and no scope node, so
   * no parent re-read: both tenancy columns come from the caller's scope, not
   * the input. The admission number must be free at the branch.
   */
  async createStudent(
    scope: DataScope,
    input: CreateStudentInput,
    /** The admission's transaction, when this is part of one save. */
    tx?: Tx,
  ): Promise<typeof students.$inferSelect> {
    const schoolId = requireSchoolId(scope);
    assertStudentDates(input);

    if (!tx) return db.transaction((own) => this.createStudent(scope, input, own));
    await assertAdmissionNumbersFree(tx, scope, schoolId, [input.admissionNumber]);

    const [student] = await tx
      .insert(students)
      .values({
        ...input,
        organizationId: scope.organizationId,
        schoolId,
      })
      .returning();

    if (!student) {
      throw new Error("Failed to create student.");
    }

    return student;
  }

  /**
   * The school's ACTIVE students. Takes the PLURAL scopes (a user may hold
   * grants in several branches). Active only: the registry's inactive rows
   * are history (hard rule 2), not options for tomorrow's admission form —
   * the same reasoning as the subject catalogue's list.
   *
   * `q` is an optional text search across name parts and the admission
   * number — the one lookup a front desk actually performs ("the Sharma
   * child, admission DEMO-00…"). Deactivated students stay findable by id
   * (see `getStudentById`) but not by search: a leaving student should not
   * surface in an admission officer's picker.
   */
  async listStudents(scopes: DataScope[], q?: string) {
    return db
      .select()
      .from(students)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), STUDENT_SCOPE_COLUMNS),
          eq(students.status, "active"),
          q
            ? (() => {
                // Escape wildcards first: q:"%" must match nothing, not the
                // whole register.
                const pattern = `%${escapeLike(q)}%`;
                return or(
                  ilike(students.firstName, pattern),
                  ilike(students.middleName, pattern),
                  ilike(students.lastName, pattern),
                  ilike(students.admissionNumber, pattern),
                  ...fullNameMatches(pattern),
                );
              })()
            : undefined,
        ),
      )
      .orderBy(asc(students.lastName), asc(students.firstName));
  }

  /**
   * The bulk-photo matcher's read: active students whose admission number is
   * in the uploaded set, with the CURRENT YEAR's enrollment facts (class,
   * section, roll) so the review grid shows who each file is about. LEFT
   * joins throughout — a student admitted but not yet enrolled/sectioned in
   * the anchor year still matches (her card facts render empty, the same
   * honesty as the print path). School-level clipped exactly like the
   * register list — a foreign branch's admission number is indistinguishable
   * from a name nobody uploaded. Bounded by the contract's 500-name cap.
   */
  async listByAdmissions(
    scope: DataScope,
    academicYearId: string,
    admissions: string[],
  ) {
    if (admissions.length === 0) return [];
    return db
      .select({
        student: students,
        rollNumber: studentEnrollments.rollNumber,
        className: classes.name,
        sectionName: sections.name,
      })
      .from(students)
      .leftJoin(
        studentEnrollments,
        and(
          eq(studentEnrollments.studentId, students.id),
          eq(studentEnrollments.academicYearId, academicYearId),
        ),
      )
      .leftJoin(classes, eq(studentEnrollments.classId, classes.id))
      .leftJoin(sections, eq(studentEnrollments.sectionId, sections.id))
      .where(
        and(
          scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS),
          eq(students.status, "active"),
          inArray(students.admissionNumber, admissions),
        ),
      )
      .orderBy(asc(students.admissionNumber));
  }

  /**
   * Reads one student. No active filter, unlike the list: a student who left
   * must still resolve for the enrollments, fee rows, and documents that
   * reference her (hard rule 2 — the registry is history, not a larder).
   */
  async getStudentById(scope: DataScope, studentId: string) {
    const [student] = await db
      .select()
      .from(students)
      .where(
        and(
          eq(students.id, studentId),
          scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS),
        ),
      );

    return student ?? null;
  }

  /**
   * Demographics and contact details are correctable; identity is not (the
   * contract omits the admission number and the status — see its docstring).
   */
  async updateStudent(
    scope: DataScope,
    studentId: string,
    input: UpdateStudentInput,
  ) {
    const where = and(eq(students.id, studentId), scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS));
    const [before] = await db
      .select({ dateOfBirth: students.dateOfBirth, admissionDate: students.admissionDate })
      .from(students)
      .where(where);
    if (!before) return null;
    assertChangedDates(before, input);
    const [student] = await db.update(students).set(input).where(where).returning();

    return student ?? null;
  }

  /** `updateStudent` for several students in one save (ADR-125): all of them or none. */
  async updateStudents(scope: DataScope, rows: { studentId: string; patch: UpdateStudentInput }[]) {
    await db.transaction(async (tx) => {
      const dated = rows.filter((row) => row.patch.dateOfBirth || row.patch.admissionDate);
      const before = dated.length
        ? await tx
            .select({ id: students.id, dateOfBirth: students.dateOfBirth, admissionDate: students.admissionDate })
            .from(students)
            .where(inArray(students.id, dated.map((row) => row.studentId)))
        : [];
      const beforeOf = new Map(before.map((b) => [b.id, b]));
      for (const row of dated) {
        const was = beforeOf.get(row.studentId);
        if (was) assertChangedDates(was, row.patch);
      }
      const done = await Promise.all(
        rows.map((row) =>
          tx
            .update(students)
            .set(row.patch)
            .where(and(eq(students.id, row.studentId), scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS)))
            .returning({ id: students.id }),
        ),
      );
      if (done.some((d) => d.length === 0)) throw refuse("NOT_FOUND", "Student not found.");
    });
  }

  /**
   * The registry's soft delete (hard rule 2): the student becomes `inactive`,
   * and every enrollment, fee row, and result keeps pointing at her. An open
   * enrollment closes first, because the database refuses an inactive student
   * whose latest enrollment says otherwise (ADR-057).
   */
  async deactivateStudent(scope: DataScope, studentId: string, actorUserId: string) {
    const result = await moneySave("deactivate a student", requireSchoolId(scope), async (tx, touch) => {
      touch(studentId);
      const [found] = await tx
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            eq(students.id, studentId),
            scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS),
          ),
        );
      if (!found) return null;

      // Every open one: a child already placed in the next session has two.
      const open = await tx
        .select({ id: studentEnrollments.id })
        .from(studentEnrollments)
        .innerJoin(academicYears, eq(academicYears.id, studentEnrollments.academicYearId))
        .where(
          and(
            eq(studentEnrollments.studentId, studentId),
            inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          ),
        )
        .orderBy(asc(academicYears.startDate));
      for (const enrollment of open) {
        await tx
          .update(studentEnrollments)
          .set({
            enrollmentStatus: "withdrawn",
            leftOn: todayInIst(),
            leavingReason: "Student record was deactivated",
            leftBy: actorUserId,
          })
          .where(eq(studentEnrollments.id, enrollment.id));
        // The same as marking them left: months after today stop being owed.
        await feesBillingService.cancelDuesAfterLeaving(tx, enrollment.id, todayInIst());
      }

      const [student] = await tx
        .update(students)
        .set({ status: "inactive" })
        .where(eq(students.id, studentId))
        .returning();
      // The family app stops showing the child; a rejoin switches it back on.
      const pausedUserIds = await portalAccessService.pauseForStudent(
        tx,
        scope.organizationId,
        actorUserId,
        studentId,
        "Student record was deactivated.",
      );
      return { student: student ?? null, pausedUserIds };
    });
    if (!result) return null;
    await Promise.all(result.pausedUserIds.map((userId) => invalidateUserAuthCache(userId)));
    return result.student;
  }

  /**
   * Corrects a typed admission number. The record is keyed by its id, so
   * nothing else moves; a number another student already holds is refused by
   * `students_school_admission_number_uq`. The number is one of the facts a
   * family proves to claim their login, so the change is audited with the old
   * and new values. Printed ID cards carry the old number until reprinted.
   */
  async changeAdmissionNumber(
    scope: DataScope,
    actorUserId: string,
    studentId: string,
    rawNumber: string,
  ) {
    const admissionNumber = rawNumber.trim();
    if (!admissionNumber) {
      throw refuse("BAD_REQUEST", "Enter the admission number.");
    }
    return db.transaction(async (tx) => {
      const [found] = await tx
        .select({ admissionNumber: students.admissionNumber })
        .from(students)
        .where(
          and(eq(students.id, studentId), scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS)),
        );
      if (!found) return null;
      if (found.admissionNumber === admissionNumber) {
        throw refuse("BAD_REQUEST", "That is already their admission number.");
      }
      await assertAdmissionNumbersFree(tx, scope, requireSchoolId(scope), [admissionNumber], studentId);
      const [student] = await tx
        .update(students)
        .set({ admissionNumber })
        .where(eq(students.id, studentId))
        .returning();
      await tx.insert(authzAuditLog).values({
        organizationId: scope.organizationId,
        action: "student_admission_number_changed",
        actorUserId,
        scopeId: studentId,
        permission: "student:update",
        details: { studentId, from: found.admissionNumber, to: admissionNumber },
      });
      return student ?? null;
    });
  }

  /**
   * Brings back a student who left. Graduating isn't a departure to undo, so it
   * stays with the promotion flow.
   *
   * Left during the school's current session (or the school has none): their
   * row reopens and the departure is filed in its history; the database moves
   * the student back to `active`. If their section has been closed since, they
   * come back without one (admitted), to be placed again. If their roll number
   * was given to someone else, they come back without a number. A `classId`
   * other than their old class puts them there instead, unless fees or marks
   * tie this session to the old class; a retired old class asks for one.
   *
   * Left in an earlier session: they join the CURRENT session as a new row, in
   * their old class if the school still runs it, or in `classId` when given.
   * A retired old class with no `classId` is refused, asking for a class. The
   * new row goes through the enrollment checks, then billing as an admission.
   *
   * Family links paused when they left switch back on (see
   * `portalAccessService.resumeForStudent`).
   */
  async rejoinStudent(
    scope: DataScope,
    studentId: string,
    actorUserId: string | null = null,
    placement: { classId?: string; sectionId?: string } = {},
  ) {
    const schoolId = requireSchoolId(scope);
    const result = await moneySave("rejoin", requireSchoolId(scope), async (tx, touch) => {
      touch(studentId);
      const [found] = await tx
        .select({ status: students.status })
        .from(students)
        .where(
          and(
            eq(students.id, studentId),
            scopeWhere(atSchoolLevel(scope), STUDENT_SCOPE_COLUMNS),
          ),
        );
      if (!found) return null;
      if (found.status === "active") {
        throw new Error("This student is already with the school.");
      }

      const [latest] = await tx
        .select({ enrollment: studentEnrollments, yearStart: academicYears.startDate })
        .from(studentEnrollments)
        .innerJoin(academicYears, eq(academicYears.id, studentEnrollments.academicYearId))
        .where(eq(studentEnrollments.studentId, studentId))
        .orderBy(desc(academicYears.startDate))
        .limit(1);
      if (latest?.enrollment.enrollmentStatus === "graduated") {
        throw new Error("A graduated student cannot rejoin from here.");
      }
      const [current] = await tx
        .select({ id: academicYears.id, startDate: academicYears.startDate })
        .from(academicYears)
        .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)))
        .limit(1);

      let reopenedId: string | null = null;
      let newEnrollmentId: string | null = null;
      if (latest && current && latest.yearStart < current.startDate) {
        // Left in an earlier session: a new row in this one.
        const classId = placement.classId ?? latest.enrollment.classId;
        const [cls] = await tx
          .select({ isActive: classes.isActive })
          .from(classes)
          .where(and(eq(classes.id, classId), eq(classes.schoolId, schoolId)));
        if (!cls?.isActive) {
          throw refuse(
            "CONFLICT",
            placement.classId
              ? "That class has been retired. Choose a class the school still runs."
              : "Their old class has been retired. Choose the class they are joining.",
          );
        }
        const enrollment = await enrollmentService.createEnrollment(
          scope,
          {
            studentId,
            academicYearId: current.id,
            classId,
            sectionId: placement.sectionId ?? null,
          },
          tx,
          { rejoining: true },
        );
        newEnrollmentId = enrollment.id;
      } else if (latest) {
        const row = latest.enrollment;
        const place = await rejoinPlace(tx, schoolId, row, placement);
        if (place.classId !== row.classId) await clearSubjectChoices(tx, row, actorUserId);
        await tx
          .update(studentEnrollments)
          .set({
            enrollmentStatus: place.sectionId ? "studying" : "admitted",
            ...place,
            leftOn: null,
            leavingReason: null,
            leftBy: null,
            leavingHistory: [
              ...row.leavingHistory,
              {
                status: row.enrollmentStatus,
                leftOn: row.leftOn,
                reason: row.leavingReason,
                leftBy: row.leftBy,
                rejoinedOn: todayInIst(),
              },
            ],
          })
          .where(eq(studentEnrollments.id, row.id));
        await assertStillOpen(tx, place);
        if (place.sectionId) await giveOpenHomework(tx, [{ id: row.id, sectionId: place.sectionId }]);
        reopenedId = row.id;
      }

      const [student] = await tx
        .update(students)
        .set({ status: "active" })
        .where(eq(students.id, studentId))
        .returning();
      // Dues from today on are owed again; the months away stay cancelled.
      if (reopenedId) {
        await feesBillingService.reopenDuesOnRejoining(tx, scope, reopenedId);
      }
      const resumedUserIds = await portalAccessService.resumeForStudent(
        tx,
        scope.organizationId,
        actorUserId,
        studentId,
      );
      return { student: student ?? null, newEnrollmentId, resumedUserIds };
    });
    if (!result) return null;
    await Promise.all(result.resumedUserIds.map((userId) => invalidateUserAuthCache(userId)));
    // A new session's row bills like an admission. It never fails the rejoin.
    if (result.newEnrollmentId) {
      await feesBillingService.billIfReady(scope, result.newEnrollmentId, actorUserId);
    }
    return result.student;
  }

  /**
   * Who to WhatsApp about each of these students: their main parent, for the
   * ones this caller may see. The rest are left out, not refused.
   */
  async parentContacts(scopes: DataScope[], input: { academicYearId: string; studentIds: string[] }): Promise<ParentContact[]> {
    if (input.studentIds.length === 0) return [];
    const { year, scopeFilter } = rosterSource(scopes, input.academicYearId);
    const seen = await db
      .select({ id: students.id })
      .from(students)
      .leftJoin(year, and(eq(year.studentId, students.id), eq(year.academicYearId, input.academicYearId)))
      .where(and(inArray(students.id, input.studentIds), scopeFilter));
    const parents = await mainParents([...new Set(seen.map((row) => row.id))]);
    return [...parents].map(([studentId, p]) => ({ studentId, name: p.name, phone: p.phone, whatsapp: p.whatsapp }));
  }

  /** One page of one Students tab view, for the selected year. */
  async listRoster(
    scopes: DataScope[],
    input: StudentRosterInput,
    figureScopes: RosterFigureScopes = NO_FIGURES,
  ): Promise<StudentRosterOutput> {
    const { year, latest, scopeFilter, hasGuardian, views } = rosterSource(
      scopes,
      input.academicYearId,
    );
    const limit = input.limit ?? ROSTER_PAGE_SIZE;
    const offset = input.cursor ?? 0;
    const figures = await rosterFigures(scopes, input.academicYearId, figureScopes, year);
    const { classId, sectionId, rollNumber, where, orderBy } = rosterQueryParts(
      { year, latest, scopeFilter, hasGuardian, views },
      input,
      figures,
    );

    const rows = await db
      .select({
        id: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        status: students.status,
        yearStatus: year.enrollmentStatus,
        latestStatus: latest.enrollmentStatus,
        leftOn: latest.leftOn,
        enrollmentId: year.id,
        classId,
        className: classes.name,
        sectionId,
        sectionName: sections.name,
        rollNumber,
        photoObjectId: studentPhotos.objectId,
        hasGuardian,
        admissionDate: admissionDay,
        dateOfBirth: students.dateOfBirth,
        gender: students.gender,
        bloodGroup: students.bloodGroup,
        religion: students.religion,
        category: students.category,
        motherTongue: students.motherTongue,
        phone: students.phone,
        email: students.email,
        addressLine1: students.addressLine1,
        addressLine2: students.addressLine2,
        city: students.city,
        aadhaarNumber: students.aadhaarNumber,
        medicalConditions: students.medicalConditions,
      })
      .from(students)
      .leftJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, input.academicYearId)),
      )
      .leftJoinLateral(latest, sql`true`)
      .leftJoin(classes, eq(classes.id, classId))
      .leftJoin(sections, eq(sections.id, sectionId))
      .leftJoin(studentPhotos, eq(studentPhotos.studentId, students.id))
      .where(where)
      .orderBy(...orderBy)
      .limit(limit + 1)
      .offset(offset);

    const page = rows.slice(0, limit);
    const ids = page.map((row) => row.id);
    // The roster already authorised these students, so their photos may be
    // linked (ADR-063). Every scope here belongs to one organisation.
    const [photos, guardianOf, figuresOf] = await Promise.all([
      storageService.imageRefs(
        scopes[0]?.organizationId ?? "",
        page.map((row) => row.photoObjectId),
      ),
      mainParents(ids),
      this.rosterFigureValues(ids, input.academicYearId, figures, year),
    ]);

    return {
      rows: page.map(({ yearStatus, latestStatus, photoObjectId, addressLine1, addressLine2, aadhaarNumber, ...row }) => ({
        ...row,
        address: [addressLine1, addressLine2].filter(Boolean).join(", ") || null,
        aadhaarMasked: maskAadhaar(aadhaarNumber),
        photo: photoObjectId ? (photos.get(photoObjectId) ?? null) : null,
        guardian: guardianOf.get(row.id) ?? null,
        attendancePercent: figuresOf.get(row.id)?.attendancePercent ?? null,
        attendanceDays: figuresOf.get(row.id)?.attendanceDays ?? null,
        todayStatus: figuresOf.get(row.id)?.todayStatus ?? null,
        dues: figuresOf.get(row.id)?.dues ?? null,
        // A student who has gone is described by how they left, even in an older
        // session's list; otherwise the selected year says what's happening.
        enrollmentStatus:
          row.status === "inactive" ? latestStatus : (yearStatus ?? latestStatus),
      })),
      nextCursor: rows.length > limit ? offset + limit : null,
    };
  }

  /**
   * Attendance so far, today's mark and dues now for the students on a page, in
   * one query.
   * A student outside the caller's attendance or fee grants gets null for it.
   */
  private async rosterFigureValues(
    studentIds: string[],
    academicYearId: string,
    figures: RosterFigures,
    year: YearEnrollment,
  ): Promise<Map<string, Pick<StudentRosterRow, "attendancePercent" | "attendanceDays" | "todayStatus" | "dues">>> {
    const out = new Map<
      string,
      Pick<StudentRosterRow, "attendancePercent" | "attendanceDays" | "todayStatus" | "dues">
    >();
    if (studentIds.length === 0 || (!figures.attendance && !figures.fees)) return out;
    const { attendance, fees } = figures;
    const rows = await db
      .select({
        id: students.id,
        attendancePercent: attendance
          ? sql<number | null>`case when ${attendance.visible} then ${attendance.percent} end`
          : sql<number | null>`null::int`,
        attendanceDays: attendance
          ? sql<StudentRosterRow["attendanceDays"]>`case when ${attendance.visible} then ${attendance.days} end`
          : sql<StudentRosterRow["attendanceDays"]>`null::json`,
        todayStatus: attendance?.today
          ? sql<
              StudentRosterRow["todayStatus"]
            >`case when ${attendance.visible} and ${inArray(year.enrollmentStatus, [...ENROLLED_STATUSES])} then ${attendance.today} end`
          : sql<StudentRosterRow["todayStatus"]>`null::text`,
        duesVisible: fees ? sql<boolean>`coalesce(${fees.visible}, false)` : sql<boolean>`false`,
        duesAmount: fees
          ? sql<string | null>`case when ${fees.visible} then (${fees.amount})::numeric(12,2)::text end`
          : sql<string | null>`null::text`,
        oldestDueDate: fees
          ? sql<string | null>`case when ${fees.visible} then ${fees.oldestDueDate} end`
          : sql<string | null>`null::text`,
        held: fees ? feeHeldSql(sql`${year.classId}`, sql`${year.academicYearId}`) : sql<boolean>`false`,
      })
      .from(students)
      .leftJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, academicYearId)),
      )
      .where(inArray(students.id, studentIds));
    for (const row of rows) {
      out.set(row.id, {
        attendancePercent: row.attendancePercent === null ? null : Number(row.attendancePercent),
        attendanceDays: row.attendanceDays,
        todayStatus: row.todayStatus,
        dues:
          row.duesVisible && row.duesAmount !== null
            ? {
                amount: row.duesAmount,
                // Nothing due now has no oldest day, even if a later due is open.
                oldestDueDate: row.duesAmount === "0.00" ? null : row.oldestDueDate,
                held: row.held,
              }
            : null,
      });
    }
    return out;
  }

  /**
   * Every student the list shows, in the list's order, ids only: what the ID-card
   * print reads instead of the phone's loaded pages. Stops at `max` rows; the
   * caller asks for one more than it allows, to know when there are too many.
   */
  async listRosterIds(
    scopes: DataScope[],
    input: Omit<StudentRosterInput, "limit" | "cursor">,
    max: number,
    figureScopes: RosterFigureScopes = NO_FIGURES,
  ): Promise<string[]> {
    const source = rosterSource(scopes, input.academicYearId);
    const { year, latest } = source;
    const figures = await rosterFigures(scopes, input.academicYearId, figureScopes, year);
    const { classId, sectionId, where, orderBy } = rosterQueryParts(source, input, figures);

    const rows = await db
      .select({ id: students.id })
      .from(students)
      .leftJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, input.academicYearId)),
      )
      .leftJoinLateral(latest, sql`true`)
      .leftJoin(classes, eq(classes.id, classId))
      .leftJoin(sections, eq(sections.id, sectionId))
      .leftJoin(studentPhotos, eq(studentPhotos.studentId, students.id))
      .where(where)
      .orderBy(...orderBy)
      .limit(max);
    return rows.map((row) => row.id);
  }

  /** The counts on the Students tab: its views, and who needs attention. */
  async rosterSummary(
    scopes: DataScope[],
    academicYearId: string,
    figureScopes: RosterFigureScopes = NO_FIGURES,
    /** The class or section on screen: narrows `attention` and nothing else. */
    attentionIn: Pick<StudentRosterSummaryInput, "classId" | "sectionId"> = {},
  ): Promise<StudentRosterSummary> {
    const { year, latest, scopeFilter, hasGuardian, views } = rosterSource(
      scopes,
      academicYearId,
    );
    const { fees } = await rosterFigures(scopes, academicYearId, figureScopes, year);
    const count = (condition: SQL | undefined) =>
      condition
        ? sql<number>`count(*) filter (where ${condition})::int`
        : sql<number>`count(*)::int`;
    const inAttention = and(
      views.current,
      attentionIn.classId ? eq(year.classId, attentionIn.classId) : undefined,
      attentionIn.sectionId ? eq(year.sectionId, attentionIn.sectionId) : undefined,
    );

    const [row] = await db
      .select({
        current: count(views.current),
        notPlaced: count(views.notPlaced),
        left: count(views.left),
        alumni: count(views.alumni),
        all: count(undefined),
        noSection: count(and(inAttention, isNull(year.sectionId))),
        noGuardian: count(and(inAttention, sql`not ${hasGuardian}`)),
        noPhoto: count(and(inAttention, isNull(studentPhotos.id))),
        withDues: fees
          ? count(and(views.current, fees.visible, sql`${fees.amount} > 0`))
          : sql<number>`0`,
        newThisMonth: count(and(views.current, gte(admissionDay, firstOfThisMonth()))),
      })
      .from(students)
      .leftJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, academicYearId)),
      )
      .leftJoinLateral(latest, sql`true`)
      .leftJoin(studentPhotos, eq(studentPhotos.studentId, students.id))
      .where(scopeFilter);

    const admissionYear = sql<number>`extract(year from ${admissionDay})::int`;
    const years = await db
      .selectDistinct({ year: admissionYear })
      .from(students)
      .leftJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, academicYearId)),
      )
      .where(and(scopeFilter, isNotNull(admissionDay)))
      .orderBy(desc(admissionYear));

    // `views.current` needs this year's enrollment, so the inner join drops nobody.
    const sectionCounts = await db
      .select({
        classId: year.classId,
        sectionId: year.sectionId,
        count: sql<number>`count(*)::int`,
      })
      .from(students)
      .innerJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, academicYearId)),
      )
      .where(and(scopeFilter, views.current))
      .groupBy(year.classId, year.sectionId);

    return {
      sections: sectionCounts,
      admissionYears: years.map((row) => row.year),
      withDues: fees ? (row?.withDues ?? 0) : null,
      newThisMonth: row?.newThisMonth ?? 0,
      counts: {
        current: row?.current ?? 0,
        notPlaced: row?.notPlaced ?? 0,
        left: row?.left ?? 0,
        alumni: row?.alumni ?? 0,
        all: row?.all ?? 0,
      },
      attention: {
        noSection: row?.noSection ?? 0,
        noGuardian: row?.noGuardian ?? 0,
        noPhoto: row?.noPhoto ?? 0,
      },
    };
  }

  /**
   * Per section, how many current students there are and how many have a
   * photo: the photo workbench's start screen. Same scope as the roster, so a
   * section teacher sees only their own sections.
   */
  async photoCoverage(
    scopes: DataScope[],
    academicYearId: string,
  ): Promise<{ sectionId: string; total: number; withPhoto: number }[]> {
    const { year, latest, scopeFilter, views } = rosterSource(scopes, academicYearId);
    const rows = await db
      .select({
        sectionId: year.sectionId,
        total: sql<number>`count(*)::int`,
        withPhoto: sql<number>`count(${studentPhotos.id})::int`,
      })
      .from(students)
      .leftJoin(
        year,
        and(eq(year.studentId, students.id), eq(year.academicYearId, academicYearId)),
      )
      .leftJoinLateral(latest, sql`true`)
      .leftJoin(studentPhotos, eq(studentPhotos.studentId, students.id))
      .where(and(scopeFilter, views.current, isNotNull(year.sectionId)))
      .groupBy(year.sectionId);
    return rows.flatMap((row) =>
      row.sectionId ? [{ sectionId: row.sectionId, total: row.total, withPhoto: row.withPhoto }] : [],
    );
  }

  /**
   * The owning branch of a student — the B6 resolution layer's adapter, same
   * shape as `getSubjectOwnerId`. Authorization-neutral by design: this
   * answers "who owns it", never "may you see it".
   */
  async getStudentOwnerId(
    organizationId: string,
    studentId: string,
  ): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: students.schoolId })
      .from(students)
      .where(
        and(
          eq(students.id, studentId),
          eq(students.organizationId, organizationId),
        ),
      );

    return row?.schoolId ?? null;
  }
}

export const studentService = new StudentService();
