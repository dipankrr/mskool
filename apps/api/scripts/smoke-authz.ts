/**
 * End-to-end proof that the authorization spine behaves as ADR-017 claims.
 *
 *   pnpm dev            (in another terminal — this talks to a running API)
 *   pnpm db:seed
 *   pnpm smoke:authz
 *
 * WHY THIS EXISTS ALONGSIDE THE 54 UNIT TESTS. Those are pure: they hand-build
 * a UserAuthCache and check the scope maths. Everything BETWEEN the database
 * and can() is therefore untested — buildUserAuthCache resolving each
 * assignment's DataScope, the JSON round-trip through Redis that turns
 * `expiresAt` back into a Date, scopeWhere's SQL actually selecting the right
 * rows, and resolveNode in trpc.ts. A bug in any of those leaves all 54 tests
 * green and production broken.
 *
 * So this deliberately goes over HTTP rather than through createCaller: the
 * cookie, the session lookup, Redis, and Postgres are exactly the layers under
 * test. Faking a session would skip them.
 *
 * The assertions are mostly NEGATIVE — what each caller must NOT be able to
 * reach. A tenancy filter that is too wide still returns the caller's own rows,
 * so only the forbidden cases can tell you it is broken.
 */
import { getRedis, invalidateUserAuthCache } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  authzAuditLog,
  classSubjectMappings,
  classes,
  examComponents,
  examSubjectSchedules,
  exams,
  organizations,
  roleAssignments,
  schools,
  sections,
  sectionTeacherAssignments,
  staff,
  studentEnrollments,
  students,
  subjects,
  terms,
  user,
  feeHeads,
  feeInstallments,
  feePayments,
  feeStructureLines,
  feeStructures,
  studentFeeAssignments,
  guardians,
  studentGuardians,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { createHmac } from "node:crypto";

const API = process.env.SMOKE_API_URL ?? "http://localhost:4000";

/**
 * Every request carries this as its Origin, because better-auth rejects
 * state-changing calls whose origin is absent or untrusted
 * (MISSING_OR_NULL_ORIGIN / a 403 that looks exactly like bad credentials).
 * Node's fetch does not set the header on its own, so the browser's behaviour
 * has to be reproduced by hand. It must match CORS_ORIGIN, which is what
 * packages/auth passes to better-auth's `trustedOrigins`.
 */
// CORS_ORIGIN may be a comma-separated list (local + a tunnel domain); a
// browser sends ONE origin per request, and the API splits the list into
// better-auth's trustedOrigins — the smoke emulates the first entry.
const WEB_ORIGIN =
  (process.env.CORS_ORIGIN ?? "http://localhost:3000").split(",")[0]?.trim() ??
  "http://localhost:3000";

const ADMIN_EMAIL = "admin@demo-trust.test";
const PRINCIPAL_EMAIL = "principal@demo-trust.test";
const TEACHER_EMAIL = "teacher@demo-trust.test";
const SUBJECT_TEACHER_EMAIL = "subject-teacher@demo-trust.test";
const VICE_PRINCIPAL_EMAIL = "vice-principal@demo-trust.test";
const ACCOUNTANT_EMAIL = "accountant@demo-trust.test";
const LIBRARIAN_EMAIL = "librarian@demo-trust.test";
const STAFF_COORDINATOR_EMAIL = "staff-coordinator@demo-trust.test";
const PARENT_EMAIL = "parent@demo-trust.test";
const SEED_PASSWORD = "Password123!";

// Inside the default seed's 2025-26 session: fee writes refuse a date outside it.
const PAYMENT_DATE = "2026-01-15";

let failures = 0;
let checks = 0;

function report(name: string, ok: boolean, detail = "") {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

/** Signs in and returns the session cookie, the way a browser would. */
async function signIn(email: string): Promise<string> {
  const res = await fetch(`${API}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_ORIGIN },
    body: JSON.stringify({ email, password: SEED_PASSWORD }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `Sign-in failed for ${email} (${res.status}). Has \`pnpm db:seed\` been run?\n${body}`,
    );
  }

  const cookie = res.headers.getSetCookie?.().join("; ") ?? res.headers.get("set-cookie");
  if (!cookie) throw new Error(`No session cookie returned for ${email}.`);
  return cookie;
}

/** The ADR-097 public join: phone + the code the school sent sets the password. */
async function joinPortal(
  phone: string,
  code: string,
  password: string,
): Promise<{ ok: boolean; status: number; body: any }> {
  const res = await fetch(`${API}/api/portal/join`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_ORIGIN },
    body: JSON.stringify({ phone, code, password }),
  });
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) };
}

/** The family sign-in: global phone digits (ADR-037) + password. */
async function signInUsername(
  username: string,
  password: string,
): Promise<{ ok: boolean; status: number; cookie: string | null; user: any }> {
  const res = await fetch(`${API}/api/auth/sign-in/username`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_ORIGIN },
    body: JSON.stringify({ username, password }),
  });
  const cookie = res.headers.getSetCookie?.().join("; ") ?? res.headers.get("set-cookie");
  const body = (await res.json().catch(() => ({}))) as { user?: any };
  return { ok: res.ok, status: res.status, cookie: cookie ?? null, user: body.user };
}

/** A raw better-auth get-session against a cookie — the revocation probe.
 * `disableCookieCache` forces the authoritative DB read; a signed cookie
 * cache would keep answering for a session the store no longer holds. */
async function getSessionAlive(cookie: string): Promise<boolean> {
  const res = await fetch(`${API}/api/auth/get-session?disableCookieCache=true`, {
    headers: { cookie, origin: WEB_ORIGIN },
  });
  if (!res.ok) return false;
  const body = (await res.json().catch(() => ({}))) as { user?: unknown } | null;
  return Boolean(body?.user);
}

/**
 * tRPC's HTTP envelope. A success carries `result.data`; a failure carries
 * `error.data.code` — the string form of the TRPCError code, which is what the
 * assertions below compare against.
 */
type TrpcEnvelope = {
  result?: { data?: unknown };
  error?: { data?: { code?: string }; message?: string };
};

type TrpcResult = {
  ok: boolean;
  status: number;
  /** School rows, when the call succeeded. */
  data?: any;
  /** e.g. "FORBIDDEN", "NOT_FOUND". Absent on success. */
  code?: string;
  /** The server's message, when an assertion pins the wording (the honest refusals). */
  message?: string;
};

async function readEnvelope(res: Response): Promise<TrpcResult> {
  const body = (await res.json().catch(() => ({}))) as TrpcEnvelope;
  return {
    ok: res.ok,
    status: res.status,
    data: body.result?.data,
    code: body.error?.data?.code,
    message: body.error?.message,
  };
}

async function query(cookie: string, path: string, input: unknown): Promise<TrpcResult> {
  // A z.undefined() input (me.get) must be omitted, not sent as `{}` — an
  // empty object fails the schema on the server.
  const qs =
    input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  return readEnvelope(
    await fetch(`${API}/trpc/${path}${qs}`, {
      headers: { cookie, origin: WEB_ORIGIN },
    }),
  );
}

async function mutate(cookie: string, path: string, input: unknown): Promise<TrpcResult> {
  return readEnvelope(
    await fetch(`${API}/trpc/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: WEB_ORIGIN },
      body: JSON.stringify(input),
    }),
  );
}


async function main() {
  console.log(`\nSmoke-testing authorization against ${API}\n`);

  const [organization] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "demo-trust"));

  if (!organization) throw new Error("No demo-trust org. Run `pnpm db:seed` first.");

  const orgSchools = await db
    .select()
    .from(schools)
    .where(eq(schools.organizationId, organization.id));

  const schoolA = orgSchools.find((s) => s.code === "MAIN");
  const schoolB = orgSchools.find((s) => s.code === "NORTH");
  if (!schoolA || !schoolB) throw new Error("Seed is incomplete — expected MAIN and NORTH.");

  // Academic rows the assertions below address. The seed gives school A a
  // current and a closed year, school B a current year, and school A one class
  // to scope the class teacher to.
  const yearsA = await db
    .select()
    .from(academicYears)
    .where(eq(academicYears.schoolId, schoolA.id));
  const currentYearA = yearsA.find((y) => y.isCurrent);
  const closedYearA = yearsA.find((y) => !y.isCurrent);

  const [yearB] = await db
    .select()
    .from(academicYears)
    .where(eq(academicYears.schoolId, schoolB.id));

  // By name: the dev database drifts, and the first class it returns may not be
  // the seeded one the staffing facts below hang off.
  const [classA] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.schoolId, schoolA.id), eq(classes.name, "Class 6")));

  if (!currentYearA || !closedYearA || !yearB || !classA) {
    throw new Error(
      "Academic seed incomplete — expected a current + closed year in school A, " +
        "a year in school B, and a class in school A. Run `pnpm db:seed`.",
    );
  }

  // The dev database drifts: a UI test created a SECOND section named "A" on
  // Class 6. The seeded one is the oldest — order by creation and take it,
  // because the staffing facts (the two STAs) hang off it.
  const [sectionA] = await db
    .select()
    .from(sections)
    .where(eq(sections.classId, classA.id))
    .orderBy(asc(sections.createdAt));

  if (!sectionA) {
    throw new Error(
      "No section under Class 6. The section-scoped subject_teacher needs it — " +
        "run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  // The B7 sibling: same branch, deliberately unscoped to nobody.
  const [classSibling] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.schoolId, schoolA.id), eq(classes.name, "Class 7")));

  if (!classSibling) {
    throw new Error(
      "No sibling class (Class 7) in school A. The overlap-read discriminator " +
        "needs it — run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  // School A's catalogue and school B's same-named "Mathematics". The B subject
  // id is what the negative assertions address: if a tenancy filter ever leaks
  // across branches, the caller sees a row whose NAME they expected — only the
  // id betrays that it came from the wrong school.
  const subjectsA = await db.select().from(subjects).where(eq(subjects.schoolId, schoolA.id));
  const subjectMathA = subjectsA.find((s) => s.name === "Mathematics");
  const subjectPhysicsA = subjectsA.find((s) => s.name === "Physics");
  const [subjectMathB] = await db
    .select()
    .from(subjects)
    .where(eq(subjects.schoolId, schoolB.id));

  if (!subjectMathA || !subjectPhysicsA || !subjectMathB) {
    throw new Error(
      "Subject seed incomplete — expected Mathematics + Physics in school A and " +
        "Mathematics in school B. Run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  // The teaching-assignment layer: Class 6's subject template, the staffing
  // facts on 6-A, and school B's mirror (class, section, mapping) — the rows
  // the cross-branch create attempts below name and must be refused.
  const mappingsA = await db
    .select()
    .from(classSubjectMappings)
    .where(eq(classSubjectMappings.classId, classA.id));
  const mappingMathA = mappingsA.find((m) => m.subjectId === subjectMathA.id);
  // NOTE: the dev database drifts (manual UI testing adds rows to the demo
  // trust). School B gained a "Nursery" class that way, so the first-row
  // assumption broke; look the class up by its seeded NAME instead.
  const [classB] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.schoolId, schoolB.id), eq(classes.name, "Class 6")));
  const [sectionB] = await db
    .select()
    .from(sections)
    .where(eq(sections.classId, classB?.id ?? ""));
  // School B's Mathematics is mapped onto exactly one class — its own.
  const [mappingMathB] = await db
    .select()
    .from(classSubjectMappings)
    .where(eq(classSubjectMappings.subjectId, subjectMathB.id));

  const staRows = await db
    .select()
    .from(sectionTeacherAssignments)
    .where(eq(sectionTeacherAssignments.sectionId, sectionA.id));
  const staSubjectTeacher = staRows.find(
    (r) => r.role === "subject_teacher" && r.effectiveTo === null,
  );

  if (
    !mappingMathA ||
    mappingsA.length < 2 ||
    !mappingMathB ||
    !classB ||
    !sectionB ||
    staRows.length < 2 ||
    !staSubjectTeacher
  ) {
    throw new Error(
      "Assignment seed incomplete — expected Mathematics + Physics mapped onto " +
        "Class 6, two open assignments on 6-A, and a class + section + mapping in " +
        "school B. Run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  // Terms: the current year is split, the closed year and school B run one
  // "Full Year" each. The closed year's term is the read_history gate's
  // non-vacuity control; school B's same-named row is the byId control.
  const termsCurrentA = await db
    .select()
    .from(terms)
    .where(eq(terms.academicYearId, currentYearA.id));
  const [termClosedA] = await db
    .select()
    .from(terms)
    .where(eq(terms.academicYearId, closedYearA.id));
  const [termB] = await db
    .select()
    .from(terms)
    .where(eq(terms.academicYearId, yearB.id));

  if (termsCurrentA.length < 2 || !termClosedA || !termB) {
    throw new Error(
      "Term seed incomplete — expected Term 1 + Term 2 on the current year, " +
        "a Full Year on the closed year, and a Full Year in school B. " +
        "Run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  // Enrollments: Class 6's two students (one sectioned into 6-A, one admitted
  // with no section) and school B's own — the cross-branch byId control.
  const enrollmentsA = await db
    .select()
    .from(studentEnrollments)
    .where(eq(studentEnrollments.classId, classA.id));
  const enrollmentSectioned = enrollmentsA.find((e) => e.sectionId === sectionA.id);
  const [enrollmentB] = await db
    .select()
    .from(studentEnrollments)
    .where(eq(studentEnrollments.schoolId, schoolB.id));

  // DRIFT NOTE: the dev database accumulates UI-test rows (extra classes,
  // sections, students, enrollments on the demo trust). The checks below pin
  // the SEEDED rows by their stable admission numbers / section membership
  // instead of exact totals — an exact-count assertion here would fail on
  // drift that has nothing to do with the code under test.
  if (!enrollmentSectioned || !enrollmentB) {
    throw new Error(
      "Enrollment seed incomplete — expected a sectioned enrollment on 6-A and " +
        "one in school B. Run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  // The identity registry: two active students at school A, one at school B —
  // the school-scoped/org-scoped list shapes the student.list cells pin.
  const studentsA = await db
    .select()
    .from(students)
    .where(eq(students.schoolId, schoolA.id));
  const student1 = studentsA.find((s) => s.admissionNumber === "DEMO-0001");

  if (!student1) {
    throw new Error(
      "Student seed incomplete — expected DEMO-0001 active at school A. " +
        "Run `pnpm db:seed` (re-seeding is idempotent).",
    );
  }

  const adminCookie = await signIn(ADMIN_EMAIL);
  const principalCookie = await signIn(PRINCIPAL_EMAIL);
  const teacherCookie = await signIn(TEACHER_EMAIL);
  const subjectTeacherCookie = await signIn(SUBJECT_TEACHER_EMAIL);
  const vicePrincipalCookie = await signIn(VICE_PRINCIPAL_EMAIL);
  const accountantCookie = await signIn(ACCOUNTANT_EMAIL);
  const librarianCookie = await signIn(LIBRARIAN_EMAIL);
  const staffCoordinatorCookie = await signIn(STAFF_COORDINATOR_EMAIL);
  const parentCookie = await signIn(PARENT_EMAIL);
  const orgId = organization.id;

  console.log("self-registration is closed (ADR-021)");

  // The sign-in below proves /api/auth/* is mounted, so a refusal here cannot be
  // the whole auth surface being unreachable. Asserted over HTTP because the
  // block IS transport-level: `auth.api.signUpEmail()` still works by design,
  // and calling that would test the opposite of what we mean.
  const strangerEmail = "stranger@not-a-tenant.test";
  const signUp = await fetch(`${API}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_ORIGIN },
    body: JSON.stringify({
      email: strangerEmail,
      password: SEED_PASSWORD,
      name: "Uninvited Stranger",
    }),
  });
  report(
    "public sign-up is refused",
    signUp.status === 404,
    `HTTP ${signUp.status}`,
  );

  // The status code is the contract; the absent row is the point. A future
  // refactor could return 404 from somewhere that still let the insert through.
  const [stranger] = await db.select().from(user).where(eq(user.email, strangerEmail));
  report(
    "no user row was created",
    stranger === undefined,
    stranger ? "ROW EXISTS — sign-up wrote through the block" : "",
  );

  console.log("\norg_admin — granted at org scope");


  // Exercises buildUserAuthCache → resolveAssignmentScope → can(). If the
  // org grant does not resolve, this returns 0 and everything else is moot.
  // Both seeded branches must appear; the exact count is not asserted because
  // manual UI testing may have added schools to this fixture, and an org-wide
  // caller seeing them is correct, not a leak.
  const adminList = await query(adminCookie, "school.list", { organizationId: orgId });
  report(
    "org_admin lists both schools",
    adminList.ok &&
      adminList.data?.some((s: any) => s.id === schoolA.id) &&
      adminList.data?.some((s: any) => s.id === schoolB.id),
    adminList.ok ? `got ${adminList.data?.length}` : `HTTP ${adminList.status}`,
  );

  const adminReadsB = await query(adminCookie, "school.byId", {
    organizationId: orgId,
    schoolId: schoolB.id,
    id: schoolB.id,
  });
  report("org_admin reads school B", adminReadsB.ok && adminReadsB.data?.id === schoolB.id);

  console.log("\nprincipal — granted at school A only");

  // THE central assertion. getDataScopes clips the grant to the addressed
  // subtree, so addressing the org node must still yield only school A.
  // A `2` here means scopeWhere widened and the trust's other branch leaked.
  const principalList = await query(principalCookie, "school.list", {
    organizationId: orgId,
  });
  report(
    "principal lists ONLY school A",
    principalList.ok &&
      principalList.data?.length === 1 &&
      principalList.data[0]?.id === schoolA.id,
    principalList.ok
      ? `got ${principalList.data?.length}`
      : `HTTP ${principalList.status}`,
  );

  const principalReadsA = await query(principalCookie, "school.byId", {
    organizationId: orgId,
    schoolId: schoolA.id,
    id: schoolA.id,
  });
  report("principal reads their own school", principalReadsA.ok);

  // Cross-branch read. B7 flipped this from FORBIDDEN to NOT_FOUND: under the
  // overlap read the row is outside every grant the caller holds, so it is
  // indistinguishable from absent — the wording the router itself documents.
  const principalReadsB = await query(principalCookie, "school.byId", {
    organizationId: orgId,
    id: schoolB.id,
  });
  report(
    "principal CANNOT read school B",
    !principalReadsB.ok && principalReadsB.code === "NOT_FOUND",
    principalReadsB.ok ? "READ SUCCEEDED — cross-branch leak" : `code ${principalReadsB.code}`,
  );

  // The strict builder. A school-scoped grant does not COVER the org node, so
  // creating a sibling school there must fail even though the same user's
  // grant let them list at that node a moment ago.
  const principalCreates = await mutate(principalCookie, "school.create", {
    organizationId: orgId,
    data: {
      name: "Smoke Test School",
      legalName: "Smoke Test School",
      code: "SMOKE",
      board: "cbse",
    },
  });
  report(
    "principal CANNOT create a school at org scope",
    !principalCreates.ok && principalCreates.code === "FORBIDDEN",
    principalCreates.ok ? "CREATE SUCCEEDED — strict check bypassed" : `code ${principalCreates.code}`,
  );

  console.log("\nacademic years — tenancy (principal @ school A)");

  // Principal is scoped to school A. Listing A's years must return both of A's
  // years and NONE of B's. yearB appearing here is a cross-tenant leak the
  // single-school school.list test could never catch.
  const principalYears = await query(principalCookie, "academic.year.list", {
    organizationId: orgId,
    schoolId: schoolA.id,
  });
  report(
    "principal lists ONLY school A's years",
    principalYears.ok &&
      Array.isArray(principalYears.data) &&
      principalYears.data.length === 2 &&
      principalYears.data.every((y: any) => y.schoolId === schoolA.id) &&
      !principalYears.data.some((y: any) => y.id === yearB.id),
    principalYears.ok
      ? `got ${principalYears.data?.length}`
      : `HTTP ${principalYears.status}`,
  );

  // ADR-067: every staff list names its branch. A list sent with the org alone
  // used to clip to the caller's grants, which for an org admin is every branch.
  const orgOnlyYears = await query(adminCookie, "academic.year.list", {
    organizationId: orgId,
  });
  report(
    "a list naming no branch is refused (ADR-067)",
    !orgOnlyYears.ok && orgOnlyYears.code === "BAD_REQUEST",
    orgOnlyYears.ok ? "LIST SUCCEEDED without a branch" : `${orgOnlyYears.code}`,
  );

  const adminYearsA = await query(adminCookie, "academic.year.list", {
    organizationId: orgId,
    schoolId: schoolA.id,
  });
  report(
    "org_admin naming school A gets ONLY school A's years (ADR-067)",
    adminYearsA.ok &&
      Array.isArray(adminYearsA.data) &&
      adminYearsA.data.length > 0 &&
      adminYearsA.data.every((y: any) => y.schoolId === schoolA.id),
    adminYearsA.ok ? `got ${adminYearsA.data?.length}` : `HTTP ${adminYearsA.status}`,
  );

  // B6: years are owner-resolved — {organizationId, id}, no scope-node naming.
  // The principal addresses nothing; the resolver finds school B's node, and
  // the service's scope filter must still exclude the row. This is the
  // row-level filter, a layer beneath the gate.
  const principalReadsYearB = await query(principalCookie, "academic.year.byId", {
    organizationId: orgId,
    id: yearB.id,
  });
  report(
    "principal CANNOT read school B's year",
    !principalReadsYearB.ok && principalReadsYearB.code === "NOT_FOUND",
    principalReadsYearB.ok
      ? "READ SUCCEEDED — cross-branch year leak"
      : `code ${principalReadsYearB.code}`,
  );

  // A valid-format uuid for no row that exists in this org. Same NOT_FOUND as
  // the cross-branch case above: neither confirms an id exists anywhere.
  const adminReadsNothing = await query(adminCookie, "academic.year.byId", {
    organizationId: orgId,
    id: "00000000-0000-4000-8000-000000000000",
  });
  report(
    "nonexistent year id is NOT_FOUND, not an error",
    !adminReadsNothing.ok && adminReadsNothing.code === "NOT_FOUND",
    adminReadsNothing.ok ? "READ SUCCEEDED" : `code ${adminReadsNothing.code}`,
  );

  console.log("\nacademic years — history gate (class_teacher lacks read_history)");

  // The overlap gate (ADR-028) judges the owning SCHOOL node against every
  // grant: the class-scoped teacher does not cover her school, but her grant
  // reaches into it, so reading the CURRENT year works. Positive control —
  // so the closed-year NOT_FOUND below can only be the history gate biting.
  const teacherReadsCurrent = await query(teacherCookie, "academic.year.byId", {
    organizationId: orgId,
    id: currentYearA.id,
  });
  report(
    "class_teacher reads the current year",
    teacherReadsCurrent.ok && teacherReadsCurrent.data?.id === currentYearA.id,
    teacherReadsCurrent.ok
      ? ""
      : `HTTP ${teacherReadsCurrent.status} code ${teacherReadsCurrent.code}`,
  );

  // THE assertion. Same call, closed year: without read_history the service pins
  // the query to isCurrent, so a valid id for a closed year returns nothing.
  const teacherReadsClosed = await query(teacherCookie, "academic.year.byId", {
    organizationId: orgId,
    id: closedYearA.id,
  });
  report(
    "class_teacher CANNOT read a closed year",
    !teacherReadsClosed.ok && teacherReadsClosed.code === "NOT_FOUND",
    teacherReadsClosed.ok
      ? "READ SUCCEEDED — history gate bypassed"
      : `code ${teacherReadsClosed.code}`,
  );

  // Non-vacuity control: the principal HOLDS read_history, so the SAME closed
  // year is readable for them. Without this, a bug that hid the row from
  // everyone would masquerade as a passing history gate.
  const principalReadsClosed = await query(principalCookie, "academic.year.byId", {
    organizationId: orgId,
    id: closedYearA.id,
  });
  report(
    "principal (has read_history) reads the same closed year",
    principalReadsClosed.ok && principalReadsClosed.data?.id === closedYearA.id,
    principalReadsClosed.ok
      ? ""
      : `HTTP ${principalReadsClosed.status} code ${principalReadsClosed.code}`,
  );

  // The section-scoped teacher has no grant covering ANY named node — under the
  // old addressing she needed her sectionId to reach this endpoint at all. The
  // overlap gate makes that luck unnecessary: her grant reaches into school A's
  // subtree, so the current year is hers to read. (The closed one is not —
  // history pinning below is role-independent.)
  const subjectTeacherReadsCurrent = await query(
    subjectTeacherCookie,
    "academic.year.byId",
    { organizationId: orgId, id: currentYearA.id },
  );
  report(
    "subject_teacher reads the current year (overlap gate)",
    subjectTeacherReadsCurrent.ok &&
      subjectTeacherReadsCurrent.data?.id === currentYearA.id,
    subjectTeacherReadsCurrent.ok
      ? ""
      : `HTTP ${subjectTeacherReadsCurrent.status} code ${subjectTeacherReadsCurrent.code}`,
  );

  // List-level gate: without read_history the year picker offers only the
  // current session, never the closed one.
  const teacherYears = await query(teacherCookie, "academic.year.list", {
    organizationId: orgId, schoolId: schoolA.id,
    classId: classA.id,
  });
  report(
    "class_teacher's year list omits the closed year",
    teacherYears.ok &&
      teacherYears.data?.length === 1 &&
      teacherYears.data[0]?.id === currentYearA.id,
    teacherYears.ok
      ? `got ${teacherYears.data?.length}`
      : `HTTP ${teacherYears.status}`,
  );

  console.log("\nsubjects — the school-level catalogue (no scope node)");

  // Positive control: the principal sees school A's catalogue. Property-based,
  // not exact-count: manual UI testing may have added subjects to the demo
  // school, and an admin-added row appearing is correct behaviour.
  const principalSubjects = await query(principalCookie, "subject.list", {
    organizationId: orgId,
    schoolId: schoolA.id,
  });
  report(
    "principal lists school A's subjects (both seeded rows present)",
    principalSubjects.ok &&
      principalSubjects.data?.some((s: any) => s.id === subjectMathA.id) &&
      principalSubjects.data?.some((s: any) => s.id === subjectPhysicsA.id),
    principalSubjects.ok
      ? ""
      : `HTTP ${principalSubjects.status} code ${principalSubjects.code}`,
  );

  // THE tenancy assertion, and the reason the seed gives both schools a
  // subject with the SAME NAME: school B's "Mathematics" must not appear in
  // school A's list, and only the id can betray it if it does.
  report(
    "principal's subject list omits school B's same-named subject",
    principalSubjects.ok &&
      !principalSubjects.data?.some((s: any) => s.id === subjectMathB.id),
    principalSubjects.ok
      ? ""
      : `HTTP ${principalSubjects.status} code ${principalSubjects.code}`,
  );

  // By id across the branch boundary: the B6 resolver finds the owner node,
  // the overlap gate refuses the principal's A1-only grant — NOT_FOUND, not
  // 403, indistinguishable from a fabricated id.
  const principalReadsSubjectB = await query(principalCookie, "subject.byId", {
    organizationId: orgId,
    id: subjectMathB.id,
  });
  report(
    "principal CANNOT read school B's subject by id",
    !principalReadsSubjectB.ok && principalReadsSubjectB.code === "NOT_FOUND",
    principalReadsSubjectB.ok
      ? "READ SUCCEEDED — branch tenancy leaked"
      : `code ${principalReadsSubjectB.code}`,
  );

  // The section-scoped teacher reads the catalogue widened to her school —
  // the same set the principal sees (subjects have no class dimension).
  const subjectTeacherSubjects = await query(subjectTeacherCookie, "subject.list", {
    organizationId: orgId,
    schoolId: schoolA.id,
  });
  report(
    "subject_teacher lists her school's subjects (school-level widening)",
    subjectTeacherSubjects.ok &&
      subjectTeacherSubjects.data?.some((s: any) => s.id === subjectMathA.id),
    subjectTeacherSubjects.ok
      ? ""
      : `HTTP ${subjectTeacherSubjects.status} code ${subjectTeacherSubjects.code}`,
  );

  console.log("\nthe teaching-assignment layer — template + staffing");

  // The template: which subjects Class 6 takes this session. Both staffed
  // personas read it — subject:read reaches class and section grants
  // alike, and the school-level widening is the entity-shape reasoning the
  // service documents, not an accident to be fixed.
  const mappingList = await query(principalCookie, "assignment.subjectMapping.list", {
    organizationId: orgId, schoolId: schoolA.id,
    academicYearId: currentYearA.id,
    classId: classA.id,
  });
  report(
    "principal lists Class 6's mappings (Math, Physics + the term-grade Personality)",
    mappingList.ok &&
      Array.isArray(mappingList.data) &&
      mappingList.data.length === 3 &&
      mappingList.data.every((m: any) => m.schoolId === schoolA.id),
    mappingList.ok ? `got ${mappingList.data?.length}` : `code ${mappingList.code}`,
  );

  const teacherMappingList = await query(
    teacherCookie,
    "assignment.subjectMapping.list",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      academicYearId: currentYearA.id,
      classId: classA.id,
    },
  );
  report(
    "class_teacher lists the same three mappings",
    teacherMappingList.ok &&
      Array.isArray(teacherMappingList.data) &&
      teacherMappingList.data.length === 3 &&
      teacherMappingList.data.every((m: any) => m.schoolId === schoolA.id),
  );

  // The staffing facts: "who teaches 6-A now" is two rows of different roles,
  // and the subject teacher reads them with her section-scoped grant.
  const staList = await query(
    subjectTeacherCookie,
    "assignment.teacherAssignment.list",
    { organizationId: orgId, schoolId: schoolA.id, sectionId: sectionA.id },
  );
  report(
    "subject_teacher lists 6-A's open assignments",
    staList.ok &&
      Array.isArray(staList.data) &&
      // 4 since the ADR-029 amendment: the demo teacher (both subjects),
      // the Math-only crossing-proof teacher, and the homeroom row.
      staList.data.length === 4 &&
      staList.data.some((r: any) => r.id === staSubjectTeacher.id) &&
      staList.data.every((r: any) => r.sectionId === sectionA.id),
    staList.ok ? `got ${staList.data?.length}` : `code ${staList.code}`,
  );

  // The matrix boundary: she reads the template but not the staffing.
  const teacherStaList = await query(
    teacherCookie,
    "assignment.teacherAssignment.list",
    { organizationId: orgId, schoolId: schoolA.id, sectionId: sectionA.id },
  );
  report(
    "class_teacher holds NO teacher_assignment:read",
    teacherStaList.code === "FORBIDDEN",
    `code ${teacherStaList.code}`,
  );

  // Same pair as the subject.byId cells: the foreign row's NAME is one the
  // caller expects ("Mathematics") — only the id betrays the school.
  const principalReadsBMapping = await query(
    principalCookie,
    "assignment.subjectMapping.byId",
    { organizationId: orgId, id: mappingMathB.id },
  );
  report(
    "principal CANNOT read school B's mapping",
    principalReadsBMapping.code === "NOT_FOUND",
    `code ${principalReadsBMapping.code}`,
  );
  const adminReadsBMapping = await query(
    adminCookie,
    "assignment.subjectMapping.byId",
    { organizationId: orgId, id: mappingMathB.id },
  );
  report(
    "org_admin reads school B's mapping (non-vacuity)",
    adminReadsBMapping.ok && adminReadsBMapping.data?.id === mappingMathB.id,
  );

  // Cross-branch creates. The create input names its parent top-level, so the
  // builder addresses that node and the GATE refuses before the service runs.
  // School B belongs to this org, so the node resolves — the refusal is the
  // strict coverage test, not an unresolvable id.
  const createIntoB = await mutate(
    principalCookie,
    "assignment.subjectMapping.create",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      academicYearId: currentYearA.id,
      classId: classB.id,
      subjectId: subjectMathA.id,
      data: {},
    },
  );
  report(
    "principal CANNOT map a subject onto school B's class",
    createIntoB.code === "FORBIDDEN",
    `code ${createIntoB.code}`,
  );

  const assignIntoB = await mutate(
    principalCookie,
    "assignment.teacherAssignment.create",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      sectionId: sectionB.id,
      academicYearId: yearB.id,
      // The gate refuses before any row is written, so the user id is never
      // validated — a marker string keeps the intent obvious if that changes.
      userId: "smoke-no-write",
      role: "class_teacher",
    },
  );
  report(
    "principal CANNOT assign a teacher into school B's section",
    assignIntoB.code === "FORBIDDEN",
    `code ${assignIntoB.code}`,
  );

  // Service-level guard the gate cannot see: the section is covered, the year
  // is in the caller's own school, but the pairing is a lie.
  const yearMismatch = await mutate(
    principalCookie,
    "assignment.teacherAssignment.create",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      sectionId: sectionA.id,
      academicYearId: closedYearA.id,
      userId: "smoke-no-write",
      role: "class_teacher",
    },
  );
  report(
    "an assignment's year must match its section's year",
    yearMismatch.code === "BAD_REQUEST",
    `code ${yearMismatch.code}`,
  );

  const teacherCreatesMapping = await mutate(
    subjectTeacherCookie,
    "assignment.subjectMapping.create",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      academicYearId: currentYearA.id,
      classId: classA.id,
      subjectId: subjectMathA.id,
      data: {},
    },
  );
  report(
    "subject_teacher holds NO subject:create",
    teacherCreatesMapping.code === "FORBIDDEN",
    `code ${teacherCreatesMapping.code}`,
  );

  console.log("\nterms — the year edge, history-pinned");

  const termListA = await query(principalCookie, "academic.term.list", {
    organizationId: orgId, schoolId: schoolA.id,
    academicYearId: currentYearA.id,
  });
  report(
    "principal lists the current year's terms",
    termListA.ok &&
      Array.isArray(termListA.data) &&
      termListA.data.length === 2 &&
      termListA.data.every((t: any) => t.schoolId === schoolA.id),
    termListA.ok ? `got ${termListA.data?.length}` : `code ${termListA.code}`,
  );

  const teacherTermsCurrent = await query(teacherCookie, "academic.term.list", {
    organizationId: orgId, schoolId: schoolA.id,
    academicYearId: currentYearA.id,
  });
  report(
    "class_teacher lists the same two terms (current year needs no read_history)",
    teacherTermsCurrent.ok &&
      Array.isArray(teacherTermsCurrent.data) &&
      teacherTermsCurrent.data.length === 2,
  );

  const teacherTermsClosed = await query(teacherCookie, "academic.term.list", {
    organizationId: orgId, schoolId: schoolA.id,
    academicYearId: closedYearA.id,
  });
  report(
    "class_teacher sees NO terms of the closed year",
    teacherTermsClosed.ok &&
      Array.isArray(teacherTermsClosed.data) &&
      teacherTermsClosed.data.length === 0,
    `got ${teacherTermsClosed.data?.length}`,
  );

  const principalTermsClosed = await query(
    principalCookie,
    "academic.term.list",
    { organizationId: orgId, schoolId: schoolA.id, academicYearId: closedYearA.id },
  );
  report(
    "principal reads the closed year's term (read_history) — non-vacuity",
    principalTermsClosed.ok &&
      principalTermsClosed.data?.length === 1 &&
      principalTermsClosed.data[0]?.id === termClosedA.id,
  );

  const teacherReadsClosedTerm = await query(
    teacherCookie,
    "academic.term.byId",
    { organizationId: orgId, id: termClosedA.id },
  );
  report(
    "class_teacher CANNOT read the closed year's term by id",
    teacherReadsClosedTerm.code === "NOT_FOUND",
    `code ${teacherReadsClosedTerm.code}`,
  );

  const adminReadsTermB = await query(adminCookie, "academic.term.byId", {
    organizationId: orgId,
    id: termB.id,
  });
  report(
    "org_admin reads school B's term (non-vacuity)",
    adminReadsTermB.ok && adminReadsTermB.data?.id === termB.id,
  );
  const principalReadsTermB = await query(
    principalCookie,
    "academic.term.byId",
    { organizationId: orgId, id: termB.id },
  );
  report(
    "principal CANNOT read school B's term",
    principalReadsTermB.code === "NOT_FOUND",
    `code ${principalReadsTermB.code}`,
  );

  const teacherCreatesTerm = await mutate(teacherCookie, "academic.term.create", {
    organizationId: orgId,
    schoolId: schoolA.id,
    data: {
      academicYearId: currentYearA.id,
      name: "Smoke Denied Term",
      sequenceNumber: 9,
      startDate: "2026-01-01",
      endDate: "2026-02-28",
    },
  });
  report(
    "class_teacher holds NO academic_year:create",
    teacherCreatesTerm.code === "FORBIDDEN",
    `code ${teacherCreatesTerm.code}`,
  );

  // The within-year rule is cross-table: a trigger, not a CHECK. This proves
  // it bites through the full HTTP stack and that translateErrors words it.
  const outsideDatesTerm = await mutate(
    principalCookie,
    "academic.term.create",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      data: {
        academicYearId: currentYearA.id,
        name: "Smoke Outside Term",
        sequenceNumber: 9,
        startDate: "2026-04-01",
        endDate: "2026-09-30",
      },
    },
  );
  report(
    "term dates outside their year are refused BY THE TRIGGER, worded",
    outsideDatesTerm.code === "CONFLICT",
    `code ${outsideDatesTerm.code}`,
  );

  console.log("\nenrollments — the year anchor, and the portal's first live proof");

  const enrollmentList = await query(principalCookie, "enrollment.list", {
    organizationId: orgId, schoolId: schoolA.id,
    academicYearId: currentYearA.id,
  });
  report(
    "principal lists the year's enrollments",
    enrollmentList.ok &&
      Array.isArray(enrollmentList.data) &&
      enrollmentList.data.length === 2 &&
      enrollmentList.data.every((e: any) => e.enrollment.schoolId === schoolA.id),
    enrollmentList.ok ? `got ${enrollmentList.data?.length}` : `code ${enrollmentList.code}`,
  );

  // NO widening: the section teacher's own grant is the whole answer — the
  // admitted classmate has no section and a NULL never equals her section id.
  const teacherEnrollmentList = await query(teacherCookie, "enrollment.list", {
    organizationId: orgId, schoolId: schoolA.id,
    academicYearId: currentYearA.id,
  });
  report(
    "class_teacher lists both students (her class grant reaches the admitted row)",
    teacherEnrollmentList.ok &&
      Array.isArray(teacherEnrollmentList.data) &&
      teacherEnrollmentList.data.length === 2,
  );

  const subjectTeacherEnrollmentList = await query(
    subjectTeacherCookie,
    "enrollment.list",
    { organizationId: orgId, schoolId: schoolA.id, academicYearId: currentYearA.id },
  );
  report(
    "subject_teacher sees EXACTLY her section's student",
    subjectTeacherEnrollmentList.ok &&
      Array.isArray(subjectTeacherEnrollmentList.data) &&
      subjectTeacherEnrollmentList.data.length === 1 &&
      subjectTeacherEnrollmentList.data[0]?.enrollment.id === enrollmentSectioned.id,
    subjectTeacherEnrollmentList.ok
      ? `got ${subjectTeacherEnrollmentList.data?.length}`
      : `code ${subjectTeacherEnrollmentList.code}`,
  );

  // The admitted row's owner is its CLASS — the byId read resolves for anyone
  // whose grant reaches the class; the branch-B row stays NOT_FOUND for the
  // principal, with the org admin's positive read as the non-vacuity control.
  const principalReadsBEnrollment = await query(
    principalCookie,
    "enrollment.byId",
    { organizationId: orgId, id: enrollmentB.id },
  );
  report(
    "principal CANNOT read school B's enrollment",
    principalReadsBEnrollment.code === "NOT_FOUND",
    `code ${principalReadsBEnrollment.code}`,
  );
  const adminReadsBEnrollment = await query(adminCookie, "enrollment.byId", {
    organizationId: orgId,
    id: enrollmentB.id,
  });
  report(
    "org_admin reads school B's enrollment (non-vacuity)",
    adminReadsBEnrollment.ok && adminReadsBEnrollment.data?.id === enrollmentB.id,
  );

  const teacherCreatesEnrollment = await mutate(
    teacherCookie,
    "enrollment.create",
    {
      organizationId: orgId,
      schoolId: schoolA.id,
      data: {
        studentId: enrollmentSectioned.studentId,
        academicYearId: currentYearA.id,
        classId: classA.id,
      },
    },
  );
  report(
    "class_teacher holds NO enrollment:create",
    teacherCreatesEnrollment.code === "FORBIDDEN",
    `code ${teacherCreatesEnrollment.code}`,
  );

  // No-trace mutation: an impossible departure is refused before anything is
  // written, and translateErrors words it.
  const illegalTransition = await mutate(
    principalCookie,
    "enrollment.leave",
    {
      organizationId: orgId,
      id: enrollmentSectioned.id,
      data: { to: "withdrawn", leftOn: "2999-01-01" },
    },
  );
  report(
    "a leaving date in the future is refused, worded",
    illegalTransition.code === "BAD_REQUEST",
    `code ${illegalTransition.code}`,
  );

  // THE PORTAL. A parent login with no roles, reading through ownership
  // alone: the owned-student list is the whole filter, the inactive access
  // row is invisible, and no client-supplied studentId exists on this path.
  const portalList = await query(parentCookie, "portal.enrollment.list", undefined);
  report(
    "the parent portal lists EXACTLY the active child's enrollment",
    portalList.ok &&
      Array.isArray(portalList.data) &&
      portalList.data.length === 1 &&
      portalList.data[0]?.id === enrollmentSectioned.id,
    portalList.ok ? `got ${portalList.data?.length}` : `code ${portalList.code}`,
  );

  // THE FAMILY READS (ADR-062): the owned child reads; any other child is
  // NOT_FOUND (never FORBIDDEN, so ids cannot be probed); a staff login with
  // no portal access never reaches them.
  const ownedChildId = enrollmentSectioned!.studentId;
  const foreignChildId = (enrollmentB ?? enrollmentsA.find((e) => e.studentId !== ownedChildId))!.studentId;
  for (const path of [
    "portalAttendance.overview",
    "portalAttendance.session",
    "portalTimetable.days",
    "portal.children.details",
    "portalFees.summary",
    "portalExam.schedule.list",
    "portalExam.results.session",
  ]) {
    const own = await query(parentCookie, path, { studentId: ownedChildId });
    report(`the parent reads ${path} for the owned child`, own.ok, own.ok ? "ok" : `code ${own.code}`);
    const foreign = await query(parentCookie, path, { studentId: foreignChildId });
    report(
      `${path} for another family's child is NOT_FOUND`,
      !foreign.ok && foreign.code === "NOT_FOUND",
      foreign.ok ? "AUTHORIZED — a leak" : `code ${foreign.code}`,
    );
    const staff = await query(principalCookie, path, { studentId: ownedChildId });
    report(
      `a staff login without portal access is refused ${path}`,
      !staff.ok && staff.code === "FORBIDDEN",
      staff.ok ? "AUTHORIZED — a leak" : `code ${staff.code}`,
    );
  }
  const ranking = await query(parentCookie, "portalAttendance.ranking", {
    studentId: ownedChildId,
    period: "year",
  });
  report(
    "the ranking carries no other child's id",
    ranking.ok && (ranking.data as any).top.every((r: any) => !("studentId" in r)),
    ranking.ok ? `top ${(ranking.data as any).top.length}` : `code ${ranking.code}`,
  );

  console.log("\nattendance — the marking flow over HTTP (Phase 3)");

  // 2025-07-01 is a Tuesday inside the demo year, and neither of the seed's
  // two holidays — a live marking date. The mark is an UPSERT, so re-running
  // the smoke re-marks the same row and the cells stay stable.
  const MARK_DATE = "2025-07-01";
  const HOLIDAY = "2025-08-15"; // the seed's Independence Day

  const teacherMark = await mutate(teacherCookie, "attendance.mark", {
    organizationId: orgId,
    sectionId: sectionA.id,
    date: MARK_DATE,
    entries: [{ studentId: student1.id, status: "present" }],
  });
  report(
    "class teacher marks her section (attendance:create, cover)",
    teacherMark.ok && teacherMark.data?.marked === 1,
    teacherMark.ok ? `marked ${teacherMark.data?.marked}` : `code ${teacherMark.code}`,
  );

  const subjectStatus = await query(subjectTeacherCookie, "attendance.status", {
    organizationId: orgId, schoolId: schoolA.id,
    sectionId: sectionA.id,
    date: MARK_DATE,
  });
  report(
    "subject teacher reads her section's day (no widening: exactly her roster)",
    subjectStatus.ok &&
      Array.isArray(subjectStatus.data) &&
      subjectStatus.data.length === 1 &&
      subjectStatus.data[0]?.status === "present" &&
      subjectStatus.data[0]?.derivationMode === "direct",
    subjectStatus.ok
      ? `${subjectStatus.data?.length} row(s)`
      : `code ${subjectStatus.code}`,
  );

  // The matrix splits mark from edit: accountant holds attendance:update but
  // NOT attendance:create — she can configure, she cannot mark. The
  // librarian holds neither.
  const accountantMark = await mutate(accountantCookie, "attendance.mark", {
    organizationId: orgId,
    sectionId: sectionA.id,
    date: MARK_DATE,
    entries: [{ studentId: student1.id, status: "present" }],
  });
  report(
    "accountant × attendance.mark (holds attendance:update, not create)",
    !accountantMark.ok && accountantMark.code === "FORBIDDEN",
    `expected FORBIDDEN, got ${accountantMark.ok ? "ok" : accountantMark.code}`,
  );

  const librarianMark = await mutate(librarianCookie, "attendance.mark", {
    organizationId: orgId,
    sectionId: sectionA.id,
    date: MARK_DATE,
    entries: [{ studentId: student1.id, status: "present" }],
  });
  report(
    "librarian × attendance.mark (no attendance permissions)",
    !librarianMark.ok && librarianMark.code === "FORBIDDEN",
    `expected FORBIDDEN, got ${librarianMark.ok ? "ok" : librarianMark.code}`,
  );

  // The calendar gate, over HTTP. The seeded holiday is a LIVE refusal: the
  // row exists with day_type holiday, so this proves the day-type check and
  // not an empty calendar.
  const holidayMark = await mutate(teacherCookie, "attendance.mark", {
    organizationId: orgId,
    sectionId: sectionA.id,
    date: HOLIDAY,
    entries: [{ studentId: student1.id, status: "present" }],
  });
  report(
    "marking the seeded holiday is refused (calendar gate, worded)",
    !holidayMark.ok && holidayMark.code === "BAD_REQUEST",
    `expected BAD_REQUEST, got ${holidayMark.ok ? "ok" : holidayMark.code}`,
  );

  // School B has NO calendar at all — the strict no-row refusal. The org
  // admin clears every permission gate, so a BAD_REQUEST here is the gate
  // biting below the authorization layer.
  const noCalendarMark = await mutate(adminCookie, "attendance.mark", {
    organizationId: orgId,
    sectionId: sectionB.id,
    date: MARK_DATE,
    entries: [{ studentId: enrollmentB.studentId, status: "present" }],
  });
  report(
    "marking in school B (no calendar) is refused (strict no-row gate)",
    !noCalendarMark.ok && noCalendarMark.code === "BAD_REQUEST",
    `expected BAD_REQUEST, got ${noCalendarMark.ok ? "ok" : noCalendarMark.code}`,
  );

  console.log("\nroles × procedures — baseline matrix");

  /**
   * A PINNED OUTCOME FOR EVERY SEEDDED ROLE × THE ENDPOINTS THE WEB APP CALLS,
   * so the transport refactor (B4–B7) cannot silently change what a role may
   * reach. Each role addresses nodes the way the browser does — the org node
   * for lists, the deepest node it knows for strict reads — because that
   * assembly is the contract being frozen, not just the handler behind it.
   *
   * One cell pins the workaround the web depends on: subject_teacher ×
   * class.byId is 200 ONLY because she addresses her own section node (the
   * service widens a section scope to class level for the `classes` table) —
   * address it any other way and the strict builder refuses her. Her list cell
   * pins 200 too, which is what `useClass` actually reads. When B7 lands both
   * stay 200 deliberately, in the open.
   *
   * Mutations are chosen to leave no trace: setCurrent re-promotes the year
   * that is already current (a true no-op), and the two create attempts are
   * refused at the permission gate before any row is written.
   */
  type Expectation = { kind: "ok" } | { kind: "code"; code: string };
  const OK: Expectation = { kind: "ok" };
  const forbidden: Expectation = { kind: "code", code: "FORBIDDEN" };

  type MatrixRow = {
    role: string;
    cookie: string;
    path: string;
    input: unknown;
    /** Queries go over GET, mutations over POST — the transport is part of the pin. */
    method: "query" | "mutation";
    expect: Expectation;
    /** Extra shape check applied to a success, e.g. which rows must come back. */
    dataCheck?: (data: any) => boolean;
  };

  /**
   * Shape checks are PROPERTY-based wherever fixture drift would otherwise
   * make an exact count lie: this database carries a third school and extra
   * classes/sections from manual UI testing, so "exactly two" is false while
   * the authorization behaviour is fine. Counts stay EXACT only where the
   * count itself is the tenancy property — a clipped caller must not gain
   * rows when the fixture grows around them.
   */

  const rows: MatrixRow[] = [];
  const addQueryRows = (
    role: string,
    cookie: string,
    listInput: Record<string, unknown>,
  ) => {
    rows.push(
      { role, cookie, path: "me.get", input: undefined, method: "query", expect: OK },
      {
        role,
        cookie,
        path: "school.list",
        input: listInput,
        method: "query",
        expect: role === "org_admin" || role === "principal" ? OK : forbidden,
        dataCheck:
          role === "org_admin"
            ? // Org-wide: both seeded branches must appear, whatever else drifted in.
              (d) =>
                Array.isArray(d) &&
                d.some((s: any) => s.id === schoolA.id) &&
                d.some((s: any) => s.id === schoolB.id)
            : role === "principal"
              ? // THE clipping property: only school A, whatever exists elsewhere.
                (d) => Array.isArray(d) && d.length === 1 && d[0]?.id === schoolA.id
              : undefined,
      },
      {
        role,
        cookie,
        path: "academic.year.list",
        input: { organizationId: orgId },
        method: "query",
        expect: OK,
        dataCheck:
          role === "org_admin"
            ? (d) =>
                Array.isArray(d) &&
                d.some((y: any) => y.id === currentYearA.id) &&
                d.some((y: any) => y.id === closedYearA.id) &&
                d.some((y: any) => y.id === yearB.id)
            : role === "principal"
              ? (d) =>
                  Array.isArray(d) &&
                  d.length === 2 &&
                  d.every((y: any) => y.schoolId === schoolA.id)
              : (d) =>
                  Array.isArray(d) &&
                  d.length === 1 &&
                  d[0]?.id === currentYearA.id,
      },
      {
        role,
        cookie,
        path: "academic.year.current",
        // Org scope is refused (B2): isCurrent is per school, so an org-scoped
        // call used to return whichever school's row came first — a wrong
        // answer wearing a 200. Teachers address their own class/section node,
        // which implies the school; the strict gate passes at that node and
        // the service widens to exactly its branch.
        input:
          role === "org_admin" || role === "principal"
            ? { organizationId: orgId, schoolId: schoolA.id }
            : role === "class_teacher"
              ? { organizationId: orgId, classId: classA.id }
              : { organizationId: orgId, sectionId: sectionA.id },
        method: "query",
        expect: OK,
        dataCheck: (d) => d?.id === currentYearA.id,
      },
      {
        role,
        cookie,
        path: "academic.class.list",
        input: { organizationId: orgId },
        method: "query",
        expect: OK,
        dataCheck:
          role === "class_teacher" || role === "subject_teacher"
            ? // Clipped callers see exactly their one class even as the fixture grows.
              (d) => Array.isArray(d) && d.length === 1 && d[0]?.id === classA.id
            : (d) => Array.isArray(d) && d.some((c: any) => c.id === classA.id),
      },
      {
        role,
        cookie,
        path: "subject.list",
        input: { organizationId: orgId },
        method: "query",
        expect: OK,
        dataCheck:
          role === "org_admin"
            ? // Org-wide: school A's rows must appear, whatever else drifted in.
              (d) => Array.isArray(d) && d.some((s: any) => s.id === subjectMathA.id)
            : // Clipped callers: school A's rows present, and EVERY row from
              // school A — school B's same-named subject must never appear.
              (d) =>
                Array.isArray(d) &&
                d.some((s: any) => s.id === subjectMathA.id) &&
                d.every((s: any) => s.schoolId === schoolA.id),
      },
      {
        role,
        cookie,
        path: "academic.class.byId",
        // B7 (ADR-028): overlap read — the row asks the grants. The
        // subject_teacher cell that spent B4–B6 pinned at FORBIDDEN flips to
        // 200 exactly as planned: her section grant reaches into Class 6's
        // subtree even though it does not cover the class node.
        input: { organizationId: orgId, id: classA.id },
        method: "query",
        expect: OK,
        dataCheck: (d) => d?.id === classA.id,
      },
      // The discriminator: same branch, but a row her grant does NOT reach.
      // NOT_FOUND, not 403 — indistinguishable from a made-up id, which is
      // what stops a teacher from mapping the school's class list by probing.
      {
        role: "class_teacher",
        cookie: teacherCookie,
        path: "academic.class.byId",
        input: { organizationId: orgId, id: classSibling.id },
        method: "query",
        expect: { kind: "code", code: "NOT_FOUND" },
      },
      // Same property for the catalogue, with the extra cruelty that the
      // foreign row's NAME is one the caller expects: only the id betrays
      // which school it belongs to.
      {
        role: "principal",
        cookie: principalCookie,
        path: "subject.byId",
        input: { organizationId: orgId, id: subjectMathB.id },
        method: "query",
        expect: { kind: "code", code: "NOT_FOUND" },
      },
      // Non-vacuity control for the cell above: an org-wide caller reads the
      // SAME sibling row, so the 404 can only be the scope test biting.
      {
        role: "org_admin",
        cookie: adminCookie,
        path: "academic.class.byId",
        input: { organizationId: orgId, id: classSibling.id },
        method: "query",
        expect: OK,
        dataCheck: (d) => d?.id === classSibling.id,
      },
      {
        role,
        cookie,
        path: "academic.section.list",
        input: { organizationId: orgId, academicYearId: currentYearA.id },
        method: "query",
        expect: OK,
        dataCheck:
          role === "subject_teacher"
            ? // The strongest cell: a section grant clips the roster to ONE row.
              (d) => Array.isArray(d) && d.length === 1 && d[0]?.id === sectionA.id
            : role === "class_teacher"
              ? (d) =>
                  Array.isArray(d) &&
                  d.some((s: any) => s.id === sectionA.id) &&
                  d.every((s: any) => s.classId === classA.id)
              : (d) =>
                  Array.isArray(d) &&
                  d.some((s: any) => s.id === sectionA.id) &&
                  d.every((s: any) => s.schoolId === schoolA.id),
      },
      {
        role,
        cookie,
        path: "assignment.subjectMapping.list",
        input: {
          organizationId: orgId,
          academicYearId: currentYearA.id,
          classId: classA.id,
        },
        method: "query",
        expect: OK,
        dataCheck: (d) =>
          Array.isArray(d) &&
          d.length === 3 &&
          d.some((m: any) => m.id === mappingMathA.id) &&
          d.every((m: any) => m.schoolId === schoolA.id),
      },
      {
        role,
        cookie,
        path: "assignment.teacherAssignment.list",
        input: { organizationId: orgId, sectionId: sectionA.id },
        method: "query",
        // The matrix boundary: the class teacher reads the template but holds
        // no teacher_assignment:read — staffing is not her view.
        expect: role === "class_teacher" ? forbidden : OK,
        dataCheck:
          role === "class_teacher"
            ? undefined
            : (d) =>
                Array.isArray(d) &&
                // 4 since the ADR-029 amendment: both-subjects +
                // Math-only teachers + the homeroom row.
                d.length === 4 &&
                d.every((r: any) => r.sectionId === sectionA.id),
      },
      {
        role,
        cookie,
        path: "academic.term.list",
        input: { organizationId: orgId, academicYearId: currentYearA.id },
        method: "query",
        // Every seeded role reads the current year's terms — the split year
        // is the term list's exactness anchor (manual UI testing cannot
        // create terms; no term UI exists yet).
        expect: OK,
        dataCheck: (d) =>
          Array.isArray(d) &&
          d.length === 2 &&
          d.every((t: any) => t.schoolId === schoolA.id),
      },
      {
        role,
        cookie,
        path: "enrollment.list",
        input: { organizationId: orgId, academicYearId: currentYearA.id },
        method: "query",
        // The no-widening crown: the section teacher's grant reaches exactly
        // one student; class- and school-level callers see both. The rows are
        // { enrollment, student } pairs — the roster carries the child's name.
        expect: OK,
        dataCheck:
          role === "subject_teacher"
            ? (d) =>
                Array.isArray(d) &&
                d.length === 1 &&
                d[0]?.enrollment.id === enrollmentSectioned.id
            : (d) =>
                Array.isArray(d) &&
                d.length === 2 &&
                d.every((e: any) => e.enrollment.schoolId === schoolA.id),
      },
      {
        role,
        cookie,
        path: "student.list",
        input: { organizationId: orgId },
        method: "query",
        // The registry: the org admin is org-wide (both branches' active
        // students); the school-scoped roles are clipped to their two.
        expect: OK,
        dataCheck:
          role === "org_admin"
            ? (d) =>
                Array.isArray(d) &&
                d.length === 3 &&
                d.every((s: any) => s.organizationId === orgId)
            : (d) =>
                Array.isArray(d) &&
                d.length === 2 &&
                d.every((s: any) => s.schoolId === schoolA.id),
      },
    );
  };

  addQueryRows("org_admin", adminCookie, { organizationId: orgId });
  addQueryRows("principal", principalCookie, { organizationId: orgId });
  addQueryRows("class_teacher", teacherCookie, { organizationId: orgId });
  addQueryRows("subject_teacher", subjectTeacherCookie, { organizationId: orgId });

  // The REST of the role matrix — the four roles the web console's surfaces
  // never exercised, for whom a wrong default would have been invisible.
  // Each cell pins the matrix AS WRITTEN: an academic read a role holds
  // passes (clipped to its grant, the same property the original four
  // roles' cells assert); everything else is FORBIDDEN. When a default
  // changes, these cells fail and the change must be acknowledged.
  const EXTENDED_ROLES: Array<{
    role: string;
    cookie: string;
    holds: {
      school: boolean;
      class: boolean;
      section: boolean;
      subject: boolean;
      year: boolean;
      enrollment: boolean;
      student: boolean;
    };
    /** Org-scoped grants see every branch; school-scoped ones are clipped to A. */
    orgScoped?: boolean;
  }> = [
    {
      role: "vice_principal",
      cookie: vicePrincipalCookie,
      holds: { school: true, class: true, section: true, subject: true, year: true, enrollment: true, student: true },
    },
    {
      role: "accountant",
      cookie: accountantCookie,
      holds: { school: true, class: true, section: true, subject: false, year: true, enrollment: true, student: true },
    },
    {
      role: "librarian",
      cookie: librarianCookie,
      holds: { school: false, class: true, section: true, subject: false, year: false, enrollment: false, student: true },
    },
    {
      // Org-scoped HR — the structure reads (school/class/section) are part
      // of the role: announcements and staff context need them. What it does
      // NOT hold is any academic-data read (subject/year/terms/enrollments/
      // students).
      role: "staff_coordinator",
      cookie: staffCoordinatorCookie,
      orgScoped: true,
      holds: { school: true, class: true, section: true, subject: false, year: false, enrollment: false, student: false },
    },
  ];

  for (const { role, cookie, holds, orgScoped } of EXTENDED_ROLES) {
    // The school list's shape follows the GRANT's scope, not the role's name:
    // a school-scoped grant is clipped to its one branch; an org-scoped one
    // legitimately sees both (the org_admin property).
    const schoolCheck = orgScoped
      ? (d: any) =>
          Array.isArray(d) &&
          d.some((s: any) => s.id === schoolA.id) &&
          d.some((s: any) => s.id === schoolB.id)
      : (d: any) => Array.isArray(d) && d.length === 1 && d[0]?.id === schoolA.id;
    const academicCheck = (d: any) =>
      Array.isArray(d) && d.some((r: any) => r.schoolId === schoolA.id);
    const pairCount = (d: any) => Array.isArray(d) && d.length === 2;
    const schoolScopedPair = (d: any) =>
      Array.isArray(d) && d.length === 2 && d.every((s: any) => s.schoolId === schoolA.id);

    const cells: Array<[string, unknown, boolean, ((d: any) => boolean)?]> = [
      ["school.list", { organizationId: orgId }, holds.school, holds.school ? schoolCheck : undefined],
      ["academic.year.list", { organizationId: orgId }, holds.year, holds.year ? pairCount : undefined],
      ["academic.class.list", { organizationId: orgId }, holds.class, holds.class ? academicCheck : undefined],
      ["academic.section.list", { organizationId: orgId, academicYearId: currentYearA.id }, holds.section, holds.section ? academicCheck : undefined],
      ["subject.list", { organizationId: orgId }, holds.subject, holds.subject ? academicCheck : undefined],
      ["academic.term.list", { organizationId: orgId, academicYearId: currentYearA.id }, holds.year, holds.year ? pairCount : undefined],
      ["enrollment.list", { organizationId: orgId, academicYearId: currentYearA.id }, holds.enrollment, holds.enrollment ? pairCount : undefined],
      ["student.list", { organizationId: orgId }, holds.student, holds.student ? schoolScopedPair : undefined],
    ];
    for (const [path, input, ok, dataCheck] of cells) {
      rows.push({ role, cookie, path, input, method: "query", expect: ok ? OK : forbidden, dataCheck });
    }
  }

  // One mutation each, none of them leaving a row behind. Plus the B2 pin:
  // asking for "the current year" with no branch named is a validation error,
  // not an arbitrary school's answer.
  rows.push(
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "academic.year.current",
      input: { organizationId: orgId },
      method: "query",
      expect: { kind: "code", code: "BAD_REQUEST" },
    },
    // A teacher naming a school she does not cover is refused by the strict
    // gate — the addressing question, not the org-scope one.
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "academic.year.current",
      input: { organizationId: orgId, schoolId: schoolA.id },
      method: "query",
      expect: forbidden,
    },
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "academic.year.setCurrent",
      // B6: owner-resolved by id; the mutation gate stays strict "cover".
      input: { organizationId: orgId, id: currentYearA.id },
      method: "mutation",
      expect: OK,
      dataCheck: (d) => d?.id === currentYearA.id,
    },
    {
      role: "principal",
      cookie: principalCookie,
      path: "academic.year.setCurrent",
      input: { organizationId: orgId, id: currentYearA.id },
      method: "mutation",
      expect: OK,
      dataCheck: (d) => d?.id === currentYearA.id,
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "academic.class.create",
      input: {
        organizationId: orgId,
        schoolId: schoolA.id,
        classId: classA.id,
        data: { name: "Smoke Class", numericOrder: 99 },
      },
      method: "mutation",
      expect: forbidden,
    },
    {
      role: "subject_teacher",
      cookie: subjectTeacherCookie,
      path: "academic.section.create",
      input: {
        organizationId: orgId,
        sectionId: sectionA.id,
        data: { name: "Smoke Section", academicYearId: currentYearA.id, classId: classA.id },
      },
      method: "mutation",
      expect: forbidden,
    },
    // The read_history gate on the NEW edge: the same closed year the year
    // tests pin, reached through its term. The principal's positive cell is
    // the non-vacuity control — the term exists, so the teacher's 404 is the
    // gate biting.
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "academic.term.byId",
      input: { organizationId: orgId, id: termClosedA.id },
      method: "query",
      expect: { kind: "code", code: "NOT_FOUND" },
    },
    {
      role: "principal",
      cookie: principalCookie,
      path: "academic.term.byId",
      input: { organizationId: orgId, id: termClosedA.id },
      method: "query",
      expect: OK,
      dataCheck: (d) => d?.id === termClosedA.id,
    },
  );

  // --- Staff & roles (ADR-035) — the register, the matrix, and the gates -----
  //
  // The register read is HR-facing: org_admin, principal, vice_principal,
  // and staff_coordinator see it; teachers, the accountant, and the
  // librarian do not. Writes are pinned negatively here — the positive
  // create/login flows live in the integration suite, because the smoke
  // must stay re-runnable without minting rows.
  const [demoAssistant] = await db
    .select()
    .from(staff)
    .where(and(eq(staff.organizationId, orgId), eq(staff.employeeCode, "DEMO-007")));
  if (!demoAssistant) {
    throw new Error("Staff seed incomplete — expected DEMO-007. Run `pnpm db:seed`.");
  }
  const [adminUser] = await db.select().from(user).where(eq(user.email, ADMIN_EMAIL));
  if (!adminUser) throw new Error("Admin user missing.");

  const staffListOk = (d: any) =>
    Array.isArray(d) && d.some((s: any) => s.employeeCode === "DEMO-007");
  for (const [role, cookie, ok] of [
    ["org_admin", adminCookie, true],
    ["principal", principalCookie, true],
    ["vice_principal", vicePrincipalCookie, true],
    ["staff_coordinator", staffCoordinatorCookie, true],
    ["class_teacher", teacherCookie, false],
    ["subject_teacher", subjectTeacherCookie, false],
    ["accountant", accountantCookie, false],
    ["librarian", librarianCookie, false],
  ] as const) {
    rows.push({
      role,
      cookie,
      path: "staff.list",
      input: { organizationId: orgId },
      method: "query",
      expect: ok ? OK : forbidden,
      dataCheck: ok ? staffListOk : undefined,
    });
  }
  rows.push(
    // Overlap read through resolveStaffOwner: the row's owning branch is
    // resolved, then the gate asks whether any grant reaches into it.
    {
      role: "principal",
      cookie: principalCookie,
      path: "staff.byId",
      input: { organizationId: orgId, id: demoAssistant.id },
      method: "query",
      expect: OK,
      dataCheck: (d) => d?.employeeCode === "DEMO-007",
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "staff.byId",
      input: { organizationId: orgId, id: demoAssistant.id },
      method: "query",
      expect: forbidden,
    },
    {
      role: "accountant",
      cookie: accountantCookie,
      path: "staff.create",
      input: {
        organizationId: orgId,
        schoolId: schoolA.id,
        data: { employeeCode: "SMOKE-PROBE", firstName: "Smoke", lastName: "Probe" },
      },
      method: "mutation",
      expect: forbidden,
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "staff.createLogin",
      input: { organizationId: orgId, id: demoAssistant.id, password: "SmokeProbe123!" },
      method: "mutation",
      expect: forbidden,
    },
    {
      role: "accountant",
      cookie: accountantCookie,
      path: "role.assign",
      input: {
        organizationId: orgId,
        id: schoolA.id,
        userId: adminUser.id,
        roleType: "librarian",
        scopeType: "school",
      },
      method: "mutation",
      expect: forbidden,
    },
    // The permission matrix is readable by anyone with role_permission:read;
    // nobody else.
    {
      role: "principal",
      cookie: principalCookie,
      path: "role.permissions",
      input: { organizationId: orgId },
      method: "query",
      expect: OK,
      dataCheck: (d) => Array.isArray(d) && d.length > 0,
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "role.permissions",
      input: { organizationId: orgId },
      method: "query",
      expect: forbidden,
    },
    {
      role: "principal",
      cookie: principalCookie,
      path: "role.assignments",
      input: { organizationId: orgId, userId: adminUser.id },
      method: "query",
      expect: OK,
      dataCheck: (d) => Array.isArray(d) && d.length > 0,
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "role.assignments",
      input: { organizationId: orgId, userId: adminUser.id },
      method: "query",
      expect: forbidden,
    },
    // The permission editor (ADR-036): the catalog+defaults read is
    // role-gated; the write is SENSITIVE and batched. The org_admin grants
    // one permission to the accountant and then resets the role back —
    // re-runnable by construction, and the reset's dataCheck pins that the
    // diff-only logic saw exactly the one divergence.
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "role.permissionDefaults",
      input: { organizationId: orgId },
      method: "query",
      expect: OK,
      dataCheck: (d) =>
        Array.isArray(d?.catalog) &&
        d.catalog.length > 0 &&
        Array.isArray(d?.defaults) &&
        d.defaults.length > 0,
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "role.permissionDefaults",
      input: { organizationId: orgId },
      method: "query",
      expect: forbidden,
    },
    // WHO holds each role — the Roles area's companion read. The seeded
    // org_admin must appear; a teacher without the permission does not see
    // the answer at all.
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "role.holders",
      input: { organizationId: orgId },
      method: "query",
      expect: OK,
      dataCheck: (d) =>
        Array.isArray(d) && d.some((h: any) => h.roleType === "org_admin"),
    },
    {
      role: "class_teacher",
      cookie: teacherCookie,
      path: "role.holders",
      input: { organizationId: orgId },
      method: "query",
      expect: forbidden,
    },
    {
      role: "principal",
      cookie: principalCookie,
      path: "role.permissionUpdate",
      input: { organizationId: orgId, roleType: "librarian", add: [], remove: [] },
      method: "mutation",
      expect: forbidden,
    },
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "role.permissionUpdate",
      input: { organizationId: orgId, roleType: "accountant", add: ["student:create"], remove: [] },
      method: "mutation",
      expect: OK,
      dataCheck: (d) => d?.added === 1 && d?.removed === 0,
    },
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "role.permissionReset",
      input: { organizationId: orgId, roleType: "accountant" },
      method: "mutation",
      expect: OK,
      dataCheck: (d) => d?.removed === 1,
    },
    // The bootstrap lock, over HTTP: nobody edits org_admin's matrix.
    {
      role: "org_admin",
      cookie: adminCookie,
      path: "role.permissionUpdate",
      input: { organizationId: orgId, roleType: "org_admin", add: [], remove: [] },
      method: "mutation",
      expect: { kind: "code", code: "BAD_REQUEST" },
    },
  );

  for (const row of rows) {
    const result =
      row.method === "query"
        ? await query(row.cookie, row.path, row.input)
        : await mutate(row.cookie, row.path, row.input);
    const passed =
      row.expect.kind === "ok"
        ? result.ok && (!row.dataCheck || row.dataCheck(result.data))
        : !result.ok && result.code === row.expect.code;
    report(
      `${row.role} × ${row.path}`,
      passed,
      row.expect.kind === "ok"
        ? result.ok
          ? ""
          : `expected ok, got HTTP ${result.status} code ${result.code}`
        : `expected ${row.expect.code}, got ${result.ok ? "ok" : result.code}`,
    );
  }

  console.log("\nrevocation");

  // Revocation must bite immediately, not at the end of the 5-minute TTL.
  // This is the invalidateUserAuthCache contract, and it has never run.
  const [principalUser] = await db
    .select()
    .from(user)
    .where(eq(user.email, PRINCIPAL_EMAIL));

  if (!principalUser) throw new Error("Principal user missing.");

  // Capture EXACTLY the rows this experiment revokes. The restore used to
  // un-revoke EVERY historical row of the user, which resurrected grants
  // from earlier runs (a librarian grant left revoked by a previous run
  // came back alive and made the next run's duplicate check CONFLICT).
  const previouslyActive = await db
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, principalUser.id),
        isNull(roleAssignments.revokedAt),
      ),
    );
  const previouslyActiveIds = previouslyActive.map((r) => r.id);

  if (previouslyActiveIds.length > 0) {
    await db
      .update(roleAssignments)
      .set({ revokedAt: new Date() })
      .where(inArray(roleAssignments.id, previouslyActiveIds));
  }
  await invalidateUserAuthCache(principalUser.id);

  const afterRevoke = await query(principalCookie, "school.list", {
    organizationId: orgId,
  });
  report(
    "revoked principal is refused",
    !afterRevoke.ok && afterRevoke.code === "FORBIDDEN",
    afterRevoke.ok ? "STILL AUTHORIZED after revoke" : `code ${afterRevoke.code}`,
  );

  // The experiment ends HERE — restore immediately, and only what was
  // actually revoked above. It used to stay revoked until the portal
  // section, which silently made every later principal call run under
  // revoked grants (the old "principal is FORBIDDEN on the autosave" check
  // passed for the wrong reason; the amendment's positive check exposed it).
  if (previouslyActiveIds.length > 0) {
    await db
      .update(roleAssignments)
      .set({ revokedAt: null, revokedBy: null })
      .where(inArray(roleAssignments.id, previouslyActiveIds));
  }
  await invalidateUserAuthCache(principalUser.id);

  // --- Staff & roles: grant → duplicate → revoke → audit (ADR-035) -----------
  //
  // The positive grant flow, over HTTP with the UI's shape: the principal
  // grants a role AT his own school node (addressedBy:"id" makes that node
  // the gate), the duplicate is CONFLICT, the revoke lands with a reason,
  // the second revoke is NOT_FOUND, and both acts leave authz_audit_log
  // rows — the Phase 1 debt closing for real.
  const grantInput = {
    organizationId: orgId,
    id: schoolA.id,
    userId: principalUser.id,
    roleType: "librarian" as const,
    scopeType: "school" as const,
  };
  // Defensive: a live librarian grant left over from an interrupted earlier
  // run would make the grant below CONFLICT through no fault of this code.
  await db
    .update(roleAssignments)
    .set({ revokedAt: new Date(), revokedBy: principalUser.id })
    .where(
      and(
        eq(roleAssignments.userId, principalUser.id),
        eq(roleAssignments.roleType, "librarian"),
        isNull(roleAssignments.revokedAt),
      ),
    );
  await invalidateUserAuthCache(principalUser.id);

  const grant = await mutate(principalCookie, "role.assign", grantInput);
  report(
    "principal grants librarian @ own school",
    grant.ok && (grant.data as any)?.roleType === "librarian",
    grant.ok ? "" : `code ${grant.code}`,
  );

  const duplicateGrant = await mutate(principalCookie, "role.assign", grantInput);
  report(
    "duplicate grant is CONFLICT",
    !duplicateGrant.ok && duplicateGrant.code === "CONFLICT",
    duplicateGrant.ok ? "duplicate accepted" : `code ${duplicateGrant.code}`,
  );

  const grantId = (grant.data as any)?.id as string | undefined;
  const revokeGrant = grantId
    ? await mutate(principalCookie, "role.revoke", {
        organizationId: orgId,
        id: grantId,
        reason: "Smoke cleanup — the grant was a proof",
      })
    : { ok: false, code: "NO_GRANT" as const };
  report(
    "revoke lands (reason carried)",
    revokeGrant.ok,
    revokeGrant.ok ? "" : `code ${revokeGrant.code}`,
  );

  const revokeAgain = grantId
    ? await mutate(principalCookie, "role.revoke", {
        organizationId: orgId,
        id: grantId,
        reason: "Smoke cleanup — second attempt",
      })
    : { ok: false, code: "NO_GRANT" as const };
  report(
    "second revoke is NOT_FOUND",
    !revokeAgain.ok && revokeAgain.code === "NOT_FOUND",
    revokeAgain.ok ? "revoked twice" : `code ${revokeAgain.code}`,
  );

  if (grantId) {
    const auditRows = await db
      .select({ action: authzAuditLog.action })
      .from(authzAuditLog)
      .where(
        and(
          eq(authzAuditLog.organizationId, orgId),
          inArray(authzAuditLog.action, ["role_granted", "role_revoked"]),
        ),
      )
      .orderBy(desc(authzAuditLog.createdAt))
      .limit(2);
    report(
      "audit rows written for grant + revoke",
      new Set(auditRows.map((r) => r.action)).size === 2,
      `got ${auditRows.map((r) => r.action).join(", ")}`,
    );
  }

  // A grant the target's staff record cannot back: a user with no staff row
  // cannot be assigned a role — the service refuses with the fix named.
  const assignToNonStaff = await mutate(principalCookie, "role.assign", {
    organizationId: orgId,
    id: schoolA.id,
    userId: "smoke-nonstaff-user",
    roleType: "librarian",
    scopeType: "school",
  });
  report(
    "assign to a user with no staff record is BAD_REQUEST",
    !assignToNonStaff.ok && assignToNonStaff.code === "BAD_REQUEST",
    assignToNonStaff.ok ? "accepted" : `code ${assignToNonStaff.code}`,
  );


  // --- Fees: the accountant collects; the class teacher cannot ---------------
  //
  // The seed built a payable reality (heads, structure, assignment, generated
  // installments). The accountant records a SECOND payment over HTTP with a
  // unique idempotency key; the due list must shrink; the class teacher's
  // attempt is FORBIDDEN at the gate — money is not a teacher's desk.
  const [feeAssignment] = await db
    .select()
    .from(studentFeeAssignments)
    .where(
      and(
        eq(studentFeeAssignments.schoolId, schoolA.id),
        eq(studentFeeAssignments.studentId, student1.id),
      ),
    );
  if (!feeAssignment) throw new Error("Seed fee assignment missing — re-run the seed.");

  const seedPayments = await db
    .select({ id: feePayments.id })
    .from(feePayments)
    .where(eq(feePayments.studentId, student1.id));
  const dueBefore = await query(accountantCookie, "fees.installment.dues", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    academicYearId: currentYearA.id,
    studentId: student1.id,
  });

  const open = await db
    .select()
    .from(feeInstallments)
    .where(
      and(
        eq(feeInstallments.studentFeeAssignmentId, feeAssignment.id),
        eq(feeInstallments.paymentStatus, "unpaid"),
      ),
    )
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey)
    .limit(1);
  const target = open[0];
  if (!target) throw new Error("No open installment to collect — re-run the seed.");

  const receipt = await mutate(accountantCookie, "fees.payment.record", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    data: {
      studentId: student1.id,
      academicYearId: currentYearA.id,
      paymentDate: PAYMENT_DATE,
      paymentMode: "cash",
      allocations: [{ installmentId: target.id, amount: target.netAmount }],
      clientReference: `smoke-${Date.now()}`,
    },
  });
  report(
    "accountant records a counter payment over HTTP",
    receipt.ok && typeof receipt.data?.receiptNumber === "string",
    receipt.ok ? `receipt ${receipt.data?.receiptNumber}` : `code ${receipt.code}`,
  );

  const dueAfter = await query(accountantCookie, "fees.installment.dues", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    academicYearId: currentYearA.id,
    studentId: student1.id,
  });
  const beforeCount = Array.isArray(dueBefore.data) ? dueBefore.data.length : -1;
  const afterCount = Array.isArray(dueAfter.data) ? dueAfter.data.length : -1;
  report(
    "the due list reflects the payment (exactly one fewer open row)",
    afterCount === beforeCount - 1,
    `open ${beforeCount} → ${afterCount}`,
  );

  const teacherPay = await mutate(teacherCookie, "fees.payment.record", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    data: {
      studentId: student1.id,
      academicYearId: currentYearA.id,
      paymentDate: PAYMENT_DATE,
      paymentMode: "cash",
      allocations: [{ installmentId: target.id, amount: "1.00" }],
      clientReference: `smoke-teacher-${Date.now()}`,
    },
  });
  report(
    "the class teacher is FORBIDDEN on payment create",
    !teacherPay.ok && teacherPay.code === "FORBIDDEN",
    teacherPay.ok ? "AUTHORIZED — a leak" : `code ${teacherPay.code}`,
  );

  // --- Fees S3: the wire composes the node gate with the row filter ---------
  //
  // The accountant names their OWN org/school but a payment id from ANOTHER
  // school (an accumulated fees-itg fixture row — a real foreign id, not a
  // random UUID). The row filter must make it indistinguishable from
  // nonexistent: generic NOT_FOUND, never a wording that confirms the row.
  const [foreignPayment] = await db
    .select({ id: feePayments.id })
    .from(feePayments)
    .where(ne(feePayments.schoolId, schoolA.id))
    .limit(1);
  const foreignPaymentId =
    foreignPayment?.id ?? "00000000-0000-4000-8000-000000000000";
  const foreignDetail = await query(accountantCookie, "fees.payment.detail", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    id: foreignPaymentId,
  });
  report(
    "a foreign-school payment id over HTTP is generic NOT_FOUND",
    !foreignDetail.ok && foreignDetail.code === "NOT_FOUND",
    foreignDetail.ok
      ? "RETURNED — a cross-tenant leak"
      : `code ${foreignDetail.code} (${foreignPayment ? "real foreign id" : "random-UUID fallback"})`,
  );

  // Payments actually written by this run, for the record (the seed's own
  // payment predates it and stays).
  void seedPayments;
  void feeHeads;
  void feeStructures;
  void feeStructureLines;

  // --- Fees: the SIGNED webhook (ADR-009) --------------------------------------
  //
  // The route has no session and no permission gate BY DESIGN — the HMAC
  // signature over the raw body is the authorization. Three checks, the way
  // a provider and an attacker would actually hit it: a correctly signed
  // payload records a payment; a tampered body under a valid signature is
  // refused 401; a replayed order id returns the ORIGINAL receipt (the
  // idempotency key), not a second one.
  const sign = (body: string) =>
    createHmac("sha256", process.env.FEE_WEBHOOK_SECRET ?? "")
      .update(body)
      .digest("hex");

  // A student with open dues: the seeded reality has one (student1).
  const webhookStudent = student1;
  const openForWebhook = await db
    .select()
    .from(feeInstallments)
    .where(
      and(
        eq(feeInstallments.studentId, webhookStudent.id),
        eq(feeInstallments.paymentStatus, "unpaid"),
      ),
    )
    .orderBy(feeInstallments.dueDate)
    .limit(1);
  const webhookTarget = openForWebhook[0];
  if (!webhookTarget) throw new Error("No open installment for the webhook test.");

  const orderId = `smoke-gw-${Date.now()}`;
  const payload = JSON.stringify({
    organizationId: organization.id,
    studentId: webhookStudent.id,
    gatewayOrderId: orderId,
    amount: "1.00",
    paymentDate: PAYMENT_DATE,
  });

  const signedRes = await fetch(`${API}/api/webhooks/fees`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-fee-webhook-signature": sign(payload),
      origin: WEB_ORIGIN,
    },
    body: payload,
  });
  const signed = (await signedRes.json().catch(() => ({}))) as {
    receiptNumber?: string;
  };
  report(
    "the signed webhook records a payment (200 + receipt)",
    signedRes.status === 200 && typeof signed.receiptNumber === "string",
    `status ${signedRes.status}${signed.receiptNumber ? " receipt " + signed.receiptNumber : ""}`,
  );

  // Tamper: same signature, different body — the gateway never signed THIS.
  const tamperedBody = JSON.stringify({
    organizationId: organization.id,
    studentId: webhookStudent.id,
    gatewayOrderId: `smoke-gw-tamper-${Date.now()}`,
    amount: "500.00",
    paymentDate: PAYMENT_DATE,
  });
  const tamperedRes = await fetch(`${API}/api/webhooks/fees`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-fee-webhook-signature": sign(payload), // signature of the OTHER body
      origin: WEB_ORIGIN,
    },
    body: tamperedBody,
  });
  report(
    "a tampered body under a valid signature is refused 401",
    tamperedRes.status === 401,
    `status ${tamperedRes.status}`,
  );

  // Replay: the same order id, freshly signed — one receipt, returned as-is.
  const replayRes = await fetch(`${API}/api/webhooks/fees`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-fee-webhook-signature": sign(payload),
      origin: WEB_ORIGIN,
    },
    body: payload,
  });
  const replay = (await replayRes.json().catch(() => ({}))) as {
    receiptNumber?: string;
  };
  report(
    "a replayed webhook returns the ORIGINAL receipt (idempotency)",
    replayRes.status === 200 && replay.receiptNumber === signed.receiptNumber,
    `status ${replayRes.status}`,
  );

  // --- Fees S4: webhook hostile edges -----------------------------------------
  //
  // The three ways a non-provider hits the seam: no signature at all, a
  // correctly signed but unparseable body, and a signature under the wrong
  // secret. Computed exactly as the existing block does.
  const noSigRes = await fetch(`${API}/api/webhooks/fees`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_ORIGIN },
    body: payload,
  });
  report(
    "a webhook without a signature is refused 401",
    noSigRes.status === 401,
    `status ${noSigRes.status}`,
  );

  const malformedRaw = "{not json";
  const malformedRes = await fetch(`${API}/api/webhooks/fees`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-fee-webhook-signature": sign(malformedRaw),
      origin: WEB_ORIGIN,
    },
    body: malformedRaw,
  });
  report(
    "a correctly signed but malformed body is refused 400",
    malformedRes.status === 400,
    `status ${malformedRes.status}`,
  );

  const wrongSecretSig = createHmac("sha256", "wrong-secret")
    .update(payload)
    .digest("hex");
  const wrongSecretRes = await fetch(`${API}/api/webhooks/fees`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-fee-webhook-signature": wrongSecretSig,
      origin: WEB_ORIGIN,
    },
    body: payload,
  });
  report(
    "a signature under the wrong secret is refused 401",
    wrongSecretRes.status === 401,
    `status ${wrongSecretRes.status}`,
  );

  // --- Fees S4: role-matrix fee cells (derived from defaultPermissions.ts) ---
  //
  // class_teacher holds student_fee_assignment:read + fee_payment:read (sees
  // fee status to chase defaulters) but not fee_payment:create; librarian
  // holds no fee permission at all; staff_coordinator (org-scoped) holds
  // none either, so no fee_waiver:approve; vice_principal holds only
  // fee_report:read among the fee family.
  const teacherDues = await query(teacherCookie, "fees.installment.dues", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    academicYearId: currentYearA.id,
  });
  report(
    "class_teacher reads the dues list (positive cell — the gate is not blanket-deny)",
    teacherDues.ok && Array.isArray(teacherDues.data),
    teacherDues.ok ? `${teacherDues.data.length} open rows` : `code ${teacherDues.code}`,
  );

  const librarianPay = await mutate(librarianCookie, "fees.payment.record", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    data: {
      studentId: student1.id,
      academicYearId: currentYearA.id,
      paymentDate: PAYMENT_DATE,
      paymentMode: "cash",
      allocations: [{ installmentId: target.id, amount: "1.00" }],
      clientReference: `smoke-librarian-${Date.now()}`,
    },
  });
  report(
    "librarian is FORBIDDEN on payment create (no fee permissions)",
    !librarianPay.ok && librarianPay.code === "FORBIDDEN",
    librarianPay.ok ? "AUTHORIZED — a leak" : `code ${librarianPay.code}`,
  );

  const coordinatorWaive = await mutate(staffCoordinatorCookie, "fees.installment.waive", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    id: target.id,
  });
  report(
    "staff_coordinator is FORBIDDEN on waive (no fee_waiver:approve)",
    !coordinatorWaive.ok && coordinatorWaive.code === "FORBIDDEN",
    coordinatorWaive.ok ? "AUTHORIZED — a leak" : `code ${coordinatorWaive.code}`,
  );

  const vpLedger = await query(vicePrincipalCookie, "fees.ledger.list", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    academicYearId: currentYearA.id,
  });
  report(
    "vice_principal reads the ledger (fee_report:read positive cell)",
    vpLedger.ok && Array.isArray(vpLedger.data),
    vpLedger.ok ? `${vpLedger.data.length} ledger rows` : `code ${vpLedger.code}`,
  );

  // --- Exams S3: the marks grid + the ADR-029 subject gate over the wire -----
  //
  // The seed leaves TWO exams: "Term 1 Examination" (published — the
  // results/portal/print surfaces' data) and "Term 1 Entrance Test" held at
  // marks_entry. The gate proof needs a live autosave cell, so it runs
  // against the OPEN one. The subject teacher is assigned Mathematics (and
  // only Mathematics) in 6-A, so she is the exact caller the gate exists
  // for: the permission says yes, the timetable decides which paper is hers.
  const term1A = termsCurrentA.find((t) => t.name === "Term 1");
  const [examSeed] = term1A
    ? await db
        .select()
        .from(exams)
        .where(
          and(eq(exams.schoolId, schoolA.id), eq(exams.termId, term1A.id), eq(exams.name, "Term 1 Entrance Test")),
        )
    : [];
  if (!examSeed) {
    throw new Error("Exam seed missing — run `pnpm db:seed` (re-seeding is idempotent).");
  }
  const examSchedulesSeed = await db
    .select()
    .from(examSubjectSchedules)
    .where(eq(examSubjectSchedules.examId, examSeed.id));
  const mathScheduleSeed = examSchedulesSeed.find((s) => s.subjectId === subjectMathA.id);
  const physicsScheduleSeed = examSchedulesSeed.find((s) => s.subjectId === subjectPhysicsA.id);
  const mathTheorySeed = mathScheduleSeed
    ? (
        await db
          .select()
          .from(examComponents)
          .where(and(eq(examComponents.scheduleId, mathScheduleSeed.id), eq(examComponents.name, "Theory")))
      )[0]
    : undefined;
  const physicsTheorySeed = physicsScheduleSeed
    ? (
        await db
          .select()
          .from(examComponents)
          .where(and(eq(examComponents.scheduleId, physicsScheduleSeed.id), eq(examComponents.name, "Theory")))
      )[0]
    : undefined;
  if (!mathScheduleSeed || !physicsScheduleSeed || !mathTheorySeed || !physicsTheorySeed) {
    throw new Error("Exam blueprint seed incomplete — run `pnpm db:seed`.");
  }

  const entryRead = await query(subjectTeacherCookie, "exam.marks.entry", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    examId: examSeed.id,
    id: mathScheduleSeed.id,
  });
  report(
    "subject_teacher opens the Mathematics marks grid (marks:read + schedule overlap)",
    entryRead.ok && Array.isArray(entryRead.data?.roster) && entryRead.data.roster.length >= 1,
    entryRead.ok ? `${entryRead.data.roster.length} students` : `code ${entryRead.code}`,
  );

  const mathSave = await mutate(subjectTeacherCookie, "exam.marks.save", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    sectionId: sectionA.id,
    subjectId: subjectMathA.id,
    examId: examSeed.id,
    scheduleId: mathScheduleSeed.id,
    componentId: mathTheorySeed.id,
    studentId: student1.id,
    marks: "72",
    isAbsent: false,
    isExempted: false,
  });
  report(
    "subject_teacher autosaves a Mathematics cell (the subject gate's positive cell)",
    mathSave.ok && mathSave.data?.marksObtained === "72.00",
    mathSave.ok ? `status ${mathSave.data?.resultStatus}` : `code ${mathSave.code}`,
  );

  // ADR-029 AMENDED — the truth table over HTTP:
  // (a) the class teacher (homeroom, marks:create, no subject rows)
  //     ENTERS the Physics paper: permission + scope decide for every
  //     non-teaching role.
  const classTeacherPhysicsSave = await mutate(teacherCookie, "exam.marks.save", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    sectionId: sectionA.id,
    subjectId: subjectPhysicsA.id,
    examId: examSeed.id,
    scheduleId: physicsScheduleSeed.id,
    componentId: physicsTheorySeed.id,
    studentId: student1.id,
    marks: "10",
    isAbsent: false,
    isExempted: false,
  });
  report(
    "class_teacher (homeroom, marks:create) enters the Physics paper — permission + scope decide (ADR-029 amended)",
    classTeacherPhysicsSave.ok && classTeacherPhysicsSave.data?.marksObtained === "10.00",
    classTeacherPhysicsSave.ok ? `entered ${classTeacherPhysicsSave.data?.marksObtained}` : `code ${classTeacherPhysicsSave.code}`,
  );

  // (b) the crossing refusal — the ONLY population the gate still
  //     constrains: a teacher whose sole grant is subject_teacher and
  //     whose subject is not this paper's. The Math-only seeded teacher
  //     answers FORBIDDEN with words written for her, not the old
  //     indistinguishable NOT_FOUND the UI dressed as "closed or moved".
  const mathOnlyCookie = await signIn("subject-teacher-math@demo-trust.test");
  const crossingSave = await mutate(mathOnlyCookie, "exam.marks.save", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    sectionId: sectionA.id,
    subjectId: subjectPhysicsA.id,
    examId: examSeed.id,
    scheduleId: physicsScheduleSeed.id,
    componentId: physicsTheorySeed.id,
    studentId: student1.id,
    marks: "10",
    isAbsent: false,
    isExempted: false,
  });
  report(
    "Math-only subject_teacher is FORBIDDEN on the Physics paper, honest wording (the gate's remaining population)",
    !crossingSave.ok &&
      crossingSave.code === "FORBIDDEN" &&
      crossingSave.message === "You are not the assigned teacher for this paper.",
    crossingSave.ok ? "AUTHORIZED — a leak" : `${crossingSave.code}: ${crossingSave.message}`,
  );

  // (c) her OWN paper resolves — the constraint is per-subject, not a
  //     blanket freeze on the role.
  const mathOnlyOwnSave = await mutate(mathOnlyCookie, "exam.marks.save", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    sectionId: sectionA.id,
    subjectId: subjectMathA.id,
    examId: examSeed.id,
    scheduleId: mathScheduleSeed.id,
    componentId: mathTheorySeed.id,
    studentId: student1.id,
    marks: "68",
    isAbsent: false,
    isExempted: false,
  });
  report(
    "Math-only subject_teacher enters her OWN paper (the constraint is per-subject)",
    mathOnlyOwnSave.ok && mathOnlyOwnSave.data?.marksObtained === "68.00",
    mathOnlyOwnSave.ok ? `entered ${mathOnlyOwnSave.data?.marksObtained}` : `code ${mathOnlyOwnSave.code}`,
  );

  // The gate pair is bound to the paper server-side: her OWN assigned pair
  // (6-A Maths) aimed at the Physics schedule must write nothing — a null
  // row, never a cross-paper write. (The demo teacher holds both subjects
  // so the GATE passes her; it is the SERVICE's pair binding that answers
  // null here — two distinct facts, both pinned.)
  const mismatchSave = await mutate(subjectTeacherCookie, "exam.marks.save", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    sectionId: sectionA.id,
    subjectId: subjectMathA.id,
    examId: examSeed.id,
    scheduleId: physicsScheduleSeed.id,
    componentId: physicsTheorySeed.id,
    studentId: student1.id,
    marks: "10",
    isAbsent: false,
    isExempted: false,
  });
  report(
    "subject_teacher's own pair aimed at another paper writes nothing (pair bound to schedule)",
    mismatchSave.ok && mismatchSave.data == null,
    !mismatchSave.ok ? `code ${mismatchSave.code}` : `data ${JSON.stringify(mismatchSave.data)}`,
  );

  const librarianEntry = await query(librarianCookie, "exam.marks.entry", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    examId: examSeed.id,
    id: mathScheduleSeed.id,
  });
  report(
    "librarian is FORBIDDEN on the marks grid (no marks:read)",
    !librarianEntry.ok && librarianEntry.code === "FORBIDDEN",
    librarianEntry.ok ? "read — a leak" : `code ${librarianEntry.code}`,
  );

  // (d) The principal — the case the owner's click found frozen: a
  //     school-scoped marks:create grant with no teaching rows anywhere
  //     enters marks under their scope.
  const principalSave = await mutate(principalCookie, "exam.marks.save", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    sectionId: sectionA.id,
    subjectId: subjectMathA.id,
    examId: examSeed.id,
    scheduleId: mathScheduleSeed.id,
    componentId: mathTheorySeed.id,
    studentId: student1.id,
    marks: "80",
    isAbsent: false,
    isExempted: false,
  });
  report(
    "principal (school-scoped marks:create, no teaching rows) enters marks — the amendment's row (ADR-029)",
    principalSave.ok && principalSave.data?.marksObtained === "80.00",
    principalSave.ok ? `entered ${principalSave.data?.marksObtained}` : `code ${principalSave.code}`,
  );

  // --- Portal credentials: ADR-097's join lifecycle over the wire --------
  //
  // The revocation experiment above left the principal's grants revoked
  // (restored only at the very end) — the portal checks need them live.
  const [principalUserForPortal] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, PRINCIPAL_EMAIL));
  await db
    .update(roleAssignments)
    .set({ revokedAt: null })
    .where(eq(roleAssignments.userId, principalUserForPortal!.id));
  await invalidateUserAuthCache(principalUserForPortal!.id);

  // Join lifecycle (ADR-097): the office sends a code (the link pends, no
  // secret) → the family joins with phone + code → signs in → revoke drops
  // the link (the session stays valid but sees nothing — link-level, not
  // credential-level) → a new code + redeemCode restores it without touching
  // the password. A forgotten password is a new code (re-sets + revokes
  // sessions). Phone numbers are per-run so re-running never collides.
  const runSuffix = String(Date.now()).slice(-5);
  const PORTAL_PHONE_1 = `98${runSuffix}001`;

  const [portalParent] = await db
    .insert(guardians)
    .values({ organizationId: organization.id, firstName: "Smoke", lastName: "Parent", phone: PORTAL_PHONE_1 })
    .returning({ id: guardians.id });
  await db.insert(studentGuardians).values({
    studentId: student1.id,
    guardianId: portalParent!.id,
    relation: "mother",
    canAccessPortal: true,
  });
  const codeArgs = {
    organizationId: organization.id,
    schoolId: schoolA.id,
    studentId: student1.id,
    guardianId: portalParent!.id,
  };

  const subjectTeacherLink = await mutate(subjectTeacherCookie, "portalAccess.ensureLink", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    studentId: student1.id,
    phone: PORTAL_PHONE_1,
  });
  report(
    "subject_teacher is FORBIDDEN on the link (no portal_access:activate)",
    !subjectTeacherLink.ok && subjectTeacherLink.code === "FORBIDDEN",
    subjectTeacherLink.ok ? "AUTHORIZED — a leak" : `code ${subjectTeacherLink.code}`,
  );

  const subjectTeacherCode = await mutate(subjectTeacherCookie, "portalAccess.issueCode", codeArgs);
  report(
    "subject_teacher is FORBIDDEN on sending a family code",
    !subjectTeacherCode.ok && subjectTeacherCode.code === "FORBIDDEN",
    subjectTeacherCode.ok ? "AUTHORIZED — a leak" : `code ${subjectTeacherCode.code}`,
  );

  const firstCode = await mutate(principalCookie, "portalAccess.issueCode", codeArgs);
  const [portalLogin] = await db.select({ id: user.id }).from(user).where(eq(user.username, PORTAL_PHONE_1));
  report(
    "principal sends the parent a code (the link pends, no secret)",
    firstCode.ok && /^\d{6}$/.test(firstCode.data?.code ?? "") && Boolean(portalLogin),
    firstCode.ok ? "code issued" : `code ${firstCode.code}`,
  );
  const portalLoginUserId = portalLogin?.id;

  const join = await joinPortal(PORTAL_PHONE_1, firstCode.data?.code ?? "", SEED_PASSWORD);
  report(
    "the family joins from home (phone + code sets the password, link switches on)",
    join.ok,
    join.ok ? "joined" : `status ${join.status}`,
  );

  const reusedCode = await joinPortal(PORTAL_PHONE_1, firstCode.data?.code ?? "", "Password999!");
  report(
    "a used code is refused",
    !reusedCode.ok && reusedCode.status === 400,
    reusedCode.ok ? "ACCEPTED — a leak" : `status ${reusedCode.status}`,
  );

  const portalSignIn = await signInUsername(PORTAL_PHONE_1, SEED_PASSWORD);
  report(
    "the family signs in by phone (no forced change — they chose it)",
    portalSignIn.ok &&
      portalSignIn.user?.username === PORTAL_PHONE_1 &&
      portalSignIn.user?.mustChangePassword === false,
    portalSignIn.ok ? "signed in, no flag" : `status ${portalSignIn.status}`,
  );

  const portalCookie = portalSignIn.cookie!;

  const subjectTeacherRevoke = await mutate(subjectTeacherCookie, "portalAccess.revokeLink", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    id: student1.id,
    userId: portalLoginUserId,
  });
  report(
    "subject_teacher is FORBIDDEN on the revoke (no portal_access:change_phone)",
    !subjectTeacherRevoke.ok && subjectTeacherRevoke.code === "FORBIDDEN",
    subjectTeacherRevoke.ok ? "AUTHORIZED — a leak" : `code ${subjectTeacherRevoke.code}`,
  );

  const revokeLink = await mutate(principalCookie, "portalAccess.revokeLink", {
    organizationId: organization.id,
    schoolId: schoolA.id,
    id: student1.id,
    userId: portalLoginUserId,
    reason: "custody test — the smoke revokes what it linked",
  });
  report(
    "principal revokes the link (flag, never delete)",
    revokeLink.ok && revokeLink.data === true,
    revokeLink.ok ? "revoked" : `code ${revokeLink.code}`,
  );

  const revokedMe = await query(portalCookie, "me.get", undefined);
  report(
    "the revoked login sees no children (ownership empty, session itself alive)",
    revokedMe.ok &&
      (revokedMe.data as any)?.portal === null &&
      (await getSessionAlive(portalCookie)),
    revokedMe.ok ? "portal null, session alive" : `code ${revokedMe.code}`,
  );

  const revokedFees = await query(portalCookie, "portalFees.summary", { studentId: student1.id });
  report(
    "the revoked login loses the family reads",
    !revokedFees.ok && revokedFees.code === "FORBIDDEN",
    revokedFees.ok ? "AUTHORIZED — a leak" : `code ${revokedFees.code}`,
  );

  const relinkCode = await mutate(principalCookie, "portalAccess.issueCode", codeArgs);
  const redeem = await mutate(portalCookie, "portalAccess.redeemCode", { code: relinkCode.data?.code ?? "" });
  report(
    "a new code re-pends the link and the signed-in family redeems it (no password touch)",
    relinkCode.ok && redeem.ok && redeem.data?.added === 1,
    redeem.ok ? `added ${redeem.data?.added}` : `code ${redeem.code}`,
  );

  const forgotCode = await mutate(principalCookie, "portalAccess.issueCode", codeArgs);
  const forgotClaim = await joinPortal(PORTAL_PHONE_1, forgotCode.data?.code ?? "", "Password456!");
  const postForgotSessionAlive = await getSessionAlive(portalCookie);
  const forgotSignIn = await signInUsername(PORTAL_PHONE_1, "Password456!");
  report(
    "a new code re-sets a forgotten password, kills live sessions, signs in anew",
    forgotClaim.ok &&
      !postForgotSessionAlive &&
      forgotSignIn.ok &&
      forgotSignIn.user?.mustChangePassword === false,
    forgotClaim.ok
      ? `forgot ok; old session ${postForgotSessionAlive ? "ALIVE — a leak" : "revoked"}; new password ${forgotSignIn.ok ? "works" : "fails"}`
      : `status ${forgotClaim.status}`,
  );

  const [linkAuditRow] = await db
    .select({ id: authzAuditLog.id })
    .from(authzAuditLog)
    .where(
      and(
        eq(authzAuditLog.organizationId, organization.id),
        eq(authzAuditLog.action, "portal_activated"),
        eq(authzAuditLog.targetUserId, portalLoginUserId!),
      ),
    );
  report(
    "the link lifecycle left its audit rows (activation)",
    Boolean(linkAuditRow),
    linkAuditRow ? "recorded" : "MISSING",
  );

  const [revokeAuditRow] = await db
    .select({ id: authzAuditLog.id })
    .from(authzAuditLog)
    .where(
      and(
        eq(authzAuditLog.organizationId, organization.id),
        eq(authzAuditLog.action, "role_revoked"),
        eq(authzAuditLog.targetUserId, portalLoginUserId!),
      ),
    );
  report(
    "the revoke left its audit row (who, which login, which student)",
    Boolean(revokeAuditRow),
    revokeAuditRow ? "recorded" : "MISSING",
  );

  // Put the seed back the way we found it, so the script stays re-runnable.
  await db
    .update(roleAssignments)
    .set({ revokedAt: null })
    .where(eq(roleAssignments.userId, principalUser.id));
  await invalidateUserAuthCache(principalUser.id);

    // -------------------------------------------------------------------------
  // HOMEWORK / ASSIGNMENTS over the wire (ADR-039): the permission matrix,
  // the subject-gate refusals, the family submit, and the answer-key
  // boundary — all through real HTTP against the seeded demo trust.
  // -------------------------------------------------------------------------
  console.log("\n── Homework (ADR-039) ──\n");

  const hwAdminCookie = await signIn(ADMIN_EMAIL);
  const hwPrincipalCookie = await signIn(PRINCIPAL_EMAIL);
  const hwSubjectTeacherCookie = await signIn(SUBJECT_TEACHER_EMAIL);

  const [subjectMath] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.schoolId, schoolA.id), eq(subjects.name, "Mathematics")));
  const [demoStudent] = await db
    .select()
    .from(students)
    .where(eq(students.admissionNumber, "DEMO-0001"));
  const [demoEnrollment] = await db
    .select()
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.studentId, demoStudent!.id),
        eq(studentEnrollments.academicYearId, currentYearA.id),
      ),
    );
  if (!subjectMath || !demoStudent || !demoEnrollment?.sectionId) {
    throw new Error("Homework smoke fixtures missing — run the seed first.");
  }
  const hwSectionId = demoEnrollment!.sectionId;
  const hwStudentId = demoStudent!.id;

  const dueIn = (hours: number) =>
    new Date(Date.now() + hours * 3600_000).toISOString();

  // The configuration surface rides school_settings (admin edits, a
  // librarian without the permission is refused).
  const settingsGet = await query(hwAdminCookie, "homework.settings.get", {
    organizationId: organization.id,
    schoolId: schoolA.id,
  });
  report(
    "homework.settings.get (org_admin)",
    settingsGet.ok && typeof settingsGet.data?.maxFilesPerSubmission === "number",
    settingsGet.ok ? "effective settings returned" : settingsGet.code,
  );
  const hwLibrarianCookie = await signIn(LIBRARIAN_EMAIL);
  const settingsForbidden = await query(hwLibrarianCookie, "homework.settings.get", {
    organizationId: organization.id,
    schoolId: schoolA.id,
  });
  report(
    "homework.settings.get (librarian) is FORBIDDEN",
    !settingsForbidden.ok && settingsForbidden.code === "FORBIDDEN",
    settingsForbidden.code ?? "unexpected success",
  );

  // The principal holds homework:read/grade/comment but NOT create —
  // authoring homework is the teaching staff's act in the defaults.
  const principalCreate = await mutate(hwPrincipalCookie, "homework.create", {
    organizationId: organization.id,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
    academicYearId: currentYearA.id,
    title: "SMOKE principal must not author",
    submissionTypes: ["text"],
    gradingMode: "none",
    dueAt: dueIn(48),
  });
  report(
    "homework.create (principal) is FORBIDDEN",
    !principalCreate.ok && principalCreate.code === "FORBIDDEN",
    principalCreate.code ?? "unexpected success",
  );

  // The subject teacher authors for her OWN (section, subject) — the gate
  // pair — and publishes; the audience resolves into student assignments.
  const teacherCreate = await mutate(hwSubjectTeacherCookie, "homework.create", {
    organizationId: organization.id,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
    academicYearId: currentYearA.id,
    title: "SMOKE math worksheet",
    submissionTypes: ["text"],
    gradingMode: "marks",
    maxMarks: "10",
    dueAt: dueIn(48),
  });
  report(
    "homework.create (subject_teacher, own pair)",
    teacherCreate.ok && teacherCreate.data?.status === "draft",
    teacherCreate.ok ? teacherCreate.data?.id : teacherCreate.message,
  );
  const teacherAssignmentId = teacherCreate.data?.id as string | undefined;

  // The same teacher pointing at a section she is not staffed for: the scope
  // refusal, not a validation error.
  const [otherSection] = await db
    .select({ id: sections.id })
    .from(sections)
    .where(
      and(
        eq(sections.schoolId, schoolA.id),
        ne(sections.id, hwSectionId),
      ),
    )
    .limit(1);
  if (otherSection) {
    const foreignSectionCreate = await mutate(hwSubjectTeacherCookie, "homework.create", {
      organizationId: organization.id,
      sectionId: otherSection.id,
      subjectId: subjectMath.id,
      academicYearId: currentYearA.id,
      title: "SMOKE must not reach other sections",
      submissionTypes: ["text"],
      gradingMode: "none",
      dueAt: dueIn(48),
    });
    report(
      "homework.create (subject_teacher, other section) is FORBIDDEN",
      !foreignSectionCreate.ok && foreignSectionCreate.code === "FORBIDDEN",
      foreignSectionCreate.code ?? "unexpected success",
    );
  }

  const teacherPublish = await mutate(hwSubjectTeacherCookie, "homework.publish", {
    organizationId: organization.id,
    id: teacherAssignmentId,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
  });
  report(
    "homework.publish (subject_teacher) resolves the audience",
    teacherPublish.ok && teacherPublish.data?.status === "published",
    teacherPublish.ok ? "published" : teacherPublish.message,
  );

  const studentsList = await query(hwSubjectTeacherCookie, "homework.students.list", {
    organizationId: organization.id,
    id: teacherAssignmentId,
  });
  report(
    "homework.students.list shows the resolved rows",
    studentsList.ok && Array.isArray(studentsList.data) && studentsList.data.length >= 1,
    studentsList.ok ? `${studentsList.data?.length} row(s)` : studentsList.code,
  );

  // The admin builds a QUESTION-SET assignment for the demo student's class.
  const quizCreate = await mutate(hwAdminCookie, "homework.create", {
    organizationId: organization.id,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
    academicYearId: currentYearA.id,
    title: "SMOKE quiz",
    submissionTypes: ["questions"],
    gradingMode: "none",
    dueAt: dueIn(72),
  });
  const quizId = quizCreate.data?.id as string | undefined;
  const questionsSet = await mutate(hwAdminCookie, "homework.questions.set", {
    organizationId: organization.id,
    id: quizId,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
    questions: [
      {
        position: 1,
        questionType: "mcq_single",
        body: "SMOKE: 2+2 = ?",
        options: [
          { optionText: "4", isCorrect: true, sortOrder: 0 },
          { optionText: "5", isCorrect: false, sortOrder: 1 },
        ],
        marks: "2",
      },
      {
        position: 2,
        questionType: "short_answer",
        body: "SMOKE: name one triangle type.",
        marks: "3",
      },
    ],
  });
  report(
    "homework.questions.set (org_admin)",
    questionsSet.ok && Array.isArray(questionsSet.data) && questionsSet.data.length === 2,
    questionsSet.ok ? "snapshot written" : questionsSet.message,
  );
  const quizPublish = await mutate(hwAdminCookie, "homework.publish", {
    organizationId: organization.id,
    id: quizId,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
  });
  report(
    "homework.publish (quiz)",
    quizPublish.ok && quizPublish.data?.status === "published",
    quizPublish.ok ? "published" : quizPublish.message,
  );

  // THE FAMILY DOOR, over HTTP: the seeded family login (must_change_password
  // set — the flag is a UI gate, never a tRPC one).
  const { cookie: familyCookie } = await signInUsername("9800000001", SEED_PASSWORD);
  if (!familyCookie) throw new Error("Family sign-in failed — has the seed armed the demo phone?");
  const familyList = await query(familyCookie, "portalHomework.list", {
    studentId: hwStudentId,
  });
  report(
    "portalHomework.list (family login)",
    familyList.ok && Array.isArray(familyList.data) && familyList.data.length >= 2,
    familyList.ok ? `${familyList.data?.length} item(s)` : familyList.code,
  );

  // The family MUST NOT be able to address another child's homework: an
  // invented studentAssignmentId answers NOT_FOUND.
  const familyForeign = await query(familyCookie, "portalHomework.get", {
    studentAssignmentId: "00000000-0000-4000-8000-000000000000",
  });
  report(
    "portalHomework.get (foreign id) is empty",
    familyForeign.ok && familyForeign.data === null,
    familyForeign.ok ? "null" : familyForeign.code,
  );

  // Attempt lifecycle over the wire + THE ANSWER-KEY BOUNDARY at the
  // transport layer: the in-flight view must not carry the key.
  const familyQuizItem = (familyList.data as any[]).find(
    (item) => item.assignmentId === quizId,
  );
  const attemptStart = await mutate(familyCookie, "portalHomework.attempts.start", {
    studentAssignmentId: familyQuizItem?.studentAssignmentId,
  });
  report(
    "portalHomework.attempts.start (family)",
    attemptStart.ok && typeof attemptStart.data?.attemptNo === "number",
    attemptStart.ok ? `attempt ${attemptStart.data?.attemptNo}` : attemptStart.message,
  );
  const attemptView = await query(
    familyCookie,
    "portalHomework.attempts.get",
    { attemptId: attemptStart.data?.attemptId },
  );
  const attemptJson = JSON.stringify(attemptView.data ?? {});
  report(
    "the attempt view carries NO answer key over the wire",
    attemptView.ok &&
      !attemptJson.includes("isCorrect") &&
      !attemptJson.includes("correctAnswer") &&
      !attemptJson.includes("explanation"),
    attemptView.ok ? "key absent" : attemptView.code,
  );
  const quizQuestionIds = ((questionsSet.data ?? []) as any[]).map((q) => q.id);
  const saveMcq = await mutate(familyCookie, "portalHomework.attempts.saveAnswer", {
    attemptId: attemptStart.data?.attemptId,
    assignmentQuestionId: quizQuestionIds[0],
    answer: { option_ids: [1] },
  });
  const saveShort = await mutate(familyCookie, "portalHomework.attempts.saveAnswer", {
    attemptId: attemptStart.data?.attemptId,
    assignmentQuestionId: quizQuestionIds[1],
    answer: { text: "right-angled" },
  });
  report(
    "portalHomework.attempts.saveAnswer (family)",
    saveMcq.ok && saveShort.ok,
    saveMcq.ok ? "both saved" : saveMcq.message ?? saveShort.message,
  );
  const attemptSubmit = await mutate(familyCookie, "portalHomework.attempts.submit", {
    attemptId: attemptStart.data?.attemptId,
  });
  report(
    "portalHomework.attempts.submit auto-grades the MCQ and flags the rest",
    attemptSubmit.ok && attemptSubmit.data?.needsManualReview === true,
    attemptSubmit.ok
      ? `total ${attemptSubmit.data?.totalScore} / needsManualReview`
      : attemptSubmit.message,
  );
  const resultView = await query(
    familyCookie,
    "portalHomework.attempts.result",
    { attemptId: attemptStart.data?.attemptId },
  );
  report(
    "the result reveals the score but withholds the key (after_close policy)",
    resultView.ok &&
      resultView.data?.scoreVisible === true &&
      resultView.data?.answersVisible === false &&
      !JSON.stringify(resultView.data).includes("correctOptionIds"),
    resultView.ok ? "policy honoured" : resultView.code,
  );

  // The teacher's manual pass finalizes the attempt over the wire.
  const staffAttempts = await query(hwAdminCookie, "homework.students.attempts.list", {
    organizationId: organization.id,
    id: familyQuizItem?.studentAssignmentId,
  });
  const manualAnswer = staffAttempts.data?.[0]?.answers?.find(
    (a: any) => a.needsManualReview,
  );
  const gradeAnswer = await mutate(
    hwAdminCookie,
    "homework.students.attempts.gradeAnswer",
    {
      organizationId: organization.id,
      id: attemptStart.data?.attemptId,
      sectionId: hwSectionId,
      subjectId: subjectMath.id,
      answerId: manualAnswer?.id,
      marksAwarded: "2.5",
      feedback: "Good.",
    },
  );
  report(
    "homework.students.attempts.gradeAnswer finalizes the attempt",
    gradeAnswer.ok && gradeAnswer.data?.fullyGraded === true,
    gradeAnswer.ok ? `total ${gradeAnswer.data?.totalScore}` : gradeAnswer.message,
  );

  // The free-form family submit on the teacher's assignment, then the grade.
  const familyMathItem = (familyList.data as any[]).find(
    (item) => item.assignmentId === teacherAssignmentId,
  );
  const familySubmit = await mutate(familyCookie, "portalHomework.submit", {
    studentAssignmentId: familyMathItem?.studentAssignmentId,
    bodyText: "SMOKE: my homework, submitted over HTTP.",
  });
  report(
    "portalHomework.submit (family login)",
    familySubmit.ok && familySubmit.data?.versionNo === 1,
    familySubmit.ok ? `version ${familySubmit.data?.versionNo}` : familySubmit.message,
  );

  // The teacher grades the submission over the wire — within the maximum.
  const teacherEvaluate = await mutate(
    hwSubjectTeacherCookie,
    "homework.students.evaluate",
    {
      organizationId: organization.id,
      id: familyMathItem?.studentAssignmentId,
      sectionId: hwSectionId,
      subjectId: subjectMath.id,
      outcome: "reviewed",
      marks: "8",
      feedback: "SMOKE feedback",
    },
  );
  report(
    "homework.students.evaluate (subject_teacher)",
    teacherEvaluate.ok && teacherEvaluate.data?.status === "reviewed",
    teacherEvaluate.ok ? "reviewed" : teacherEvaluate.message,
  );

  // An over-maximum score is refused in words, not a 500.
  const overMax = await mutate(hwSubjectTeacherCookie, "homework.students.evaluate", {
    organizationId: organization.id,
    id: familyMathItem?.studentAssignmentId,
    sectionId: hwSectionId,
    subjectId: subjectMath.id,
    outcome: "reviewed",
    marks: "11",
  });
  report(
    "an over-maximum grade is BAD_REQUEST, never a 500",
    !overMax.ok && overMax.code === "BAD_REQUEST",
    overMax.code ?? "unexpected success",
  );

console.log(
    `\n${failures === 0 ? "All" : `${checks - failures}/${checks}`} checks passed${
      failures ? ` — ${failures} FAILED` : ""
    }.\n`,
  );

  getRedis().disconnect();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
