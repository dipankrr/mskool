import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * SCHOOL HOOKS against real Postgres:
 *
 *   - section move: the family hears of the new section and the new class
 *     teacher of the new student, once each; a refused move (same section)
 *     and a class correction with no section say nothing;
 *   - new student: admitting (admit flow, plain enrol, first section) into a
 *     section of the running session tells its class teacher; another
 *     session's section says nothing;
 *   - day changed: a future day made a half day, or a future holiday taken
 *     back, is one event per save; a past date, a day already a half day, and
 *     a working day saved as working say nothing; a holiday made a half day
 *     is the half-day notice only.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run; nothing is
 * deleted.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  notificationEvents,
  notifications,
  sectionTeacherAssignments,
  sections,
  staff,
  studentPortalAccess,
  user,
} from "@repo/db/schema";
import {
  academicService,
  admissionService,
  attendanceService,
  enrollmentService,
  notificationService,
  organizationService,
  studentService,
  todayInIst,
} from "@repo/services";
import { and, eq } from "drizzle-orm";

const RUN = `nes-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const shift = (n: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const w = {} as {
  scope: DataScope;
  yearId: string;
  nextYearId: string;
  classId: string;
  sectionA: string;
  sectionB: string;
  nextSection: string;
  teacher: string;
  family: string;
};

let serial = 0;

const eventsOf = (kind: string, where: { studentId?: string; dedupeKey?: string } = {}) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
        where.studentId ? eq(notificationEvents.studentId, where.studentId) : undefined,
        where.dedupeKey ? eq(notificationEvents.dedupeKey, where.dedupeKey) : undefined,
      ),
    );

/** What one tick would do for this one event, and nothing else. */
async function fanOut(eventId: string): Promise<number> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(notificationEvents).where(eq(notificationEvents.id, eventId));
    const made = await notificationService.fanOut(tx, row!);
    await tx
      .update(notificationEvents)
      .set({ status: made > 0 ? "done" : "cancelled", processedAt: new Date() })
      .where(eq(notificationEvents.id, eventId));
    return made;
  });
}

const newStudent = async (firstName: string) => {
  serial += 1;
  return studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${serial}`,
    firstName,
    lastName: "Notify",
    gender: "female",
    dateOfBirth: "2015-01-01",
  });
};

const enrol = (studentId: string, sectionId: string | null, academicYearId = w.yearId) =>
  enrollmentService.createEnrollment(w.scope, { studentId, academicYearId, classId: w.classId, sectionId });

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NS1", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  // The running session around today, and next year's beside it.
  const y = Number(TODAY.slice(0, 4));
  const start = `${y - 1}-04-01`;
  const end = `${y + 1}-03-31`;
  const [year] = await db
    .insert(academicYears)
    .values({ ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" })
    .returning();
  w.yearId = year!.id;
  await academicService.setCurrentAcademicYear(w.scope, year!.id);
  const [next] = await db
    .insert(academicYears)
    .values({ ...t, name: "Next", startDate: `${y + 1}-04-01`, endDate: `${y + 2}-03-31`, originalEndDate: `${y + 2}-03-31`, status: "upcoming" })
    .returning();
  w.nextYearId = next!.id;

  w.classId = (await academicService.createClass(w.scope, { name: "NS 6", numericOrder: 6 })).id;
  type SectionInput = Parameters<typeof academicService.createSection>[1];
  for (const [academicYearId, name] of [
    [year!.id, "A"],
    [year!.id, "B"],
    [next!.id, "C"],
  ] as const) {
    await academicService.createSection(w.scope, { academicYearId, classId: w.classId, name } as SectionInput);
  }
  const all = await db.select({ id: sections.id, name: sections.name }).from(sections).where(eq(sections.classId, w.classId));
  w.sectionA = all.find((s) => s.name === "A")!.id;
  w.sectionB = all.find((s) => s.name === "B")!.id;
  w.nextSection = all.find((s) => s.name === "C")!.id;

  const person = async (role: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: `${role}-${RUN}`, name: role, email: `${role}-${RUN}@notify.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    return u!.id;
  };
  w.teacher = await person("teacher");
  w.family = await person("family");

  // The class teacher of B (and of next year's C, to show the session check is what stops it).
  const [teacher] = await db
    .insert(staff)
    .values({ ...t, employeeCode: `${RUN}-T`, firstName: "Ritika", lastName: "Teacher", dateOfJoining: "2022-04-01", userId: w.teacher })
    .returning();
  await db.insert(sectionTeacherAssignments).values([
    { ...t, sectionId: w.sectionB, academicYearId: year!.id, staffId: teacher!.id, role: "class_teacher", effectiveFrom: start },
    { ...t, sectionId: w.nextSection, academicYearId: next!.id, staffId: teacher!.id, role: "class_teacher", effectiveFrom: start },
  ]);

  // Calendar days ahead and behind, as the generator would have left them.
  await db.insert(academicCalendar).values(
    [-3, 5, 6, 7, 8, 9, 30, 31, 32].map((n) => ({ ...t, academicYearId: year!.id, date: shift(n), dayType: "working" as const })),
  );
}, 180_000);

const newStudentKey = (studentId: string, sectionId: string) => `staff.new_student:${studentId}:${sectionId}`;

describe("section move", () => {
  it("A → B tells the family and B's class teacher, once each", async () => {
    const kid = await newStudent("Asha");
    const enrollment = await enrol(kid.id, w.sectionA);
    await db.insert(studentPortalAccess).values({ userId: w.family, studentId: kid.id, isActive: true });

    await enrollmentService.moveEnrollment(w.scope, enrollment.id, { classId: w.classId, sectionId: w.sectionB });

    const moved = await eventsOf("student.section_moved", { studentId: kid.id });
    expect(moved).toHaveLength(1);
    expect(moved[0]!.dedupeKey).toBe(`student.section_moved:${enrollment.id}:${w.sectionB}`);
    expect(moved[0]!.params).toEqual({ section: "NS 6 B" });

    const joined = await eventsOf("staff.new_student", { dedupeKey: newStudentKey(kid.id, w.sectionB) });
    expect(joined).toHaveLength(1);
    expect(joined[0]!.studentId).toBe(kid.id);
    expect(joined[0]!.params).toEqual({ sectionId: w.sectionB, section: "NS 6 B", student: "Asha Notify" });

    expect(await fanOut(moved[0]!.id)).toBe(1);
    const familyInbox = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.studentId, kid.id), eq(notifications.kind, "student.section_moved")));
    expect(familyInbox).toHaveLength(1);
    expect(familyInbox[0]!.title).toBe("Asha is now in NS 6 B");

    expect(await fanOut(joined[0]!.id)).toBe(1);
    const staffInbox = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.organizationId, w.scope.organizationId), eq(notifications.userId, w.teacher), eq(notifications.kind, "staff.new_student")));
    expect(staffInbox).toHaveLength(1);
    expect(staffInbox[0]!.title).toBe("New student in NS 6 B");

    // The same section again is refused, and says nothing more.
    await expect(
      enrollmentService.moveEnrollment(w.scope, enrollment.id, { classId: w.classId, sectionId: w.sectionB }),
    ).rejects.toThrow();
    expect(await eventsOf("student.section_moved", { studentId: kid.id })).toHaveLength(1);
    expect(await eventsOf("staff.new_student", { studentId: kid.id })).toHaveLength(2); // A at enrol, B at move
  });

  it("a move that leaves the section empty says nothing", async () => {
    const kid = await newStudent("Ravi");
    const enrollment = await enrol(kid.id, w.sectionA);
    await enrollmentService.moveEnrollment(w.scope, enrollment.id, { classId: w.classId, sectionId: null });
    expect(await eventsOf("student.section_moved", { studentId: kid.id })).toHaveLength(0);
    expect(await eventsOf("staff.new_student", { studentId: kid.id })).toHaveLength(1); // A at enrol only
  });
});

describe("new student", () => {
  it("the admit flow into B makes one event for B's class teacher", async () => {
    serial += 1;
    const saved = await admissionService.admit(w.scope, w.teacher, {
      student: { admissionNumber: `${RUN}-${serial}`, firstName: "Mira", lastName: "Notify", gender: "female", dateOfBirth: "2015-01-01" },
      enrollment: { academicYearId: w.yearId, classId: w.classId, sectionId: w.sectionB },
    });
    const rows = await eventsOf("staff.new_student", { studentId: saved.student.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toBe(newStudentKey(saved.student.id, w.sectionB));
    expect(rows[0]!.params).toEqual({ sectionId: w.sectionB, section: "NS 6 B", student: "Mira Notify" });
    expect(await eventsOf("student.section_moved", { studentId: saved.student.id })).toHaveLength(0);
  });

  it("admitted without a section says nothing; the first section then does", async () => {
    const kid = await newStudent("Tara");
    const enrollment = await enrol(kid.id, null);
    expect(await eventsOf("staff.new_student", { studentId: kid.id })).toHaveLength(0);
    await enrollmentService.assignSection(w.scope, enrollment.id, { sectionId: w.sectionB });
    const rows = await eventsOf("staff.new_student", { studentId: kid.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params).toEqual({ sectionId: w.sectionB, section: "NS 6 B", student: "Tara Notify" });
    expect(await eventsOf("student.section_moved", { studentId: kid.id })).toHaveLength(0);
  });

  it("a section of another session says nothing", async () => {
    const kid = await newStudent("Neel");
    await enrol(kid.id, w.nextSection, w.nextYearId);
    expect(await eventsOf("staff.new_student", { studentId: kid.id })).toHaveLength(0);
  });
});

describe("day changed", () => {
  const keyOf = (change: string, dates: string[]) => `attendance.day_changed:${change}:${w.scope.schoolId}:${dates.join(",")}`;
  const touching = async (date: string) =>
    (await eventsOf("attendance.day_changed")).filter((e) => (e.params.dates as string[]).includes(date));

  it("a future working day made a half day is one event; saving it again is not news", async () => {
    const day = shift(5);
    await attendanceService.upsertCalendarDay(
      w.scope,
      { academicYearId: w.yearId, date: day, dayType: "half_day", reason: "Annual sports" },
      w.teacher,
    );
    await attendanceService.upsertCalendarDay(w.scope, { academicYearId: w.yearId, date: day, dayType: "half_day" }, w.teacher);
    const rows = await eventsOf("attendance.day_changed", { dedupeKey: keyOf("half_day", [day]) });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.studentId).toBeNull();
    expect(rows[0]!.params).toEqual({ change: "half_day", dates: [day], reason: "Annual sports", academicYearId: w.yearId });
    expect(await touching(day)).toHaveLength(1);
  });

  it("a past date made a half day says nothing", async () => {
    const day = shift(-3);
    await attendanceService.setCalendarDays(w.scope, { academicYearId: w.yearId, dates: [day], dayType: "half_day" }, w.teacher);
    expect(await touching(day)).toHaveLength(0);
  });

  it("future holidays taken back in one save are one reopened event", async () => {
    const days = [shift(7), shift(6)];
    await attendanceService.setCalendarDays(w.scope, { academicYearId: w.yearId, dates: days, dayType: "holiday", reason: "Break" }, w.teacher);
    await attendanceService.setCalendarDays(w.scope, { academicYearId: w.yearId, dates: days, dayType: "working" }, w.teacher);
    const sorted = [...days].sort();
    const rows = await eventsOf("attendance.day_changed", { dedupeKey: keyOf("reopened", sorted) });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params).toEqual({ change: "reopened", dates: sorted, academicYearId: w.yearId });
    expect(await touching(days[0]!)).toHaveLength(1);
  });

  it("a working day saved as working or an exam day says nothing", async () => {
    const day = shift(8);
    await attendanceService.setCalendarDays(w.scope, { academicYearId: w.yearId, dates: [day], dayType: "working" }, w.teacher);
    await attendanceService.upsertCalendarDay(w.scope, { academicYearId: w.yearId, date: day, dayType: "exam_day" }, w.teacher);
    expect(await touching(day)).toHaveLength(0);
  });

  it("a holiday made a half day is the half-day notice only", async () => {
    const day = shift(9);
    await attendanceService.upsertCalendarDay(w.scope, { academicYearId: w.yearId, date: day, dayType: "holiday" }, w.teacher);
    await attendanceService.upsertCalendarDay(w.scope, { academicYearId: w.yearId, date: day, dayType: "half_day" }, w.teacher);
    const rows = await touching(day);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params.change).toBe("half_day");
  });

  it("many dates make a hashed key under 200 characters", async () => {
    const days = [30, 31, 32].map(shift);
    // Long enough that the plain key would pass 200 characters.
    const extra = Array.from({ length: 12 }, (_, i) => shift(40 + i));
    await db.insert(academicCalendar).values(
      extra.map((date) => ({ organizationId: w.scope.organizationId, schoolId: w.scope.schoolId!, academicYearId: w.yearId, date, dayType: "working" as const })),
    );
    await attendanceService.setCalendarDays(w.scope, { academicYearId: w.yearId, dates: [...days, ...extra], dayType: "half_day" }, w.teacher);
    const rows = await touching(days[0]!);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey!.length).toBeLessThanOrEqual(200);
    expect((rows[0]!.params.dates as string[]).length).toBe(15);
  });
});
