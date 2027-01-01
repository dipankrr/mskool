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
import type { FamilySlipLook } from "@repo/contracts";
import { getOwnedStudentIds, type DataScope } from "@repo/authz";
import { FAMILY_JOIN_MISMATCH, admissionSlipService, familyCodePrintService, portalAccessService, studentService } from "@repo/services";
import { and, eq, isNull } from "drizzle-orm";
import { findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = Date.now();
const LOOK: FamilySlipLook = { language: "en", perSheet: 8, colour: false, features: true, list: false };
const tail = String(RUN).slice(-8);
const PHONE = { sharma: `91${tail}`, das: `92${tail}`, roy: `93${tail}`, race: `94${tail}`, fresh: `95${tail}`, slip: `96${tail}` };

const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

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
    await add("Fresh", class5, "3");
    await parent(kid.Fresh!, PHONE.fresh, "Fresh");
    await add("Slip1", class5, "4");
    await add("Slip2", class5, "5");
    await parent(kid.Slip1!, PHONE.slip, "Slip");
    await parent(kid.Slip2!, PHONE.slip, "Slip");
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
    const first = await familyCodePrintService.print(scope, adminId, { pick: pick(class3), phones: both, look: LOOK, replaceOpen: false });
    expect(first).toMatchObject({ slips: 2, sheets: 1, skipped: 0 });
    const codes = codesOn(first.html);
    expect([...codes.keys()]).toEqual(both);
    expect((await row(class3, PHONE.sharma))!.state).toBe("code");
    // The brother's class sees the same open code.
    expect((await row(class5, PHONE.sharma))!.state).toBe("code");

    await expect(
      familyCodePrintService.print(scope, adminId, { pick: pick(class3), phones: both, look: LOOK, replaceOpen: false }),
    ).rejects.toThrow(/already have a code/i);

    const out = await portalAccessService.join({ phone: PHONE.sharma, code: codes.get(PHONE.sharma)!, password: "PrintPass1!" });
    expect(out).toMatchObject({ firstJoin: true, students: 2 });
    expect(await row(class3, PHONE.sharma)).toMatchObject({ state: "joined", hasPassword: true });
  });

  it("replaces a working code only when asked; a joined parent is still left out", async () => {
    const again = await familyCodePrintService.print(scope, adminId, {
      pick: pick(class3), phones: [PHONE.das, PHONE.sharma], look: LOOK, replaceOpen: true,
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
      familyCodePrintService.print(scope, adminId, { pick: pick(class3), phones: [PHONE.das], look: LOOK, replaceOpen: true }),
    ).rejects.toThrow(/already have a code/i);
    const [link] = await db.select().from(studentPortalAccess).where(eq(studentPortalAccess.studentId, kid.Arun!));
    expect(link!.revokedAt).not.toBeNull();
  });

  it("a joined parent with a new child gets a code that adds it", async () => {
    await parent(kid.Quiet!, PHONE.sharma, "Neha");
    expect(await row(class3, PHONE.sharma)).toMatchObject({ state: "new", hasPassword: true });
    const out = await familyCodePrintService.print(scope, adminId, {
      pick: pick(class3), phones: [PHONE.sharma], look: LOOK, replaceOpen: false,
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
    const go = () => familyCodePrintService.print(scope, adminId, { pick: pick(class5), phones: [PHONE.race], look: LOOK, replaceOpen: false });
    const results = await Promise.allSettled([go(), go()]);
    const done = results.filter((r) => r.status === "fulfilled");
    expect(done).toHaveLength(1);
    const code = codesOn(done[0]!.value.html).get(PHONE.race)!;
    await expect(portalAccessService.join({ phone: PHONE.race, code, password: "PrintPass2!" })).resolves.toMatchObject({ firstJoin: true });
    await expect(portalAccessService.join({ phone: PHONE.race, code, password: "PrintPass2!" })).rejects.toThrow(FAMILY_JOIN_MISMATCH);
  });

  it("a reprint in another look keeps the same code, and a made-up one is ignored", async () => {
    const at = { pick: pick(class5), phones: [PHONE.fresh], replaceOpen: false };
    const first = await familyCodePrintService.print(scope, adminId, { ...at, look: LOOK });
    const again = await familyCodePrintService.print(scope, adminId, {
      ...at, look: { ...LOOK, language: "bn", perSheet: 4 }, made: first.codes,
    });
    expect(again.codes).toEqual(first.codes);
    const fake = [{ phone: PHONE.fresh, code: wrong(first.codes[0]!.code) }];
    await expect(familyCodePrintService.print(scope, adminId, { ...at, look: LOOK, made: fake })).rejects.toThrow(/already have a code/i);
  });

  it("the admission slip carries a code: shared by siblings, left alone when out, replaced when asked", async () => {
    const actor = { userId: adminId, canIssueCodes: true };
    const base = { layout: "one", fees: "none" } as const;
    const doc = (studentIds: string[], more: object, who = actor) =>
      admissionSlipService.document(scope, { ...base, studentIds, ...more }, false, who);
    await expect(doc([kid.Slip1!], { code: "new" }, { ...actor, canIssueCodes: false })).rejects.toThrow(/family logins/i);
    expect((await doc([kid.Slip1!], {})).codes).toEqual([]);

    const first = await doc([kid.Slip1!, kid.Slip2!], { code: "new" });
    expect(first.codes).toHaveLength(1);
    const code = first.codes[0]!.code;
    expect(first.html.split(`${code.slice(0, 3)} ${code.slice(3)}`).length - 1).toBe(2);

    // Printed again by someone without the code: it is left working, and said so.
    const later = await doc([kid.Slip1!, kid.Slip2!], { code: "new" });
    expect(later).toMatchObject({ codes: [], codesOut: 1 });
    expect(later.html).toContain("already given you");
    // The same person, same sitting: the same code, even when asking to replace.
    expect((await doc([kid.Slip1!], { code: "replace", made: first.codes })).codes).toEqual(first.codes);

    const next = await doc([kid.Slip1!], { code: "replace" });
    await expect(
      portalAccessService.join({ phone: PHONE.slip, code: next.codes[0]!.code, password: "PrintPass3!" }),
    ).resolves.toMatchObject({ firstJoin: true, students: 2 });
    const joined = await doc([kid.Slip1!], { code: "replace" });
    expect(joined).toMatchObject({ codes: [], codesOut: 0 });
    expect(joined.html).toContain("your password");
    // A revoked child stays out.
    const [login] = await db.select().from(userTable).where(eq(userTable.username, PHONE.slip));
    await portalAccessService.revokeLink(scope, adminId, { studentId: kid.Slip2!, userId: login!.id, reason: "Custody test" });
    expect((await doc([kid.Slip2!], { code: "replace" })).codes).toEqual([]);
  });

  it("one parent's code prints on a roll without making or cancelling one", async () => {
    const phone = `97${tail}`;
    const guardianId = await parent(kid.Off!, phone, "Strip");
    const made = await portalAccessService.issueCode(scope, adminId, { studentId: kid.Off!, guardianId });
    const at = { studentId: kid.Off!, guardianId, paper: "thermal_58" as const };
    const strip = () => familyCodePrintService.strip(scope, { ...at, code: made.code });
    const first = await strip();
    expect(first.width).toBe(164);
    expect(first.html).toContain(`${made.code.slice(0, 3)} ${made.code.slice(3)}`);
    expect(first.html).toContain("Off Kid");
    expect(await strip()).toEqual(first);
    await expect(familyCodePrintService.strip(scope, { ...at, code: wrong(made.code) })).rejects.toThrow(/no longer works/i);
    await expect(familyCodePrintService.strip(otherScope, { ...at, code: made.code })).rejects.toThrow(/not linked/i);
    // Still the parent's working code after all that, and dead on paper once used.
    await expect(portalAccessService.join({ phone, code: made.code, password: "PrintPass4!" })).resolves.toMatchObject({ firstJoin: true });
    await expect(strip()).rejects.toThrow(/no longer works/i);
  });

  it("another branch sees none of it", async () => {
    await expect(familyCodePrintService.list(otherScope, pick(class3))).resolves.toEqual({ families: [], missing: [] });
  });
});
