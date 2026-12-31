/**
 * STUDENTS, CLASSES, SESSIONS, TEACHERS AND PARENTS: every way of breaking them
 * found on 2027-01-01 (ADR-130), through the real router as the school's owner,
 * in a throwaway organisation.
 */
import { DEFAULT_ROLE_PERMISSIONS, insertScopeNode, ROLE_TYPES } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  attendancePolicies,
  attendanceRecords,
  examSubjectSchedules,
  exams,
  orgRolePermissions,
  organizations,
  roleAssignments,
  schools,
  sectionTeacherAssignments,
  staff,
  studentEnrollments,
  studentGuardians,
  subjectTypes,
  user,
} from "@repo/db/schema";
import { todayInIst } from "@repo/services";
import { and, eq, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { appRouter } from "../router";

const RUN = Date.now().toString(36);
let seq = 0;
const uid = () => `${RUN}${(++seq).toString(36)}`;
const today = todayInIst();
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);
const phone = () => `8${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;

/* eslint-disable @typescript-eslint/no-explicit-any */
let base: { organizationId: string; schoolId: string };
let year: any;
let typeId: string;
let api: any;
let order = 0;

const call = (path: string, input: Record<string, unknown> = {}): Promise<any> =>
  path.split(".").reduce((at, key) => at?.[key], api)({
    organizationId: base.organizationId,
    ...(input.id ? {} : { schoolId: base.schoolId }),
    ...input,
  });

const newClass = (name = `C${uid()}`) => call("academic.class.create", { data: { name, numericOrder: ++order } });
const newSection = (classId: string, name = "A", more = {}) =>
  call("academic.section.create", { data: { classId, name, academicYearId: year.id, ...more } });
const newSubject = (name = `Sub${uid()}`) => call("subject.create", { data: { name } });
const teach = (classId: string, subjectId: string) =>
  call("assignment.subjectMapping.create", {
    classId,
    subjectId,
    academicYearId: year.id,
    data: { classId, subjectId, academicYearId: year.id, subjectTypeId: typeId },
  });
const student = (more = {}) => ({
  firstName: `Kid${uid()}`,
  lastName: "Das",
  dateOfBirth: "2015-01-01",
  gender: "female",
  admissionNumber: `A${uid()}`,
  ...more,
});
const admit = (enrollment: Record<string, unknown> | null, more = {}) =>
  call("student.admit", {
    student: student(more),
    ...(enrollment ? { enrollment: { academicYearId: year.id, enrollmentDate: day(-30), ...enrollment } } : {}),
  });
const rolls = async (sectionId: string) =>
  (await db.select().from(studentEnrollments).where(eq(studentEnrollments.sectionId, sectionId)))
    .filter((e) => e.enrollmentStatus === "studying")
    .map((e) => e.rollNumber);
const classWith = async (...names: string[]) => {
  const klass = await newClass();
  const made = [];
  for (const name of names) made.push(await newSection(klass.id, name));
  return [klass, ...made];
};
const mark = (sectionId: string, date: string, marks: Record<string, string>, periodId?: string) =>
  call("attendance.mark", {
    sectionId,
    date,
    ...(periodId ? { periodId } : {}),
    entries: Object.entries(marks).map(([studentId, status]) => ({ studentId, status })),
  });
const newStaff = async () => {
  const id = uid();
  const [login] = await db
    .insert(user)
    .values({ id: crypto.randomUUID(), name: "Teacher", email: `${id}@t.local`, emailVerified: true })
    .returning();
  const [person] = await db
    .insert(staff)
    .values({ ...base, userId: login!.id, phone: phone(), employeeCode: `E${id}`, firstName: "Tina", lastName: "Roy" })
    .returning();
  return person!;
};
const giveSubject = (sectionId: string, staffId: string, subjectId: string) =>
  call("assignment.teacherAssignment.create", { sectionId, academicYearId: year.id, staffId, role: "subject_teacher", subjectId });
const paperFor = async (classId: string, subjectId: string, examDate: string) => {
  const term = (await call("academic.term.list", { academicYearId: year.id }))[0];
  const [exam] = await db
    .insert(exams)
    .values({ ...base, academicYearId: year.id, termId: term.id, name: `Exam ${uid()}`, createdBy: null } as never)
    .returning();
  await db.insert(examSubjectSchedules).values({
    ...base,
    examId: exam!.id,
    classId,
    subjectId,
    examDate,
    startTime: "09:00:00",
    durationMinutes: 60,
    passMarks: "33.00",
  } as never);
  return exam!;
};

beforeAll(async () => {
  const [org] = await db
    .insert(organizations)
    .values({ name: `Break ${RUN}`, legalName: "Break", slug: `break-${RUN}` })
    .returning();
  const organizationId = org!.id;
  await db
    .insert(orgRolePermissions)
    .values(ROLE_TYPES.flatMap((roleType) => DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({ organizationId, roleType, permission }))));
  const [school] = await db
    .insert(schools)
    .values({ organizationId, name: `Break ${RUN}`, legalName: "Break", code: `BK${RUN}`.toUpperCase() })
    .returning();
  base = { organizationId, schoolId: school!.id };
  await insertScopeNode(db, { id: school!.id, type: "school", organizationId });
  const [type] = await db.insert(subjectTypes).values({ ...base, name: "Main", isDefault: true }).returning();
  typeId = type!.id;
  const [boss] = await db
    .insert(user)
    .values({ id: crypto.randomUUID(), name: "Boss", email: `boss-${RUN}@t.local`, emailVerified: true })
    .returning();
  await db.insert(staff).values({ ...base, userId: boss!.id, phone: phone(), employeeCode: `B${RUN}`, firstName: "Boss", lastName: "B" });
  await db
    .insert(roleAssignments)
    .values({ userId: boss!.id, organizationId, roleType: "org_admin", scopeType: "org", scopeId: organizationId } as never);
  api = (appRouter as any).createCaller({ db, session: { user: { id: boss!.id } }, req: { headers: {} }, res: {} });
  year = await call("academic.year.create", { data: { name: "This year", startDate: day(-200), endDate: day(150) } });
  await call("academic.year.setCurrent", { id: year.id });
  await call("academic.term.create", {
    data: { academicYearId: year.id, name: "Term 1", sequenceNumber: 1, startDate: day(-200), endDate: day(-60) },
  });
  await db
    .insert(academicCalendar)
    .values([-9, -8, -7, -6, 0, 1].map((n) => ({ ...base, academicYearId: year.id, date: day(n), dayType: "working" })) as never);
});

describe("names that read the same", () => {
  it("refuses a class, section, subject, session or term that differs only in spaces or capitals", async () => {
    const klass = await newClass(`Class ${RUN}`);
    await newSection(klass.id, "Rose");
    await newSubject(`Maths ${RUN}`);
    await expect(newClass(`class  ${RUN} `)).rejects.toThrow(/already exists/);
    await expect(newSection(klass.id, " rose")).rejects.toThrow(/already has a Section Rose/);
    await expect(newSubject(` MATHS ${RUN}`)).rejects.toThrow(/already a subject/);
    await expect(
      call("academic.year.create", { data: { name: " this YEAR", startDate: day(400), endDate: day(700) } }),
    ).rejects.toThrow(/already has a session/);
    await expect(
      call("academic.term.create", { data: { academicYearId: year.id, name: "term 1", sequenceNumber: 9, startDate: day(100), endDate: day(110) } }),
    ).rejects.toThrow(/already has Term 1/);
    await expect(newClass("   ")).rejects.toThrow();
  });

  it("brings a retired subject back instead of losing its name for good", async () => {
    const subject = await newSubject(`Music ${RUN}`);
    await call("subject.deactivate", { id: subject.id });
    expect((await newSubject(`music ${RUN}`)).id).toBe(subject.id);
  });

  it("treats X100 and x100 as one admission number, blank names as no name", async () => {
    await admit(null, { admissionNumber: `X${RUN}` });
    await expect(admit(null, { admissionNumber: ` x${RUN} ` })).rejects.toThrow(/already used/);
    await expect(admit(null, { firstName: "  " })).rejects.toThrow();
  });
});

describe("details that can't be true", () => {
  it("refuses impossible dates, Aadhaar numbers and session lengths", async () => {
    await expect(admit(null, { dateOfBirth: "1800-01-01" })).rejects.toThrow(/too long ago/);
    await expect(admit(null, { dateOfBirth: "2015-02-30" })).rejects.toThrow(/does not exist/);
    await expect(admit(null, { admissionDate: "2010-01-01" })).rejects.toThrow(/before the student was born/);
    await expect(admit(null, { aadhaarNumber: "12" })).rejects.toThrow(/12 digits/);
    const session = (from: string, to: string) =>
      call("academic.year.create", { data: { name: `S ${uid()}`, startDate: from, endDate: to } });
    await expect(session(day(1000), day(1001))).rejects.toThrow(/few days/);
    await expect(session(day(1000), day(5000))).rejects.toThrow(/two years/);
  });

  it("points out a repeated Aadhaar number but still saves it", async () => {
    const aadhaarNumber = String(Math.floor(1e11 + Math.random() * 8e11));
    const first = await admit(null, { aadhaarNumber });
    const like = await call("student.possibleDuplicates", { firstName: "Other", lastName: "Name", dateOfBirth: "2014-05-05", aadhaarNumber });
    expect(like).toMatchObject([{ id: first.student.id, sameAadhaar: true }]);
    expect(await call("student.possibleDuplicates", { firstName: "Other", lastName: "Name", dateOfBirth: "2014-05-05" })).toEqual([]);
    await expect(admit(null, { aadhaarNumber })).resolves.toBeTruthy();
  });
});

describe("rolls and coming back", () => {
  it("reads 07 and 7 as one roll, also when it was typed before the section", async () => {
    const [klass, a] = await classWith("A");
    await admit({ classId: klass.id, sectionId: a.id, rollNumber: "7" });
    await expect(admit({ classId: klass.id, sectionId: a.id, rollNumber: "07" })).rejects.toThrow(/already used/);
    const later = await admit({ classId: klass.id, rollNumber: "7" });
    await expect(call("enrollment.assignSection", { id: later.enrollment.id, sectionId: a.id })).rejects.toThrow(/already used/);
    expect(await rolls(a.id)).toEqual(["7"]);
  });

  it("leaves the roll blank when someone else has it by the time a child rejoins", async () => {
    const [klass, a] = await classWith("A");
    const kid = await admit({ classId: klass.id, sectionId: a.id, rollNumber: "5" });
    await call("enrollment.leave", { id: kid.enrollment.id, data: { to: "withdrawn" } });
    await admit({ classId: klass.id, sectionId: a.id, rollNumber: "5" });
    await call("student.rejoin", { id: kid.student.id });
    expect((await rolls(a.id)).sort()).toEqual(["5", null]);
  });

  it("puts a rejoining child in the class that was picked, never in a retired one", async () => {
    const [old, a] = await classWith("A");
    const next = await newClass();
    const kid = await admit({ classId: old.id, sectionId: a.id });
    await call("enrollment.leave", { id: kid.enrollment.id, data: { to: "withdrawn" } });
    await call("academic.section.deactivate", { id: a.id });
    await call("academic.class.deactivate", { id: old.id });
    await expect(call("student.rejoin", { id: kid.student.id })).rejects.toThrow(/retired/);
    await call("student.rejoin", { id: kid.student.id, toClassId: next.id });
    const [row] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.studentId, kid.student.id));
    expect(row).toMatchObject({ classId: next.id, sectionId: null, enrollmentStatus: "admitted" });
  });
});

describe("exam papers keep what they stand on", () => {
  it("a class can't be retired, nor a session cut short, while a paper needs it", async () => {
    const klass = await newClass();
    const subject = await newSubject();
    await teach(klass.id, subject.id);
    await paperFor(klass.id, subject.id, day(120));
    await expect(call("academic.class.deactivate", { id: klass.id })).rejects.toThrow(/has papers for this class/);
    await expect(call("academic.year.update", { id: year.id, data: { endDate: day(110) } })).rejects.toThrow(/has a paper on/);
    await expect(call("academic.year.update", { id: year.id, data: { endDate: day(130) } })).resolves.toMatchObject({ endDate: day(130) });
  });

  it("a paper and its subject being taken off at the same moment never both go through", async () => {
    const term = (await call("academic.term.list", { academicYearId: year.id }))[0];
    for (let i = 0; i < 6; i++) {
      const klass = await newClass();
      const subject = await newSubject();
      const mapping = await teach(klass.id, subject.id);
      const [exam] = await db
        .insert(exams)
        .values({ ...base, academicYearId: year.id, termId: term.id, name: `Race ${uid()}` } as never)
        .returning();
      const [saved, removed] = await Promise.allSettled([
        call("exam.schedules.save", {
          id: exam!.id,
          schedules: [{ classId: klass.id, subjectId: subject.id, examDate: day(20), startTime: "09:00", durationMinutes: 60 }],
        }),
        call("assignment.subjectMapping.end", { id: mapping.id }),
      ]);
      expect([saved.status, removed.status].sort()).toEqual(["fulfilled", "rejected"]);
    }
  });
});

describe("attendance", () => {
  it("shows a moved child's old marks in the new section, so saving can't wipe an absence", async () => {
    const [klass, a, b] = await classWith("A", "B");
    const kid = await admit({ classId: klass.id, sectionId: a.id });
    await mark(a.id, day(-9), { [kid.student.id]: "absent" });
    await call("enrollment.move", { id: kid.enrollment.id, toClassId: klass.id, toSectionId: b.id });
    const mine = (rows: any[]) => rows.filter((r) => r.studentId === kid.student.id).map((r) => r.status);
    expect(mine(await call("attendance.status", { sectionId: b.id, date: day(-9) }))).toEqual(["absent"]);
    expect(mine(await call("attendance.status", { sectionId: a.id, date: day(-9) }))).toEqual(["absent"]);
    expect(mine(await call("attendance.statusHistory", { sectionId: b.id, fromDate: day(-10), toDate: day(-5) }))).toEqual(["absent"]);
  });

  it("can't be marked before the day comes", async () => {
    const [klass, a] = await classWith("A");
    const kid = await admit({ classId: klass.id, sectionId: a.id });
    await expect(mark(a.id, day(1), { [kid.student.id]: "present" })).rejects.toThrow(/hasn't come yet/);
    await expect(mark(a.id, today, { [kid.student.id]: "present" })).resolves.toEqual({ marked: 1 });
  });

  it("takes the same register from three people at once, with one row a child", async () => {
    const [klass, a] = await classWith("A");
    const kids = [await admit({ classId: klass.id, sectionId: a.id }), await admit({ classId: klass.id, sectionId: a.id })];
    for (const date of [day(-9), day(-8), day(-7), day(-6)]) {
      await Promise.all(
        ["present", "absent", "late"].map((status) => mark(a.id, date, Object.fromEntries(kids.map((k) => [k.student.id, status])))),
      );
      const rows = await db
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.sectionId, a.id), eq(attendanceRecords.date, date)));
      expect(rows).toHaveLength(2);
      // One person's save, whole: never half of one and half of another.
      expect(new Set(rows.map((r) => r.status)).size).toBe(1);
    }
  });

  it("period by period: a child present in period 2 isn't absent because period 1 is empty", async () => {
    const [klass, a] = await classWith("A");
    const kid = await admit({ classId: klass.id, sectionId: a.id });
    const period = (n: number) =>
      call("attendance.period.create", { sectionId: a.id, data: { academicYearId: year.id, name: `P${n}`, sequenceNumber: n } });
    const [first, second] = [await period(1), await period(2)];
    await expect(period(2)).rejects.toThrow(/already has a period/);
    await db.insert(attendancePolicies).values({ ...base, markingMode: "period_wise" } as never);
    try {
      const says = async () => (await call("attendance.status", { sectionId: a.id, date: day(-9) })).map((r: any) => r.status);
      await mark(a.id, day(-9), { [kid.student.id]: "present" }, second.id);
      expect(await says()).toEqual(["present"]);
      await mark(a.id, day(-9), { [kid.student.id]: "absent" }, first.id);
      expect(await says()).toEqual(["absent"]);
    } finally {
      await db.delete(attendancePolicies).where(eq(attendancePolicies.schoolId, base.schoolId));
    }
  });
});

describe("teachers", () => {
  it("lose a subject, and the access it gave, when the class stops taking it", async () => {
    const [klass, a] = await classWith("A");
    const subject = await newSubject();
    const mapping = await teach(klass.id, subject.id);
    const teacher = await newStaff();
    await giveSubject(a.id, teacher.id, subject.id);
    const access = () =>
      db
        .select()
        .from(roleAssignments)
        .where(and(eq(roleAssignments.userId, teacher.userId!), isNull(roleAssignments.revokedAt)));
    expect(await access()).toHaveLength(1);
    await call("assignment.subjectMapping.end", { id: mapping.id });
    expect(await access()).toHaveLength(0);
    const seats = await db.select().from(sectionTeacherAssignments).where(eq(sectionTeacherAssignments.staffId, teacher.id));
    expect(seats.every((s) => s.effectiveTo !== null)).toBe(true);
  });

  it("explains a repeat in plain words", async () => {
    const [klass, a] = await classWith("A");
    const subject = await newSubject();
    await teach(klass.id, subject.id);
    await expect(teach(klass.id, subject.id)).rejects.toThrow("This class already has that subject this session.");
    const teacher = await newStaff();
    await giveSubject(a.id, teacher.id, subject.id);
    await expect(giveSubject(a.id, teacher.id, subject.id)).rejects.toThrow("This teacher already teaches that here.");
    const kid = await admit({ classId: klass.id });
    await expect(
      call("enrollment.create", { data: { studentId: kid.student.id, academicYearId: year.id, classId: klass.id } }),
    ).rejects.toThrow(/already has a class this session/);
  });
});

describe("parents", () => {
  const parent = (studentId: string, firstName: string, relation: string, more = {}) =>
    call("guardian.add", { id: studentId, firstName, relation, phone: phone(), ...more });
  const open = async (studentId: string) =>
    (await db.select().from(studentGuardians).where(eq(studentGuardians.studentId, studentId))).filter((g) => !g.endedOn);

  it("a double press links a parent once, and there is only ever one main parent", async () => {
    const { student: kid } = await admit(null);
    const number = phone();
    const twice = await Promise.allSettled([1, 2].map(() => parent(kid.id, "Ravi", "father", { phone: number, isPrimary: true })));
    expect(twice.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((twice.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/already linked/);
    await Promise.all([parent(kid.id, "Mina", "mother", { isPrimary: true }), parent(kid.id, "Bapi", "uncle", { isPrimary: true })]);
    const links = await open(kid.id);
    expect(links).toHaveLength(3);
    expect(links.filter((g) => g.isPrimary)).toHaveLength(1);
  });

  it("taking the main parent off makes another one the main parent", async () => {
    const { student: kid } = await admit(null);
    await parent(kid.id, "Mina", "mother");
    const father = await parent(kid.id, "Ravi", "father", { isPrimary: true });
    await call("guardian.detach", { id: kid.id, guardianId: father.id });
    const left = await open(kid.id);
    expect(left).toHaveLength(1);
    expect(left[0]!.isPrimary).toBe(true);
    await expect(call("guardian.update", { id: kid.id, guardianId: father.id, isPrimary: true })).rejects.toThrow(/Add them again first/);
  });
});
