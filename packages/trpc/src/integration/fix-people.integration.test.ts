import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";

/**
 * PEOPLE RULE FIXES (2026-11-26), through the real router, in a throwaway
 * organisation of its own (never the shared world school A1):
 *
 *   1. a parent's phone change moves app access for ALL their children;
 *   2. adding the same parent twice is a plain refusal;
 *   3. the organisation's only admin cannot be revoked, ended or removed;
 *   4. leave cannot end before today;
 *   5. a school with children on its books cannot close.
 *
 * Per-run fixtures (RUN-suffixed names and phones) accumulate by design.
 */
import { DEFAULT_ROLE_PERMISSIONS, insertScopeNode, ROLE_TYPES } from "@repo/authz";
import { db } from "@repo/db";
import {
  orgRolePermissions,
  organizations,
  roleAssignments,
  schools,
  staff,
  studentPortalAccess,
  subjectTypes,
  user,
} from "@repo/db/schema";
import { appRouter } from "../router";

const RUN = Date.now().toString(36);

type Call = (path: string, input?: unknown) => Promise<any>;
const defaultSchool = { id: "" };
const caller = (userId: string, organizationId: string): Call => {
  const inner = (appRouter as unknown as { createCaller: (ctx: unknown) => any }).createCaller({
    db,
    session: { user: { id: userId } },
    req: { headers: {} },
    res: {},
  });
  return (path, input) =>
    path.split(".").reduce<any>((acc, k) => acc?.[k], inner)({
      organizationId,
      ...(input && typeof input === "object" && !("schoolId" in input) && !("id" in input)
        ? { schoolId: defaultSchool.id }
        : {}),
      ...(input as object),
    });
};
const msg = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return "accepted";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

let phoneSeq = Math.floor(Math.random() * 1e6);
const phone = () =>
  `9${String(Date.now() % 1e3).padStart(3, "0")}${String(++phoneSeq).padStart(6, "0")}`.slice(0, 10);
/** Family phones are global usernames: random enough never to meet another run. */
const familyPhone = () => `7${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;

async function makeOrg(tag: string) {
  const [org] = await db
    .insert(organizations)
    .values({ name: `Fix ${tag} ${RUN}`, legalName: `Fix ${tag}`, slug: `fix-${tag}-${RUN}` })
    .returning();
  const orgId = org!.id;
  await db.insert(orgRolePermissions).values(
    ROLE_TYPES.flatMap((roleType) =>
      DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({ organizationId: orgId, roleType, permission })),
    ),
  );
  const school = async (code: string) => {
    const [s] = await db
      .insert(schools)
      .values({ organizationId: orgId, name: `Fix ${code}`, legalName: `Fix ${code}`, code: `${code}-${RUN}`.toUpperCase() })
      .returning();
    await insertScopeNode(db, { id: s!.id, type: "school", organizationId: orgId });
    await db.insert(subjectTypes).values({ organizationId: orgId, schoolId: s!.id, name: "Main", isDefault: true });
    return s!.id;
  };
  const person = async (name: string, schoolId: string, roleType: string, scopeType: "org" | "school", scopeId: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: crypto.randomUUID(), name, email: null, username: `fix.${name}.${RUN}`.toLowerCase(), displayUsername: name })
      .returning();
    const p = phone();
    const [st] = await db
      .insert(staff)
      .values({ organizationId: orgId, schoolId, userId: u!.id, phone: p, employeeCode: `E-${name}`, firstName: name, lastName: "Fix" })
      .returning();
    const [g] = await db
      .insert(roleAssignments)
      .values({ userId: u!.id, organizationId: orgId, roleType: roleType as any, scopeType, scopeId })
      .returning();
    return { userId: u!.id, staffId: st!.id, grantId: g!.id, phone: p };
  };
  return { orgId, school, person };
}

describe("people rule fixes", () => {
  let O: Awaited<ReturnType<typeof makeOrg>>;
  let S1: string, S2: string;
  let admin: Awaited<ReturnType<typeof O.person>>;
  let A: Call;
  let n = 0;
  const newKid = (schoolId: string) =>
    A("student.create", {
      schoolId,
      data: {
        admissionNumber: `FIX-${RUN}-${++n}`,
        firstName: "Fix",
        lastName: `Kid${n}`,
        dateOfBirth: "2015-05-05",
        gender: "female",
      },
    });
  const loginOf = async (digits: string) => {
    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.username, digits));
    return row?.id ?? null;
  };
  const linkState = async (digits: string, studentId: string) => {
    const userId = await loginOf(digits);
    if (!userId) return "none";
    const [row] = await db
      .select()
      .from(studentPortalAccess)
      .where(and(eq(studentPortalAccess.userId, userId), eq(studentPortalAccess.studentId, studentId)));
    if (!row) return "none";
    if (row.revokedAt) return "revoked";
    return row.isActive ? "active" : "pending";
  };

  beforeAll(async () => {
    O = await makeOrg("o");
    S1 = await O.school("s1");
    S2 = await O.school("s2");
    defaultSchool.id = S1;
    admin = await O.person("admin", S1, "org_admin", "org", O.orgId);
    A = caller(admin.userId, O.orgId);
  });

  it("1. a parent's phone change moves the login for every child", async () => {
    const oldPhone = familyPhone();
    const newPhone = familyPhone();
    const k1 = await newKid(S1);
    const k2 = await newKid(S1);
    const k3 = await newKid(S2); // a sibling in another branch
    const father = await A("guardian.add", { id: k1.id, firstName: "Ramesh", relation: "father", phone: oldPhone });
    await A("guardian.add", { id: k2.id, firstName: "Ramesh", relation: "father", phone: oldPhone });
    await A("guardian.add", { id: k3.id, firstName: "Ramesh", relation: "father", phone: oldPhone });
    await A("guardian.update", { id: k1.id, guardianId: father.id, phone: newPhone });

    const states = {
      old: [await linkState(oldPhone, k1.id), await linkState(oldPhone, k2.id), await linkState(oldPhone, k3.id)],
      new: [await linkState(newPhone, k1.id), await linkState(newPhone, k2.id), await linkState(newPhone, k3.id)],
    };
    expect(states).toEqual({
      old: ["revoked", "revoked", "revoked"],
      new: ["pending", "pending", "pending"],
    });
  });

  it("2. adding the same parent twice is a plain refusal", async () => {
    const p = familyPhone();
    const k = await newKid(S1);
    await A("guardian.add", { id: k.id, firstName: "Suresh", lastName: "Das", relation: "father", phone: p });
    const again = await msg(() =>
      A("guardian.add", { id: k.id, firstName: "Suresh", lastName: "Das", relation: "father", phone: p }),
    );
    expect(again).toBe("Suresh Das is already linked to this child.");
  });

  it("3. the only admin cannot be revoked, ended, suspended or made to leave", async () => {
    const LAST = "This is the organisation's only admin. Make someone else an admin first.";
    const past = new Date(Date.now() - 60_000).toISOString();
    const results = [
      await msg(() => A("role.revoke", { id: admin.grantId, reason: "testing the guard" })),
      await msg(() => A("role.extend", { id: admin.grantId, expiresAt: past })),
      await msg(() => A("staff.deactivate", { id: admin.staffId, data: { status: "suspended" } })),
      await msg(() => A("staff.deactivate", { id: admin.staffId, data: { status: "resigned" } })),
    ];
    expect(results).toEqual([LAST, LAST, LAST, LAST]);
  });

  it("3b. with a second working admin, the first can be revoked", async () => {
    const second = await O.person("admin2", S1, "org_admin", "org", O.orgId);
    const B = caller(second.userId, O.orgId);
    const row = await B("role.revoke", { id: admin.grantId, reason: "handing over" });
    // Put the first admin back so later tests still act as them.
    await db.insert(roleAssignments).values({
      userId: admin.userId, organizationId: O.orgId, roleType: "org_admin", scopeType: "org", scopeId: O.orgId,
    });
    expect(row.revokedAt).toBeTruthy();
  });

  it("4. leave cannot end before today", async () => {
    const teacher = await O.person("teacher", S1, "accountant", "school", S1);
    const yesterday = new Date(Date.now() + 5.5 * 3600_000 - 86_400_000).toISOString().slice(0, 10);
    const result = await msg(() =>
      A("staff.setLeave", { id: teacher.staffId, data: { onLeave: true, until: yesterday } }),
    );
    expect(result).toBe("The date they are back can't be before today.");
  });

  it("5. a school with children on its books cannot close", async () => {
    const S3 = await O.school("s3");
    const year = await A("academic.year.create", {
      schoolId: S3,
      data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" },
    });
    const six = await A("academic.class.create", { schoolId: S3, data: { name: "Six", numericOrder: 6 } });
    const kid = await newKid(S3);
    await A("enrollment.create", {
      schoolId: S3,
      data: { studentId: kid.id, academicYearId: year.id, classId: six.id },
    });
    const result = await msg(() => A("school.deactivate", { id: S3 }));
    expect(result).toBe(
      "This school still has 1 child on its books. Move them or mark them as left before closing it.",
    );
  });
});
