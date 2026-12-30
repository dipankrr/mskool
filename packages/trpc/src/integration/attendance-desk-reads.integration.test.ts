import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray, like } from "drizzle-orm";

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  attendanceRecords,
  attendanceSummary,
  dailyAttendanceStatus,
  notificationEvents,
  notifications,
  studentAssignments,
  studentEnrollments,
  students,
} from "@repo/db/schema";
import { attendanceService, enrollmentService, studentService } from "@repo/services";

import { buildWorld } from "./world";

/**
 * The office desk's reads (ADR-086): every student's day with absence runs,
 * the recent trend, and each section month by month — all under the caller's
 * no-widening scope.
 */
describe("attendance desk reads", () => {
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let school: DataScope;
  let otherSection: DataScope;
  const RUN = Date.now().toString(36);
  let days: string[] = [];
  let away: string;
  let here: string;

  const removeTestStudents = async () => {
    const ids = db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.schoolId, world.schoolA1Id), like(students.admissionNumber, "ATTD-%")));
    const enrollments = db.select({ id: studentEnrollments.id }).from(studentEnrollments).where(inArray(studentEnrollments.studentId, ids));
    await db.delete(studentAssignments).where(inArray(studentAssignments.studentEnrollmentId, enrollments));
    await db.delete(attendanceRecords).where(inArray(attendanceRecords.studentId, ids));
    await db.delete(dailyAttendanceStatus).where(inArray(dailyAttendanceStatus.studentId, ids));
    await db.delete(attendanceSummary).where(inArray(attendanceSummary.studentId, ids));
    await db.delete(notifications).where(inArray(notifications.studentId, ids));
    await db.delete(notificationEvents).where(inArray(notificationEvents.studentId, ids));
    await db.delete(studentEnrollments).where(inArray(studentEnrollments.studentId, ids));
    await db.delete(students).where(and(eq(students.schoolId, world.schoolA1Id), like(students.admissionNumber, "ATTD-%")));
  };

  const admit = async (n: number, enrollmentDate: string) => {
    const student = await studentService.createStudent(school, {
      admissionNumber: `ATTD-${RUN}-${n}`,
      firstName: `Desk${RUN}`,
      lastName: `Child${n}`,
      gender: "male",
      dateOfBirth: "2015-01-01",
    });
    await enrollmentService.createEnrollment(school, {
      studentId: student.id,
      academicYearId: world.currentYearAId,
      classId: world.class6Id,
      sectionId: world.section6aId,
      enrollmentDate,
    });
    return student.id;
  };

  beforeAll(async () => {
    world = await buildWorld();
    school = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null };
    otherSection = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: world.class6Id, sectionId: world.section6bId };
    await removeTestStudents();
    // Three school days in a row on the fixture calendar, all in one month.
    const working = await db
      .select({ date: academicCalendar.date })
      .from(academicCalendar)
      .where(and(eq(academicCalendar.schoolId, world.schoolA1Id), eq(academicCalendar.academicYearId, world.currentYearAId), eq(academicCalendar.dayType, "working")))
      .orderBy(asc(academicCalendar.date));
    for (let i = 0; i + 2 < working.length; i++) {
      const trio = working.slice(i, i + 3).map((r) => r.date);
      if (trio[0]!.slice(0, 7) === trio[2]!.slice(0, 7)) {
        days = trio;
        break;
      }
    }
    expect(days).toHaveLength(3);
    away = await admit(1, days[0]!);
    here = await admit(2, days[0]!);
    const statuses = [
      ["absent", "present"],
      ["absent", "late"],
      ["absent", "present"],
    ] as const;
    for (const [i, day] of days.entries()) {
      await attendanceService.markAttendance(
        school,
        { sectionId: world.section6aId, date: day, entries: [{ studentId: away, status: statuses[i]![0] }, { studentId: here, status: statuses[i]![1] }] },
        world.users.teacherC6,
      );
    }
  });

  afterAll(removeTestStudents);

  it("lists who was away, with how many days running", async () => {
    const rows = await attendanceService.dayList([school], world.schoolA1Id, { academicYearId: world.currentYearAId, from: days[2]!, to: days[2]!, awayOnly: true });
    const mine = rows.filter((r) => r.studentId === away || r.studentId === here);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ studentId: away, status: "absent", absentRun: 3, sectionId: world.section6aId });
    expect(mine[0]!.name).toContain(`Desk${RUN}`);
  });

  it("lists everyone, and late is not an absence", async () => {
    const rows = await attendanceService.dayList([school], world.schoolA1Id, { academicYearId: world.currentYearAId, from: days[0]!, to: days[2]! });
    const mineHere = rows.filter((r) => r.studentId === here);
    expect(mineHere.map((r) => r.status)).toEqual(["present", "late", "present"]);
    expect(mineHere.every((r) => r.absentRun === null)).toBe(true);
    const runs = rows.filter((r) => r.studentId === away).map((r) => r.absentRun);
    expect(runs).toEqual([1, 2, 3]);
  });

  it("does not widen past the caller's section", async () => {
    const rows = await attendanceService.dayList([otherSection], world.schoolA1Id, { academicYearId: world.currentYearAId, from: days[0]!, to: days[2]! });
    expect(rows.some((r) => r.studentId === away || r.studentId === here)).toBe(false);
  });

  it("counts the recent days and the month", async () => {
    const trend = await attendanceService.trend([school], world.schoolA1Id, { academicYearId: world.currentYearAId, to: days[2]!, days: 3 });
    expect(trend.map((r) => r.date)).toEqual(days);
    for (const r of trend) expect(r.marked).toBeGreaterThanOrEqual(2);

    const monthly = await attendanceService.monthly([school], world.schoolA1Id, { academicYearId: world.currentYearAId });
    const month = monthly.find((r) => r.sectionId === world.section6aId && r.year === Number(days[0]!.slice(0, 4)) && r.month === Number(days[0]!.slice(5, 7)));
    expect(month).toBeDefined();
    expect(month!.marked).toBeGreaterThanOrEqual(6);
    // The always-absent student is below 75% for the month.
    expect(month!.below75).toBeGreaterThanOrEqual(1);
  });
});
