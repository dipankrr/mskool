/**
 * Proves the hand-written CHECK constraints (ADR-013) are actually enforced by
 * the server, not merely present in a .sql file.
 *
 *   pnpm db:verify
 *
 * Every write happens inside a transaction that is ALWAYS rolled back, so this
 * is safe to run against a database with data in it. A constraint that exists
 * but does not bite is worse than no constraint, because it is trusted.
 *
 * Note on the savepoints: in Postgres a failed statement poisons the whole
 * transaction, so a test that deliberately triggers a violation must run inside
 * a SAVEPOINT and the failing statement must be issued on the SAVEPOINT handle
 * — not the outer transaction handle. Otherwise the first expected failure
 * aborts every assertion after it.
 */
import postgres from "postgres";
import { env } from "../src/env";

const sql = postgres(env.DIRECT_DATABASE_URL ?? env.DATABASE_URL, {
  prepare: false,
  idle_timeout: 5,
});

/** Any handle that can run a query: the transaction or a savepoint. */
type Queryable = postgres.TransactionSql;

let failures = 0;

function report(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

const ACCEPTED = "__unexpectedly_accepted__";
const ROLLBACK = "__rollback__";

/** Runs `body`, then rolls back unconditionally. */
async function inRollback(body: (tx: Queryable) => Promise<void>) {
  try {
    await sql.begin(async (tx) => {
      await body(tx as Queryable);
      throw new Error(ROLLBACK);
    });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== ROLLBACK) throw error;
  }
}

/**
 * Expects `run` to be REJECTED by a specific named constraint. Checking the
 * NAME matters: an insert rejected by a NOT NULL or a typo would otherwise
 * count as a pass and the real constraint could be absent.
 */
async function expectReject(
  tx: Queryable,
  label: string,
  constraint: string,
  run: (q: Queryable) => Promise<unknown>,
) {
  try {
    await tx.savepoint(async (sp) => {
      await run(sp as Queryable);
      throw new Error(ACCEPTED);
    });
    report(label, false, "insert was ACCEPTED but should have been rejected");
  } catch (error) {
    if (error instanceof Error && error.message === ACCEPTED) {
      report(label, false, "insert was ACCEPTED but should have been rejected");
      return;
    }
    const violated = (error as { constraint_name?: string }).constraint_name;
    report(
      label,
      violated === constraint,
      violated ? `rejected by ${violated}` : String(error),
    );
  }
}

/** Expects `run` to succeed. Wrapped so an unexpected failure cannot poison the tx. */
async function expectAccept(
  tx: Queryable,
  label: string,
  run: (q: Queryable) => Promise<unknown>,
) {
  try {
    await tx.savepoint(async (sp) => {
      await run(sp as Queryable);
    });
    report(label, true);
  } catch (error) {
    const violated = (error as { constraint_name?: string }).constraint_name;
    report(label, false, violated ? `rejected by ${violated}` : String(error));
  }
}

async function main() {
  console.log("\n=== constraints registered on the server ===");
  const constraints = await sql<{ table_name: string; constraint_name: string }[]>`
    SELECT rel.relname AS table_name, con.conname AS constraint_name
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE con.contype = 'c'
      AND con.conname IN (
        'role_assignments_org_scope_id_matches_org',
        'scope_nodes_shape_matches_type',
        'academic_years_end_after_start',
        'terms_end_after_start',
        'terms_weightage_range',
        'attendance_policies_threshold_range',
        'fee_structure_lines_amount_non_negative',
        'late_fee_rules_value_positive',
        'late_fee_rules_date_order',
        'fee_concessions_value_positive',
        'fee_concessions_amount_non_negative',
        'fee_concessions_percentage_range',
        'fee_concessions_validity_order',
        'fee_installments_amount_non_negative',
        'fee_installments_net_matches_parts',
        'fee_installments_net_non_negative',
        'fee_installments_concession_capped',
        'fee_installments_paid_capped',
        'fee_installments_month_shape',
        'opening_balances_amount_positive',
        'fee_payments_amount_positive',
        'fee_payments_late_fee_non_negative',
        'payment_allocations_amount_non_negative',
        'fee_refunds_amount_positive',
        'financial_transactions_amount_positive',
        'grading_scale_bands_bounds',
        'grading_scale_bands_point_range',
        'pass_criteria_attendance_range',
        'pass_criteria_grace_caps_present',
        'pass_criteria_compartment_cap_present',
        'exams_weightage_range',
        'exam_components_max_positive',
        'exam_components_pass_bounds',
        'exam_components_weightage_range',
        'student_component_results_value_present',
        'student_component_results_exemption_typed'
      )
    ORDER BY con.conname
  `;
  for (const c of constraints) console.log(`  ${c.table_name}.${c.constraint_name}`);
  report("all CHECK constraints exist", constraints.length === 36, `found ${constraints.length}/36`);

  // contype 'x' is an EXCLUDE constraint. drizzle-kit cannot see these at all,
  // so their absence would be silent — hence checking the catalog directly.
  const exclusions = await sql<{ table_name: string; constraint_name: string }[]>`
    SELECT rel.relname AS table_name, con.conname AS constraint_name
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE con.contype = 'x'
      AND con.conname IN (
        'academic_years_no_overlap_excl',
        'academic_years_one_current_excl'
      )
    ORDER BY con.conname
  `;
  for (const c of exclusions) console.log(`  ${c.table_name}.${c.constraint_name}`);
  report("both EXCLUDE constraints exist", exclusions.length === 2, `found ${exclusions.length}/2`);

  // A term's dates must sit inside its parent year's dates — a cross-table
  // rule no CHECK can hold, so it is a trigger in hand-written migration SQL.
  // drizzle-kit cannot see it and the catalog table differs; same silence-as-
  // absence risk as the EXCLUDEs, same catalog check as the answer.
  const triggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    WHERE rel.relname = 'terms'
      AND tg.tgname = 'terms_dates_within_year_trg'
      AND NOT tg.tgisinternal
  `;
  report("the terms date trigger exists", triggers.length === 1, `found ${triggers.length}/1`);

  // The ledger's append-only guard (hard rule 3) is the same class of
  // hand-written SQL: invisible to drizzle-kit, proven here instead.
  const ledgerTriggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    WHERE rel.relname = 'financial_transactions'
      AND tg.tgname = 'financial_transactions_append_only_trg'
      AND NOT tg.tgisinternal
  `;
  report("the ledger append-only trigger exists", ledgerTriggers.length === 1, `found ${ledgerTriggers.length}/1`);

  // The payroll ledger keeps the same promise (ADR-088).
  const payrollTriggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    WHERE rel.relname = 'payroll_ledger_entries'
      AND tg.tgname = 'payroll_ledger_append_only_trg'
      AND NOT tg.tgisinternal
  `;
  report("the payroll ledger append-only trigger exists", payrollTriggers.length === 1, `found ${payrollTriggers.length}/1`);

  // The history of a staff mark is only ever added to (ADR-089).
  const staffHistoryTriggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    WHERE rel.relname = 'staff_attendance_history'
      AND tg.tgname = 'staff_attendance_history_append_only_trg'
      AND NOT tg.tgisinternal
  `;
  report("the staff attendance history append-only trigger exists", staffHistoryTriggers.length === 1, `found ${staffHistoryTriggers.length}/1`);

  // Phase 5's ADR-013 pair: marks can never exceed their component max, and
  // a grading scale locks on first use by a computed result. Same
  // invisible-to-drizzle-kit class, same catalog check.
  const marksMaxTriggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    WHERE rel.relname = 'student_component_results'
      AND tg.tgname = 'student_component_results_marks_max_trg'
      AND NOT tg.tgisinternal
  `;
  report("the marks-max trigger exists", marksMaxTriggers.length === 1, `found ${marksMaxTriggers.length}/1`);

  const scaleLockTriggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    WHERE rel.relname = 'student_subject_results'
      AND tg.tgname = 'grading_scales_lock_trg'
      AND NOT tg.tgisinternal
  `;
  report("the grading-scale lock trigger exists", scaleLockTriggers.length === 1, `found ${scaleLockTriggers.length}/1`);

  // ADR-057: a student's status follows their latest enrollment. Both triggers
  // are hand-written SQL, and the data itself must agree with them.
  const statusTriggers = await sql<{ tgname: string }[]>`
    SELECT tg.tgname FROM pg_trigger tg
    WHERE tg.tgname IN ('student_enrollments_sync_student_status_trg', 'students_guard_status_trg')
      AND NOT tg.tgisinternal
  `;
  report("both student status triggers exist", statusTriggers.length === 2, `found ${statusTriggers.length}/2`);

  const statusMismatches = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM students s
    CROSS JOIN LATERAL (
      SELECT e.enrollment_status FROM student_enrollments e
      JOIN academic_years y ON y.id = e.academic_year_id
      WHERE e.student_id = s.id
      ORDER BY y.start_date DESC LIMIT 1
    ) latest
    WHERE s.status <> student_status_for_enrollment(latest.enrollment_status)
  `;
  report(
    "every student's status matches their latest enrollment",
    statusMismatches[0]?.count === 0,
    `${statusMismatches[0]?.count ?? "?"} mismatched`,
  );

  console.log("\n=== hard rule 11: every timestamp is timestamptz ===");
  const naive = await sql<{ table_name: string; column_name: string }[]>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'
    ORDER BY table_name, column_name
  `;
  report("no naive timestamp columns", naive.length === 0, `${naive.length} found`);
  for (const c of naive) console.log(`        ${c.table_name}.${c.column_name}`);

  await inRollback(async (tx) => {
    const [org] = await tx<{ id: string }[]>`
      INSERT INTO organizations (name, legal_name, slug)
      VALUES ('Verify Trust', 'Verify Educational Trust', 'verify-trust')
      RETURNING id
    `;
    const [school] = await tx<{ id: string }[]>`
      INSERT INTO schools (organization_id, name, legal_name, code)
      VALUES (${org.id}, 'Verify School', 'Verify School', 'VS1')
      RETURNING id
    `;

    console.log("\n=== scope_nodes_shape_matches_type ===");

    // What insertScopeNode() actually writes for a school: school_id NULL,
    // because a school node's own id IS the schoolId.
    await expectAccept(tx, "school node with NULL school_id is accepted", (q) =>
      q`INSERT INTO scope_nodes (id, type, organization_id)
        VALUES (${school.id}, 'school', ${org.id})`,
    );

    // A class node without school_id yields a DataScope whose schoolId is null
    // — a filter spanning the whole org. This is the leak being closed.
    await expectReject(
      tx,
      "class node WITHOUT school_id is rejected",
      "scope_nodes_shape_matches_type",
      (q) =>
        q`INSERT INTO scope_nodes (id, type, organization_id)
          VALUES (uuidv7(), 'class', ${org.id})`,
    );

    await expectReject(
      tx,
      "section node WITHOUT class_id is rejected",
      "scope_nodes_shape_matches_type",
      (q) =>
        q`INSERT INTO scope_nodes (id, type, organization_id, school_id)
          VALUES (uuidv7(), 'section', ${org.id}, ${school.id})`,
    );

    await expectReject(
      tx,
      "org node whose id <> organization_id is rejected",
      "scope_nodes_shape_matches_type",
      (q) =>
        q`INSERT INTO scope_nodes (id, type, organization_id)
          VALUES (uuidv7(), 'org', ${org.id})`,
    );

    console.log("\n=== role_assignments_org_scope_id_matches_org ===");
    const [u] = await tx<{ id: string }[]>`
      INSERT INTO "user" (id, name, email, updated_at)
      VALUES ('verify-user-1', 'Verify User', 'verify@example.test', now())
      RETURNING id
    `;

    await expectAccept(tx, "org grant with scope_id = organization_id is accepted", (q) =>
      q`INSERT INTO role_assignments (user_id, organization_id, role_type, scope_type, scope_id)
        VALUES (${u.id}, ${org.id}, 'org_admin', 'org', ${org.id})`,
    );

    // scopeCovers() compares node.organizationId to assignment.scope_id, so a
    // divergent scope_id is either a dead grant or one aimed at another tenant.
    await expectReject(
      tx,
      "org grant with divergent scope_id is rejected",
      "role_assignments_org_scope_id_matches_org",
      (q) =>
        q`INSERT INTO role_assignments (user_id, organization_id, role_type, scope_type, scope_id)
          VALUES (${u.id}, ${org.id}, 'org_admin', 'org', uuidv7())`,
    );

    // A school-scoped grant legitimately has scope_id <> organization_id; the
    // constraint must not over-reach and block it.
    await expectAccept(tx, "school grant with scope_id <> organization_id is accepted", (q) =>
      q`INSERT INTO role_assignments (user_id, organization_id, role_type, scope_type, scope_id)
        VALUES (${u.id}, ${org.id}, 'principal', 'school', ${school.id})`,
    );

    console.log("\n=== academic_years_no_overlap_excl ===");

    // A second school in the same org: the constraint keys on school_id, so
    // this is what proves it does not over-reach to the whole tenant.
    const [school2] = await tx<{ id: string }[]>`
      INSERT INTO schools (organization_id, name, legal_name, code)
      VALUES (${org.id}, 'Verify School Two', 'Verify School Two', 'VS2')
      RETURNING id
    `;

    const year = (
      q: Queryable,
      schoolId: string,
      name: string,
      start: string,
      end: string,
      isCurrent = false,
    ) =>
      q`INSERT INTO academic_years
          (organization_id, school_id, name, start_date, end_date, original_end_date, is_current)
        VALUES (${org.id}, ${schoolId}, ${name}, ${start}, ${end}, ${end}, ${isCurrent})`;

    await expectAccept(tx, "first academic year is accepted", (q) =>
      year(q, school.id, "2025-26", "2025-04-01", "2026-03-31"),
    );

    await expectReject(
      tx,
      "overlapping year in same school is rejected",
      "academic_years_no_overlap_excl",
      (q) => year(q, school.id, "2025-26-dup", "2026-01-01", "2026-12-31"),
    );

    // The '[]' bound in the constraint makes a shared boundary date a conflict.
    // If someone rewrites it as '[)' this is the assertion that notices.
    await expectReject(
      tx,
      "year starting on the previous year's end date is rejected",
      "academic_years_no_overlap_excl",
      (q) => year(q, school.id, "2026-27-off", "2026-03-31", "2027-03-30"),
    );

    await expectAccept(tx, "adjacent non-overlapping year is accepted", (q) =>
      year(q, school.id, "2026-27", "2026-04-01", "2027-03-31"),
    );

    await expectAccept(tx, "same dates in a DIFFERENT school are accepted", (q) =>
      year(q, school2.id, "2025-26", "2025-04-01", "2026-03-31"),
    );

    console.log("\n=== academic_years_one_current_excl ===");

    // Dates here are deliberately non-overlapping: if they collided, the
    // overlap constraint would fire first and this test would pass for the
    // wrong reason.
    await expectAccept(tx, "first current year is accepted", (q) =>
      year(q, school2.id, "2026-27", "2026-04-01", "2027-03-31", true),
    );

    await expectReject(
      tx,
      "second current year in same school is rejected",
      "academic_years_one_current_excl",
      (q) => year(q, school2.id, "2027-28", "2027-04-01", "2028-03-31", true),
    );

    await expectAccept(tx, "second NON-current year is accepted", (q) =>
      year(q, school2.id, "2027-28", "2027-04-01", "2028-03-31"),
    );

    await expectAccept(tx, "current year in a DIFFERENT school is accepted", (q) =>
      year(q, school.id, "2027-28", "2027-04-01", "2028-03-31", true),
    );

    console.log("\n=== academic_years_end_after_start ===");

    // An inverted range is refused even without this constraint, because
    // daterange() inside the no-overlap EXCLUDE throws on lower > upper. That
    // makes the NAME the whole point of this assertion: it distinguishes "our
    // stated rule rejected this" from "a Postgres internal happened to". If
    // someone narrows the EXCLUDE constraint later, the incidental guard
    // disappears and only this one remains.
    await expectReject(
      tx,
      "end_date before start_date is rejected",
      "academic_years_end_after_start",
      (q) => year(q, school.id, "2028-29-bad", "2029-03-31", "2028-04-01"),
    );

    // The bound is `>=`, not `>`. A single-day year is absurd but it is not
    // what this constraint exists to prevent, and a constraint that over-reaches
    // is as much a bug as one that under-reaches.
    await expectAccept(tx, "start_date = end_date is accepted", (q) =>
      year(q, school.id, "2029-30", "2029-04-01", "2029-04-01"),
    );

    console.log("\n=== terms_dates_within_year_trg ===");

    // A year for the term assertions to hang off, dated far from the years
    // above so nothing else can fire first.
    await expectAccept(tx, "the terms test year is accepted", (q) =>
      year(q, school.id, "2030-31", "2030-04-01", "2031-03-31"),
    );
    const [termYear] = await tx<{ id: string }[]>`
      SELECT id FROM academic_years WHERE name = '2030-31' AND school_id = ${school.id}
    `;

    const term = (
      q: Queryable,
      name: string,
      seq: number,
      start: string,
      end: string,
      weightage = "100.00",
    ) =>
      q`INSERT INTO terms
          (organization_id, school_id, academic_year_id, name, sequence_number,
           start_date, end_date, weightage)
        VALUES (${org.id}, ${school.id}, ${termYear.id}, ${name}, ${seq},
                ${start}, ${end}, ${weightage})`;

    await expectAccept(tx, "a term inside the year is accepted", (q) =>
      term(q, "Term 1", 1, "2030-04-01", "2030-09-30"),
    );

    // Boundary: a term may share its year's first and last day. If the trigger's
    // comparison ever hardened to strict `<`/`>`, this is the assertion that
    // notices — the mirror of the '[]' bound check on the year overlap above.
    await expectAccept(tx, "a term spanning the WHOLE year is accepted", (q) =>
      term(q, "Full Year", 2, "2030-04-01", "2031-03-31"),
    );

    await expectReject(
      tx,
      "a term starting BEFORE the year is rejected",
      "terms_dates_within_year_trg",
      (q) => term(q, "Early", 3, "2030-03-01", "2030-09-30"),
    );

    await expectReject(
      tx,
      "a term ending AFTER the year is rejected",
      "terms_dates_within_year_trg",
      (q) => term(q, "Late", 3, "2030-10-01", "2031-04-30"),
    );

    // The trigger guards UPDATEs of the dates too, not only inserts — a year
    // extended backwards, or a term dragged out past its year's end, is the
    // same violation arriving by a different statement.
    await expectReject(
      tx,
      "extending a term past the year end is rejected",
      "terms_dates_within_year_trg",
      (q) =>
        q`UPDATE terms SET end_date = '2031-04-30'
          WHERE academic_year_id = ${termYear.id} AND name = 'Term 1'`,
    );

    console.log("\n=== terms row-level CHECKs ===");

    // No EXCLUDE here makes daterange() throw first, so unlike the year case
    // the CHECK is genuinely the only guard — but the NAME still distinguishes
    // "our rule rejected this" from a NOT NULL or a typo.
    await expectReject(
      tx,
      "end_date before start_date is rejected",
      "terms_end_after_start",
      (q) => term(q, "Inverted", 4, "2030-12-01", "2030-11-01"),
    );

    await expectAccept(tx, "a single-day term is accepted", (q) =>
      term(q, "One Day", 4, "2030-12-01", "2030-12-01"),
    );

    await expectReject(
      tx,
      "a duplicate sequence number in one year is rejected",
      "terms_year_sequence_uq",
      (q) => term(q, "Dup Seq", 1, "2030-10-01", "2030-12-31"),
    );

    // The sequence key is per YEAR, not per school: a second year restarts at
    // Term 1. (Non-overlapping with 2030-31, so the year constraint stays out
    // of the way.)
    await expectAccept(tx, "the terms second test year is accepted", (q) =>
      year(q, school.id, "2031-32", "2031-04-01", "2032-03-31"),
    );
    const [nextYear] = await tx<{ id: string }[]>`
      SELECT id FROM academic_years WHERE name = '2031-32' AND school_id = ${school.id}
    `;
    await expectAccept(tx, "the same sequence in a DIFFERENT year is accepted", (q) =>
      q`INSERT INTO terms
          (organization_id, school_id, academic_year_id, name, sequence_number, start_date, end_date)
        VALUES (${org.id}, ${school.id}, ${nextYear.id}, 'Term 1', 1, '2031-04-01', '2031-09-30')`,
    );

    await expectReject(
      tx,
      "weightage 0 is rejected",
      "terms_weightage_range",
      (q) => term(q, "Zero Weight", 5, "2030-10-01", "2030-12-31", "0.00"),
    );

    await expectReject(
      tx,
      "weightage above 100 is rejected",
      "terms_weightage_range",
      (q) => term(q, "Overweight", 5, "2030-10-01", "2030-12-31", "100.01"),
    );

    console.log("\n=== student_enrollments: the year anchor ===");

    // Hard rule 6's structural half: ONE enrollment per student per year, so
    // promotion can only ever INSERT a new row for the next year — the unique
    // index makes a second row for the same (student, year) unrepresentable.
    const [enrStudent] = await tx<{ id: string }[]>`
      INSERT INTO students
        (organization_id, school_id, admission_number, first_name, last_name,
         date_of_birth, gender)
      VALUES (${org.id}, ${school.id}, 'VERIFY-0001', 'Verify', 'Student',
              '2012-06-15', 'female')
      RETURNING id
    `;
    const [enrYear] = await tx<{ id: string }[]>`
      SELECT id FROM academic_years WHERE name = '2030-31' AND school_id = ${school.id}
    `;
    const [nextEnrYear] = await tx<{ id: string }[]>`
      SELECT id FROM academic_years WHERE name = '2031-32' AND school_id = ${school.id}
    `;
    const [enrClass] = await tx<{ id: string }[]>`
      INSERT INTO classes (organization_id, school_id, name, numeric_order)
      VALUES (${org.id}, ${school.id}, 'Verify 6', 6)
      RETURNING id
    `;
    const [enrSection] = await tx<{ id: string }[]>`
      INSERT INTO sections
        (organization_id, school_id, class_id, academic_year_id, name)
      VALUES (${org.id}, ${school.id}, ${enrClass.id}, ${enrYear.id}, 'A')
      RETURNING id
    `;

    const enroll = (
      q: Queryable,
      yearId: string,
      sectionId: string | null,
      status: string,
    ) =>
      q`INSERT INTO student_enrollments
          (organization_id, school_id, student_id, academic_year_id, class_id,
           section_id, enrollment_status)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${yearId},
                ${enrClass.id}, ${sectionId}, ${status})`;

    await expectAccept(tx, "a studying enrollment with a section is accepted", (q) =>
      enroll(q, enrYear.id, enrSection.id, "studying"),
    );

    await expectReject(
      tx,
      "a SECOND enrollment for the same (student, year) is rejected",
      "student_enrollments_student_year_uq",
      (q) => enroll(q, enrYear.id, null, "admitted"),
    );

    // The promotion shape: the NEXT year is a new row, admitted with no
    // section yet — both the year-anchor rule and the nullable-section state
    // in one acceptance.
    await expectAccept(
      tx,
      "the same student in the NEXT year is accepted (promotion inserts)",
      (q) => enroll(q, nextEnrYear.id, null, "admitted"),
    );

    console.log("\n=== Phase 3: attendance config tables (0007) ===");

    // --- academic_calendar: one day-type per school per year per date. ---

    const calDay = (
      q: Queryable,
      schoolId: string,
      yearId: string,
      date: string,
      dayType: string,
    ) =>
      q`INSERT INTO academic_calendar
          (organization_id, school_id, academic_year_id, date, day_type)
        VALUES (${org.id}, ${schoolId}, ${yearId}, ${date}, ${dayType})`;

    await expectAccept(tx, "a calendar day is accepted", (q) =>
      calDay(q, school.id, enrYear.id, "2030-08-15", "holiday"),
    );

    await expectReject(
      tx,
      "a SECOND day-type for the same (school, year, date) is rejected",
      "academic_calendar_school_year_date_uq",
      (q) => calDay(q, school.id, enrYear.id, "2030-08-15", "working"),
    );

    // The key includes the YEAR: the same calendar date recurs every session,
    // and 15 August of next year needs its own row.
    await expectAccept(tx, "the same DATE in the NEXT year is accepted", (q) =>
      calDay(q, school.id, nextEnrYear.id, "2030-08-15", "holiday"),
    );

    // And per-SCHOOL: the second school marks its own 15 August without
    // touching the first school's row. (Uses school2's own year, not a
    // cross-tenant year reference.)
    const [school2Year] = await tx<{ id: string }[]>`
      SELECT id FROM academic_years WHERE name = '2026-27' AND school_id = ${school2.id}
    `;
    await expectAccept(tx, "the same DATE in a DIFFERENT school is accepted", (q) =>
      calDay(q, school2.id, school2Year.id, "2030-08-15", "working"),
    );

    // --- attendance_policies: ONE per school. ---

    const policy = (q: Queryable, schoolId: string, threshold: number | null) =>
      q`INSERT INTO attendance_policies
          (organization_id, school_id, marking_mode, daily_status_rule, threshold_percentage)
        VALUES (${org.id}, ${schoolId}, 'period_wise', 'threshold_percentage', ${threshold})`;

    await expectAccept(tx, "a school's first policy is accepted", (q) =>
      q`INSERT INTO attendance_policies (organization_id, school_id)
        VALUES (${org.id}, ${school.id})`,
    );

    await expectReject(
      tx,
      "a SECOND policy for the same school is rejected",
      "attendance_policies_school_uq",
      (q) => policy(q, school.id, 75),
    );

    await expectAccept(tx, "a policy for a DIFFERENT school is accepted", (q) =>
      policy(q, school2.id, 75),
    );

    // The threshold CHECK fires on UPDATE too — school2's policy is the row
    // under test because school already has its (unique) row.
    await expectReject(
      tx,
      "threshold_percentage 0 is rejected",
      "attendance_policies_threshold_range",
      (q) =>
        q`UPDATE attendance_policies SET threshold_percentage = 0
          WHERE school_id = ${school2.id}`,
    );
    await expectReject(
      tx,
      "threshold_percentage 101 is rejected",
      "attendance_policies_threshold_range",
      (q) =>
        q`UPDATE attendance_policies SET threshold_percentage = 101
          WHERE school_id = ${school2.id}`,
    );
    await expectAccept(tx, "threshold_percentage 100 is accepted", (q) =>
      q`UPDATE attendance_policies SET threshold_percentage = 100
        WHERE school_id = ${school2.id}`,
    );

    // --- periods: unique (section, year, sequence). ---

    const period = (q: Queryable, sectionId: string, yearId: string, seq: number) =>
      q`INSERT INTO periods
          (organization_id, school_id, section_id, academic_year_id, name, sequence_number)
        VALUES (${org.id}, ${school.id}, ${sectionId}, ${yearId}, 'Period 1', ${seq})`;

    await expectAccept(tx, "a section's first period is accepted", (q) =>
      period(q, enrSection.id, enrYear.id, 1),
    );

    await expectReject(
      tx,
      "a duplicate sequence number in one section is rejected",
      "periods_section_year_sequence_uq",
      (q) => period(q, enrSection.id, enrYear.id, 1),
    );

    await expectAccept(tx, "the next sequence in the same section is accepted", (q) =>
      period(q, enrSection.id, enrYear.id, 2),
    );

    // The key is per SECTION: section B restarts at Period 1.
    const [enrSectionB] = await tx<{ id: string }[]>`
      INSERT INTO sections
        (organization_id, school_id, class_id, academic_year_id, name)
      VALUES (${org.id}, ${school.id}, ${enrClass.id}, ${enrYear.id}, 'B')
      RETURNING id
    `;
    await expectAccept(tx, "the same sequence in a DIFFERENT section is accepted", (q) =>
      period(q, enrSectionB.id, enrYear.id, 1),
    );

    console.log("\n=== Phase 3: the record layer (0008) ===");

    // The record-layer fixture: two periods of enrSection (created by the
    // periods block above), the verify user as the marker, and a mid-August
    // date inside 2030-31. No calendar row is needed — the calendar gate is
    // a SERVICE rule; the database only holds the rows the service allows.
    const [period1] = await tx<{ id: string }[]>`
      SELECT id FROM periods
      WHERE section_id = ${enrSection.id} AND sequence_number = 1
    `;
    const [period2] = await tx<{ id: string }[]>`
      SELECT id FROM periods
      WHERE section_id = ${enrSection.id} AND sequence_number = 2
    `;

    const record = (
      q: Queryable,
      date: string,
      periodId: string | null,
      status: string,
    ) =>
      q`INSERT INTO attendance_records
          (organization_id, school_id, student_id, academic_year_id, date,
           class_id, section_id, period_id, status, marked_by)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id}, ${date},
                ${enrClass.id}, ${enrSection.id}, ${periodId}, ${status}, 'verify-user-1')`;

    // --- the daily-mode double-mark guard (hand-written, 0008) ---

    await expectAccept(tx, "a daily-mode record (NULL period) is accepted", (q) =>
      record(q, "2030-08-20", null, "present"),
    );

    // The whole point of the COALESCE sentinel: two NULL period_ids are NOT
    // distinct, so the second same-day mark is refused. A plain unique index
    // would let it through.
    await expectReject(
      tx,
      "a SECOND daily-mode record the same day is rejected",
      "attendance_records_student_day_period_uq",
      (q) => record(q, "2030-08-20", null, "absent"),
    );

    await expectAccept(tx, "another day's daily record is accepted", (q) =>
      record(q, "2030-08-21", null, "present"),
    );

    // Period-wise mode: same student, same day, DIFFERENT periods — the pair
    // the guard exists to permit.
    await expectAccept(tx, "a period-wise record is accepted", (q) =>
      record(q, "2030-08-22", period1.id, "present"),
    );
    await expectAccept(
      tx,
      "a second period the same day is accepted (period-wise pair)",
      (q) => record(q, "2030-08-22", period2.id, "present"),
    );

    await expectReject(
      tx,
      "the SAME period twice in one day is rejected",
      "attendance_records_student_day_period_uq",
      (q) => record(q, "2030-08-22", period1.id, "absent"),
    );

    // --- daily_attendance_status: one answer per student per year per day ---

    const status = (q: Queryable, date: string) =>
      q`INSERT INTO daily_attendance_status
          (organization_id, school_id, student_id, academic_year_id, date,
           class_id, section_id, status, derivation_mode)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id}, ${date},
                ${enrClass.id}, ${enrSection.id}, 'present', 'direct')`;

    await expectAccept(tx, "a daily status row is accepted", (q) =>
      status(q, "2030-08-20"),
    );

    await expectReject(
      tx,
      "a SECOND daily status for the same (student, year, date) is rejected",
      "daily_attendance_status_student_year_date_uq",
      (q) => status(q, "2030-08-20"),
    );

    // --- attendance_summary: partial keys, shape CHECKs, generated column ---

    const summary = (
      q: Queryable,
      periodType: string,
      opts: { month?: number | null; year?: number | null; termId?: string | null } = {},
    ) =>
      q`INSERT INTO attendance_summary
          (organization_id, school_id, student_id, academic_year_id, term_id,
           period_type, month, year, working_days, days_present, days_absent,
           days_late, days_on_leave)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id},
                ${opts.termId ?? null}, ${periodType}, ${opts.month ?? null},
                ${opts.year ?? null}, 10, 8, 1, 1, 0)`;

    // Two terms of the year exist from the terms block above; the term rows
    // are what the old single-composite-key design could not distinguish.
    const termRows = await tx<{ id: string; name: string }[]>`
      SELECT id, name FROM terms WHERE academic_year_id = ${enrYear.id}
      ORDER BY sequence_number LIMIT 2
    `;

    await expectAccept(tx, "a monthly summary is accepted", (q) =>
      summary(q, "monthly", { month: 8, year: 2030 }),
    );

    await expectReject(
      tx,
      "a duplicate monthly summary is rejected",
      "attendance_summary_monthly_uq",
      (q) => summary(q, "monthly", { month: 8, year: 2030 }),
    );

    await expectAccept(tx, "a DIFFERENT month's summary is accepted", (q) =>
      summary(q, "monthly", { month: 9, year: 2030 }),
    );

    await expectReject(
      tx,
      "a monthly row with NO month is rejected (shape)",
      "attendance_summary_monthly_shape",
      (q) => summary(q, "monthly"),
    );

    await expectAccept(tx, "a first term's summary is accepted", (q) =>
      summary(q, "term", { termId: termRows[0].id }),
    );

    await expectAccept(tx, "a second term's summary is accepted", (q) =>
      summary(q, "term", { termId: termRows[1].id }),
    );

    await expectReject(
      tx,
      "a duplicate of the first term's summary is rejected",
      "attendance_summary_term_uq",
      (q) => summary(q, "term", { termId: termRows[0].id }),
    );

    await expectReject(
      tx,
      "a term row carrying a month is rejected (shape)",
      "attendance_summary_term_shape",
      (q) => summary(q, "term", { termId: termRows[0].id, month: 8 }),
    );

    await expectAccept(tx, "the annual summary is accepted", (q) =>
      summary(q, "annual"),
    );

    await expectReject(
      tx,
      "a SECOND annual summary is rejected",
      "attendance_summary_annual_uq",
      (q) => summary(q, "annual"),
    );

    // The generated column: 8 of 10 working days present = 80.00, computed
    // by the DATABASE. If this ever reads null or a wrong value, someone has
    // un-generated the column and code is expected to maintain it.
    await expectAccept(tx, "the generated percentage computes 80.00", async (q) => {
      const [row] = await q<{ attendance_percentage: string }[]>`
        SELECT attendance_percentage FROM attendance_summary
        WHERE student_id = ${enrStudent.id} AND period_type = 'monthly'
          AND month = 8
      `;
      if (row.attendance_percentage !== "80.00") {
        throw new Error(
          `generated percentage is ${row.attendance_percentage}, expected 80.00`,
        );
      }
    });

    console.log("\n=== fees: the configuration layer (0010) ===");

    // Fixtures hang off the enrollment block's class and year — a structure
    // needs a class+year, a line needs a head. All of it rolls back.
    const feeHead = (
      q: Queryable,
      name: string,
      category = "regular",
    ) =>
      q`INSERT INTO fee_heads
          (organization_id, school_id, name, category)
        VALUES (${org.id}, ${school.id}, ${name}, ${category})`;

    const feeStructure = (
      q: Queryable,
      name: string,
      classId = enrClass.id,
    ) =>
      q`INSERT INTO fee_structures
          (organization_id, school_id, academic_year_id, class_id, name)
        VALUES (${org.id}, ${school.id}, ${enrYear.id}, ${classId}, ${name})`;

    const feeLine = (
      q: Queryable,
      structureId: string,
      headId: string,
      amount: string,
    ) =>
      q`INSERT INTO fee_structure_lines
          (organization_id, school_id, fee_structure_id, fee_head_id, frequency, amount)
        VALUES (${org.id}, ${school.id}, ${structureId}, ${headId}, 'monthly', ${amount})`;

    const lateFeeRule = (
      q: Queryable,
      value: string,
      calculation = "flat",
      effectiveFrom = "2030-04-01",
      effectiveTo: string | null = null,
    ) =>
      q`INSERT INTO late_fee_rules
          (organization_id, school_id, calculation_type, value, effective_from, effective_to)
        VALUES (${org.id}, ${school.id}, ${calculation}, ${value}, ${effectiveFrom}, ${effectiveTo})`;

    await expectAccept(tx, "a fee head is accepted", (q) => feeHead(q, "Tuition Fee"));
    await expectReject(
      tx,
      "a duplicate head name in one school is rejected",
      "fee_heads_school_name_uq",
      (q) => feeHead(q, "Tuition Fee"),
    );
    // The uniqueness is per SCHOOL, not per org — the second branch of the
    // trust may name its heads identically.
    await expectAccept(tx, "the same head name in a DIFFERENT school is accepted", (q) =>
      q`INSERT INTO fee_heads (organization_id, school_id, name, category)
        VALUES (${org.id}, ${school2.id}, 'Tuition Fee', 'regular')`,
    );

    await expectAccept(tx, "a structure is accepted", (q) => feeStructure(q, "Class 6 2030-31"));
    await expectReject(
      tx,
      "a SECOND live structure with the same name for a class+year is rejected",
      "fee_structures_class_year_name_uq",
      (q) => feeStructure(q, "Class 6 2030-31"),
    );
    await expectAccept(tx, "a second structure for the class under another name is accepted", (q) =>
      feeStructure(q, "Class 6 2030-31 Commerce"),
    );
    // The resolver reads "the structure for class C in year Y" — a second
    // school's class is a different addressable node, so its structure is free.
    await expectAccept(tx, "a structure for the same class NAME in a DIFFERENT year is accepted", (q) =>
      q`INSERT INTO fee_structures
          (organization_id, school_id, academic_year_id, class_id, name)
        VALUES (${org.id}, ${school.id}, ${nextEnrYear.id}, ${enrClass.id}, 'Class 6 2031-32')`,
    );

    const [head] = await tx<{ id: string }[]>`
      SELECT id FROM fee_heads WHERE name = 'Tuition Fee' AND school_id = ${school.id}
    `;
    const [structure] = await tx<{ id: string }[]>`
      SELECT id FROM fee_structures WHERE name = 'Class 6 2030-31' AND school_id = ${school.id}
    `;

    await expectAccept(tx, "a structure line is accepted", (q) =>
      feeLine(q, structure.id, head.id, "12000.00"),
    );
    await expectReject(
      tx,
      "a SECOND line for the same head+structure is rejected",
      "fee_structure_lines_structure_head_uq",
      (q) => feeLine(q, structure.id, head.id, "999.00"),
    );
    // Hard rule 4's boundary: zero is a legitimate annual amount (a head kept
    // in the structure at no charge); below zero never is. A fresh head, so
    // the unique pair is out of the way and the CHECK is what answers.
    await expectAccept(tx, "the zero-amount line head is accepted", (q) => feeHead(q, "Activity Fee"));
    const [activityHead] = await tx<{ id: string }[]>`
      SELECT id FROM fee_heads WHERE name = 'Activity Fee' AND school_id = ${school.id}
    `;
    await expectAccept(tx, "a ZERO annual amount is accepted", (q) =>
      feeLine(q, structure.id, activityHead.id, "0.00"),
    );

    // Lines use a fresh head each so the unique pair never muddies which
    // constraint fired.
    await expectAccept(tx, "the second line head is accepted", (q) => feeHead(q, "Lab Fee"));
    const [labHead] = await tx<{ id: string }[]>`
      SELECT id FROM fee_heads WHERE name = 'Lab Fee' AND school_id = ${school.id}
    `;
    await expectReject(
      tx,
      "a NEGATIVE amount is rejected",
      "fee_structure_lines_amount_non_negative",
      (q) => feeLine(q, structure.id, labHead.id, "-1.00"),
    );

    await expectAccept(tx, "a late-fee rule is accepted", (q) => lateFeeRule(q, "50.00"));
    await expectReject(
      tx,
      "a late-fee rule with value 0 is rejected",
      "late_fee_rules_value_positive",
      (q) => lateFeeRule(q, "0.00"),
    );
    await expectReject(
      tx,
      "a late-fee rule ending before it starts is rejected",
      "late_fee_rules_date_order",
      (q) => lateFeeRule(q, "50.00", "flat", "2030-10-01", "2030-09-01"),
    );
    // A single-day rule window is absurd but legitimate — the bound is >=, and
    // a constraint that over-reaches is its own bug (the terms precedent).
    await expectAccept(tx, "a single-day late-fee window is accepted", (q) =>
      lateFeeRule(q, "50.00", "flat", "2030-10-01", "2030-10-01"),
    );

    console.log("\n=== fees: resolution, billing, collection, ledger (0011) ===");

    // A bespoke rejection helper: the ledger trigger RAISEs a plain exception
    // (SQLSTATE P0001) with NO constraint_name, so expectReject's name check
    // cannot apply. The MESSAGE is the identity here instead.
    async function expectTriggerReject(
      tx: Queryable,
      label: string,
      run: (q: Queryable) => Promise<unknown>,
    ) {
      try {
        await tx.savepoint(async (sp) => {
          await run(sp as Queryable);
          throw new Error(ACCEPTED);
        });
        report(label, false, "statement was ACCEPTED but should have been rejected");
      } catch (error) {
        if (error instanceof Error && error.message === ACCEPTED) {
          report(label, false, "statement was ACCEPTED but should have been rejected");
          return;
        }
        report(label, String(error).includes("append-only"), String(error).slice(0, 120));
      }
    }

    // The chain a full fee reality needs: year/class/structure/head already
    // exist from the 0010 block; the assignment adds the enrollment (the
    // year anchor) and the student.
    const [feeEnrollment] = await tx<{ id: string }[]>`
      SELECT id FROM student_enrollments
      WHERE student_id = ${enrStudent.id} AND academic_year_id = ${enrYear.id}
      LIMIT 1
    `;

    const assignment = (
      q: Queryable,
      studentId: string,
      enrollmentId: string,
    ) =>
      q`INSERT INTO student_fee_assignments
          (organization_id, school_id, student_id, enrollment_id, academic_year_id,
           fee_structure_id, fee_effective_from)
        VALUES (${org.id}, ${school.id}, ${studentId}, ${enrollmentId}, ${enrYear.id},
                ${structure.id}, '2030-04-01')`;

    await expectAccept(tx, "a fee assignment is accepted", (q) =>
      assignment(q, enrStudent.id, feeEnrollment.id),
    );
    await expectReject(
      tx,
      "a SECOND assignment for the same student+year is rejected",
      "student_fee_assignments_student_year_uq",
      (q) => assignment(q, enrStudent.id, feeEnrollment.id),
    );

    const [feeAssignment] = await tx<{ id: string }[]>`
      SELECT id FROM student_fee_assignments WHERE student_id = ${enrStudent.id}
    `;

    const installment = (
      q: Queryable,
      headId: string,
      number: number,
      amount: string,
      concession: string,
      net: string,
      paid: string,
    ) =>
      q`INSERT INTO fee_installments
          (organization_id, school_id, student_fee_assignment_id, student_id,
           academic_year_id, fee_head_id, period_key, amount,
           concession_amount, net_amount, due_date, paid_amount)
        VALUES (${org.id}, ${school.id}, ${feeAssignment.id}, ${enrStudent.id},
                ${enrYear.id}, ${headId}, ${String(number)}, ${amount},
                ${concession}, ${net}, '2030-04-10', ${paid})`;

    await expectAccept(tx, "an installment is accepted", (q) =>
      installment(q, head.id, 1, "1000.00", "100.00", "900.00", "200.00"),
    );
    await expectReject(
      tx,
      "a duplicate due (assignment, head, period) is rejected",
      "fee_installments_assignment_head_period_uq",
      (q) => installment(q, head.id, 1, "1000.00", "0.00", "1000.00", "0"),
    );
    await expectReject(
      tx,
      "net_amount <> amount - concession is rejected",
      "fee_installments_net_matches_parts",
      (q) => installment(q, labHead.id, 1, "1000.00", "100.00", "999.00", "0"),
    );

    // The H1 backstops: stacked concessions can never invert dues. Each
    // bad shape uses a FRESH head so the unique pair is out of the way.
    await expectAccept(tx, "the clamp test head is accepted", (q) => feeHead(q, "Clamp Fee"));
    const [clampHead] = await tx<{ id: string }[]>`
      SELECT id FROM fee_heads WHERE name = 'Clamp Fee' AND school_id = ${school.id}
    `;
    // A stacked-concession overflow (concession > amount) is refused by the
    // CAP first; that refusal is what keeps net non-negative downstream —
    // the two CHECKs are a chain, and the chain's first link biting is the
    // assertion. (net < 0 is unreachable without also breaking the cap, so
    // the cap's rejection IS the net floor's proof.)
    await expectReject(
      tx,
      "a stacked-concession overflow is rejected (cap bites first)",
      "fee_installments_concession_capped",
      (q) => installment(q, clampHead.id, 1, "1000.00", "1100.00", "-100.00", "0"),
    );
    await expectReject(
      tx,
      "a concession EXCEEDING the amount is rejected",
      "fee_installments_concession_capped",
      (q) => installment(q, clampHead.id, 2, "1000.00", "1100.00", "0", "0"),
    );
    await expectReject(
      tx,
      "paid_amount beyond net (on a live status) is rejected",
      "fee_installments_paid_capped",
      (q) => installment(q, clampHead.id, 3, "1000.00", "0.00", "1000.00", "1000.01"),
    );
    // A waived row may carry its zero paid_amount under the cap's OR leg.
    await expectAccept(tx, "a waived installment with paid_amount 0 is accepted", (q) =>
      q`INSERT INTO fee_installments
          (organization_id, school_id, student_fee_assignment_id, student_id,
           academic_year_id, fee_head_id, period_key, amount,
           concession_amount, net_amount, due_date, paid_amount, payment_status)
        VALUES (${org.id}, ${school.id}, ${feeAssignment.id}, ${enrStudent.id},
                ${enrYear.id}, ${clampHead.id}, '4', '500.00', '500.00', '0.00',
                '2030-05-10', '0', 'waived')`,
    );

    // The generated column: the DATABASE computes balance, no code path may
    // store it. 900.00 net − 200.00 paid = 700.00, exactly.
    await expectAccept(tx, "the generated balance computes 700.00", async (q) => {
      const [row] = await q<{ balance_amount: string }[]>`
        SELECT balance_amount FROM fee_installments
        WHERE student_fee_assignment_id = ${feeAssignment.id} AND period_key = '1'
      `;
      if (row.balance_amount !== "700.00") {
        throw new Error(`generated balance is ${row.balance_amount}, expected 700.00`);
      }
    });

    // The receipt counter and its backstop.
    const payment = (q: Queryable, receipt: string, studentId: string, amount = "500.00") =>
      q`INSERT INTO fee_payments
          (organization_id, school_id, student_id, academic_year_id, receipt_number,
           amount, payment_date, payment_mode)
        VALUES (${org.id}, ${school.id}, ${studentId}, ${enrYear.id}, ${receipt},
                ${amount}, '2030-04-15', 'cash')`;

    await expectAccept(tx, "a payment is accepted", (q) => payment(q, "RCP-2030-00001", enrStudent.id));
    await expectReject(
      tx,
      "the same receipt number in the SAME school is rejected",
      "fee_payments_school_receipt_uq",
      (q) => payment(q, "RCP-2030-00001", enrStudent.id),
    );
    // The backstop is per school: the OTHER branch's receipt #1 is free.
    const [school2Student] = await tx<{ id: string }[]>`
      INSERT INTO students
        (organization_id, school_id, admission_number, first_name, last_name,
         date_of_birth, gender)
      VALUES (${org.id}, ${school2.id}, 'VERIFY-0002', 'Verify', 'Second',
              '2012-06-15', 'male')
      RETURNING id
    `;
    await expectAccept(tx, "the same receipt number in a DIFFERENT school is accepted", (q) =>
      q`INSERT INTO fee_payments
          (organization_id, school_id, student_id, academic_year_id, receipt_number,
           amount, payment_date, payment_mode)
        VALUES (${org.id}, ${school2.id}, ${school2Student.id}, ${enrYear.id},
                'RCP-2030-00001', '500.00', '2030-04-15', 'cash')`,
    );

    // The idempotency key: unique per school where present; absent is fine.
    await expectAccept(tx, "a payment WITHOUT client_reference is accepted", (q) =>
      q`INSERT INTO fee_payments
          (organization_id, school_id, student_id, academic_year_id, receipt_number,
           amount, payment_date, payment_mode)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id},
                'RCP-2030-00002', '300.00', '2030-04-16', 'upi')`,
    );
    await expectAccept(tx, "a payment WITH a client_reference is accepted", (q) =>
      q`INSERT INTO fee_payments
          (organization_id, school_id, student_id, academic_year_id, receipt_number,
           amount, late_fee_amount, payment_date, payment_mode, client_reference)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id},
                'RCP-2030-00003', '300.00', '20.00', '2030-04-16', 'upi', 'pos-abc-123')`,
    );
    await expectReject(
      tx,
      "the SAME client_reference in the same school is rejected (idempotency backstop)",
      "fee_payments_school_client_reference_uq",
      (q) =>
        q`INSERT INTO fee_payments
            (organization_id, school_id, student_id, academic_year_id, receipt_number,
             amount, payment_date, payment_mode, client_reference)
          VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id},
                  'RCP-2030-00004', '300.00', '2030-04-16', 'upi', 'pos-abc-123')`,
    );

    // The generated total: 300.00 principal + 20.00 frozen late fee = 320.00.
    await expectAccept(tx, "the generated total computes 320.00", async (q) => {
      const [row] = await q<{ total_amount: string }[]>`
        SELECT total_amount FROM fee_payments WHERE receipt_number = 'RCP-2030-00003'
      `;
      if (row.total_amount !== "320.00") {
        throw new Error(`generated total is ${row.total_amount}, expected 320.00`);
      }
    });

    // Allocations: the pair unique, the amount positive.
    const [firstPayment] = await tx<{ id: string }[]>`
      SELECT id FROM fee_payments WHERE receipt_number = 'RCP-2030-00001'
    `;
    const [firstInstallment] = await tx<{ id: string }[]>`
      SELECT id FROM fee_installments WHERE student_fee_assignment_id = ${feeAssignment.id}
        AND period_key = '1'
    `;
    const allocation = (q: Queryable, amount: string) =>
      q`INSERT INTO payment_allocations
          (organization_id, school_id, payment_id, installment_id, amount_allocated)
        VALUES (${org.id}, ${school.id}, ${firstPayment.id}, ${firstInstallment.id}, ${amount})`;

    await expectAccept(tx, "an allocation is accepted", (q) => allocation(q, "200.00"));
    await expectReject(
      tx,
      "a duplicate allocation pair is rejected",
      "payment_allocations_payment_installment_uq",
      (q) => allocation(q, "100.00"),
    );

    // The ledger: INSERT open, UPDATE/DELETE forbidden by the trigger.
    await expectAccept(tx, "a ledger INSERT is accepted (append-only keeps INSERT open)", (q) =>
      q`INSERT INTO financial_transactions
          (organization_id, school_id, student_id, academic_year_id, transaction_type,
           direction, amount, reference_id, reference_table, receipt_number, transaction_date)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id}, 'fee_payment',
                'credit', '500.00', ${firstPayment.id}, 'fee_payments', 'RCP-2030-00001',
                '2030-04-15')`,
    );
    await expectTriggerReject(
      tx,
      "a ledger UPDATE is rejected by the trigger",
      (q) =>
        q`UPDATE financial_transactions SET amount = '999.00'
          WHERE receipt_number = 'RCP-2030-00001'`,
    );
    await expectTriggerReject(
      tx,
      "a ledger DELETE is rejected by the trigger",
      (q) =>
        q`DELETE FROM financial_transactions WHERE receipt_number = 'RCP-2030-00001'`,
    );

    // Opening balances: the origin-year tag, the unique triple, the floor.
    const [originYear] = await tx<{ id: string }[]>`
      SELECT id FROM academic_years WHERE name = '2031-32' AND school_id = ${school.id}
    `;
    const openingBalance = (q: Queryable, amount: string) =>
      q`INSERT INTO opening_balances
          (organization_id, school_id, student_id, academic_year_id,
           origin_academic_year_id, amount, description)
        VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${originYear.id},
                ${enrYear.id}, ${amount}, 'Carried forward from 2030-31')`;

    await expectAccept(tx, "an opening balance is accepted", (q) => openingBalance(q, "150.00"));
    await expectReject(
      tx,
      "a duplicate (student, year, origin) opening balance is rejected",
      "opening_balances_student_year_origin_uq",
      (q) => openingBalance(q, "150.00"),
    );
    await expectReject(
      tx,
      "a ZERO opening balance is rejected (nothing to carry is not a row)",
      "opening_balances_amount_positive",
      (q) => openingBalance(q, "0.00"),
    );

    // Concessions: percentage capped at 100, computed amount non-negative.
    await expectReject(
      tx,
      "a percentage concession over 100 is rejected",
      "fee_concessions_percentage_range",
      (q) =>
        q`INSERT INTO fee_concessions
            (organization_id, school_id, student_fee_assignment_id, concession_type,
             calculation_type, value, concession_amount, valid_from)
          VALUES (${org.id}, ${school.id}, ${feeAssignment.id}, 'merit_scholarship',
                  'percentage', '101.00', '101.00', '2030-04-01')`,
    );

    // Refunds: the amount floor; the FK to the original payment is the
    // reference-the-original rule's structural half.
    await expectReject(
      tx,
      "a zero refund is rejected",
      "fee_refunds_amount_positive",
      (q) =>
        q`INSERT INTO fee_refunds
            (organization_id, school_id, student_id, academic_year_id,
             original_payment_id, refund_amount, refund_date, refund_mode, reason)
          VALUES (${org.id}, ${school.id}, ${enrStudent.id}, ${enrYear.id},
                  ${firstPayment.id}, '0.00', '2030-04-20', 'cash', 'duplicate entry')`,
    );
  });

  console.log("\n=== exams: schema guards (0013-0015, the ADR-013 pair) ===");
  await inRollback(async (tx) => {
    // A minimal exam world: org → school → year → term → class → subject →
    // student → enrollment, plus the config the chain reads (a subject type,
    // a default grading scale with one band, a class-subject mapping).
    const [examOrg] = await tx<{ id: string }[]>`
      INSERT INTO organizations (name, legal_name, slug)
      VALUES ('Verify Exams Trust', 'Verify Exams Educational Trust', 'verify-exams-trust')
      RETURNING id
    `;
    const [examSchool] = await tx<{ id: string }[]>`
      INSERT INTO schools (organization_id, name, legal_name, code)
      VALUES (${examOrg.id}, 'Verify Exams School', 'Verify Exams School', 'VX1')
      RETURNING id
    `;
    const [examYear] = await tx<{ id: string }[]>`
      INSERT INTO academic_years (organization_id, school_id, name, start_date, end_date, original_end_date)
      VALUES (${examOrg.id}, ${examSchool.id}, '2031-32', '2031-04-01', '2032-03-31', '2032-03-31')
      RETURNING id
    `;
    const [examTerm] = await tx<{ id: string }[]>`
      INSERT INTO terms (organization_id, school_id, academic_year_id, name, sequence_number, start_date, end_date)
      VALUES (${examOrg.id}, ${examSchool.id}, ${examYear.id}, 'Term 1', 1, '2031-04-01', '2031-09-30')
      RETURNING id
    `;
    const [examClass] = await tx<{ id: string }[]>`
      INSERT INTO classes (organization_id, school_id, name, numeric_order)
      VALUES (${examOrg.id}, ${examSchool.id}, 'Exam Class 8', 8)
      RETURNING id
    `;
    const [examSubject] = await tx<{ id: string }[]>`
      INSERT INTO subjects (organization_id, school_id, name)
      VALUES (${examOrg.id}, ${examSchool.id}, 'Verify Mathematics')
      RETURNING id
    `;
    const [examStudent] = await tx<{ id: string }[]>`
      INSERT INTO students
        (organization_id, school_id, admission_number, first_name, last_name,
         date_of_birth, gender)
      VALUES (${examOrg.id}, ${examSchool.id}, 'VERIFY-E001', 'Verify', 'Exam Student',
              '2012-06-15', 'male')
      RETURNING id
    `;
    await tx`
      INSERT INTO student_enrollments
        (organization_id, school_id, student_id, academic_year_id, class_id)
      VALUES (${examOrg.id}, ${examSchool.id}, ${examStudent.id}, ${examYear.id}, ${examClass.id})
    `;
    const [examSubjectType] = await tx<{ id: string }[]>`
      INSERT INTO subject_types (organization_id, school_id, name)
      VALUES (${examOrg.id}, ${examSchool.id}, 'Main Subjects')
      RETURNING id
    `;
    const [examScale] = await tx<{ id: string }[]>`
      INSERT INTO grading_scales (organization_id, school_id, name, is_default)
      VALUES (${examOrg.id}, ${examSchool.id}, 'Verify 8-Point', true)
      RETURNING id
    `;
    await tx`
      INSERT INTO grading_scale_bands
        (organization_id, school_id, grading_scale_id, min_marks, max_marks, grade_label, grade_point, sequence_number)
      VALUES (${examOrg.id}, ${examSchool.id}, ${examScale.id}, '0.00', '100.00', 'A', '10.00', 1)
    `;
    await tx`
      INSERT INTO class_subject_mappings
        (organization_id, school_id, academic_year_id, class_id, subject_id, subject_type_id)
      VALUES (${examOrg.id}, ${examSchool.id}, ${examYear.id}, ${examClass.id}, ${examSubject.id}, ${examSubjectType.id})
    `;
    const [exam] = await tx<{ id: string }[]>`
      INSERT INTO exams (organization_id, school_id, academic_year_id, term_id, name)
      VALUES (${examOrg.id}, ${examSchool.id}, ${examYear.id}, ${examTerm.id}, 'Verify Term 1 Final')
      RETURNING id
    `;
    const [examSchedule] = await tx<{ id: string }[]>`
      INSERT INTO exam_subject_schedules
        (organization_id, school_id, exam_id, class_id, subject_id, exam_date, start_time, duration_minutes)
      VALUES (${examOrg.id}, ${examSchool.id}, ${exam.id}, ${examClass.id}, ${examSubject.id},
              '2031-09-10', '09:00:00', 180)
      RETURNING id
    `;
    const [examComponent] = await tx<{ id: string }[]>`
      INSERT INTO exam_components
        (organization_id, school_id, schedule_id, name, max_marks, pass_marks, weightage_percentage)
      VALUES (${examOrg.id}, ${examSchool.id}, ${examSchedule.id}, 'Theory', '80.00', '27.00', '100.00')
      RETURNING id
    `;

    // Each case gets a FRESH component — the (student, exam, component)
    // unique index would otherwise reject the second insert of the same
    // triple, masking the rule under test.
    let componentSeq = 0;
    const componentResult = (
      q: Queryable,
      marks: string | null,
      status: string,
      absent: boolean,
    ) => {
      componentSeq += 1;
      const componentName = `Theory v${componentSeq}`;
      return (async () => {
        const [comp] = await q`
          INSERT INTO exam_components
            (organization_id, school_id, schedule_id, name, max_marks, pass_marks, weightage_percentage)
          VALUES (${examOrg.id}, ${examSchool.id}, ${examSchedule.id}, ${componentName}, '80.00', '27.00', '100.00')
          RETURNING id
        `;
        return q`INSERT INTO student_component_results
            (organization_id, school_id, student_id, exam_id, schedule_id, component_id,
             marks_obtained, result_status, is_absent)
          VALUES (${examOrg.id}, ${examSchool.id}, ${examStudent.id}, ${exam.id}, ${examSchedule.id},
                  ${comp.id}, ${marks}, ${status}, ${absent})`;
      })();
    };

    // Partial entry is valid: a draft row may be empty.
    await expectAccept(tx, "a draft component result with no value is accepted", (q) =>
      componentResult(q, null, "draft", false),
    );
    // Absence is not zero: an absent row carries a flag, not a mark.
    await expectAccept(tx, "an absent entered row (flag, no mark) is accepted", (q) =>
      componentResult(q, null, "entered", true),
    );
    // THE ADR-013 GUARD: no mark may exceed its component's max.
    await expectReject(
      tx,
      "marks above the component max are rejected by the trigger",
      "student_component_results_marks_max_trg",
      (q) => componentResult(q, "81.00", "entered", false),
    );
    await expectAccept(tx, "marks within the component max are accepted", (q) =>
      componentResult(q, "62.00", "entered", false),
    );
    await expectReject(
      tx,
      "a non-draft row with no value, flag, or grade is rejected",
      "student_component_results_value_present",
      (q) => componentResult(q, null, "entered", false),
    );

    // THE OTHER ADR-013 GUARD: first use locks the scale, forever.
    await expectAccept(tx, "a subject result referencing the scale is accepted", (q) =>
      q`INSERT INTO student_subject_results
          (organization_id, school_id, student_id, exam_id, subject_id,
           marks_obtained, max_marks, pass_marks, final_marks, is_passed,
           counts_toward_result, is_graded_only, grading_scale_id)
        VALUES (${examOrg.id}, ${examSchool.id}, ${examStudent.id}, ${exam.id}, ${examSubject.id},
                '62.00', '80.00', '27.00', '62.00', true,
                true, false, ${examScale.id})`,
    );
    const [lockedScale] = await tx<{ is_locked: boolean }[]>`
      SELECT is_locked FROM grading_scales WHERE id = ${examScale.id}
    `;
    report(
      "first use locked the grading scale",
      lockedScale?.is_locked === true,
      `is_locked = ${lockedScale?.is_locked}`,
    );
  });

  // Asserts the rollback, not an empty database: `pnpm db:seed` legitimately
  // leaves rows here, so counting the whole table would fail spuriously on any
  // seeded environment. What must be true is that nothing THIS SCRIPT wrote
  // survived — hence keying on the slug it inserts.
  const [{ count }] = await sql<{ count: string }[]>`
    SELECT count(*) FROM organizations WHERE slug = 'verify-trust'
  `;
  report("rollback left no verify-trust rows behind", count === "0", `count = ${count}`);

  console.log(failures === 0 ? "\nAll checks passed.\n" : `\n${failures} CHECK(S) FAILED.\n`);
  await sql.end({ timeout: 5 });
  if (failures > 0) throw new Error(`${failures} verification check(s) failed`);
}

main().catch(async (error) => {
  console.error("\nverify-schema FAILED:\n", error);
  await sql.end({ timeout: 5 }).catch(() => {});
  throw error;
});
