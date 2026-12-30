import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  classSubjectMappings,
  classes,
  dailyAttendanceStatus,
  examClassPublication,
  examComponents,
  examEligibility,
  examSubjectSchedules,
  exams,
  organizations,
  passCriteria,
  publishedReportCards,
  schools,
  sections,
  studentComponentResults,
  studentEnrollments,
  students,
  subjectTypes,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import { examMarksService, resultsPublishService, resultsV2Service } from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Exam saves that cover many at once (ADR-127): who may sit an exam, for every
 * student in one statement, and several classes' results published side by side.
 */
const RUN = `eb-${randomUUID().slice(0, 8)}`;
const USER = `u-${RUN}`;
let n = 0;

beforeAll(async () => {
  await db.insert(user).values({ id: USER, name: "EB", email: `${RUN}@test.local`, emailVerified: true });
});

/** A school with one exam of one paper in each class, every mark typed. */
async function school(classCount: number, perClass: number) {
  n += 1;
  const slug = `${RUN}-${n}`;
  const [org] = await db.insert(organizations).values({ name: slug, legalName: slug, slug }).returning();
  const [made] = await db.insert(schools).values({ organizationId: org!.id, name: slug, legalName: slug, code: `EB${n}` }).returning();
  const own = { organizationId: org!.id, schoolId: made!.id };
  const [year] = await db.insert(academicYears).values({ ...own, name: "2025-26", startDate: "2025-04-01", endDate: "2026-03-31", originalEndDate: "2026-03-31" }).returning();
  const [term] = await db.insert(terms).values({ ...own, academicYearId: year!.id, name: "Term 1", sequenceNumber: 1, startDate: "2025-04-01", endDate: "2025-09-30" }).returning();
  const [type] = await db.insert(subjectTypes).values({ ...own, name: "Main" }).returning();
  const [subject] = await db.insert(subjects).values({ ...own, name: `English ${slug}` }).returning();
  const exam = async (name: string) =>
    (await db.insert(exams).values({ ...own, academicYearId: year!.id, termId: term!.id, name, createdBy: USER, status: "under_verification" }).returning())[0]!;
  const first = await exam("Half-yearly");
  // A second exam in the term, so publishing one never publishes the term as well.
  const other = await exam("Unit test");
  const list: { classId: string; sectionId: string; studentIds: string[] }[] = [];
  for (let c = 0; c < classCount; c++) {
    const [klass] = await db.insert(classes).values({ ...own, name: `Class ${c + 1}`, numericOrder: c + 1 }).returning();
    const [section] = await db.insert(sections).values({ ...own, academicYearId: year!.id, classId: klass!.id, name: "A" }).returning();
    await db.insert(classSubjectMappings).values({ ...own, academicYearId: year!.id, classId: klass!.id, subjectId: subject!.id, subjectTypeId: type!.id });
    const kids = await db
      .insert(students)
      .values(Array.from({ length: perClass }, (_, i) => ({ ...own, admissionNumber: `${slug}-${c}-${i}`, firstName: `K${i}`, lastName: "E", dateOfBirth: "2014-01-01", gender: "female" as const })))
      .returning({ id: students.id });
    await db.insert(studentEnrollments).values(kids.map((k) => ({ ...own, studentId: k.id, academicYearId: year!.id, classId: klass!.id, sectionId: section!.id, enrollmentDate: "2025-04-01" })));
    for (const e of [first, other]) {
      const [paper] = await db.insert(examSubjectSchedules).values({ ...own, examId: e.id, classId: klass!.id, subjectId: subject!.id, examDate: "2025-09-10", startTime: "09:00:00", durationMinutes: 90, passMarks: "33.00" }).returning();
      const [part] = await db.insert(examComponents).values({ ...own, scheduleId: paper!.id, name: "Written", maxMarks: "100.00", passMarks: "33.00", weightagePercentage: "100.00" }).returning();
      await db.insert(studentComponentResults).values(kids.map((k, i) => ({ ...own, studentId: k.id, examId: e.id, scheduleId: paper!.id, componentId: part!.id, marksObtained: `${40 + i}.00` })));
    }
    list.push({ classId: klass!.id, sectionId: section!.id, studentIds: kids.map((k) => k.id) });
  }
  return { own, scope: { ...own, classId: null, sectionId: null }, yearId: year!.id, termId: term!.id, examId: first.id, classes: list };
}
type School = Awaited<ReturnType<typeof school>>;

const statusOf = async (examId: string) => (await db.select({ status: exams.status }).from(exams).where(eq(exams.id, examId)))[0]!.status;

async function digests(s: School) {
  const target = { kind: "exam" as const, examId: s.examId };
  return Promise.all(
    s.classes.map(async (c) => {
      const input = { academicYearId: s.yearId, classId: c.classId, target };
      return { ...input, digest: (await resultsV2Service.classResult(s.scope, input)).digest };
    }),
  );
}

describe("classes published side by side", () => {
  it("every class goes out, and the exam ends Published whichever class is last", { timeout: 120_000 }, async () => {
    for (let round = 0; round < 8; round++) {
      const s = await school(4, 3);
      const inputs = await digests(s);
      const out = await Promise.allSettled(inputs.map((i) => resultsPublishService.publish(s.scope, USER, i)));
      expect(out.map((o) => (o.status === "fulfilled" ? o.value.issued : String(o.reason)))).toEqual([3, 3, 3, 3]);
      expect(await statusOf(s.examId)).toBe("published");
      const done = await db.select().from(examClassPublication).where(eq(examClassPublication.examId, s.examId));
      expect(done).toHaveLength(4);
      const cards = await db.select().from(publishedReportCards).where(and(eq(publishedReportCards.examId, s.examId), eq(publishedReportCards.isCurrent, true)));
      expect(cards).toHaveLength(12);
    }
  });

  it("the exam stays open while a class is left, and the same class twice at once is published once", async () => {
    const s = await school(2, 3);
    const [a, b] = await digests(s);
    const twice = await Promise.allSettled([a!, a!].map((i) => resultsPublishService.publish(s.scope, USER, i)));
    expect(twice.some((o) => o.status === "fulfilled")).toBe(true);
    expect(await statusOf(s.examId)).toBe("under_verification");
    const cards = await db.select().from(publishedReportCards).where(and(eq(publishedReportCards.examId, s.examId), eq(publishedReportCards.isCurrent, true)));
    expect(cards).toHaveLength(3);
    await resultsPublishService.publish(s.scope, USER, b!);
    expect(await statusOf(s.examId)).toBe("published");
  });
});

/** Ten working days; student `i` of a class was present on the first `i` of them. */
async function attendance(s: School, present: (i: number) => number) {
  const days = Array.from({ length: 10 }, (_, d) => `2025-05-${String(d + 5).padStart(2, "0")}`);
  await db.insert(academicCalendar).values(days.map((date) => ({ ...s.own, academicYearId: s.yearId, date, dayType: "working" as const })));
  await db.insert(dailyAttendanceStatus).values(
    s.classes.flatMap((c) =>
      c.studentIds.flatMap((studentId, i) =>
        days.map((date, d) => ({ ...s.own, studentId, academicYearId: s.yearId, classId: c.classId, sectionId: c.sectionId, date, derivationMode: "direct" as const, status: d < present(i) ? ("present" as const) : ("absent" as const) })),
      ),
    ),
  );
}

const eligibility = (examId: string) => db.select().from(examEligibility).where(eq(examEligibility.examId, examId)).orderBy(examEligibility.studentId);

describe("who may sit the exam", () => {
  it("reads each class's own rule, keeps the principal's decision, and adds nobody twice", async () => {
    const s = await school(2, 11);
    await attendance(s, (i) => i);
    await db.insert(passCriteria).values([
      { ...s.own, academicYearId: s.yearId, classId: null, minAttendancePct: "50.00" },
      { ...s.own, academicYearId: s.yearId, classId: s.classes[1]!.classId, minAttendancePct: "90.00" },
    ]);
    const allowed = async () => {
      const rows = new Map((await eligibility(s.examId)).map((r) => [r.studentId, r]));
      expect(rows.size).toBe(22);
      return s.classes.map((c) => c.studentIds.map((id, i) => (rows.get(id)!.isEligible ? i : -1)).filter((i) => i >= 0));
    };
    const out = await examMarksService.recomputeEligibility(s.scope, s.examId);
    expect(out).toHaveLength(22);
    expect(await allowed()).toEqual([[5, 6, 7, 8, 9, 10], [9, 10]]);

    await examMarksService.overrideEligibility(s.scope, USER, { examId: s.examId, studentId: s.classes[0]!.studentIds[1]!, overrideEligible: true, reason: "Was ill" });
    await examMarksService.recomputeEligibility(s.scope, s.examId);
    expect(await allowed()).toEqual([[1, 5, 6, 7, 8, 9, 10], [9, 10]]);
    const kept = (await eligibility(s.examId)).find((r) => r.studentId === s.classes[0]!.studentIds[1]);
    expect([kept!.isOverridden, kept!.overrideReason, kept!.attendancePercentage]).toEqual([true, "Was ill", "10.00"]);

    // The rule moves: only the numbers follow it.
    await db.update(passCriteria).set({ minAttendancePct: "100.00" }).where(and(eq(passCriteria.schoolId, s.own.schoolId), inArray(passCriteria.classId, [s.classes[1]!.classId])));
    await examMarksService.recomputeEligibility(s.scope, s.examId);
    expect(await allowed()).toEqual([[1, 5, 6, 7, 8, 9, 10], [10]]);
  });
});
