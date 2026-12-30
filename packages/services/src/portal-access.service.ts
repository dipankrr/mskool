import { requireSchoolId } from "./academic.service";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { whatsappDigits } from "@repo/contracts/whatsapp";
import { normalizePhone } from "./phone";
import { ServiceRefusal } from "./service-error";
import {
  invalidateUserAuthCache,
  scopeWhere,
  type DataScope,
} from "@repo/authz";
import {
  revokeUserSessions,
  setUserPassword,
} from "@repo/auth/credentials";
import { db } from "@repo/db";
import {
  account,
  authzAuditLog,
  familyJoinCodes,
  guardians,
  schools,
  studentGuardians,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

/**
 * A pause is not a revoke: when a child stops (left, or the record was
 * deactivated) their family links switch off with `revokedAt` left empty, and
 * rejoining switches them back on. The audit rows ride `role_revoked` and
 * `portal_activated` like the other link changes, because the action enum has
 * no closer value and adding one is a migration.
 */
const PAUSE_PERMISSION = "portal_access:pause";
const RESUME_PERMISSION = "portal_access:resume";

/** One sentence for every failed family join (ADR-097): no reply says which part missed. */
export const FAMILY_JOIN_MISMATCH =
  "That code doesn't match this phone number, or it has expired. Ask your child's school for a new code.";

/** ADR-097: a family code lasts 60 days, works once, dies after 5 wrong tries. */
export const FAMILY_CODE_DAYS = 60;
export const FAMILY_CODE_MAX_TRIES = 5;

export function hashFamilyCode(userId: string, code: string): string {
  return createHash("sha256").update(`family:${userId}:${code}`).digest("hex");
}

export function newFamilyCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function familyCodeExpiry(): Date {
  return new Date(Date.now() + FAMILY_CODE_DAYS * 24 * 60 * 60 * 1000);
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

async function hasCredentialAccount(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .limit(1);
  return Boolean(row);
}

/**
 * Which second step sign-in shows (ADR-097): `password` for a family login
 * with a password, `code` for everything else, unknown numbers included, so
 * the answer reveals only "has joined".
 */
export async function portalCredentialState(rawPhone: string): Promise<"password" | "code"> {
  const digits = normalizePhone(rawPhone);
  if (!digits) return "code";
  const [login] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.username, digits))
    .limit(1);
  if (!login) return "code";
  return (await hasCredentialAccount(login.id)) ? "password" : "code";
}

/**
 * PORTAL ACCESS — the family login's credential lifecycle
 * (ADR-007 + ADR-008, global identity per ADR-037).
 *
 * A family signs in with a PHONE NUMBER (no email — that is the decision),
 * stored as the better-auth username itself: digits are globally unique, so
 * no org slug and no school picker. One phone is one login across schools
 * and trusts; which kids it sees is one link row per child.
 *
 * Staff-side lifecycle (no secrets — staff never type passwords):
 *
 *   - **ensureLink** — links a guardian phone: the global user on first
 *     sight (locked: no credential row), a PENDING link otherwise.
 *   - **issueCode** — the office sends a joining code (ADR-097).
 *   - **join** — phone + code sets (or re-sets) the password from home and
 *     switches on that organisation's children; uniform refusal.
 *   - **redeemCode** — a signed-in parent switches on a new child.
 *   - **revokeLink** — flag, never delete.
 *
 * Hard rule 9: passwords, usernames, and sessions are better-auth's. This
 * service never touches the `account` or `session` tables and never hashes —
 * everything goes through @repo/auth's credential seam (better-auth's own
 * internal adapter). The one exception is the `user` table lookup by
 * username, which is a plain read for pre-checking uniqueness with a worded
 * error instead of a raw constraint failure.
 *
 * Tenancy: `student_portal_access` is OWNERSHIP (ADR-008), not a scope node
 * — the branch question flows through the student row, which carries the
 * school. Every flow asserts that before anything credential-shaped runs.
 */

const ACCESS_SCOPE_COLUMNS = {
  organizationId: students.organizationId,
  schoolId: students.schoolId,
} as const;

export class PortalAccessService {

  /**
   * GLOBAL PHONE IDENTITY (ADR-037) — staff links a guardian phone, no
   * secret. Creates the global `user(phone)` on first sight (locked: no
   * credential row) and a PENDING link (`isActive=false`, no `revokedAt`).
   * The parent switches it on from home with a code (`join` / `redeemCode`).
   *
   * Active links are never downgraded: re-linking an active pair is a
   * no-op returning the row. Revoked links re-pend (history stays in the
   * audit trail). Siblings sharing digits share the user — second kid, same
   * phone, no new user, no password touch.
   */
  async ensureLink(
    scope: DataScope,
    actorUserId: string,
    input: { studentId: string; phone: string; guardianId?: string },
    /** The admission's transaction, when the link is part of one save. */
    ex: Executor = db,
  ) {
    const digits = normalizePhone(input.phone);
    if (!digits) throw new Error("A phone number is 10 digits.");
    const schoolId = requireSchoolId(scope);

    const [student] = await ex
      .select({
        id: students.id,
        firstName: students.firstName,
        lastName: students.lastName,
        status: students.status,
      })
      .from(students)
      .where(and(eq(students.id, input.studentId), eq(students.schoolId, schoolId)));
    if (!student || student.status !== "active") return null;

    // The guardian gate (people.ts): the link must name a live
    // portal-enabled guardian relation when one is named at all.
    if (input.guardianId) {
      const [relation] = await ex
        .select({
          canAccessPortal: studentGuardians.canAccessPortal,
          endedOn: studentGuardians.endedOn,
        })
        .from(studentGuardians)
        .where(
          and(
            eq(studentGuardians.studentId, input.studentId),
            eq(studentGuardians.guardianId, input.guardianId),
          ),
        )
        .limit(1);
      if (!relation) {
        throw new Error("That guardian is not linked to this student.");
      }
      if (!relation.canAccessPortal || relation.endedOn) {
        throw new Error("Portal access is switched off for this guardian.");
      }
    }

    let [login] = await ex
      .select({ id: user.id })
      .from(user)
      .where(eq(user.username, digits))
      .limit(1);
    if (!login) {
      const [created] = await ex
        .insert(user)
        .values({
          id: crypto.randomUUID(),
          name: [student.firstName, student.lastName].filter(Boolean).join(" "),
          email: null,
          username: digits,
          displayUsername: digits,
          mustChangePassword: false,
        })
        .returning({ id: user.id });
      if (!created) throw new Error("Failed to create the family login.");
      login = created;
    }
    const userId = login.id;

    const [existing] = await ex
      .select()
      .from(studentPortalAccess)
      .where(
        and(
          eq(studentPortalAccess.userId, userId),
          eq(studentPortalAccess.studentId, input.studentId),
        ),
      )
      .limit(1);
    if (existing) {
      // Active stays active; revoked re-pends; guardian backfills when the
      // row never named one. No secret is ever touched here.
      if (existing.isActive) return existing;
      const [reopened] = await ex
        .update(studentPortalAccess)
        .set({
          isActive: false,
          revokedAt: null,
          guardianId: existing.guardianId ?? input.guardianId ?? null,
        })
        .where(eq(studentPortalAccess.id, existing.id))
        .returning();
      await ex.insert(authzAuditLog).values({
        organizationId: scope.organizationId,
        action: "portal_activated",
        actorUserId,
        targetUserId: userId,
        scopeId: input.studentId,
        permission: "portal_access:activate",
        details: { studentId: input.studentId, username: digits, pending: true },
      });
      await invalidateUserAuthCache(userId);
      return reopened ?? null;
    }

    const [access] = await ex
      .insert(studentPortalAccess)
      .values({
        userId,
        studentId: input.studentId,
        guardianId: input.guardianId ?? null,
        isActive: false,
      })
      .returning();

    await ex.insert(authzAuditLog).values({
      organizationId: scope.organizationId,
      action: "portal_activated",
      actorUserId,
      targetUserId: userId,
      scopeId: input.studentId,
      permission: "portal_access:activate",
      details: { studentId: input.studentId, username: digits, pending: true },
    });
    await invalidateUserAuthCache(userId);

    return access ?? null;
  }

  /**
   * `ensureLink` for students made in this same transaction (ADR-124), so no link
   * can exist yet and the guardian rows are the ones just written. One login per
   * phone, named after the first child on it. Returns the logins touched: the
   * caller clears their cached access once the save is through.
   */
  async linkNewStudents(
    tx: Tx,
    scope: DataScope,
    actorUserId: string,
    rows: { studentId: string; name: string; phone: string; guardianId: string }[],
  ): Promise<string[]> {
    if (rows.length === 0) return [];
    const wanted = rows.map((r) => {
      const digits = normalizePhone(r.phone);
      if (!digits) throw new Error("A phone number is 10 digits.");
      return { ...r, digits };
    });
    const phones = [...new Set(wanted.map((w) => w.digits))];
    const logins = await tx
      .select({ id: user.id, username: user.username })
      .from(user)
      .where(inArray(user.username, phones));
    const loginOf = new Map(logins.map((l) => [l.username, l.id]));
    const missing = phones.filter((p) => !loginOf.has(p));
    if (missing.length > 0) {
      const made = missing.map((digits) => ({
        id: crypto.randomUUID(),
        name: wanted.find((w) => w.digits === digits)!.name,
        email: null,
        username: digits,
        displayUsername: digits,
        mustChangePassword: false,
      }));
      await tx.insert(user).values(made);
      for (const m of made) loginOf.set(m.username, m.id);
    }
    await tx.insert(studentPortalAccess).values(
      wanted.map((w) => ({
        userId: loginOf.get(w.digits)!,
        studentId: w.studentId,
        guardianId: w.guardianId,
        isActive: false,
      })),
    );
    await tx.insert(authzAuditLog).values(
      wanted.map((w) => ({
        organizationId: scope.organizationId,
        action: "portal_activated" as const,
        actorUserId,
        targetUserId: loginOf.get(w.digits)!,
        scopeId: w.studentId,
        permission: "portal_access:activate",
        details: { studentId: w.studentId, username: w.digits, pending: true },
      })),
    );
    return [...new Set(wanted.map((w) => loginOf.get(w.digits)!))];
  }

  /**
   * The office sends a joining code (ADR-097) from a parent's row: makes the
   * link if there is none (pending, as `ensureLink`), revokes the login's open
   * code at this organisation, and returns the new code once with what the
   * message needs. One code covers every child the login has here.
   */
  async issueCode(
    scope: DataScope,
    actorUserId: string,
    input: { studentId: string; guardianId: string },
  ) {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select({
        phone: guardians.phone,
        whatsappPhone: guardians.whatsappPhone,
        firstName: guardians.firstName,
        lastName: guardians.lastName,
        studentFirst: students.firstName,
        schoolName: schools.name,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(students, eq(students.id, studentGuardians.studentId))
      .innerJoin(schools, eq(schools.id, students.schoolId))
      .where(
        and(
          eq(studentGuardians.studentId, input.studentId),
          eq(studentGuardians.guardianId, input.guardianId),
          eq(students.schoolId, schoolId),
          eq(students.organizationId, scope.organizationId),
        ),
      )
      .limit(1);
    if (!row) throw new ServiceRefusal("NOT_FOUND", "That parent is not linked to this student.");
    const digits = normalizePhone(row.phone);
    if (!digits) {
      throw new ServiceRefusal("BAD_REQUEST", "Add the parent's 10-digit phone number first.");
    }

    let link: Awaited<ReturnType<PortalAccessService["ensureLink"]>>;
    try {
      link = await this.ensureLink(scope, actorUserId, {
        studentId: input.studentId,
        phone: digits,
        guardianId: input.guardianId,
      });
    } catch (error) {
      throw new ServiceRefusal("BAD_REQUEST", error instanceof Error ? error.message : String(error));
    }
    if (!link) {
      throw new ServiceRefusal("BAD_REQUEST", "Only a current student's family can be sent a code.");
    }

    const code = newFamilyCode();
    const expiresAt = familyCodeExpiry();
    const joined = await hasCredentialAccount(link.userId);

    await db.transaction(async (tx) => {
      await tx
        .update(familyJoinCodes)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(familyJoinCodes.userId, link.userId),
            eq(familyJoinCodes.organizationId, scope.organizationId),
            isNull(familyJoinCodes.usedAt),
            isNull(familyJoinCodes.revokedAt),
          ),
        );
      await tx.insert(familyJoinCodes).values({
        organizationId: scope.organizationId,
        userId: link.userId,
        codeHash: hashFamilyCode(link.userId, code),
        expiresAt,
        createdBy: actorUserId,
      });
      await tx.insert(authzAuditLog).values({
        organizationId: scope.organizationId,
        action: "portal_code_issued",
        actorUserId,
        targetUserId: link.userId,
        scopeId: input.studentId,
        permission: "portal_access:activate",
        details: { studentId: input.studentId, guardianId: input.guardianId, resetsPassword: joined },
      });
    });

    return {
      code,
      expiresAt: expiresAt.toISOString(),
      phone: digits,
      whatsapp: whatsappDigits({ phone: row.phone, whatsappPhone: row.whatsappPhone }),
      parentName: [row.firstName, row.lastName].filter(Boolean).join(" "),
      studentName: row.studentFirst,
      schoolName: row.schoolName,
      /** True when this code re-sets the password of a parent who has joined. */
      resetsPassword: joined,
    };
  }

  /**
   * The open code that matches, for one login; counts a wrong try on every
   * open code when none does. Null on a miss.
   */
  private async matchCode(userId: string, rawCode: string) {
    const code = rawCode.replace(/\D/g, "");
    if (code.length !== 6) return null;
    const open = await db
      .select({
        id: familyJoinCodes.id,
        organizationId: familyJoinCodes.organizationId,
        codeHash: familyJoinCodes.codeHash,
        failedAttempts: familyJoinCodes.failedAttempts,
      })
      .from(familyJoinCodes)
      .where(
        and(
          eq(familyJoinCodes.userId, userId),
          isNull(familyJoinCodes.usedAt),
          isNull(familyJoinCodes.revokedAt),
          gt(familyJoinCodes.expiresAt, new Date()),
        ),
      );
    const usable = open.filter((row) => row.failedAttempts < FAMILY_CODE_MAX_TRIES);
    const match = usable.find((row) => sameHash(row.codeHash, hashFamilyCode(userId, code)));
    if (!match && usable.length > 0) {
      await db
        .update(familyJoinCodes)
        .set({ failedAttempts: sql`${familyJoinCodes.failedAttempts} + 1` })
        .where(inArray(familyJoinCodes.id, usable.map((row) => row.id)));
    }
    return match ?? null;
  }

  /** The login's links at one organisation that a code may switch on. */
  private async usableLinks(userId: string, organizationId: string) {
    return db
      .select({
        accessId: studentPortalAccess.id,
        isActive: studentPortalAccess.isActive,
        studentId: students.id,
      })
      .from(studentPortalAccess)
      .innerJoin(students, eq(studentPortalAccess.studentId, students.id))
      .where(
        and(
          eq(studentPortalAccess.userId, userId),
          eq(students.organizationId, organizationId),
          eq(students.status, "active"),
          isNull(studentPortalAccess.revokedAt),
        ),
      );
  }

  /** Uses a code once; false when another request used it first. */
  private async useCode(codeId: string): Promise<boolean> {
    const used = await db
      .update(familyJoinCodes)
      .set({ usedAt: new Date() })
      .where(and(eq(familyJoinCodes.id, codeId), isNull(familyJoinCodes.usedAt)))
      .returning({ id: familyJoinCodes.id });
    return used.length > 0;
  }

  /**
   * Phone + code + new password (ADR-097): the first join, or a forgotten
   * password (every device signed out). Switches on the login's pending
   * children at the code's organisation. Every miss is one sentence.
   */
  async join(input: { phone: string; code: string; password: string }) {
    const digits = normalizePhone(input.phone);
    if (!digits) throw new Error(FAMILY_JOIN_MISMATCH);
    const [login] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.username, digits))
      .limit(1);
    if (!login) throw new Error(FAMILY_JOIN_MISMATCH);

    const match = await this.matchCode(login.id, input.code);
    if (!match) throw new Error(FAMILY_JOIN_MISMATCH);
    // A code whose children have all left or been revoked opens nothing.
    const links = await this.usableLinks(login.id, match.organizationId);
    if (links.length === 0) throw new Error(FAMILY_JOIN_MISMATCH);
    if (!(await this.useCode(match.id))) throw new Error(FAMILY_JOIN_MISMATCH);

    const firstJoin = !(await hasCredentialAccount(login.id));
    await setUserPassword(login.id, input.password);

    const pendingIds = links.filter((row) => !row.isActive).map((row) => row.accessId);
    if (pendingIds.length > 0) {
      await db
        .update(studentPortalAccess)
        .set({ isActive: true })
        .where(inArray(studentPortalAccess.id, pendingIds));
    }
    if (!firstJoin) {
      await db.update(user).set({ mustChangePassword: false }).where(eq(user.id, login.id));
      await revokeUserSessions(login.id);
    }
    await db.insert(authzAuditLog).values({
      organizationId: match.organizationId,
      action: firstJoin ? "portal_activated" : "portal_password_reset",
      actorUserId: login.id,
      targetUserId: login.id,
      scopeId: links[0]!.studentId,
      permission: firstJoin ? "portal_access:activate" : "portal_access:reset_password",
      details: { studentIds: links.map((row) => row.studentId), viaCode: true },
    });
    await invalidateUserAuthCache(login.id);

    return { userId: login.id, firstJoin, students: links.length };
  }

  /**
   * A signed-in parent enters a new code (ADR-097), for a child added after
   * they joined. Switches on that organisation's pending children; the
   * password is never touched. Returns how many children were switched on.
   */
  async redeemCode(callerUserId: string, input: { code: string }) {
    const match = await this.matchCode(callerUserId, input.code);
    if (!match) throw new ServiceRefusal("BAD_REQUEST", FAMILY_JOIN_MISMATCH);
    const links = await this.usableLinks(callerUserId, match.organizationId);
    if (links.length === 0) throw new ServiceRefusal("BAD_REQUEST", FAMILY_JOIN_MISMATCH);
    if (!(await this.useCode(match.id))) {
      throw new ServiceRefusal("BAD_REQUEST", FAMILY_JOIN_MISMATCH);
    }
    const pending = links.filter((row) => !row.isActive);
    if (pending.length > 0) {
      await db
        .update(studentPortalAccess)
        .set({ isActive: true })
        .where(inArray(studentPortalAccess.id, pending.map((row) => row.accessId)));
      await db.insert(authzAuditLog).values(
        pending.map((row) => ({
          organizationId: match.organizationId,
          action: "portal_activated" as const,
          actorUserId: callerUserId,
          targetUserId: callerUserId,
          scopeId: row.studentId,
          permission: "portal_access:activate",
          details: { studentId: row.studentId, viaCode: true },
        })),
      );
      await invalidateUserAuthCache(callerUserId);
    }
    return { added: pending.length };
  }

  /**
   * Staff revokes one login's access to one student (custody, correction).
   * Flag + timestamp, never delete (hard rule 2). No dedicated audit action
   * exists without an enum migration, so this rides `role_revoked` with the
   * portal permission named — the details carry the reason.
   */
  async revokeLink(
    scope: DataScope,
    actorUserId: string,
    input: { studentId: string; userId: string; reason?: string },
  ) {
    const [row] = await db
      .select({ accessId: studentPortalAccess.id })
      .from(studentPortalAccess)
      .innerJoin(students, eq(studentPortalAccess.studentId, students.id))
      .where(
        and(
          eq(studentPortalAccess.userId, input.userId),
          eq(studentPortalAccess.studentId, input.studentId),
          scopeWhere([scope], ACCESS_SCOPE_COLUMNS),
        ),
      )
      .limit(1);
    if (!row) return null;

    await db
      .update(studentPortalAccess)
      .set({ isActive: false, revokedAt: new Date() })
      .where(eq(studentPortalAccess.id, row.accessId));

    await db.insert(authzAuditLog).values({
      organizationId: scope.organizationId,
      action: "role_revoked",
      actorUserId,
      targetUserId: input.userId,
      scopeId: input.studentId,
      permission: "portal_access:revoke",
      details: { studentId: input.studentId, reason: input.reason ?? null },
    });
    await invalidateUserAuthCache(input.userId);

    return true;
  }

  /**
   * A child stopped (left, or their record was deactivated): every live link
   * to them switches off, `revokedAt` left empty so a rejoin can switch it back
   * on. Pending links are already off and stay as they are. One audit row per
   * paused login, which is what `resumeForStudent` reads to know which links
   * were signed in before.
   *
   * Runs inside the caller's transaction and returns the logins it touched;
   * the caller clears their auth cache once the transaction has committed, so
   * a read in between cannot cache the old answer again.
   */
  async pauseForStudent(
    tx: Tx,
    organizationId: string,
    actorUserId: string | null,
    studentId: string,
    reason: string,
  ): Promise<string[]> {
    const paused = await tx
      .update(studentPortalAccess)
      .set({ isActive: false })
      .where(
        and(
          eq(studentPortalAccess.studentId, studentId),
          eq(studentPortalAccess.isActive, true),
          isNull(studentPortalAccess.revokedAt),
        ),
      )
      .returning({ userId: studentPortalAccess.userId });
    if (paused.length === 0) return [];
    await tx.insert(authzAuditLog).values(
      paused.map((row) => ({
        organizationId,
        action: "role_revoked" as const,
        actorUserId,
        targetUserId: row.userId,
        scopeId: studentId,
        permission: PAUSE_PERMISSION,
        details: { studentId, reason, paused: true },
      })),
    );
    return paused.map((row) => row.userId);
  }

  /**
   * The child rejoined: links paused when they stopped switch back on, but
   * only where nobody revoked them since (`revokedAt` still empty), nothing
   * re-pended them since (a fresh link must be claimed), and the guardian
   * relation is still live with family access allowed. A link that names no
   * guardian counts when a live portal-enabled guardian still has its number.
   *
   * Same transaction and cache contract as `pauseForStudent`.
   */
  async resumeForStudent(
    tx: Tx,
    organizationId: string,
    actorUserId: string | null,
    studentId: string,
  ): Promise<string[]> {
    const candidates = await tx
      .select({
        id: studentPortalAccess.id,
        userId: studentPortalAccess.userId,
        guardianId: studentPortalAccess.guardianId,
        username: user.username,
      })
      .from(studentPortalAccess)
      .innerJoin(user, eq(user.id, studentPortalAccess.userId))
      .where(
        and(
          eq(studentPortalAccess.studentId, studentId),
          eq(studentPortalAccess.isActive, false),
          isNull(studentPortalAccess.revokedAt),
        ),
      );
    if (candidates.length === 0) return [];

    const liveRelations = await tx
      .select({ guardianId: studentGuardians.guardianId, phone: guardians.phone })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(
        and(
          eq(studentGuardians.studentId, studentId),
          isNull(studentGuardians.endedOn),
          eq(studentGuardians.canAccessPortal, true),
        ),
      );

    const resumed: { id: string; userId: string }[] = [];
    for (const row of candidates) {
      const live = row.guardianId
        ? liveRelations.some((rel) => rel.guardianId === row.guardianId)
        : liveRelations.some((rel) => rel.phone === row.username);
      if (!live) continue;
      // The latest thing that happened to this login's link decides: only a
      // pause is undone here. A re-pend or a revoke after it stays as it is.
      const [last] = await tx
        .select({ action: authzAuditLog.action, permission: authzAuditLog.permission })
        .from(authzAuditLog)
        .where(
          and(
            eq(authzAuditLog.organizationId, organizationId),
            eq(authzAuditLog.targetUserId, row.userId),
            eq(authzAuditLog.scopeId, studentId),
          ),
        )
        .orderBy(desc(authzAuditLog.createdAt))
        .limit(1);
      if (last?.permission !== PAUSE_PERMISSION) continue;
      resumed.push({ id: row.id, userId: row.userId });
    }
    if (resumed.length === 0) return [];

    await tx
      .update(studentPortalAccess)
      .set({ isActive: true })
      .where(inArray(studentPortalAccess.id, resumed.map((row) => row.id)));
    await tx.insert(authzAuditLog).values(
      resumed.map((row) => ({
        organizationId,
        action: "portal_activated" as const,
        actorUserId,
        targetUserId: row.userId,
        scopeId: studentId,
        permission: RESUME_PERMISSION,
        details: { studentId, resumed: true },
      })),
    );
    return resumed.map((row) => row.userId);
  }

  /** One student's link rows with the login identifier staff must see. */
  async linkStatus(scope: DataScope, studentId: string) {
    const rows = await db
      .select({
        userId: studentPortalAccess.userId,
        username: user.username,
        guardianId: studentPortalAccess.guardianId,
        isActive: studentPortalAccess.isActive,
        revokedAt: studentPortalAccess.revokedAt,
      })
      .from(studentPortalAccess)
      .innerJoin(students, eq(studentPortalAccess.studentId, students.id))
      .innerJoin(user, eq(studentPortalAccess.userId, user.id))
      .where(
        and(
          eq(studentPortalAccess.studentId, studentId),
          scopeWhere([scope], ACCESS_SCOPE_COLUMNS),
        ),
      );
    const userIds = rows.map((row) => row.userId);
    const credentialed = new Set(
      userIds.length === 0
        ? []
        : await db
            .select({ userId: account.userId })
            .from(account)
            .where(
              and(
                inArray(account.userId, userIds),
                eq(account.providerId, "credential"),
              ),
            )
            .then((found) => found.map((entry) => entry.userId)),
    );
    // The open code at this organisation, so the row can say "code sent, till …".
    const codes =
      userIds.length === 0
        ? []
        : await db
            .select({ userId: familyJoinCodes.userId, expiresAt: familyJoinCodes.expiresAt })
            .from(familyJoinCodes)
            .where(
              and(
                inArray(familyJoinCodes.userId, userIds),
                eq(familyJoinCodes.organizationId, scope.organizationId),
                isNull(familyJoinCodes.usedAt),
                isNull(familyJoinCodes.revokedAt),
                gt(familyJoinCodes.expiresAt, new Date()),
                sql`${familyJoinCodes.failedAttempts} < ${FAMILY_CODE_MAX_TRIES}`,
              ),
            );
    const codeUntil = new Map(codes.map((row) => [row.userId, row.expiresAt.toISOString()]));
    return rows.map((row) => ({
      userId: row.userId,
      username: row.username ?? "",
      guardianId: row.guardianId,
      isActive: row.isActive,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      hasCredential: credentialed.has(row.userId),
      codeExpiresAt: codeUntil.get(row.userId) ?? null,
    }));
  }
}

export const portalAccessService = new PortalAccessService();
