import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A CHILD'S CLASSES (ADR-115), against real Postgres and through the router:
 *
 *   - only the published timetable, with breaks, empty periods left out;
 *   - the day's cover is the teacher shown, on that day only;
 *   - sections sitting together follow their joint grid;
 *   - a timetable that starts later takes over on its date;
 *   - another family's child, and a staff login, are refused.
 *
 * Nothing is deleted. One branch per run.
 */
vi.setConfig({ testTimeout: 60_000 });

import type { DataScope } from "@repo/authz";
import { invalidateUserAuthCache } from "@repo/authz";
import { addDays, weekdayOf, type TimetableSetup } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { academicYears, classSubjectMappings, schools, sectionTeacherAssignments, staff, studentPortalAccess, subjects } from "@repo/db/schema";
import { academicService, enrollmentService, studentService, todayInIst } from "@repo/services";
import { eq } from "drizzle-orm";
import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = randomUUID().slice(0, 8);
const TODAY = todayInIst();
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
const codeOf = (p: Promise<unknown>) => p.then(() => "OK", (e: { code?: string }) => e.code);

let admin: ReturnType<typeof callerOf>;
let parent: ReturnType<typeof callerOf>;
let args: { organizationId: string; schoolId: string; academicYearId: string };
let childA: string;
let childB: string;
let childNoSection: string;
let stranger: string;
let sectionA: string;
const teacher = {} as Record<"Rita" | "Sen", string>;

const read = async (studentId: string) => {
  const out = await parent.portalTimetable.days({ studentId });
  const days = new Map(out.days.map((d) => [d.date, d]));
  /** "Maths Rita Roy, Break, Science Sen Roy" */
  const say = (date: string) =>
    days.get(date)?.rows.map((r) => (r.kind === "break" ? r.name : [r.name, ...r.teachers.map((i) => out.teachers[i]!.name)].join(" "))).join(", ") ?? "none";
  return { out, days, say };
};

beforeAll(async () => {
  const org = await findOrCreateOrganization(`pt-${RUN}`, `Family timetable ${RUN}`);
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `PT${RUN}`, `Family timetable ${RUN}`);
  const own = { organizationId: org.id, schoolId: school.id };
  const scope: DataScope = { ...own, classId: null, sectionId: null };
  const adminUser = await findOrCreateUser(`pt-${RUN}-admin`);
  await findOrCreateAssignment({ userId: adminUser.id, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  admin = callerOf(adminUser.id);

  const year = await academicService.createAcademicYear(scope as never, { name: "PT", startDate: addDays(TODAY, -90), endDate: addDays(TODAY, 200) });
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, year.id));
  args = { ...own, academicYearId: year.id };
  const six = await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 });
  const a = (await academicService.createSection(scope as never, { name: "A", classId: six.id, academicYearId: year.id })).id;
  sectionA = a;
  const b = (await academicService.createSection(scope as never, { name: "B", classId: six.id, academicYearId: year.id })).id;
  const [maths, science] = await db.insert(subjects).values(["Maths", "Science"].map((name) => ({ ...own, name }))).returning();
  await db.insert(classSubjectMappings).values([maths!, science!].map((s, i) => ({ ...own, classId: six.id, academicYearId: year.id, subjectId: s.id, sequenceNumber: i })));
  for (const name of ["Rita", "Sen"] as const) {
    const [row] = await db.insert(staff).values({ ...own, employeeCode: `PT-${RUN}-${name}`, firstName: name, lastName: "Roy", teachesClasses: true }).returning();
    teacher[name] = row!.id;
  }

  const admit = async (firstName: string, sectionId?: string) => {
    const student = await studentService.createStudent(scope, { admissionNumber: `PT-${RUN}-${firstName}`, firstName, lastName: "Das", gender: "female", dateOfBirth: "2015-01-01" });
    await enrollmentService.createEnrollment(scope, { studentId: student.id, academicYearId: year.id, classId: six.id, ...(sectionId ? { sectionId } : {}), enrollmentDate: addDays(TODAY, -60) });
    return student.id;
  };
  childA = await admit("Asha", a);
  childB = await admit("Bina", b);
  childNoSection = await admit("Chitra");
  stranger = await admit("Dola", a);
  const parentUser = await findOrCreateUser(`pt-${RUN}-parent`);
  await db.insert(studentPortalAccess).values([childA, childB, childNoSection].map((studentId) => ({ userId: parentUser.id, studentId, isActive: true })));
  await invalidateUserAuthCache(parentUser.id);
  parent = callerOf(parentUser.id);

  // Every day: Maths with Rita, a break, nothing, Assembly. In two days A and B sit together for Science with Sen.
  const timing = randomUUID();
  const together = randomUUID();
  const P = { k: "P" as const, min: 40 };
  const setup: TimetableSetup = {
    timings: [{ id: timing, name: "Day", days: Array.from({ length: 7 }, () => ({ start: 470, rows: [P, { k: "B" as const, name: "Break", min: 20 }, P, P] })) }],
    sectionTimings: { [a]: timing, [b]: timing },
    exceptions: [],
    groups: [{ id: together, sectionIds: [a, b], from: addDays(TODAY, 2), to: addDays(TODAY, 2) }],
  };
  const every = (ownerId: string, period: number, lesson: { subjectId: string | null; label: string | null; staffId: string | null }) =>
    Array.from({ length: 7 }, (_, weekday) => ({ ownerId, weekday, period, lesson: { ...lesson, staff2Id: null, jointId: null } }));
  const first = await admin.timetable.save({
    ...args,
    saveId: randomUUID(),
    baseRevision: 0,
    setup,
    cells: [
      ...every(a, 0, { subjectId: maths!.id, label: null, staffId: teacher.Rita }),
      ...every(a, 2, { subjectId: null, label: "Assembly", staffId: null }),
      ...every(together, 0, { subjectId: science!.id, label: null, staffId: teacher.Sen }),
    ],
  });
  await admin.timetable.publish({ ...args, revision: first.revision, effectiveFrom: TODAY, endAssignmentIds: [] });
  await admin.timetable.setCovers({ ...args, date: TODAY, items: [{ ownerId: a, period: 0, awayId: teacher.Rita, staffId: teacher.Sen }] });
  // From the fifth day P1 is Science with Rita. After that a draft that nobody has published.
  const second = await admin.timetable.save({ ...args, saveId: randomUUID(), baseRevision: first.revision, setup, cells: every(a, 0, { subjectId: science!.id, label: null, staffId: teacher.Rita }) });
  await admin.timetable.publish({ ...args, revision: second.revision, effectiveFrom: addDays(TODAY, 5), endAssignmentIds: [] });
  await admin.timetable.save({ ...args, saveId: randomUUID(), baseRevision: second.revision, setup, cells: every(a, 0, { subjectId: null, label: "Secret plan", staffId: null }) });
});

describe("a child's classes", () => {
  it("shows the day as it runs: cover, break, a plain label, and no empty period", async () => {
    const { out, days, say } = await read(childA);
    expect(out.from).toBe(TODAY);
    expect(say(TODAY)).toBe("Maths Sen Roy, Break, Assembly");
    expect(days.get(TODAY)).toMatchObject({ starts: 470, ends: 610 });
    expect(days.get(TODAY)!.rows[2]).toMatchObject({ isSubject: false, starts: 570, ends: 610 });
    expect(say(addDays(TODAY, 1))).toBe("Maths Rita Roy, Break, Assembly");
  });

  it("follows sections that sit together, on their dates only", async () => {
    const [mine, theirs] = await Promise.all([read(childA), read(childB)]);
    expect(mine.say(addDays(TODAY, 2))).toBe("Science Sen Roy, Break");
    expect(theirs.say(addDays(TODAY, 2))).toBe("Science Sen Roy, Break");
    expect(theirs.out.days).toHaveLength(1);
  });

  it("moves to the next timetable on its date, and never reads the draft", async () => {
    const { out, say } = await read(childA);
    expect(say(addDays(TODAY, 4))).toBe("Maths Rita Roy, Break, Assembly");
    expect(say(addDays(TODAY, 5))).toBe("Science Rita Roy, Break, Assembly");
    expect(JSON.stringify(out)).not.toContain("Secret plan");
    expect(out.days.at(-1)!.date).toBe(addDays(TODAY, 10));
    expect(weekdayOf(out.days[0]!.date)).toBe(weekdayOf(TODAY));
  });

  it("carries no staff ids", async () => {
    const { out } = await read(childA);
    expect(JSON.stringify(out)).not.toContain(teacher.Rita);
  });

  it("is empty without a section, and refused for anyone else", async () => {
    expect((await read(childNoSection)).out).toMatchObject({ days: [], teachers: [] });
    expect(await codeOf(parent.portalTimetable.days({ studentId: stranger }))).toBe("NOT_FOUND");
    expect(await codeOf(admin.portalTimetable.days({ studentId: childA }))).toBe("FORBIDDEN");
  });
});

describe("a child's details (ADR-116)", () => {
  it("gives the card's facts and the school's contact, and the class teacher only where the school has them", async () => {
    await db.insert(sectionTeacherAssignments).values({ ...args, sectionId: sectionA, staffId: teacher.Rita, role: "class_teacher", effectiveFrom: addDays(TODAY, -10) });
    await db.update(schools).set({ phone: "033 1234 5678", city: "Kolkata", classTeachersEnabled: false }).where(eq(schools.id, args.schoolId));
    const off = await parent.portal.children.details({ studentId: childA });
    expect(off).toMatchObject({ admissionNumber: `PT-${RUN}-Asha`, dateOfBirth: "2015-01-01", bloodGroup: null, classTeacher: null, school: { phone: "033 1234 5678" } });
    expect(off.school.address).toContain("Kolkata");
    await db.update(schools).set({ classTeachersEnabled: true }).where(eq(schools.id, args.schoolId));
    expect((await parent.portal.children.details({ studentId: childA })).classTeacher).toEqual({ name: "Rita Roy", photo: null });
    expect((await parent.portal.children.details({ studentId: childB })).classTeacher).toBeNull();
    expect((await parent.portal.children.details({ studentId: childNoSection })).classTeacher).toBeNull();
  });

  it("is refused for anyone else's child, and for a staff login", async () => {
    expect(await codeOf(parent.portal.children.details({ studentId: stranger }))).toBe("NOT_FOUND");
    expect(await codeOf(admin.portal.children.details({ studentId: childA }))).toBe("FORBIDDEN");
  });
});
