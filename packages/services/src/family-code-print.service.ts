import type {
  FamilyCodeChild,
  FamilyCodeList,
  FamilyCodePrint,
  FamilyCodePrintInput,
  FamilyCodeRow,
} from "@repo/contracts";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  account,
  authzAuditLog,
  classes,
  familyJoinCodes,
  guardians,
  schools,
  sections,
  studentEnrollments,
  studentGuardians,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import QRCode from "qrcode";
import { requireSchoolId } from "./academic.service";
import { APP_STORE_URL } from "./admission-slip.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { renderFamilySlips } from "./family-code-documents/render";
import { fileNameOf } from "./fee-documents/html";
import { feeDocumentsService } from "./fee-documents.service";
import { normalizePhone } from "./phone";
import {
  FAMILY_CODE_MAX_TRIES,
  familyCodeExpiry,
  hashFamilyCode,
  newFamilyCode,
  portalAccessService,
} from "./portal-access.service";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

/**
 * FAMILY CODE SLIPS (ADR-100): the office prints joining codes (ADR-097) for a
 * class, one slip per family login. A family is a phone number: a mother of
 * three gets one slip naming all three.
 *
 * Printing makes the codes, because only hashes are kept. So it leaves out:
 *   - parents who have joined and see every child here;
 *   - parents whose code still works, unless the office asks to replace it;
 *   - children whose access was revoked. A class print must never undo a
 *     custody decision; the parent's own row on the profile can.
 *
 * Office work, addressed at the branch.
 */

/** Links made at a time: each is a handful of queries. */
const BATCH = 8;

type ClassPick = FamilyCodePrintInput["pick"];
type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type Family = FamilyCodeRow & {
  userId: string | null;
  /** Children here with no live link yet: the print makes a pending one. */
  unlinked: { studentId: string; guardianId: string }[];
};

const fullName = (row: { firstName: string; middleName?: string | null; lastName: string | null }) =>
  [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");

export class FamilyCodePrintService {
  private async families(scope: DataScope, pick: ClassPick): Promise<{ families: Family[]; missing: FamilyCodeList["missing"] }> {
    const schoolId = requireSchoolId(scope);

    // Every current student of the branch this session: the class picks from
    // it, and brothers and sisters in other classes are named from it.
    const enrolled = await db
      .select({
        studentId: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        classId: studentEnrollments.classId,
        className: classes.name,
        sectionId: studentEnrollments.sectionId,
        sectionName: sections.name,
        rollNumber: studentEnrollments.rollNumber,
      })
      .from(students)
      .innerJoin(studentEnrollments, eq(studentEnrollments.studentId, students.id))
      .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
          eq(studentEnrollments.organizationId, scope.organizationId),
          eq(studentEnrollments.schoolId, schoolId),
          eq(studentEnrollments.academicYearId, pick.academicYearId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        ),
      )
      .orderBy(asc(classes.numericOrder), asc(classes.name));
    const childOf = new Map<string, FamilyCodeChild>(
      enrolled.map((row) => [
        row.studentId,
        {
          studentId: row.studentId,
          name: fullName(row),
          className: row.className,
          sectionName: row.sectionName,
          rollNumber: row.rollNumber,
        },
      ]),
    );
    const natural = (a: string | null, b: string | null) =>
      (a ?? "\uffff").localeCompare(b ?? "\uffff", undefined, { numeric: true });
    // Section, then roll: the order a class teacher hands them out in.
    const picked = enrolled
      .filter((row) => row.classId === pick.classId && (!pick.sectionId || row.sectionId === pick.sectionId))
      .map((row) => childOf.get(row.studentId)!)
      .sort((a, b) => natural(a.sectionName, b.sectionName) || natural(a.rollNumber, b.rollNumber) || a.name.localeCompare(b.name));
    if (picked.length === 0) return { families: [], missing: [] };

    const relations = await db
      .select({
        studentId: studentGuardians.studentId,
        guardianId: guardians.id,
        firstName: guardians.firstName,
        lastName: guardians.lastName,
        phone: guardians.phone,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(students, eq(students.id, studentGuardians.studentId))
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
          eq(guardians.organizationId, scope.organizationId),
          eq(studentGuardians.canAccessPortal, true),
          isNull(studentGuardians.endedOn),
        ),
      )
      .orderBy(desc(studentGuardians.isPrimary), asc(studentGuardians.createdAt));
    type Relation = (typeof relations)[number];
    const byPhone = new Map<string, Relation[]>();
    const phonesOf = new Map<string, string[]>();
    for (const row of relations) {
      const phone = childOf.has(row.studentId) ? normalizePhone(row.phone) : null;
      if (!phone) continue;
      byPhone.set(phone, [...(byPhone.get(phone) ?? []), row]);
      const known = phonesOf.get(row.studentId) ?? [];
      if (!known.includes(phone)) phonesOf.set(row.studentId, [...known, phone]);
    }

    const phones = [...new Set(picked.flatMap((child) => phonesOf.get(child.studentId) ?? []))];
    const logins = phones.length
      ? await db.select({ id: user.id, username: user.username }).from(user).where(inArray(user.username, phones))
      : [];
    const loginOf = new Map(logins.map((row) => [row.username!, row.id]));
    const userIds = logins.map((row) => row.id);
    const [credentials, links, codes] = userIds.length
      ? await Promise.all([
          db
            .select({ userId: account.userId })
            .from(account)
            .where(and(inArray(account.userId, userIds), eq(account.providerId, "credential"))),
          db
            .select({
              userId: studentPortalAccess.userId,
              studentId: studentPortalAccess.studentId,
              isActive: studentPortalAccess.isActive,
              revokedAt: studentPortalAccess.revokedAt,
            })
            .from(studentPortalAccess)
            .innerJoin(students, eq(students.id, studentPortalAccess.studentId))
            .where(
              and(
                inArray(studentPortalAccess.userId, userIds),
                eq(students.organizationId, scope.organizationId),
                eq(students.schoolId, schoolId),
              ),
            ),
          this.openCodes(db, scope.organizationId, userIds),
        ])
      : [[], [], []];
    const withPassword = new Set(credentials.map((row) => row.userId));
    const linkOf = new Map(links.map((row) => [`${row.userId}|${row.studentId}`, row]));
    const codeUntil = new Map(codes.map((row) => [row.userId, row.expiresAt.toISOString()]));

    const place = new Map(picked.map((child, index) => [child.studentId, index]));
    const families: Family[] = [];
    const covered = new Set<string>();
    for (const phone of phones) {
      const userId = loginOf.get(phone) ?? null;
      const seen = new Set<string>();
      const live = byPhone.get(phone)!.filter((row) => {
        // Two guardians of one child can share a phone: one login, one child.
        if (seen.has(row.studentId)) return false;
        seen.add(row.studentId);
        return !(userId && linkOf.get(`${userId}|${row.studentId}`)?.revokedAt);
      });
      const here = live.filter((row) => place.has(row.studentId));
      if (here.length === 0) continue;
      for (const row of here) covered.add(row.studentId);
      live.sort((a, b) => (place.get(a.studentId) ?? enrolled.length) - (place.get(b.studentId) ?? enrolled.length));

      const hasPassword = Boolean(userId && withPassword.has(userId));
      const joined =
        hasPassword && live.every((row) => linkOf.get(`${userId}|${row.studentId}`)?.isActive === true);
      const codeExpiresAt = userId ? (codeUntil.get(userId) ?? null) : null;
      families.push({
        phone,
        parentName: fullName(here[0]!),
        children: live.map((row) => childOf.get(row.studentId)!),
        state: joined ? "joined" : codeExpiresAt ? "code" : "new",
        codeExpiresAt: joined ? null : codeExpiresAt,
        hasPassword,
        userId,
        unlinked: live
          .filter((row) => !(userId && linkOf.has(`${userId}|${row.studentId}`)))
          .map((row) => ({ studentId: row.studentId, guardianId: row.guardianId })),
      });
    }

    const missing = picked
      .filter((child) => !covered.has(child.studentId))
      .map((child) => ({
        ...child,
        reason: phonesOf.has(child.studentId) ? ("switched_off" as const) : ("no_phone" as const),
      }));
    return { families, missing };
  }

  /** Codes that still open something, per login, at this organisation. */
  private openCodes(ex: Executor, organizationId: string, userIds: string[]) {
    return ex
      .select({ userId: familyJoinCodes.userId, expiresAt: familyJoinCodes.expiresAt })
      .from(familyJoinCodes)
      .where(
        and(
          inArray(familyJoinCodes.userId, userIds),
          eq(familyJoinCodes.organizationId, organizationId),
          isNull(familyJoinCodes.usedAt),
          isNull(familyJoinCodes.revokedAt),
          gt(familyJoinCodes.expiresAt, new Date()),
          lt(familyJoinCodes.failedAttempts, FAMILY_CODE_MAX_TRIES),
        ),
      );
  }

  async list(scope: DataScope, pick: ClassPick): Promise<FamilyCodeList> {
    const { families, missing } = await this.families(scope, pick);
    return {
      families: families.map(({ userId: _userId, unlinked: _unlinked, ...row }) => row),
      missing,
    };
  }

  /** Makes the codes and draws the slips. The codes exist only in the pages returned. */
  async print(scope: DataScope, actorUserId: string, input: FamilyCodePrintInput): Promise<FamilyCodePrint> {
    const asked = new Set(input.phones);
    const { families } = await this.families(scope, input.pick);
    const chosen = families.filter(
      (row) => asked.has(row.phone) && (row.state === "new" || (row.state === "code" && input.replaceOpen)),
    );
    const nothing = () =>
      refuse("CONFLICT", "These parents have joined or already have a code. Refresh the list and try again.");
    if (chosen.length === 0) throw nothing();

    // Everything that can fail on its own comes before a code is replaced.
    const [school, appQrSvg] = await Promise.all([
      this.school(scope),
      QRCode.toString(APP_STORE_URL, { type: "svg", margin: 0, errorCorrectionLevel: "M" }),
    ]);
    const loginOf = new Map(chosen.filter((row) => row.userId).map((row) => [row.phone, row.userId!]));
    for (let start = 0; start < chosen.length; start += BATCH) {
      await Promise.all(
        chosen.slice(start, start + BATCH).map(async (family) => {
          // One after another: the first link may create the login.
          for (const child of family.unlinked) {
            const link = await portalAccessService.ensureLink(scope, actorUserId, {
              ...child,
              phone: family.phone,
            });
            if (link) loginOf.set(family.phone, link.userId);
          }
        }),
      );
    }

    const expiresAt = familyCodeExpiry();
    const codeOf = await db.transaction(async (tx) => {
      const ids = chosen.map((row) => loginOf.get(row.phone)).filter((id): id is string => Boolean(id));
      if (ids.length === 0) return new Map<string, string>();
      // Two people printing one class: the second waits here, then finds the
      // first one's codes and leaves them alone.
      await tx.select({ id: user.id }).from(user).where(inArray(user.id, ids)).orderBy(user.id).for("update");
      const open = input.replaceOpen
        ? new Set<string>()
        : new Set((await this.openCodes(tx, scope.organizationId, ids)).map((row) => row.userId));
      const made = new Map(ids.filter((id) => !open.has(id)).map((id) => [id, newFamilyCode()]));
      if (made.size === 0) return made;
      const madeIds = [...made.keys()];
      await tx
        .update(familyJoinCodes)
        .set({ revokedAt: new Date() })
        .where(
          and(
            inArray(familyJoinCodes.userId, madeIds),
            eq(familyJoinCodes.organizationId, scope.organizationId),
            isNull(familyJoinCodes.usedAt),
            isNull(familyJoinCodes.revokedAt),
          ),
        );
      await tx.insert(familyJoinCodes).values(
        madeIds.map((userId) => ({
          organizationId: scope.organizationId,
          userId,
          codeHash: hashFamilyCode(userId, made.get(userId)!),
          expiresAt,
          createdBy: actorUserId,
        })),
      );
      const familyOf = new Map(chosen.map((row) => [loginOf.get(row.phone), row]));
      await tx.insert(authzAuditLog).values(
        madeIds.map((userId) => {
          const family = familyOf.get(userId)!;
          return {
            organizationId: scope.organizationId,
            action: "portal_code_issued" as const,
            actorUserId,
            targetUserId: userId,
            scopeId: family.children[0]!.studentId,
            permission: "portal_access:activate",
            details: {
              studentIds: family.children.map((child) => child.studentId),
              resetsPassword: family.hasPassword,
              printed: true,
            },
          };
        }),
      );
      return made;
    });

    const slips = chosen.flatMap((family) => {
      const code = codeOf.get(loginOf.get(family.phone) ?? "");
      return code
        ? [{ parentName: family.parentName, phone: family.phone, code, children: family.children, hasPassword: family.hasPassword }]
        : [];
    });
    if (slips.length === 0) throw nothing();

    // The calendar day in India the codes run out on.
    const until = new Date(expiresAt.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const rendered = renderFamilySlips({ school, slips, until, appQrSvg });
    const first = slips[0]!.children[0]!;
    return {
      ...rendered,
      fileName: fileNameOf("Family codes", first.className, input.pick.sectionId ? first.sectionName : null),
      skipped: asked.size - slips.length,
      expiresAt: expiresAt.toISOString(),
    };
  }

  private async school(scope: DataScope) {
    const [row] = await db
      .select({ name: schools.name })
      .from(schools)
      .where(and(eq(schools.id, requireSchoolId(scope)), eq(schools.organizationId, scope.organizationId)));
    if (!row) throw refuse("NOT_FOUND", "School not found.");
    const settings = await feeDocumentsService.getPrintSettings(scope);
    const logo = settings.logoObjectId ? await storageService.getBytes(scope.organizationId, settings.logoObjectId) : null;
    return {
      name: row.name,
      logoDataUri: logo ? `data:${logo.contentType};base64,${Buffer.from(logo.data).toString("base64")}` : null,
    };
  }
}

export const familyCodePrintService = new FamilyCodePrintService();
