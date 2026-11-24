/**
 * Seed — `pnpm db:seed`.
 *
 * Creates the minimum needed to sign in and exercise the authorization spine:
 * one organization (the tenant, ADR-001), TWO schools under it, and two staff
 * logins whose grants sit at different levels of the scope tree.
 *
 * WHY TWO SCHOOLS. One school proves nothing. Every interesting property of
 * `scopeWhere` is about what a caller CANNOT see, and with a single school a
 * broken tenancy filter and a correct one return exactly the same row. The
 * second school is the control.
 *
 * WHY THIS LIVES IN apps/api AND NOT packages/db (ADR-020). A seed is a
 * composition root: it needs @repo/auth to hash a password (hard rule 9),
 * @repo/services to create a school and its scope node in one transaction
 * (hard rule 12), and @repo/authz for the default permission matrix. All three
 * already depend on @repo/db, so seeding from inside @repo/db would invert the
 * type chain and put a cycle in turbo's graph.
 *
 * IDEMPOTENT. Every step is find-or-create, so re-running changes nothing.
 * Nothing here deletes (hard rule 2) — if you want a clean slate, drop the
 * database and re-migrate.
 */
import { auth } from "@repo/auth";
import {
  DEFAULT_ROLE_PERMISSIONS,
  invalidateUserAuthCache,
  ROLE_TYPES,
  type DataScope,
  type RoleType,
  type ScopeType,
} from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  subjectTypes,
  classes,
  examComponents,
  exams,
  gradingScales,
  organizations,
  orgRolePermissions,
  passCriteria,
  roleAssignments,
  schools,
  sections,
  sectionTeacherAssignments,
  staff,
  studentComponentResults,
  studentEnrollments,
  studentPortalAccess,
  students,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import {
  academicService,
  assignmentService,
  attendanceService,
  enrollmentService,
  examConfigService,
  examMarksService,
  resultsPublishService,
  resultsV2Service,
  feesBillingService,
  feesCollectionService,
  feesService,
  studentService,
  organizationService,
  subjectService,
  termService,
} from "@repo/services";
import {
  feeHeads,
  feeInstallments,
  feePayments,
  feeStructureLines,
  feeStructures,
  studentFeeAssignments,
} from "@repo/db/schema";
import { revokeUserSessions, setUserPassword } from "@repo/auth/credentials";
import { and, eq, inArray, isNull } from "drizzle-orm";

// Stable identifiers. The seed finds rows by these, which is what makes
// re-running it a no-op rather than a duplicate-key error.
const ORG_SLUG = "demo-trust";
const SCHOOL_A_CODE = "MAIN";
const SCHOOL_B_CODE = "NORTH";

const ADMIN_EMAIL = "admin@demo-trust.test";
const PRINCIPAL_EMAIL = "principal@demo-trust.test";
const TEACHER_EMAIL = "teacher@demo-trust.test";
const SUBJECT_TEACHER_EMAIL = "subject-teacher@demo-trust.test";
/** Dev only. The production bootstrap is a separate, deliberate flow. */
const SEED_PASSWORD = "Password123!";

// Academic structure — the minimum that lets the smoke test prove the year
// tenancy filter and the read_history gate. School A gets TWO years, one
// current and one closed: with a single year a broken history gate and a
// correct one return the same row, so the closed year is the control. The
// ranges do not overlap and only one year per school is promoted to current,
// because both are EXCLUDE constraints checked per statement (ADR-013) — a
// seed that violates either aborts the run rather than warning.
const CLASS_A_NAME = "Class 6";
const CLASS_A_ORDER = 6;
/**
 * A second class in school A that NOBODY is scoped to. It is the sibling the
 * B7 verification needs: a class-scoped teacher asking for it by id must get
 * NOT_FOUND (her grant does not reach it), while an org- or school-scoped
 * caller reads it fine — proof that overlap reads discriminate between rows,
 * not just between roles.
 */
const CLASS_SIBLING_NAME = "Class 7";
const CLASS_SIBLING_ORDER = 7;
/** The one section under Class 6, scoped to the subject teacher below. */
const SECTION_A_NAME = "A";

// School A's catalogue: two subjects. School B gets "Mathematics" too — the
// SAME NAME, deliberately: the unique index is per school, so a broken
// tenancy filter cannot be saved by a name-based filter, and the smoke's
// negative assertions are the only thing that notices the leak.
const SUBJECT_MATH_NAME = "Mathematics";
const SUBJECT_MATH_CODE = "MAT";
const SUBJECT_PHYSICS_NAME = "Physics";
const SUBJECT_PHYSICS_CODE = "PHY";

/**
 * The seed is written against 2025-26 as the current session. By default it
 * stays there: the authz smoke and the web e2e pin dates and weekdays in that
 * calendar. `--current-session` shifts every session date by whole years so
 * the current session is the April–March one containing today — a demo where
 * dues are past, current and future instead of all overdue. Run the smoke and
 * e2e against a default seed.
 */
const REFERENCE_START_YEAR = 2025;
const SHIFT_TO_TODAY = process.argv.includes("--current-session");
const SESSION_START_YEAR = (() => {
  if (!SHIFT_TO_TODAY) return REFERENCE_START_YEAR;
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
})();
const YEAR_SHIFT = SESSION_START_YEAR - REFERENCE_START_YEAR;

/** A 2025-26-calendar date, moved by the session shift. */
function sd(iso: string): string {
  return `${Number(iso.slice(0, 4)) + YEAR_SHIFT}${iso.slice(4)}`;
}

function sessionName(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

const YEAR_CURRENT = {
  name: sessionName(SESSION_START_YEAR),
  startDate: sd("2025-04-01"),
  endDate: sd("2026-03-31"),
} as const;
const YEAR_CLOSED = {
  name: sessionName(SESSION_START_YEAR - 1),
  startDate: sd("2024-04-01"),
  endDate: sd("2025-03-31"),
} as const;

/**
 * School B's mirror of Class 6. The SAME NAME, deliberately, like the
 * subjects: classes are unique per school, so a broken tenancy filter cannot
 * be saved by a name-based filter, and the smoke's cross-branch create
 * attempts name this row and must be refused.
 */
const CLASS_B_NAME = "Class 6";
const CLASS_B_ORDER = 6;

// Terms: the current year is split (Term 1 + Term 2), the closed year and
// school B run one "Full Year" row. The closed year's term is the smoke's
// non-vacuity control — the principal's history-gated list must return a real
// row, so a teacher's empty answer is the gate biting, not an empty table.
const TERM_1_NAME = "Term 1";
const TERM_2_NAME = "Term 2";
const TERM_FULL_NAME = "Full Year";

// Students + the parent portal. Two Class 6 students — one sectioned (the
// subject teacher's roster), one admitted with no section yet (the admitted
// state, live) — and school B's own student for the cross-branch byId denial.
// The parent login owns BOTH portal-access rows but one is inactive: the
// portal list must return exactly one child's enrollments.
const STUDENT_1_ADMISSION = "DEMO-0001";
const STUDENT_2_ADMISSION = "DEMO-0002";
const STUDENT_B_ADMISSION = "DEMO-B-0001";
const PARENT_EMAIL = "parent@demo-trust.test";

async function findOrCreateOrganization() {
  const [existing] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, ORG_SLUG));

  if (existing) {
    console.log(`  = organization ${ORG_SLUG} (exists)`);
    return existing;
  }

  // Goes through the service, not a raw insert: createOrganization also copies
  // DEFAULT_ROLE_PERMISSIONS into org_role_permissions in the same
  // transaction. An org without that matrix has roles that grant nothing, and
  // the failure looks like a permissions bug rather than a missing seed step.
  const organization = await organizationService.createOrganization({
    name: "Demo Trust",
    legalName: "Demo Educational Trust",
    slug: ORG_SLUG,
    email: "office@demo-trust.test",
    phone: "9800000000",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700001",
  });

  console.log(`  + organization ${ORG_SLUG}`);
  return organization;
}

/**
 * Backfill the org's permission matrix to match DEFAULT_ROLE_PERMISSIONS.
 *
 * The demo org is a FIXTURE, not a real tenant. `createOrganization` copies the
 * defaults once at creation and — per ADR-011 — never touches them again, so an
 * org seeded before a permission was added (e.g. `academic_year:read_history`,
 * ADR-024, or the class teacher's `academic_year:read`) is missing it forever.
 * That is correct for a real trust, which owns its matrix; it is wrong for a
 * test fixture that must exercise the CURRENT code — without this, the smoke
 * test's history-gate checks fail on any org first seeded before those
 * permissions existed.
 *
 * INSERT-only (onConflictDoNothing): it adds the pairs the matrix lacks and
 * never removes one, so it is a no-op on a fresh org and cannot clobber a real
 * org's deliberate edits. Mirrors the copy in
 * organization.service.createOrganization; the production invariant is untouched
 * because production orgs are never seeded.
 */
async function syncDefaultPermissions(organizationId: string) {
  const rows = ROLE_TYPES.flatMap((roleType) =>
    DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({
      organizationId,
      roleType,
      permission,
    })),
  );

  const inserted = await db
    .insert(orgRolePermissions)
    .values(rows)
    .onConflictDoNothing()
    .returning();

  console.log(
    inserted.length > 0
      ? `  + backfilled ${inserted.length} permission(s) to match defaults`
      : `  = permission matrix already current`,
  );
}

async function findOrCreateSchool(
  organizationId: string,
  code: string,
  name: string,
  legalName: string,
) {
  const [existing] = await db
    .select()
    .from(schools)
    .where(and(eq(schools.organizationId, organizationId), eq(schools.code, code)));

  if (existing) {
    console.log(`  = school ${code} (exists)`);
    return existing;
  }

  // Again the service, for hard rule 12: this inserts the scope_nodes row in
  // the same transaction. A school without its node is unreachable — every
  // request against it 403s, including from the admin who created it.
  const school = await organizationService.createSchool(organizationId, {
    name,
    legalName,
    code,
    board: "cbse",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700001",
  });

  console.log(`  + school ${code}`);
  return school;
}

/**
 * Creates the login through better-auth, never by inserting into `user`
 * directly (hard rule 9). better-auth owns password hashing and the matching
 * `account` row; a hand-rolled insert produces a user who cannot sign in.
 */
async function findOrCreateUser(email: string, name: string) {
  const [existing] = await db.select().from(user).where(eq(user.email, email));

  if (existing) {
    console.log(`  = user ${email} (exists)`);
    return existing;
  }

  await auth.api.signUpEmail({
    body: { name, email, password: SEED_PASSWORD },
  });

  const [created] = await db.select().from(user).where(eq(user.email, email));

  if (!created) {
    throw new Error(`better-auth reported success but no user row exists for ${email}.`);
  }

  console.log(`  + user ${email}`);
  return created;
}

async function findOrCreateStaff(
  organizationId: string,
  schoolId: string,
  userId: string,
  employeeCode: string,
  firstName: string,
  lastName: string,
  designation: string,
) {
  const [existing] = await db
    .select()
    .from(staff)
    .where(
      and(eq(staff.organizationId, organizationId), eq(staff.employeeCode, employeeCode)),
    );

  if (existing) {
    console.log(`  = staff ${employeeCode} (exists)`);
    return existing;
  }

  // One login is one current staff record (ADR-068, ADR-074). A later block
  // that names the same login under another code gets the existing record,
  // never a second one.
  const [mine] = await db
    .select()
    .from(staff)
    .where(
      and(
        eq(staff.organizationId, organizationId),
        eq(staff.userId, userId),
        inArray(staff.status, ["active", "on_leave", "suspended"]),
      ),
    );

  if (mine) {
    console.log(`  = staff ${employeeCode} (this login already has ${mine.employeeCode})`);
    return mine;
  }

  const [created] = await db
    .insert(staff)
    .values({
      organizationId,
      // notNull, so even an org-level admin has a primary posting.
      schoolId,
      userId,
      employeeCode,
      firstName,
      lastName,
      designation,
      // ADR-068: teachers show in the teaching pickers.
      teachesClasses: /teacher/i.test(designation ?? ""),
    })
    .returning();

  if (!created) throw new Error(`Failed to create staff ${employeeCode}.`);

  console.log(`  + staff ${employeeCode}`);
  return created;
}

/**
 * Grants a role at a scope.
 *
 * For scopeType 'org' the scopeId MUST equal the organizationId — there is a
 * CHECK constraint on this (ADR-019), because scopeCovers() resolves an
 * org grant by comparing node.organizationId against assignment.scopeId. If
 * the two diverge the grant silently never matches.
 */
async function findOrCreateAssignment(
  userId: string,
  organizationId: string,
  roleType: RoleType,
  scopeType: ScopeType,
  scopeId: string,
  grantedBy: string | null,
) {
  const [existing] = await db
    .select()
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, userId),
        eq(roleAssignments.organizationId, organizationId),
        eq(roleAssignments.roleType, roleType),
        eq(roleAssignments.scopeId, scopeId),
        isNull(roleAssignments.revokedAt),
      ),
    );

  if (existing) {
    console.log(`  = grant ${roleType} @ ${scopeType} (exists)`);
    return existing;
  }

  const [created] = await db
    .insert(roleAssignments)
    .values({ userId, organizationId, roleType, scopeType, scopeId, grantedBy })
    .returning();

  if (!created) throw new Error(`Failed to grant ${roleType}.`);

  console.log(`  + grant ${roleType} @ ${scopeType}`);
  return created;
}

/**
 * Find-or-create an academic year through the service, so it is written exactly
 * the way the API writes it (frozen originalEndDate, no isCurrent). Keyed on
 * (schoolId, name) — the table's unique index — so re-running finds rather than
 * duplicates. A new year is never current; the caller promotes one below.
 *
 * The scope carries a school (schoolId: string, not the nullable DataScope
 * form) because a year always belongs to one branch.
 */
async function findOrCreateAcademicYear(
  scope: DataScope & { schoolId: string },
  input: { name: string; startDate: string; endDate: string },
) {
  const [existing] = await db
    .select()
    .from(academicYears)
    .where(
      and(
        eq(academicYears.schoolId, scope.schoolId),
        eq(academicYears.name, input.name),
      ),
    );

  if (existing) {
    console.log(`  = academic year ${input.name} (exists)`);
    return existing;
  }

  const academicYear = await academicService.createAcademicYear(scope, input);
  console.log(`  + academic year ${input.name}`);
  return academicYear;
}

/**
 * Find-or-create a class through the service, which inserts its scope_nodes row
 * in the same transaction (hard rule 12). Without that node the class is
 * unreachable and every request against it — including the class teacher's
 * below — 403s. Keyed on (schoolId, name).
 */
async function findOrCreateClass(
  scope: DataScope & { schoolId: string },
  name: string,
  numericOrder: number,
) {
  const [existing] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.schoolId, scope.schoolId), eq(classes.name, name)));

  if (existing) {
    console.log(`  = class ${name} (exists)`);
    return existing;
  }

  const cls = await academicService.createClass(scope, { name, numericOrder });
  console.log(`  + class ${name}`);
  return cls;
}

/**
 * Find-or-create a section through the service, which verifies both parents and
 * inserts the section's scope_nodes row in the same transaction (hard rule 12).
 * The seed had NO sections at all before this — a section-scoped persona could
 * not exist, and neither could a test of what one may and may not reach. Keyed
 * on (classId, academicYearId, name).
 */
async function findOrCreateSection(
  scope: DataScope & { schoolId: string },
  academicYearId: string,
  classId: string,
  name: string,
) {
  const [existing] = await db
    .select()
    .from(sections)
    .where(
      and(
        eq(sections.classId, classId),
        eq(sections.academicYearId, academicYearId),
        eq(sections.name, name),
      ),
    );

  if (existing) {
    console.log(`  = section ${name} (exists)`);
    return existing;
  }

  const section = await academicService.createSection(scope, {
    name,
    academicYearId,
    classId,
  });
  console.log(`  + section ${name}`);
  return section;
}

async function findOrCreateSubject(
  scope: DataScope & { schoolId: string },
  name: string,
  code: string,
) {
  const [existing] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.schoolId, scope.schoolId), eq(subjects.name, name)));
  if (existing) {
    console.log(`  = subject ${name} (exists)`);
    return existing;
  }

  const subject = await subjectService.createSubject(scope, { name, code });
  console.log(`  + subject ${name}`);
  return subject;
}

/**
 * Find-or-create the mapping row (which subjects a class takes this session),
 * keyed on (year, class, subject) — the unique index's own triple. Through the
 * service, which re-reads all three parents through the caller's scope inside
 * the transaction; a seed that could link cross-branch rows would seed the
 * exact hole the tests look for.
 */
async function findOrCreateClassSubjectMapping(
  scope: DataScope & { schoolId: string },
  academicYearId: string,
  classId: string,
  subjectId: string,
  sequenceNumber: number,
  subjectTypeId: string,
) {
  const [existing] = await db
    .select()
    .from(classSubjectMappings)
    .where(
      and(
        eq(classSubjectMappings.academicYearId, academicYearId),
        eq(classSubjectMappings.classId, classId),
        eq(classSubjectMappings.subjectId, subjectId),
      ),
    );
  if (existing) {
    console.log("  = class-subject mapping (exists)");
    return existing;
  }

  const mapping = await assignmentService.createClassSubjectMapping(scope, {
    academicYearId,
    classId,
    subjectId,
    sequenceNumber,
    subjectTypeId,
  });
  console.log("  + class-subject mapping");
  return mapping;
}

/**
 * Find-or-create the staffing fact (who teaches what where), keyed on the OPEN
 * row's natural key (section, user, role, subject). Nothing here ends rows —
 * ending is append-on-change owned by the service, and a seed has no reason
 * to close what it just opened.
 */
async function findOrCreateSectionTeacherAssignment(
  scope: DataScope & { schoolId: string },
  input: {
    sectionId: string;
    academicYearId: string;
    userId: string;
    role: "class_teacher" | "subject_teacher";
    subjectId?: string | null;
  },
) {
  // ADR-068: assignments point at the staff record; fixtures still name the
  // login, so look the record up.
  const [person] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.userId, input.userId), eq(staff.organizationId, scope.organizationId)));
  if (!person) throw new Error("No staff record for this login: " + input.userId);
  const { userId: _login, ...rest } = input;
  const row = { ...rest, staffId: person.id };
  if (input.role === "class_teacher") {
    await db
      .update(schools)
      .set({ classTeachersEnabled: true })
      .where(eq(schools.id, scope.schoolId));
  }
  const [existing] = await db
    .select()
    .from(sectionTeacherAssignments)
    .where(
      and(
        eq(sectionTeacherAssignments.sectionId, input.sectionId),
        eq(sectionTeacherAssignments.staffId, person.id),
        eq(sectionTeacherAssignments.role, input.role),
        isNull(sectionTeacherAssignments.effectiveTo),
        input.subjectId
          ? eq(sectionTeacherAssignments.subjectId, input.subjectId)
          : isNull(sectionTeacherAssignments.subjectId),
      ),
    );
  if (existing) {
    console.log(`  = ${input.role} assignment (exists)`);
    return existing;
  }

  const assignment = await assignmentService.createSectionTeacherAssignment(scope, row);
  console.log(`  + ${input.role} assignment`);
  return assignment;
}

/**
 * Find-or-create a term keyed on (year, sequenceNumber) — the unique index's
 * own pair. Through the service, which re-reads the parent year inside the
 * transaction; every date below sits inside its year by construction, because
 * a fixture that tripped `terms_dates_within_year_trg` aborts the run.
 */
async function findOrCreateTerm(
  scope: DataScope & { schoolId: string },
  input: {
    academicYearId: string;
    name: string;
    sequenceNumber: number;
    startDate: string;
    endDate: string;
  },
) {
  const [existing] = await db
    .select()
    .from(terms)
    .where(
      and(
        eq(terms.academicYearId, input.academicYearId),
        eq(terms.sequenceNumber, input.sequenceNumber),
      ),
    );
  if (existing) {
    console.log(`  = term ${input.name} (exists)`);
    return existing;
  }

  const term = await termService.createTerm(scope, input);
  console.log(`  + term ${input.name}`);
  return term;
}

/**
 * Students have no service yet (the enrollment slice seeds the anchor; the
 * student CRUD surface arrives with the admission flow) — the seed inserts
 * directly, keyed on the admission number. better-auth is NOT involved:
 * students are not logins (ADR-008).
 */
async function findOrCreateStudent(
  organizationId: string,
  schoolId: string,
  admissionNumber: string,
  firstName: string,
  lastName: string,
) {
  const [existing] = await db
    .select()
    .from(students)
    .where(eq(students.admissionNumber, admissionNumber));
  if (existing) {
    console.log(`  = student ${admissionNumber} (exists)`);
    return existing;
  }

  // Through the service, like every other seeded write — hard rule 1's
  // filter comes from the scope, and a duplicate admission number is the
  // index's refusal, not the seed's.
  const created = await studentService.createStudent(
    { organizationId, schoolId, classId: null, sectionId: null },
    {
      admissionNumber,
      firstName,
      lastName,
      dateOfBirth: "2012-06-15",
      gender: "female",
    },
  );
  console.log(`  + student ${admissionNumber} (${firstName} ${lastName})`);
  return created;
}

async function findOrCreateEnrollment(
  scope: DataScope & { schoolId: string },
  input: {
    studentId: string;
    academicYearId: string;
    classId: string;
    sectionId?: string;
  },
) {
  const [existing] = await db
    .select()
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.studentId, input.studentId),
        eq(studentEnrollments.academicYearId, input.academicYearId),
      ),
    );
  if (existing) {
    console.log("  = enrollment (exists)");
    return existing;
  }

  const enrollment = await enrollmentService.createEnrollment(scope, input);
  console.log(`  + enrollment (${input.sectionId ? "sectioned" : "admitted"})`);
  return enrollment;
}

/**
 * The parent portal's ownership rows (ADR-008). One active, one inactive —
 * the portal list must return exactly the ACTIVE child's enrollments, which
 * is the smoke's ownership pin.
 */
async function findOrCreatePortalAccess(
  userId: string,
  studentId: string,
  isActive: boolean,
) {
  const [existing] = await db
    .select()
    .from(studentPortalAccess)
    .where(
      and(
        eq(studentPortalAccess.userId, userId),
        eq(studentPortalAccess.studentId, studentId),
      ),
    );
  if (existing) {
    console.log(`  = portal access (${isActive ? "active" : "inactive"}) (exists)`);
    return existing;
  }

  const [created] = await db
    .insert(studentPortalAccess)
    .values({ userId, studentId, isActive })
    .returning();
  if (!created) throw new Error("Failed to create portal access.");
  console.log(`  + portal access (${isActive ? "active" : "inactive"})`);
  return created;
}

/**
 * THE EXAM WORLD (Phase 5) — enough exam machinery to exercise the marks
 * UI end to end: subject types (CBSE preset), the default grading scale,
 * pass criteria, one exam past its transition into marks entry with a
 * Mathematics paper (Theory + Internal) for Class 6, and two students'
 * entries (one clean, one with an absent internal) so the grid, the
 * readiness panel, and the eligibility badges all have something true to
 * show.
 *
 * Idempotent the same way as everything above: find-or-create at every
 * step, and the state machine guards the setup — once the exam has left
 * draft, the schedule/component saves are skipped (they would refuse);
 * once entry is open, the entries are written (the autosave is an upsert,
 * so re-running lands the same values).
 */
async function seedExamWorld(params: {
  scope: DataScope;
  academicYearId: string;
  termId: string;
  classId: string;
  sectionId: string;
  subjectMathId: string;
  subjectPhysicsId: string;
  studentIds: [string, string];
  actorUserId: string;
  enteringTeacherId: string;
}): Promise<void> {
  const { scope, academicYearId, termId, classId, sectionId, subjectMathId, subjectPhysicsId, studentIds, actorUserId, enteringTeacherId } =
    params;
  const schoolId = scope.schoolId;
  if (!schoolId) throw new Error("The exam world needs a branch-scoped scope.");

  // Subject types — the CBSE preset is find-or-create by (school, name).
  await examConfigService.applyCbsePreset(scope, actorUserId);
  console.log("  = exam subject types (CBSE preset)");

  // The default grading scale with a CBSE-shaped band set.
  const [existingScale] = await db
    .select({ id: gradingScales.id })
    .from(gradingScales)
    .where(and(eq(gradingScales.schoolId, schoolId), eq(gradingScales.name, "Demo Grading Scale")));
  if (!existingScale) {
    await examConfigService.createGradingScale(scope, {
      name: "Demo Grading Scale",
      isDefault: true,
      bands: [
        { minMarks: "0.00", maxMarks: "32.00", gradeLabel: "E", gradePoint: "0.00", sequenceNumber: 8 },
        { minMarks: "32.00", maxMarks: "40.00", gradeLabel: "D", gradePoint: "4.00", sequenceNumber: 7 },
        { minMarks: "40.00", maxMarks: "50.00", gradeLabel: "C2", gradePoint: "5.00", sequenceNumber: 6 },
        { minMarks: "50.00", maxMarks: "60.00", gradeLabel: "C1", gradePoint: "6.00", sequenceNumber: 5 },
        { minMarks: "60.00", maxMarks: "70.00", gradeLabel: "B2", gradePoint: "7.00", sequenceNumber: 4 },
        { minMarks: "70.00", maxMarks: "80.00", gradeLabel: "B1", gradePoint: "8.00", sequenceNumber: 3 },
        { minMarks: "80.00", maxMarks: "90.00", gradeLabel: "A2", gradePoint: "9.00", sequenceNumber: 2 },
        { minMarks: "90.00", maxMarks: "100.00", gradeLabel: "A1", gradePoint: "10.00", sequenceNumber: 1 },
      ],
    });
    console.log("  + grading scale Demo Grading Scale (8 bands, default)");
  } else {
    console.log("  = grading scale Demo Grading Scale (exists)");
  }

  // The school-default pass criteria for the year.
  const [existingCriteria] = await db
    .select({ id: passCriteria.id })
    .from(passCriteria)
    .where(
      and(eq(passCriteria.schoolId, schoolId), eq(passCriteria.academicYearId, academicYearId)),
    );
  if (!existingCriteria) {
    await examConfigService.createPassCriteria(scope, academicYearId, {
      graceMarksAllowed: true,
      compartmentAllowed: false,
      maxGracePerSubject: "5.00",
      maxGraceTotal: "15.00",
      minAttendancePct: "75.00",
    });
    console.log("  + pass criteria (default, grace 5/subject, attendance 75%)");
  } else {
    console.log("  = pass criteria (exists)");
  }

  // The exam, its blueprint, and its walk into marks entry.
  const EXAM_NAME = "Term 1 Examination";
  const [existingExam] = await db
    .select({ id: exams.id, status: exams.status })
    .from(exams)
    .where(and(eq(exams.schoolId, schoolId), eq(exams.termId, termId), eq(exams.name, EXAM_NAME)));
  let examId = existingExam?.id;
  if (!examId) {
    const [created] = await db
      .insert(exams)
      .values({
        organizationId: scope.organizationId,
        schoolId,
        termId,
        academicYearId,
        name: EXAM_NAME,
        examType: "regular",
      })
      .returning({ id: exams.id, status: exams.status });
    examId = created!.id;
    console.log(`  + exam ${EXAM_NAME}`);
  } else {
    console.log(`  = exam ${EXAM_NAME} (exists, ${existingExam!.status})`);
  }

  const mathPaper = {
    examId,
    classId,
    subjectId: subjectMathId,
    examDate: sd("2025-07-10"),
    startTime: "09:00",
    durationMinutes: 180,
    venue: "Hall 1",
  };
  const physicsPaper = {
    examId,
    classId,
    subjectId: subjectPhysicsId,
    examDate: sd("2025-07-12"),
    startTime: "09:00",
    durationMinutes: 120,
    venue: "Hall 1",
  };
  const mathComponents = [
    { scheduleId: "", name: "Theory", maxMarks: "80", passMarks: "27", weightagePercentage: "80", isMandatoryPass: true, sequenceNumber: 1 },
    { scheduleId: "", name: "Internal", maxMarks: "20", passMarks: "7", weightagePercentage: "20", isMandatoryPass: false, sequenceNumber: 2 },
  ];
  const physicsComponents = [
    { scheduleId: "", name: "Theory", maxMarks: "70", passMarks: "23", weightagePercentage: "70", isMandatoryPass: true, sequenceNumber: 1 },
    { scheduleId: "", name: "Practical", maxMarks: "30", passMarks: "10", weightagePercentage: "30", isMandatoryPass: false, sequenceNumber: 2 },
  ];

  // Fresh enough to still shape the blueprint? The saves refuse (with
  // reason) the moment entry has opened, so the state decides.
  const shapable = !existingExam || existingExam.status === "draft";
  if (shapable) {
    await examConfigService.saveSchedules(scope, {
      id: examId,
      schedules: [mathPaper, physicsPaper],
    });
    const schedules = await examConfigService.listSchedules([scope], examId);
    const mathScheduleId = schedules.find((s) => s.subjectId === subjectMathId)?.id;
    const physicsScheduleId = schedules.find((s) => s.subjectId === subjectPhysicsId)?.id;
    if (!mathScheduleId || !physicsScheduleId) {
      throw new Error("Failed to seed the exam schedules.");
    }

    await examConfigService.saveComponents(scope, {
      id: mathScheduleId,
      components: mathComponents.map((c) => ({ ...c, scheduleId: mathScheduleId })),
    });
    await examConfigService.saveComponents(scope, {
      id: physicsScheduleId,
      components: physicsComponents.map((c) => ({ ...c, scheduleId: physicsScheduleId })),
    });
    console.log("  + schedules (Mathematics, Physics) with components");

    // Draft → scheduled → ongoing → marks_entry: the coverage gate runs at
    // `scheduled`, so the blueprint above must already be complete.
    for (const target of ["scheduled", "ongoing", "marks_entry"] as const) {
      await examConfigService.transition(scope, { id: examId, target });
    }
    console.log("  ~ exam walked to marks_entry");
  }

  // Entries: one clean student, one with an absent internal — the grid's
  // two most instructive rows. The autosave is an upsert; re-running lands
  // the same values.
  const [examRow] = await db
    .select({ status: exams.status })
    .from(exams)
    .where(eq(exams.id, examId));
  const allSchedules = await examConfigService.listSchedules([scope], examId);
  const mathScheduleId = allSchedules.find((s) => s.subjectId === subjectMathId)?.id;
  const physicsScheduleId = allSchedules.find((s) => s.subjectId === subjectPhysicsId)?.id;
  if (!mathScheduleId || !physicsScheduleId) {
    throw new Error("Exam schedules missing at entry time.");
  }
  if (examRow?.status === "marks_entry" || examRow?.status === "under_verification") {
    const components = await examConfigService.listComponents([scope], mathScheduleId);
    const theory = components.find((c) => c.name === "Theory");
    const internal = components.find((c) => c.name === "Internal");
    if (!theory || !internal) throw new Error("Mathematics components missing at entry time.");

    const marks: Array<{
      studentId: string;
      componentId: string;
      marks: string | null;
      isAbsent: boolean;
    }> = [
      { studentId: studentIds[0]!, componentId: theory.id, marks: "72", isAbsent: false },
      { studentId: studentIds[0]!, componentId: internal.id, marks: "15", isAbsent: false },
      { studentId: studentIds[1]!, componentId: theory.id, marks: "41", isAbsent: false },
      { studentId: studentIds[1]!, componentId: internal.id, marks: null, isAbsent: true },
    ];
    for (const m of marks) {
      await examMarksService.saveComponentResult(scope, enteringTeacherId, {
        examId,
        scheduleId: mathScheduleId,
        // The gate pair the router would check: this section, this subject.
        sectionId,
        subjectId: subjectMathId,
        componentId: m.componentId,
        studentId: m.studentId,
        marks: m.marks,
        isAbsent: m.isAbsent,
        isExempted: false,
      });
    }
    console.log("  + component entries (2 students: one clean, one absent internal)");

    // The publication phase — complete the Physics papers, verify, walk to
    // under_verification, compute, rank, publish — so the results screen,
    // the correction windows, the class-set print, AND the portal door all
    // have real data on a fresh seed. Guarded: only reachable from
    // marks_entry (a published exam is left alone; idempotent re-runs).
    const physicsEntries: Array<{
      studentId: string;
      componentId: string;
      marks: string | null;
      isAbsent: boolean;
    }> = [];
    const physicsComponents = await examConfigService.listComponents([scope], physicsScheduleId!);
    const physicsTheory = physicsComponents.find((c) => c.name === "Theory");
    const physicsPractical = physicsComponents.find((c) => c.name === "Practical");
    if (physicsTheory && physicsPractical) {
      physicsEntries.push(
        { studentId: studentIds[0]!, componentId: physicsTheory.id, marks: "61", isAbsent: false },
        { studentId: studentIds[0]!, componentId: physicsPractical.id, marks: "24", isAbsent: false },
        { studentId: studentIds[1]!, componentId: physicsTheory.id, marks: "55", isAbsent: false },
        { studentId: studentIds[1]!, componentId: physicsPractical.id, marks: "22", isAbsent: false },
      );
    }
    for (const m of physicsEntries) {
      await examMarksService.saveComponentResult(scope, enteringTeacherId, {
        examId,
        scheduleId: physicsScheduleId,
        sectionId,
        subjectId: subjectPhysicsId,
        componentId: m.componentId,
        studentId: m.studentId,
        marks: m.marks,
        isAbsent: m.isAbsent,
        isExempted: false,
      });
    }

    const entered = await db
      .select({
        id: studentComponentResults.id,
        scheduleId: studentComponentResults.scheduleId,
      })
      .from(studentComponentResults)
      .where(
        and(
          eq(studentComponentResults.examId, examId),
          eq(studentComponentResults.resultStatus, "entered"),
        ),
      );
    // Verification binds one paper + section per batch, so group the
    // entered rows by schedule and verify each paper separately.
    const bySchedule = new Map<string, string[]>();
    for (const row of entered) {
      const list = bySchedule.get(row.scheduleId) ?? [];
      list.push(row.id);
      bySchedule.set(row.scheduleId, list);
    }
    const subjectBySchedule = new Map([
      [mathScheduleId, subjectMathId],
      [physicsScheduleId, subjectPhysicsId],
    ]);
    for (const [scheduleId, ids] of bySchedule) {
      const subjectId = subjectBySchedule.get(scheduleId);
      if (!subjectId) throw new Error("Seed verify hit an unknown paper.");
      await examMarksService.verifyComponentResults(scope, actorUserId, {
        componentResultIds: ids,
        sectionId,
        subjectId,
      });
    }
    await examConfigService.transition(scope, { id: examId, target: "under_verification" });

    // ADR-079: worked out when opened, then published (cards frozen).
    const target = { kind: "exam" as const, examId };
    const view = await resultsV2Service.classResult(scope, { academicYearId, classId, target });
    await resultsPublishService.publish(scope, actorUserId, { academicYearId, classId, target, digest: view.digest, reason: null });
    console.log("  ~ exam published for the class (v2 cards issued)");
  }

  // A SECOND exam, deliberately left open at marks_entry: the smoke's
  // ADR-029 gate proof needs a live autosave cell, and the published exam
  // above is frozen by design. Mathematics-only, one component — the
  // smallest blueprint the state machine accepts (coverage is checked at
  // the `scheduled` transition, and only counted mappings must be covered;
  // a single-subject exam is legitimate).
  const ENTRY_EXAM_NAME = "Term 1 Entrance Test";
  const [existingEntryExam] = await db
    .select({ id: exams.id, status: exams.status })
    .from(exams)
    .where(
      and(
        eq(exams.schoolId, schoolId),
        eq(exams.termId, termId),
        eq(exams.name, ENTRY_EXAM_NAME),
      ),
    );
  let entryExamId = existingEntryExam?.id;
  if (!entryExamId) {
    const [created] = await db
      .insert(exams)
      .values({
        organizationId: scope.organizationId,
        schoolId,
        termId,
        academicYearId,
        name: ENTRY_EXAM_NAME,
        examType: "mock",
        // Practice papers never count (the service forces this on the
        // create path; the seed inserts directly, so it states it).
        countsTowardTermResult: false,
      })
      .returning({ id: exams.id });
    entryExamId = created!.id;
    console.log(`  + exam ${ENTRY_EXAM_NAME}`);
  } else {
    console.log(`  = exam ${ENTRY_EXAM_NAME} (exists, ${existingEntryExam!.status})`);
  }
  if (!existingEntryExam || existingEntryExam.status === "draft") {
    // Both mapped subjects need schedules (the `scheduled` transition's
    // coverage gate counts the class's counted mappings); only the
    // Mathematics paper carries components — it is the smoke's cell.
    await examConfigService.saveSchedules(scope, {
      id: entryExamId,
      schedules: [
        {
          classId,
          subjectId: subjectMathId,
          examDate: sd("2025-08-04"),
          startTime: "09:00",
          durationMinutes: 60,
        },
        {
          classId,
          subjectId: subjectPhysicsId,
          examDate: sd("2025-08-06"),
          startTime: "09:00",
          durationMinutes: 60,
        },
      ],
    });
    const entryScheduleId = (await examConfigService.listSchedules([scope], entryExamId)).find(
      (s) => s.subjectId === subjectMathId,
    )?.id;
    if (!entryScheduleId) throw new Error("Entrance-test schedule missing.");
    await examConfigService.saveComponents(scope, {
      id: entryScheduleId,
      components: [
        {
          name: "Theory",
          maxMarks: "100",
          passMarks: "40",
          weightagePercentage: "100",
          sequenceNumber: 1,
        },
      ],
    });
    const entryPhysicsScheduleId = (await examConfigService.listSchedules([scope], entryExamId)).find(
      (s) => s.subjectId === subjectPhysicsId,
    )?.id;
    if (!entryPhysicsScheduleId) throw new Error("Entrance-test Physics schedule missing.");
    await examConfigService.saveComponents(scope, {
      id: entryPhysicsScheduleId,
      components: [
        {
          name: "Theory",
          maxMarks: "100",
          passMarks: "40",
          weightagePercentage: "100",
          sequenceNumber: 1,
        },
      ],
    });
    for (const target of ["scheduled", "ongoing", "marks_entry"] as const) {
      await examConfigService.transition(scope, { id: entryExamId, target });
    }
    console.log("  ~ entrance test left open at marks_entry (the smoke's gate target)");
  }
}

async function main() {
  // The seed writes known-password logins. That must never touch production.
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed with NODE_ENV=production.");
  }

  console.log("\nSeeding…\n");

  const organization = await findOrCreateOrganization();

  // Keep the fixture's permission matrix current before anything relies on it
  // (the class teacher's read / the principal's read_history below).
  await syncDefaultPermissions(organization.id);

  const schoolA = await findOrCreateSchool(
    organization.id,
    SCHOOL_A_CODE,
    "Demo Public School — Main Campus",
    "Demo Public School, Main Campus",
  );

  const schoolB = await findOrCreateSchool(
    organization.id,
    SCHOOL_B_CODE,
    "Demo Public School — North Campus",
    "Demo Public School, North Campus",
  );

  const adminUser = await findOrCreateUser(ADMIN_EMAIL, "Demo Org Admin");
  const principalUser = await findOrCreateUser(PRINCIPAL_EMAIL, "Demo Principal");

  await findOrCreateStaff(
    organization.id,
    schoolA.id,
    adminUser.id,
    "EMP-ADMIN",
    "Asha",
    "Verma",
    "Trust Administrator",
  );

  await findOrCreateStaff(
    organization.id,
    schoolA.id,
    principalUser.id,
    "EMP-PRIN",
    "Rakesh",
    "Iyer",
    "Principal",
  );

  // Org-scoped: sees both schools. scopeId === organizationId per ADR-019.
  await findOrCreateAssignment(
    adminUser.id,
    organization.id,
    "org_admin",
    "org",
    organization.id,
    null,
  );

  // School-scoped to A ONLY. This is the negative control: if this principal
  // can see school B, the tenancy filter is broken.
  await findOrCreateAssignment(
    principalUser.id,
    organization.id,
    "principal",
    "school",
    schoolA.id,
    adminUser.id,
  );

  // --- Academic structure + a third login for the year-visibility tests -----
  //
  // The smoke test needs two things this seed did not previously provide: a
  // school-B year, to prove a school-A grant cannot see it; and a caller who
  // holds academic_year:read but NOT read_history, to prove the history gate.
  // Only class_teacher and subject_teacher lack read_history by default
  // (defaultPermissions.ts), so neither the org_admin nor the principal above
  // can demonstrate it — hence a class teacher.
  //
  // scopeA / scopeB are left unannotated so their schoolId stays `string`
  // (not the nullable DataScope form), which is what the helpers require.
  const scopeA = {
    organizationId: organization.id,
    schoolId: schoolA.id,
    classId: null,
    sectionId: null,
  };
  const scopeB = {
    organizationId: organization.id,
    schoolId: schoolB.id,
    classId: null,
    sectionId: null,
  };

  // School A: a closed year and the current one. Neither is current on creation;
  // only 2025-26 is promoted, so the one-current-per-school constraint is never
  // contended. Guarding setCurrent on isCurrent keeps a re-run a true no-op.
  const closedYearA = await findOrCreateAcademicYear(scopeA, YEAR_CLOSED);
  const currentYearA = await findOrCreateAcademicYear(scopeA, YEAR_CURRENT);
  if (!currentYearA.isCurrent) {
    await academicService.setCurrentAcademicYear(scopeA, currentYearA.id);
  }

  // School B: one current year — the negative control for the tenancy test.
  const yearB = await findOrCreateAcademicYear(scopeB, YEAR_CURRENT);
  if (!yearB.isCurrent) {
    await academicService.setCurrentAcademicYear(scopeB, yearB.id);
  }

  // One class in school A to scope the class teacher to.
  const classA = await findOrCreateClass(scopeA, CLASS_A_NAME, CLASS_A_ORDER);

  // Its sibling: same branch, no grants anywhere. B7's discriminator.
  const classSibling = await findOrCreateClass(
    scopeA,
    CLASS_SIBLING_NAME,
    CLASS_SIBLING_ORDER,
  );

  // School A's catalogue: two subjects. No scope_nodes rows — subjects are not
  // in the authorization tree; their tenancy is the org+school columns filtered
  // by scopeWhere like every academic table.
  const subjectMathA = await findOrCreateSubject(
    scopeA,
    SUBJECT_MATH_NAME,
    SUBJECT_MATH_CODE,
  );
  const subjectPhysicsA = await findOrCreateSubject(
    scopeA,
    SUBJECT_PHYSICS_NAME,
    SUBJECT_PHYSICS_CODE,
  );
  // The term_grade pipeline's demo subject (ADR-032 §3): never sits a
  // paper — it is graded at term end on the Term grades screen.
  const subjectPersonalityA = await findOrCreateSubject(scopeA, "Personality", "PER");

  // School B's catalogue: the SAME "Mathematics" name. Identical names across
  // branches are exactly why the smoke asserts by ID, not by name — a broken
  // filter cannot hide behind the string differing.
  const subjectMathB = await findOrCreateSubject(
    scopeB,
    SUBJECT_MATH_NAME,
    SUBJECT_MATH_CODE,
  );

  const teacherUser = await findOrCreateUser(TEACHER_EMAIL, "Demo Class Teacher");

  await findOrCreateStaff(
    organization.id,
    schoolA.id,
    teacherUser.id,
    "EMP-TEACH",
    "Meera",
    "Nair",
    "Class Teacher",
  );

  // class_teacher scoped to the class NODE (scopeId === class id). This role
  // holds academic_year:read but not read_history — exactly the caller the
  // history-gate assertion needs.
  await findOrCreateAssignment(
    teacherUser.id,
    organization.id,
    "class_teacher",
    "class",
    classA.id,
    adminUser.id,
  );

  // --- A fourth login: a SECTION-scoped subject_teacher ----------------------
  //
  // The modal user of the real product, and until now unseedable — there was
  // not one section row in the database. Her grant sits one level deeper than
  // the class teacher's, which is what makes the permissive-read question
  // (B7) concrete: she may list Class 6, whose sections include hers, yet no
  // strict single-row endpoint can be addressed by her grant today.
  const sectionA = await findOrCreateSection(
    scopeA,
    currentYearA.id,
    classA.id,
    SECTION_A_NAME,
  );

  const subjectTeacherUser = await findOrCreateUser(
    SUBJECT_TEACHER_EMAIL,
    "Demo Subject Teacher",
  );

  await findOrCreateStaff(
    organization.id,
    schoolA.id,
    subjectTeacherUser.id,
    "EMP-SUBJECT",
    "Priya",
    "Chatterjee",
    "Subject Teacher",
  );

  // subject_teacher scoped to the section NODE (scopeId === section id) — the
  // same shape as the class_teacher grant above, one rung down the tree.
  await findOrCreateAssignment(
    subjectTeacherUser.id,
    organization.id,
    "subject_teacher",
    "section",
    sectionA.id,
    adminUser.id,
  );

  // --- The REST of the role matrix --------------------------------------------
  //
  // Four roles the default matrix defines but the smoke never exercised — a
  // wrong default for one of them would have been invisible. Granted at each
  // role's DEFAULT_SCOPE_LEVEL; their cells pin the matrix AS WRITTEN.
  const VICE_PRINCIPAL_EMAIL = "vice-principal@demo-trust.test";
  const ACCOUNTANT_EMAIL = "accountant@demo-trust.test";
  const LIBRARIAN_EMAIL = "librarian@demo-trust.test";
  const STAFF_COORDINATOR_EMAIL = "staff-coordinator@demo-trust.test";

  const extendedPersonas: Array<{
    email: string;
    name: string;
    roleType: RoleType;
    scopeType: ScopeType;
    scopeId: string;
  }> = [
    { email: VICE_PRINCIPAL_EMAIL, name: "Demo Vice Principal", roleType: "vice_principal", scopeType: "school", scopeId: schoolA.id },
    { email: ACCOUNTANT_EMAIL, name: "Demo Accountant", roleType: "accountant", scopeType: "school", scopeId: schoolA.id },
    { email: LIBRARIAN_EMAIL, name: "Demo Librarian", roleType: "librarian", scopeType: "school", scopeId: schoolA.id },
    { email: STAFF_COORDINATOR_EMAIL, name: "Demo Staff Coordinator", roleType: "staff_coordinator", scopeType: "org", scopeId: organization.id },
  ];

  for (const persona of extendedPersonas) {
    const personaUser = await findOrCreateUser(persona.email, persona.name);
    await findOrCreateAssignment(
      personaUser.id,
      organization.id,
      persona.roleType,
      persona.scopeType,
      persona.scopeId,
      adminUser.id,
    );
    await invalidateUserAuthCache(personaUser.id);
  }

  // --- The staff register (ADR-035) ------------------------------------------
  //
  // The extended personas get their employment rows (the Staff screen needs a
  // register to show), plus ONE member with no login at all — the demo path
  // for "Create login": the employment record exists, the credential does
  // not, and provisioning it is a separate audited act.
  await findOrCreateStaff(organization.id, schoolA.id, adminUser.id, "DEMO-001", "Demo Org", "Admin", "Organisation Administrator");
  await findOrCreateStaff(organization.id, schoolA.id, principalUser.id, "DEMO-002", "Demo", "Principal", "Principal");
  for (const persona of [
    { email: VICE_PRINCIPAL_EMAIL, code: "DEMO-003", first: "Demo", last: "Vice Principal", designation: "Vice Principal" },
    { email: ACCOUNTANT_EMAIL, code: "DEMO-004", first: "Demo", last: "Accountant", designation: "Accountant" },
    { email: LIBRARIAN_EMAIL, code: "DEMO-005", first: "Demo", last: "Librarian", designation: "Librarian" },
    { email: STAFF_COORDINATOR_EMAIL, code: "DEMO-006", first: "Demo", last: "Staff Coordinator", designation: "Staff Coordinator" },
  ]) {
    const [personaUser] = await db.select({ id: user.id }).from(user).where(eq(user.email, persona.email));
    if (personaUser) {
      await findOrCreateStaff(organization.id, schoolA.id, personaUser.id, persona.code, persona.first, persona.last, persona.designation);
    }
  }
  // The login-less member: userId deliberately null (ADR-008 — employment is
  // distinct from login; ADR-035 — the credential is a separate act).
  const [assistant] = await db
    .select()
    .from(staff)
    .where(and(eq(staff.organizationId, organization.id), eq(staff.employeeCode, "DEMO-007")));
  if (!assistant) {
    await db.insert(staff).values({
      organizationId: organization.id,
      schoolId: schoolA.id,
      userId: null,
      employeeCode: "DEMO-007",
      firstName: "Demo",
      lastName: "Assistant",
      designation: "Office Assistant",
      // ADR-037: staff sign in with email — the provisioning demo needs one
      // on the record or createLogin refuses (existing DBs keep whatever
      // they have; this only shapes fresh seeds).
      email: "assistant@demo-trust.test",
    });
    console.log("  + staff DEMO-007 (no login — the provisioning demo)");
  } else {
    console.log("  = staff DEMO-007 (exists)");
  }

  // --- The teaching-assignment layer -----------------------------------------
  //
  // Mappings say which subjects Class 6 takes this session; assignment rows
  // say who actually teaches them. The subject_teacher login has been scoped
  // to 6-A with no assignment to her name until now — the smoke's staffing
  // assertions need the fact rows to exist, and "who teaches 6-A" is two rows
  // of different roles, which is what makes exactness meaningful.
  // The Main TYPE (exam, counted) — every paper-sitting mapping carries a
  // type now: the papers prefill and coverage gate read the type's mode,
  // so a null-type mapping is invisible to both.
  const [existingMainTypeA] = await db
    .select()
    .from(subjectTypes)
    .where(and(eq(subjectTypes.schoolId, scopeA.schoolId), eq(subjectTypes.name, "Main")));
  const mainTypeA =
    existingMainTypeA ??
    await examConfigService.createSubjectType(scopeA, {
      name: "Main",
      countsTowardResult: true,
      isGradedOnly: false,
      assessmentMode: "exam",
      sequence: 0,
    });
  const mappingMathA = await findOrCreateClassSubjectMapping(
    scopeA,
    currentYearA.id,
    classA.id,
    subjectMathA.id,
    1,
    mainTypeA!.id,
  );
  const mappingPhysicsA = await findOrCreateClassSubjectMapping(
    scopeA,
    currentYearA.id,
    classA.id,
    subjectPhysicsA.id,
    2,
    mainTypeA!.id,
  );
  // The Personality TYPE (term_grade) + its mapping — the Term grades
  // screen's data. Non-counting and paperless: the coverage gate reads
  // counted exam-mode mappings only, so nothing exam-side changes.
  const [existingPersonalityType] = await db
    .select()
    .from(subjectTypes)
    .where(and(eq(subjectTypes.schoolId, scopeA.schoolId), eq(subjectTypes.name, "Personality")));
  const personalityType =
    existingPersonalityType ??
    await examConfigService.createSubjectType(scopeA, {
      name: "Personality",
      countsTowardResult: false,
      isGradedOnly: true,
      assessmentMode: "term_grade",
      sequence: 2,
    });
  await findOrCreateClassSubjectMapping(
    scopeA,
    currentYearA.id,
    classA.id,
    subjectPersonalityA.id,
    3,
    personalityType!.id,
  );

  const staSubjectTeacher = await findOrCreateSectionTeacherAssignment(scopeA, {
    sectionId: sectionA.id,
    academicYearId: currentYearA.id,
    userId: subjectTeacherUser.id,
    role: "subject_teacher",
    subjectId: subjectMathA.id,
  });
  // The same teacher also takes Physics — one person, two subjects is the
  // normal small-school shape, and the exam journey needs a teacher who
  // can enter every paper the blueprint schedules (ADR-029's gate keys on
  // the (section, subject) assignment).
  await findOrCreateSectionTeacherAssignment(scopeA, {
    sectionId: sectionA.id,
    academicYearId: currentYearA.id,
    userId: subjectTeacherUser.id,
    role: "subject_teacher",
    subjectId: subjectPhysicsA.id,
  });
  // A MATH-ONLY teacher — the ADR-029 amendment's crossing proof needs
  // someone whose only grant is the teaching role and whose subject is
  // NOT Physics. Everyone else in the demo either teaches both subjects
  // or holds broader roles (which the amendment lets pass).
  const mathOnlyTeacherUser = await findOrCreateUser(
    "subject-teacher-math@demo-trust.test",
    "Demo Math Teacher",
  );
  await findOrCreateStaff(
    organization.id,
    schoolA.id,
    mathOnlyTeacherUser.id,
    "EMP-MATHONLY",
    "Vikram",
    "Iyer",
    "Subject Teacher",
  );
  await findOrCreateAssignment(
    mathOnlyTeacherUser.id,
    organization.id,
    "subject_teacher",
    "section",
    sectionA.id,
    adminUser.id,
  );
  await findOrCreateSectionTeacherAssignment(scopeA, {
    sectionId: sectionA.id,
    academicYearId: currentYearA.id,
    userId: mathOnlyTeacherUser.id,
    role: "subject_teacher",
    subjectId: subjectMathA.id,
  });
  const staHomeroom = await findOrCreateSectionTeacherAssignment(scopeA, {
    sectionId: sectionA.id,
    academicYearId: currentYearA.id,
    userId: teacherUser.id,
    role: "class_teacher",
  });

  // School B's mirror: same-named class, its own section, its own mapping —
  // but NO staff. The smoke's cross-branch create attempts name these rows and
  // must be refused; a control row that exists is what makes the refusal mean
  // something.
  const classB = await findOrCreateClass(scopeB, CLASS_B_NAME, CLASS_B_ORDER);
  const sectionB = await findOrCreateSection(scopeB, yearB.id, classB.id, SECTION_A_NAME);
  // B gets its own "Main" type — types are school-scoped, never borrowed.
  const [existingMainTypeB] = await db
    .select()
    .from(subjectTypes)
    .where(and(eq(subjectTypes.schoolId, scopeB.schoolId), eq(subjectTypes.name, "Main")));
  const mainTypeB =
    existingMainTypeB ??
    await examConfigService.createSubjectType(scopeB, {
      name: "Main",
      countsTowardResult: true,
      isGradedOnly: false,
      assessmentMode: "exam",
      sequence: 0,
    });
  const mappingMathB = await findOrCreateClassSubjectMapping(
    scopeB,
    yearB.id,
    classB.id,
    subjectMathB.id,
    1,
    mainTypeB!.id,
  );

  // --- Terms -------------------------------------------------------------------
  // The smoke's term assertions need a split year, a closed year with a term
  // (the non-vacuity control for the read_history gate), and a foreign-org
  // same-named row for the byId denial.
  const term1A = await findOrCreateTerm(scopeA, {
    academicYearId: currentYearA.id,
    name: TERM_1_NAME,
    sequenceNumber: 1,
    startDate: sd("2025-04-01"),
    endDate: sd("2025-09-30"),
  });
  const term2A = await findOrCreateTerm(scopeA, {
    academicYearId: currentYearA.id,
    name: TERM_2_NAME,
    sequenceNumber: 2,
    startDate: sd("2025-10-01"),
    endDate: sd("2026-03-31"),
  });
  const termFullClosedA = await findOrCreateTerm(scopeA, {
    academicYearId: closedYearA.id,
    name: TERM_FULL_NAME,
    sequenceNumber: 1,
    startDate: sd("2024-04-01"),
    endDate: sd("2025-03-31"),
  });
  const termFullB = await findOrCreateTerm(scopeB, {
    academicYearId: yearB.id,
    name: TERM_FULL_NAME,
    sequenceNumber: 1,
    startDate: sd("2025-04-01"),
    endDate: sd("2026-03-31"),
  });

  // --- Students + enrollments + the parent portal ------------------------------
  //
  // The smoke's enrollment assertions and the FIRST live portal test. Two
  // Class 6 students (one sectioned, one admitted), school B's own student,
  // and a parent whose ownership list covers both children with one row
  // deliberately inactive.
  const student1 = await findOrCreateStudent(
    organization.id,
    schoolA.id,
    STUDENT_1_ADMISSION,
    "Aditi",
    "Sharma",
  );
  const student2 = await findOrCreateStudent(
    organization.id,
    schoolA.id,
    STUDENT_2_ADMISSION,
    "Rohan",
    "Verma",
  );
  const studentB = await findOrCreateStudent(
    organization.id,
    schoolB.id,
    STUDENT_B_ADMISSION,
    "Zoya",
    "Khan",
  );

  const enrollment1 = await findOrCreateEnrollment(scopeA, {
    studentId: student1.id,
    academicYearId: currentYearA.id,
    classId: classA.id,
    sectionId: sectionA.id,
  });
  const enrollment2 = await findOrCreateEnrollment(scopeA, {
    studentId: student2.id,
    academicYearId: currentYearA.id,
    classId: classA.id,
  });
  await findOrCreateEnrollment(scopeB, {
    studentId: studentB.id,
    academicYearId: yearB.id,
    classId: classB.id,
    sectionId: sectionB.id,
  });

  const parentUser = await findOrCreateUser(PARENT_EMAIL, "Demo Parent");
  await findOrCreatePortalAccess(parentUser.id, student1.id, true);
  await findOrCreatePortalAccess(parentUser.id, student2.id, false);

  // The family CREDENTIAL (ADR-037): the e2e family flow signs in by phone,
  // so the seed activates one for the seeded parent user — the same
  // production flow the smoke proves, at a fixed number. Idempotent: the
  // username IS the digits (global identity), so a re-run finds it and
  // resets the password back to the known value with must_change_password
  // RE-ARMED (the flow's final act sets it back itself).
  const PARENT_PHONE = "9800000001";
  {
    const username = PARENT_PHONE;
    const [existing] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.username, username));
    const portalUserId = existing?.id ?? parentUser.id;
    if (existing) {
      // Re-run: re-arm the flag and reset the known password so the e2e
      // flow starts from the seeded state every time.
      await setUserPassword(portalUserId, SEED_PASSWORD);
      await db
        .update(user)
        .set({ mustChangePassword: true })
        .where(eq(user.id, portalUserId));
      await revokeUserSessions(portalUserId);
    } else {
      await db
        .update(user)
        .set({ username, displayUsername: username, mustChangePassword: true })
        .where(eq(user.id, parentUser.id));
      await setUserPassword(parentUser.id, SEED_PASSWORD);
    }
    console.log(`  = family login ${username} (password ${SEED_PASSWORD}, must-change)`);
  }

  // Fixture-ONLY grant, mirroring the integration world: the demo org's
  // subject teacher exercises the enrollment read in the smoke's roster
  // cell. Owner policy decides separately whether the default matrix should
  // carry it.
  await db
    .insert(orgRolePermissions)
    .values({
      organizationId: organization.id,
      roleType: "subject_teacher",
      permission: "enrollment:read",
    })
    .onConflictDoNothing();

  // --- Attendance: the marking policy and the year's calendar ------------------
  //
  // The demo school marks DAILY (the default matrix's shape), and its current
  // year's calendar is generated Mon-Fri with TWO holidays — 15 August and
  // 2 October — which is what makes the smoke's holiday-refusal cell a live
  // refusal rather than an accidental one (an ungenerated calendar would
  // refuse EVERYTHING, proving nothing about the day-type gate).
  //
  // Idempotent by construction: the policy upsert writes the same values
  // every run; the generator fills missing dates only (onConflictDoNothing);
  // the holiday upserts write the same day types every run.
  const policyA = await attendanceService.upsertPolicy(
    scopeA,
    {
      markingMode: "daily",
      dailyStatusRule: "homeroom_authoritative",
      thresholdPercentage: null,
      lateArrivalMinutes: 15,
    },
    adminUser.id,
  );
  const generated = await attendanceService.generateYearCalendar(
    scopeA,
    // Mon–Fri working, Saturday a half day — exercises the generator's
    // half-day weekday path in the seeded demo data (many Indian schools
    // run this shape), so the calendar screen shows a mixed month.
    {
      academicYearId: currentYearA.id,
      workingWeekdays: [1, 2, 3, 4, 5, 6],
      halfDayWeekdays: [6],
    },
    adminUser.id,
  );
  const holidays: { date: string; reason: string }[] = [
    { date: sd("2025-08-15"), reason: "Independence Day" },
    { date: sd("2025-10-02"), reason: "Gandhi Jayanti" },
  ];
  for (const holiday of holidays) {
    await attendanceService.upsertCalendarDay(
      scopeA,
      {
        academicYearId: currentYearA.id,
        date: holiday.date,
        dayType: "holiday",
        reason: holiday.reason,
      },
      adminUser.id,
    );
  }
  console.log(
    `  attendance     policy ${policyA.markingMode} (school A); calendar +${generated.generated} days, holidays: ${holidays.map((h) => h.date).join(", ")}`,
  );

  // --- Fees: a payable reality for the console ---------------------------------
  //
  // One structure (monthly tuition + term-wise lab), one assignment with its
  // installments, one cleared cash payment. Everything is find-or-create and
  // the payment rides the idempotency key, so re-running the seed changes
  // nothing. The accountant's console gets real numbers, and the smoke can
  // record a SECOND payment without colliding.
  const [feeTuitionHead] = await db
    .select()
    .from(feeHeads)
    .where(and(eq(feeHeads.schoolId, schoolA.id), eq(feeHeads.name, "Tuition Fee")));
  const tuitionHead =
    feeTuitionHead ??
    (await feesService.createFeeHead(
      scopeA,
      { name: "Tuition Fee", category: "regular" },
      adminUser.id,
    ));

  const [feeStructure] = await db
    .select()
    .from(feeStructures)
    .where(
      and(
        eq(feeStructures.schoolId, schoolA.id),
        eq(feeStructures.academicYearId, currentYearA.id),
        eq(feeStructures.classId, classA.id),
      ),
    );
  const feeStructureRow =
    feeStructure ??
    (await feesService.createFeeStructure(
      scopeA,
      {
        academicYearId: currentYearA.id,
        classId: classA.id,
        name: `Class 6 Fees ${currentYearA.name}`,
      },
      adminUser.id,
    ));

  const [existingLine] = await db
    .select()
    .from(feeStructureLines)
    .where(
      and(
        eq(feeStructureLines.feeStructureId, feeStructureRow.id),
        eq(feeStructureLines.feeHeadId, tuitionHead.id),
      ),
    );
  if (!existingLine) {
    await feesService.createFeeStructureLine(scopeA, feeStructureRow.id, {
      feeHeadId: tuitionHead.id,
      frequency: "monthly",
      amount: "1000.00",
    });
  }

  const [feeAssignment] = await db
    .select()
    .from(studentFeeAssignments)
    .where(
      and(
        eq(studentFeeAssignments.schoolId, schoolA.id),
        eq(studentFeeAssignments.studentId, student1.id),
        eq(studentFeeAssignments.academicYearId, currentYearA.id),
      ),
    );
  let feeAssignmentRow = feeAssignment;
  if (!feeAssignmentRow) {
    feeAssignmentRow = await feesBillingService.assignFeeStructure(
      scopeA,
      {
        enrollmentId: enrollment1.id,
        // The enrollment defaults to TODAY, which may sit outside the seeded
        // year (it does in 2026-09); the demo must be a FULL-session reality,
        // so pin the effective date to the year's start.
        feeEffectiveFrom: currentYearA.startDate,
      },
      adminUser.id,
    );
  }
  await feesBillingService.generateInstallments(scopeA, feeAssignmentRow.id);

  const [seedPayment] = await db
    .select()
    .from(feePayments)
    .where(
      and(
        eq(feePayments.schoolId, schoolA.id),
        eq(feePayments.clientReference, "seed-receipt-001"),
      ),
    );
  if (!seedPayment) {
    const open = await db
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.studentFeeAssignmentId, feeAssignmentRow.id),
          eq(feeInstallments.paymentStatus, "unpaid"),
        ),
      )
      .orderBy(feeInstallments.dueDate, feeInstallments.periodKey)
      .limit(1);
    const firstOpen = open[0];
    if (firstOpen) {
      // Fee writes refuse a date outside the session, and the default seed's session
      // has already ended.
      const today = new Date().toISOString().slice(0, 10);
      const payment = await feesCollectionService.recordPayment(
        scopeA,
        {
          studentId: student1.id,
          academicYearId: currentYearA.id,
          paymentDate: today < currentYearA.endDate ? today : currentYearA.endDate,
          paymentMode: "cash",
          allocations: [{ installmentId: firstOpen.id, amount: firstOpen.netAmount }],
          clientReference: "seed-receipt-001",
          remarks: "Seed counter collection",
        },
        adminUser.id,
      );
      console.log(`  + payment ${payment.receiptNumber} (cleared, seed)`);
    }
  }

  // --- The exam world ---------------------------------------------------------
  await seedExamWorld({
    scope: scopeA,
    academicYearId: currentYearA.id,
    termId: term1A.id,
    classId: classA.id,
    sectionId: sectionA.id,
    subjectMathId: subjectMathA.id,
    subjectPhysicsId: subjectPhysicsA.id,
    studentIds: [student1.id, student2.id],
    actorUserId: adminUser.id,
    enteringTeacherId: subjectTeacherUser.id,
  });

  // A previous run may have left a cached snapshot that predates these grants.
  await invalidateUserAuthCache(adminUser.id);
  await invalidateUserAuthCache(principalUser.id);
  await invalidateUserAuthCache(teacherUser.id);
  await invalidateUserAuthCache(subjectTeacherUser.id);
  await invalidateUserAuthCache(parentUser.id);

  // ADR-068: staff sign in by phone (`staff.<10 digits>`). Give every demo
  // staff login a phone and that username; the email stays on the user so
  // the test harnesses that still sign in by email keep working.
  const staffLogins = await db
    .select({ id: staff.id, userId: staff.userId, phone: staff.phone, code: staff.employeeCode })
    .from(staff)
    .where(and(eq(staff.organizationId, organization.id), eq(staff.status, "active")))
    .orderBy(staff.employeeCode);
  const phoneLines: string[] = [];
  let next = 1;
  for (const row of staffLogins) {
    if (!row.userId) continue;
    let digits = row.phone?.replace(/\D/g, "").slice(-10) ?? "";
    if (digits.length !== 10) {
      digits = `90000000${String(next).padStart(2, "0")}`;
      next += 1;
      await db.update(staff).set({ phone: digits }).where(eq(staff.id, row.id));
    }
    await db
      .update(user)
      .set({ username: `staff.${digits}`, displayUsername: digits })
      .where(eq(user.id, row.userId));
    phoneLines.push(`  ${row.code.padEnd(14)} ${digits}`);
  }
  console.log(`\nStaff phone sign-in (password ${SEED_PASSWORD}):\n${phoneLines.join("\n")}`);

  console.log(`
Done.

  organization   ${organization.id}
  school A       ${schoolA.id}  (${SCHOOL_A_CODE})
  school B       ${schoolB.id}  (${SCHOOL_B_CODE})

  school A years ${currentYearA.name} (current), ${closedYearA.name} (closed)
  school B year  ${yearB.name} (current)
  class          ${classA.name}  (${classA.id})
  class          ${classSibling.name}  (${classSibling.id})  — no grants
  section        ${sectionA.name}  (${sectionA.id})

  subjects (A)   ${subjectMathA.name}, ${subjectPhysicsA.name}
  subjects (B)   ${subjectMathB.name}  — same name as A's, by design

  mappings (A)   ${mappingMathA.sequenceNumber}. ${subjectMathA.name}, ${mappingPhysicsA.sequenceNumber}. ${subjectPhysicsA.name} → ${classA.name}
  mappings (B)   ${mappingMathB.sequenceNumber}. ${subjectMathB.name} → ${classB.name}  — same name as A's, by design
  assignments    6-A: subject_teacher (${staSubjectTeacher.staffId.slice(0, 8)}…), class_teacher homeroom (${staHomeroom.staffId.slice(0, 8)}…)

  terms (A)      ${term1A.name}, ${term2A.name} → ${currentYearA.name}; ${termFullClosedA.name} → ${closedYearA.name} (closed)
  terms (B)      ${termFullB.name} → ${yearB.name}  — same name as A's closed year, by design

  students (A)   ${STUDENT_1_ADMISSION} (6-A, sectioned), ${STUDENT_2_ADMISSION} (admitted, no section)
  students (B)   ${STUDENT_B_ADMISSION} (${classB.name})
  enrollments    one per student per year — the year anchor
  parent         ${PARENT_EMAIL} → owns both A students (one access row inactive)

  ${ADMIN_EMAIL}            org_admin @ org         → both schools
  ${PRINCIPAL_EMAIL}        principal @ school A    → school A only
  ${TEACHER_EMAIL}          class_teacher @ Class 6 → no read_history
  ${SUBJECT_TEACHER_EMAIL}  subject_teacher @ Class 6-A (Math + Physics)
  subject-teacher-math@demo-trust.test  subject_teacher @ Class 6-A (Math only — the gate's crossing proof)
  ${VICE_PRINCIPAL_EMAIL}   vice_principal @ school A
  ${ACCOUNTANT_EMAIL}       accountant @ school A
  ${LIBRARIAN_EMAIL}        librarian @ school A
  ${STAFF_COORDINATOR_EMAIL} staff_coordinator @ org

  password for all: ${SEED_PASSWORD}
`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
