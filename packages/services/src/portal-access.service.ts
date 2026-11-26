import { requireSchoolId } from "./academic.service";
import { normalizePhone } from "./phone";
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
  guardians,
  studentGuardians,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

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

/**
 * The claim refusal, shared by every public trio check (ADR-037). One
 * message for unknown phone, no link, wrong admission number, wrong DOB,
 * inactive student — disambiguating any of them would let a caller probe
 * which half they got right.
 */
export const CLAIM_MISMATCH =
  "Those details do not match our records. Check the phone number, admission number, and date of birth.";

async function hasCredentialAccount(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .limit(1);
  return Boolean(row);
}

/**
 * Which second step the sign-in form shows (ADR-037 follow-up). Unknown or
 * malformed digits answer `setup` — the claim fails closed for them, so the
 * form shape reveals nothing an attacker can use beyond what the password
 * prompt itself already says (that a login exists here).
 */
export async function portalCredentialState(rawPhone: string): Promise<"password" | "setup"> {
  const digits = normalizePhone(rawPhone);
  if (!digits) return "setup";
  const [login] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.username, digits))
    .limit(1);
  if (!login) return "setup";
  return (await hasCredentialAccount(login.id)) ? "password" : "setup";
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
 *   - **claim** — phone + admission-no + DOB sets (or re-sets) the
 *     password from home; uniform refusal, sessions revoked on reset.
 *   - **verifyLink** — the nth kid's proof for a signed-in login.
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
   * The parent activates it from home via `claim` / `verifyLink`.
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
   * First claim AND forgot-reset, one shape (ADR-037). No credential yet →
   * sets the first password and activates the trio-matching pending links.
   * Credential exists → the same trio re-sets it (every session revoked).
   * Anything else → the uniform refusal. Cross-org by construction: the
   * trio is matched wherever the links point.
   */
  async claim(input: {
    phone: string;
    admissionNumber: string;
    dateOfBirth: string;
    password: string;
  }) {
    const digits = normalizePhone(input.phone);
    if (!digits) throw new Error(CLAIM_MISMATCH);

    const [login] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.username, digits))
      .limit(1);
    if (!login) throw new Error(CLAIM_MISMATCH);

    // Copy-paste from paper slips and PDFs trails whitespace; the number on
    // file has none. Trim here (not in the contract) so a pasted trio never
    // fails closed on an invisible space.
    const admissionNumber = input.admissionNumber.trim();
    const candidates = await db
      .select({
        accessId: studentPortalAccess.id,
        isActive: studentPortalAccess.isActive,
        revokedAt: studentPortalAccess.revokedAt,
        organizationId: students.organizationId,
        studentId: students.id,
      })
      .from(studentPortalAccess)
      .innerJoin(students, eq(studentPortalAccess.studentId, students.id))
      .where(
        and(
          eq(studentPortalAccess.userId, login.id),
          eq(students.admissionNumber, admissionNumber),
          eq(students.dateOfBirth, input.dateOfBirth),
          eq(students.status, "active"),
        ),
      );
    // Revoked stays revoked: only pending-or-active links count, so a
    // custody-revoked row can never be re-armed by guessing the trio.
    const usable = candidates.filter((row) => !row.revokedAt);
    if (usable.length === 0) throw new Error(CLAIM_MISMATCH);

    const firstClaim = !(await hasCredentialAccount(login.id));
    await setUserPassword(login.id, input.password);

    const pendingIds = usable.filter((row) => !row.isActive).map((row) => row.accessId);
    if (pendingIds.length > 0) {
      await db
        .update(studentPortalAccess)
        .set({ isActive: true })
        .where(inArray(studentPortalAccess.id, pendingIds));
    }

    if (firstClaim) {
      await db.insert(authzAuditLog).values({
        organizationId: usable[0]!.organizationId,
        action: "portal_activated",
        actorUserId: login.id,
        targetUserId: login.id,
        scopeId: usable[0]!.studentId,
        permission: "portal_access:activate",
        details: {
          claimed: true,
          studentIds: usable.map((row) => row.studentId),
        },
      });
    } else {
      await db
        .update(user)
        .set({ mustChangePassword: false })
        .where(eq(user.id, login.id));
      await revokeUserSessions(login.id);
      await db.insert(authzAuditLog).values({
        organizationId: usable[0]!.organizationId,
        action: "portal_password_reset",
        actorUserId: login.id,
        targetUserId: login.id,
        scopeId: usable[0]!.studentId,
        permission: "portal_access:reset_password",
        details: { studentIds: usable.map((row) => row.studentId), viaClaim: true },
      });
    }
    await invalidateUserAuthCache(login.id);

    return {
      userId: login.id,
      activatedStudentIds: usable.map((row) => row.studentId),
    };
  }

  /**
   * Second-kid (and nth-kid) proof for a signed-in login (ADR-037). The
   * caller names a PENDING link of their own and that kid's pair — no
   * password change, ever. Nothing leaks: missing link and wrong pair are
   * the same uniform refusal.
   */
  async verifyLink(
    callerUserId: string,
    input: { studentId: string; admissionNumber: string; dateOfBirth: string },
  ) {
    const admissionNumber = input.admissionNumber.trim();
    const [match] = await db
      .select({
        accessId: studentPortalAccess.id,
        organizationId: students.organizationId,
      })
      .from(studentPortalAccess)
      .innerJoin(students, eq(studentPortalAccess.studentId, students.id))
      .where(
        and(
          eq(studentPortalAccess.userId, callerUserId),
          eq(studentPortalAccess.studentId, input.studentId),
          eq(studentPortalAccess.isActive, false),
          isNull(studentPortalAccess.revokedAt),
          eq(students.admissionNumber, admissionNumber),
          eq(students.dateOfBirth, input.dateOfBirth),
          eq(students.status, "active"),
        ),
      )
      .limit(1);
    if (!match) throw new Error(CLAIM_MISMATCH);

    await db
      .update(studentPortalAccess)
      .set({ isActive: true })
      .where(eq(studentPortalAccess.id, match.accessId));

    await db.insert(authzAuditLog).values({
      organizationId: match.organizationId,
      action: "portal_activated",
      actorUserId: callerUserId,
      targetUserId: callerUserId,
      scopeId: input.studentId,
      permission: "portal_access:activate",
      details: { studentId: input.studentId, verified: true },
    });
    await invalidateUserAuthCache(callerUserId);

    return true;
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
    return rows.map((row) => ({
      userId: row.userId,
      username: row.username ?? "",
      guardianId: row.guardianId,
      isActive: row.isActive,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      hasCredential: credentialed.has(row.userId),
    }));
  }
}

export const portalAccessService = new PortalAccessService();
