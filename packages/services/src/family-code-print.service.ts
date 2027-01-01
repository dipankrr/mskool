import type {
  FamilyCodeChild,
  FamilyCodeList,
  FamilyCodePrint,
  FamilyCodePrintInput,
  FamilyCodeRow,
  FamilyCodeStrip,
  FamilyCodeStripInput,
  FamilySlipLook,
  MadeFamilyCode,
} from "@repo/contracts";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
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
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { FAMILY_APP_URL } from "./family-app-link";
import { renderFamilySlips, type FamilySlip } from "./family-code-documents/render";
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
/** A class of a session, or named students in the order given. */
type Target = ClassPick | { studentIds: string[] };
type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Family = FamilyCodeRow & {
  userId: string | null;
  /** Children here with no live link yet: the print makes a pending one. */
  unlinked: { studentId: string; guardianId: string }[];
};

const fullName = (row: { firstName: string; middleName?: string | null; lastName: string | null }) =>
  [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");

/** The calendar day in India a moment falls on. */
const indiaDay = (at: Date) => new Date(at.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

export const familyAppQr = () => QRCode.toString(FAMILY_APP_URL, { type: "svg", margin: 0, errorCorrectionLevel: "M" });

export class FamilyCodePrintService {
  /** Reads only. Students from another branch, or not current, are simply not there. */
  async families(scope: DataScope, target: Target): Promise<{ families: Family[]; missing: FamilyCodeList["missing"] }> {
    const schoolId = requireSchoolId(scope);

    // Every current student of the branch this session: the class picks from
    // it, and brothers and sisters in other classes are named from it.
    const pick = "studentIds" in target ? null : target;
    const enrolled = !pick ? await this.branchStudents(scope, schoolId) : await db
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
    const picked = !pick
      ? (target as { studentIds: string[] }).studentIds.flatMap((id) => childOf.get(id) ?? [])
      : enrolled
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

  /** Every current student of the branch, whatever their class: the admission slip names its own. */
  private async branchStudents(scope: DataScope, schoolId: string) {
    const rows = await db
      .select({
        studentId: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
      })
      .from(students)
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
        ),
      );
    return rows.map((row) => ({
      ...row,
      classId: null as string | null,
      className: null as string | null,
      sectionId: null as string | null,
      sectionName: null as string | null,
      rollNumber: null as string | null,
    }));
  }

  /** Codes that still open something, per login, at this organisation. */
  private openCodes(ex: Executor, organizationId: string, userIds: string[]) {
    return ex
      .select({ userId: familyJoinCodes.userId, expiresAt: familyJoinCodes.expiresAt, codeHash: familyJoinCodes.codeHash })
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

  /**
   * A working code for each family that needs one, by phone. A code the caller
   * sends back is used again while it still works. A family whose code is out
   * keeps it unless `replaceOpen`; joined families are passed over. Neither
   * is in the answer.
   */
  async issue(
    scope: DataScope,
    actorUserId: string,
    families: Family[],
    options: { replaceOpen: boolean; made?: MadeFamilyCode[] },
  ): Promise<Map<string, { code: string; until: string }>> {
    const known = new Map((options.made ?? []).map((row) => [row.phone, row.code]));
    const wanted = families.filter(
      (row) => row.state === "new" || (row.state === "code" && (options.replaceOpen || known.has(row.phone))),
    );
    const out = new Map<string, { code: string; until: string }>();
    if (wanted.length === 0) return out;

    const loginOf = new Map(wanted.filter((row) => row.userId).map((row) => [row.phone, row.userId!]));
    for (let start = 0; start < wanted.length; start += BATCH) {
      await Promise.all(
        wanted.slice(start, start + BATCH).map(async (family) => {
          // One after another: the first link may create the login.
          for (const child of family.unlinked) {
            const link = await portalAccessService.ensureLink(scope, actorUserId, { ...child, phone: family.phone });
            if (link) loginOf.set(family.phone, link.userId);
          }
        }),
      );
    }
    const familyOf = new Map(wanted.flatMap((row) => (loginOf.has(row.phone) ? [[loginOf.get(row.phone)!, row] as const] : [])));
    const ids = [...familyOf.keys()];
    if (ids.length === 0) return out;

    const expiresAt = familyCodeExpiry();
    await db.transaction(async (tx) => {
      // Two people printing one class: the second waits here, then finds the
      // first one's codes and leaves them alone.
      await tx.select({ id: user.id }).from(user).where(inArray(user.id, ids)).orderBy(user.id).for("update");
      const open = new Map((await this.openCodes(tx, scope.organizationId, ids)).map((row) => [row.userId, row]));
      const make = new Map<string, string>();
      for (const [userId, family] of familyOf) {
        const current = open.get(userId);
        const again = known.get(family.phone);
        if (current && again && current.codeHash === hashFamilyCode(userId, again)) {
          out.set(family.phone, { code: again, until: indiaDay(current.expiresAt) });
        } else if (!current || options.replaceOpen) {
          make.set(userId, newFamilyCode());
        }
      }
      if (make.size === 0) return;
      const makeIds = [...make.keys()];
      await tx
        .update(familyJoinCodes)
        .set({ revokedAt: new Date() })
        .where(
          and(
            inArray(familyJoinCodes.userId, makeIds),
            eq(familyJoinCodes.organizationId, scope.organizationId),
            isNull(familyJoinCodes.usedAt),
            isNull(familyJoinCodes.revokedAt),
          ),
        );
      await tx.insert(familyJoinCodes).values(
        makeIds.map((userId) => ({
          organizationId: scope.organizationId,
          userId,
          codeHash: hashFamilyCode(userId, make.get(userId)!),
          expiresAt,
          createdBy: actorUserId,
        })),
      );
      await tx.insert(authzAuditLog).values(
        makeIds.map((userId) => {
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
      for (const [userId, code] of make) out.set(familyOf.get(userId)!.phone, { code, until: indiaDay(expiresAt) });
    });
    return out;
  }

  /** Makes the codes and draws the slips. The codes exist only in what this returns. */
  async print(scope: DataScope, actorUserId: string, input: FamilyCodePrintInput): Promise<FamilyCodePrint> {
    const asked = new Set(input.phones);
    const { families } = await this.families(scope, input.pick);
    // Everything that can fail on its own comes before a code is replaced.
    const [school, appQrSvg] = await Promise.all([this.school(scope), familyAppQr()]);
    const chosen = families.filter((row) => asked.has(row.phone));
    const codes = await this.issue(scope, actorUserId, chosen, input);
    const printed = chosen.filter((row) => codes.has(row.phone));
    if (printed.length === 0) {
      throw refuse("CONFLICT", "These parents have joined or already have a code. Refresh the list and try again.");
    }
    // A reprint can mix codes a day apart: the slips promise the earliest.
    const until = [...codes.values()].map((row) => row.until).sort()[0]!;
    const rendered = renderFamilySlips({
      school,
      slips: printed.map((row) => ({ ...row, code: codes.get(row.phone)!.code })),
      until,
      today: todayInIst(),
      appQrSvg,
      look: input.look,
    });
    const first = printed[0]!.children[0]!;
    return {
      ...rendered,
      fileName: fileNameOf("Family codes", first.className, input.pick.sectionId ? first.sectionName : null),
      skipped: asked.size - printed.length,
      codes: printed.map((row) => ({ phone: row.phone, code: codes.get(row.phone)!.code })),
    };
  }

  /**
   * The code just made from a parent's row (`issueCode`) as one roll strip.
   * Reads only: a code that isn't this parent's open one is refused, never
   * replaced. It names the one child it was made for.
   */
  async strip(scope: DataScope, input: FamilyCodeStripInput): Promise<FamilyCodeStrip> {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select({
        phone: guardians.phone,
        parentFirst: guardians.firstName,
        parentLast: guardians.lastName,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        language: schools.parentMessageLanguage,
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
    if (!row) throw refuse("NOT_FOUND", "That parent is not linked to this student.");
    const phone = normalizePhone(row.phone);
    const [login] = phone ? await db.select({ id: user.id }).from(user).where(eq(user.username, phone)) : [];
    const open = login ? await this.openCodes(db, scope.organizationId, [login.id]) : [];
    const current = open.find((one) => one.codeHash === hashFamilyCode(one.userId, input.code));
    if (!phone || !current) throw refuse("CONFLICT", "This code no longer works. Make a new one, then print it.");

    const [[place], school, appQrSvg] = await Promise.all([
      db
        .select({ className: classes.name, sectionName: sections.name, rollNumber: studentEnrollments.rollNumber })
        .from(studentEnrollments)
        .innerJoin(academicYears, eq(academicYears.id, studentEnrollments.academicYearId))
        .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .where(
          and(
            eq(studentEnrollments.studentId, input.studentId),
            eq(studentEnrollments.organizationId, scope.organizationId),
            eq(studentEnrollments.schoolId, schoolId),
          ),
        )
        .orderBy(desc(academicYears.isCurrent), desc(academicYears.startDate))
        .limit(1),
      this.school(scope),
      familyAppQr(),
    ]);
    const { html, width, height } = renderFamilySlips({
      school,
      slips: [
        {
          parentName: fullName({ firstName: row.parentFirst, lastName: row.parentLast }),
          phone,
          code: input.code,
          children: [
            { name: fullName(row), className: place?.className ?? null, sectionName: place?.sectionName ?? null, rollNumber: place?.rollNumber ?? null },
          ],
          // A code from the parent's row always ends in choosing a password, as its message says.
          hasPassword: false,
        },
      ],
      until: indiaDay(current.expiresAt),
      today: todayInIst(),
      appQrSvg,
      look: { language: row.language === "bn" ? "bn" : "en", perSheet: 8, colour: false, features: true, list: false, paper: input.paper },
    });
    return { html, width, height, fileName: fileNameOf("Family code", row.admissionNumber) };
  }

  /** A sheet in the chosen look with made-up families. Makes nothing. */
  async preview(scope: DataScope, look: FamilySlipLook): Promise<{ html: string; width: number; height: number }> {
    const [school, appQrSvg] = await Promise.all([this.school(scope), familyAppQr()]);
    const bn = look.language === "bn";
    const child = (name: string, roll: string, section = "A") => ({ name, className: "Class 3", sectionName: section, rollNumber: roll });
    const samples: FamilySlip["children"][] = [
      [child(bn ? "রিয়া দাস" : "Riya Das", "1")],
      [child(bn ? "অর্ক সেন" : "Arka Sen", "2"), child(bn ? "মৌ সেন" : "Mou Sen", "14", "B")],
      [child(bn ? "আয়েশা খাতুন" : "Ayesha Khatun", "3")],
    ];
    const parents = bn ? ["মিতা দাস", "সুমন সেন", "রহিমা খাতুন"] : ["Mita Das", "Suman Sen", "Rahima Khatun"];
    return renderFamilySlips({
      school,
      slips: Array.from({ length: look.paper ? 1 : look.perSheet }, (_, i) => ({
        parentName: parents[i % 3]!,
        phone: "9876543210",
        code: null,
        children: samples[i % 3]!,
        hasPassword: false,
      })),
      until: indiaDay(familyCodeExpiry()),
      today: todayInIst(),
      appQrSvg,
      look: { ...look, list: false },
    });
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
