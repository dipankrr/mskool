import { beforeAll, describe, expect, it } from "vitest";

/**
 * SCHOOL ADMIN AND FRONT DESK (ADR-136), through the real routers:
 *
 *   - a School admin does everything at their branch, nothing at the next one
 *     and nothing the branches share;
 *   - only someone who gives roles for the whole organisation gives, extends or
 *     takes away Org admin and School admin, or touches their sign-in;
 *   - a branch grant can't change the role matrix or add a branch by naming
 *     its own branch;
 *   - the Front desk admits, places and hands out codes, sees what is owed, and
 *     can't take money, strike a student off, or see marks and salaries.
 *
 * FIXTURE ISOLATION: borrows the authz world's org; adds its own people and
 * students keyed on per-run numbers, and puts the matrix back.
 */
import { invalidateOrgAuthCache } from "@repo/authz";
import { db } from "@repo/db";
import { orgRolePermissions, roleAssignments, staffPendingRoles } from "@repo/db/schema";
import { roleService, staffLoginService, staffService } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { appRouter } from "../router";
import { buildWorld, findOrCreateAssignment, type IntegrationWorld } from "./world";

type Call = (path: string, input: unknown) => Promise<any>;

function makeCaller(userId: string): Call {
  const inner = (appRouter as unknown as {
    createCaller: (ctx: unknown) => Record<string, unknown>;
  }).createCaller({ db, session: { user: { id: userId } }, req: { headers: {} }, res: {} });
  return (path, input) => path.split(".").reduce<any>((acc, key) => acc?.[key], inner)(input);
}

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

const RUN = String(Date.now()).slice(-7);
const phone = (n: number) => `6${RUN}${String(n).padStart(2, "0")}`;
const ROLE = { scopeType: "school" as const };

describe("school admin and front desk", () => {
  let w: IntegrationWorld;
  let org: string;
  let a1: string;
  let a2: string;
  let owner: Call;
  let principal: Call;
  let schoolAdmin: Call;
  let desk: Call;
  let adminStaff: { staffId: string; userId: string };
  let deskStaff: { staffId: string; userId: string };
  let plain: { staffId: string; userId: string };

  async function person(n: number, first: string) {
    const scope = { organizationId: org, schoolId: a1, classId: null, sectionId: null };
    const row = await staffService.createStaff(scope, { firstName: first, lastName: "Branch", phone: phone(n) });
    const invite = await staffLoginService.invite(org, row.id, w.users.adminA);
    const joined = await staffLoginService.join({ phone: phone(n), code: invite.code, password: "RolesTest123!" });
    return { staffId: row.id, userId: joined.userId };
  }
  const give = (by: Call, staffId: string, roleType: string, at = a1) =>
    by("role.assignStaff", { organizationId: org, id: at, ...ROLE, staffId, roleType });
  const live = (userId: string, roleType: "school_admin" | "org_admin") =>
    db.select().from(roleAssignments).where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.roleType, roleType)));

  beforeAll(async () => {
    w = await buildWorld();
    org = w.orgAId;
    a1 = w.schoolA1Id;
    a2 = w.schoolA2Id;
    owner = makeCaller(w.users.adminA);
    principal = makeCaller(w.users.principalA1);
    adminStaff = await person(1, "Sadmin");
    deskStaff = await person(2, "Desk");
    plain = await person(3, "Plain");
    await give(owner, adminStaff.staffId, "school_admin");
    await give(principal, deskStaff.staffId, "front_desk");
    schoolAdmin = makeCaller(adminStaff.userId);
    desk = makeCaller(deskStaff.userId);
  });

  describe("who gives the admin roles", () => {
    it("a principal and a school admin can't give either one", async () => {
      for (const by of [principal, schoolAdmin]) {
        for (const role of ["school_admin", "org_admin"]) {
          expect(await code(give(by, plain.staffId, role)), role).toBe("FORBIDDEN");
          expect(
            await code(by("role.assign", { organizationId: org, id: a1, ...ROLE, userId: plain.userId, roleType: role })),
          ).toBe("FORBIDDEN");
        }
      }
    });

    it("a school admin gives the other office roles at their branch, and only there", async () => {
      expect(await code(give(schoolAdmin, plain.staffId, "librarian"))).toBe("OK");
      expect(await code(give(schoolAdmin, plain.staffId, "librarian", a2))).toBe("FORBIDDEN");
    });

    it("a principal and a school admin can't take one away or change its end date", async () => {
      const [grant] = await live(adminStaff.userId, "school_admin");
      for (const by of [principal, schoolAdmin]) {
        expect(await code(by("role.revoke", { organizationId: org, id: grant!.id, reason: "No more" }))).toBe("FORBIDDEN");
        expect(
          await code(by("role.extend", { organizationId: org, id: grant!.id, expiresAt: new Date(Date.now() - 1000).toISOString() })),
        ).toBe("FORBIDDEN");
      }
      expect((await live(adminStaff.userId, "school_admin"))[0]!.revokedAt).toBeNull();
    });

    it("a waiting one is cancelled only by the org admin", async () => {
      const row = await staffService.createStaff(
        { organizationId: org, schoolId: a1, classId: null, sectionId: null },
        { firstName: "Waiting", lastName: "Branch", phone: phone(4) },
      );
      const given = await give(owner, row.id, "school_admin");
      expect(given.waiting).toBe(true);
      expect(await code(principal("role.cancelPending", { organizationId: org, id: given.id }))).toBe("FORBIDDEN");
      // The joining code would hand over the role, so it is the org admin's too.
      expect(await code(principal("staff.invite", { organizationId: org, id: row.id }))).toBe("FORBIDDEN");
      expect(await code(owner("role.cancelPending", { organizationId: org, id: given.id }))).toBe("OK");
      const [after] = await db.select().from(staffPendingRoles).where(eq(staffPendingRoles.id, given.id));
      expect(after!.cancelledAt).not.toBeNull();
      expect(await code(principal("staff.invite", { organizationId: org, id: row.id }))).toBe("OK");
    });

    it("is for one branch: never the organisation, never a class", async () => {
      const at = (id: string, scopeType: string) =>
        code(owner("role.assignStaff", { organizationId: org, id, scopeType, staffId: plain.staffId, roleType: "school_admin" }));
      expect(await at(org, "org")).toBe("BAD_REQUEST");
      expect(await at(w.class6Id, "class")).toBe("BAD_REQUEST");
    });
  });

  describe("an admin's sign-in", () => {
    it("a principal can't take it over, move it or switch it off", async () => {
      const id = adminStaff.staffId;
      const tries: [string, unknown][] = [
        ["staff.invite", { id }],
        ["staff.resetLogin", { id, password: "TakenOver123!" }],
        ["staff.update", { id, data: { phone: phone(9) } }],
        ["staff.deactivate", { id, data: { status: "suspended" } }],
        ["staff.deactivate", { id, data: { status: "resigned" } }],
        ["staff.reactivate", { id }],
      ];
      for (const [path, input] of tries) {
        expect(await code(principal(path, { organizationId: org, ...(input as object) })), path).toBe("FORBIDDEN");
      }
      const now = await staffService.signInOf(org, id);
      expect(now).toEqual({ userId: adminStaff.userId, phone: phone(1) });
    });

    it("their name and other details are still the principal's to fix, same phone sent along", async () => {
      const edit = (data: object) => code(principal("staff.update", { organizationId: org, id: adminStaff.staffId, data }));
      expect(await edit({ designation: "School Admin" })).toBe("OK");
      expect(await edit({ designation: "School Admin", phone: phone(1) })).toBe("OK");
    });

    it("a colleague without an admin role is unaffected, and an admin may do their own", async () => {
      expect(await code(principal("staff.invite", { organizationId: org, id: plain.staffId }))).toBe("OK");
      expect(await code(schoolAdmin("staff.invite", { organizationId: org, id: adminStaff.staffId }))).toBe("OK");
      expect(await code(owner("staff.invite", { organizationId: org, id: adminStaff.staffId }))).toBe("OK");
    });
  });

  describe("what a school admin reaches", () => {
    it("their own branch: settings, salaries, fees and classes", async () => {
      const here = { organizationId: org, schoolId: a1 };
      expect(await code(schoolAdmin("payroll.info", here))).toBe("OK");
      expect(await code(schoolAdmin("fees.head.list", here))).toBe("OK");
      expect(await code(schoolAdmin("staff.list", here))).toBe("OK");
      expect(await code(schoolAdmin("student.admissionNumberSettings", here))).toBe("OK");
      const schools = await schoolAdmin("school.list", { organizationId: org });
      expect(schools.map((s: { id: string }) => s.id)).toEqual([a1]);
    });

    it("nothing at the next branch", async () => {
      const there = { organizationId: org, schoolId: a2 };
      for (const path of ["payroll.info", "fees.head.list", "staff.list", "student.roster", "student.admissionNumberSettings"]) {
        expect(await code(schoolAdmin(path, { ...there, academicYearId: w.currentYearBId })), path).toBe("FORBIDDEN");
      }
    });

    it("nothing the branches share, even naming their own branch", async () => {
      const here = { organizationId: org, schoolId: a1 };
      expect(await code(schoolAdmin("school.create", { ...here, data: { name: "Extra", legalName: "Extra", code: `X${RUN}`, board: "cbse" } }))).toBe("FORBIDDEN");
      expect(await code(schoolAdmin("school.deactivate", { organizationId: org, id: a1 }))).toBe("FORBIDDEN");
      expect(await code(schoolAdmin("role.permissionUpdate", { ...here, roleType: "librarian", add: ["marks:read"], remove: [] }))).toBe("FORBIDDEN");
      expect(await code(schoolAdmin("role.permissionReset", { ...here, roleType: "librarian" }))).toBe("FORBIDDEN");
    });

    it("an org admin of ONE branch can't change the shared matrix or add a branch either", async () => {
      await findOrCreateAssignment({ userId: plain.userId, organizationId: org, roleType: "org_admin", scopeType: "school", scopeId: a1 });
      const oneBranch = makeCaller(plain.userId);
      const here = { organizationId: org, schoolId: a1 };
      expect(await code(oneBranch("role.permissionUpdate", { ...here, roleType: "librarian", add: ["marks:read"], remove: [] }))).toBe("FORBIDDEN");
      expect(await code(oneBranch("school.create", { ...here, data: { name: "Extra", legalName: "Extra", code: `Y${RUN}`, board: "cbse" } }))).toBe("FORBIDDEN");
    });
  });

  describe("changing what the roles can do", () => {
    it("a school admin is never given what changes every branch, and reset gives the standard list", async () => {
      for (const p of ["role_permission:update", "org_settings:update", "school:create", "school:delete"]) {
        expect(
          await code(owner("role.permissionUpdate", { organizationId: org, roleType: "school_admin", add: [p], remove: [] })),
          p,
        ).toBe("BAD_REQUEST");
      }
      expect(await owner("role.permissionUpdate", { organizationId: org, roleType: "school_admin", add: [], remove: ["payroll:pay"] })).toEqual({ added: 0, removed: 1 });
      expect(await owner("role.permissionReset", { organizationId: org, roleType: "school_admin" })).toEqual({ added: 1, removed: 0 });
      const { orgOnly } = roleService.permissionDefaults();
      const rows = await db
        .select({ p: orgRolePermissions.permission })
        .from(orgRolePermissions)
        .where(and(eq(orgRolePermissions.organizationId, org), eq(orgRolePermissions.roleType, "school_admin")));
      expect(rows.filter((r) => orgOnly.includes(r.p))).toEqual([]);
    });
  });

  describe("the front desk", () => {
    const here = () => ({ organizationId: org, schoolId: a1 });
    let studentId: string;
    let enrollmentId: string;

    it("admits a child into a class with a parent, and hands out the family's code", async () => {
      const made = await desk("student.admit", {
        ...here(),
        student: { firstName: "Walkin", lastName: RUN, admissionNumber: `FD-${RUN}`, dateOfBirth: "2014-02-03", gender: "female" },
        enrollment: { academicYearId: w.currentYearAId, classId: w.class6Id, sectionId: w.section6aId },
        guardians: [{ relation: "mother", firstName: "Walkin Mother", phone: phone(50), isPrimary: true }],
      });
      studentId = made.student.id;
      enrollmentId = made.enrollment.id;
      expect(made.enrollment.sectionId).toBe(w.section6aId);
      expect(made.guardians).toHaveLength(1);
      expect(await code(desk("student.update", { organizationId: org, id: studentId, data: { firstName: "Walkin Two" } }))).toBe("OK");
      expect(await code(desk("enrollment.move", { organizationId: org, id: enrollmentId, toClassId: w.class6Id, toSectionId: w.section6bId }))).toBe("OK");
      expect(await code(desk("portalAccess.issueCode", { ...here(), studentId, guardianId: made.guardians[0].id }))).toBe("OK");
    });

    it("sees what is owed but can't take money until the org admin switches it on", async () => {
      expect(await code(desk("fees.dashboard.student", { ...here(), studentId, academicYearId: w.currentYearAId }))).toBe("OK");
      const quote = () => code(desk("fees.payment.quote", { ...here(), data: { studentId, academicYearId: w.currentYearAId, paymentDate: new Date().toISOString().slice(0, 10), allocations: [] } }));
      const before = await quote();
      await owner("role.permissionUpdate", { organizationId: org, roleType: "front_desk", add: ["fee_payment:create"], remove: [] });
      const after = await quote();
      await owner("role.permissionReset", { organizationId: org, roleType: "front_desk" });
      await invalidateOrgAuthCache(org);
      expect(after).toBe("OK");
      expect([before, await quote()]).toEqual(["FORBIDDEN", "FORBIDDEN"]);
    });

    it("can't strike a student off, and the principal still can", async () => {
      const leave = (by: Call) => code(by("enrollment.leave", { organizationId: org, id: enrollmentId, data: { to: "withdrawn" } }));
      expect(await leave(desk)).toBe("FORBIDDEN");
      expect(await code(desk("student.deactivate", { organizationId: org, id: studentId }))).toBe("FORBIDDEN");
      expect(await leave(principal)).toBe("OK");
    });

    it("sees no salaries or staff records, and nothing at the next branch", async () => {
      expect(await code(desk("payroll.info", here()))).toBe("FORBIDDEN");
      expect(await code(desk("staff.list", here()))).toBe("FORBIDDEN");
      expect(await code(desk("role.permissions", { organizationId: org }))).toBe("FORBIDDEN");
      expect(await code(desk("student.roster", { organizationId: org, schoolId: a2, academicYearId: w.currentYearBId }))).toBe("FORBIDDEN");
    });
  });
});
