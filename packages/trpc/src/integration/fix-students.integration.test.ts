import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";

/**
 * STUDENT RULE FIXES (2026-11-26): the admit flow as one save, automatic
 * admission numbers, the enrollment rules, rejoining into the current session,
 * family access pausing when a child stops, and class corrections clearing
 * subject choices.
 *
 * FIXTURE ISOLATION: a throwaway organisation of its own (the onboarding
 * sweep's harness), never the shared world school A1.
 */
import {
  DEFAULT_ROLE_PERMISSIONS,
  getOwnedStudentIds,
  insertScopeNode,
  ROLE_TYPES,
} from "@repo/authz";
import { db } from "@repo/db";
import {
  authzAuditLog,
  orgRolePermissions,
  organizations,
  roleAssignments,
  schools,
  staff,
  studentEnrollments,
  studentPortalAccess,
  studentSubjectExceptionEvents,
  studentSubjectExceptions,
  students,
  subjectTypes,
  user,
} from "@repo/db/schema";
import { todayInIst } from "@repo/services";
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

/** "accepted", or "refused" for any error the call throws. */
const outcome = (run: Promise<unknown>) =>
  run.then(
    () => "accepted",
    () => "refused",
  );

let phoneSeq = Math.floor(Math.random() * 1e6);
const phone = () =>
  `8${String(Date.now() % 1e3).padStart(3, "0")}${String(++phoneSeq).padStart(6, "0")}`.slice(0, 10);

async function makeOrg(tag: string) {
  const [org] = await db
    .insert(organizations)
    .values({ name: `Fix ${tag} ${RUN}`, legalName: `Fix ${tag}`, slug: `fix-${tag}-${RUN}` })
    .returning();
  const orgId = org!.id;
  await db.insert(orgRolePermissions).values(
    ROLE_TYPES.flatMap((roleType) =>
      DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({
        organizationId: orgId,
        roleType,
        permission,
      })),
    ),
  );
  const school = async (code: string) => {
    const [s] = await db
      .insert(schools)
      .values({
        organizationId: orgId,
        name: `Fix ${code}`,
        legalName: `Fix ${code}`,
        code: `${code}-${RUN}`.toUpperCase(),
      })
      .returning();
    await insertScopeNode(db, { id: s!.id, type: "school", organizationId: orgId });
    await db
      .insert(subjectTypes)
      .values({ organizationId: orgId, schoolId: s!.id, name: "Main", isDefault: true });
    return s!.id;
  };
  const person = async (name: string, schoolId: string, roleType: string) => {
    const [u] = await db
      .insert(user)
      .values({
        id: crypto.randomUUID(),
        name,
        email: null,
        username: `fix.${name}.${RUN}`.toLowerCase(),
        displayUsername: name,
      })
      .returning();
    await db.insert(staff).values({
      organizationId: orgId,
      schoolId,
      userId: u!.id,
      phone: phone(),
      employeeCode: `E-${name}`,
      firstName: name,
      lastName: "Fix",
    });
    await db.insert(roleAssignments).values({
      userId: u!.id,
      organizationId: orgId,
      roleType: roleType as any,
      scopeType: "org",
      scopeId: orgId,
    });
    return { userId: u!.id };
  };
  return { orgId, school, person };
}

describe("student rule fixes", () => {
  let A: Call;
  let S1: string;
  let y1: any, yPast: any, c6: any, c7: any, cRetired: any, s6a: any, s6b: any, sClosed: any;
  let n = 0;
  const kid = (extra: Record<string, unknown> = {}) => ({
    admissionNumber: `FX-${RUN}-${++n}`,
    firstName: "Fix",
    lastName: `Kid${n}`,
    dateOfBirth: "2015-05-05",
    gender: "female",
    ...extra,
  });
  const newKid = (extra = {}) => A("student.create", { schoolId: S1, data: kid(extra) });
  const enrol = (k: any, data: Record<string, unknown> = {}) =>
    A("enrollment.create", {
      schoolId: S1,
      data: { studentId: k.id, academicYearId: y1.id, classId: c6.id, sectionId: s6a.id, ...data },
    });
  const admit = (input: Record<string, unknown>) =>
    A("student.admit", { schoolId: S1, guardians: [], ...input });

  beforeAll(async () => {
    const O = await makeOrg("o");
    S1 = await O.school("s1");
    defaultSchool.id = S1;
    const admin = await O.person("admin", S1, "org_admin");
    A = caller(admin.userId, O.orgId);

    y1 = await A("academic.year.create", {
      schoolId: S1,
      data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" },
    });
    yPast = await A("academic.year.create", {
      schoolId: S1,
      data: { name: "2025-26", startDate: "2025-04-01", endDate: "2026-03-31" },
    });
    c6 = await A("academic.class.create", { schoolId: S1, data: { name: "Six", numericOrder: 6 } });
    c7 = await A("academic.class.create", { schoolId: S1, data: { name: "Seven", numericOrder: 7 } });
    cRetired = await A("academic.class.create", { schoolId: S1, data: { name: "Old", numericOrder: 9 } });
    await A("academic.class.deactivate", { id: cRetired.id });
    s6a = await A("academic.section.create", { data: { name: "A", academicYearId: y1.id, classId: c6.id } });
    s6b = await A("academic.section.create", { data: { name: "B", academicYearId: y1.id, classId: c6.id } });
    sClosed = await A("academic.section.create", { data: { name: "Z", academicYearId: y1.id, classId: c6.id } });
    await A("academic.section.deactivate", { id: sClosed.id });
  }, 300_000);

  it("1. admit saves the student, class and family in one go, or nothing", async () => {
    const one = await admit({
      student: kid(),
      enrollment: { academicYearId: y1.id, classId: c6.id, sectionId: s6a.id },
      guardians: [
        { firstName: "Dad", relation: "father", phone: phone(), isPrimary: true },
        { firstName: "Mum", relation: "mother", phone: phone() },
      ],
    });
    const links = await db
      .select()
      .from(studentPortalAccess)
      .where(eq(studentPortalAccess.studentId, one.student.id));
    // A refusal at the class step saves no student either.
    const failing = kid();
    await outcome(
      admit({
        student: failing,
        enrollment: { academicYearId: y1.id, classId: cRetired.id },
        guardians: [{ firstName: "Dad", relation: "father", phone: phone() }],
      }),
    );
    const leftBehind = await db
      .select()
      .from(students)
      .where(and(eq(students.schoolId, S1), eq(students.admissionNumber, failing.admissionNumber)));
    expect([one.enrollment?.sectionId, one.guardians.length, links.length, leftBehind.length]).toEqual([
      s6a.id,
      2,
      2,
      0,
    ]);
  });

  it("2. a blank admission number gets the next one, one at a time", async () => {
    await newKid({ admissionNumber: `AUTO${RUN}/0041` });
    const read = await A("student.nextAdmissionNumber", { schoolId: S1 });
    const [a, b] = await Promise.all([
      admit({ student: kid({ admissionNumber: "" }) }),
      admit({ student: kid({ admissionNumber: undefined }) }),
    ]);
    expect([read.admissionNumber, [a.student.admissionNumber, b.student.admissionNumber].sort()]).toEqual([
      `AUTO${RUN}/0042`,
      [`AUTO${RUN}/0042`, `AUTO${RUN}/0043`],
    ]);
  });

  it("3. enrollment refuses a retired class, a closed section, a child who left and dates outside the session", async () => {
    const left = await newKid();
    await A("student.deactivate", { id: left.id });
    const results = [
      await outcome(enrol(await newKid(), { classId: cRetired.id, sectionId: undefined })),
      await outcome(enrol(await newKid(), { sectionId: sClosed.id })),
      await outcome(enrol(left)),
      await outcome(enrol(await newKid(), { enrollmentDate: "2026-03-31" })),
      await outcome(enrol(await newKid(), { enrollmentDate: "2027-04-01" })),
    ];
    const defaulted = await enrol(await newKid(), { sectionId: undefined });
    const expectedDefault = todayInIst() < y1.startDate ? y1.startDate : todayInIst() > y1.endDate ? y1.endDate : todayInIst();
    expect([...results, defaulted.enrollmentDate]).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
      expectedDefault,
    ]);
  });

  it("4. the admission date stays as typed; the joining date moves into the session", async () => {
    const done = await admit({
      student: kid({ admissionDate: "2024-01-10" }),
      enrollment: { academicYearId: y1.id, classId: c6.id },
    });
    expect([done.student.admissionDate, done.enrollment?.enrollmentDate]).toEqual([
      "2024-01-10",
      "2026-04-01",
    ]);
  });

  it("5. assigning a closed section is refused", async () => {
    const e = await enrol(await newKid(), { sectionId: undefined });
    expect(await outcome(A("enrollment.assignSection", { id: e.id, sectionId: sClosed.id }))).toBe("refused");
  });

  it("6. a roll number another child in the section has is refused everywhere", async () => {
    await enrol(await newKid(), { rollNumber: "R1" });
    const other = await enrol(await newKid(), { rollNumber: "R2" });
    const unplaced = await enrol(await newKid(), { sectionId: undefined });
    const inB = await enrol(await newKid(), { sectionId: s6b.id });
    const results = [
      await outcome(enrol(await newKid(), { rollNumber: "r1" })),
      await outcome(A("enrollment.update", { id: other.id, data: { rollNumber: "R1" } })),
      await outcome(A("enrollment.assignSection", { id: unplaced.id, sectionId: s6a.id, rollNumber: "R1" })),
      await outcome(A("enrollment.move", { id: inB.id, toClassId: c6.id, toSectionId: s6a.id, rollNumber: "R1" })),
      await outcome(
        admit({
          student: kid(),
          enrollment: { academicYearId: y1.id, classId: c6.id, sectionId: s6a.id, rollNumber: "R1" },
        }),
      ),
      // A free number still goes through.
      await outcome(A("enrollment.update", { id: other.id, data: { rollNumber: "R3" } })),
    ];
    expect(results).toEqual(["refused", "refused", "refused", "refused", "refused", "accepted"]);
  });

  it("7. a birth date in the future is refused on create, update and admit", async () => {
    const k = await newKid();
    const results = [
      await outcome(newKid({ dateOfBirth: "2099-01-01" })),
      await outcome(A("student.update", { id: k.id, data: { dateOfBirth: "2099-01-01" } })),
      await outcome(admit({ student: kid({ dateOfBirth: "2099-01-01" }) })),
    ];
    expect(results).toEqual(["refused", "refused", "refused"]);
  });

  it("8. a possible duplicate is found but does not block the admission", async () => {
    const first = await newKid({ firstName: "Twin", lastName: `Same${RUN}`, dateOfBirth: "2016-02-02" });
    const found = await A("student.possibleDuplicates", {
      schoolId: S1,
      firstName: " twin ",
      lastName: `SAME${RUN}`,
      dateOfBirth: "2016-02-02",
    });
    const second = await outcome(
      admit({ student: kid({ firstName: "Twin", lastName: `Same${RUN}`, dateOfBirth: "2016-02-02" }) }),
    );
    expect([found.map((row: any) => row.id), second]).toEqual([[first.id], "accepted"]);
  });

  it("9. rejoining after an earlier session joins the current one; a closed section is dropped", async () => {
    // Left last session: a new row in the current session, same class.
    const past = await newKid();
    await A("enrollment.create", {
      schoolId: S1,
      data: { studentId: past.id, academicYearId: yPast.id, classId: c6.id, enrollmentDate: "2025-04-01" },
    });
    await A("student.deactivate", { id: past.id });
    await A("student.rejoin", { id: past.id });
    const pastRows = await db.select().from(studentEnrollments).where(eq(studentEnrollments.studentId, past.id));

    // Old class retired: refused without a class, fine with one.
    const cTemp = await A("academic.class.create", { schoolId: S1, data: { name: `Tmp${RUN}`, numericOrder: 11 } });
    const gone = await newKid();
    await A("enrollment.create", {
      schoolId: S1,
      data: { studentId: gone.id, academicYearId: yPast.id, classId: cTemp.id, enrollmentDate: "2025-04-01" },
    });
    await A("student.deactivate", { id: gone.id });
    await A("academic.class.deactivate", { id: cTemp.id });
    const noClass = await outcome(A("student.rejoin", { id: gone.id }));
    const withClass = await outcome(A("student.rejoin", { id: gone.id, toClassId: c7.id }));

    // Left this session from a section closed since: back without a section.
    const sTemp = await A("academic.section.create", { data: { name: "Q", academicYearId: y1.id, classId: c7.id } });
    const away = await newKid();
    const e = await A("enrollment.create", {
      schoolId: S1,
      data: { studentId: away.id, academicYearId: y1.id, classId: c7.id, sectionId: sTemp.id },
    });
    await A("enrollment.leave", { id: e.id, data: { to: "withdrawn" } });
    await A("academic.section.deactivate", { id: sTemp.id });
    await A("student.rejoin", { id: away.id });
    const [back] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.id, e.id));

    expect([
      pastRows
        .map((r) => `${r.academicYearId === y1.id ? "current" : "past"}:${r.enrollmentStatus}`)
        .sort(),
      noClass,
      withClass,
      [back?.sectionId, back?.enrollmentStatus],
    ]).toEqual([["current:admitted", "past:withdrawn"], "refused", "accepted", [null, "admitted"]]);
  });

  it("10. family access pauses when a child stops and comes back when they rejoin", async () => {
    const familyPhone = phone();
    const done = await admit({
      student: kid(),
      enrollment: { academicYearId: y1.id, classId: c6.id, sectionId: s6a.id },
      guardians: [{ firstName: "Dad", relation: "father", phone: familyPhone }],
    });
    const child = done.student.id;
    // The family has claimed the login: their link is live.
    const [login] = await db.select().from(user).where(eq(user.username, familyPhone));
    await db
      .update(studentPortalAccess)
      .set({ isActive: true })
      .where(eq(studentPortalAccess.studentId, child));
    const seesBefore = (await getOwnedStudentIds(login!.id)).includes(child);

    await A("enrollment.leave", { id: done.enrollment.id, data: { to: "transferred_out" } });
    const [paused] = await db.select().from(studentPortalAccess).where(eq(studentPortalAccess.studentId, child));
    const seesWhileAway = (await getOwnedStudentIds(login!.id)).includes(child);
    const audits = await db
      .select()
      .from(authzAuditLog)
      .where(and(eq(authzAuditLog.scopeId, child), eq(authzAuditLog.permission, "portal_access:pause")));

    await A("student.rejoin", { id: child });
    const seesAfter = (await getOwnedStudentIds(login!.id)).includes(child);

    // Deactivating the record pauses it the same way.
    await A("student.deactivate", { id: child });
    const seesDeactivated = (await getOwnedStudentIds(login!.id)).includes(child);

    expect([
      seesBefore,
      paused?.isActive,
      paused?.revokedAt,
      audits.length,
      seesWhileAway,
      seesAfter,
      seesDeactivated,
    ]).toEqual([true, false, null, 1, false, true, false]);
  });

  it("11. correcting the class clears the child's subject choices and records it", async () => {
    const [type] = await db.select().from(subjectTypes).where(eq(subjectTypes.schoolId, S1));
    const hindi = await A("subject.create", { schoolId: S1, data: { name: `Hindi ${RUN}` } });
    const mapping = await A("assignment.subjectMapping.create", {
      academicYearId: y1.id,
      classId: c6.id,
      subjectId: hindi.id,
      data: { academicYearId: y1.id, classId: c6.id, subjectId: hindi.id, subjectTypeId: type!.id },
    });
    const k = await newKid();
    const e = await enrol(k);
    await A("exam.resultsV2.setStudentSubjects", {
      academicYearId: y1.id,
      classId: c6.id,
      changes: [{ studentId: k.id, mappingId: mapping.id, takes: false }],
    });
    const moved = await outcome(A("enrollment.move", { id: e.id, toClassId: c7.id }));
    const live = await db
      .select()
      .from(studentSubjectExceptions)
      .where(and(eq(studentSubjectExceptions.studentId, k.id), eq(studentSubjectExceptions.isActive, true)));
    const cleared = await db
      .select()
      .from(studentSubjectExceptionEvents)
      .where(
        and(
          eq(studentSubjectExceptionEvents.studentId, k.id),
          eq(studentSubjectExceptionEvents.action, "cleared"),
        ),
      );
    expect([moved, live.length, cleared.length]).toEqual(["accepted", 0, 1]);
  });

  // Admission number settings (2026-12-03). Each test leaves the school back
  // on "follow the last number", the default the tests above rely on.
  const settings = (s: Record<string, unknown>) =>
    A("student.setAdmissionNumberSettings", {
      schoolId: S1,
      settings: { auto: true, prefix: "", digits: null, start: null, ...s },
    });

  it("12. a set format gives prefix + padded count, never below the start, past the highest", async () => {
    const P = `F${RUN}-`;
    try {
      const s = await settings({ prefix: P, digits: 4, start: 1043 });
      const first = await admit({ student: kid({ admissionNumber: "" }) });
      await newKid({ admissionNumber: `${P}2000` });
      await newKid({ admissionNumber: `${P}0005` }); // an old number typed last
      const read = await A("student.nextAdmissionNumber", { schoolId: S1 });
      expect([s.next, first.student.admissionNumber, read]).toEqual([
        `${P}1043`,
        `${P}1043`,
        { auto: true, admissionNumber: `${P}2001` },
      ]);
    } finally {
      await settings({});
    }
  });

  it("13. following the last number goes past the highest like it, not the last typed", async () => {
    const P = `H${RUN}/`;
    await newKid({ admissionNumber: `${P}0100` });
    await newKid({ admissionNumber: `${P}0007` });
    const read = await A("student.nextAdmissionNumber", { schoolId: S1 });
    expect(read).toEqual({ auto: true, admissionNumber: `${P}0101` });
  });

  it("14. auto off: nothing is filled in, a blank number is refused, a typed one is kept", async () => {
    try {
      await settings({ auto: false });
      const read = await A("student.nextAdmissionNumber", { schoolId: S1 });
      const blank = await outcome(admit({ student: kid({ admissionNumber: "" }) }));
      const typed = await admit({ student: kid({ admissionNumber: `MAN-${RUN}` }) });
      expect([read, blank, typed.student.admissionNumber]).toEqual([
        { auto: false, admissionNumber: null },
        "refused",
        `MAN-${RUN}`,
      ]);
    } finally {
      await settings({});
    }
  });

  it("15. a prefix ending in a digit, or a prefix without digits, is refused", async () => {
    const results = [
      await outcome(settings({ prefix: "ADM1", digits: 4 })),
      await outcome(settings({ prefix: "ADM-", digits: null })),
      await outcome(settings({ prefix: "ADM-", digits: 9 })),
    ];
    expect(results).toEqual(["refused", "refused", "refused"]);
  });
});
