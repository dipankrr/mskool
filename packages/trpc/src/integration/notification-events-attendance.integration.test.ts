import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * MORE ATTENDANCE HOOKS against real Postgres:
 *
 *   - late: today's late day makes one event (marked twice, still one) and
 *     reaches a child with a family login; a past date says nothing; a late
 *     fixed to present before the fan-out reaches no inbox;
 *   - holiday: a future holiday makes one event for the save and reaches
 *     every enrolled child someone can read about; a past one says nothing;
 *     several dates in one save are one event; a day that was already a
 *     holiday is not news again.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run; nothing is
 * deleted.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  notificationEvents,
  notifications,
  sections,
  studentEnrollments,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { academicService, attendanceService, notificationService, organizationService, todayInIst } from "@repo/services";
import { and, eq } from "drizzle-orm";

const RUN = `nea-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const shift = (n: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const YESTERDAY = shift(-1);

const w = {} as {
  scope: DataScope;
  yearId: string;
  sectionId: string;
  teacherId: string;
  asha: string;
  ravi: string;
  mira: string;
};

const eventsOf = (kind: string, where: { studentId?: string; dedupeKey?: string } = {}) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
        where.studentId ? eq(notificationEvents.studentId, where.studentId) : undefined,
        where.dedupeKey ? eq(notificationEvents.dedupeKey, where.dedupeKey) : undefined,
      ),
    );

const inboxOf = (kind: string, studentId: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.studentId, studentId), eq(notifications.kind, kind)));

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

const holidayKey = (dates: string[]) => `attendance.holiday:${w.scope.schoolId}:${dates.join(",")}`;

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NA1", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  // A session around today, so today can be marked and the coming weeks sit inside it.
  const start = `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(TODAY.slice(0, 4)) + 1}-03-31`;
  const [year] = await db
    .insert(academicYears)
    .values({ ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" })
    .returning();
  w.yearId = year!.id;
  await academicService.setCurrentAcademicYear(w.scope, year!.id);
  await db.insert(academicCalendar).values(
    [TODAY, YESTERDAY].map((date) => ({ ...t, academicYearId: year!.id, date, dayType: "working" as const })),
  );

  const classId = (await academicService.createClass(w.scope, { name: "NA 6", numericOrder: 6 })).id;
  await academicService.createSection(w.scope, {
    academicYearId: year!.id,
    classId,
    name: "A",
  } as Parameters<typeof academicService.createSection>[1]);
  const [section] = await db.select({ id: sections.id }).from(sections).where(eq(sections.classId, classId));
  w.sectionId = section!.id;

  const person = async (role: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: `${role}-${RUN}`, name: role, email: `${role}-${RUN}@notify.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    return u!.id;
  };
  w.teacherId = await person("teacher");
  const familyId = await person("family");

  const kids = await db
    .insert(students)
    .values(
      ["Asha", "Ravi", "Mira"].map((firstName) => ({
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
  w.mira = kids.find((k) => k.firstName === "Mira")!.id;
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
  // Asha and Ravi have a family login; Mira has none, so the fan-out skips her.
  await db.insert(studentPortalAccess).values([w.asha, w.ravi].map((studentId) => ({ userId: familyId, studentId, isActive: true })));
});

describe("late hook", () => {
  it("late today makes one pending event, even when marked twice, and reaches the family", async () => {
    const before = Date.now();
    await mark(TODAY, [{ studentId: w.asha, status: "late" }]);
    await mark(TODAY, [{ studentId: w.asha, status: "late" }]);
    const rows = await eventsOf("attendance.late", { studentId: w.asha });
    expect(rows).toHaveLength(1);
    const ev = rows[0]!;
    expect(ev.status).toBe("pending");
    expect(ev.dedupeKey).toBe(`attendance.late:${w.asha}:${TODAY}`);
    expect(ev.params).toEqual({ date: TODAY });
    const wait = ev.sendAfter.getTime() - before;
    expect(wait).toBeGreaterThanOrEqual(15 * 60_000 - 1000);
    expect(wait).toBeLessThan(16 * 60_000);

    expect(await fanOut(ev.id)).toBe(1);
    const inbox = await inboxOf("attendance.late", w.asha);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.title).toBe("Asha came late today");
  });

  it("late for a past date makes no event", async () => {
    await mark(YESTERDAY, [{ studentId: w.ravi, status: "late" }]);
    expect(await eventsOf("attendance.late", { dedupeKey: `attendance.late:${w.ravi}:${YESTERDAY}` })).toHaveLength(0);
  });

  it("late fixed to present before the fan-out: the fan-out writes nothing", async () => {
    await mark(TODAY, [{ studentId: w.ravi, status: "late" }]);
    const [ev] = await eventsOf("attendance.late", { studentId: w.ravi });
    expect(ev?.dedupeKey).toBe(`attendance.late:${w.ravi}:${TODAY}`);
    await mark(TODAY, [{ studentId: w.ravi, status: "present" }]);
    expect(await fanOut(ev!.id)).toBe(0);
    expect(await inboxOf("attendance.late", w.ravi)).toHaveLength(0);
  });
});

describe("holiday hook", () => {
  it("a future holiday makes one event and reaches every enrolled child with a family login", async () => {
    const day = shift(10);
    await attendanceService.upsertCalendarDay(
      w.scope,
      { academicYearId: w.yearId, date: day, dayType: "holiday", reason: "Founders' Day" },
      w.teacherId,
    );
    // Saved again (already a holiday): not news.
    await attendanceService.upsertCalendarDay(
      w.scope,
      { academicYearId: w.yearId, date: day, dayType: "holiday" },
      w.teacherId,
    );
    const rows = await eventsOf("attendance.holiday", { dedupeKey: holidayKey([day]) });
    expect(rows).toHaveLength(1);
    const ev = rows[0]!;
    expect(ev.studentId).toBeNull();
    expect(ev.params).toEqual({ dates: [day], reason: "Founders' Day", academicYearId: w.yearId });
    expect((await eventsOf("attendance.holiday")).filter((e) => (e.params.dates as string[]).includes(day))).toHaveLength(1);

    expect(await fanOut(ev.id)).toBe(2);
    expect(await inboxOf("attendance.holiday", w.asha)).toHaveLength(1);
    expect(await inboxOf("attendance.holiday", w.ravi)).toHaveLength(1);
    expect(await inboxOf("attendance.holiday", w.mira)).toHaveLength(0);
    const [row] = await inboxOf("attendance.holiday", w.asha);
    expect(row!.body).toBe("Founders' Day.");
  });

  it("a past holiday makes no event", async () => {
    const day = shift(-5);
    await attendanceService.upsertCalendarDay(
      w.scope,
      { academicYearId: w.yearId, date: day, dayType: "holiday", reason: "Rain day" },
      w.teacherId,
    );
    await attendanceService.setCalendarDays(
      w.scope,
      { academicYearId: w.yearId, dates: [shift(-6), shift(-7)], dayType: "holiday", reason: "Rain days" },
      w.teacherId,
    );
    const all = await eventsOf("attendance.holiday");
    const past = new Set([day, shift(-6), shift(-7)]);
    expect(all.filter((e) => (e.params.dates as string[]).some((d) => past.has(d)))).toHaveLength(0);
  });

  it("three future dates in one save make one event", async () => {
    const days = [shift(22), shift(20), shift(21)];
    await attendanceService.setCalendarDays(
      w.scope,
      { academicYearId: w.yearId, dates: days, dayType: "holiday", reason: "Puja break" },
      w.teacherId,
    );
    const sorted = [...days].sort();
    const rows = await eventsOf("attendance.holiday", { dedupeKey: holidayKey(sorted) });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params).toEqual({ dates: sorted, reason: "Puja break", academicYearId: w.yearId });
    expect((await eventsOf("attendance.holiday")).filter((e) => (e.params.dates as string[]).includes(days[0]!))).toHaveLength(1);
  });
});
