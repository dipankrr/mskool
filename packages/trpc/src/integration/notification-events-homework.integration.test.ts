import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * HOMEWORK NOTIFICATION HOOKS (reply, missing) against real Postgres:
 *
 *   - a teacher's reply in a child's private thread tells that family, and
 *     the inbox row opens the questions screen for that child's homework;
 *   - a family's own post makes no reply event;
 *   - a teacher's class-board post tells every family on the homework;
 *   - closing a sent-in-app homework tells only the children who sent nothing;
 *   - "not done" in the checking list is told as missing, not checked, once.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run; nothing is
 * deleted.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  notificationEvents,
  notifications,
  sections,
  studentAssignments,
  studentEnrollments,
  studentPortalAccess,
  students,
  subjectTypes,
  subjects,
  user,
} from "@repo/db/schema";
import { academicService, homeworkService, notificationService, organizationService, todayInIst } from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";

const RUN = `neh-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const hoursAhead = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

const w = {} as {
  scope: DataScope;
  sectionId: string;
  subjectId: string;
  teacherId: string;
  familyId: string;
  asha: string;
  ravi: string;
};

const eventsOf = (kind: string, where: { sourceId?: string; dedupeKey?: string }) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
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

/** Each child's own row id on a homework. */
async function saIds(homeworkId: string): Promise<Record<string, string>> {
  const rows = await db.select().from(studentAssignments).where(eq(studentAssignments.assignmentId, homeworkId));
  const enrollments = await db
    .select({ id: studentEnrollments.id, studentId: studentEnrollments.studentId })
    .from(studentEnrollments)
    .where(inArray(studentEnrollments.id, rows.map((r) => r.studentEnrollmentId)));
  const out: Record<string, string> = {};
  for (const r of rows) out[enrollments.find((e) => e.id === r.studentEnrollmentId)!.studentId] = r.id;
  return out;
}

const byStudent = (entries: unknown) =>
  [...(entries as { studentId: string; saId: string }[])].sort((x, y) => x.studentId.localeCompare(y.studentId));

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NH1", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  const start = `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(TODAY.slice(0, 4)) + 1}-03-31`;
  const [year] = await db
    .insert(academicYears)
    .values({ ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" })
    .returning();
  await academicService.setCurrentAcademicYear(w.scope, year!.id);

  const classId = (await academicService.createClass(w.scope, { name: "NH 6", numericOrder: 6 })).id;
  await academicService.createSection(w.scope, {
    academicYearId: year!.id,
    classId,
    name: "A",
  } as Parameters<typeof academicService.createSection>[1]);
  const [section] = await db.select({ id: sections.id }).from(sections).where(eq(sections.classId, classId));
  w.sectionId = section!.id;

  const [type] = await db.insert(subjectTypes).values({ ...t, name: "Main" }).returning();
  const [subject] = await db.insert(subjects).values({ ...t, name: `Maths ${RUN}` }).returning();
  w.subjectId = subject!.id;
  await db.insert(classSubjectMappings).values({ ...t, academicYearId: year!.id, classId, subjectId: subject!.id, subjectTypeId: type!.id });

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
      classId,
      sectionId: w.sectionId,
      rollNumber: String(i + 1),
      enrollmentDate: start,
      enrollmentStatus: "studying" as const,
    })),
  );
  await db.insert(studentPortalAccess).values(kids.map((k) => ({ userId: w.familyId, studentId: k.id, isActive: true })));
});

describe("homework.reply", () => {
  it("a teacher's private reply tells that child's family and opens the questions screen", async () => {
    const hw = await give("Reply private");
    const sa = await saIds(hw.id);

    await homeworkService.postComment(w.scope, w.teacherId, pair(), {
      assignmentId: hw.id,
      studentAssignmentId: sa[w.asha],
      body: "Page 12.",
    });
    const rows = await eventsOf("homework.reply", { sourceId: hw.id });
    expect(rows).toHaveLength(1);
    const ev = rows[0]!;
    expect(ev.dedupeKey).toMatch(/^homework\.reply:[0-9a-f-]{36}$/);
    expect(ev.params).toEqual({
      label: `Maths ${RUN}: ${RUN} Reply private`,
      entries: [{ studentId: w.asha, saId: sa[w.asha] }],
    });

    expect(await fanOut(ev.id)).toBe(1);
    const inbox = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.organizationId, w.scope.organizationId), eq(notifications.kind, "homework.reply")));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.studentId).toBe(w.asha);
    expect(inbox[0]!.link).toBe(`/family/homework/questions?id=${sa[w.asha]}`);
    expect(inbox[0]!.title).toBe("The teacher replied on Asha's homework");
  });

  it("a family's own post makes no reply event", async () => {
    const hw = await give("Family asks");
    const sa = await saIds(hw.id);
    await homeworkService.portalPostComment(w.familyId, [w.asha, w.ravi], {
      studentId: w.asha,
      studentAssignmentId: sa[w.asha]!,
      toClass: false,
      body: "Which page?",
    });
    await homeworkService.portalPostComment(w.familyId, [w.asha, w.ravi], {
      studentId: w.ravi,
      studentAssignmentId: sa[w.ravi]!,
      toClass: true,
      body: "Is it due tomorrow?",
    });
    expect(await eventsOf("homework.question", { sourceId: hw.id })).toHaveLength(2);
    expect(await eventsOf("homework.reply", { sourceId: hw.id })).toHaveLength(0);
  });

  it("a class-board post by the teacher tells every child's family", async () => {
    const hw = await give("Reply board");
    const sa = await saIds(hw.id);
    await homeworkService.postComment(w.scope, w.teacherId, pair(), { assignmentId: hw.id, body: "Everyone: use pencil." });
    const rows = await eventsOf("homework.reply", { sourceId: hw.id });
    expect(rows).toHaveLength(1);
    expect(byStudent(rows[0]!.params.entries)).toEqual(
      byStudent([
        { studentId: w.asha, saId: sa[w.asha] },
        { studentId: w.ravi, saId: sa[w.ravi] },
      ]),
    );
    expect(await fanOut(rows[0]!.id)).toBe(2);
  });
});

describe("homework.missing", () => {
  it("closing a sent-in-app homework tells only the child who sent nothing", async () => {
    const hw = await give("Close me", { comesBack: "sent" });
    const sa = await saIds(hw.id);
    await homeworkService.portalSend(w.familyId, [w.asha, w.ravi], {
      studentId: w.asha,
      studentAssignmentId: sa[w.asha]!,
      bodyText: "Done",
      fileObjectIds: [],
    });

    await homeworkService.close(w.scope, pair(), hw.id);
    const rows = await eventsOf("homework.missing", { sourceId: hw.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toMatch(new RegExp(`^homework\\.missing:${hw.id}:auto:\\d+$`));
    expect(rows[0]!.params).toEqual({
      label: `Maths ${RUN}: ${RUN} Close me`,
      entries: [{ studentId: w.ravi, saId: sa[w.ravi] }],
    });

    // A sweep afterwards finds nobody new and says nothing.
    await homeworkService.markMissing(db, hw.id);
    expect(await eventsOf("homework.missing", { sourceId: hw.id })).toHaveLength(1);

    expect(await fanOut(rows[0]!.id)).toBe(1);
    const [row] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.studentId, w.ravi), eq(notifications.kind, "homework.missing")));
    expect(row?.link).toBe(`/family/homework/${sa[w.ravi]}`);
    expect(row?.title).toBe("Ravi's homework was not done");
  });

  it("'not done' in the checking list is missing, not checked; a re-save says nothing", async () => {
    const hw = await give("Not done");
    const sa = await saIds(hw.id);
    const save = () =>
      homeworkService.saveRegister(w.scope, w.teacherId, {
        id: hw.id,
        ...pair(),
        results: [
          { studentAssignmentId: sa[w.asha]!, checkStatus: "not_done" },
          { studentAssignmentId: sa[w.ravi]!, checkStatus: "done" },
        ],
      });

    await save();
    const missing = await eventsOf("homework.missing", { sourceId: hw.id });
    expect(missing).toHaveLength(1);
    expect(missing[0]!.dedupeKey).toBe(`homework.missing:${hw.id}:${sa[w.asha]}:not_done`);
    expect(missing[0]!.params).toEqual({
      label: `Maths ${RUN}: ${RUN} Not done`,
      entries: [{ studentId: w.asha, saId: sa[w.asha] }],
    });
    const checked = await eventsOf("homework.checked", { sourceId: hw.id });
    expect(checked).toHaveLength(1);
    expect(checked[0]!.params.entries).toEqual([{ studentId: w.ravi, saId: sa[w.ravi] }]);

    await save();
    expect(await eventsOf("homework.missing", { sourceId: hw.id })).toHaveLength(1);
    expect(await eventsOf("homework.checked", { sourceId: hw.id })).toHaveLength(1);

    // Asha did it after all: now she is told it is checked.
    await homeworkService.saveRegister(w.scope, w.teacherId, {
      id: hw.id,
      ...pair(),
      results: [{ studentAssignmentId: sa[w.asha]!, checkStatus: "done" }],
    });
    const after = await eventsOf("homework.checked", { sourceId: hw.id });
    expect(after).toHaveLength(2);
    expect(after.some((e) => (e.params.entries as { studentId: string }[])[0]!.studentId === w.asha)).toBe(true);
    expect(await eventsOf("homework.missing", { sourceId: hw.id })).toHaveLength(1);
  });
});

describe("homework.due_moved", () => {
  it("moving the date tells the families still to hand it in, with the new day", async () => {
    const hw = await give("Move me", { comesBack: "sent" });
    const sa = await saIds(hw.id);
    // Asha has handed it in: the new date no longer matters to her family.
    await homeworkService.portalSend(w.familyId, [w.asha, w.ravi], {
      studentId: w.asha,
      studentAssignmentId: sa[w.asha]!,
      bodyText: "Done",
      fileObjectIds: [],
    });
    const newDue = hoursAhead(50);
    await homeworkService.moveDue(w.scope, pair(), { id: hw.id, dueAt: newDue } as Parameters<typeof homeworkService.moveDue>[2]);
    const rows = await eventsOf("homework.due_moved", { sourceId: hw.id });
    expect(rows).toHaveLength(1);
    expect(byStudent(rows[0]!.params.entries)).toEqual([{ studentId: w.ravi, saId: sa[w.ravi] }]);
    expect(rows[0]!.params.dueAt).toBe(new Date(newDue).toISOString());

    expect(await fanOut(rows[0]!.id)).toBe(1);
    const [row] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.studentId, w.ravi), eq(notifications.kind, "homework.due_moved")));
    expect(row?.title).toBe("Ravi's homework date changed");
    expect(row?.body).toMatch(/: now due \w{3},? \d+ \w{3}\.$/);
    expect(row?.link).toBe(`/family/homework/${sa[w.ravi]}`);
  });

  it("a date moved again before the wait ends only announces the last date", async () => {
    const hw = await give("Move twice");
    await homeworkService.moveDue(w.scope, pair(), { id: hw.id, dueAt: hoursAhead(40) } as Parameters<typeof homeworkService.moveDue>[2]);
    await homeworkService.moveDue(w.scope, pair(), { id: hw.id, dueAt: hoursAhead(60) } as Parameters<typeof homeworkService.moveDue>[2]);
    const rows = (await eventsOf("homework.due_moved", { sourceId: hw.id })).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    expect(rows).toHaveLength(2);
    // The first event's date is stale by fan-out time: nobody hears it.
    expect(await fanOut(rows[0]!.id)).toBe(0);
    expect(await fanOut(rows[1]!.id)).toBeGreaterThan(0);
  });
});
