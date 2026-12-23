import { beforeAll, describe, expect, it } from "vitest";

/**
 * PRINTED FAMILY CODES (ADR-100), against REAL Postgres:
 *
 *   - one row per phone, naming the picked class's child first, then siblings;
 *   - a print makes working codes and links every child here, so one code
 *     opens them all;
 *   - printing again leaves working codes alone unless told to replace them;
 *   - a revoked child is never re-opened by a class print;
 *   - a joined parent is left out until a new child needs a code;
 *   - two prints at once make one code per family;
 *   - another branch's class gives nothing.
 */

import { db } from "@repo/db";
import {
  academicYears,
  classes,
  familyJoinCodes,
  guardians,
  sections,
  studentEnrollments,
  studentGuardians,
  studentPortalAccess,
  user as userTable,
} from "@repo/db/schema";
import { getOwnedStudentIds, type DataScope } from "@repo/authz";
import { FAMILY_JOIN_MISMATCH, familyCodePrintService, portalAccessService, studentService } from "@repo/services";
import { and, eq, isNull } from "drizzle-orm";
import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = Date.now();
const tail = String(RUN).slice(-8);
const PHONE = { sharma: `91${tail}`, das: `92${tail}`, roy: `93${tail}`, race: `94${tail}` };

/** Phone → code, read off the printed page the way a parent would. */
const codesOn = (html: string) =>
  new Map(
    [...html.matchAll(/<small>Phone<\/small><b>(\d{5}) (\d{5})<\/b>.*?<small>Code<\/small><b>(\d{3}) (\d{3})<\/b>/g)].map(
      (m) => [`${m[1]}${m[2]}`, `${m[3]}${m[4]}`],
    ),
  );

describe("printed family codes (ADR-100)", () => {
  let scope: DataScope;
  let otherScope: DataScope;
  let adminId: string;
  let yearId: string;
  let class3: string;
  let class5: string;
  const kid: Record<string, string> = {};

  const pick = (classId: string) => ({ academicYearId: yearId, classId });
  const row = async (classId: string, phone: string) =>
    (await familyCodePrintService.list(scope, pick(classId))).families.find((f) => f.phone === phone);
  const parent = async (studentId: string, phone: string, firstName: string, canAccessPortal = true) => {
    const [g] = await db
      .insert(guardians)
      .values({ organizationId: scope.organizationId, firstName, lastName: "Parent", phone })
      .returning();
    await db.insert(studentGuardians).values({ studentId, guardianId: g!.id, relation: "mother", canAccessPortal });
    return g!.id;
  };

  beforeAll(async () => {
    const org = await findOrCreateOrganization(`fcp-itg-${RUN}`, "Print Codes Trust");
    await syncDefaultPermissions(org.id);
    const school = await findOrCreateSchool(org.id, "FCP-1", "Print Codes School");
    const other = await findOrCreateSchool(org.id, "FCP-2", "Print Codes Other");
    adminId = (await findOrCreateUser(`fcp-admin-${RUN}`)).id;
    const at = (schoolId: string): DataScope => ({ organizationId: org.id, schoolId, classId: null, sectionId: null });
    scope = at(school.id);
    otherScope = at(other.id);
    const t = { organizationId: org.id, schoolId: school.id };
    const [year] = await db
      .insert(academicYears)
      .values({ ...t, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true })
      .returning();
    yearId = year!.id;
    const [c3, c5] = await db
      .insert(classes)
      .values([
        { ...t, name: "Class 3", numericOrder: 3 },
        { ...t, name: "Class 5", numericOrder: 5 },
      ])
      .returning();
    class3 = c3!.id;
    class5 = c5!.id;
    const [a] = await db
      .insert(sections)
      .values({ ...t, classId: class3, academicYearId: yearId, name: "A" })
      .returning();
    const add = async (key: string, classId: string, roll: string) => {
      const s = await studentService.createStudent(scope, {
        admissionNumber: `FCP-${RUN}-${key}`,
        firstName: key,
        lastName: "Kid",
        dateOfBirth: "2016-04-02",
        gender: "female",
      });
      kid[key] = s.id;
      await db.insert(studentEnrollments).values({
        ...t, studentId: s.id, academicYearId: yearId, classId,
        sectionId: classId === class3 ? a!.id : null, rollNumber: roll, enrollmentStatus: "studying",
      });
    };
    await add("Riya", class3, "10");
    await add("Arun", class3, "2");
    await add("Older", class5, "1");
    await add("Quiet", class3, "3");
    await add("Off", class3, "4");
    await add("Race", class5, "2");
    // The Sharmas: Riya in 3, Older in 5; the number is typed two ways, and both parents share it.
    await parent(kid.Riya!, `+91 ${PHONE.sharma.slice(0, 5)} ${PHONE.sharma.slice(5)}`, "Neha");
    await parent(kid.Riya!, PHONE.sharma, "Raj");
    await parent(kid.Older!, PHONE.sharma, "Neha");
    await parent(kid.Arun!, PHONE.das, "Mita");
    await parent(kid.Off!, PHONE.roy, "Off", false);
    await parent(kid.Race!, PHONE.race, "Race");
  });

  it("lists one row per phone in roll order, and who has no phone", async () => {
    const list = await familyCodePrintService.list(scope, pick(class3));
    expect(list.families.map((f) => [f.phone, f.state, f.children.map((c) => c.name)])).toEqual([
      [PHONE.das, "new", ["Arun Kid"]],
      [PHONE.sharma, "new", ["Riya Kid", "Older Kid"]],
    ]);
    expect(list.missing.map((m) => [m.name, m.reason])).toEqual([
      ["Quiet Kid", "no_phone"],
      ["Off Kid", "no_phone"],
    ]);
    // Reading makes nothing.
    expect(await db.select().from(userTable).where(eq(userTable.username, PHONE.sharma))).toHaveLength(0);
  });

  it("prints a code that opens every child here, and leaves working codes alone after", async () => {
    const both = [PHONE.das, PHONE.sharma];
    const first = await familyCodePrintService.print(scope, adminId, { pick: pick(class3), phones: both, replaceOpen: false });
    expect(first).toMatchObject({ slips: 2, sheets: 1, skipped: 0 });
    const codes = codesOn(first.html);
    expect([...codes.keys()]).toEqual(both);
    expect((await row(class3, PHONE.sharma))!.state).toBe("code");
    // The brother's class sees the same open code.
    expect((await row(class5, PHONE.sharma))!.state).toBe("code");

    await expect(
      familyCodePrintService.print(scope, adminId, { pick: pick(class3), phones: both, replaceOpen: false }),
    ).rejects.toThrow(/already have a code/i);

    const out = await portalAccessService.join({ phone: PHONE.sharma, code: codes.get(PHONE.sharma)!, password: "PrintPass1!" });
    expect(out).toMatchObject({ firstJoin: true, students: 2 });
    expect(await row(class3, PHONE.sharma)).toMatchObject({ state: "joined", hasPassword: true });
  });

  it("replaces a working code only when asked; a joined parent is still left out", async () => {
    const again = await familyCodePrintService.print(scope, adminId, {
      pick: pick(class3), phones: [PHONE.das, PHONE.sharma], replaceOpen: true,
    });
    expect(again).toMatchObject({ slips: 1, skipped: 1 });
    const open = await db
      .select()
      .from(familyJoinCodes)
      .innerJoin(userTable, eq(userTable.id, familyJoinCodes.userId))
      .where(and(eq(userTable.username, PHONE.das), isNull(familyJoinCodes.revokedAt)));
    expect(open).toHaveLength(1);
  });

  it("a class print never re-opens a revoked child", async () => {
    const [login] = await db.select().from(userTable).where(eq(userTable.username, PHONE.das));
    await portalAccessService.revokeLink(scope, adminId, { studentId: kid.Arun!, userId: login!.id, reason: "Custody test" });
    const list = await familyCodePrintService.list(scope, pick(class3));
    expect(list.families.some((f) => f.phone === PHONE.das)).toBe(false);
    expect(list.missing.find((m) => m.name === "Arun Kid")?.reason).toBe("switched_off");
    await expect(
      familyCodePrintService.print(scope, adminId, { pick: pick(class3), phones: [PHONE.das], replaceOpen: true }),
    ).rejects.toThrow(/already have a code/i);
    const [link] = await db.select().from(studentPortalAccess).where(eq(studentPortalAccess.studentId, kid.Arun!));
    expect(link!.revokedAt).not.toBeNull();
  });

  it("a joined parent with a new child gets a code that adds it", async () => {
    await parent(kid.Quiet!, PHONE.sharma, "Neha");
    expect(await row(class3, PHONE.sharma)).toMatchObject({ state: "new", hasPassword: true });
    const out = await familyCodePrintService.print(scope, adminId, {
      pick: pick(class3), phones: [PHONE.sharma], replaceOpen: false,
    });
    expect(out.html).toContain("Add another child");
    const [login] = await db.select().from(userTable).where(eq(userTable.username, PHONE.sharma));
    await expect(
      portalAccessService.redeemCode(login!.id, { code: codesOn(out.html).get(PHONE.sharma)! }),
    ).resolves.toEqual({ added: 1 });
    expect(await getOwnedStudentIds(login!.id)).toHaveLength(3);
  });

  it("two prints at once make one code", async () => {
    // The login first, so both prints start from the same place.
    await portalAccessService.ensureLink(scope, adminId, { studentId: kid.Race!, phone: PHONE.race });
    const go = () => familyCodePrintService.print(scope, adminId, { pick: pick(class5), phones: [PHONE.race], replaceOpen: false });
    const results = await Promise.allSettled([go(), go()]);
    const done = results.filter((r) => r.status === "fulfilled");
    expect(done).toHaveLength(1);
    const code = codesOn(done[0]!.value.html).get(PHONE.race)!;
    await expect(portalAccessService.join({ phone: PHONE.race, code, password: "PrintPass2!" })).resolves.toMatchObject({ firstJoin: true });
    await expect(portalAccessService.join({ phone: PHONE.race, code, password: "PrintPass2!" })).rejects.toThrow(FAMILY_JOIN_MISMATCH);
  });

  it("another branch sees none of it", async () => {
    await expect(familyCodePrintService.list(otherScope, pick(class3))).resolves.toEqual({ families: [], missing: [] });
  });
});
