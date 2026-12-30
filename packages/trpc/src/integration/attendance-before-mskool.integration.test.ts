import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray, like } from "drizzle-orm";

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  attendanceRecords,
  attendanceSummary,
  dailyAttendanceStatus,
  notificationEvents,
  notifications,
  studentAssignments,
  studentEnrollments,
  students,
} from "@repo/db/schema";
import { attendanceService, enrollmentService, spread, studentService } from "@repo/services";

import { buildWorld } from "./world";

/**
 * Attendance before mskool (ADR-087, release 2): a paper register month read
 * by the school's chatbot, and monthly totals typed by hand.
 */
describe("attendance before mskool", () => {
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let school: DataScope;
  const RUN = Date.now().toString(36);
  let serial = 0;
  let days: string[] = [];

  const admit = async (enrollmentDate: string) => {
    serial += 1;
    const student = await studentService.createStudent(school, {
      admissionNumber: `ATTB-${RUN}-${serial}`,
      firstName: `Before${RUN}`,
      lastName: `Child${serial}`,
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

  const removeTestStudents = async () => {
    const mine = db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.schoolId, world.schoolA1Id), like(students.admissionNumber, "ATTB-%")));
    const enrollments = db.select({ id: studentEnrollments.id }).from(studentEnrollments).where(inArray(studentEnrollments.studentId, mine));
    await db.delete(studentAssignments).where(inArray(studentAssignments.studentEnrollmentId, enrollments));
    await db.delete(attendanceRecords).where(inArray(attendanceRecords.studentId, mine));
    await db.delete(dailyAttendanceStatus).where(inArray(dailyAttendanceStatus.studentId, mine));
    await db.delete(attendanceSummary).where(inArray(attendanceSummary.studentId, mine));
    await db.delete(notifications).where(inArray(notifications.studentId, mine));
    await db.delete(notificationEvents).where(inArray(notificationEvents.studentId, mine));
    await db.delete(studentEnrollments).where(inArray(studentEnrollments.studentId, mine));
    await db.delete(students).where(and(eq(students.schoolId, world.schoolA1Id), like(students.admissionNumber, "ATTB-%")));
  };

  const statusOf = (studentId: string) =>
    db
      .select({ date: dailyAttendanceStatus.date, status: dailyAttendanceStatus.status, source: dailyAttendanceStatus.source })
      .from(dailyAttendanceStatus)
      .where(eq(dailyAttendanceStatus.studentId, studentId))
      .orderBy(asc(dailyAttendanceStatus.date));

  beforeAll(async () => {
    world = await buildWorld();
    school = { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null };
    await removeTestStudents();
    const [year] = await db.select().from(academicYears).where(eq(academicYears.id, world.currentYearAId));
    const rows = await db
      .select({ date: academicCalendar.date })
      .from(academicCalendar)
      .where(
        and(
          eq(academicCalendar.academicYearId, world.currentYearAId),
          eq(academicCalendar.schoolId, world.schoolA1Id),
          inArray(academicCalendar.dayType, ["working", "half_day", "exam_day"]),
        ),
      )
      .orderBy(asc(academicCalendar.date));
    days = rows.map((r) => r.date).filter((d) => d >= year!.startDate);
  }, 120_000);

  afterAll(removeTestStudents);

  it("spreads a month's absences evenly, never twice on one day", () => {
    expect(spread(10, 3)).toEqual([1, 5, 8]);
    expect(new Set(spread(22, 22)).size).toBe(22);
    expect(spread(5, 0)).toEqual([]);
  });

  it("brings in a register month, keeps what's there unless told, and a hand mark makes it real", async () => {
    const a = await admit(days[0]!);
    const month = days[0]!.slice(0, 7);
    const three = days.filter((d) => d.startsWith(month)).slice(0, 3);
    const marks = [
      { date: three[0]!, status: "present" as const },
      { date: three[1]!, status: "absent" as const },
      { date: three[2]!, status: "late" as const },
    ];
    const sunday = (() => {
      for (let d = new Date(`${month}-01T00:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
        const iso = d.toISOString().slice(0, 10);
        if (!days.includes(iso)) return iso;
      }
    })();
    const input = (m: typeof marks, replace = false) => ({ sectionId: world.section6aId, month, replace, rows: [{ studentId: a, marks: m }] });

    await expect(attendanceService.importRegisterMonth(school, input([...marks, { date: sunday, status: "present" }]), world.users.teacherC6)).rejects.toThrow(/school days/);
    expect(await attendanceService.importRegisterMonth(school, input(marks), world.users.teacherC6)).toEqual({ saved: 3, kept: 0 });
    expect((await statusOf(a)).map((r) => [r.status, r.source])).toEqual([
      ["present", "register"],
      ["absent", "register"],
      ["late", "register"],
    ]);

    const changed = marks.map((m) => ({ ...m, status: "present" as const }));
    expect(await attendanceService.importRegisterMonth(school, input(changed), world.users.teacherC6)).toEqual({ saved: 0, kept: 3 });
    expect((await statusOf(a))[1]!.status).toBe("absent");
    expect(await attendanceService.importRegisterMonth(school, input(changed, true), world.users.teacherC6)).toEqual({ saved: 3, kept: 0 });
    expect((await statusOf(a)).every((r) => r.status === "present")).toBe(true);

    await attendanceService.markAttendance(school, { sectionId: world.section6aId, date: three[1]!, entries: [{ studentId: a, status: "absent" }] }, world.users.teacherC6);
    expect((await statusOf(a))[1]).toMatchObject({ status: "absent", source: "marked" });

    // A month with real marks can't take a total.
    await expect(attendanceService.fillFromTotals(school, { sectionId: world.section6aId, rows: [{ studentId: a, month, present: 1 }] }, world.users.teacherC6)).rejects.toThrow(/already has marks/);
  }, 120_000);

  it("fills a month from a typed total, labelled, and fills it again when the total changes", async () => {
    const b = await admit(days[0]!);
    const sheet = await attendanceService.totalsSheet(school, world.section6aId);
    expect(sheet.lastDay).not.toBeNull();
    const mine = sheet.students.find((s) => s.studentId === b)!;
    const month = mine.months.find((m) => m.days > 3)!;
    expect(month).toMatchObject({ marked: 0, filled: 0, present: null });

    const fill = (present: number) => attendanceService.fillFromTotals(school, { sectionId: world.section6aId, rows: [{ studentId: b, month: month.month, present }] }, world.users.teacherC6);
    await expect(fill(month.days + 1)).rejects.toThrow(/school days/);
    expect(await fill(month.days - 2)).toEqual({ saved: month.days, kept: 0 });
    const rows = (await statusOf(b)).filter((r) => r.date.startsWith(month.month));
    expect(rows).toHaveLength(month.days);
    expect(rows.every((r) => r.source === "totals")).toBe(true);
    expect(rows.filter((r) => r.status === "absent")).toHaveLength(2);

    const again = (await attendanceService.totalsSheet(school, world.section6aId)).students.find((s) => s.studentId === b)!;
    expect(again.months.find((m) => m.month === month.month)).toMatchObject({ marked: 0, filled: month.days, present: month.days - 2 });

    expect(await fill(month.days)).toEqual({ saved: month.days, kept: 0 });
    expect((await statusOf(b)).filter((r) => r.date.startsWith(month.month)).every((r) => r.status === "present")).toBe(true);
  }, 120_000);
});
