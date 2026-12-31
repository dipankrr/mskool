import {
  atSchoolLevel,
  requireSchoolId,
} from "./academic.service";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  CreateSubjectInput,
  UpdateSubjectInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, classSubjectMappings, subjects } from "@repo/db/schema";
import { and, asc, countDistinct, eq, ne } from "drizzle-orm";
import { assertNamesFree, lockNames, nameKey } from "./same-name";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The branch's subjects, retired ones too: a name stays with its subject. */
async function subjectsOf(tx: Tx, schoolId: string) {
  await lockNames(tx, "subject", schoolId);
  return tx
    .select({ id: subjects.id, name: subjects.name, isActive: subjects.isActive })
    .from(subjects)
    .where(eq(subjects.schoolId, schoolId));
}

const takenSubject = (name: string) => `${name} is already a subject at this branch. Pick a different name.`;

/**
 * SUBJECTS — the school's subject catalogue. Phase 2 slice 1.
 *
 * Knows nothing about HTTP. Every read takes a DataScope as a REQUIRED argument
 * and filters by it (hard rule 1), so a forgotten tenancy filter is a compile
 * error rather than a leak. Input types come from `@repo/contracts` — the type
 * chain is db → contracts → services, and a service that declares its own input
 * shapes creates a second definition of the same thing that will drift from the
 * Zod schema the router actually validates against.
 *
 * Subjects are SCHOOL-level: like a class, "Mathematics" is the same subject
 * every year — the year and class dimensions live on sections, enrollments and
 * `class_subject_mappings` later in this phase. So the scope widens with
 * `atSchoolLevel` (same entity-shape reasoning as `academic_years`, documented
 * there): a section-scoped teacher listing their school's subjects is asking
 * about the same set as the principal, not a wider one.
 *
 * NOT in the scope tree — no `scope_nodes` row on create (hard rule 12 names
 * school/class/section only), hence no transaction: a teacher's subject
 * authority is a `section_teacher_assignments` fact (ADR-012), checked by
 * `checkSubjectAccess` when marks arrive, never by `can()`.
 */

const SUBJECT_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: subjects.organizationId,
  schoolId: subjects.schoolId,
};

export class SubjectService {
  /**
   * Creates a subject. No scope node (see the file comment) and no parent
   * re-read: there is no parent FK to smuggle across tenants — both tenancy
   * columns come from the caller's own scope, not the input.
   *
   * A name the branch already uses is refused however it is typed. When only a
   * retired subject holds it, that subject comes back instead: its old results
   * still point at it, and the name could not be used again otherwise.
   */
  async createSubject(scope: DataScope, input: CreateSubjectInput) {
    const schoolId = requireSchoolId(scope);

    const [subject] = await db.transaction(async (tx) => {
      const held = await subjectsOf(tx, schoolId);
      assertNamesFree(held.filter((s) => s.isActive), [input.name], takenSubject);
      const retired = held.find((s) => nameKey(s.name) === nameKey(input.name));
      if (retired) {
        return tx.update(subjects).set({ ...input, isActive: true }).where(eq(subjects.id, retired.id)).returning();
      }
      return tx
        .insert(subjects)
        .values({ ...input, organizationId: scope.organizationId, schoolId })
        .returning();
    });

    if (!subject) {
      throw new Error("Failed to create subject.");
    }

    return subject;
  }

  /**
   * Lists the school's active subjects. Takes the PLURAL scopes: a user may
   * hold grants in several branches, and no single DataScope can express
   * "school A or school B".
   *
   * Active only, like `listClasses` — the inactive rows are history the
   * results and fee structures still point at (hard rule 2), not options for
   * tomorrow's timetable. When a screen needs to show closed subjects, that is
   * a new method with its own decision, not an optional flag here: a default
   * `includeInactive` at a list that feeds pickers would sprinkle deactivated
   * subjects through every form that was not thinking about them.
   *
   * Alphabetical: a subject picker is scanned by eye far more than by id, and
   * unlike classes there is no numeric order to preserve.
   */
  async listSubjects(scopes: DataScope[]) {
    return db
      .select()
      .from(subjects)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), SUBJECT_SCOPE_COLUMNS),
          eq(subjects.isActive, true),
        ),
      )
      .orderBy(asc(subjects.name));
  }

  /**
   * Reads one subject. No active-only filter here, unlike the list: a subject
   * deactivated mid-year must still resolve for the results and fee rows that
   * reference it, so whether history is visible is the caller's decision (and
   * the router's gate), not this query's.
   */
  async getSubjectById(scope: DataScope, subjectId: string) {
    const [subject] = await db
      .select()
      .from(subjects)
      .where(
        and(
          eq(subjects.id, subjectId),
          scopeWhere(atSchoolLevel(scope), SUBJECT_SCOPE_COLUMNS),
        ),
      );

    return subject ?? null;
  }

  async updateSubject(
    scope: DataScope,
    subjectId: string,
    input: UpdateSubjectInput,
  ) {
    return db.transaction(async (tx) => {
      const where = and(eq(subjects.id, subjectId), scopeWhere(atSchoolLevel(scope), SUBJECT_SCOPE_COLUMNS));
      const [before] = await tx.select({ name: subjects.name, schoolId: subjects.schoolId }).from(subjects).where(where);
      if (!before) return null;
      if (input.name !== undefined && nameKey(input.name) !== nameKey(before.name)) {
        const held = await subjectsOf(tx, before.schoolId);
        assertNamesFree(held.filter((s) => s.id !== subjectId), [input.name], takenSubject);
      }
      const [subject] = await tx.update(subjects).set(input).where(where).returning();
      return subject ?? null;
    });
  }

  /** Never a DELETE (hard rule 2) — results and fee structures point at it. */
  async deactivateSubject(scope: DataScope, subjectId: string) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(subjects.id, subjectId),
        scopeWhere(atSchoolLevel(scope), SUBJECT_SCOPE_COLUMNS),
      );
      // Locked: a class adding this subject meanwhile holds a shared lock on
      // it, so the count below sees that row.
      const [own] = await tx
        .select({ name: subjects.name })
        .from(subjects)
        .where(where)
        .for("update");
      if (!own) return null;

      // Retired subjects drop out of pickers but not off class lists, so a
      // class still teaching it in a running session would lose it on
      // screens. Past (closed) sessions keep theirs as history.
      const [taught] = await tx
        .select({ total: countDistinct(classSubjectMappings.classId) })
        .from(classSubjectMappings)
        .innerJoin(academicYears, eq(academicYears.id, classSubjectMappings.academicYearId))
        .where(
          and(
            eq(classSubjectMappings.subjectId, subjectId),
            ne(academicYears.status, "closed"),
          ),
        );
      const n = taught?.total ?? 0;
      if (n > 0) {
        throw refuse(
          "CONFLICT",
          `${own.name} is on the subject list of ${n === 1 ? "1 class" : `${n} classes`} in a session that isn't closed. Take it off those classes first.`,
        );
      }

      const [subject] = await tx
        .update(subjects)
        .set({ isActive: false })
        .where(where)
        .returning();
      return subject ?? null;
    });
  }

  /**
   * The owning branch of a subject — the B6 resolution layer's adapter, same
   * shape as `getAcademicYearOwnerId` (ADR-028 context). A subject is not a
   * scope node: its owning node must be LOOKED UP from its schoolId column
   * before the gate can judge coverage. Filtered by org so a cross-tenant id
   * and a nonexistent one are indistinguishable — both return null, both become
   * NOT_FOUND, and neither confirms the id exists elsewhere.
   *
   * Authorization-neutral by design: this answers "who owns it", never "may
   * you see it".
   */
  async getSubjectOwnerId(
    organizationId: string,
    subjectId: string,
  ): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: subjects.schoolId })
      .from(subjects)
      .where(
        and(
          eq(subjects.id, subjectId),
          eq(subjects.organizationId, organizationId),
        ),
      );

    return row?.schoolId ?? null;
  }
}

export const subjectService = new SubjectService();
