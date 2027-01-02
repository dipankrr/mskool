import {
  insertScopeNode,
  scopeWhere,
  type DataScope,
  type ScopeColumns,
} from "@repo/authz";
import {
  ON_MSKOOL_OUTSIDE,
  type CreateAcademicYearInput,
  type CreateClassInput,
  type CreateSectionInput,
  type SetupStatus,
  type UpdateAcademicYearInput,
  type UpdateClassInput,
  type UpdateSectionInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  classSubjectMappings,
  classes,
  exams,
  examSubjectSchedules,
  feeSessionSettings,
  scopeNodes,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  students,
  subjectTypes,
  payrollSettings,
  setupStepSkips,
  staff,
  staffAttendanceSettings,
  subjects,
  terms,
} from "@repo/db/schema";
import { and, asc, count, eq, gt, gte, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { togetherOrOne } from "./in-halves";
import { assertPapersGone } from "./exam-papers-open";
import { assertNamesFree, lockNames, nameKey } from "./same-name";
import { refuse } from "./service-error";

/**
 * The status a session takes when it becomes the running one: active once its
 * first day has come (India time), upcoming until then. The scheduled run
 * (`activateStartedSessions`) flips it on the day.
 */
function runningStatus(startDate: string): "active" | "upcoming" {
  return startDate <= todayInIst() ? "active" : "upcoming";
}

/** How many children still study in a class or section, in any session. */
async function enrolledCount(where: { classId?: string; sectionId?: string }, exec: Pick<typeof db, "select"> = db): Promise<number> {
  const [row] = await exec
    .select({ total: count() })
    .from(studentEnrollments)
    .where(
      and(
        where.classId ? eq(studentEnrollments.classId, where.classId) : undefined,
        where.sectionId ? eq(studentEnrollments.sectionId, where.sectionId) : undefined,
        inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
      ),
    );
  return row?.total ?? 0;
}

/**
 * The first day on mskool decides which months families are billed for, so it
 * stays put once a student of the session has been billed (ADR-087): moving it
 * would leave classmates with different bills.
 */
export async function assertFirstDayFree(exec: Pick<typeof db, "select">, academicYearId: string) {
  const [billed] = await exec
    .select({ id: studentFeeAssignments.id })
    .from(studentFeeAssignments)
    .where(eq(studentFeeAssignments.academicYearId, academicYearId))
    .limit(1);
  if (billed) {
    throw refuse("CONFLICT", "Billing has already started from your first day on mskool, so that day can't change now.");
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const SHORTEST_SESSION_DAYS = 28;
const LONGEST_SESSION_DAYS = 731;

/** A mistyped year shows up as a session of a few days or of many years. */
function assertSessionLength(startDate: string, endDate: string) {
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
  if (days >= 1 && days < SHORTEST_SESSION_DAYS) {
    throw refuse("BAD_REQUEST", "This session is only a few days long. Check the start and end dates.");
  }
  if (days > LONGEST_SESSION_DAYS) {
    throw refuse("BAD_REQUEST", "This session is longer than two years. Check the start and end dates.");
  }
}

/** Two running classes of one branch can't share a name, however it is typed. */
async function assertClassNamesFree(tx: Tx, schoolId: string, names: string[], exceptId?: string) {
  await lockNames(tx, "class", schoolId);
  const held = await tx
    .select({ name: classes.name })
    .from(classes)
    .where(
      and(
        eq(classes.schoolId, schoolId),
        eq(classes.isActive, true),
        exceptId ? ne(classes.id, exceptId) : undefined,
      ),
    );
  assertNamesFree(held, names, (name) => `${name} already exists at this branch. Pick a different name.`);
}

async function assertSectionNamesFree(
  tx: Tx,
  at: { classId: string; academicYearId: string },
  names: string[],
  exceptId?: string,
) {
  await lockNames(tx, "section", at.classId);
  const held = await tx
    .select({ name: sections.name })
    .from(sections)
    .where(
      and(
        eq(sections.classId, at.classId),
        eq(sections.academicYearId, at.academicYearId),
        eq(sections.status, "active"),
        exceptId ? ne(sections.id, exceptId) : undefined,
      ),
    );
  assertNamesFree(
    held,
    names,
    (name) => `This class already has a Section ${name} this session. Pick a different name.`,
  );
}

async function assertSessionNameFree(tx: Tx, schoolId: string, name: string, exceptId?: string) {
  await lockNames(tx, "session", schoolId);
  const held = await tx
    .select({ name: academicYears.name })
    .from(academicYears)
    .where(and(eq(academicYears.schoolId, schoolId), exceptId ? ne(academicYears.id, exceptId) : undefined));
  assertNamesFree(
    held,
    [name],
    (taken) => `This branch already has a session named ${taken}. Pick a different name.`,
  );
}

/** Joined after the session's first day, but in that same month. */
const inFirstMonth = (startDate: string, firstDay: string | null) =>
  firstDay !== null && firstDay > startDate && firstDay.slice(0, 7) === startDate.slice(0, 7);

/**
 * A school that joins in the session's first month brings in its fees from the
 * session's start, without being asked (ADR-113 asks the others): no whole month
 * was missed, and counting from the 10th would only cut that month short where
 * joining months are prorated. Call it after `assertFirstDayFree`, when the first
 * day changes: nobody is billed then. Moved to a later month, they are asked again.
 */
export async function setFeesStartFor(
  tx: Pick<typeof db, "insert" | "update">,
  year: { id: string; organizationId: string; schoolId: string; startDate: string },
  change: { from: string | null; to: string | null },
) {
  if (inFirstMonth(year.startDate, change.to)) {
    await tx
      .insert(feeSessionSettings)
      .values({ organizationId: year.organizationId, schoolId: year.schoolId, academicYearId: year.id, billFromStart: true })
      .onConflictDoUpdate({
        target: [feeSessionSettings.schoolId, feeSessionSettings.academicYearId],
        set: { billFromStart: true, updatedAt: new Date() },
      });
  } else if (inFirstMonth(year.startDate, change.from)) {
    await tx
      .update(feeSessionSettings)
      .set({ billFromStart: null })
      .where(and(eq(feeSessionSettings.schoolId, year.schoolId), eq(feeSessionSettings.academicYearId, year.id)));
  }
}

const children = (n: number) => (n === 1 ? "1 child" : `${n} children`);

/**
 * ACADEMIC STRUCTURE — Phase 2 slice 1.
 *
 * Academic years, classes, and sections. Services know nothing about HTTP:
 * every read takes a DataScope as a REQUIRED argument and filters by it (hard
 * rule 1), so a forgotten tenancy filter is a compile error rather than a leak.
 *
 * Input types come from `@repo/contracts` — the type chain is
 * db → contracts → services, and a service that declares its own input shapes
 * creates a second definition of the same thing that will drift from the Zod
 * schema the router actually validates against.
 *
 * Three things here that `organization.service.ts` does not have to deal with,
 * each explained where it is enforced:
 *
 *   1. Year visibility is a permission, not a scope inference. `read_history`
 *      decides who may open a closed session; the router passes the answer in
 *      as `includeHistory`. See `yearVisibilityWhere` (ADR-024).
 *   2. Not every table can express every scope level, and `scopeWhere` throws
 *      rather than widen. See `atSchoolLevel`.
 *   3. A foreign key proves a row EXISTS, not that it belongs to your tenant.
 *      See `createSection`.
 */

// ---------------------------------------------------------------------------
// Year visibility
// ---------------------------------------------------------------------------

/**
 * The extra WHERE term year visibility implies, or undefined for no restriction.
 *
 * `includeHistory` answers one question about the caller: may they address a
 * NON-current session at all. It is decided at the router by the
 * `academic_year:read_history` permission (ADR-024), not inferred from the
 * caller's scope. The router asks it two ways, mirroring ADR-017: strictly via
 * `can()` for a single-resource read, permissively via `getDataScopes()` for a
 * list — a school principal holds `read_history` at their branch, not the org
 * node they address to list years, so the strict question would wrongly deny
 * them.
 *
 * When false, every year-scoped read is pinned to the current session, so a
 * stale or guessed id for a closed year returns nothing regardless of where it
 * came from. `and()` ignores undefined, so this composes without a branch at
 * each call.
 *
 * **It is a required argument, not an option with a default.** Either default
 * is wrong invisibly: `true` hands a class teacher the school's history, `false`
 * hides it from the accountant chasing last year's arrears. Requiring it means
 * a new year-scoped read cannot forget the question exists.
 *
 * Exported because the rule is about the YEAR edge, not about years: terms
 * hang off the same edge and must answer the same question (term.service.ts).
 */
export function yearVisibilityWhere(includeHistory: boolean) {
  return includeHistory ? undefined : eq(academicYears.isCurrent, true);
}

// ---------------------------------------------------------------------------
// Scope levels these tables can express
// ---------------------------------------------------------------------------

/**
 * `academic_years` is a SCHOOL-level fact: a session belongs to a school, not
 * to a class within it. There is no `class_id` here to filter on, and none
 * would be meaningful.
 */
const ACADEMIC_YEAR_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
};

/** A class IS its id, so the class level maps to the primary key. */
const CLASS_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: classes.organizationId,
  schoolId: classes.schoolId,
  classId: classes.id,
};

/** Sections are the only table here that can express all four levels. */
const SECTION_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: sections.organizationId,
  schoolId: sections.schoolId,
  classId: sections.classId,
  sectionId: sections.id,
};

/**
 * Widens a scope to the school level, dropping any class and section
 * restriction.
 *
 * **Read this before copying it anywhere else.** `scopeWhere` deliberately
 * throws when a scope restricts a level the table has no column for (ADR-017),
 * because silently dropping the restriction is what turned "you may see one
 * section" into "you may see the whole organization". That default is right.
 *
 * But it makes a class-scoped teacher unable to ask a question they are plainly
 * entitled to ask: *which academic year is my school in?* Their scope restricts
 * `classId`; `academic_years` has no such column; the call throws and the
 * teacher gets a 500 for reading a school-level reference table.
 *
 * The distinction that makes widening safe here is a property of the ENTITY,
 * not a convenience for the caller: an academic year has no class dimension at
 * all, so "the years of my class" is not a narrower set than "the years of my
 * school" — it is the same set, asked with a word the table does not have.
 * Nothing is widened except in the literal SQL sense.
 *
 * That reasoning does **not** transfer to any row a person owns. Students,
 * attendance, marks, and fees all have a real class dimension, so widening
 * there hands a class teacher the whole school. If you find yourself reaching
 * for this in one of those services, the answer is a join, not a wider filter.
 *
 * Exported because it is about the ENTITY'S shape, not about years: subjects
 * are school-level for the same reason (see subject.service.ts).
 */
export function atSchoolLevel(scope: DataScope): DataScope {
  return {
    organizationId: scope.organizationId,
    schoolId: scope.schoolId,
    classId: null,
    sectionId: null,
  };
}

/**
 * Widens a scope to the class level. Same reasoning as `atSchoolLevel`: a class
 * is not subdivided by section — 6-A and 6-B are both "Class 6" — so a
 * section-scoped teacher asking which class they teach is asking about the one
 * row their scope already names.
 */
function atClassLevel(scope: DataScope): DataScope {
  return {
    organizationId: scope.organizationId,
    schoolId: scope.schoolId,
    classId: scope.classId,
    sectionId: null,
  };
}

/**
 * Every row here belongs to exactly one school, so a write needs one named.
 *
 * An org-scoped admin has `schoolId: null` — legitimately, since they cover
 * every branch — which is fine for reading and useless for writing: we would
 * have to guess which branch the class is for. The caller names a school in the
 * request, `staffProcedure` resolves that to the school node, and the scope
 * arrives populated. Reaching this error means the input carried no school.
 *
 * Exported: every school-scoped write in every service needs the same check.
 */
export function requireSchoolId(scope: DataScope): string {
  if (!scope.schoolId) {
    throw new Error(
      "This operation needs a school. The request must name a schoolId so the " +
        "scope resolves to that school rather than the whole organization.",
    );
  }
  return scope.schoolId;
}

// ---------------------------------------------------------------------------

export class AcademicService {
  // -------------------------------------------------------------------------
  // Academic years
  // -------------------------------------------------------------------------

  /**
   * Creates an academic year.
   *
   * No scope node: the authorization tree is org → school → class → section
   * (ADR-015), and a year is not a rung on it. Nobody is ever "scoped to
   * 2025-26" — they are scoped to a school, across whichever years it runs. So
   * hard rule 12 does not apply here, and no transaction is needed.
   *
   * Three things the database refuses on our behalf, so this method does not
   * re-check them (ADR-022): a year overlapping another in the same school, a
   * second `is_current` year, and `end_date < start_date`. Re-implementing
   * those here would add a race — between our SELECT and our INSERT another
   * request can commit the row that makes ours invalid — while the constraints
   * hold under concurrency by construction.
   */
  async createAcademicYear(
    scope: DataScope,
    input: CreateAcademicYearInput,
    options: { runIfFirst?: boolean } = {},
  ) {
    const schoolId = requireSchoolId(scope);

    // ADR-056: a school with nothing running has nothing to disturb, so the API
    // starts its session running instead of asking for a second step. A later
    // session keeps the setCurrent confirm, because that switch changes what
    // every colleague sees.
    let isCurrent = false;
    if (options.runIfFirst) {
      const [running] = await db
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));
      isCurrent = !running;
    }

    assertSessionLength(input.startDate, input.endDate);
    return db.transaction(async (tx) => {
      await assertSessionNameFree(tx, schoolId, input.name);
      const [academicYear] = await tx
        .insert(academicYears)
        .values({
          ...input,
          organizationId: scope.organizationId,
          schoolId,
          isCurrent,
          // A session that starts running here is active from its first day.
          // Any other new session waits as upcoming (the column default).
          ...(isCurrent ? { status: runningStatus(input.startDate) } : {}),
          // Frozen at creation, never accepted from input and never updated. If
          // the year is later extended, `endDate` moves and this stays put.
          originalEndDate: input.endDate,
        })
        .returning();

      if (!academicYear) {
        throw new Error("Failed to create academic year.");
      }

      await setFeesStartFor(tx, academicYear, { from: null, to: academicYear.onMskoolFrom });
      return academicYear;
    });
  }

  /**
   * Lists academic years the caller may see.
   *
   * Takes the PLURAL scopes: a user may hold grants in several branches, and no
   * single DataScope can express "school A or school B".
   *
   * Without `includeHistory` this returns at most one row per school. That is
   * intended — the year picker should not offer a class teacher a session they
   * cannot open anything inside.
   */
  async listAcademicYears(scopes: DataScope[], includeHistory: boolean) {
    return db
      .select()
      .from(academicYears)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), ACADEMIC_YEAR_SCOPE_COLUMNS),
          yearVisibilityWhere(includeHistory),
        ),
      )
      .orderBy(asc(academicYears.startDate));
  }

  /**
   * The school's current year — what almost every other query needs before it
   * can ask anything useful.
   *
   * No `includeHistory` argument: the current year is visible to every scope by
   * definition, so there is nothing for the caller to decide.
   */
  async getCurrentAcademicYear(scope: DataScope) {
    const [academicYear] = await db
      .select()
      .from(academicYears)
      .where(
        and(
          eq(academicYears.isCurrent, true),
          scopeWhere(atSchoolLevel(scope), ACADEMIC_YEAR_SCOPE_COLUMNS),
        ),
      );

    return academicYear ?? null;
  }

  /**
   * The owning branch of an academic year — the B6 resolution layer's trivial
   * adapter (ADR-028 context; the interface exists for the student case, where
   * the owner is a join away, but years ship first to prove it).
   *
   * A year is not a scope node: its owning node must be LOOKED UP from its
   * schoolId column before the gate can judge coverage. Filtered by org so a
   * cross-tenant id and a nonexistent one are indistinguishable — both return
   * null, both become NOT_FOUND, and neither confirms the id exists elsewhere.
   *
   * Authorization-neutral by design: this answers "who owns it", never "may
   * you see it".
   */
  async getAcademicYearOwnerId(
    organizationId: string,
    academicYearId: string,
  ): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: academicYears.schoolId })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, academicYearId),
          eq(academicYears.organizationId, organizationId),
        ),
      );

    return row?.schoolId ?? null;
  }

  /**
   * Reads one year, filtered by scope AND by visibility. Fetching by id alone
   * would let a principal at one branch read another branch's by guessing an
   * id, and would hand a closed session to a caller restricted to the current
   * one.
   */
  async getAcademicYearById(
    scope: DataScope,
    academicYearId: string,
    includeHistory: boolean,
  ) {
    const [academicYear] = await db
      .select()
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, academicYearId),
          scopeWhere(atSchoolLevel(scope), ACADEMIC_YEAR_SCOPE_COLUMNS),
          yearVisibilityWhere(includeHistory),
        ),
      );

    return academicYear ?? null;
  }

  /**
   * Amends a year — its label and its dates. Status is not patchable (the
   * contract omits it); dates may not move so that a term falls outside.
   *
   * No `includeHistory`: editing a year is an org-level act by policy, so the gate
   * is the `academic_year:update` permission at the router, not a row filter
   * here. Adding one would imply school-level roles can edit the current year,
   * which is a different decision than the one about reading history.
   */
  async updateAcademicYear(
    scope: DataScope,
    academicYearId: string,
    input: UpdateAcademicYearInput,
  ) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(academicYears.id, academicYearId),
        scopeWhere(atSchoolLevel(scope), ACADEMIC_YEAR_SCOPE_COLUMNS),
      );
      // Locked: a term saved meanwhile is checked against these dates (the
      // term writes lock the same row).
      const [before] = await tx
        .select({
          name: academicYears.name,
          schoolId: academicYears.schoolId,
          startDate: academicYears.startDate,
          endDate: academicYears.endDate,
          onMskoolFrom: academicYears.onMskoolFrom,
        })
        .from(academicYears)
        .where(where)
        .for("update");
      if (!before) return null;

      const startDate = input.startDate ?? before.startDate;
      const endDate = input.endDate ?? before.endDate;
      // ADR-087: the first day on mskool stays inside the session, whether the
      // patch moves that day or the session's dates around it.
      const onMskoolFrom = input.onMskoolFrom === undefined ? before.onMskoolFrom : input.onMskoolFrom;
      if (onMskoolFrom != null && (onMskoolFrom < startDate || onMskoolFrom > endDate)) {
        throw refuse(
          "BAD_REQUEST",
          input.onMskoolFrom === undefined
            ? `The first day on mskool (${onMskoolFrom}) would fall outside the session with these dates. Move that day first, or keep the session around it.`
            : ON_MSKOOL_OUTSIDE,
        );
      }
      if (onMskoolFrom !== before.onMskoolFrom) await assertFirstDayFree(tx, academicYearId);
      if (input.name !== undefined && nameKey(input.name) !== nameKey(before.name)) {
        await assertSessionNameFree(tx, before.schoolId, input.name, academicYearId);
      }
      if (startDate !== before.startDate || endDate !== before.endDate) {
        assertSessionLength(startDate, endDate);
        const outside = await tx
          .select({ name: terms.name })
          .from(terms)
          .where(
            and(
              eq(terms.academicYearId, academicYearId),
              or(lt(terms.startDate, startDate), gt(terms.endDate, endDate)),
            ),
          )
          .orderBy(asc(terms.sequenceNumber));
        if (outside.length > 0) {
          const names = outside.map((t) => t.name).join(", ");
          throw refuse(
            "CONFLICT",
            `${names} would fall outside the session with these dates. Change the term dates first, or keep the session around them.`,
          );
        }
        const [paper] = await tx
          .select({ exam: exams.name, examDate: examSubjectSchedules.examDate })
          .from(examSubjectSchedules)
          .innerJoin(exams, eq(exams.id, examSubjectSchedules.examId))
          .where(
            and(
              eq(exams.academicYearId, academicYearId),
              // Only what this change would push out, not a date that was already outside.
              gte(examSubjectSchedules.examDate, before.startDate),
              lte(examSubjectSchedules.examDate, before.endDate),
              or(lt(examSubjectSchedules.examDate, startDate), gt(examSubjectSchedules.examDate, endDate)),
            ),
          )
          .limit(1);
        if (paper) {
          throw refuse(
            "CONFLICT",
            `${paper.exam} has a paper on ${paper.examDate}, which would fall outside the session with these dates. Move that paper first, or keep the session around it.`,
          );
        }
      }

      const [academicYear] = await tx.update(academicYears).set(input).where(where).returning();
      if (academicYear && onMskoolFrom !== before.onMskoolFrom) {
        await setFeesStartFor(tx, academicYear, { from: before.onMskoolFrom, to: onMskoolFrom });
      }
      return academicYear ?? null;
    });
  }

  /**
   * The scheduled run's part for sessions: a running session waiting for its
   * first day becomes active once that day has come (India time). Every
   * school, so no scope; it only ever moves upcoming to active.
   */
  async activateStartedSessions(): Promise<{ activated: number }> {
    const rows = await db
      .update(academicYears)
      .set({ status: "active" })
      .where(
        and(
          eq(academicYears.isCurrent, true),
          eq(academicYears.status, "upcoming"),
          lte(academicYears.startDate, todayInIst()),
        ),
      )
      .returning({ id: academicYears.id });
    return { activated: rows.length };
  }

  /**
   * Moves the "current year" flag to another year of the same school.
   *
   * Two statements in one transaction, and **the order is load-bearing**. The
   * `academic_years_one_current_excl` constraint is not deferrable, so it is
   * checked at the end of each statement rather than at commit: setting the new
   * year first would collide with the outgoing one and abort. Clear, then set.
   *
   * This is also the switch that changes what every `current-only` caller can
   * see, so it is an org-level act — one row moving reassigns a whole school's
   * visible history.
   */
  async setCurrentAcademicYear(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);

    return db.transaction(async (tx) => {
      // Verify the target is inside the caller's scope BEFORE clearing
      // anything. Without this, naming another school's year would still clear
      // this school's flag and then fail to set the new one, leaving the school
      // with no current year at all — and every current-only caller locked out.
      const [target] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(
            eq(academicYears.id, academicYearId),
            scopeWhere(atSchoolLevel(scope), ACADEMIC_YEAR_SCOPE_COLUMNS),
          ),
        );

      if (!target) return null;
      const [targetRow] = await tx
        .select({ status: academicYears.status, startDate: academicYears.startDate })
        .from(academicYears)
        .where(eq(academicYears.id, academicYearId));
      if (targetRow?.status === "closed") {
        throw refuse("CONFLICT", "This session is closed. Reopen it before making it current.");
      }
      const [outgoing] = await tx
        .select({
          id: academicYears.id,
          status: academicYears.status,
          startDate: academicYears.startDate,
        })
        .from(academicYears)
        .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));

      await tx
        .update(academicYears)
        .set({ isCurrent: false })
        .where(
          and(
            eq(academicYears.schoolId, schoolId),
            eq(academicYears.isCurrent, true),
          ),
        );

      // Fee rules R22: the running session is active from its first day (and
      // upcoming until then; the scheduled run flips it). The one it replaces
      // is closing when it is older (its fees can still be collected) and back
      // to upcoming when it is newer (it was made current too early).
      const [academicYear] = await tx
        .update(academicYears)
        .set({
          isCurrent: true,
          status: targetRow ? runningStatus(targetRow.startDate) : "active",
        })
        .where(eq(academicYears.id, academicYearId))
        .returning();
      if (outgoing && outgoing.id !== academicYearId && outgoing.status !== "closed") {
        const older = targetRow && outgoing.startDate < targetRow.startDate;
        await tx
          .update(academicYears)
          .set({ status: older ? "closing" : "upcoming" })
          .where(eq(academicYears.id, outgoing.id));
      }

      return academicYear ?? null;
    });
  }

  /** Staff attendance and payroll: running, still to set up, or "not now" in the setup hub. */
  private async staffModules(schoolId: string): Promise<Pick<SetupStatus, "staffCount" | "staffAttendance" | "payroll">> {
    const [[people], attendance, payroll, skips] = await Promise.all([
      db.select({ total: count() }).from(staff).where(and(eq(staff.schoolId, schoolId), inArray(staff.status, ["active", "on_leave"]))),
      db.select({ id: staffAttendanceSettings.id }).from(staffAttendanceSettings).where(eq(staffAttendanceSettings.schoolId, schoolId)),
      db.select({ id: payrollSettings.id }).from(payrollSettings).where(eq(payrollSettings.schoolId, schoolId)),
      db.select({ step: setupStepSkips.step }).from(setupStepSkips).where(eq(setupStepSkips.schoolId, schoolId)),
    ]);
    const stateOf = (started: unknown[], step: string) => (started.length ? "done" : skips.some((s) => s.step === step) ? "skip" : "todo");
    return { staffCount: people?.total ?? 0, staffAttendance: stateOf(attendance, "staffAttendance.start"), payroll: stateOf(payroll, "payroll.start") };
  }

  /**
   * One school's setup progress, read from its real data every time: there is
   * no stored flag to drift. Per-session facts read the running session, so a
   * new session starts them again.
   */
  async getSetupStatus(scope: DataScope): Promise<SetupStatus> {
    const schoolId = requireSchoolId(scope);

    const [session] = await db
      .select({ id: academicYears.id, name: academicYears.name })
      .from(academicYears)
      .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));

    const activeClasses = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true)));
    const [subjectTotal] = await db
      .select({ total: count() })
      .from(subjects)
      .where(and(eq(subjects.schoolId, schoolId), eq(subjects.isActive, true)));
    const [typeTotal] = await db
      .select({ total: count() })
      .from(subjectTypes)
      .where(and(eq(subjectTypes.schoolId, schoolId), eq(subjectTypes.isActive, true)));

    const classIds = activeClasses.map((row) => row.id);
    const base = {
      session: session ?? null,
      classCount: classIds.length,
      subjectCount: subjectTotal?.total ?? 0,
      subjectTypeCount: typeTotal?.total ?? 0,
      ...(await this.staffModules(schoolId)),
    };
    if (!session) {
      return {
        ...base,
        termCount: 0,
        classesWithoutSection: classIds,
        classesWithoutSubjects: classIds,
        hasCalendar: false,
      };
    }

    const [termTotal] = await db
      .select({ total: count() })
      .from(terms)
      .where(and(eq(terms.schoolId, schoolId), eq(terms.academicYearId, session.id)));
    const withSection = await db
      .selectDistinct({ classId: sections.classId })
      .from(sections)
      .where(
        and(
          eq(sections.schoolId, schoolId),
          eq(sections.academicYearId, session.id),
          eq(sections.status, "active"),
        ),
      );
    const withSubjects = await db
      .selectDistinct({ classId: classSubjectMappings.classId })
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.schoolId, schoolId),
          eq(classSubjectMappings.academicYearId, session.id),
        ),
      );
    const [calendarRow] = await db
      .select({ id: academicCalendar.id })
      .from(academicCalendar)
      .where(
        and(
          eq(academicCalendar.schoolId, schoolId),
          eq(academicCalendar.academicYearId, session.id),
        ),
      )
      .limit(1);

    const sectioned = new Set(withSection.map((row) => row.classId));
    const mapped = new Set(withSubjects.map((row) => row.classId));
    return {
      ...base,
      termCount: termTotal?.total ?? 0,
      classesWithoutSection: classIds.filter((id) => !sectioned.has(id)),
      classesWithoutSubjects: classIds.filter((id) => !mapped.has(id)),
      hasCalendar: Boolean(calendarRow),
    };
  }

  // -------------------------------------------------------------------------
  // Classes
  // -------------------------------------------------------------------------

  /**
   * Creates a class AND its scope node in ONE transaction — hard rule 12.
   *
   * These cannot be split. A committed class with no scope node is invisible to
   * authorization: `loadScopeNode` returns null and every request against it
   * 403s, including from the admin who just created it. The failure presents as
   * a permissions bug and is painful to trace back to a missing row.
   */
  async createClass(scope: DataScope, input: CreateClassInput) {
    const schoolId = requireSchoolId(scope);

    return db.transaction(async (tx) => {
      await assertClassNamesFree(tx, schoolId, [input.name]);
      const [cls] = await tx
        .insert(classes)
        .values({ ...input, organizationId: scope.organizationId, schoolId })
        .returning();

      if (!cls) {
        throw new Error("Failed to create class.");
      }

      // Same transaction. Do not move this out.
      // A class node carries schoolId as ancestry; the CHECK constraint from
      // ADR-019 rejects it without one.
      await insertScopeNode(tx, {
        id: cls.id,
        type: "class",
        organizationId: scope.organizationId,
        schoolId,
      });

      return cls;
    });
  }

  /** Many classes at once, each with its scope node. Says which could not be made. */
  async createClasses(scope: DataScope, inputs: CreateClassInput[]) {
    const own = { organizationId: scope.organizationId, schoolId: requireSchoolId(scope) };
    return togetherOrOne(
      inputs,
      50,
      (group) =>
        db.transaction(async (tx) => {
          await assertClassNamesFree(tx, own.schoolId, group.map((input) => input.name));
          const made = await tx
            .insert(classes)
            .values(group.map((input) => ({ ...input, ...own })))
            .returning({ id: classes.id });
          // Same transaction (hard rule 12).
          await tx.insert(scopeNodes).values(made.map((c) => ({ id: c.id, type: "class" as const, ...own })));
        }),
      (input) => this.createClass(scope, input),
    );
  }

  /**
   * Lists classes. No year visibility — classes are deliberately not year-scoped
   * (Class 6 is the same rung of the ladder every year), so there is no history
   * here to restrict. The year dimension lives on `sections`.
   *
   * Ordered by `numericOrder`: "Class 10" must not sort before "Class 2", and
   * Nursery/LKG/UKG have no numeral to sort on at all.
   */
  async listClasses(scopes: DataScope[]) {
    return db
      .select()
      .from(classes)
      .where(
        and(
          scopeWhere(scopes.map(atClassLevel), CLASS_SCOPE_COLUMNS),
          eq(classes.isActive, true),
        ),
      )
      .orderBy(asc(classes.numericOrder));
  }

  async getClassById(scope: DataScope, classId: string) {
    const [cls] = await db
      .select()
      .from(classes)
      .where(
        and(
          eq(classes.id, classId),
          scopeWhere(atClassLevel(scope), CLASS_SCOPE_COLUMNS),
        ),
      );

    return cls ?? null;
  }

  async updateClass(
    scope: DataScope,
    classId: string,
    input: UpdateClassInput,
  ) {
    return db.transaction(async (tx) => {
      const where = and(eq(classes.id, classId), scopeWhere(atClassLevel(scope), CLASS_SCOPE_COLUMNS));
      const [before] = await tx
        .select({ name: classes.name, schoolId: classes.schoolId, isActive: classes.isActive })
        .from(classes)
        .where(where);
      if (!before) return null;
      if (before.isActive && input.name !== undefined && nameKey(input.name) !== nameKey(before.name)) {
        await assertClassNamesFree(tx, before.schoolId, [input.name], classId);
      }
      const [cls] = await tx.update(classes).set(input).where(where).returning();
      return cls ?? null;
    });
  }

  /**
   * Deactivates a class. Never a DELETE (hard rule 2) — historical enrollments,
   * fee structures, and results all point at it.
   */
  async deactivateClass(scope: DataScope, classId: string) {
    return db.transaction(async (tx) => {
      // Retiring a class with children (or sections) still in it would hide
      // them from every list. Move them first; a retired class can come back.
      const [own] = await tx
        .select({ id: classes.id })
        .from(classes)
        .where(and(eq(classes.id, classId), scopeWhere(atClassLevel(scope), CLASS_SCOPE_COLUMNS)))
        // Waits for a child being placed here right now, then counts them.
        .for("update");
      if (!own) return null;
      const studying = await enrolledCount({ classId }, tx);
      if (studying > 0) {
        throw refuse(
          "CONFLICT",
          `${children(studying)} still study in this class. Move them to another class first.`,
        );
      }
      // Sections of the running session only: past sessions keep theirs as history.
      const [openSection] = await tx
        .select({ id: sections.id })
        .from(sections)
        .innerJoin(academicYears, eq(sections.academicYearId, academicYears.id))
        .where(
          and(
            eq(sections.classId, classId),
            eq(sections.status, "active"),
            // This session, or one still to come.
            or(eq(academicYears.isCurrent, true), gte(academicYears.endDate, todayInIst())),
          ),
        )
        .limit(1);
      if (openSection) {
        throw refuse("CONFLICT", "This class still has sections this session. Retire its sections first.");
      }
      await assertPapersGone(tx, { classId }, "class");

      const [cls] = await tx
        .update(classes)
        .set({ isActive: false })
        .where(
          and(
            eq(classes.id, classId),
            scopeWhere(atClassLevel(scope), CLASS_SCOPE_COLUMNS),
          ),
        )
        .returning();

      return cls ?? null;
    });
  }

  /** The school's retired classes, newest change first, for "bring back". */
  async listRetiredClasses(scopes: DataScope[]) {
    return db
      .select()
      .from(classes)
      .where(
        and(
          scopeWhere(scopes.map(atClassLevel), CLASS_SCOPE_COLUMNS),
          eq(classes.isActive, false),
        ),
      )
      .orderBy(asc(classes.numericOrder));
  }

  /**
   * Brings a retired class back. Its name and position may have been taken
   * since; the partial unique indexes refuse that and `translateErrors` words it.
   */
  async reactivateClass(scope: DataScope, classId: string) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(classes.id, classId),
        eq(classes.isActive, false),
        scopeWhere(atClassLevel(scope), CLASS_SCOPE_COLUMNS),
      );
      const [own] = await tx.select({ name: classes.name, schoolId: classes.schoolId }).from(classes).where(where);
      if (!own) return null;
      await assertClassNamesFree(tx, own.schoolId, [own.name], classId);
      const [cls] = await tx.update(classes).set({ isActive: true }).where(where).returning();
      return cls ?? null;
    });
  }

  // -------------------------------------------------------------------------
  // Sections
  // -------------------------------------------------------------------------

  /**
   * Creates a section AND its scope node in ONE transaction — hard rule 12.
   *
   * **The parent checks are the substance of this method, not ceremony.** A
   * section points at a class and an academic year, and both foreign keys prove
   * only that the row exists *somewhere* — Postgres will happily let a section
   * in school A reference a class in school B, because the FK never mentions
   * `school_id`. That row then sits in the tree with one school's ancestry on
   * its scope node and another school's data hanging off it, which is a
   * cross-tenant link no later query has any reason to doubt.
   *
   * So both parents are re-read through the caller's scope inside the
   * transaction: a parent outside the caller's school comes back null and the
   * write is refused before it happens.
   *
   * (The stronger fix is a composite foreign key — `UNIQUE (id, school_id)` on
   * the parents, then `FOREIGN KEY (class_id, school_id)` — which makes the
   * mismatch unrepresentable rather than merely checked. Worth doing when the
   * remaining Phase 2 tables repeat the same shape a third time.)
   */
  async createSection(scope: DataScope, input: CreateSectionInput) {
    const [section] = await this.createSections(scope, [input]);
    if (!section) {
      throw new Error("Failed to create section.");
    }
    return section;
  }

  /** Several sections of one class and session, all of them or none. */
  async createSections(scope: DataScope, inputs: CreateSectionInput[]) {
    const schoolId = requireSchoolId(scope);
    const [input] = inputs;
    if (!input) return [];
    if (inputs.some((i) => i.classId !== input.classId || i.academicYearId !== input.academicYearId)) {
      throw refuse("BAD_REQUEST", "Add the sections of one class at a time.");
    }

    return db.transaction(async (tx) => {
      const [parentClass] = await tx
        .select({ id: classes.id, isActive: classes.isActive })
        .from(classes)
        .where(
          and(
            eq(classes.id, input.classId),
            eq(classes.schoolId, schoolId),
            scopeWhere(atClassLevel(scope), CLASS_SCOPE_COLUMNS),
          ),
        )
        // Held so the class cannot be retired while its new section lands.
        .for("update");

      if (!parentClass) {
        throw new Error(
          "Class not found in this school. A section cannot be attached to a " +
            "class belonging to another school.",
        );
      }
      if (!parentClass.isActive) {
        throw refuse(
          "CONFLICT",
          "This class is retired. Bring the class back before adding a section to it.",
        );
      }

      const [parentYear] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(
            eq(academicYears.id, input.academicYearId),
            eq(academicYears.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), ACADEMIC_YEAR_SCOPE_COLUMNS),
          ),
        );

      if (!parentYear) {
        throw new Error(
          "Academic year not found in this school. A section cannot be " +
            "attached to another school's academic year.",
        );
      }

      await assertSectionNamesFree(tx, input, inputs.map((i) => i.name));
      const made = await tx
        .insert(sections)
        .values(inputs.map((i) => ({ ...i, organizationId: scope.organizationId, schoolId })))
        .returning();

      // Same transaction. A section node needs BOTH schoolId and classId as
      // ancestry — ADR-019's constraint rejects it without them, which is what
      // stops a section node resolving to a DataScope that spans the org.
      await tx.insert(scopeNodes).values(
        made.map((section) => ({
          id: section.id,
          type: "section" as const,
          organizationId: scope.organizationId,
          schoolId,
          classId: section.classId,
        })),
      );

      return made;
    });
  }

  /**
   * Sections for one academic year, optionally narrowed to one class.
   *
   * The year is required rather than optional: sections are re-created every
   * year, so an unfiltered list returns 6-A for every session the school has
   * ever run, and the caller almost certainly wanted this year's.
   *
   * `classId` is optional and answers the two shapes the UI actually needs from
   * one method: omitted, it is the school-wide roster of every section in the
   * year (the timetable grid, a teacher-assignment picker, dashboards); present,
   * it is "the sections of Class 6" for a class detail page. `and()` ignores an
   * undefined term, so the school-wide path composes without a branch. It is not
   * a tenancy control — `scopeWhere` already bounds the rows to what the caller
   * may see — only a convenience filter, so a `classId` in another school simply
   * returns nothing rather than erroring.
   *
   * **This is where "the current year and its content" is actually enforced.**
   * Restricting `listAcademicYears` alone would be theatre — a `current-only`
   * caller holding a stale id from a browser tab, a bookmark, or a guess could
   * still list last year's sections and walk into last year's students from
   * there. The join makes the year's own `is_current` flag part of the
   * predicate, so a non-current id yields nothing regardless of where it came
   * from. Every later domain (attendance, marks, fees) reaches its rows through
   * a section or a year, so enforcing it at both ends of this edge is what the
   * rest inherits.
   */
  async listSections(
    scopes: DataScope[],
    academicYearId: string,
    includeHistory: boolean,
    classId?: string,
  ) {
    const rows = await db
      .select({ section: sections })
      .from(sections)
      .innerJoin(academicYears, eq(sections.academicYearId, academicYears.id))
      .where(
        and(
          eq(sections.academicYearId, academicYearId),
          // Optional narrowing to one class. undefined when omitted, which
          // and() drops — see the docstring.
          classId ? eq(sections.classId, classId) : undefined,
          scopeWhere(scopes, SECTION_SCOPE_COLUMNS),
          eq(sections.status, "active"),
          yearVisibilityWhere(includeHistory),
        ),
      )
      .orderBy(asc(sections.name));

    return rows.map((r) => r.section);
  }


  /**
   * Reads one section. Same join as the list, for the same reason: a section id
   * is the entry point to a year's students, attendance, and marks, so a
   * `current-only` caller must not resolve one belonging to a closed session.
   */
  async getSectionById(
    scope: DataScope,
    sectionId: string,
    includeHistory: boolean,
  ) {
    const [row] = await db
      .select({ section: sections })
      .from(sections)
      .innerJoin(academicYears, eq(sections.academicYearId, academicYears.id))
      .where(
        and(
          eq(sections.id, sectionId),
          scopeWhere(scope, SECTION_SCOPE_COLUMNS),
          yearVisibilityWhere(includeHistory),
        ),
      );

    return row?.section ?? null;
  }

  /**
   * `academicYearId` and `classId` are absent from the input type, not merely
   * ignored here. Moving a section between classes or years would silently
   * relocate every student, attendance record, and result already attached to
   * it, and would leave its scope node's denormalised ancestry pointing at the
   * old class (ADR-015). A section in the wrong place is deactivated and
   * re-created; students move by transfer, which is `section_transfer_log`
   * later in this phase.
   */
  async updateSection(
    scope: DataScope,
    sectionId: string,
    input: UpdateSectionInput,
  ) {
    return db.transaction(async (tx) => {
      const where = and(eq(sections.id, sectionId), scopeWhere(scope, SECTION_SCOPE_COLUMNS));
      const [before] = await tx
        .select({
          name: sections.name,
          status: sections.status,
          classId: sections.classId,
          academicYearId: sections.academicYearId,
        })
        .from(sections)
        .where(where);
      if (!before) return null;
      if (before.status === "active" && input.name !== undefined && nameKey(input.name) !== nameKey(before.name)) {
        await assertSectionNamesFree(tx, before, [input.name], sectionId);
      }
      const [section] = await tx.update(sections).set(input).where(where).returning();
      return section ?? null;
    });
  }

  /** Never a DELETE (hard rule 2) — a year's attendance and results hang off it. */
  async deactivateSection(scope: DataScope, sectionId: string) {
    return db.transaction(async (tx) => {
      const [own] = await tx
        .select({ id: sections.id })
        .from(sections)
        .where(and(eq(sections.id, sectionId), scopeWhere(scope, SECTION_SCOPE_COLUMNS)))
        // Waits for a child being placed here right now, then counts them.
        .for("update");
      if (!own) return null;
      // A retired section drops out of attendance and every roster, so the
      // children in it would vanish. Move them first.
      const studying = await enrolledCount({ sectionId }, tx);
      if (studying > 0) {
        throw refuse(
          "CONFLICT",
          `${children(studying)} still study in this section. Move them to another section first.`,
        );
      }
      await assertPapersGone(tx, { sectionId }, "section");

      const [section] = await tx
        .update(sections)
        .set({ status: "inactive" })
        .where(
          and(
            eq(sections.id, sectionId),
            scopeWhere(scope, SECTION_SCOPE_COLUMNS),
          ),
        )
        .returning();

      return section ?? null;
    });
  }

  /**
   * How many children sit in each section of a session, split by gender, for
   * the web Classes desk (strength against seats). A count, not a roster:
   * clipped to the caller's sections like `listSections`, so a section
   * teacher sees only her own. Sections with nobody are absent.
   */
  async sectionStrength(scopes: DataScope[], academicYearId: string) {
    return db
      .select({
        sectionId: sections.id,
        students: sql<number>`count(*)::int`,
        boys: sql<number>`count(*) filter (where ${students.gender} = 'male')::int`,
        girls: sql<number>`count(*) filter (where ${students.gender} = 'female')::int`,
      })
      .from(studentEnrollments)
      .innerJoin(sections, eq(studentEnrollments.sectionId, sections.id))
      .innerJoin(students, eq(studentEnrollments.studentId, students.id))
      .where(
        and(
          eq(studentEnrollments.academicYearId, academicYearId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          eq(sections.status, "active"),
          scopeWhere(scopes, SECTION_SCOPE_COLUMNS),
        ),
      )
      .groupBy(sections.id);
  }

  /** One session's retired sections, for "bring back". */
  async listRetiredSections(scopes: DataScope[], academicYearId: string) {
    return db
      .select()
      .from(sections)
      .where(
        and(
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "inactive"),
          scopeWhere(scopes, SECTION_SCOPE_COLUMNS),
        ),
      )
      .orderBy(asc(sections.name));
  }

  /** Brings a retired section back; a name taken since is refused by its index. */
  async reactivateSection(scope: DataScope, sectionId: string) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(sections.id, sectionId),
        eq(sections.status, "inactive"),
        scopeWhere(scope, SECTION_SCOPE_COLUMNS),
      );
      const [own] = await tx
        .select({ classId: sections.classId, academicYearId: sections.academicYearId, name: sections.name })
        .from(sections)
        .where(where);
      if (!own) return null;
      const [parentClass] = await tx
        .select({ isActive: classes.isActive })
        .from(classes)
        .where(eq(classes.id, own.classId))
        .for("update");
      if (!parentClass?.isActive) {
        throw refuse(
          "CONFLICT",
          "This section's class is retired. Bring the class back first, then this section.",
        );
      }
      await assertSectionNamesFree(tx, own, [own.name], sectionId);
      const [section] = await tx
        .update(sections)
        .set({ status: "active" })
        .where(where)
        .returning();
      return section ?? null;
    });
  }
}

export const academicService = new AcademicService();
