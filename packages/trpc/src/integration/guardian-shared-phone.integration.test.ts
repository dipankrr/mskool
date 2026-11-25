import { beforeAll, describe, expect, it } from "vitest";

/**
 * TWO PARENTS ON ONE PHONE (ADR-037, fixed 2026-11-26), against real Postgres:
 *
 *   - father and mother can share one number: two guardian records, one
 *     family login that sees the child;
 *   - a sibling admitted with the same father and mother reuses both records,
 *     matched by relation, even when the name is typed differently;
 *   - removing the mother keeps the login, because the father still uses the
 *     number;
 *   - a different name and relation on a number already on file is another
 *     person, never silently merged into the first.
 *
 * Per-run fixtures (RUN-suffixed numbers and phones) accumulate by design.
 */
import { db } from "@repo/db";
import { guardians, studentPortalAccess, user as userTable } from "@repo/db/schema";
import { guardianService, studentService } from "@repo/services";
import type { DataScope } from "@repo/authz";
import { and, eq } from "drizzle-orm";
import { buildGuardianWorld, buildWorld } from "./world";

const RUN = Date.now();
const adm = (suffix: string) => `GSP-${RUN}-${suffix}`;
const SHARED = `8${String(RUN).slice(-9)}`;
const OTHER = `9${String(RUN).slice(-9)}`;

describe("two parents on one phone", () => {
  let scope: DataScope;
  let actor: string;
  let orgId: string;
  let kid1: string;
  let kid2: string;

  const kid = async (suffix: string) =>
    (
      await studentService.createStudent(scope, {
        admissionNumber: adm(suffix),
        firstName: "Shared",
        lastName: suffix,
        dateOfBirth: "2017-06-01",
        gender: "female",
      })
    ).id;

  const loginOf = async (phone: string) => {
    const [row] = await db.select({ id: userTable.id }).from(userTable).where(eq(userTable.username, phone));
    return row?.id ?? null;
  };

  const linkFor = async (userId: string, studentId: string) => {
    const [row] = await db
      .select()
      .from(studentPortalAccess)
      .where(and(eq(studentPortalAccess.userId, userId), eq(studentPortalAccess.studentId, studentId)));
    return row ?? null;
  };

  beforeAll(async () => {
    const world = await buildWorld();
    const gworld = await buildGuardianWorld();
    orgId = gworld.orgCId;
    scope = { organizationId: orgId, schoolId: gworld.schoolC1Id, classId: null, sectionId: null };
    actor = world.users.adminA;
    kid1 = await kid("K1");
    kid2 = await kid("K2");
  });

  it("father and mother share one number: two records, one login", async () => {
    const father = await guardianService.addGuardian(scope, actor, {
      studentId: kid1, firstName: "Ramesh", relation: "father", phone: SHARED, isPrimary: true,
    });
    const mother = await guardianService.addGuardian(scope, actor, {
      studentId: kid1, firstName: "Sita", relation: "mother", phone: SHARED,
    });
    expect(father?.id).toBeTruthy();
    expect(mother?.id).toBeTruthy();
    expect(mother!.id).not.toBe(father!.id);

    const views = await guardianService.listForStudent(scope, kid1);
    expect(views.map((v) => [v.firstName, v.relation]).sort()).toEqual([
      ["Ramesh", "father"],
      ["Sita", "mother"],
    ]);

    const login = await loginOf(SHARED);
    expect(login).toBeTruthy();
    expect((await linkFor(login!, kid1))?.revokedAt ?? null).toBeNull();
  });

  it("a sibling reuses both parents, matched by relation", async () => {
    const father = await guardianService.addGuardian(scope, actor, {
      // Typed differently on the second form: still the same father.
      studentId: kid2, firstName: "Ramesh Kumar", relation: "father", phone: SHARED,
    });
    const mother = await guardianService.addGuardian(scope, actor, {
      studentId: kid2, firstName: "Sita", relation: "mother", phone: SHARED,
    });
    const onPhone = await db
      .select({ id: guardians.id })
      .from(guardians)
      .where(and(eq(guardians.organizationId, orgId), eq(guardians.phone, SHARED)));
    expect(onPhone).toHaveLength(2);
    expect(onPhone.map((g) => g.id).sort()).toEqual([father!.id, mother!.id].sort());
  });

  it("removing the mother keeps the login: the father still uses the number", async () => {
    const views = await guardianService.listForStudent(scope, kid1);
    const mother = views.find((v) => v.relation === "mother")!;
    await guardianService.detachGuardian(scope, actor, { studentId: kid1, guardianId: mother.id });

    const login = await loginOf(SHARED);
    const link = await linkFor(login!, kid1);
    expect(link?.revokedAt ?? null).toBeNull();
    const left = await guardianService.listForStudent(scope, kid1);
    expect(left.filter((v) => !v.endedOn).map((v) => v.relation)).toEqual(["father"]);
  });

  it("another name and relation on a known number is another person", async () => {
    await guardianService.addGuardian(scope, actor, {
      studentId: kid1, firstName: "Mohan", relation: "father", phone: OTHER,
    });
    const uncle = await guardianService.addGuardian(scope, actor, {
      studentId: kid2, firstName: "Vikram", relation: "uncle", phone: OTHER,
    });
    const onPhone = await db
      .select({ id: guardians.id, firstName: guardians.firstName })
      .from(guardians)
      .where(and(eq(guardians.organizationId, orgId), eq(guardians.phone, OTHER)));
    expect(onPhone.map((g) => g.firstName).sort()).toEqual(["Mohan", "Vikram"]);
    expect(uncle?.firstName).toBe("Vikram");
  });
});
