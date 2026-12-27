import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  classes,
  dailyAttendanceStatus,
  examSubjectSchedules,
  exams,
  notificationEvents,
  sections,
  studentEnrollments,
  studentPortalAccess,
  students,
  subjects,
} from "@repo/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";

import { requireSchoolId } from "../academic.service";
import { attendanceMarkersService } from "../attendance-markers.service";
import { examMarksService } from "../exam-marks.service";
import { feeHeldSql } from "../fees-hold";
import { refuse } from "../service-error";
import { notificationService, type EmitInput } from "./notification.service";
import { istDate } from "./time";

/**
 * REMINDERS SENT FROM THE DESK (2026-12-21): the office presses Remind and the
 * people concerned get an app notification at once. Each press is limited by
 * a key, so a second press within the window tells nobody twice and says so.
 *
 *   attendance  whoever marks each unmarked section that day (ADR-105),
 *               at most once per section per 30 minutes, never on a day off;
 *   fees        the families of the ticked students, once per child per day;
 *   marks       each teacher with written papers still short of marks, once
 *               per teacher per exam per hour.
 *
 * Plus the read the Attendance desk shows beside each absent or late child:
 * whether the family was told in the app, will be, or can't be.
 */

const SLOT_MS = 30 * 60_000;
const slot = (ms: number, at = Date.now()) => Math.floor(at / ms);

/** Writes the events; returns how many were new (the rest were sent recently). */
async function emitCounted(inputs: EmitInput[]): Promise<number> {
  if (inputs.length === 0) return 0;
  const keys = inputs.map((i) => i.dedupeKey!).filter(Boolean);
  const before = new Set(
    (await db.select({ k: notificationEvents.dedupeKey }).from(notificationEvents).where(inArray(notificationEvents.dedupeKey, keys))).map((r) => r.k),
  );
  const fresh = inputs.filter((i) => !before.has(i.dedupeKey!));
  if (fresh.length) await notificationService.emitMany(db, fresh);
  return fresh.length;
}

export type FamilyNotice = { studentId: string; state: "told" | "soon" | "no_app" | "not_sent"; at: string | null };

export const deskRemindersService = {
  /** Remind whoever should mark these sections today. */
  async attendance(scope: DataScope, sectionIds: string[]) {
    const schoolId = requireSchoolId(scope);
    const today = istDate(new Date());
    const rows = await db
      .select({ id: sections.id, name: sections.name, className: classes.name, yearId: sections.academicYearId })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(and(eq(sections.organizationId, scope.organizationId), eq(sections.schoolId, schoolId), inArray(sections.id, sectionIds)));
    if (rows.length === 0) throw refuse("NOT_FOUND", "Those sections are not in this branch.");

    // Nobody marks on a day off, so nobody is told to. A day the calendar doesn't list still goes out.
    const [off] = await db
      .select({ id: academicCalendar.id })
      .from(academicCalendar)
      .where(
        and(
          eq(academicCalendar.organizationId, scope.organizationId),
          eq(academicCalendar.schoolId, schoolId),
          inArray(academicCalendar.academicYearId, [...new Set(rows.map((r) => r.yearId))]),
          eq(academicCalendar.date, today),
          inArray(academicCalendar.dayType, ["holiday", "weekend"]),
        ),
      )
      .limit(1);
    if (off) throw refuse("CONFLICT", "Today is a day off in the school calendar, so there is no attendance to remind about.");

    const marked = new Set(
      (
        await db
          .selectDistinct({ id: dailyAttendanceStatus.sectionId })
          .from(dailyAttendanceStatus)
          .where(and(inArray(dailyAttendanceStatus.sectionId, rows.map((r) => r.id)), eq(dailyAttendanceStatus.date, today)))
      ).map((r) => r.id),
    );
    const open = rows.filter((r) => !marked.has(r.id));

    const users = await attendanceMarkersService.remindUsers({ organizationId: scope.organizationId, schoolId }, open.map((r) => r.id), today, true);

    const inputs: EmitInput[] = [];
    let noTeacher = 0;
    for (const s of open) {
      const to = users.get(s.id) ?? [];
      if (to.length === 0) noTeacher += 1;
      for (const userId of to) {
        inputs.push({
          kind: "attendance.remind",
          organizationId: scope.organizationId,
          schoolId,
          recipientUserId: userId,
          params: { sectionId: s.id, section: `${s.className} ${s.name}`, date: today },
          dedupeKey: `attendance.remind:${s.id}:${userId}:${slot(SLOT_MS)}`,
        });
      }
    }
    const sent = await emitCounted(inputs);
    return { sections: open.length, alreadyMarked: rows.length - open.length, noTeacher, sent, recently: inputs.length - sent };
  },

  /** A fee reminder to the families of these students. */
  async fees(scope: DataScope, studentIds: string[]) {
    const schoolId = requireSchoolId(scope);
    const today = istDate(new Date());
    const kids = await db
      .selectDistinct({ id: students.id, held: feeHeldSql(sql`${studentEnrollments.classId}`, sql`${studentEnrollments.academicYearId}`) })
      .from(students)
      .innerJoin(studentEnrollments, eq(studentEnrollments.studentId, students.id))
      .where(
        and(
          eq(students.organizationId, scope.organizationId),
          eq(studentEnrollments.schoolId, schoolId),
          inArray(students.id, studentIds),
          inArray(studentEnrollments.enrollmentStatus, ["admitted", "studying"]),
        ),
      );
    const held = new Set(kids.filter((k) => k.held).map((k) => k.id));
    const ids = [...new Set(kids.map((k) => k.id))].filter((id) => !held.has(id));
    if (ids.length === 0 && held.size > 0) {
      throw refuse("CONFLICT", "Earlier payments are still being added for this class. Press Finished on its sheet first, then remind.");
    }
    const withApp = new Set(
      ids.length
        ? (
            await db
              .selectDistinct({ id: studentPortalAccess.studentId })
              .from(studentPortalAccess)
              .where(and(inArray(studentPortalAccess.studentId, ids), eq(studentPortalAccess.isActive, true)))
          ).map((r) => r.id)
        : [],
    );
    const inputs: EmitInput[] = ids
      .filter((id) => withApp.has(id))
      .map((studentId) => ({
        kind: "fees.reminder",
        organizationId: scope.organizationId,
        schoolId,
        studentId,
        dedupeKey: `fees.reminder:${studentId}:${today}`,
      }));
    const sent = await emitCounted(inputs);
    return { students: ids.length, noApp: ids.length - inputs.length, sent, recently: inputs.length - sent };
  },

  /** Remind each teacher whose written papers in this exam are short of marks. */
  async marks(scope: DataScope, examId: string) {
    const schoolId = requireSchoolId(scope);
    const today = istDate(new Date());
    const [exam] = await db
      .select({ id: exams.id, name: exams.name })
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId), eq(exams.organizationId, scope.organizationId)));
    if (!exam) throw refuse("NOT_FOUND", "That exam is not in this branch.");
    const progress = await examMarksService.progress(scope, examId, true);
    const behind = (progress?.rows ?? []).filter((r) => r.students > 0 && r.entered < r.students);
    if (behind.length === 0) return { papers: 0, noTeacher: 0, teachers: 0, sent: 0, recently: 0 };

    const scheduleIds = [...new Set(behind.map((r) => r.scheduleId))];
    const papers = await db
      .select({ id: examSubjectSchedules.id, date: examSubjectSchedules.examDate, className: classes.name, subject: subjects.name })
      .from(examSubjectSchedules)
      .innerJoin(classes, eq(classes.id, examSubjectSchedules.classId))
      .innerJoin(subjects, eq(subjects.id, examSubjectSchedules.subjectId))
      .where(inArray(examSubjectSchedules.id, scheduleIds));
    const paperOf = new Map(papers.map((p) => [p.id, p]));
    const sectionIds = [...new Set(behind.map((r) => r.sectionId).filter((x): x is string => Boolean(x)))];
    const sectionName = new Map(
      sectionIds.length
        ? (await db.select({ id: sections.id, name: sections.name }).from(sections).where(inArray(sections.id, sectionIds))).map((s) => [s.id, s.name])
        : [],
    );

    // Only papers already written: nobody is asked for marks of a paper not sat yet.
    const due = behind.filter((r) => {
      const p = paperOf.get(r.scheduleId);
      return p && String(p.date).slice(0, 10) <= today;
    });
    const byTeacher = new Map<string, string[]>();
    let noTeacher = 0;
    for (const r of due) {
      const p = paperOf.get(r.scheduleId)!;
      const label = `${p.className}${r.sectionId ? `-${sectionName.get(r.sectionId) ?? ""}` : ""} ${p.subject}`;
      const users = r.teachers.map((t) => t.userId).filter((u): u is string => Boolean(u));
      if (users.length === 0) noTeacher += 1;
      for (const u of new Set(users)) byTeacher.set(u, [...(byTeacher.get(u) ?? []), label]);
    }
    const inputs: EmitInput[] = [...byTeacher].map(([userId, list]) => ({
      kind: "exams.marks_pending",
      organizationId: scope.organizationId,
      schoolId,
      recipientUserId: userId,
      sourceId: exam.id,
      params: { exam: exam.name, papers: list },
      dedupeKey: `exams.marks_pending:${exam.id}:${userId}:${slot(2 * SLOT_MS)}`,
    }));
    const sent = await emitCounted(inputs);
    return { papers: due.length, noTeacher, teachers: inputs.length, sent, recently: inputs.length - sent };
  },

  /**
   * For each absent or late child on a day: was the family told in the app
   * (and when), will it be (the 15-minute wait), or has the child no family
   * login. "not_sent" covers a mark changed before the wait ran out.
   */
  async familyNotices(scope: DataScope, date: string, studentIds: string[]): Promise<FamilyNotice[]> {
    const schoolId = requireSchoolId(scope);
    if (studentIds.length === 0) return [];
    const keys = studentIds.flatMap((id) => [`attendance.absent:${id}:${date}`, `attendance.late:${id}:${date}`]);
    const events = await db
      .select({
        studentId: notificationEvents.studentId,
        status: notificationEvents.status,
        sendAfter: notificationEvents.sendAfter,
        processedAt: notificationEvents.processedAt,
        createdAt: notificationEvents.createdAt,
      })
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.organizationId, scope.organizationId),
          eq(notificationEvents.schoolId, schoolId),
          inArray(notificationEvents.dedupeKey, keys),
        ),
      );
    const withApp = new Set(
      (
        await db
          .selectDistinct({ id: studentPortalAccess.studentId })
          .from(studentPortalAccess)
          .where(and(inArray(studentPortalAccess.studentId, studentIds), eq(studentPortalAccess.isActive, true)))
      ).map((r) => r.id),
    );
    return studentIds.map((studentId) => {
      if (!withApp.has(studentId)) return { studentId, state: "no_app", at: null };
      const mine = events.filter((e) => e.studentId === studentId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const told = mine.find((e) => e.status === "done");
      if (told) return { studentId, state: "told", at: (told.processedAt ?? told.sendAfter).toISOString() };
      const waiting = mine.find((e) => e.status === "pending");
      if (waiting) return { studentId, state: "soon", at: waiting.sendAfter.toISOString() };
      return { studentId, state: "not_sent", at: null };
    });
  },
};
