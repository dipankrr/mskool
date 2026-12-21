import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * EXAM NOTIFICATION HOOKS beyond "scheduled", against real Postgres: each save
 * writes its event in its own transaction, with the right key, and only when
 * it should.
 *
 *   - marks entry opening (ongoing → marks_entry) tells the subject teachers
 *     once; a send-back from under_verification does not tell them again;
 *   - a date sheet change on a scheduled exam (date, time, a paper added or
 *     removed) tells the families; a draft save, and a save that moves
 *     nothing families see, say nothing.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run; nothing is
 * deleted.
 */
vi.setConfig({ testTimeout: 180_000 });

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  examComponents,
  examSubjectSchedules,
  exams,
  notificationEvents,
  notifications,
  sectionTeacherAssignments,
  sections,
  staff,
  studentEnrollments,
  studentPortalAccess,
  students,
  subjectTypes,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import { academicService, examConfigService, notificationService, organizationService, todayInIst } from "@repo/services";
import { and, eq } from "drizzle-orm";

const RUN = `ne-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const shift = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const w = {} as {
  scope: DataScope;
  yearId: string;
  termId: string;
  classId: string;
  sectionId: string;
  subjectId: string;
  asha: string;
  family: string;
  teacher: string;
  office: string;
};

type ExamStatus = (typeof exams.$inferInsert)["status"];
type Transition = Parameters<typeof examConfigService.transition>[1];
type SaveSchedules = Parameters<typeof examConfigService.saveSchedules>[1];

const eventsOf = (kind: string, sourceId: string) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
        eq(notificationEvents.sourceId, sourceId),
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

const person = async (name: string) => {
  const [u] = await db
    .insert(user)
    .values({ id: `${name}-${RUN}`, name, email: `${name}-${RUN}@notify.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  return u!.id;
};

/** An exam in the given state with one class-wide paper (with one part), 10 days out at 09:00 for 60 minutes. */
async function examIn(status: ExamStatus, name: string) {
  const t = { organizationId: w.scope.organizationId, schoolId: w.scope.schoolId! };
  const [exam] = await db
    .insert(exams)
    .values({ ...t, academicYearId: w.yearId, termId: w.termId, name, status, createdBy: w.office })
    .returning();
  const [paper] = await db
    .insert(examSubjectSchedules)
    .values({ ...t, examId: exam!.id, classId: w.classId, subjectId: w.subjectId, examDate: shift(TODAY, 10), startTime: "09:00:00", durationMinutes: 60, passMarks: "33.00" })
    .returning();
  await db
    .insert(examComponents)
    .values({ ...t, scheduleId: paper!.id, name: "Written", maxMarks: "100.00", passMarks: "33.00", weightagePercentage: "100.00" });
  return exam!;
}

/** The one paper as the date sheet editor sends it, with overrides. */
const paperPayload = (over: Partial<SaveSchedules["schedules"][number]> = {}) => ({
  classId: w.classId,
  sectionId: null,
  subjectId: w.subjectId,
  examDate: shift(TODAY, 10),
  startTime: "09:00",
  durationMinutes: 60,
  ...over,
});

const save = (examId: string, schedules: SaveSchedules["schedules"], removeClassIds?: string[]) =>
  examConfigService.saveSchedules(w.scope, { id: examId, schedules, ...(removeClassIds ? { removeClassIds } : {}) } as SaveSchedules);

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NE1", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  const start = `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(TODAY.slice(0, 4)) + 1}-03-31`;
  const [year] = await db
    .insert(academicYears)
    .values({ ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" })
    .returning();
  w.yearId = year!.id;
  await academicService.setCurrentAcademicYear(w.scope, year!.id);

  w.classId = (await academicService.createClass(w.scope, { name: "NE 7", numericOrder: 7 })).id;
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

  w.office = await person("office");

  // A child in the class, with a family login.
  w.family = await person("family");
  const [kid] = await db
    .insert(students)
    .values({ ...t, admissionNumber: `${RUN}-Asha`, firstName: "Asha", lastName: "Examnote", dateOfBirth: "2014-01-01", gender: "other" as const })
    .returning();
  w.asha = kid!.id;
  await db.insert(studentEnrollments).values({
    ...t,
    studentId: kid!.id,
    academicYearId: year!.id,
    classId: w.classId,
    sectionId: w.sectionId,
    rollNumber: "1",
    enrollmentDate: start,
    enrollmentStatus: "studying" as const,
  });
  await db.insert(studentPortalAccess).values({ userId: w.family, studentId: kid!.id, isActive: true });

  // The section's Maths teacher, with a login.
  w.teacher = await person("teacher");
  const [teacher] = await db
    .insert(staff)
    .values({ ...t, employeeCode: `${RUN}-T`, firstName: "Ritika", lastName: "Teacher", dateOfJoining: "2022-04-01", userId: w.teacher })
    .returning();
  await db.insert(sectionTeacherAssignments).values({
    ...t,
    sectionId: w.sectionId,
    academicYearId: year!.id,
    staffId: teacher!.id,
    role: "subject_teacher",
    subjectId: w.subjectId,
    effectiveFrom: start,
  });
}, 180_000);

describe("marks entry open", () => {
  it("ongoing → marks_entry emits once and reaches the subject teacher", async () => {
    const exam = await examIn("ongoing", "Half Yearly");
    await examConfigService.transition(w.scope, { id: exam.id, target: "marks_entry" } as Transition);

    const rows = await eventsOf("exams.marks_open", exam.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toBe(`exams.marks_open:${exam.id}`);
    expect(rows[0]!.params).toEqual({ label: "Half Yearly" });
    expect(rows[0]!.schoolId).toBe(w.scope.schoolId);

    expect(await fanOut(rows[0]!.id)).toBe(1);
    const inbox = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.organizationId, w.scope.organizationId), eq(notifications.userId, w.teacher), eq(notifications.kind, "exams.marks_open")));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.title).toBe("Marks entry is open for Half Yearly");
  });

  it("under_verification → marks_entry (a send-back) says nothing", async () => {
    const exam = await examIn("under_verification", "Unit Test");
    await examConfigService.transition(w.scope, { id: exam.id, target: "marks_entry" } as Transition);
    const [row] = await db.select({ status: exams.status }).from(exams).where(eq(exams.id, exam.id));
    expect(row!.status).toBe("marks_entry");
    expect(await eventsOf("exams.marks_open", exam.id)).toHaveLength(0);
  });
});

describe("date sheet changed", () => {
  it("a date moved on a scheduled exam emits once and reaches the family", async () => {
    const exam = await examIn("scheduled", "Annual");
    await save(exam.id, [paperPayload({ examDate: shift(TODAY, 12) })]);

    const rows = await eventsOf("exams.schedule_changed", exam.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toMatch(new RegExp(`^exams\\.schedule_changed:${exam.id}:\\d+$`));
    expect(rows[0]!.params).toEqual({ label: "Annual" });

    // A second edit in the same sitting is the same notice.
    await save(exam.id, [paperPayload({ examDate: shift(TODAY, 13) })]);
    expect(await eventsOf("exams.schedule_changed", exam.id)).toHaveLength(1);

    expect(await fanOut(rows[0]!.id)).toBe(1);
    const [n] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.studentId, w.asha), eq(notifications.kind, "exams.schedule_changed")));
    expect(n?.title).toBe("Asha's Annual dates changed");
    expect(n?.link).toBe(`/family/exam/${exam.id}`);
  });

  it("a time or length change on an ongoing exam emits", async () => {
    const timed = await examIn("ongoing", "Ongoing time");
    await save(timed.id, [paperPayload({ startTime: "10:30" })]);
    expect(await eventsOf("exams.schedule_changed", timed.id)).toHaveLength(1);

    const longer = await examIn("ongoing", "Ongoing length");
    await save(longer.id, [paperPayload({ durationMinutes: 90 })]);
    expect(await eventsOf("exams.schedule_changed", longer.id)).toHaveLength(1);
  });

  it("a paper removed on a scheduled exam emits", async () => {
    const exam = await examIn("scheduled", "Removal");
    await save(exam.id, [], [w.classId]);
    expect(await eventsOf("exams.schedule_changed", exam.id)).toHaveLength(1);
  });

  it("a save in draft says nothing", async () => {
    const exam = await examIn("draft", "Draft");
    await save(exam.id, [paperPayload({ examDate: shift(TODAY, 15) })]);
    expect(await eventsOf("exams.schedule_changed", exam.id)).toHaveLength(0);
  });

  it("a save that moves nothing families see says nothing", async () => {
    const exam = await examIn("scheduled", "No-op");
    // Same date, same time (sent as HH:MM, stored as HH:MM:SS), same length; only the pass mark and venue.
    await save(exam.id, [paperPayload({ passMarks: "40.00", venue: "Hall 2" } as Partial<SaveSchedules["schedules"][number]>)]);
    await save(exam.id, [paperPayload()]);
    expect(await eventsOf("exams.schedule_changed", exam.id)).toHaveLength(0);
  });
});
