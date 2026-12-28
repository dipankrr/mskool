import type { HomeAttendanceTodayInput, HomeSchool, HomeTimetable } from "@repo/contracts";
import { ownersOn, placeLessons, slotsOf, dayOf, teachersOf, timedRows, weekdayOf } from "@repo/contracts/timetable";
import { applyCovers, awayThen } from "@repo/contracts/timetable-cover";
import { scopeWhere, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  sections,
  staff,
  studentEnrollments,
  students,
  subjects,
  timetableLessons as L,
} from "@repo/db/schema";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { ENROLLED_STATUSES, LEFT_STATUSES, todayInIst } from "./enrollment-status";
import { monthKey, monthsBetween } from "./fees-maths";
import { staffLoginService } from "./staff-login.service";
import { awayOn, coversOn, type Away } from "./timetable-cover.service";
import { lessonsOf, ownedBy, runningOn, type Branch } from "./timetable-store";

/**
 * THE WEB DESK'S HOME (ADR-106): the two reads it needs that no other screen
 * had. `timetable` is what is really running on a date, with who is away;
 * `school` is the branch's students and staff in figures. Everything else on
 * Home reuses the read of the screen it links to, so the two always agree.
 */

const ENROLLMENT_SCOPE = {
  organizationId: studentEnrollments.organizationId,
  schoolId: studentEnrollments.schoolId,
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
};
const STAFF_SCOPE = { organizationId: staff.organizationId, schoolId: staff.schoolId };

const nameOf = (p: { firstName: string; lastName: string | null }) => `${p.firstName} ${p.lastName ?? ""}`.trim();

export class HomeDeskService {
  async timetable(b: Branch, input: HomeAttendanceTodayInput, caller: { userId: string; seesAway: boolean }): Promise<HomeTimetable> {
    const { date } = input;
    const [running, sectionRows] = await Promise.all([
      runningOn(db, b, input.academicYearId, date),
      db
        .select({ sectionId: sections.id, sectionName: sections.name, className: classes.name })
        .from(sections)
        .innerJoin(classes, eq(sections.classId, classes.id))
        .where(
          and(
            eq(sections.organizationId, b.organizationId),
            eq(sections.schoolId, b.schoolId),
            eq(sections.academicYearId, input.academicYearId),
            eq(sections.status, "active"),
          ),
        )
        .orderBy(asc(classes.numericOrder), asc(sections.name)),
    ]);
    if (!running) return { date, published: false, sections: [] };

    const { setup } = running;
    const weekday = weekdayOf(date);
    const ids = sectionRows.map((s) => s.sectionId);
    const lessons = await lessonsOf(db, b, running, eq(L.weekday, weekday), ownedBy(ownersOn(setup, ids, date)));
    const planned = placeLessons(setup, lessons, ids, date);
    // Today's covers over the timetable: whoever takes the period is its teacher.
    const covers = await coversOn(db, b, input.academicYearId, date);
    const placed = applyCovers(planned, covers, weekday);
    const staffIds = [...new Set([...planned, ...placed].flatMap(teachersOf))];
    const subjectIds = [...new Set(placed.flatMap((l) => (l.subjectId ? [l.subjectId] : [])))];
    const [people, subjectRows, away] = await Promise.all([
      staffIds.length
        ? db
            .select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName, userId: staff.userId })
            .from(staff)
            .where(and(eq(staff.organizationId, b.organizationId), inArray(staff.id, staffIds)))
        : [],
      subjectIds.length
        ? db
            .select({ id: subjects.id, name: subjects.name })
            .from(subjects)
            .where(and(eq(subjects.organizationId, b.organizationId), inArray(subjects.id, subjectIds)))
        : [],
      caller.seesAway ? awayOn(b, staffIds, date) : new Map<string, Away>(),
    ]);
    const person = new Map(people.map((p) => [p.id, p]));
    const subject = new Map(subjectRows.map((s) => [s.id, s.name]));

    return {
      date,
      published: true,
      sections: sectionRows.map((s) => {
        const owner = ownersOn(setup, [s.sectionId], date)[0]!;
        const day = dayOf(setup, owner, weekday);
        const slots = slotsOf(day);
        return {
          ...s,
          lessons: slots.map((slot) => {
            const lesson = placed.find((l) => l.ownerId === owner && l.period === slot.period);
            return {
              ...slot,
              what: lesson ? (lesson.subjectId ? (subject.get(lesson.subjectId) ?? null) : lesson.label) : null,
              teachers: (lesson ? teachersOf(lesson) : []).flatMap((id) => {
                const p = person.get(id);
                if (!p) return [];
                const cover = covers.find((c) => c.ownerId === owner && c.period === slot.period && c.staffId === id);
                const covered = cover ? person.get(cover.awayId) : undefined;
                return [{
                  staffId: id,
                  name: nameOf(p),
                  away: awayThen(away.get(id)?.part, setup, { ownerId: owner, weekday, period: slot.period }),
                  isMe: p.userId === caller.userId,
                  coverFor: covered ? nameOf(covered) : null,
                }];
              }),
            };
          }),
          breaks: timedRows(day).flatMap((r) => (r.k === "B" ? [{ name: r.name, a: r.a, b: r.b }] : [])),
        };
      }),
    };
  }

  async school(scopes: DataScope[], staffScopes: DataScope[], schoolId: string, academicYearId: string): Promise<HomeSchool> {
    const E = studentEnrollments;
    const mine = and(eq(E.schoolId, schoolId), eq(E.academicYearId, academicYearId), scopeWhere(scopes, ENROLLMENT_SCOPE));
    const enrolled = inArray(E.enrollmentStatus, [...ENROLLED_STATUSES]);
    const leftNow = inArray(E.enrollmentStatus, [...LEFT_STATUSES]);
    // An older register is often typed in part-way through the session, so a
    // student counts from their admission day when that is earlier, and from
    // before the session when typed in as already studying here.
    const joinedOn = sql<string>`least(${E.enrollmentDate}, coalesce(${students.admissionDate}, case when ${E.isNewAdmission} is false then date '2000-01-01' else ${E.enrollmentDate} end))`;

    const [[year], people, admitted, staffRows] = await Promise.all([
      db
        .select({ startDate: academicYears.startDate, endDate: academicYears.endDate })
        .from(academicYears)
        .where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, schoolId))),
      db
        .select({
          gender: students.gender,
          sectionId: E.sectionId,
          enrolled: sql<boolean>`${enrolled}`,
          month: sql<string>`to_char(${joinedOn}, 'YYYY-MM')`,
          leftMonth: sql<string | null>`case when ${leftNow} then to_char(coalesce(${E.leftOn}, ${E.enrollmentDate}), 'YYYY-MM') end`,
          n: sql<number>`count(*)::int`,
        })
        .from(E)
        .innerJoin(students, eq(students.id, E.studentId))
        .where(and(mine, or(enrolled, leftNow)))
        .groupBy(sql`1, 2, 3, 4, 5`),
      db
        .select({
          studentId: students.id,
          firstName: students.firstName,
          lastName: students.lastName,
          className: classes.name,
          sectionName: sections.name,
          at: E.createdAt,
        })
        .from(E)
        .innerJoin(students, eq(students.id, E.studentId))
        .innerJoin(classes, eq(classes.id, E.classId))
        .leftJoin(sections, eq(sections.id, E.sectionId))
        .where(and(mine, enrolled))
        .orderBy(desc(E.createdAt), desc(E.id))
        .limit(5),
      staffScopes.length
        ? db
            .select({ id: staff.id, teachesClasses: staff.teachesClasses })
            .from(staff)
            .where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), scopeWhere(staffScopes, STAFF_SCOPE)))
        : null,
    ]);
    const sectionRows = await db
      .select({ sectionId: sections.id, sectionName: sections.name, classId: classes.id, className: classes.name })
      .from(sections)
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(
        and(
          eq(sections.schoolId, schoolId),
          eq(sections.academicYearId, academicYearId),
          eq(sections.status, "active"),
          scopeWhere(scopes, { organizationId: sections.organizationId, schoolId: sections.schoolId, classId: sections.classId, sectionId: sections.id }),
        ),
      )
      .orderBy(asc(classes.numericOrder), asc(sections.name));

    const count = (keep: (p: (typeof people)[number]) => boolean) => people.reduce((n, p) => (keep(p) ? n + p.n : n), 0);
    const thisMonth = todayInIst().slice(0, 7);
    const months = year ? monthsBetween(year.startDate, year.endDate).map((m) => monthKey(m.year, m.month)).filter((m) => m <= thisMonth) : [];
    const joined = staffRows ? await staffLoginService.joinStates(staffRows.map((r) => r.id)) : null;
    const teaching = staffRows?.filter((r) => r.teachesClasses).length ?? 0;

    return {
      students: {
        total: count((p) => p.enrolled),
        boys: count((p) => p.enrolled && p.gender === "male"),
        girls: count((p) => p.enrolled && p.gender === "female"),
        other: count((p) => p.enrolled && p.gender === "other"),
      },
      byMonth: months.map((month) => ({ month, students: count((p) => p.month <= month && (p.leftMonth === null || p.leftMonth > month)) })),
      left: count((p) => !p.enrolled),
      sections: sectionRows.map((s) => ({ ...s, students: count((p) => p.enrolled && p.sectionId === s.sectionId) })),
      admitted: admitted.map((a) => ({ studentId: a.studentId, name: nameOf(a), className: a.className, sectionName: a.sectionName, at: a.at.toISOString() })),
      staff:
        staffRows && joined
          ? { teaching, office: staffRows.length - teaching, notJoined: [...joined.values()].filter((s) => s !== "joined").length }
          : null,
    };
  }
}

export const homeDeskService = new HomeDeskService();
