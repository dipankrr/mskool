import { invalidateUserAuthCache } from "@repo/authz";
import { db } from "@repo/db";
import {
  authzAuditLog,
  roleAssignments,
  sectionTeacherAssignments as STA,
  staff,
} from "@repo/db/schema";
import { and, eq, gt, inArray, isNull, or, type SQL } from "drizzle-orm";

import { lockTimetables, takeOffTimetable } from "./timetable-teaching";

/**
 * ASSIGNING IS THE ACCESS (ADR-068, option A).
 *
 * A teaching assignment is the timetable fact (ADR-012); the permission check
 * still reads only role grants (`can()` is untouched). This service keeps the
 * two in step: for every (person, section) the open assignments decide which
 * SECTION-level teacher grants exist —
 *
 *   - any class teacher row → one `class_teacher` grant at the section;
 *   - any subject row       → one `subject_teacher` grant at the section
 *     (the subject gate, ADR-029a, still limits WHICH subjects);
 *   - no rows               → those grants are revoked.
 *
 * A grant's `expiresAt` is the assignment's end when every row has one (a
 * substitute), so access ends on time without a job. The auth cache is
 * cleared on every change: access moves immediately, not in five minutes.
 *
 * `effectiveTo` is EXCLUSIVE (ADR-068): ending today sets today, so the row
 * stops counting now; a substitute "until 28 Nov" is stored as 29 Nov.
 *
 * Hand-made class/subject teacher grants are refused by role.service, so the
 * only writer of section-level teacher grants is this service.
 */

const TEACHER_ROLES = ["class_teacher", "subject_teacher"] as const;
type TeacherRole = (typeof TEACHER_ROLES)[number];

/** Today as a UTC date, the clock `effective_from`'s CURRENT_DATE uses. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** An assignment that counts today. */
export function assignmentIsCurrent(today: string = todayUtc()): SQL {
  return or(isNull(STA.effectiveTo), gt(STA.effectiveTo, today))!;
}

function endOf(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export class AssignmentAccessService {
  /**
   * Brings one person's teacher grants on one section in line with their
   * current assignments there. Safe to call any number of times.
   */
  async syncSection(
    organizationId: string,
    userId: string,
    sectionId: string,
    actorUserId: string | null,
  ): Promise<void> {
    await this.syncSections(organizationId, [{ userId, sectionId }], actorUserId);
  }

  /**
   * The same for many (person, section) pairs in a fixed number of statements:
   * publishing a timetable can touch hundreds at once (ADR-104).
   */
  async syncSections(
    organizationId: string,
    pairs: readonly { userId: string; sectionId: string }[],
    actorUserId: string | null,
  ): Promise<void> {
    if (pairs.length === 0) return;
    const keyOf = (p: { userId: string | null; sectionId: string }) => `${p.userId}|${p.sectionId}`;
    const wanted = new Map(pairs.map((p) => [keyOf(p), p]));
    const userIds = [...new Set(pairs.map((p) => p.userId))];
    const sectionIds = [...new Set(pairs.map((p) => p.sectionId))];
    const today = todayUtc();
    const rows = await db
      .select({ userId: staff.userId, sectionId: STA.sectionId, role: STA.role, effectiveTo: STA.effectiveTo })
      .from(STA)
      .innerJoin(staff, eq(STA.staffId, staff.id))
      .where(
        and(
          eq(STA.organizationId, organizationId),
          inArray(STA.sectionId, sectionIds),
          inArray(staff.userId, userIds),
          eq(staff.status, "active"),
          assignmentIsCurrent(today),
        ),
      );
    const held = await db
      .select({
        id: roleAssignments.id,
        userId: roleAssignments.userId,
        sectionId: roleAssignments.scopeId,
        roleType: roleAssignments.roleType,
        expiresAt: roleAssignments.expiresAt,
      })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.organizationId, organizationId),
          inArray(roleAssignments.userId, userIds),
          eq(roleAssignments.scopeType, "section"),
          inArray(roleAssignments.scopeId, sectionIds),
          inArray(roleAssignments.roleType, [...TEACHER_ROLES]),
          isNull(roleAssignments.revokedAt),
        ),
      );
    const group = <R extends { userId: string | null; sectionId: string }>(list: R[], role: (r: R) => string) => {
      const out = new Map<string, R[]>();
      for (const r of list) {
        const key = `${keyOf(r)}|${role(r)}`;
        out.set(key, [...(out.get(key) ?? []), r]);
      }
      return out;
    };
    const rowsBy = group(rows, (r) => r.role);
    const heldBy = group(held, (r) => r.roleType);

    const revoke: string[] = [];
    const expiry = new Map<number | null, string[]>();
    const grants: (typeof roleAssignments.$inferInsert)[] = [];
    const audit: (typeof authzAuditLog.$inferInsert)[] = [];
    const changed = new Set<string>();
    for (const [pairKey, { userId, sectionId }] of wanted) {
      for (const role of TEACHER_ROLES) {
        const mine = rowsBy.get(`${pairKey}|${role}`) ?? [];
        const have = heldBy.get(`${pairKey}|${role}`) ?? [];
        const [keep, ...extra] = have;
        const note = {
          organizationId,
          actorUserId,
          targetUserId: userId,
          roleType: role,
          scopeType: "section" as const,
          scopeId: sectionId,
          details: { via: "teaching_assignment" },
        };
        if (mine.length === 0) {
          if (!keep) continue;
          revoke.push(...have.map((g) => g.id));
          audit.push({ ...note, action: "role_revoked", permission: "teacher_assignment:update" });
          changed.add(userId);
          continue;
        }
        const open = mine.some((row) => row.effectiveTo === null);
        const last = mine
          .map((row) => row.effectiveTo)
          .filter((date): date is string => Boolean(date))
          .sort()
          .at(-1);
        const expiresAt = open || !last ? null : endOf(last);
        if (extra.length > 0) {
          revoke.push(...extra.map((g) => g.id));
          changed.add(userId);
        }
        if (keep) {
          const until = expiresAt?.getTime() ?? null;
          if ((keep.expiresAt?.getTime() ?? null) !== until) {
            expiry.set(until, [...(expiry.get(until) ?? []), keep.id]);
            changed.add(userId);
          }
          continue;
        }
        grants.push({ userId, organizationId, roleType: role, scopeType: "section", scopeId: sectionId, expiresAt, grantedBy: actorUserId });
        audit.push({ ...note, action: "role_granted", permission: "teacher_assignment:create" });
        changed.add(userId);
      }
    }

    if (revoke.length > 0) {
      await db
        .update(roleAssignments)
        .set({ revokedAt: new Date(), revokedBy: actorUserId })
        .where(inArray(roleAssignments.id, revoke));
    }
    for (const [until, ids] of expiry) {
      await db
        .update(roleAssignments)
        .set({ expiresAt: until === null ? null : new Date(until) })
        .where(inArray(roleAssignments.id, ids));
    }
    if (grants.length > 0) await db.insert(roleAssignments).values(grants);
    if (audit.length > 0) await db.insert(authzAuditLog).values(audit);
    await Promise.all([...changed].map((userId) => invalidateUserAuthCache(userId)));
  }

  /**
   * Every section a staff member's grants touch, brought in line: their
   * current assignments plus any section they still hold a teacher grant on.
   * Runs when someone joins (their first grants) and after bulk changes.
   */
  async syncStaff(
    organizationId: string,
    staffId: string,
    actorUserId: string | null,
  ): Promise<void> {
    const [row] = await db
      .select({ userId: staff.userId })
      .from(staff)
      .where(and(eq(staff.id, staffId), eq(staff.organizationId, organizationId)));
    if (!row?.userId) return;
    const userId = row.userId;

    const assigned = await db
      .selectDistinct({ sectionId: STA.sectionId })
      .from(STA)
      .where(
        and(
          eq(STA.organizationId, organizationId),
          eq(STA.staffId, staffId),
          assignmentIsCurrent(),
        ),
      );
    const granted = await db
      .selectDistinct({ sectionId: roleAssignments.scopeId })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.organizationId, organizationId),
          eq(roleAssignments.userId, userId),
          eq(roleAssignments.scopeType, "section"),
          inArray(roleAssignments.roleType, [...TEACHER_ROLES]),
          isNull(roleAssignments.revokedAt),
        ),
      );
    const sectionIds = new Set([
      ...assigned.map((r) => r.sectionId),
      ...granted.map((r) => r.sectionId),
    ]);
    await this.syncSections(
      organizationId,
      [...sectionIds].map((sectionId) => ({ userId, sectionId })),
      actorUserId,
    );
  }

  /**
   * Ends every current assignment a staff member holds (they are leaving, or
   * moving branch) and takes them off the timetable's periods (ADR-104).
   */
  async endAllForStaff(
    organizationId: string,
    staffId: string,
    schoolId: string,
    actorUserId: string | null,
  ): Promise<number> {
    const today = todayUtc();
    return db.transaction(async (tx) => {
      const branch = { organizationId, schoolId };
      const drafts = await lockTimetables(tx, branch);
      const ended = await tx
        .update(STA)
        .set({ effectiveTo: today })
        .where(
          and(
            eq(STA.organizationId, organizationId),
            eq(STA.staffId, staffId),
            assignmentIsCurrent(today),
          ),
        )
        .returning({ id: STA.id });
      for (const draft of drafts) {
        await takeOffTimetable(tx, branch, draft, { staffId, seat: null, successorId: null }, actorUserId);
      }
      return ended.length;
    });
  }
}

export const assignmentAccessService = new AssignmentAccessService();
