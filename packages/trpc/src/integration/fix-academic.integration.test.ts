import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";

/**
 * SESSIONS, TERMS, CLASSES, SECTIONS, SUBJECTS AND TEACHING: the rules the
 * onboarding sweep (2026-11-26) found missing. Everything runs through the real
 * router as real users, in a throwaway organisation of its own; nothing is
 * written to the shared world.
 */
import { DEFAULT_ROLE_PERMISSIONS, insertScopeNode, ROLE_TYPES } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  examSubjectSchedules,
  exams,
  orgRolePermissions,
  organizations,
  roleAssignments,
  schools,
  staff,
  studentEnrollments,
  studentSubjectExceptionEvents,
  studentSubjectExceptions,
  subjectTypes,
  user,
} from "@repo/db/schema";
import { academicService, todayInIst } from "@repo/services";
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
      ...(input && typeof input === "object" && !("schoolId" in input) && !("id" in input) ? { schoolId: defaultSchool.id } : {}),
      ...(input as object),
    });
};

let phoneSeq = Math.floor(Math.random() * 1e6);
const phone = () => `8${String(Date.now() % 1e3).padStart(3, "0")}${String(++phoneSeq).padStart(6, "0")}`.slice(0, 10);

async function makeOrg(tag: string) {
  const [org] = await db.insert(organizations).values({ name: `FixAc ${tag} ${RUN}`, legalName: `FixAc ${tag}`, slug: `fixac-${tag}-${RUN}` }).returning();
  const orgId = org!.id;
  await db.insert(orgRolePermissions).values(
    ROLE_TYPES.flatMap((roleType) => DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({ organizationId: orgId, roleType, permission }))),
  );
  const school = async (code: string) => {
    const [s] = await db.insert(schools).values({ organizationId: orgId, name: `FixAc ${code}`, legalName: `FixAc ${code}`, code: `FA${code}-${RUN}`.toUpperCase() }).returning();
    await insertScopeNode(db, { id: s!.id, type: "school", organizationId: orgId });
    await db.insert(subjectTypes).values({ organizationId: orgId, schoolId: s!.id, name: "Main", isDefault: true });
    return s!.id;
  };
  const person = async (name: string, schoolId: string, roleType: string, scopeType: "org" | "school", scopeId: string) => {
    const [u] = await db.insert(user).values({ id: crypto.randomUUID(), name, email: null, username: `fixac.${name}.${RUN}`.toLowerCase(), displayUsername: name }).returning();
    const [st] = await db.insert(staff).values({ organizationId: orgId, schoolId, userId: u!.id, phone: phone(), employeeCode: `FA-${name}`, firstName: name, lastName: "Fix" }).returning();
    await db.insert(roleAssignments).values({ userId: u!.id, organizationId: orgId, roleType: roleType as any, scopeType, scopeId });
    return { userId: u!.id, staffId: st!.id };
  };
  return { orgId, school, person };
}

const yearRow = async (id: string) => (await db.select().from(academicYears).where(eq(academicYears.id, id)))[0]!;

describe("academic rules (fix-academic)", () => {
  let O: Awaited<ReturnType<typeof makeOrg>>;
  let S1: string;
  let admin: Awaited<ReturnType<typeof O.person>>;
  let A: Call;
  let y1: any;
  let c6: any, c7: any;
  let s6a: any;
  let typeId: string;
  let n = 0;
  const newKid = () =>
    A("student.create", {
      schoolId: S1,
      data: { admissionNumber: `FA-${RUN}-${++n}`, firstName: "Fix", lastName: `Kid${n}`, dateOfBirth: "2015-05-05", gender: "female" },
    });
  const enrol = (kid: any) =>
    A("enrollment.create", { schoolId: S1, data: { studentId: kid.id, academicYearId: y1.id, classId: c6.id, sectionId: s6a.id } });
  const map = (classId: string, subjectId: string, extra = {}) =>
    A("assignment.subjectMapping.create", {
      academicYearId: y1.id,
      classId,
      subjectId,
      data: { academicYearId: y1.id, classId, subjectId, subjectTypeId: typeId, ...extra },
    });

  beforeAll(async () => {
    O = await makeOrg("o");
    S1 = await O.school("s1");
    defaultSchool.id = S1;
    admin = await O.person("admin", S1, "org_admin", "org", O.orgId);
    A = caller(admin.userId, O.orgId);
    // The running session started in April, so it is under way today.
    y1 = await A("academic.year.create", { schoolId: S1, data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" } });
    c6 = await A("academic.class.create", { schoolId: S1, data: { name: "Six", numericOrder: 6 } });
    c7 = await A("academic.class.create", { schoolId: S1, data: { name: "Seven", numericOrder: 7 } });
    s6a = await A("academic.section.create", { data: { name: "A", academicYearId: y1.id, classId: c6.id } });
    await A("academic.section.create", { data: { name: "A", academicYearId: y1.id, classId: c7.id } });
    const [type] = await db.select().from(subjectTypes).where(eq(subjectTypes.schoolId, S1));
    typeId = type!.id;
    await A("assignment.setClassTeachers", { schoolId: S1, enabled: true });
  }, 300_000);

  it("1. a session that becomes current takes its status from its start date", async () => {
    expect(y1.isCurrent).toBe(true);
    expect(y1.status).toBe("active");

    // A second branch whose first session starts next year: current, upcoming.
    const S2 = await O.school("s2");
    const yFuture = await A("academic.year.create", { schoolId: S2, data: { name: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31" } });
    expect(yFuture.isCurrent).toBe(true);
    expect(yFuture.status).toBe("upcoming");

    // The scheduled run leaves it alone until its first day...
    await academicService.activateStartedSessions();
    expect((await yearRow(yFuture.id)).status).toBe("upcoming");
    // ...and flips it once that day has come.
    await db.update(academicYears).set({ startDate: todayInIst() }).where(eq(academicYears.id, yFuture.id));
    const run = await academicService.activateStartedSessions();
    expect(run.activated).toBeGreaterThanOrEqual(1);
    expect((await yearRow(yFuture.id)).status).toBe("active");

    // setCurrent on a session that has not started: upcoming; the older one
    // it replaces is closing (unchanged behaviour).
    const S3 = await O.school("s3");
    const a = await A("academic.year.create", { schoolId: S3, data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" } });
    const b = await A("academic.year.create", { schoolId: S3, data: { name: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31" } });
    expect(b.isCurrent).toBe(false);
    const made = await A("academic.year.setCurrent", { id: b.id });
    expect(made.status).toBe("upcoming");
    expect((await yearRow(a.id)).status).toBe("closing");
    // Back again: the started one is active, the newer one upcoming.
    const back = await A("academic.year.setCurrent", { id: a.id });
    expect(back.status).toBe("active");
    expect((await yearRow(b.id)).status).toBe("upcoming");
  });

  it("2. a session's status can't be set through create or update", async () => {
    const S4 = await O.school("s4");
    const y = await A("academic.year.create", {
      schoolId: S4,
      data: { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", status: "closed", reopenReason: "x" },
    });
    expect(y.status).toBe("active");
    expect(y.reopenReason).toBeNull();
    const after = await A("academic.year.update", { id: y.id, data: { name: "2026-27 B", status: "closed", closedAt: new Date() } });
    expect(after.name).toBe("2026-27 B");
    expect(after.status).toBe("active");
    expect(after.closedAt).toBeNull();
  });

  it("3. terms of one session can't overlap (create and update)", async () => {
    const t1 = await A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "T1", sequenceNumber: 1, startDate: "2026-04-01", endDate: "2026-09-30" } });
    await expect(
      A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "T2", sequenceNumber: 2, startDate: "2026-09-01", endDate: "2027-03-31" } }),
    ).rejects.toThrow(/overlap T1/);
    const t2 = await A("academic.term.create", { schoolId: S1, data: { academicYearId: y1.id, name: "T2", sequenceNumber: 2, startDate: "2026-10-01", endDate: "2027-03-31" } });
    await expect(A("academic.term.update", { id: t2.id, data: { startDate: "2026-09-15" } })).rejects.toThrow(/overlap T1/);
    // Its own dates are not a clash with itself.
    const moved = await A("academic.term.update", { id: t1.id, data: { endDate: "2026-09-29" } });
    expect(moved.endDate).toBe("2026-09-29");
  });

  it("4. a session's dates can't move so that a term falls outside", async () => {
    await expect(A("academic.year.update", { id: y1.id, data: { startDate: "2026-05-01" } })).rejects.toThrow(/T1 would fall outside/);
    expect((await yearRow(y1.id)).startDate).toBe("2026-04-01");
    // Widening is fine.
    const wider = await A("academic.year.update", { id: y1.id, data: { endDate: "2027-03-31" } });
    expect(wider.endDate).toBe("2027-03-31");
  });

  it("5. no section in a retired class, and no bringing one back while its class is retired", async () => {
    const cOld = await A("academic.class.create", { schoolId: S1, data: { name: "Old", numericOrder: 9 } });
    const sOld = await A("academic.section.create", { data: { name: "A", academicYearId: y1.id, classId: cOld.id } });
    await A("academic.section.deactivate", { id: sOld.id });
    await A("academic.class.deactivate", { id: cOld.id });
    await expect(
      A("academic.section.create", { data: { name: "B", academicYearId: y1.id, classId: cOld.id } }),
    ).rejects.toThrow(/class is retired/);
    await expect(A("academic.section.reactivate", { id: sOld.id })).rejects.toThrow(/Bring the class back first/);
    await A("academic.class.reactivate", { id: cOld.id });
    const back = await A("academic.section.reactivate", { id: sOld.id });
    expect(back.status).toBe("active");
  });

  it("6. no class subject on a retired class, and no retired subject on a class", async () => {
    const cGone = await A("academic.class.create", { schoolId: S1, data: { name: "Gone", numericOrder: 10 } });
    await A("academic.class.deactivate", { id: cGone.id });
    const geo = await A("subject.create", { schoolId: S1, data: { name: "Geography" } });
    await expect(map(cGone.id, geo.id)).rejects.toThrow(/class is retired/);
    const art = await A("subject.create", { schoolId: S1, data: { name: "Art" } });
    await A("subject.deactivate", { id: art.id });
    await expect(map(c6.id, art.id)).rejects.toThrow(/Art is retired/);
  });

  it("7. a subject on a class's list in an open session can't be retired", async () => {
    const pe = await A("subject.create", { schoolId: S1, data: { name: "PE" } });
    await map(c6.id, pe.id);
    await map(c7.id, pe.id);
    await expect(A("subject.deactivate", { id: pe.id })).rejects.toThrow(/subject list of 2 classes/);
    const list = await A("assignment.subjectMapping.list", { academicYearId: y1.id, classId: c6.id });
    expect(list.some((m: any) => m.subjectId === pe.id)).toBe(true);
  });

  it("8. teachers: not to a retired section, not for a subject the class lacks", async () => {
    const created = await A("staff.create", { schoolId: S1, data: { firstName: "Teacher", lastName: "Eight", phone: phone() } });
    const t = { staffId: created.id as string };
    const sZ = await A("academic.section.create", { data: { name: "Z", academicYearId: y1.id, classId: c6.id } });
    await A("academic.section.deactivate", { id: sZ.id });
    const ta = (data: Record<string, unknown>) => A("assignment.teacherAssignment.create", { academicYearId: y1.id, ...data });
    await expect(ta({ sectionId: sZ.id, staffId: t.staffId, role: "class_teacher" })).rejects.toThrow(/section is retired/);
    const science = await A("subject.create", { schoolId: S1, data: { name: "Science" } });
    await expect(
      ta({ sectionId: s6a.id, staffId: t.staffId, role: "subject_teacher", subjectId: science.id }),
    ).rejects.toThrow(/isn't on this class's subject list/);
    await map(c6.id, science.id);
    const ok = await ta({ sectionId: s6a.id, staffId: t.staffId, role: "subject_teacher", subjectId: science.id });
    expect(ok.subjectId).toBe(science.id);
  });

  it("9. removing a class subject: only this class's papers count; picks go with it", async () => {
    const hindi = await A("subject.create", { schoolId: S1, data: { name: "Hindi" } });
    const m6 = await map(c6.id, hindi.id, { isElective: true });
    await map(c7.id, hindi.id);
    // A Hindi paper for Class 7 only.
    const term = await A("academic.term.list", { academicYearId: y1.id }).then((ts: any[]) => ts[0]);
    const [exam] = await db.insert(exams).values({ organizationId: O.orgId, schoolId: S1, academicYearId: y1.id, termId: term.id, name: `Unit ${RUN}` }).returning();
    await db.insert(examSubjectSchedules).values({ organizationId: O.orgId, schoolId: S1, examId: exam!.id, classId: c7.id, subjectId: hindi.id, examDate: "2026-07-10", startTime: "09:00", durationMinutes: 60 });

    // A child picked for Class 6 Hindi: exception + log rows reference the mapping.
    const kid = await newKid();
    await enrol(kid);
    await A("exam.resultsV2.setStudentSubjects", { academicYearId: y1.id, classId: c6.id, changes: [{ studentId: kid.id, mappingId: m6.id, takes: true }] });
    expect((await db.select().from(studentSubjectExceptions).where(eq(studentSubjectExceptions.mappingId, m6.id))).length).toBe(1);

    const removed = await A("assignment.subjectMapping.end", { id: m6.id });
    expect(removed.id).toBe(m6.id);
    expect((await db.select().from(studentSubjectExceptions).where(eq(studentSubjectExceptions.mappingId, m6.id))).length).toBe(0);
    expect((await db.select().from(studentSubjectExceptionEvents).where(eq(studentSubjectExceptionEvents.mappingId, m6.id))).length).toBe(0);

    // Class 7 has the paper, so its Hindi stays.
    const [m7] = await db
      .select()
      .from(classSubjectMappings)
      .where(and(eq(classSubjectMappings.classId, c7.id), eq(classSubjectMappings.subjectId, hindi.id)));
    await expect(A("assignment.subjectMapping.end", { id: m7!.id })).rejects.toThrow(/exam papers for this class this session/);
  });

  it("10. compulsory to optional keeps the excused children out", async () => {
    const music = await A("subject.create", { schoolId: S1, data: { name: "Music" } });
    const m = await map(c6.id, music.id);
    const kids = [await newKid(), await newKid(), await newKid()];
    for (const k of kids) await enrol(k);
    const excused = kids[1]!;
    await A("exam.resultsV2.setStudentSubjects", { academicYearId: y1.id, classId: c6.id, changes: [{ studentId: excused.id, mappingId: m.id, takes: false }] });

    await A("assignment.subjectMapping.update", { id: m.id, data: { isElective: true } });
    const live = await db
      .select()
      .from(studentSubjectExceptions)
      .where(and(eq(studentSubjectExceptions.mappingId, m.id), eq(studentSubjectExceptions.isActive, true)));
    const taking = new Set(live.filter((r) => r.takes).map((r) => r.studentId));
    expect(taking.has(kids[0]!.id)).toBe(true);
    expect(taking.has(kids[2]!.id)).toBe(true);
    expect(taking.has(excused.id)).toBe(false);
    expect(live.some((r) => r.studentId === excused.id)).toBe(false);

    // What the class screen reads agrees.
    const view = await A("exam.resultsV2.studentSubjects", { academicYearId: y1.id, classId: c6.id });
    const row = (id: string) => view.students.find((s: any) => s.studentId === id);
    expect(row(excused.id).takes).not.toContain(m.id);
    expect(row(kids[0]!.id).takes).toContain(m.id);
  });

  it("11. subjects and stream can't be changed for a child who has left", async () => {
    const sanskrit = await A("subject.create", { schoolId: S1, data: { name: "Sanskrit" } });
    const m = await map(c6.id, sanskrit.id, { isElective: true });
    const kid = await newKid();
    const e = await enrol(kid);
    await A("enrollment.leave", { id: e.id, data: { to: "withdrawn", leftOn: todayInIst() } });
    const [row] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.id, e.id));
    expect(row!.enrollmentStatus).toBe("withdrawn");

    await expect(
      A("exam.resultsV2.setStudentSubjects", { academicYearId: y1.id, classId: c6.id, changes: [{ studentId: kid.id, mappingId: m.id, takes: true }] }),
    ).rejects.toThrow(/Children who have left/);
    await expect(
      A("exam.resultsV2.setStudentStream", { academicYearId: y1.id, classId: c6.id, studentIds: [kid.id], stream: "Science" }),
    ).rejects.toThrow(/Children who have left/);
    const [still] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.id, e.id));
    expect(still!.stream).toBeNull();
  });
});
