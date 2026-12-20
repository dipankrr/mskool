import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * NOTIFICATION HOOKS against real Postgres: each save writes its event in
 * its own transaction, with the right key, and only when it should.
 *
 *   - attendance: today's absent waits 15 minutes; a past date says
 *     nothing; a child marked present before the fan-out reaches no inbox;
 *     a told parent hears the correction;
 *   - homework: Give then Undo leaves no inbox row; a newly checked child
 *     makes one event, a re-save none; a family question reaches the teacher;
 *   - fees: a cleared payment once, a pending cheque not until it clears,
 *     an old receipt never;
 *   - results: a publish once, a re-issue never.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run, like the
 * other exam and fee suites; nothing is deleted.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  classSubjectMappings,
  examComponents,
  examSubjectSchedules,
  exams,
  notificationEvents,
  notifications,
  sections,
  studentAssignments,
  studentComponentResults,
  studentEnrollments,
  studentPortalAccess,
  students,
  subjectTypes,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import {
  academicService,
  attendanceService,
  feesBillingService,
  feesCollectionService,
  homeworkService,
  notificationService,
  organizationService,
  resultsPublishService,
  resultsV2Service,
  todayInIst,
} from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";

const RUN = `ne-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const daysBefore = (n: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const YESTERDAY = daysBefore(1);
const hoursAhead = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

const w = {} as {
  scope: DataScope;
  yearId: string;
  lastYearId: string;
  classId: string;
  sectionId: string;
  subjectId: string;
  termId: string;
  teacherId: string;
  familyId: string;
  asha: string;
  ravi: string;
};

const eventsOf = (kind: string, where: { studentId?: string; sourceId?: string; dedupeKey?: string }) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
        where.studentId ? eq(notificationEvents.studentId, where.studentId) : undefined,
        where.sourceId ? eq(notificationEvents.sourceId, where.sourceId) : undefined,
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

const mark = (date: string, entries: { studentId: string; status: "present" | "absent" | "late" }[]) =>
  attendanceService.markAttendance(w.scope, { sectionId: w.sectionId, date, entries }, w.teacherId);

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NE1", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  // A session around today, so today can be marked.
  const start = `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(TODAY.slice(0, 4)) + 1}-03-31`;
  const [last, year] = await db
    .insert(academicYears)
    .values([
      { ...t, name: "Last", startDate: "2020-04-01", endDate: "2021-03-31", originalEndDate: "2021-03-31", status: "upcoming" },
      { ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" },
    ])
    .returning();
  w.yearId = year!.id;
  w.lastYearId = last!.id;
  await academicService.setCurrentAcademicYear(w.scope, year!.id);
  await db.insert(academicCalendar).values(
    [TODAY, YESTERDAY].map((date) => ({ ...t, academicYearId: year!.id, date, dayType: "working" as const })),
  );

  w.classId = (await academicService.createClass(w.scope, { name: "NE 6", numericOrder: 6 })).id;
  await academicService.createSection(w.scope, {
    academicYearId: year!.id,
    classId: w.classId,
    name: "A",
  } as Parameters<typeof academicService.createSection>[1]);
  const [section] = await db.select({ id: sections.id }).from(sections).where(eq(sections.classId, w.classId));
  w.sectionId = section!.id;

  const [type] = await db.insert(subjectTypes).values({ ...t, name: "Main" }).returning();
  const [subject] = await db.insert(subjects).values({ ...t, name: `Maths ${RUN}` }).returning();
  w.subjectId = subject!.id;
  await db.insert(classSubjectMappings).values({ ...t, academicYearId: year!.id, classId: w.classId, subjectId: subject!.id, subjectTypeId: type!.id });
  const [term] = await db
    .insert(terms)
    .values({ ...t, academicYearId: year!.id, name: "Term 1", sequenceNumber: 1, startDate: start, endDate: end })
    .returning();
  w.termId = term!.id;

  const person = async (role: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: `${role}-${RUN}`, name: role, email: `${role}-${RUN}@notify.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    return u!.id;
  };
  w.teacherId = await person("teacher");
  w.familyId = await person("family");

  const kids = await db
    .insert(students)
    .values(
      ["Asha", "Ravi"].map((firstName) => ({
        ...t,
        admissionNumber: `${RUN}-${firstName}`,
        firstName,
        lastName: "Notify",
        dateOfBirth: "2014-01-01",
        gender: "other" as const,
      })),
    )
    .returning();
  w.asha = kids.find((k) => k.firstName === "Asha")!.id;
  w.ravi = kids.find((k) => k.firstName === "Ravi")!.id;
  await db.insert(studentEnrollments).values(
    kids.map((k, i) => ({
      ...t,
      studentId: k.id,
      academicYearId: year!.id,
      classId: w.classId,
      sectionId: w.sectionId,
      rollNumber: String(i + 1),
      enrollmentDate: start,
      enrollmentStatus: "studying" as const,
    })),
  );
  // One family login for both children: the fan-out only writes for children someone can read about.
  await db.insert(studentPortalAccess).values(kids.map((k) => ({ userId: w.familyId, studentId: k.id, isActive: true })));
});

describe("attendance hooks", () => {
  it("absent today makes one pending event, due 15 minutes later, even when marked twice", async () => {
    const before = Date.now();
    await mark(TODAY, [{ studentId: w.asha, status: "absent" }]);
    await mark(TODAY, [{ studentId: w.asha, status: "absent" }]);
    const rows = await eventsOf("attendance.absent", { studentId: w.asha });
    expect(rows).toHaveLength(1);
    const ev = rows[0]!;
    expect(ev.status).toBe("pending");
    expect(ev.dedupeKey).toBe(`attendance.absent:${w.asha}:${TODAY}`);
    expect(ev.params).toEqual({ date: TODAY });
    const wait = ev.sendAfter.getTime() - before;
    expect(wait).toBeGreaterThanOrEqual(15 * 60_000 - 1000);
    expect(wait).toBeLessThan(16 * 60_000);
  });

  it("absent for a past date makes no event", async () => {
    await mark(YESTERDAY, [{ studentId: w.ravi, status: "absent" }]);
    expect(await eventsOf("attendance.absent", { dedupeKey: `attendance.absent:${w.ravi}:${YESTERDAY}` })).toHaveLength(0);
  });

  it("marked present before the fan-out: the fan-out writes nothing; absent again notifies again", async () => {
    await mark(TODAY, [{ studentId: w.ravi, status: "absent" }]);
    const [ev] = await eventsOf("attendance.absent", { studentId: w.ravi });
    await mark(TODAY, [{ studentId: w.ravi, status: "present" }]);
    expect(await fanOut(ev!.id)).toBe(0);
    const inbox = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.studentId, w.ravi), eq(notifications.kind, "attendance.absent")));
    expect(inbox).toHaveLength(0);
    // Nobody was told, so no correction either.
    expect(await eventsOf("attendance.corrected", { studentId: w.ravi })).toHaveLength(0);

    // The cancelled event gives way to a fresh one.
    await mark(TODAY, [{ studentId: w.ravi, status: "absent" }]);
    const again = await eventsOf("attendance.absent", { studentId: w.ravi });
    expect(again.map((e) => e.status)).toEqual(["pending"]);
    expect(again[0]!.id).not.toBe(ev!.id);
  });

  it("a parent already told hears the correction once", async () => {
    const [ev] = await eventsOf("attendance.absent", { studentId: w.asha });
    expect(await fanOut(ev!.id)).toBe(1);
    await mark(TODAY, [{ studentId: w.asha, status: "late" }]);
    await mark(TODAY, [{ studentId: w.asha, status: "present" }]);
    const fixed = await eventsOf("attendance.corrected", { studentId: w.asha });
    expect(fixed).toHaveLength(1);
    expect(fixed[0]!.dedupeKey).toBe(`attendance.corrected:${w.asha}:${TODAY}`);
  });
});

describe("homework hooks", () => {
  const pair = () => ({ sectionId: w.sectionId, subjectId: w.subjectId });
  const give = (title: string, overrides: Record<string, unknown> = {}) =>
    homeworkService.create(w.scope, w.teacherId, {
      kind: "homework",
      subjectId: w.subjectId,
      sectionIds: [w.sectionId],
      title: `${RUN} ${title}`,
      comesBack: "brought",
      gradingMode: "none",
      dueAt: hoursAhead(20),
      give: true,
      ...overrides,
    } as Parameters<typeof homeworkService.create>[2]);
  const rowsOf = (homeworkId: string) =>
    db.select().from(studentAssignments).where(eq(studentAssignments.assignmentId, homeworkId));

  it("Give then Undo leaves no inbox row", async () => {
    const hw = await give("Undo me");
    const [ev] = await eventsOf("homework.given", { sourceId: hw.id });
    expect(ev?.params).toEqual({ label: `Maths ${RUN}: ${RUN} Undo me` });
    expect(ev?.dedupeKey).toMatch(new RegExp(`^homework\\.given:${hw.id}:\\d+$`));
    // The tick ran inside the Undo window: both children have it in their inbox.
    expect(await fanOut(ev!.id)).toBe(2);
    const has = () =>
      db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.organizationId, w.scope.organizationId), eq(notifications.kind, "homework.given")));
    expect(await has()).toHaveLength(2);

    await homeworkService.undoGive(w.scope, pair(), hw.id);
    expect(await has()).toHaveLength(0);

    // Given again: a new key, so it notifies again.
    await homeworkService.give(w.scope, pair(), hw.id);
    const all = await eventsOf("homework.given", { sourceId: hw.id });
    expect(all).toHaveLength(2);
  });

  it("a newly checked child gets an event; a re-save does not", async () => {
    const hw = await give("Check me");
    const rows = await rowsOf(hw.id);
    const enrollments = await db
      .select({ id: studentEnrollments.id, studentId: studentEnrollments.studentId })
      .from(studentEnrollments)
      .where(inArray(studentEnrollments.id, rows.map((r) => r.studentEnrollmentId)));
    const saOf = (studentId: string) => rows.find((r) => r.studentEnrollmentId === enrollments.find((e) => e.studentId === studentId)!.id)!.id;
    const save = (results: { studentAssignmentId: string; checkStatus: "done" | null }[]) =>
      homeworkService.saveRegister(w.scope, w.teacherId, { id: hw.id, ...pair(), results });

    await save([{ studentAssignmentId: saOf(w.asha), checkStatus: "done" }, { studentAssignmentId: saOf(w.ravi), checkStatus: null }]);
    const first = await eventsOf("homework.checked", { sourceId: hw.id });
    expect(first).toHaveLength(1);
    expect(first[0]!.params).toEqual({
      label: `Maths ${RUN}: ${RUN} Check me`,
      entries: [{ studentId: w.asha, saId: saOf(w.asha) }],
    });

    await save([{ studentAssignmentId: saOf(w.asha), checkStatus: "done" }]);
    expect(await eventsOf("homework.checked", { sourceId: hw.id })).toHaveLength(1);

    // Ravi checked in a later save: his own event.
    await homeworkService.saveRegister(w.scope, w.teacherId, {
      id: hw.id,
      ...pair(),
      results: [{ studentAssignmentId: saOf(w.ravi), checkStatus: "done" }],
    });
    expect(await eventsOf("homework.checked", { sourceId: hw.id })).toHaveLength(2);
  });

  it("a family question reaches the teacher, and sent work counts children not sends", async () => {
    const hw = await give("Ask me", { comesBack: "sent" });
    const rows = await rowsOf(hw.id);
    const [ashaEnrollment] = await db
      .select({ id: studentEnrollments.id })
      .from(studentEnrollments)
      .where(eq(studentEnrollments.studentId, w.asha));
    const sa = rows.find((r) => r.studentEnrollmentId === ashaEnrollment!.id)!;
    const owned = [w.asha, w.ravi];

    await homeworkService.portalPostComment(w.familyId, owned, {
      studentId: w.asha,
      studentAssignmentId: sa.id,
      toClass: true,
      body: "Which page?",
    });
    const [q] = await eventsOf("homework.question", { sourceId: hw.id });
    expect(q?.recipientUserId).toBe(w.teacherId);
    expect(q?.params).toMatchObject({ childName: "Asha Notify", link: `/homework/comments?id=${hw.id}` });

    // Sent twice by the same child: one item, so "1 handed in".
    for (let i = 0; i < 2; i++) {
      await homeworkService.portalSend(w.familyId, owned, {
        studentId: w.asha,
        studentAssignmentId: sa.id,
        bodyText: `Answer ${i}`,
        fileObjectIds: [],
      });
    }
    const sends = await eventsOf("homework.handed_in", { sourceId: hw.id });
    expect(sends).toHaveLength(2);
    expect(sends[0]!.params).toMatchObject({ saId: sa.id, childName: "Asha Notify" });
    expect(String(sends[0]!.params.link)).toContain(`/homework/review?id=${hw.id}`);
    for (const s of sends) await fanOut(s.id);
    const [row] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.teacherId), eq(notifications.kind, "homework.handed_in")));
    expect(row?.count).toBe(1);
    expect(row?.title).toBe(`1 handed in Maths ${RUN}: ${RUN} Ask me`);

    // Sent back to redo: one event for that child.
    await homeworkService.sendBack(w.scope, pair(), sa.id, "Show your working");
    const [redo] = await eventsOf("homework.redo", { sourceId: sa.id });
    expect(redo?.studentId).toBe(w.asha);
  });
});

describe("fee hooks", () => {
  let balanceOf: Record<string, string>;

  beforeAll(async () => {
    balanceOf = {};
    for (const studentId of [w.asha, w.ravi]) {
      const ob = await feesBillingService.createOpeningBalance(
        w.scope,
        { studentId, academicYearId: w.yearId, originAcademicYearId: w.lastYearId, amount: "5000.00" },
        w.teacherId,
      );
      balanceOf[studentId] = (ob as { id: string }).id;
    }
  });

  const pay = (studentId: string, paymentDate: string, mode: "cash" | "cheque") =>
    feesCollectionService.recordPayment(
      w.scope,
      {
        studentId,
        academicYearId: w.yearId,
        paymentDate,
        paymentMode: mode,
        allocations: [],
        openingBalanceAllocations: [{ openingBalanceId: balanceOf[studentId]!, amount: "100.00" }],
        ...(mode === "cheque" ? { transactionReference: "000123", bankName: "Test Bank", chequeDate: paymentDate } : {}),
      } as unknown as Parameters<typeof feesCollectionService.recordPayment>[1],
      w.teacherId,
    );

  it("a cleared payment emits once, keyed on the payment the receipt screen opens", async () => {
    const p = await pay(w.asha, TODAY, "cash");
    const rows = await eventsOf("fees.received", { sourceId: p.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.studentId).toBe(w.asha);
    expect(rows[0]!.dedupeKey).toBe(`fees.received:${p.id}`);
  });

  it("a pending cheque does not, until it clears", async () => {
    const p = await pay(w.ravi, TODAY, "cheque");
    expect(p.paymentStatus).toBe("pending");
    expect(await eventsOf("fees.received", { sourceId: p.id })).toHaveLength(0);
    await feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "Cleared" } as Parameters<typeof feesCollectionService.clearPayment>[1], w.teacherId);
    expect(await eventsOf("fees.received", { sourceId: p.id })).toHaveLength(1);
  });

  it("an old payment date does not", async () => {
    const p = await pay(w.asha, daysBefore(3), "cash");
    expect(await eventsOf("fees.received", { sourceId: p.id })).toHaveLength(0);
    const recent = await pay(w.asha, daysBefore(2), "cash");
    expect(await eventsOf("fees.received", { sourceId: recent.id })).toHaveLength(1);
  });
});

describe("results hook", () => {
  it("publish emits once; a re-issue does not", async () => {
    const t = { organizationId: w.scope.organizationId, schoolId: w.scope.schoolId! };
    const [exam] = await db
      .insert(exams)
      .values({ ...t, academicYearId: w.yearId, termId: w.termId, name: "Unit Test 1", status: "under_verification", createdBy: w.teacherId })
      .returning();
    const [paper] = await db
      .insert(examSubjectSchedules)
      .values({ ...t, examId: exam!.id, classId: w.classId, subjectId: w.subjectId, examDate: TODAY, startTime: "09:00:00", durationMinutes: 60, passMarks: "33.00" })
      .returning();
    const [part] = await db
      .insert(examComponents)
      .values({ ...t, scheduleId: paper!.id, name: "Written", maxMarks: "100.00", passMarks: "33.00", weightagePercentage: "100.00" })
      .returning();
    const [ashaMark] = await db
      .insert(studentComponentResults)
      .values([
        { ...t, studentId: w.asha, examId: exam!.id, scheduleId: paper!.id, componentId: part!.id, marksObtained: "70.00", resultStatus: "entered" },
        { ...t, studentId: w.ravi, examId: exam!.id, scheduleId: paper!.id, componentId: part!.id, marksObtained: "50.00", resultStatus: "entered" },
      ])
      .returning();
    const target = { kind: "exam" as const, examId: exam!.id };
    const view = () => resultsV2Service.classResult(w.scope, { academicYearId: w.yearId, classId: w.classId, target });
    const publish = (digest: string, reason?: string) =>
      resultsPublishService.publish(w.scope, w.teacherId, { academicYearId: w.yearId, classId: w.classId, target, digest, reason: reason ?? null });

    expect(await publish((await view()).digest)).toEqual({ issued: 2, unchanged: 0 });
    const key = `results.published:exam:${exam!.id}:${w.classId}`;
    const rows = await eventsOf("results.published", { dedupeKey: key });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params).toMatchObject({ label: "Unit Test 1", examId: exam!.id });
    expect([...(rows[0]!.params.studentIds as string[])].sort()).toEqual([w.asha, w.ravi].sort());

    await resultsPublishService.correctMark(w.scope, w.teacherId, {
      componentResultId: ashaMark!.id,
      marks: "75.00",
      grade: null,
      isAbsent: false,
      isMedical: false,
      isExempted: false,
      exemptionType: null,
      reason: "Totalled wrong",
      revisionType: "marks_correction",
    });
    expect(await publish((await view()).digest, "Totalled wrong")).toEqual({ issued: 1, unchanged: 1 });
    expect(await eventsOf("results.published", { dedupeKey: key })).toHaveLength(1);
    // Publishing builds the class result several times; slow against a remote database.
  }, 180_000);
});
