import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, like } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import type { DataScope } from "@repo/authz";
import type { StudentRosterInput } from "@repo/contracts";
import { db } from "@repo/db";
import {
  attendanceRecords,
  attendanceSummary,
  dailyAttendanceStatus,
  feeHeads,
  feeInstallments,
  guardians,
  notificationEvents,
  studentAssignments,
  studentEnrollments,
  studentGuardians,
  students,
} from "@repo/db/schema";
import {
  attendanceService,
  attendanceToDate,
  enrollmentService,
  studentService,
  todayInIst,
  type RosterFigureScopes,
} from "@repo/services";

import { buildWorld } from "./world";

/**
 * The web desk list (2026-12): each row's primary guardian, admission day,
 * attendance so far and fees due now, the filters on them, and the summary's
 * "with dues" and "new this month". Attendance and dues are null, and their
 * filters ignored, without the read behind them.
 */
describe("the Students list's desk columns and filters", () => {
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let school: DataScope;
  let all: RosterFigureScopes;
  const none: RosterFigureScopes = { attendance: [], fees: [] };
  const RUN = Date.now().toString(36);
  const PREFIX = "DESK-";
  let serial = 0;
  let feeHeadId: string;

  /** Mon-Fri working days at the end of the world's current session. */
  const DAYS = ["2026-03-23", "2026-03-24", "2026-03-25", "2026-03-26", "2026-03-27", "2026-03-30", "2026-03-31"];

  const admit = async (opts: { admissionDate?: string; enrollmentDate?: string } = {}) => {
    serial += 1;
    const student = await studentService.createStudent(school, {
      admissionNumber: `${PREFIX}${RUN}-${serial}`,
      firstName: `Desk${RUN}`,
      lastName: `Child${serial}`,
      gender: "female",
      dateOfBirth: "2015-01-01",
      ...(opts.admissionDate ? { admissionDate: opts.admissionDate } : {}),
    });
    await enrollmentService.createEnrollment(school, {
      studentId: student.id,
      academicYearId: world.currentYearAId,
      classId: world.class6Id,
      sectionId: world.section6aId,
      enrollmentDate: opts.enrollmentDate ?? "2025-07-01",
    });
    return student;
  };

  const list = (figures: RosterFigureScopes, extra: Partial<StudentRosterInput> = {}) =>
    studentService.listRoster(
      [school],
      {
        academicYearId: world.currentYearAId,
        view: "current",
        sort: "class",
        q: `Desk${RUN}`,
        limit: 100,
        ...extra,
      },
      figures,
    );

  const due = (studentId: string, amount: string, dueDate: string) =>
    db.insert(feeInstallments).values({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      studentId,
      academicYearId: world.currentYearAId,
      feeHeadId,
      periodKey: `one:${randomUUID()}`,
      description: "Desk test due",
      amount,
      netAmount: amount,
      dueDate,
      lateFeeExempt: true,
    });

  /** The world is shared: nothing made here outlives the file. */
  const removeTestRows = async () => {
    const testStudents = db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.schoolId, world.schoolA1Id), like(students.admissionNumber, `${PREFIX}%`)));
    const testEnrollments = db
      .select({ id: studentEnrollments.id })
      .from(studentEnrollments)
      .where(inArray(studentEnrollments.studentId, testStudents));
    const links = await db
      .select({ guardianId: studentGuardians.guardianId })
      .from(studentGuardians)
      .where(inArray(studentGuardians.studentId, testStudents));

    await db.delete(notificationEvents).where(inArray(notificationEvents.studentId, testStudents));
    await db.delete(feeInstallments).where(inArray(feeInstallments.studentId, testStudents));
    await db
      .delete(studentAssignments)
      .where(inArray(studentAssignments.studentEnrollmentId, testEnrollments));
    await db.delete(attendanceRecords).where(inArray(attendanceRecords.studentId, testStudents));
    await db.delete(dailyAttendanceStatus).where(inArray(dailyAttendanceStatus.studentId, testStudents));
    await db.delete(attendanceSummary).where(inArray(attendanceSummary.studentId, testStudents));
    await db.delete(studentGuardians).where(inArray(studentGuardians.studentId, testStudents));
    if (links.length > 0) {
      await db.delete(guardians).where(
        inArray(
          guardians.id,
          links.map((link) => link.guardianId),
        ),
      );
    }
    await db.delete(studentEnrollments).where(inArray(studentEnrollments.studentId, testStudents));
    await db
      .delete(students)
      .where(and(eq(students.schoolId, world.schoolA1Id), like(students.admissionNumber, `${PREFIX}%`)));
    await db
      .delete(feeHeads)
      .where(and(eq(feeHeads.schoolId, world.schoolA1Id), like(feeHeads.name, "Desk test%")));
  };

  beforeAll(async () => {
    world = await buildWorld();
    school = {
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      classId: null,
      sectionId: null,
    };
    all = { attendance: [school], fees: [school] };
    await removeTestRows();
    const [head] = await db
      .insert(feeHeads)
      .values({ organizationId: world.orgAId, schoolId: world.schoolA1Id, name: `Desk test ${RUN}` })
      .returning();
    if (!head) throw new Error("fee head");
    feeHeadId = head.id;
  });

  afterAll(removeTestRows);

  it("shows the primary guardian, or null without one, and the admission day", async () => {
    const withGuardian = await admit({ admissionDate: "2020-06-01" });
    const without = await admit();
    const [mother, father] = await db
      .insert(guardians)
      .values([
        { organizationId: world.orgAId, firstName: "Asha", lastName: "Desk", phone: "9000000001" },
        { organizationId: world.orgAId, firstName: "Ravi", lastName: "Desk", phone: "9000000002" },
      ])
      .returning();
    await db.insert(studentGuardians).values([
      { studentId: withGuardian.id, guardianId: father!.id, relation: "father", isPrimary: false },
      { studentId: withGuardian.id, guardianId: mother!.id, relation: "mother", isPrimary: true },
    ]);

    const { rows } = await list(none);
    const a = rows.find((row) => row.id === withGuardian.id);
    const b = rows.find((row) => row.id === without.id);
    expect(a?.guardian).toEqual({ name: "Asha Desk", relation: "mother", phone: "9000000001", whatsapp: "9000000001" });
    expect(a?.hasGuardian).toBe(true);
    expect(a?.admissionDate).toBe("2020-06-01");
    expect(b?.guardian).toBeNull();
    expect(b?.hasGuardian).toBe(false);
    // Without the reads, the figures are null.
    expect(a?.attendancePercent).toBeNull();
    expect(a?.dues).toBeNull();
  });

  it("carries the stored record's fields, with Aadhaar masked to its last four", async () => {
    const full = await admit({ admissionDate: "2021-04-01" });
    const bare = await admit();
    await db
      .update(students)
      .set({
        bloodGroup: "b_positive",
        religion: "Hindu",
        category: "OBC",
        motherTongue: "Bengali",
        phone: "9000000011",
        email: "desk@example.test",
        addressLine1: "12 Lake Road",
        addressLine2: "Ward 4",
        city: "Siliguri",
        aadhaarNumber: "123456789012",
        medicalConditions: "Asthma",
      })
      .where(eq(students.id, full.id));

    const { rows } = await list(none);
    const a = rows.find((row) => row.id === full.id);
    expect(a).toMatchObject({
      dateOfBirth: "2015-01-01",
      gender: "female",
      bloodGroup: "b_positive",
      religion: "Hindu",
      category: "OBC",
      motherTongue: "Bengali",
      phone: "9000000011",
      email: "desk@example.test",
      address: "12 Lake Road, Ward 4",
      city: "Siliguri",
      aadhaarMasked: "XXXX XXXX 9012",
      medicalConditions: "Asthma",
    });
    // The whole number never rides along.
    expect(JSON.stringify(a)).not.toContain("123456789012");
    const b = rows.find((row) => row.id === bare.id);
    expect(b).toMatchObject({ address: null, aadhaarMasked: null, bloodGroup: null, city: null });
  });

  it("sorts by name and newest admission, and narrows to missing section or photo", async () => {
    const ids = (await list(none, { sort: "newest" })).rows;
    const dates = ids.map((row) => row.admissionDate ?? "");
    const withDates = dates.filter(Boolean);
    expect([...withDates].sort().reverse()).toEqual(withDates);
    const byName = (await list(none, { sort: "name" })).rows.map((row) => row.lastName);
    expect(byName.length).toBeGreaterThan(1);
    // Every student here sits in 6A and none has a photo.
    expect((await list(none, { noSection: true })).rows).toHaveLength(0);
    expect((await list(none, { noPhoto: true })).rows.length).toBe(ids.length);
  });

  it("shows attendance so far as the counting rules do, and filters below a percent", async () => {
    const good = await admit({ enrollmentDate: DAYS[0] });
    const poor = await admit({ enrollmentDate: DAYS[0] });
    const unmarked = await admit({ enrollmentDate: DAYS[0] });
    for (const [index, date] of DAYS.entries()) {
      await attendanceService.markAttendance(
        school,
        {
          sectionId: world.section6aId,
          date,
          entries: [
            { studentId: good.id, status: "present" },
            // Present on two days of seven.
            { studentId: poor.id, status: index < 2 ? "present" : "absent" },
          ],
        },
        world.users.teacherC6,
      );
    }

    const expected = await attendanceToDate(db, {
      schoolId: world.schoolA1Id,
      academicYearId: world.currentYearAId,
      studentIds: [good.id, poor.id, unmarked.id],
    });
    const { rows } = await list(all);
    const percentOf = (id: string) => rows.find((row) => row.id === id)?.attendancePercent;
    expect(percentOf(good.id)).toBe(Math.round(Number(expected.get(good.id)?.percentage)));
    expect(percentOf(poor.id)).toBe(Math.round(Number(expected.get(poor.id)?.percentage)));
    expect(percentOf(good.id)).toBe(100);
    expect(percentOf(poor.id)).toBe(29);
    expect(percentOf(unmarked.id)).toBeNull();
    // What a parent can be told: marked days only (ADR-102).
    const daysOf = (id: string) => rows.find((row) => row.id === id)?.attendanceDays;
    expect(daysOf(poor.id)).toEqual({ attended: 2, marked: 7 });
    expect(daysOf(unmarked.id)).toBeNull();

    const below = (await list(all, { attendanceBelow: 75 })).rows.map((row) => row.id);
    expect(below).toContain(poor.id);
    expect(below).not.toContain(good.id);
    // Nothing marked is not "below".
    expect(below).not.toContain(unmarked.id);

    // Without attendance:read the figure is null and the filter is ignored.
    const ignored = await list({ attendance: [], fees: [school] }, { attendanceBelow: 75 });
    expect(ignored.rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([good.id, poor.id, unmarked.id]),
    );
    expect(ignored.rows.every((row) => row.attendancePercent === null && row.attendanceDays === null)).toBe(true);
    // Seven marking saves against a remote database.
  }, 180_000);

  it("shows fees due now, filters on them, and hides them without a fee read", async () => {
    const owing = await admit();
    const clear = await admit();
    await due(owing.id, "500.00", "2026-02-10");
    await due(owing.id, "200.00", "2026-03-10");

    const { rows } = await list(all);
    expect(rows.find((row) => row.id === owing.id)?.dues).toEqual({
      amount: "700.00",
      oldestDueDate: "2026-02-10",
      held: false,
    });
    expect(rows.find((row) => row.id === clear.id)?.dues).toEqual({
      amount: "0.00",
      oldestDueDate: null,
      held: false,
    });

    const withDues = (await list(all, { hasDues: true })).rows.map((row) => row.id);
    expect(withDues).toContain(owing.id);
    expect(withDues).not.toContain(clear.id);

    // Without a fee read the figure is null and the filter is ignored.
    const ignored = await list({ attendance: [school], fees: [] }, { hasDues: true });
    expect(ignored.rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([owing.id, clear.id]),
    );
    expect(ignored.rows.every((row) => row.dues === null)).toBe(true);
  });

  it("filters by admission day", async () => {
    const recent = await admit({ admissionDate: "2026-12-01" });
    const older = await admit({ admissionDate: "2019-06-01" });
    const ids = (await list(none, { admittedFrom: "2026-12-01" })).rows.map((row) => row.id);
    expect(ids).toContain(recent.id);
    expect(ids).not.toContain(older.id);
    expect(ids.length).toBeGreaterThan(0);
  });

  it("a student typed in as already studying here has no known admission day", async () => {
    const before = await studentService.rosterSummary([school], world.currentYearAId, all);
    const today = todayInIst();
    const old = await admit();
    const fresh = await admit();
    const dated = await admit({ admissionDate: "2019-06-01" });
    // All three typed in today; this world's session has ended, so the dates are set here.
    await db.update(studentEnrollments).set({ enrollmentDate: today }).where(inArray(studentEnrollments.studentId, [old.id, fresh.id, dated.id]));
    await db.update(studentEnrollments).set({ isNewAdmission: false }).where(inArray(studentEnrollments.studentId, [old.id, dated.id]));
    const rows = new Map((await list(none)).rows.map((row) => [row.id, row.admissionDate]));
    expect(rows.get(old.id)).toBeNull();
    expect(rows.get(fresh.id)).toBe(today);
    expect(rows.get(dated.id)).toBe("2019-06-01");
    const after = await studentService.rosterSummary([school], world.currentYearAId, all);
    expect(after.newThisMonth).toBe(before.newThisMonth + 1);
  });

  it("counts current students with dues and those new this month", async () => {
    const before = await studentService.rosterSummary([school], world.currentYearAId, all);
    const fresh = await admit({ admissionDate: `${todayInIst().slice(0, 7)}-01` });
    await due(fresh.id, "150.00", "2026-03-10");
    const after = await studentService.rosterSummary([school], world.currentYearAId, all);
    expect(after.withDues).toBe((before.withDues ?? 0) + 1);
    expect(after.newThisMonth).toBe(before.newThisMonth + 1);

    const withoutFees = await studentService.rosterSummary([school], world.currentYearAId, none);
    expect(withoutFees.withDues).toBeNull();
    expect(withoutFees.newThisMonth).toBe(after.newThisMonth);
  });
});
