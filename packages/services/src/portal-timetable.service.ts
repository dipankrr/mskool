import type { PortalTimetable } from "@repo/contracts";
import { addDays, dayOf, groupOn, ownersOn, placeLessons, teachersOf, timedRows, weekdayOf } from "@repo/contracts/timetable";
import { applyCovers } from "@repo/contracts/timetable-cover";
import { db } from "@repo/db";
import { staff, staffPhotos, subjects, timetableCovers as C } from "@repo/db/schema";
import { and, eq, gte, inArray, lte } from "drizzle-orm";

import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { resolvePortalChild } from "./portal-child";
import { storageService } from "./storage.service";
import { lessonsOf, ownedBy, runningOn, upcomingAfter } from "./timetable-store";

/** Enough to reach the next school day over a long weekend. */
const DAYS_AHEAD = 10;

/**
 * A child's classes from today on (ADR-115). Only a published timetable is
 * read, never a draft, with the covers of each day in place, so a family sees
 * who really takes the class. It says nothing about holidays: those are the
 * calendar's, in the attendance read.
 */
export class PortalTimetableService {
  async days(ownedStudentIds: readonly string[], input: { studentId: string }): Promise<PortalTimetable> {
    const child = await resolvePortalChild(ownedStudentIds, input.studentId);
    const today = todayInIst();
    const none: PortalTimetable = { from: today, days: [], teachers: [] };
    const enrolled = (ENROLLED_STATUSES as readonly string[]).includes(child.enrollmentStatus);
    if (!child.sectionId || !enrolled) return none;

    const section = child.sectionId;
    const b = { organizationId: child.organizationId, schoolId: child.schoolId };
    const last = [addDays(today, DAYS_AHEAD), child.year.endDate].sort()[0]!;
    const [running, later, covers] = await Promise.all([
      runningOn(db, b, child.academicYearId, today),
      upcomingAfter(db, b, child.academicYearId, today),
      db
        .select({ date: C.date, ownerId: C.ownerId, period: C.period, awayId: C.awayStaffId, staffId: C.staffId })
        .from(C)
        .where(
          and(
            eq(C.organizationId, b.organizationId),
            eq(C.schoolId, b.schoolId),
            eq(C.academicYearId, child.academicYearId),
            gte(C.date, today),
            lte(C.date, last),
          ),
        ),
    ]);
    // Oldest start first; a later one that starts the same day was published later and wins.
    const versions = [...(running ? [running] : []), ...later.filter((v) => v.effectiveFrom! <= last)];
    if (versions.length === 0) return none;
    const lessons = await Promise.all(
      versions.map((v) => {
        const groups = v.setup.groups.filter((g) => g.sectionIds.includes(section)).map((g) => g.id);
        return lessonsOf(db, b, v, ownedBy([section, ...groups]));
      }),
    );

    type Row = PortalTimetable["days"][number]["rows"][number];
    const plan = [];
    for (let date = today; date <= last; date = addDays(date, 1)) {
      const at = versions.filter((v) => v === running || v.effectiveFrom! <= date).length - 1;
      const version = versions[at];
      if (!version) continue;
      const { setup } = version;
      const weekday = weekdayOf(date);
      const bells = timedRows(dayOf(setup, groupOn(setup, section, date)?.id ?? section, weekday));
      const owners = ownersOn(setup, [section], date);
      const placed = placeLessons(
        setup,
        applyCovers(
          lessons[at]!.filter((l) => l.weekday === weekday && owners.includes(l.ownerId)),
          covers.filter((c) => c.date === date),
          weekday,
        ),
        [section],
        date,
      );
      const first = bells[0];
      if (!first || placed.length === 0) continue;
      plan.push({ date, bells, placed, starts: first.a, ends: bells.at(-1)!.b });
    }

    const staffIds = [...new Set(plan.flatMap((d) => d.placed.flatMap(teachersOf)))];
    const subjectIds = [...new Set(plan.flatMap((d) => d.placed.flatMap((l) => (l.subjectId ? [l.subjectId] : []))))];
    const [people, subjectRows] = await Promise.all([
      staffIds.length
        ? db
            .select({ id: staff.id, firstName: staff.firstName, lastName: staff.lastName, photoId: staffPhotos.objectId })
            .from(staff)
            .leftJoin(staffPhotos, eq(staffPhotos.staffId, staff.id))
            .where(and(eq(staff.organizationId, b.organizationId), inArray(staff.id, staffIds)))
        : [],
      subjectIds.length
        ? db
            .select({ id: subjects.id, name: subjects.name })
            .from(subjects)
            .where(and(eq(subjects.organizationId, b.organizationId), inArray(subjects.id, subjectIds)))
        : [],
    ]);
    const photos = await storageService.imageRefs(b.organizationId, people.map((p) => p.photoId));
    const seat = new Map(people.map((p, i) => [p.id, i]));
    const subject = new Map(subjectRows.map((s) => [s.id, s.name]));

    return {
      from: today,
      teachers: people.map((p) => ({
        name: `${p.firstName} ${p.lastName ?? ""}`.trim(),
        photo: p.photoId ? (photos.get(p.photoId) ?? null) : null,
      })),
      days: plan.map(({ date, bells, placed, starts, ends }) => ({
        date,
        starts,
        ends,
        rows: bells.flatMap((bell): Row[] => {
          if (bell.k === "B") return [{ kind: "break", name: bell.name, starts: bell.a, ends: bell.b }];
          const lesson = placed.find((l) => l.period === bell.period);
          if (!lesson) return [];
          return [
            {
              kind: "lesson",
              name: (lesson.subjectId ? subject.get(lesson.subjectId) : lesson.label) ?? "",
              isSubject: lesson.subjectId !== null,
              starts: bell.a,
              ends: bell.b,
              teachers: teachersOf(lesson).flatMap((id) => seat.get(id) ?? []),
            },
          ];
        }),
      })),
    };
  }
}

export const portalTimetableService = new PortalTimetableService();
