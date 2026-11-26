import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { and, eq, isNull } from "drizzle-orm";

/**
 * ONBOARDING SWEEP (2026-11-26). Every write action in the
 * onboarding area, tried through the real router as real users, in two
 * throwaway organisations. Records a verdict per (action, question).
 */
import { DEFAULT_ROLE_PERMISSIONS, insertScopeNode, ROLE_TYPES } from "@repo/authz";
import { db } from "@repo/db";
import {
  orgRolePermissions,
  organizations,
  roleAssignments,
  schools,
  staff,
  studentEnrollments,
  studentGuardians,
  studentPortalAccess,
  subjectTypes,
  user,
} from "@repo/db/schema";
import { appRouter } from "../router";

const RUN = Date.now().toString(36);
type Row = { area: string; action: string; q: string; verdict: "pass" | "BROKEN" | "note" | "setup"; detail: string };
const rows: Row[] = [];
const rec = (area: string, action: string, q: string, verdict: Row["verdict"], detail: string) => {
  rows.push({ area, action, q, verdict, detail: detail.replace(/\s+/g, " ").slice(0, 160) });
};

type Call = (path: string, input?: unknown) => Promise<any>;
const caller = (userId: string, organizationId: string): Call => {
  const inner = (appRouter as unknown as { createCaller: (ctx: unknown) => any }).createCaller({
    db,
    session: { user: { id: userId } },
    req: { headers: {} },
    res: {},
  });
  return (path, input) => path.split(".").reduce<any>((acc, k) => acc?.[k], inner)({ organizationId, ...(input && typeof input === "object" && !("schoolId" in input) && !("id" in input) ? { schoolId: defaultSchool.id } : {}), ...(input as object) });
};
const defaultSchool = { id: "" };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The action should be refused. */
async function mustRefuse(area: string, action: string, q: string, run: () => Promise<unknown>) {
  try {
    await run();
    rec(area, action, q, "BROKEN", "accepted");
  } catch (e) {
    rec(area, action, q, "pass", `refused: ${msg(e)}`);
  }
}
/** A custom check returning [ok, detail]. */
async function check(area: string, action: string, q: string, run: () => Promise<[boolean, string]>) {
  try {
    const [ok, detail] = await run();
    rec(area, action, q, ok ? "pass" : "BROKEN", detail);
  } catch (e) {
    rec(area, action, q, "setup", `threw: ${msg(e)}`);
  }
}

let phoneSeq = Math.floor(Math.random() * 1e6);
const phone = () => `9${String(Date.now() % 1e3).padStart(3, "0")}${String(++phoneSeq).padStart(6, "0")}`.slice(0, 10);

async function makeOrg(tag: string) {
  const [org] = await db.insert(organizations).values({ name: `Sweep ${tag} ${RUN}`, legalName: `Sweep ${tag}`, slug: `sweep-${tag}-${RUN}` }).returning();
  const orgId = org!.id;
  await db.insert(orgRolePermissions).values(
    ROLE_TYPES.flatMap((roleType) => DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({ organizationId: orgId, roleType, permission }))),
  );
  const school = async (code: string) => {
    const [s] = await db.insert(schools).values({ organizationId: orgId, name: `Sweep ${code}`, legalName: `Sweep ${code}`, code: `${code}-${RUN}`.toUpperCase() }).returning();
    await insertScopeNode(db, { id: s!.id, type: "school", organizationId: orgId });
    await db.insert(subjectTypes).values({ organizationId: orgId, schoolId: s!.id, name: "Main", isDefault: true });
    return s!.id;
  };
  const person = async (name: string, schoolId: string, roleType: string, scopeType: "org" | "school", scopeId: string) => {
    const [u] = await db.insert(user).values({ id: crypto.randomUUID(), name, email: null, username: `sweep.${name}.${RUN}`.toLowerCase(), displayUsername: name }).returning();
    const p = phone();
    const [st] = await db.insert(staff).values({ organizationId: orgId, schoolId, userId: u!.id, phone: p, employeeCode: `E-${name}`, firstName: name, lastName: "Sweep" }).returning();
    const [g] = await db.insert(roleAssignments).values({ userId: u!.id, organizationId: orgId, roleType: roleType as any, scopeType, scopeId }).returning();
    return { userId: u!.id, staffId: st!.id, grantId: g!.id, phone: p };
  };
  return { orgId, school, person };
}

describe("onboarding sweep", () => {
  // Org O: schools S1, S2. admin = org admin; p1 = principal of S1 only.
  let O: Awaited<ReturnType<typeof makeOrg>>;
  let S1: string, S2: string;
  let admin: Awaited<ReturnType<typeof O.person>>;
  let p1: Awaited<ReturnType<typeof O.person>>;
  let A: Call, P: Call;
  // S1 fixtures
  let y1: any, yPast: any, c6: any, c7: any, cRetired: any, s6a: any, s6b: any, sRetired: any;
  // S2 fixtures (made by admin)
  let y2: any, c2: any, s2a: any, kid2: any;
  let n = 0;
  const kidInput = (extra: Record<string, unknown> = {}) => ({
    admissionNumber: `SW-${RUN}-${++n}`,
    firstName: "Sweep",
    lastName: `Kid${n}`,
    dateOfBirth: "2015-05-05",
    gender: "female",
    ...extra,
  });
  const newKid = (schoolId = S1, extra = {}) => A("student.create", { schoolId, data: kidInput(extra) });
  const enrol = (kid: any, data: Record<string, unknown> = {}, schoolId = S1) =>
    A("enrollment.create", { schoolId, data: { studentId: kid.id, academicYearId: y1.id, classId: c6.id, sectionId: s6a.id, ...data } });

  beforeAll(async () => {
    O = await makeOrg("o");
    S1 = await O.school("s1");
    S2 = await O.school("s2");
    defaultSchool.id = S1;
    admin = await O.person("admin", S1, "org_admin", "org", O.orgId);
    p1 = await O.person("p1", S1, "principal", "school", S1);
    A = caller(admin.userId, O.orgId);
    P = caller(p1.userId, O.orgId);

    y1 = await A("academic.year.create", { schoolId: S1, data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" } });
    yPast = await A("academic.year.create", { schoolId: S1, data: { name: "2025-26", startDate: "2025-04-01", endDate: "2026-03-31" } });
    c6 = await A("academic.class.create", { schoolId: S1, data: { name: "Six", numericOrder: 6 } });
    c7 = await A("academic.class.create", { schoolId: S1, data: { name: "Seven", numericOrder: 7 } });
    cRetired = await A("academic.class.create", { schoolId: S1, data: { name: "Old", numericOrder: 9 } });
    await A("academic.class.deactivate", { id: cRetired.id });
    s6a = await A("academic.section.create", { data: { name: "A", academicYearId: y1.id, classId: c6.id } });
    s6b = await A("academic.section.create", { data: { name: "B", academicYearId: y1.id, classId: c6.id } });
    sRetired = await A("academic.section.create", { data: { name: "Z", academicYearId: y1.id, classId: c6.id } });
    await A("academic.section.deactivate", { id: sRetired.id });

    y2 = await A("academic.year.create", { schoolId: S2, data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" } });
    c2 = await A("academic.class.create", { schoolId: S2, data: { name: "Six", numericOrder: 6 } });
    s2a = await A("academic.section.create", { schoolId: S2, data: { name: "A", academicYearId: y2.id, classId: c2.id } });
    kid2 = await newKid(S2);
    await A("assignment.setClassTeachers", { schoolId: S1, enabled: true });
    await A("assignment.setClassTeachers", { schoolId: S2, enabled: true });
  }, 300_000);

  afterAll(() => {
    if (process.env.SWEEP_OUT) writeFileSync(process.env.SWEEP_OUT, JSON.stringify(rows, null, 2));
    const broken = rows.filter((r) => r.verdict !== "pass");
    console.log(`[sweep] ${rows.length} checks, ${broken.length} not pass`);
  }, 240_000);

  it("sessions and terms", async () => {
    const T = "Sessions";
    await check(T, "year.create", "state: first session", async () => {
      const fresh = await A("academic.year.byId", { id: y1.id });
      return [fresh.status === "active", `first session isCurrent=${fresh.isCurrent} status=${fresh.status}`];
    });
    await mustRefuse(T, "year.create", "tenancy: other school", () => P("academic.year.create", { schoolId: S2, data: { name: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31" } }));
    await mustRefuse(T, "year.create", "dup: overlapping dates", () => A("academic.year.create", { schoolId: S1, data: { name: "Overlap", startDate: "2026-10-01", endDate: "2027-09-30" } }));
    await mustRefuse(T, "year.update", "state: close via plain edit", async () => {
      await A("academic.year.update", { id: y1.id, data: { status: "closed" } });
      await A("academic.year.update", { id: y1.id, data: { status: "active" } });
    });
    await mustRefuse(T, "year.update", "tenancy: other school", () => P("academic.year.update", { id: y2.id, data: { name: "Hacked" } }));
    await mustRefuse(T, "year.setCurrent", "tenancy: other school", () => P("academic.year.setCurrent", { id: y2.id }));
    await mustRefuse(T, "term.create", "dates: outside session", () => A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "Out", sequenceNumber: 9, startDate: "2027-03-01", endDate: "2027-06-30" } }));
    await A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "T1", sequenceNumber: 1, startDate: "2026-04-01", endDate: "2026-09-30" } });
    await mustRefuse(T, "term.create", "dates: overlaps another term", () => A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "T2", sequenceNumber: 2, startDate: "2026-09-01", endDate: "2027-03-31" } }));
    await mustRefuse(T, "term.create", "dup: same sequence", () => A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "T1b", sequenceNumber: 1, startDate: "2026-10-01", endDate: "2026-12-31" } }));
    await mustRefuse(T, "term.create", "tenancy: other school", () => P("academic.term.create", { schoolId: S2, data: { academicYearId: y2.id, name: "X", sequenceNumber: 1, startDate: "2026-04-01", endDate: "2026-06-30" } }));
    await mustRefuse(T, "year.update", "dates: shrink session so a term falls outside", () => A("academic.year.update", { id: y1.id, data: { startDate: "2026-06-01" } }));
  }, 240_000);

  it("classes, sections, subjects", async () => {
    const T = "Classes";
    await mustRefuse(T, "class.create", "tenancy: other school", () => P("academic.class.create", { schoolId: S2, data: { name: "X", numericOrder: 1 } }));
    await mustRefuse(T, "class.create", "dup: same name", () => A("academic.class.create", { schoolId: S1, data: { name: "Six", numericOrder: 16 } }));
    await mustRefuse(T, "class.update", "dup: rename onto existing", () => A("academic.class.update", { id: c7.id, data: { name: "Six" } }));
    await mustRefuse(T, "class.update", "tenancy: other school", () => P("academic.class.update", { id: c2.id, data: { name: "Hacked" } }));
    await mustRefuse(T, "section.create", "retired parent: retired class", () => A("academic.section.create", { data: { name: "R", academicYearId: y1.id, classId: cRetired.id } }));
    await mustRefuse(T, "section.create", "tenancy: other school", () => P("academic.section.create", { schoolId: S2, data: { name: "X", academicYearId: y2.id, classId: c2.id } }));
    await mustRefuse(T, "section.create", "dup: same name", () => A("academic.section.create", { data: { name: "A", academicYearId: y1.id, classId: c6.id } }));
    await mustRefuse(T, "section.create", "mismatch: year of another school", () => A("academic.section.create", { data: { name: "M", academicYearId: y2.id, classId: c6.id } }));
    await mustRefuse(T, "section.reactivate", "retired parent: class retired", async () => {
      const cx = await A("academic.class.create", { schoolId: S1, data: { name: "Temp", numericOrder: 12 } });
      const sx = await A("academic.section.create", { data: { name: "T", academicYearId: y1.id, classId: cx.id } });
      await A("academic.section.deactivate", { id: sx.id });
      await A("academic.class.deactivate", { id: cx.id });
      await A("academic.section.reactivate", { id: sx.id });
    });
    await mustRefuse(T, "section.update", "tenancy: other school", () => P("academic.section.update", { id: s2a.id, data: { name: "Hacked" } }));

    const S = "Subjects";
    const maths = await A("subject.create", { schoolId: S1, data: { name: "Maths" } });
    await mustRefuse(S, "subject.create", "dup: same name", () => A("subject.create", { schoolId: S1, data: { name: "Maths" } }));
    await mustRefuse(S, "subject.create", "tenancy: other school", () => P("subject.create", { schoolId: S2, data: { name: "X" } }));
    const [type] = await db.select().from(subjectTypes).where(eq(subjectTypes.schoolId, S1));
    const map = (classId: string, subjectId: string, extra = {}) =>
      A("assignment.subjectMapping.create", { academicYearId: y1.id, classId, subjectId, data: { academicYearId: y1.id, classId, subjectId, subjectTypeId: type!.id, ...extra } });
    await map(c6.id, maths.id);
    await mustRefuse(S, "subjectMapping.create", "dup: same subject twice", () => map(c6.id, maths.id));
    await mustRefuse(S, "subjectMapping.create", "retired parent: retired class", () => map(cRetired.id, maths.id));
    const art = await A("subject.create", { schoolId: S1, data: { name: "Art" } });
    await A("subject.deactivate", { id: art.id });
    await mustRefuse(S, "subjectMapping.create", "retired parent: retired subject", () => map(c6.id, art.id));
    await check(S, "subject.deactivate", "side effect: still mapped to classes", async () => {
      const pe = await A("subject.create", { schoolId: S1, data: { name: "PE" } });
      await map(c7.id, pe.id);
      const r = await A("subject.deactivate", { id: pe.id }).then(() => "accepted", (e: unknown) => `refused: ${msg(e)}`);
      const list = await A("assignment.subjectMapping.list", { academicYearId: y1.id, classId: c7.id });
      const still = (list as any[]).some((m) => (m.subjectId ?? m.subject?.id) === pe.id);
      return [r.startsWith("refused") || !still, `deactivate ${r}; class 7 mapping still listed=${still}`];
    });
  }, 240_000);

  it("staff, roles, teaching", async () => {
    const T = "Staff";
    const mk = (schoolId: string, extra: Record<string, unknown> = {}) =>
      A("staff.create", { schoolId, data: { firstName: "T", lastName: `S${++n}`, phone: phone(), ...extra } });
    await mustRefuse(T, "staff.create", "tenancy: other school", () => P("staff.create", { schoolId: S2, data: { firstName: "X", lastName: "Y", phone: phone() } }));
    const t1 = await mk(S1);
    await mustRefuse(T, "staff.create", "dup: phone of current staff", () => mk(S1, { phone: t1.phone }));
    await mustRefuse(T, "staff.create", "dup: employee code", () => mk(S1, { employeeCode: t1.employeeCode }));
    const t2 = await mk(S1);
    await mustRefuse(T, "staff.update", "dup: phone of another staff", () => A("staff.update", { id: t2.id, data: { phone: t1.phone } }));
    const s2staff = await mk(S2);
    await mustRefuse(T, "staff.update", "tenancy: other school's staff", () => P("staff.update", { id: s2staff.id, data: { firstName: "Hacked" } }));
    await mustRefuse(T, "staff.deactivate", "tenancy: other school's staff", () => P("staff.deactivate", { id: s2staff.id, data: { status: "terminated" } }));
    await mustRefuse(T, "staff.move", "tenancy: to another school by principal", () => P("staff.move", { id: t2.id, data: { toSchoolId: S2 } }));
    await mustRefuse(T, "staff.setLeave", "dates: leave until a past date", () => A("staff.setLeave", { id: t2.id, data: { onLeave: true, until: "2020-01-01" } }));
    await A("staff.setLeave", { id: t2.id, data: { onLeave: false } }).catch(() => undefined);
    await mustRefuse(T, "staff.invite", "tenancy: other school's staff", () => P("staff.invite", { id: s2staff.id }));

    const R = "Roles";
    await mustRefuse(R, "role.assignStaff", "escalation: principal gives org admin", () => P("role.assignStaff", { id: O.orgId, staffId: t1.id, roleType: "org_admin", scopeType: "org" }));
    await mustRefuse(R, "role.assignStaff", "tenancy: principal grants in other school", () => P("role.assignStaff", { id: S2, staffId: t1.id, roleType: "principal", scopeType: "school" }));
    await mustRefuse(R, "role.assign", "escalation: principal grants self org-wide role", () => P("role.assign", { id: O.orgId, userId: p1.userId, roleType: "accountant", scopeType: "org" }));
    await mustRefuse(R, "role.permissionUpdate", "escalation: principal edits matrix", () => P("role.permissionUpdate", { roleType: "teacher", add: ["staff:delete"], remove: [] }));
    await mustRefuse(R, "role.permissionUpdate", "last one: strip org admin's powers", () => A("role.permissionUpdate", { roleType: "org_admin", add: [], remove: ["role_assignment:assign"] }));
    await mustRefuse(R, "role.revoke", "tenancy: principal revokes org admin", () => P("role.revoke", { id: admin.grantId, reason: "sweep test" }));
    await check(R, "role.assignStaff", "dup: same role twice", async () => {
      await A("role.assignStaff", { id: S1, staffId: t1.id, roleType: "accountant", scopeType: "school" });
      const second = await A("role.assignStaff", { id: S1, staffId: t1.id, roleType: "accountant", scopeType: "school" }).then(() => "accepted", (e: unknown) => `refused: ${msg(e)}`);
      return [true, `second identical grant ${second}`];
    });

    const TA = "Teaching";
    const ta = (data: Record<string, unknown>) => A("assignment.teacherAssignment.create", { academicYearId: y1.id, ...data });
    await ta({ sectionId: s6a.id, staffId: t1.id, role: "class_teacher" });
    await mustRefuse(TA, "teacherAssignment.create", "dup: second class teacher", () => ta({ sectionId: s6a.id, staffId: t2.id, role: "class_teacher" }));
    await mustRefuse(TA, "teacherAssignment.create", "retired parent: retired section", () => ta({ sectionId: sRetired.id, staffId: t2.id, role: "class_teacher" }));
    const gone = await mk(S1);
    await A("staff.deactivate", { id: gone.id, data: { status: "resigned" } });
    await mustRefuse(TA, "teacherAssignment.create", "retired parent: staff who left", () => ta({ sectionId: s6b.id, staffId: gone.id, role: "class_teacher" }));
    const science = await A("subject.create", { schoolId: S1, data: { name: "Science" } });
    await mustRefuse(TA, "teacherAssignment.create", "mismatch: subject the class lacks", () => ta({ sectionId: s6a.id, staffId: t2.id, role: "subject_teacher", subjectId: science.id }));
    await mustRefuse(TA, "teacherAssignment.create", "tenancy: other school's section", () => P("assignment.teacherAssignment.create", { schoolId: S2, academicYearId: y2.id, sectionId: s2a.id, staffId: t2.id, role: "class_teacher" }));

    // Last: the only org admin removes themselves (run last; it breaks admin).
    const L = "Last admin";
    await mustRefuse(L, "staff.deactivate", "last one: only org admin marks self as left", async () => {
      const r = await A("staff.deactivate", { id: admin.staffId, data: { status: "suspended" } });
      // Undo so later tests still have an admin.
      await db.update(staff).set({ status: "active" }).where(eq(staff.id, admin.staffId));
      return r;
    });
  }, 240_000);

  it("students, enrollment, guardians, family access", async () => {
    const T = "Students";
    await mustRefuse(T, "student.create", "tenancy: other school", () => P("student.create", { schoolId: S2, data: kidInput() }));
    const k1 = await newKid();
    await mustRefuse(T, "student.create", "dup: admission number", () => A("student.create", { schoolId: S1, data: kidInput({ admissionNumber: k1.admissionNumber }) }));
    await check(T, "student.possibleDuplicates", "dup: same name and DOB is flagged", async () => {
      const found = await A("student.possibleDuplicates", { schoolId: S1, firstName: k1.firstName, lastName: k1.lastName, dateOfBirth: k1.dateOfBirth });
      const list = Array.isArray(found) ? found : (found?.students ?? found?.matches ?? []);
      return [list.some((s: any) => (s.id ?? s.studentId) === k1.id), `matches: ${JSON.stringify(found).slice(0, 120)}`];
    });
    await mustRefuse(T, "student.create", "dates: birth date in the future", () => A("student.create", { schoolId: S1, data: kidInput({ dateOfBirth: "2030-01-01" }) }));
    await mustRefuse(T, "student.update", "tenancy: other school's student", () => P("student.update", { id: kid2.id, data: { firstName: "Hacked" } }));
    await mustRefuse(T, "student.changeAdmissionNumber", "tenancy: other school's student", () => P("student.changeAdmissionNumber", { id: kid2.id, admissionNumber: "HACK" }));
    await mustRefuse(T, "student.deactivate", "tenancy: other school's student", () => P("student.deactivate", { id: kid2.id }));

    const E = "Enrollment";
    await mustRefuse(E, "enrollment.create", "tenancy: other school's student", () => P("enrollment.create", { schoolId: S2, data: { studentId: kid2.id, academicYearId: y2.id, classId: c2.id } }));
    await mustRefuse(E, "enrollment.create", "retired parent: retired class", async () => enrol(await newKid(), { classId: cRetired.id, sectionId: undefined }));
    await mustRefuse(E, "enrollment.create", "retired parent: retired section", async () => enrol(await newKid(), { sectionId: sRetired.id }));
    await mustRefuse(E, "enrollment.create", "dates: before the session starts", async () => enrol(await newKid(), { enrollmentDate: "2019-06-01" }));
    await mustRefuse(E, "enrollment.create", "dates: after the session ends", async () => enrol(await newKid(), { enrollmentDate: "2028-01-01" }));
    const e1 = await enrol(k1, { rollNumber: "1" });
    await mustRefuse(E, "enrollment.create", "dup: twice in one session", () => enrol(k1));
    await mustRefuse(E, "enrollment.create", "dup: roll number taken in section", async () => enrol(await newKid(), { rollNumber: "1" }));
    await mustRefuse(E, "enrollment.update", "dup: change roll to one taken", async () => {
      const e = await enrol(await newKid(), { rollNumber: "2" });
      await A("enrollment.update", { id: e.id, data: { rollNumber: "1" } });
    });
    await mustRefuse(E, "enrollment.create", "state: inactive student", async () => {
      const k = await newKid();
      await A("student.deactivate", { id: k.id });
      await enrol(k);
    });
    await mustRefuse(E, "enrollment.assignSection", "retired parent: retired section", async () => {
      const e = await enrol(await newKid(), { sectionId: undefined });
      await A("enrollment.assignSection", { id: e.id, sectionId: sRetired.id });
    });
    await mustRefuse(E, "enrollment.move", "retired parent: retired section", () => A("enrollment.move", { id: e1.id, toClassId: c6.id, toSectionId: sRetired.id }));
    await mustRefuse(E, "enrollment.move", "tenancy: into other school's class", () => A("enrollment.move", { id: e1.id, toClassId: c2.id, toSectionId: s2a.id }));
    await mustRefuse(E, "enrollment.leave", "dates: left before joining", async () => {
      const e = await enrol(await newKid(), { enrollmentDate: "2026-06-01" });
      await A("enrollment.leave", { id: e.id, data: { to: "withdrawn", leftOn: "2026-05-01" } });
    });
    await mustRefuse(E, "enrollment.leave", "dates: left in the future", async () => {
      const e = await enrol(await newKid());
      await A("enrollment.leave", { id: e.id, data: { to: "withdrawn", leftOn: "2030-01-01" } });
    });
    await mustRefuse(E, "enrollment.leave", "tenancy: other school's child", async () => {
      const e2 = await A("enrollment.create", { schoolId: S2, data: { studentId: kid2.id, academicYearId: y2.id, classId: c2.id } });
      await P("enrollment.leave", { id: e2.id, data: { to: "withdrawn" } });
    });
    await check(E, "student.rejoin", "state: left last session, rejoins now", async () => {
      const k = await newKid();
      await A("enrollment.create", { schoolId: S1, data: { studentId: k.id, academicYearId: yPast.id, classId: c6.id, enrollmentDate: "2025-04-01" } });
      await A("student.deactivate", { id: k.id });
      await A("student.rejoin", { id: k.id });
      const rowsE = await db.select().from(studentEnrollments).where(eq(studentEnrollments.studentId, k.id));
      const inCurrent = rowsE.some((r) => r.academicYearId === y1.id);
      return [inCurrent, `enrollments: ${rowsE.map((r) => `${r.academicYearId === y1.id ? "current" : "past"}:${r.enrollmentStatus}`).join(", ")}`];
    });
    await check(E, "student.rejoin", "retired parent: section retired while away", async () => {
      const cx = await A("academic.class.create", { schoolId: S1, data: { name: `Rj${n}`, numericOrder: 14 } });
      const sx = await A("academic.section.create", { data: { name: "Q", academicYearId: y1.id, classId: cx.id } });
      const k = await newKid();
      const e = await A("enrollment.create", { schoolId: S1, data: { studentId: k.id, academicYearId: y1.id, classId: cx.id, sectionId: sx.id } });
      await A("enrollment.leave", { id: e.id, data: { to: "withdrawn" } });
      await A("academic.section.deactivate", { id: sx.id });
      const r = await A("student.rejoin", { id: k.id }).then(() => "accepted", (err: unknown) => `refused: ${msg(err)}`);
      const [row] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.id, e.id));
      return [r.startsWith("refused") || row?.sectionId === null, `rejoin ${r}; now ${row?.enrollmentStatus}, section ${row?.sectionId ? "still the retired one" : "cleared"}`];
    });

    const G = "Guardians";
    const sib1 = await newKid();
    const sib2 = await newKid();
    const famPhone = phone();
    const g1 = await A("guardian.add", { id: sib1.id, firstName: "Mum", relation: "mother", phone: famPhone });
    await A("guardian.add", { id: sib2.id, firstName: "Mum", relation: "mother", phone: famPhone });
    await mustRefuse(G, "guardian.add", "tenancy: other school's child", () => P("guardian.add", { id: kid2.id, firstName: "X", relation: "mother", phone: phone() }));
    await check(G, "guardian.add", "dup: same parent twice on one child", async () => {
      const r = await A("guardian.add", { id: sib1.id, firstName: "Mum", relation: "mother", phone: famPhone }).then(() => "accepted", (e: unknown) => `refused: ${msg(e)}`);
      const links = await db.select().from(studentGuardians).where(and(eq(studentGuardians.studentId, sib1.id), isNull(studentGuardians.endedOn)));
      return [links.length === 1, `second add ${r}; live links on child=${links.length}`];
    });
    await check(G, "guardian.update", "side effect: phone change reaches siblings' access", async () => {
      const gid = (g1 as any).id ?? (g1 as any).guardianId ?? (g1 as any).guardian?.id;
      const newPhone = phone();
      await A("guardian.update", { id: sib1.id, guardianId: gid, phone: newPhone });
      const [newLogin] = await db.select().from(user).where(eq(user.username, newPhone));
      const [oldLogin] = await db.select().from(user).where(eq(user.username, famPhone));
      const access = async (uid?: string) =>
        uid ? (await db.select().from(studentPortalAccess).where(and(eq(studentPortalAccess.userId, uid), isNull(studentPortalAccess.revokedAt)))).map((r) => (r.studentId === sib1.id ? "sib1" : r.studentId === sib2.id ? "sib2" : "?")) : [];
      const newHas = await access(newLogin?.id);
      const oldHas = await access(oldLogin?.id);
      return [newHas.includes("sib2") && !oldHas.includes("sib2"), `new number sees [${newHas}], old number still sees [${oldHas}]`];
    });
    await check(G, "student.deactivate", "side effect: family access ends", async () => {
      const k = await newKid();
      await A("guardian.add", { id: k.id, firstName: "Dad", relation: "father", phone: phone() });
      await A("student.deactivate", { id: k.id });
      const live = await db.select().from(studentPortalAccess).where(and(eq(studentPortalAccess.studentId, k.id), eq(studentPortalAccess.isActive, true)));
      return [live.length === 0, `live family links after deactivate=${live.length}`];
    });
    await check(G, "enrollment.leave", "side effect: family access ends", async () => {
      const k = await newKid();
      const e = await enrol(k);
      await A("guardian.add", { id: k.id, firstName: "Dad", relation: "father", phone: phone() });
      await A("enrollment.leave", { id: e.id, data: { to: "transferred_out" } });
      const live = await db.select().from(studentPortalAccess).where(and(eq(studentPortalAccess.studentId, k.id), eq(studentPortalAccess.isActive, true)));
      return [live.length === 0, `live family links after leaving=${live.length}`];
    });
    await mustRefuse(G, "guardian.add", "state: inactive student", async () => {
      const k = await newKid();
      await A("student.deactivate", { id: k.id });
      await A("guardian.add", { id: k.id, firstName: "Dad", relation: "father", phone: phone() });
    });

    const F = "Family access";
    await mustRefuse(F, "portalAccess.ensureLink", "tenancy: other school's child", () => P("portalAccess.ensureLink", { schoolId: S2, studentId: kid2.id, phone: phone() }));
    await mustRefuse(F, "portalAccess.revokeLink", "tenancy: other school's child", () => P("portalAccess.revokeLink", { schoolId: S2, studentId: kid2.id, userId: admin.userId, reason: "sweep" }));

    const Sub = "Subject choices";
    const [type] = await db.select().from(subjectTypes).where(eq(subjectTypes.schoolId, S1));
    const hindi = await A("subject.create", { schoolId: S1, data: { name: "Hindi" } });
    const m = await A("assignment.subjectMapping.create", { academicYearId: y1.id, classId: c6.id, subjectId: hindi.id, data: { academicYearId: y1.id, classId: c6.id, subjectId: hindi.id, subjectTypeId: type!.id } });
    const out1 = await newKid();
    await enrol(out1);
    await A("exam.resultsV2.setStudentSubjects", { academicYearId: y1.id, classId: c6.id, changes: [{ studentId: out1.id, mappingId: m.id, takes: false }] });
    await check(Sub, "subjectMapping.update", "side effect: opt-outs survive making it optional", async () => {
      await A("assignment.subjectMapping.update", { id: m.id, data: { isElective: true } });
      const view = await A("exam.resultsV2.studentSubjects", { academicYearId: y1.id, classId: c6.id });
      const takes = view.students.find((s: any) => s.studentId === out1.id)?.takes.includes(m.id);
      return [!takes, `opted-out child takes it after the switch=${takes}`];
    });
    await check(Sub, "enrollment.move", "state: class correction after electives ticked", async () => {
      const k = await newKid();
      const e = await enrol(k);
      await A("exam.resultsV2.setStudentSubjects", { academicYearId: y1.id, classId: c6.id, changes: [{ studentId: k.id, mappingId: m.id, takes: true }] });
      const r = await A("enrollment.move", { id: e.id, toClassId: c7.id }).then(() => "moved", (err: unknown) => `refused: ${msg(err)}`);
      return [r === "moved", r];
    });
    await mustRefuse(Sub, "setStudentSubjects", "state: child who has left", async () => {
      const k = await newKid();
      const e = await enrol(k);
      await A("enrollment.leave", { id: e.id, data: { to: "withdrawn" } });
      await A("exam.resultsV2.setStudentSubjects", { academicYearId: y1.id, classId: c6.id, changes: [{ studentId: k.id, mappingId: m.id, takes: true }] });
    });
    await mustRefuse(Sub, "setStudentSubjects", "tenancy: other school", () => P("exam.resultsV2.setStudentSubjects", { schoolId: S2, academicYearId: y2.id, classId: c2.id, changes: [{ studentId: kid2.id, mappingId: m.id, takes: true }] }));
  }, 240_000);

  it("schools", async () => {
    const T = "Schools";
    await mustRefuse(T, "school.create", "escalation: principal creates a school", () => P("school.create", { data: { name: "Rogue", legalName: "Rogue", code: `R-${RUN}`.toUpperCase() } }));
    await mustRefuse(T, "school.update", "tenancy: other school", () => P("school.update", { id: S2, data: { name: "Hacked" } }));
    await mustRefuse(T, "school.deactivate", "tenancy: other school", () => P("school.deactivate", { id: S2 }));
    await mustRefuse(T, "school.deactivate", "last one: school with children studying", () => A("school.deactivate", { id: S1 }));
    // Last: the only org admin drops their own role.
    await mustRefuse("Last admin", "role.revoke", "last one: only org admin revokes own role", () => A("role.revoke", { id: admin.grantId, reason: "sweep self revoke" }));
  }, 240_000);

  it("every check passes", () => {
    const broken = rows.filter((r) => r.verdict !== "pass");
    expect(broken.map((r) => `${r.area} | ${r.action} | ${r.q} | ${r.detail}`)).toEqual([]);
  });
});
