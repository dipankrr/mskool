import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like } from "drizzle-orm";

import type { DataScope } from "@repo/authz";
import {
  studentRosterInput,
  type StudentRosterInput,
  type StudentRosterOutput,
  type StudentRosterSummary,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  dailyAttendanceStatus,
  guardians,
  notificationEvents,
  studentAssignments,
  studentEnrollments,
  studentGuardians,
  students,
} from "@repo/db/schema";
import {
  enrollmentService,
  studentService,
  todayInIst,
  type RosterFigureScopes,
} from "@repo/services";

import { appRouter } from "../router";
import { buildWorld } from "./world";

/**
 * What the mobile Students tab (2026-12) adds to the roster: the roll number
 * filter, phone search, the year's enrollment id, today's mark, the summary's
 * narrowed attention counts and its counts per section.
 */
describe("the Students tab's roster additions", () => {
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let school: DataScope;
  let section6a: DataScope;
  const none: RosterFigureScopes = { attendance: [], fees: [] };
  const RUN = Date.now().toString(36);
  const PREFIX = "RTAB-";
  let serial = 0;

  /** A school day inside the world's current session, which is long over. */
  const SCHOOL_DAY = "2026-03-25";
  const onSchoolDay = () =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${SCHOOL_DAY}T06:00:00Z`) });

  const admit = async (
    opts: {
      sectionId?: string | null;
      rollNumber?: string;
      phone?: string;
      academicYearId?: string | null;
    } = {},
  ) => {
    serial += 1;
    const student = await studentService.createStudent(school, {
      admissionNumber: `${PREFIX}${RUN}-${serial}`,
      firstName: `Tab${RUN}`,
      lastName: `Child${serial}`,
      gender: "female",
      dateOfBirth: "2015-01-01",
      ...(opts.phone ? { phone: opts.phone } : {}),
    });
    if (opts.academicYearId === null) return { id: student.id, enrollmentId: null };
    const sectionId = opts.sectionId === undefined ? world.section6aId : opts.sectionId;
    const enrollment = await enrollmentService.createEnrollment(school, {
      studentId: student.id,
      academicYearId: opts.academicYearId ?? world.currentYearAId,
      classId: world.class6Id,
      ...(sectionId ? { sectionId } : {}),
      ...(opts.rollNumber ? { rollNumber: opts.rollNumber } : {}),
      enrollmentDate: opts.academicYearId ? "2024-07-01" : "2025-07-01",
    });
    return { id: student.id, enrollmentId: enrollment.id };
  };

  const addGuardian = async (studentId: string, phone: string, endedOn?: string) => {
    const [guardian] = await db
      .insert(guardians)
      .values({ organizationId: world.orgAId, firstName: "Tab", lastName: "Parent", phone })
      .returning();
    await db.insert(studentGuardians).values({
      studentId,
      guardianId: guardian!.id,
      relation: "mother",
      isPrimary: !endedOn,
      ...(endedOn ? { endedOn } : {}),
    });
  };

  const mark = (studentId: string, status: "present" | "absent" | "late", date = SCHOOL_DAY) =>
    db.insert(dailyAttendanceStatus).values({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      studentId,
      academicYearId: world.currentYearAId,
      classId: world.class6Id,
      sectionId: world.section6aId,
      date,
      status,
      derivationMode: "direct",
    });

  const list = (
    extra: Partial<StudentRosterInput> = {},
    figures: RosterFigureScopes = none,
    scopes: DataScope[] = [school],
  ) =>
    studentService.listRoster(
      scopes,
      {
        academicYearId: world.currentYearAId,
        view: "all",
        sort: "class",
        q: `Tab${RUN}`,
        limit: 100,
        ...extra,
      },
      figures,
    );

  /** Which of these students a search finds; the shared school has others. */
  const found = async (q: string, among: { id: string }[]) => {
    const { rows } = await list({ q });
    const ids = new Set(rows.map((row) => row.id));
    return among.map((student) => ids.has(student.id));
  };

  const asUser = (userId: string) =>
    (
      appRouter as unknown as {
        createCaller: (ctx: unknown) => {
          student: {
            roster: (input: unknown) => Promise<StudentRosterOutput>;
            rosterSummary: (input: unknown) => Promise<StudentRosterSummary>;
          };
        };
      }
    ).createCaller({ db, session: { user: { id: userId } }, req: { headers: {} }, res: {} }).student;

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

    await db
      .delete(studentAssignments)
      .where(inArray(studentAssignments.studentEnrollmentId, testEnrollments));
    await db.delete(notificationEvents).where(inArray(notificationEvents.studentId, testStudents));
    await db.delete(dailyAttendanceStatus).where(inArray(dailyAttendanceStatus.studentId, testStudents));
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
  };

  beforeAll(async () => {
    world = await buildWorld();
    school = {
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      classId: null,
      sectionId: null,
    };
    section6a = { ...school, classId: world.class6Id, sectionId: world.section6aId };
    await removeTestRows();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(removeTestRows);

  it("finds a whole roll number, ignoring leading zeros and never part of one", async () => {
    const seven = await admit({ rollNumber: "7" });
    const padded = await admit({ rollNumber: "07", sectionId: world.section6bId });
    const seventeen = await admit({ rollNumber: "17" });
    const seventy = await admit({ rollNumber: "70" });
    const lettered = await admit({ rollNumber: "A7" });
    const rolls = async (rollNumber: string) =>
      (await list({ rollNumber })).rows.map((row) => row.id).sort();

    expect(await rolls("7")).toEqual([seven.id, padded.id].sort());
    expect(await rolls("07")).toEqual([seven.id, padded.id].sort());
    expect(await rolls("007")).toEqual([seven.id, padded.id].sort());
    expect(await rolls("17")).toEqual([seventeen.id]);
    expect(await rolls("70")).toEqual([seventy.id]);
    expect(await rolls("A7")).toEqual([lettered.id]);
    expect(await rolls("0")).toEqual([]);
    expect(await rolls("%")).toEqual([]);
    // With the class and section it narrows further.
    expect(
      (await list({ rollNumber: "7", sectionId: world.section6bId })).rows.map((row) => row.id),
    ).toEqual([padded.id]);
  }, 60_000);

  it("looks at the selected year's roll number, not an older one", async () => {
    const before = await admit({
      academicYearId: world.closedYearAId,
      sectionId: null,
      rollNumber: "881",
    });
    expect((await list({ rollNumber: "881" })).rows).toEqual([]);
    const older = await list({ academicYearId: world.closedYearAId, rollNumber: "881" });
    expect(older.rows.map((row) => row.id)).toEqual([before.id]);
  });

  it("finds students by their own phone or a current guardian's", async () => {
    const own = await admit({ phone: "9812340017" });
    const viaGuardian = await admit();
    await addGuardian(viaGuardian.id, "+91 98123-40018");
    const removed = await admit();
    await addGuardian(removed.id, "9812340019", "2026-01-10");
    const trunk = await admit({ phone: "098123 40020" });
    const everyone = [own, viaGuardian, removed, trunk];

    expect(await found("9812340017", everyone)).toEqual([true, false, false, false]);
    expect(await found("9812340018", everyone)).toEqual([false, true, false, false]);
    // A removed guardian's phone is not the family's number now.
    expect(await found("9812340019", everyone)).toEqual([false, false, false, false]);
    expect(await found("9812340020", everyone)).toEqual([false, false, false, true]);

    // However it is typed, however it is stored.
    for (const typed of ["+91 98123 40017", "919812340017", "09812340017", "(98123) 40-017"]) {
      expect(await found(typed, everyone), typed).toEqual([true, false, false, false]);
    }
    expect(await found("+919812340018", everyone)).toEqual([false, true, false, false]);
    expect(await found("+919812340020", everyone)).toEqual([false, false, false, true]);

    // Part of a number will do, from four digits up.
    expect(await found("98123400", everyone)).toEqual([true, true, false, true]);
    expect(await found("+91 98123", everyone)).toEqual([true, true, false, true]);
    expect(await found("40017", everyone)).toEqual([true, false, false, false]);
    // A prefix the school happened to store is not part of the number.
    expect(await found("9198123", [own])).toEqual([true]);
    expect(await found("1981", [viaGuardian])).toEqual([false]);
  }, 90_000);

  it("keeps phones out of short searches and searches with letters", async () => {
    const student = await admit({ phone: "9733355588" });
    expect(await found("3335", [student])).toEqual([true]);
    expect(await found("333", [student])).toEqual([false]);
    expect(await found("a3335", [student])).toEqual([false]);
    expect(await found("3335 Das", [student])).toEqual([false]);
    expect(await found("3335%", [student])).toEqual([false]);
    // Names and admission numbers match as before.
    expect(await found(`tab${RUN} child${serial}`, [student])).toEqual([true]);
    expect(await found(`${PREFIX}${RUN}-${serial}`, [student])).toEqual([true]);
  }, 60_000);

  it("puts names that start with the search first, then names that hold it, then the rest", async () => {
    const word = `Zed${RUN}`;
    const named = async (firstName: string, lastName: string, rollNumber: string, admission = "") => {
      const student = await admit({ rollNumber });
      await db
        .update(students)
        .set({ firstName, lastName, ...(admission ? { admissionNumber: admission } : {}) })
        .where(eq(students.id, student.id));
      return student.id;
    };
    const byNumber = await named(`Tab${RUN}`, "One", "1", `${PREFIX}${word}`);
    const bySurname = await named(`Tab${RUN}`, word, "2");
    const byFirstName = await named(word, "Three", "3");
    const { rows } = await list({ q: word, sort: "match" });
    expect(rows.map((row) => row.id)).toEqual([byFirstName, bySurname, byNumber]);
  }, 60_000);

  it("gives the selected year's enrollment id, or null without one", async () => {
    const enrolled = await admit();
    const unplaced = await admit({ academicYearId: null });
    const before = await admit({ academicYearId: world.closedYearAId, sectionId: null });
    const { rows } = await list();
    const idOf = (student: { id: string }) =>
      rows.find((row) => row.id === student.id)?.enrollmentId;
    expect(idOf(enrolled)).toBe(enrolled.enrollmentId);
    expect(idOf(unplaced)).toBeNull();
    // Last year's class still shows, but its enrollment is not this year's.
    expect(rows.find((row) => row.id === before.id)?.classId).toBe(world.class6Id);
    expect(idOf(before)).toBeNull();
    const older = await list({ academicYearId: world.closedYearAId });
    expect(older.rows.find((row) => row.id === before.id)?.enrollmentId).toBe(before.enrollmentId);
  }, 60_000);

  it("shows today's mark only where the caller may read it", async () => {
    const present = await admit();
    const absent = await admit();
    const unmarked = await admit();
    const yesterday = await admit();
    const nextDoor = await admit({ sectionId: world.section6bId });
    const left = await admit();
    const notEnrolled = await admit({ academicYearId: null });
    await mark(present.id, "present");
    await mark(absent.id, "absent");
    await mark(yesterday.id, "late", "2026-03-24");
    await mark(nextDoor.id, "late");
    await mark(left.id, "present");
    await mark(notEnrolled.id, "present");
    await db
      .update(studentEnrollments)
      .set({ enrollmentStatus: "withdrawn", leftOn: SCHOOL_DAY })
      .where(eq(studentEnrollments.id, left.enrollmentId!));
    const everyone = [present, absent, unmarked, yesterday, nextDoor, left, notEnrolled];
    const marks = async (figures: RosterFigureScopes) => {
      const { rows } = await list({}, figures);
      return everyone.map(({ id }) => rows.find((row) => row.id === id)?.todayStatus);
    };

    onSchoolDay();
    expect(todayInIst()).toBe(SCHOOL_DAY);
    expect(await marks({ attendance: [school], fees: [] })).toEqual([
      "present",
      "absent",
      null,
      null,
      "late",
      null,
      null,
    ]);
    // The whole register, but attendance for 6-A only.
    expect(await marks({ attendance: [section6a], fees: [] })).toEqual([
      "present",
      "absent",
      null,
      null,
      null,
      null,
      null,
    ]);
    // Without attendance:read, with and without another figure on the page.
    const nothing = everyone.map(() => null);
    expect(await marks(none)).toEqual(nothing);
    expect(await marks({ attendance: [], fees: [school] })).toEqual(nothing);

    // The session ended in March: a row dated after it is not "today".
    vi.useRealTimers();
    await mark(present.id, "absent", todayInIst());
    expect(await marks({ attendance: [school], fees: [] })).toEqual(nothing);
  }, 90_000);

  it("narrows only the attention counts to a class and section", async () => {
    await admit();
    await admit({ sectionId: world.section6bId });
    await admit({ sectionId: null });
    const withGuardian = await admit();
    await addGuardian(withGuardian.id, "9812340055");

    const summary = (attentionIn?: { classId?: string; sectionId?: string }) =>
      studentService.rosterSummary([school], world.currentYearAId, none, attentionIn);
    const whole = await summary();
    const missing = async (narrow: { classId?: string; sectionId?: string }) => {
      const total = async (extra: Partial<StudentRosterInput>) =>
        (await list({ q: undefined, view: "current", ...narrow, ...extra })).rows.length;
      return {
        noSection: await total({ noSection: true }),
        noGuardian: await total({ noGuardian: true }),
        noPhoto: await total({ noPhoto: true }),
      };
    };

    for (const narrow of [
      { classId: world.class6Id },
      { classId: world.class6Id, sectionId: world.section6aId },
      { sectionId: world.section6bId },
      { classId: world.class7Id },
    ]) {
      const { attention, ...rest } = await summary(narrow);
      // The counts agree with the list they open.
      expect(attention).toEqual(await missing(narrow));
      const { attention: _whole, ...wholeRest } = whole;
      expect({ ...rest, sections: sorted(rest.sections) }).toEqual({
        ...wholeRest,
        sections: sorted(wholeRest.sections),
      });
    }
    const of6b = await summary({ sectionId: world.section6bId });
    expect(of6b.attention.noSection).toBe(0);
    expect(of6b.attention.noPhoto).toBeGreaterThan(0);
    expect(of6b.attention.noPhoto).toBeLessThan(whole.attention.noPhoto);
  }, 90_000);

  it("counts current students per section, with those not placed yet", async () => {
    const counts = async (scopes: DataScope[]) =>
      (await studentService.rosterSummary(scopes, world.currentYearAId)).sections;
    const of = (sections: StudentRosterSummary["sections"], sectionId: string | null) =>
      sections.find((row) => row.classId === world.class6Id && row.sectionId === sectionId)?.count ?? 0;

    const before = await counts([school]);
    await admit();
    await admit();
    await admit({ sectionId: world.section6bId });
    await admit({ sectionId: null });
    const gone = await admit();
    await db
      .update(studentEnrollments)
      .set({ enrollmentStatus: "withdrawn", leftOn: "2026-01-10" })
      .where(eq(studentEnrollments.id, gone.enrollmentId!));

    const summary = await studentService.rosterSummary([school], world.currentYearAId);
    expect(of(summary.sections, world.section6aId)).toBe(of(before, world.section6aId) + 2);
    expect(of(summary.sections, world.section6bId)).toBe(of(before, world.section6bId) + 1);
    expect(of(summary.sections, null)).toBe(of(before, null) + 1);
    expect(summary.sections.reduce((sum, row) => sum + row.count, 0)).toBe(summary.counts.current);

    // A 6-A teacher's counts stop at 6-A.
    expect(await counts([section6a])).toEqual([
      {
        classId: world.class6Id,
        sectionId: world.section6aId,
        count: of(summary.sections, world.section6aId),
      },
    ]);
    expect(await counts([])).toEqual([]);
  }, 60_000);

  it("answers a section teacher through the API with her section only", async () => {
    const mine = await admit({ rollNumber: "0940" });
    const nextDoor = await admit({ rollNumber: "940", sectionId: world.section6bId });
    await mark(mine.id, "late");
    await mark(nextDoor.id, "present");
    const base = {
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      academicYearId: world.currentYearAId,
    };
    const roster = { ...base, view: "current", sort: "class", rollNumber: " 940 " };

    const teacher = asUser(world.users.subjectS6A);
    const principal = asUser(world.users.principalA1);
    onSchoolDay();
    const seen = await teacher.roster(roster);
    expect(seen.rows.map((row) => [row.id, row.enrollmentId, row.todayStatus])).toEqual([
      [mine.id, mine.enrollmentId, "late"],
    ]);
    const all = await principal.roster(roster);
    expect(new Map(all.rows.map((row) => [row.id, row.todayStatus]))).toEqual(
      new Map([
        [mine.id, "late"],
        [nextDoor.id, "present"],
      ]),
    );

    const summary = await teacher.rosterSummary(base);
    expect(summary.sections).toEqual([
      { classId: world.class6Id, sectionId: world.section6aId, count: summary.counts.current },
    ]);
    // Next door is not hers to ask about, as with the list itself.
    await expect(
      teacher.rosterSummary({ ...base, sectionId: world.section6bId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  }, 60_000);

  it("keeps the other counts whole-school when the API is asked for one section", async () => {
    await admit();
    await admit({ sectionId: world.section6bId });
    const base = {
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      academicYearId: world.currentYearAId,
    };
    const principal = asUser(world.users.principalA1);
    const whole = await principal.rosterSummary(base);
    expect(whole.withDues).not.toBeNull();
    for (const narrow of [
      { classId: world.class6Id },
      { classId: world.class6Id, sectionId: world.section6bId },
    ]) {
      const one = await principal.rosterSummary({ ...base, ...narrow });
      expect({ ...one, attention: null, sections: sorted(one.sections) }).toEqual({
        ...whole,
        attention: null,
        sections: sorted(whole.sections),
      });
      const missing = await list({ q: undefined, view: "current", noPhoto: true, ...narrow });
      expect(one.attention.noPhoto).toBe(missing.rows.length);
      expect(one.attention.noPhoto).toBeGreaterThan(0);
    }
  }, 60_000);

  it("refuses a blank roll number", () => {
    const input = { academicYearId: world.currentYearAId, view: "current", sort: "class" };
    expect(studentRosterInput.safeParse(input).success).toBe(true);
    expect(studentRosterInput.safeParse({ ...input, rollNumber: "  " }).success).toBe(false);
  });
});

/** The summary promises no order between sections. */
function sorted(sections: StudentRosterSummary["sections"]) {
  return [...sections].sort((a, b) =>
    `${a.classId}${a.sectionId}`.localeCompare(`${b.classId}${b.sectionId}`),
  );
}
