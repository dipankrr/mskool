import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * FAMILY JOIN WITH A CODE (ADR-097, global identity per ADR-037), against
 * REAL Postgres. What only the database and the services can vouch for:
 *
 *   - `issueCode` makes the global phone user and a PENDING link, keeps only a
 *     hash, and the row shows the code's end date (60 days);
 *   - `join` refusals are one sentence: unknown phone, wrong code, a used or
 *     revoked code; 5 wrong tries kill the code;
 *   - joining sets the password and switches on that organisation's pending
 *     children only, never another organisation's;
 *   - a signed-in parent's `redeemCode` switches on a new child without
 *     touching the password;
 *   - a forgotten password: a new code re-sets it, kills every session, audits;
 *   - a new code revokes the open one; a code whose children were revoked
 *     opens nothing;
 *   - `revokeLink` and the `canAccessPortal` gate still bite.
 *
 * Fixtures are per-run and private (RUN-suffixed orgs, phones, numbers), as
 * the suite needs its students ACTIVE and vitest runs files concurrently.
 */

import { db } from "@repo/db";
import {
  account,
  authzAuditLog,
  familyJoinCodes,
  guardians,
  session as sessionTable,
  studentGuardians,
  user as userTable,
} from "@repo/db/schema";
import {
  findOrCreateAssignment,
  findOrCreateOrganization,
  findOrCreateSchool,
  findOrCreateUser,
  syncDefaultPermissions,
} from "./world";
import { FAMILY_JOIN_MISMATCH, portalAccessService, studentService } from "@repo/services";
import { getOwnedStudentIds, type DataScope } from "@repo/authz";
import { and, eq } from "drizzle-orm";

const RUN = Date.now();
const adm = (suffix: string) => `FJC-${RUN}-${suffix}`;
/** Per-run 10-digit phones: no collision with any other run's users. */
const PHONE = `9${String(RUN).slice(-9)}`;
const PHONE_OTHER = `8${String(RUN).slice(-9)}`;
const ORG_A_SLUG = `fjc-itg-a-${RUN}`;
const ORG_B_SLUG = `fjc-itg-b-${RUN}`;

const schoolScope = (organizationId: string, schoolId: string): DataScope => ({
  organizationId,
  schoolId,
  classId: null,
  sectionId: null,
});

/** A code that is surely not the one issued. */
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

async function addParent(organizationId: string, studentId: string, phone: string, canAccessPortal = true) {
  const [guardian] = await db
    .insert(guardians)
    .values({ organizationId, firstName: "Code", lastName: "Parent", phone })
    .returning();
  await db.insert(studentGuardians).values({
    studentId,
    guardianId: guardian!.id,
    relation: "mother",
    canAccessPortal,
  });
  return guardian!.id;
}

async function passwordHash(userId: string) {
  const [row] = await db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")));
  return row?.password ?? null;
}

describe("family join with a code (ADR-097)", () => {
  let scopeA: DataScope;
  let scopeB: DataScope;
  let adminAId: string;
  let adminBId: string;
  let kid1Id: string;
  let kid2Id: string;
  let kidBId: string;
  let parent1Id: string;
  let parent2Id: string;
  let parentBId: string;
  let familyUserId: string;
  let firstCode: string;

  beforeAll(async () => {
    const [orgA, orgB] = await Promise.all([
      findOrCreateOrganization(ORG_A_SLUG, "Code ITG Trust A"),
      findOrCreateOrganization(ORG_B_SLUG, "Code ITG Trust B"),
    ]);
    await Promise.all([syncDefaultPermissions(orgA.id), syncDefaultPermissions(orgB.id)]);
    const [schoolA, schoolB] = await Promise.all([
      findOrCreateSchool(orgA.id, "FJC-A1", "Code ITG School A"),
      findOrCreateSchool(orgB.id, "FJC-B1", "Code ITG School B"),
    ]);
    const [adminA, adminB] = await Promise.all([
      findOrCreateUser(`fjc-admin-a-${RUN}`),
      findOrCreateUser(`fjc-admin-b-${RUN}`),
    ]);
    await Promise.all([
      findOrCreateAssignment({
        userId: adminA.id, organizationId: orgA.id,
        roleType: "org_admin", scopeType: "org", scopeId: orgA.id,
      }),
      findOrCreateAssignment({
        userId: adminB.id, organizationId: orgB.id,
        roleType: "org_admin", scopeType: "org", scopeId: orgB.id,
      }),
    ]);
    scopeA = schoolScope(orgA.id, schoolA.id);
    scopeB = schoolScope(orgB.id, schoolB.id);
    adminAId = adminA.id;
    adminBId = adminB.id;

    const kid = (scope: DataScope, suffix: string) =>
      studentService.createStudent(scope, {
        admissionNumber: adm(suffix),
        firstName: "Code",
        lastName: suffix,
        dateOfBirth: "2015-04-02",
        gender: "female",
      });
    const [k1, k2, kB] = await Promise.all([kid(scopeA, "K1"), kid(scopeA, "K2"), kid(scopeB, "KB")]);
    kid1Id = k1.id;
    kid2Id = k2.id;
    kidBId = kB.id;
    parent1Id = await addParent(orgA.id, kid1Id, PHONE);
    parent2Id = await addParent(orgA.id, kid2Id, PHONE);
    parentBId = await addParent(orgB.id, kidBId, PHONE);
  });

  afterAll(() => undefined);

  it("issueCode makes the phone login and a pending link, and shows the code's end", async () => {
    const issued = await portalAccessService.issueCode(scopeA, adminAId, {
      studentId: kid1Id,
      guardianId: parent1Id,
    });
    expect(issued.code).toMatch(/^\d{6}$/);
    expect(issued.phone).toBe(PHONE);
    expect(issued.resetsPassword).toBe(false);
    const days = (Date.parse(issued.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(59.9);
    expect(days).toBeLessThan(60.1);
    firstCode = issued.code;

    const [login] = await db.select().from(userTable).where(eq(userTable.username, PHONE));
    familyUserId = login!.id;

    // Only the hash is kept.
    const rows = await db.select().from(familyJoinCodes).where(eq(familyJoinCodes.userId, familyUserId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.codeHash).not.toContain(issued.code);

    const status = await portalAccessService.linkStatus(scopeA, kid1Id);
    expect(status[0]).toMatchObject({ isActive: false, hasCredential: false, codeExpiresAt: issued.expiresAt });
    expect(await getOwnedStudentIds(familyUserId)).toHaveLength(0);
    expect(await portalAccessService.linkStatus(scopeA, kid2Id)).toHaveLength(0);
  });

  it("join refusals are one sentence", async () => {
    const results = await Promise.allSettled([
      portalAccessService.join({ phone: PHONE_OTHER, code: firstCode, password: "CodePass123!" }),
      portalAccessService.join({ phone: PHONE, code: wrong(firstCode), password: "CodePass123!" }),
      portalAccessService.join({ phone: PHONE, code: "12", password: "CodePass123!" }),
    ]);
    const messages = results.map((r) => (r.status === "rejected" ? String((r.reason as Error).message) : "RESOLVED"));
    expect(new Set(messages)).toEqual(new Set([FAMILY_JOIN_MISMATCH]));
  });

  it("5 wrong tries kill the code", async () => {
    // One wrong try above; four more.
    for (let i = 0; i < 4; i += 1) {
      await expect(
        portalAccessService.join({ phone: PHONE, code: wrong(firstCode), password: "CodePass123!" }),
      ).rejects.toThrow(FAMILY_JOIN_MISMATCH);
    }
    await expect(
      portalAccessService.join({ phone: PHONE, code: firstCode, password: "CodePass123!" }),
    ).rejects.toThrow(FAMILY_JOIN_MISMATCH);
    const status = await portalAccessService.linkStatus(scopeA, kid1Id);
    expect(status[0]!.codeExpiresAt).toBeNull();
  });

  it("joining switches on this organisation's children only, and the code works once", async () => {
    // The sibling's parent row and the other trust's child share the phone.
    await portalAccessService.issueCode(scopeA, adminAId, { studentId: kid2Id, guardianId: parent2Id });
    await portalAccessService.issueCode(scopeB, adminBId, { studentId: kidBId, guardianId: parentBId });
    const issued = await portalAccessService.issueCode(scopeA, adminAId, {
      studentId: kid1Id,
      guardianId: parent1Id,
    });

    const out = await portalAccessService.join({ phone: PHONE, code: ` ${issued.code.slice(0, 3)} ${issued.code.slice(3)} `, password: "CodePass123!" });
    expect(out).toMatchObject({ userId: familyUserId, firstJoin: true, students: 2 });
    expect(new Set(await getOwnedStudentIds(familyUserId))).toEqual(new Set([kid1Id, kid2Id]));

    await expect(
      portalAccessService.join({ phone: PHONE, code: issued.code, password: "CodePass999!" }),
    ).rejects.toThrow(FAMILY_JOIN_MISMATCH);
  });

  it("a signed-in parent adds the other trust's child with a code, password untouched", async () => {
    const before = await passwordHash(familyUserId);
    const issued = await portalAccessService.issueCode(scopeB, adminBId, {
      studentId: kidBId,
      guardianId: parentBId,
    });
    expect(issued.resetsPassword).toBe(true);
    await expect(portalAccessService.redeemCode(familyUserId, { code: issued.code })).resolves.toEqual({ added: 1 });
    expect(await getOwnedStudentIds(familyUserId)).toHaveLength(3);
    expect(await passwordHash(familyUserId)).toBe(before);
    // Used once.
    await expect(portalAccessService.redeemCode(familyUserId, { code: issued.code })).rejects.toThrow(
      FAMILY_JOIN_MISMATCH,
    );
  });

  it("a forgotten password: a new code re-sets it, kills sessions, audits", async () => {
    await db.insert(sessionTable).values({
      id: crypto.randomUUID(),
      token: `itg-code-${RUN}`,
      userId: familyUserId,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const before = await passwordHash(familyUserId);
    const issued = await portalAccessService.issueCode(scopeA, adminAId, {
      studentId: kid1Id,
      guardianId: parent1Id,
    });
    const out = await portalAccessService.join({ phone: PHONE, code: issued.code, password: "CodePass456!" });
    expect(out.firstJoin).toBe(false);
    expect(await passwordHash(familyUserId)).not.toBe(before);

    const sessions = await db.select().from(sessionTable).where(eq(sessionTable.userId, familyUserId));
    expect(sessions).toHaveLength(0);
    const [audit] = await db
      .select()
      .from(authzAuditLog)
      .where(and(eq(authzAuditLog.targetUserId, familyUserId), eq(authzAuditLog.action, "portal_password_reset")));
    expect(audit).toBeTruthy();
    expect(await getOwnedStudentIds(familyUserId)).toHaveLength(3);
  });

  it("a new code revokes the open one", async () => {
    const old = await portalAccessService.issueCode(scopeA, adminAId, { studentId: kid1Id, guardianId: parent1Id });
    const next = await portalAccessService.issueCode(scopeA, adminAId, { studentId: kid1Id, guardianId: parent1Id });
    if (old.code !== next.code) {
      await expect(
        portalAccessService.join({ phone: PHONE, code: old.code, password: "CodePass789!" }),
      ).rejects.toThrow(FAMILY_JOIN_MISMATCH);
    }
    await expect(
      portalAccessService.join({ phone: PHONE, code: next.code, password: "CodePass789!" }),
    ).resolves.toMatchObject({ firstJoin: false });
  });

  it("revokeLink drops ownership; a code whose children were revoked opens nothing", async () => {
    const issued = await portalAccessService.issueCode(scopeB, adminBId, { studentId: kidBId, guardianId: parentBId });
    await expect(
      portalAccessService.revokeLink(scopeB, adminBId, {
        studentId: kidBId,
        userId: familyUserId,
        reason: "Integration proof — custody test",
      }),
    ).resolves.toBe(true);
    expect(await getOwnedStudentIds(familyUserId)).toHaveLength(2);
    await expect(portalAccessService.redeemCode(familyUserId, { code: issued.code })).rejects.toThrow(
      FAMILY_JOIN_MISMATCH,
    );
    // Foreign scope cannot even see the row to revoke it.
    await expect(
      portalAccessService.revokeLink(scopeA, adminAId, { studentId: kidBId, userId: familyUserId }),
    ).resolves.toBeNull();
  });

  it("the canAccessPortal gate bites and a parent from another branch is not found", async () => {
    const gated = await addParent(scopeA.organizationId, kid1Id, PHONE_OTHER, false);
    await expect(
      portalAccessService.issueCode(scopeA, adminAId, { studentId: kid1Id, guardianId: gated }),
    ).rejects.toThrow(/switched off/i);
    await expect(
      portalAccessService.issueCode(scopeB, adminBId, { studentId: kid1Id, guardianId: parent1Id }),
    ).rejects.toThrow(/not linked/i);
  });
});
