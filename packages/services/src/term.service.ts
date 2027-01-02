import {
  atSchoolLevel,
  requireSchoolId,
  yearVisibilityWhere,
} from "./academic.service";
import { scopeWhere, type DataScope } from "@repo/authz";
import type { CreateTermInput, UpdateTermInput } from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, terms } from "@repo/db/schema";
import { and, asc, eq, gte, lte, ne } from "drizzle-orm";
import { assertNamesFree, nameKey } from "./same-name";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Two terms of one session may not share a day. Called with the session row
 * locked, so two saves at once cannot both pass.
 */
async function assertNoOverlap(
  tx: Tx,
  academicYearId: string,
  dates: { startDate: string; endDate: string },
  exceptTermId?: string,
) {
  const [clash] = await tx
    .select({ name: terms.name, startDate: terms.startDate, endDate: terms.endDate })
    .from(terms)
    .where(
      and(
        eq(terms.academicYearId, academicYearId),
        lte(terms.startDate, dates.endDate),
        gte(terms.endDate, dates.startDate),
        exceptTermId ? ne(terms.id, exceptTermId) : undefined,
      ),
    )
    .limit(1);
  if (clash) {
    throw refuse(
      "CONFLICT",
      `These dates overlap ${clash.name} (${clash.startDate} to ${clash.endDate}). Terms of a session can't share days.`,
    );
  }
}

/** Reports name terms, so two of one session can't share a name. Called with the session row locked. */
async function assertTermNameFree(tx: Tx, academicYearId: string, name: string, exceptTermId?: string) {
  const held = await tx
    .select({ name: terms.name })
    .from(terms)
    .where(and(eq(terms.academicYearId, academicYearId), exceptTermId ? ne(terms.id, exceptTermId) : undefined));
  assertNamesFree(held, [name], (taken) => `This session already has ${taken}. Pick a different name.`);
}

/**
 * TERMS — the subdivisions of an academic year. Phase 2 slice 3.
 *
 * Knows nothing about HTTP. Every read takes a DataScope as a REQUIRED argument
 * and filters by it (hard rule 1); input types come from `@repo/contracts` — a
 * service that declares its own input shapes creates a second definition of
 * the same thing that will drift from the Zod schema the router validates
 * against.
 *
 * School-level: like a year, a term has no class dimension — "Term 1 of
 * 2025-26" is the same fact for every class and section in the school — so the
 * scope widens with `atSchoolLevel` (the entity-shape reasoning documented in
 * academic.service.ts, imported from there: one definition). NOT in the scope
 * tree — no `scope_nodes` row on create (hard rule 12 names school/class/
 * section only).
 *
 * **Parent verification (the section-service pattern).** A foreign key proves
 * the year EXISTS, not that it belongs to this school — the academic_years FK
 * is precisely the one that does not mention `school_id`. So `createTerm`
 * re-reads the parent year through the caller's scope INSIDE the transaction
 * before inserting. The `terms_dates_within_year_trg` trigger would catch the
 * lie too, but only by refusing an insert that the FK let through, worded for
 * the database rather than the user.
 *
 * Scope columns are per-TABLE (the S2.4 lesson now written where the next
 * author will copy it): `scopeWhere` compiles the columns it is handed into
 * that query's SQL, so a column set borrowed from another table is a runtime
 * "missing FROM-clause entry" error that `tsc` cannot see.
 *
 * **No remove-procedure.** Terms have no `isActive` column and no delete: a
 * term is childless for exactly one phase — exams, attendance days, and fee
 * installments hang off it from Phase 3 onward — and a wrong term is corrected
 * by updating its name or dates while it is still empty. This matches the
 * mapping layer's decision; if removal is ever wanted, that is a new decision,
 * not an optional flag here.
 */

const TERM_SCOPE_COLUMNS = {
  organizationId: terms.organizationId,
  schoolId: terms.schoolId,
} as const;

const YEAR_SCOPE_COLUMNS = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
} as const;

export class TermService {
  /**
   * Creates a term for one academic year.
   */
  async createTerm(scope: DataScope, input: CreateTermInput) {
    const schoolId = requireSchoolId(scope);
    const organizationId = scope.organizationId;

    return db.transaction(async (tx) => {
      // Re-read the parent year through the caller's scope inside the
      // transaction. The dates-within-year trigger re-checks against the REAL
      // parent row anyway, but only after the FK has let the row through —
      // this re-read refuses first and words it for the caller.
      const [year] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(
            eq(academicYears.id, input.academicYearId),
            eq(academicYears.schoolId, schoolId),
            scopeWhere(atSchoolLevel(scope), YEAR_SCOPE_COLUMNS),
          ),
        )
        // Serialises term saves (and session date moves) for this session.
        .for("update");
      if (!year) {
        throw new Error(
          "Academic year not found in this school. A term cannot reference another school's year.",
        );
      }
      await assertNoOverlap(tx, input.academicYearId, input);
      await assertTermNameFree(tx, input.academicYearId, input.name);

      const [term] = await tx
        .insert(terms)
        .values({ ...input, organizationId, schoolId })
        .returning();
      if (!term) {
        throw new Error("Failed to create term.");
      }
      return term;
    });
  }

  /**
   * One year's terms in report-card order. Takes the PLURAL scopes (a user
   * may hold grants in several branches), and the year input pins the school
   * the way it does for sections.
   *
   * `includeHistory` is required, not optional — either default is wrong
   * invisibly (the yearVisibilityWhere docstring owns that argument). A term
   * is the entry point to a year's exam schedule, so a caller without
   * `academic_year:read_history` must not reach a closed year's terms by
   * naming its id: the join with `yearVisibilityWhere` pins the answer to the
   * current year, the same mechanism the section reads use. This is the other
   * side of the year→term edge the ADR-024 note calls load-bearing.
   */
  async listTerms(
    scopes: DataScope[],
    academicYearId: string,
    includeHistory: boolean,
  ) {
    const rows = await db
      .select({ term: terms })
      .from(terms)
      .innerJoin(academicYears, eq(terms.academicYearId, academicYears.id))
      .where(
        and(
          eq(terms.academicYearId, academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), TERM_SCOPE_COLUMNS),
          yearVisibilityWhere(includeHistory),
        ),
      )
      .orderBy(asc(terms.sequenceNumber));

    return rows.map((r) => r.term);
  }

  /**
   * Reads one term. Same join as the list, for the same reason: out of scope,
   * wrong tenant, and closed-year-without-read_history all collapse to null —
   * the router makes them the same NOT_FOUND, so nothing here confirms an id
   * exists somewhere the caller may not look.
   */
  async getTermById(
    scope: DataScope,
    termId: string,
    includeHistory: boolean,
  ) {
    const [row] = await db
      .select({ term: terms })
      .from(terms)
      .innerJoin(academicYears, eq(terms.academicYearId, academicYears.id))
      .where(
        and(
          eq(terms.id, termId),
          scopeWhere(atSchoolLevel(scope), TERM_SCOPE_COLUMNS),
          yearVisibilityWhere(includeHistory),
        ),
      );

    return row?.term ?? null;
  }

  /**
   * Renames, re-sequences, re-dates, re-weights, or switches the result mode.
   * The dates-within-year trigger guards every date change against the year
   * the term already belongs to (`academicYearId` is not patchable — see the
   * contract), and the unique index refuses a colliding sequence (ADR-022).
   */
  async updateTerm(scope: DataScope, termId: string, input: UpdateTermInput) {
    return db.transaction(async (tx) => {
      const where = and(
        eq(terms.id, termId),
        scopeWhere(atSchoolLevel(scope), TERM_SCOPE_COLUMNS),
      );
      const [before] = await tx
        .select({
          academicYearId: terms.academicYearId,
          name: terms.name,
          startDate: terms.startDate,
          endDate: terms.endDate,
        })
        .from(terms)
        .where(where);
      if (!before) return null;

      const startDate = input.startDate ?? before.startDate;
      const endDate = input.endDate ?? before.endDate;
      const dated = startDate !== before.startDate || endDate !== before.endDate;
      const renamed = input.name !== undefined && nameKey(input.name) !== nameKey(before.name);
      if (dated && endDate < startDate) {
        throw refuse("BAD_REQUEST", "The term cannot end before it starts. Check the dates.");
      }
      if (dated || renamed) {
        await tx
          .select({ id: academicYears.id })
          .from(academicYears)
          .where(eq(academicYears.id, before.academicYearId))
          .for("update");
      }
      if (dated) await assertNoOverlap(tx, before.academicYearId, { startDate, endDate }, termId);
      if (renamed) await assertTermNameFree(tx, before.academicYearId, input.name!, termId);

      const [term] = await tx.update(terms).set(input).where(where).returning();
      return term ?? null;
    });
  }

  /**
   * The owning branch of a term — the B6 resolution layer's adapter, same
   * shape as `getSubjectOwnerId`. Filtered by org so a cross-tenant id and a
   * nonexistent one are indistinguishable: both null, both NOT_FOUND upstream.
   * Authorization-neutral by design — "who owns it", never "may you see it".
   */
  async getTermOwnerId(
    organizationId: string,
    termId: string,
  ): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: terms.schoolId })
      .from(terms)
      .where(
        and(
          eq(terms.id, termId),
          eq(terms.organizationId, organizationId),
        ),
      );

    return row?.schoolId ?? null;
  }
}

export const termService = new TermService();
