import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * NOTIFICATION HOOKS, second batch, against real Postgres: each save writes
 * its event in its own transaction, with the right key, and only when it
 * should; the fan-out of that one event reaches the right inbox.
 *
 *   - exams: draft → scheduled tells the families of children sitting a
 *     paper, once (a draft round trip does not tell them again);
 *   - check-in: a waiting tap reaches whoever may mark staff attendance;
 *     approve and refuse reach the person who tapped;
 *   - teaching: a new class or subject reaches the teacher, not when they
 *     gave it to themselves; the successor in a swap too;
 *   - leave: a new leave reaches the person, an edit does not;
 *   - payroll: a finalised month and a payment reach each person with a
 *     login, and never carry an amount.
 *
 * The fan-out is called on this suite's own events only (never `tick()`:
 * other suites' rows share the database). Its own org per run; nothing is
 * deleted.
 */
vi.setConfig({ testTimeout: 180_000 });

import { DEFAULT_ROLE_PERMISSIONS, ROLE_TYPES, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  examComponents,
  examSubjectSchedules,
  exams,
  notificationEvents,
  notifications,
  orgRolePermissions,
  roleAssignments,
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
import {
  academicService,
  assignmentService,
  examConfigService,
  notificationService,
  organizationService,
  payrollBooksService,
  payrollMoneyService,
  payrollRunService,
  payrollService,
  staffAttendanceService,
  staffCalendarService,
  staffCheckInService,
  staffLeaveService,
  todayInIst,
  type PayActor,
} from "@repo/services";
import { and, eq } from "drizzle-orm";

const RUN = `ns-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const shift = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const PREV = (() => {
  const d = new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
})();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PREV_LABEL = `${MONTHS[Number(PREV.slice(5)) - 1]} ${PREV.slice(0, 4)}`;
const datesOf = (m: string) =>
  Array.from({ length: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate() }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`);
const SIX = [false, true, true, true, true, true, true];
const gate = { lat: 22.5726, lng: 88.3639 };

const w = {} as {
  scope: DataScope;
  payScope: DataScope;
  yearId: string;
  classId: string;
  sectionId: string;
  subjectId: string;
  termId: string;
  office: string;
  family: string;
  asha: string;
  login: Record<string, string>;
  staffId: Record<string, string>;
};

const eventsOf = (kind: string, where: { sourceId?: string; dedupeKey?: string; recipientUserId?: string } = {}) =>
  db
    .select()
    .from(notificationEvents)
    .where(
      and(
        eq(notificationEvents.organizationId, w.scope.organizationId),
        eq(notificationEvents.kind, kind),
        where.sourceId ? eq(notificationEvents.sourceId, where.sourceId) : undefined,
        where.dedupeKey ? eq(notificationEvents.dedupeKey, where.dedupeKey) : undefined,
        where.recipientUserId ? eq(notificationEvents.recipientUserId, where.recipientUserId) : undefined,
      ),
    );

const inboxOf = (userId: string, kind: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.organizationId, w.scope.organizationId), eq(notifications.userId, userId), eq(notifications.kind, kind)));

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

let phoneN = 0;
const addStaff = async (scope: DataScope, name: string, userId: string | null) => {
  const [row] = await db
    .insert(staff)
    .values({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId!,
      employeeCode: `${RUN}-${name}`,
      firstName: name,
      lastName: "Staff",
      phone: `9${String(Date.now() + phoneN++).slice(-9)}`,
      dateOfJoining: "2022-04-01",
      teachesClasses: true,
      userId,
    })
    .returning();
  w.staffId[name] = row!.id;
  if (userId) w.login[name] = userId;
  return row!.id;
};

beforeAll(async () => {
  w.login = {};
  w.staffId = {};
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  await db
    .insert(orgRolePermissions)
    .values(ROLE_TYPES.flatMap((roleType) => DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({ organizationId: org.id, roleType, permission }))))
    .onConflictDoNothing();
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "NS1", board: "cbse" });
  const paySchool = await organizationService.createSchool(org.id, { name: `${RUN} pay`, legalName: `${RUN} pay`, code: "NS2", board: "cbse" });
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null };
  w.payScope = { organizationId: org.id, schoolId: paySchool.id, classId: null, sectionId: null };
  const t = { organizationId: org.id, schoolId: school.id };

  const start = `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(TODAY.slice(0, 4)) + 1}-03-31`;
  const [year] = await db
    .insert(academicYears)
    .values({ ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" })
    .returning();
  w.yearId = year!.id;
  await academicService.setCurrentAcademicYear(w.scope, year!.id);

  w.classId = (await academicService.createClass(w.scope, { name: "NS 8", numericOrder: 8 })).id;
  await academicService.createSection(w.scope, {
    academicYearId: year!.id,
    classId: w.classId,
    name: "A",
  } as Parameters<typeof academicService.createSection>[1]);
  const [section] = await db.select({ id: sections.id }).from(sections).where(eq(sections.classId, w.classId));
  w.sectionId = section!.id;

  const [type] = await db.insert(subjectTypes).values({ ...t, name: "Main" }).returning();
  const [subject] = await db.insert(subjects).values({ ...t, name: `Science ${RUN}` }).returning();
  w.subjectId = subject!.id;
  await db.insert(classSubjectMappings).values({ ...t, academicYearId: year!.id, classId: w.classId, subjectId: subject!.id, subjectTypeId: type!.id });
  const [term] = await db
    .insert(terms)
    .values({ ...t, academicYearId: year!.id, name: "Term 1", sequenceNumber: 1, startDate: start, endDate: end })
    .returning();
  w.termId = term!.id;

  // The office: may mark staff attendance across the org, and is on the staff list (only staff are told).
  w.office = await person("office");
  await addStaff(w.scope, "Office", w.office);
  await db.insert(roleAssignments).values({ userId: w.office, organizationId: org.id, roleType: "principal", scopeType: "org", scopeId: org.id });

  // A child in the class, with a family login.
  w.family = await person("family");
  const [kid] = await db
    .insert(students)
    .values({ ...t, admissionNumber: `${RUN}-Asha`, firstName: "Asha", lastName: "Staffnote", dateOfBirth: "2014-01-01", gender: "other" as const })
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

  for (const name of ["Ritika", "Imran", "Neha"]) await addStaff(w.scope, name, await person(name.toLowerCase()));
  await addStaff(w.scope, "Nologin", null);
}, 180_000);

describe("exam scheduled", () => {
  it("draft → scheduled emits once and reaches the family of a child sitting a paper", async () => {
    const t = { organizationId: w.scope.organizationId, schoolId: w.scope.schoolId! };
    const [exam] = await db
      .insert(exams)
      .values({ ...t, academicYearId: w.yearId, termId: w.termId, name: "Half Yearly", status: "draft", createdBy: w.office })
      .returning();
    const [paper] = await db
      .insert(examSubjectSchedules)
      .values({ ...t, examId: exam!.id, classId: w.classId, subjectId: w.subjectId, examDate: shift(TODAY, 10), startTime: "09:00:00", durationMinutes: 60, passMarks: "33.00" })
      .returning();
    await db
      .insert(examComponents)
      .values({ ...t, scheduleId: paper!.id, name: "Written", maxMarks: "100.00", passMarks: "33.00", weightagePercentage: "100.00" });

    await examConfigService.transition(w.scope, { id: exam!.id, target: "scheduled" } as Parameters<typeof examConfigService.transition>[1]);
    const rows = await eventsOf("exams.scheduled", { sourceId: exam!.id });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupeKey).toBe(`exams.scheduled:${exam!.id}`);
    expect(rows[0]!.params).toEqual({ label: "Half Yearly", academicYearId: w.yearId });

    // Back to draft and scheduled again: still one.
    await examConfigService.transition(w.scope, { id: exam!.id, target: "draft" } as Parameters<typeof examConfigService.transition>[1]);
    await examConfigService.transition(w.scope, { id: exam!.id, target: "scheduled" } as Parameters<typeof examConfigService.transition>[1]);
    expect(await eventsOf("exams.scheduled", { sourceId: exam!.id })).toHaveLength(1);

    expect(await fanOut(rows[0]!.id)).toBe(1);
    const [row] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.studentId, w.asha), eq(notifications.kind, "exams.scheduled")));
    expect(row?.title).toBe("Asha's Half Yearly date sheet is out");
    expect(row?.link).toBe(`/family/exam/${exam!.id}`);
  });
});

describe("staff check-in", () => {
  beforeAll(async () => {
    await staffCalendarService.start(w.scope, w.office, { startsOn: shift(TODAY, -3), weeks: { teaching: SIX, office: SIX } });
    // The office checks every tap first, so each one waits.
    await staffCheckInService.updateSettings(w.scope, { way: "office", place: gate, startsAt: { teaching: "09:00", office: "08:00" } });
  }, 180_000);

  const tap = (who: string) =>
    staffCheckInService.checkIn(w.login[who]!, {
      organizationId: w.scope.organizationId,
      tapId: randomUUID(),
      place: gate,
      accuracy: 12,
      fakeLocation: false,
      phoneId: `phone-${who}-${RUN}`,
      phoneName: "Redmi 9",
      evenIfFar: true,
    });

  it("a waiting tap reaches whoever may mark staff attendance, and not the person who tapped", async () => {
    const { checkIn } = await tap("Ritika");
    expect(checkIn!.state).toBe("waiting");
    const [ev] = await eventsOf("staff.checkin_waiting", { sourceId: checkIn!.id });
    expect(ev?.dedupeKey).toBe(`staff.checkin_waiting:${checkIn!.id}`);
    expect(ev?.params).toEqual({ date: TODAY, staffName: "Ritika Staff", tapperUserId: w.login.Ritika });
    expect(await fanOut(ev!.id)).toBe(1);
    const [row] = await inboxOf(w.office, "staff.checkin_waiting");
    expect(row?.title).toBe("A check-in is waiting for you");
    expect(row?.body).toBe("Ritika Staff checked in. Approve or refuse it.");
    expect(await inboxOf(w.login.Ritika!, "staff.checkin_waiting")).toHaveLength(0);
  });

  it("approve reaches the person who tapped", async () => {
    const { checkIn } = await tap("Imran");
    await staffCheckInService.approve(w.scope, w.office, { ids: [checkIn!.id] });
    const [ev] = await eventsOf("staff.checkin_result", { sourceId: checkIn!.id });
    expect(ev?.recipientUserId).toBe(w.login.Imran);
    expect(ev?.dedupeKey).toBe(`staff.checkin_result:${checkIn!.id}:approved`);
    expect(ev?.params).toEqual({ result: "approved", date: TODAY });
    expect(await fanOut(ev!.id)).toBe(1);
    const [row] = await inboxOf(w.login.Imran!, "staff.checkin_result");
    expect(row?.title).toBe("Your check-in was approved");
  });

  it("refuse reaches the person who tapped", async () => {
    const { checkIn } = await tap("Neha");
    await staffCheckInService.refuse(w.scope, w.office, { id: checkIn!.id, reason: "Use your own phone" });
    const [ev] = await eventsOf("staff.checkin_result", { sourceId: checkIn!.id });
    expect(ev?.recipientUserId).toBe(w.login.Neha);
    expect(ev?.params).toEqual({ result: "refused", date: TODAY });
    expect(await fanOut(ev!.id)).toBe(1);
    const [row] = await inboxOf(w.login.Neha!, "staff.checkin_result");
    expect(row?.title).toBe("Your check-in was refused");
  });
});

describe("staff leave", () => {
  it("a new leave reaches the person; an edit does not; no login, no event", async () => {
    let day = shift(TODAY, 3);
    while (new Date(`${day}T00:00:00Z`).getUTCDay() === 0) day = shift(day, 1);
    const casual = (await staffLeaveService.page(w.scope, w.office, {})).types.find((x) => x.name === "Casual")!.id;
    await staffLeaveService.save(w.scope, w.office, { staffId: w.staffId.Ritika!, typeId: casual, from: day, to: day, half: null });
    const rows = await eventsOf("staff.leave_recorded", { recipientUserId: w.login.Ritika });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params).toEqual({ from: day, to: day });
    expect(rows[0]!.dedupeKey).toBe(`staff.leave:${rows[0]!.sourceId}`);
    expect(await fanOut(rows[0]!.id)).toBe(1);
    expect((await inboxOf(w.login.Ritika!, "staff.leave_recorded"))[0]?.title).toBe("Leave recorded for you");

    // Edited: a new row replaces it, and nobody is told again.
    await staffLeaveService.save(w.scope, w.office, { staffId: w.staffId.Ritika!, typeId: casual, from: day, to: day, half: null, leaveId: rows[0]!.sourceId!, note: "Changed" });
    expect(await eventsOf("staff.leave_recorded", { recipientUserId: w.login.Ritika })).toHaveLength(1);

    const before = (await eventsOf("staff.leave_recorded")).length;
    await staffLeaveService.save(w.scope, w.office, { staffId: w.staffId.Nologin!, typeId: casual, from: day, to: day, half: null });
    expect(await eventsOf("staff.leave_recorded")).toHaveLength(before);
  });
});

describe("teaching", () => {
  it("a new subject reaches the teacher; giving it to yourself does not; a swap tells the successor", async () => {
    const give = (who: string, actor: string) =>
      assignmentService.createSectionTeacherAssignment(
        w.scope,
        { sectionId: w.sectionId, academicYearId: w.yearId, staffId: w.staffId[who]!, role: "subject_teacher", subjectId: w.subjectId } as Parameters<
          typeof assignmentService.createSectionTeacherAssignment
        >[1],
        actor,
      );
    const row = await give("Imran", w.office);
    const [ev] = await eventsOf("staff.teaching", { sourceId: row.id });
    expect(ev?.recipientUserId).toBe(w.login.Imran);
    expect(ev?.dedupeKey).toBe(`staff.teaching:${row.id}`);
    expect(ev?.params).toEqual({ role: "subject_teacher", section: "NS 8 A", subject: `Science ${RUN}` });
    expect(await fanOut(ev!.id)).toBe(1);
    expect((await inboxOf(w.login.Imran!, "staff.teaching"))[0]?.title).toBe(`You now teach Science ${RUN} in NS 8 A`);

    // Neha takes over: her row is told.
    const swap = await assignmentService.endAssignment(
      w.scope,
      row.id,
      { sectionId: w.sectionId, academicYearId: w.yearId, staffId: w.staffId.Neha!, role: "subject_teacher", subjectId: w.subjectId },
      w.office,
    );
    const neha = await eventsOf("staff.teaching", { recipientUserId: w.login.Neha });
    expect(neha).toHaveLength(1);
    expect(swap).toBeTruthy();

    // Ritika gives herself a seat: no event.
    const own = await give("Ritika", w.login.Ritika!);
    expect(await eventsOf("staff.teaching", { sourceId: own.id })).toHaveLength(0);
  });
});

describe("payroll", () => {
  let admin: PayActor;

  beforeAll(async () => {
    admin = { userId: w.office, isOrgAdmin: true };
    await addStaff(w.payScope, "Payee", await person("payee"));
    await addStaff(w.payScope, "Cashonly", null);
    await staffCalendarService.start(w.payScope, w.office, { startsOn: `${PREV}-01`, weeks: { teaching: SIX, office: SIX } });
    const NONE = { pf: "0", esi: "0", professionalTax: "0", tds: "0", advanceOwed: "0", salaryOwed: "0" };
    await payrollService.start(w.payScope, admin, {
      firstMonth: PREV,
      dueDay: 1,
      way: "full",
      people: ["Payee", "Cashonly"].map((n) => ({ ...NONE, staffId: w.staffId[n]!, payKind: "monthly" as const, amount: "20000" })),
    } as Parameters<typeof payrollService.start>[2]);
    await staffAttendanceService.fillDays(w.payScope, w.office, datesOf(PREV));
  }, 180_000);

  it("finalising tells each person with a login once; a payment tells them, no amounts", async () => {
    const page = await payrollBooksService.month(w.payScope, w.office, { month: PREV });
    const d = page.draft!;
    expect(d.toFix).toBe(0);
    await payrollRunService.finalise(w.payScope, admin, { month: PREV, people: d.ready, net: d.net });

    const slips = await eventsOf("staff.slip_ready", { dedupeKey: `staff.slip_ready:${w.staffId.Payee}:${PREV}` });
    expect(slips).toHaveLength(1);
    expect(slips[0]!.recipientUserId).toBe(w.login.Payee);
    expect(slips[0]!.params).toEqual({ month: PREV, monthLabel: PREV_LABEL });
    expect(await eventsOf("staff.slip_ready", { dedupeKey: `staff.slip_ready:${w.staffId.Cashonly}:${PREV}` })).toHaveLength(0);
    expect(await fanOut(slips[0]!.id)).toBe(1);
    expect((await inboxOf(w.login.Payee!, "staff.slip_ready"))[0]?.title).toBe(`Your salary slip for ${PREV_LABEL} is ready`);

    const slip = (await payrollBooksService.month(w.payScope, w.office, { month: PREV })).slips.find((s) => s.staffId === w.staffId.Payee)!;
    await payrollMoneyService.record(w.payScope, admin, { batchId: randomUUID(), paidOn: TODAY, mode: "cash", targets: [{ kind: "month", id: slip.id, amount: slip.left }] });
    const [paid] = await eventsOf("staff.salary_paid", { recipientUserId: w.login.Payee });
    expect(paid?.params).toEqual({ monthLabel: PREV_LABEL });
    expect(paid?.dedupeKey).toBe(`staff.salary_paid:${paid!.sourceId}`);
    expect(await fanOut(paid!.id)).toBe(1);
    const [row] = await inboxOf(w.login.Payee!, "staff.salary_paid");
    expect(row?.title).toBe(`Salary paid for ${PREV_LABEL}`);
    expect(`${row?.title} ${row?.body}`).not.toMatch(/20,?000|₹|Rs/);
  });
});
