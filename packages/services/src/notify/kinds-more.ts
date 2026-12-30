import { db } from "@repo/db";
import {
  academicCalendar,
  attendanceMarkers,
  dailyAttendanceStatus,
  examSubjectSchedules,
  orgRolePermissions,
  roleAssignments,
  staff,
  studentAssignments,
  studentEnrollments,
  timetableCovers,
} from "@repo/db/schema";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { EventRow, KindDef, Target } from "./kinds";
import type { RenderInput } from "./text";
import { HOMEWORK_GAP } from "./gaps";
import { istDate } from "./time";

/**
 * The second batch of kinds (2026-12-21): the rest of the automatic events
 * and the timed reminders the minute tick sends. Same rules as kinds.ts:
 * push text never carries marks or amounts.
 */

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const MIN = 60_000;
const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v ? v : fallback);

const CHILD = { child: "The child's first name" };
const HOMEWORK_MANY = {
  count: "How many",
  homework: "The first homework's title",
  list: "The titles, up to three and “and N more”",
};
const sampleOne = (params: Record<string, unknown> = {}): RenderInput => ({ name: "Aditi", count: 1, labels: ["Maths worksheet"], params });
const sampleMany: RenderInput = { name: "Aditi", count: 4, labels: ["Maths worksheet", "English essay", "Science diagram", "Map work"], params: {} };
const staffSample = (params: Record<string, unknown> = {}): RenderInput => ({ name: "", count: 1, labels: [], params });

type Entry = { studentId: string; saId?: string; label?: string };

/** From a reminder's moment to the due time, in minutes. */
function minutesLeft(params: Record<string, unknown>): number {
  const ms = new Date(str(params.dueAt)).getTime() - new Date(str(params.moment)).getTime();
  return Number.isFinite(ms) ? ms / MIN : 24 * 60;
}

type Line = { sourceId: string; label: string; link: string; waiting?: number };
/** `params.lines` as one staff member's items: a teacher's homework. */
const lineTargets = (ev: EventRow): Target[] =>
  ev.recipientUserId
    ? ((ev.params.lines as Line[] | undefined) ?? []).map((l) => ({
        userId: ev.recipientUserId!,
        item: { sourceId: l.sourceId, label: l.label },
        link: l.link,
      }))
    : [];
const num = (v: unknown) => (typeof v === "number" ? v : 0);

/** `params.entries` as family targets, each adding its own item to a grouped row. */
function entryTargets(ev: EventRow, linkOf: (e: Entry) => string | null, fallbackLabel: string): Target[] {
  const entries = (ev.params.entries as Entry[] | undefined) ?? [];
  return entries.map((e) => ({
    studentId: e.studentId,
    item: { sourceId: e.saId ?? `${ev.id}:${e.studentId}`, label: e.label ?? str(ev.params.label, fallbackLabel) },
    link: linkOf(e),
  }));
}

/** Every child studying in the school in that session. */
async function schoolChildren(ex: Executor, schoolId: string | null, academicYearId: string): Promise<Target[]> {
  if (!schoolId || !academicYearId) return [];
  const rows = await ex
    .selectDistinct({ studentId: studentEnrollments.studentId })
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.schoolId, schoolId),
        eq(studentEnrollments.academicYearId, academicYearId),
        inArray(studentEnrollments.enrollmentStatus, ["admitted", "studying"]),
      ),
    );
  return rows.map((r) => ({ studentId: r.studentId }));
}

/**
 * Children who sit at least one paper of the exam: the family date sheet's
 * own rule (a class-wide paper reaches every section, a section paper only
 * that section).
 */
async function examChildren(ex: Executor, examId: string, academicYearId: string): Promise<Target[]> {
  const papers = await ex
    .selectDistinct({ classId: examSubjectSchedules.classId, sectionId: examSubjectSchedules.sectionId })
    .from(examSubjectSchedules)
    .where(and(eq(examSubjectSchedules.examId, examId), eq(examSubjectSchedules.isTermGrade, false)));
  if (papers.length === 0) return [];
  const wholeClass = papers.filter((p) => !p.sectionId).map((p) => p.classId);
  const sectionIds = papers.filter((p) => p.sectionId).map((p) => p.sectionId!);
  const rows = await ex
    .selectDistinct({ studentId: studentEnrollments.studentId })
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.academicYearId, academicYearId),
        inArray(studentEnrollments.enrollmentStatus, ["admitted", "studying"]),
        or(
          wholeClass.length ? inArray(studentEnrollments.classId, wholeClass) : undefined,
          sectionIds.length ? inArray(studentEnrollments.sectionId, sectionIds) : undefined,
        ),
      ),
    );
  return rows.map((r) => ({ studentId: r.studentId }));
}

/**
 * Logins holding a permission at this school: an active role assignment at
 * the org or at the school, whose role the org gives that permission.
 */
export async function permissionHolders(
  ex: Executor,
  organizationId: string,
  schoolId: string | null,
  permission: string,
): Promise<string[]> {
  const rows = await ex
    .selectDistinct({ userId: roleAssignments.userId })
    .from(roleAssignments)
    .innerJoin(
      orgRolePermissions,
      and(
        eq(orgRolePermissions.organizationId, roleAssignments.organizationId),
        eq(orgRolePermissions.roleType, roleAssignments.roleType),
        eq(orgRolePermissions.permission, permission),
      ),
    )
    .innerJoin(
      staff,
      and(
        eq(staff.userId, roleAssignments.userId),
        eq(staff.organizationId, organizationId),
        inArray(staff.status, ["active", "on_leave"]),
      ),
    )
    .where(
      and(
        eq(roleAssignments.organizationId, organizationId),
        isNull(roleAssignments.revokedAt),
        or(isNull(roleAssignments.expiresAt), gt(roleAssignments.expiresAt, sql`now()`)),
        or(
          eq(roleAssignments.scopeType, "org"),
          schoolId ? and(eq(roleAssignments.scopeType, "school"), eq(roleAssignments.scopeId, schoolId)) : undefined,
        ),
      ),
    );
  return rows.map((r) => r.userId);
}

/** "Thu 24 Dec", or "Thu 24 Dec to Mon 28 Dec". */
const markerDays = (params: Record<string, unknown>, f: { day: (iso: string) => string }) =>
  str(params.to) && str(params.to) !== str(params.from) ? `${f.day(str(params.from))} – ${f.day(str(params.to))}` : f.day(str(params.from));

const coverLabel = (p: Record<string, unknown>) => `P${String(p.period ?? "")} ${str(p.section, "a class")}`;
const coverWords = (p: Record<string, unknown>, f: { day: (iso: string) => string; num: (n: number) => string }) => ({
  period: f.num(Number(p.period ?? 0)),
  section: str(p.section, "a class"),
  subject: str(p.what, "A period"),
  teacher: str(p.teacher, "a teacher"),
  day: f.day(str(p.date)),
});

/** The class itself, once its first day is here; before that, just Attendance. */
const markerLink = (ev: EventRow) => (str(ev.params.sectionId) ? `/attendance?sectionId=${str(ev.params.sectionId)}` : "/attendance");

const userTarget = (ev: EventRow): Target[] => (ev.recipientUserId ? [{ userId: ev.recipientUserId }] : []);

export const MORE_KINDS = {
  // ---- Family: automatic -------------------------------------------------

  "attendance.late": {
    category: "attendance",
    audience: "family",
    delayMs: 15 * MIN,
    stillValid: async (ex, ev, targets) => {
      const date = str(ev.params.date);
      if (!date || !ev.studentId) return [];
      const [row] = await ex
        .select({ status: dailyAttendanceStatus.status })
        .from(dailyAttendanceStatus)
        .where(and(eq(dailyAttendanceStatus.studentId, ev.studentId), eq(dailyAttendanceStatus.date, date)));
      return row?.status === "late" ? targets : [];
    },
    text: {
      name: "Came late",
      about: "To the family, 15 minutes after a child is marked late (not if the mark is fixed first).",
      fills: { ...CHILD, date: "The day" },
      cases: { one: { when: "Always", title: "{child} came late today", body: "Marked late on {date}." } },
      values: ({ name, params }, f) => ({ child: name, date: f.day(str(params.date)) }),
      sample: sampleOne({ date: "2026-12-21" }),
    },
    link: () => "/family/attendance",
  },

  "attendance.holiday": {
    category: "school",
    audience: "family",
    // The office may add a few days in a row; give them a moment.
    delayMs: 5 * MIN,
    targets: (ex, ev) => schoolChildren(ex, ev.schoolId, str(ev.params.academicYearId)),
    // Turned back to a working day inside the wait: nobody is told.
    stillValid: async (ex, ev, targets) => {
      const dates = (ev.params.dates as string[] | undefined) ?? [];
      if (!ev.schoolId || dates.length === 0) return [];
      const [still] = await ex
        .select({ date: academicCalendar.date })
        .from(academicCalendar)
        .where(
          and(
            eq(academicCalendar.schoolId, ev.schoolId),
            inArray(academicCalendar.date, dates),
            eq(academicCalendar.dayType, "holiday"),
          ),
        )
        .limit(1);
      return still ? targets : [];
    },
    text: {
      name: "School holiday",
      about: "To every family of the branch, 5 minutes after a future day is made a holiday.",
      fills: { date: "The day (one day)", from: "The first day", to: "The last day", reason: "The holiday's name" },
      cases: {
        one: { when: "One day", title: "School closed on {date}", body: "{reason}." },
        range: { when: "Several days", title: "School closed {from} to {to}", body: "{reason}." },
      },
      pick: ({ params }) => (((params.dates as string[] | undefined) ?? []).length > 1 ? "range" : "one"),
      values: ({ params }, f) => {
        const dates = (params.dates as string[] | undefined) ?? [];
        return {
          date: f.day(dates[0] ?? ""),
          from: f.day(dates[0] ?? ""),
          to: f.day(dates[dates.length - 1] ?? ""),
          reason: str(params.reason, "A holiday was added to the school calendar"),
        };
      },
      sample: { name: "", count: 1, labels: [], params: { dates: ["2026-12-25", "2026-12-26"], reason: "Christmas" } },
    },
    link: () => "/family/attendance",
  },

  "homework.reply": {
    category: "homework",
    audience: "family",
    delayMs: 0,
    targets: async (_ex, ev) => entryTargets(ev, (e) => (e.saId ? `/family/homework/questions?id=${e.saId}` : null), "Homework"),
    groupKey: (ev) => `homework.reply:${ev.sourceId}:${istDate(ev.createdAt)}`,
    gap: HOMEWORK_GAP,
    text: {
      name: "Teacher replied",
      about: "To the family, when the teacher answers their question on a homework.",
      fills: { ...CHILD, homework: "The homework's title" },
      cases: { one: { when: "Always", title: "The teacher replied on {child}'s homework", body: "{homework}" } },
      values: ({ name, labels }) => ({ child: name, homework: labels[0] ?? "Open to read it." }),
      sample: sampleOne(),
    },
    link: (_ev, t) => t.link ?? "/family/homework",
  },

  "fees.bounced": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Cheque bounced",
      about: "To the family, when the office marks a cheque as bounced.",
      fills: { ...CHILD },
      cases: {
        one: { when: "Always", title: "A cheque for {child}'s fees bounced", body: "The school could not collect it. Please contact the office." },
      },
      values: ({ name }) => ({ child: name }),
      sample: sampleOne(),
    },
    link: (ev) => (ev.sourceId ? `/family/payment/${ev.sourceId}` : "/family/fees"),
  },

  "fees.refunded": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Refund or reversed payment",
      about: "To the family, when the office records a refund or reverses a cleared payment.",
      fills: { ...CHILD },
      cases: {
        refund: { when: "Refund", title: "Refund made for {child}", body: "The school recorded a fee refund. Open to see it." },
        reversed: { when: "Payment reversed", title: "A payment for {child} was reversed", body: "The school took back a fee receipt. Open to see it." },
      },
      pick: ({ params }) => (params.mode === "reversed" ? "reversed" : "refund"),
      values: ({ name }) => ({ child: name }),
      sample: sampleOne(),
    },
    link: (ev) => (ev.sourceId ? `/family/payment/${ev.sourceId}` : "/family/fees"),
  },

  "fees.charge_added": {
    category: "fees",
    audience: "family",
    delayMs: 2 * MIN,
    text: {
      name: "New fee added",
      about: "To the family, 2 minutes after the office adds a one-off charge (not one paid on the spot).",
      fills: { ...CHILD, fee: "The fee's name", due_date: "When it is due" },
      cases: { one: { when: "Always", title: "New fee added for {child}", body: "{fee}, due {due_date}." } },
      values: ({ name, params }, f) => ({
        child: name,
        fee: str(params.label, "A fee"),
        due_date: str(params.dueDate) ? f.day(str(params.dueDate)) : "soon",
      }),
      sample: sampleOne({ label: "Science trip", dueDate: "2026-12-28" }),
    },
    link: () => "/family/fees",
  },

  "fees.concession": {
    category: "fees",
    audience: "family",
    delayMs: 2 * MIN,
    text: {
      name: "Fee concession",
      about: "To the family, 2 minutes after the office gives a concession or waives a fee.",
      fills: { ...CHILD },
      cases: { one: { when: "Always", title: "Fee concession for {child}", body: "The school lowered your fees. Open to see them." } },
      values: ({ name }) => ({ child: name }),
      sample: sampleOne(),
    },
    link: () => "/family/fees",
  },

  "exams.scheduled": {
    category: "results",
    audience: "family",
    delayMs: 2 * MIN,
    targets: (ex, ev) => (ev.sourceId ? examChildren(ex, ev.sourceId, str(ev.params.academicYearId)) : Promise.resolve([])),
    text: {
      name: "Exam date sheet",
      about: "To families with a paper in the exam, 2 minutes after the exam is scheduled.",
      fills: { ...CHILD, exam: "The exam's name" },
      cases: { one: { when: "Always", title: "{child}'s {exam} date sheet is out", body: "Open to see the dates and times." } },
      values: ({ name, params }) => ({ child: name, exam: str(params.label, "exam") }),
      sample: sampleOne({ label: "Half-yearly" }),
    },
    link: (ev) => (ev.sourceId ? `/family/exam/${ev.sourceId}` : "/family/exams"),
  },

  // ---- Teachers: homework's own clock ------------------------------------

  "homework.due_count": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => lineTargets(ev),
    text: {
      name: "Homework came due",
      about: "To the teacher at the due time: how many students sent their work or finished the quiz. Instead of a message for each student.",
      fills: {
        place: "The subject and classes, like Maths 6A",
        homework: "The homework's title",
        sent: "How many sent it",
        total: "How many were given it",
        count: "How many homework",
        list: "Each one with its count, up to three and “and N more”",
      },
      cases: {
        one: { when: "One homework", title: "{place}: {sent} of {total} sent", body: "{homework}" },
        many: { when: "Several at the same time", title: "{count} homework came due", body: "{list}" },
      },
      values: ({ count, labels, params }, f) => ({
        place: str(params.where, "Homework"),
        homework: str(params.homework, "Homework"),
        sent: f.num(num(params.sent)),
        total: f.num(num(params.total)),
        count: f.num(count),
        list: f.list(labels),
      }),
      sample: { name: "", count: 2, labels: ["Maths 6A: 34/40", "Maths 6B: 29/38"], params: { where: "Maths 6A", homework: "Ex 4.3", sent: 34, total: 40 } },
    },
    link: (_ev, t) => t.link ?? "/homework",
    groupLink: "/homework",
  },

  "homework.unchecked": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => lineTargets(ev),
    text: {
      name: "Homework still to check",
      about: "To the teacher at 4 pm, once, two days after homework was due with work still not checked.",
      fills: { homework: "The homework's title", left: "How many students are left", count: "How many homework", list: "The titles, up to three and “and N more”" },
      cases: {
        one: { when: "One homework", title: "{homework} still needs checking", body: "Students not checked yet: {left}" },
        many: { when: "Several", title: "{count} homework still need checking", body: "{list}" },
      },
      values: ({ count, labels, params }, f) => ({
        homework: labels[0] ?? "Homework",
        left: f.num(num((params.lines as Line[] | undefined)?.[0]?.waiting)),
        count: f.num(count),
        list: f.list(labels),
      }),
      sample: { name: "", count: 2, labels: ["Maths: Ex 4.3", "Maths: Ex 4.4"], params: { lines: [{ waiting: 6 }] } },
    },
    link: (_ev, t) => t.link ?? "/homework",
    groupLink: "/homework",
  },

  // ---- Family: reminders from the tick -----------------------------------

  "homework.due_tomorrow": {
    category: "homework",
    audience: "family",
    delayMs: 0,
    targets: async (_ex, ev) => entryTargets(ev, (e) => (e.saId ? `/family/homework/${e.saId}` : null), "Homework"),
    // Sent in the last minute, or the date moved: no longer worth a reminder.
    stillValid: async (ex, ev, targets) => {
      const ids = targets.map((t) => t.item?.sourceId).filter((x): x is string => Boolean(x));
      if (ids.length === 0) return [];
      const open = new Set(
        (
          await ex
            .select({ id: studentAssignments.id })
            .from(studentAssignments)
            .where(and(inArray(studentAssignments.id, ids), inArray(studentAssignments.status, ["assigned", "in_progress", "redo"])))
        ).map((r) => r.id),
      );
      return targets.filter((t) => open.has(t.item?.sourceId ?? ""));
    },
    // The three reminders of one due day are one row, showing what is still left.
    groupKey: (ev) => `homework.due_tomorrow:${istDate(str(ev.params.dueAt) ? new Date(str(ev.params.dueAt)) : ev.createdAt)}`,
    fresh: true,
    gap: HOMEWORK_GAP,
    text: {
      name: "Homework reminder",
      about: "To the family, for work sent in the app and quizzes not handed in yet: 6 pm the evening before, 3 hours before and 30 minutes before. One that falls in night hours comes an hour before they start.",
      fills: { ...CHILD, ...HOMEWORK_MANY, left: "How long is left, like 3 hours" },
      cases: {
        one: { when: "One, due tomorrow", title: "{child}'s homework is due tomorrow", body: "{homework}: not handed in yet." },
        many: { when: "Several, due tomorrow", title: "{count} homework due tomorrow for {child}", body: "{list}" },
        soon: { when: "One, due soon", title: "{child}'s homework is due in {left}", body: "{homework}: not handed in yet." },
        soon_many: { when: "Several, due soon", title: "{count} homework due in {left} for {child}", body: "{list}" },
      },
      pick: ({ count, params }) => {
        const soon = minutesLeft(params) <= 4 * 60;
        return count > 1 ? (soon ? "soon_many" : "many") : soon ? "soon" : "one";
      },
      values: ({ name, count, labels, params }, f) => ({
        child: name,
        count: f.num(count),
        homework: labels[0] ?? "Homework",
        list: f.list(labels),
        left: f.left(minutesLeft(params)),
      }),
      sample: { ...sampleMany, params: { moment: "2026-12-22T12:00:00.000Z", dueAt: "2026-12-22T15:00:00.000Z" } },
    },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "fees.due_soon": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Fee due soon",
      about: "Reminder at 9 am to the family, 3 days before an unpaid fee is due, or as soon as it is billed if that is later.",
      fills: { ...CHILD, due_date: "When it is due" },
      cases: { one: { when: "Always", title: "{child}'s fee is due on {due_date}", body: "Open to see what is due." } },
      values: ({ name, params }, f) => ({ child: name, due_date: f.day(str(params.dueDate)) }),
      sample: sampleOne({ dueDate: "2026-12-24" }),
    },
    link: () => "/family/fees",
  },

  "fees.overdue": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Fee overdue",
      about: "Reminder at 9 am to the family, once, 7 days after an unpaid fee was due.",
      fills: { ...CHILD, due_date: "When it was due" },
      cases: { one: { when: "Always", title: "{child}'s fee is overdue", body: "It was due on {due_date}. Open to see what is due." } },
      values: ({ name, params }, f) => ({ child: name, due_date: f.day(str(params.dueDate)) }),
      sample: sampleOne({ dueDate: "2026-12-14" }),
    },
    link: () => "/family/fees",
  },

  "student.birthday": {
    category: "school",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Birthday wish",
      about: "At 8 am on the child's birthday, to the family.",
      fills: { ...CHILD },
      cases: { one: { when: "Always", title: "Happy birthday, {child}! 🎂", body: "Everyone at school wishes you a wonderful day." } },
      values: ({ name }) => ({ child: name }),
      sample: sampleOne(),
    },
    link: () => "/family/home",
  },

  // ---- Staff -------------------------------------------------------------

  "staff.checkin_waiting": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (ex, ev) =>
      (await permissionHolders(ex, ev.organizationId, ev.schoolId, "staff_attendance:mark"))
        // A principal checking in is not asked to approve their own tap.
        .filter((userId) => userId !== str(ev.params.tapperUserId))
        .map((userId) => ({
        userId,
        item: ev.sourceId ? { sourceId: ev.sourceId, label: str(ev.params.staffName, "A staff member") } : undefined,
      })),
    groupKey: (ev) => `staff.checkin_waiting:${str(ev.params.date)}`,
    text: {
      name: "Check-in waiting",
      about: "To staff who can mark staff attendance, when someone checks in from their phone and it needs approval.",
      fills: { staff: "Who checked in (the first one)", count: "How many", list: "The names, up to three and “and N more”" },
      cases: {
        one: { when: "One check-in", title: "A check-in is waiting for you", body: "{staff} checked in. Approve or refuse it." },
        many: { when: "Several in a day", title: "{count} check-ins are waiting for you", body: "{list}" },
      },
      values: ({ count, labels }, f) => ({ staff: labels[0] ?? "A staff member", count: f.num(count), list: f.list(labels) }),
      sample: { name: "", count: 2, labels: ["Ritika Sen", "Arun Pal"], params: {} },
    },
    link: (ev) => `/staff-days?date=${str(ev.params.date)}`,
  },

  "staff.checkin_result": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Check-in approved or refused",
      about: "To the staff member, when their phone check-in is approved or refused.",
      fills: { date: "The day" },
      cases: {
        approved: { when: "Approved", title: "Your check-in was approved", body: "For {date}." },
        refused: { when: "Refused", title: "Your check-in was refused", body: "For {date}. Talk to the office if this is wrong." },
      },
      pick: ({ params }) => (params.result === "approved" ? "approved" : "refused"),
      values: ({ params }, f) => ({ date: f.day(str(params.date)) }),
      sample: staffSample({ date: "2026-12-21", result: "approved" }),
    },
    link: () => "/my-attendance",
  },

  "staff.leave_recorded": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Leave recorded",
      about: "To the staff member, when the office records leave for them.",
      fills: { date: "The day (one day)", from: "The first day", to: "The last day" },
      cases: {
        one: { when: "One day", title: "Leave recorded for you", body: "For {date}." },
        range: { when: "Several days", title: "Leave recorded for you", body: "{from} to {to}." },
      },
      pick: ({ params }) => (str(params.to) && str(params.to) !== str(params.from) ? "range" : "one"),
      values: ({ params }, f) => ({ date: f.day(str(params.from)), from: f.day(str(params.from)), to: f.day(str(params.to)) }),
      sample: staffSample({ from: "2026-12-22", to: "2026-12-24" }),
    },
    link: () => "/my-attendance",
  },

  "staff.slip_ready": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Salary slip ready",
      about: "To the staff member, when the month's payroll is finalised.",
      fills: { month: "The month" },
      cases: { one: { when: "Always", title: "Your salary slip for {month} is ready", body: "Open to see it." } },
      values: ({ params }) => ({ month: str(params.monthLabel, "this month") }),
      sample: staffSample({ monthLabel: "December 2026" }),
    },
    link: () => "/my-salary",
  },

  "staff.salary_paid": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Salary paid",
      about: "To the staff member, when the office records a salary payment.",
      fills: { month: "The month" },
      cases: { one: { when: "Always", title: "Salary paid for {month}", body: "The school recorded your salary payment." } },
      values: ({ params }) => ({ month: str(params.monthLabel, "this month") }),
      sample: staffSample({ monthLabel: "December 2026" }),
    },
    link: () => "/my-salary",
  },

  "staff.teaching": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "New class or subject",
      about: "To the teacher, when the office gives them a subject or makes them class teacher.",
      fills: { subject: "The subject", section: "The class and section" },
      cases: {
        subject: { when: "Subject", title: "You now teach {subject} in {section}", body: "Open Teaching to see your classes." },
        class_teacher: { when: "Class teacher", title: "You are now class teacher of {section}", body: "Open Teaching to see your classes." },
      },
      pick: ({ params }) => (params.role === "class_teacher" ? "class_teacher" : "subject"),
      values: ({ params }) => ({ subject: str(params.subject, "a subject"), section: str(params.section, "a section") }),
      sample: staffSample({ subject: "Science", section: "Class 6 A" }),
    },
    link: () => "/teaching",
  },

  "attendance.not_marked": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Attendance not marked",
      about: "Reminder at 10:30 am to whoever marks the class that day, on a school day it is not marked yet.",
      fills: { section: "The class and section" },
      cases: {
        one: { when: "Always", title: "Attendance not marked for {section}", body: "Mark today's attendance so families are told on time." },
      },
      values: ({ params }) => ({ section: str(params.section, "your class") }),
      sample: staffSample({ section: "Class 6 A" }),
    },
    link: (ev) => (str(ev.params.sectionId) ? `/attendance?sectionId=${str(ev.params.sectionId)}` : "/attendance"),
  },

  // ── Who marks attendance (ADR-105) ────────────────────────────────────────

  "attendance.request": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (ex, ev) =>
      (await permissionHolders(ex, ev.organizationId, ev.schoolId, "attendance:update"))
        .filter((userId) => userId !== str(ev.params.askerUserId))
        .map((userId) => ({
          userId,
          item: ev.sourceId ? { sourceId: ev.sourceId, label: `${str(ev.params.staffName, "A teacher")}, ${str(ev.params.section, "a class")}` } : undefined,
        })),
    // Answered or taken back before it went out: nothing to tell.
    stillValid: async (ex, ev, targets) => {
      if (!ev.sourceId) return [];
      const [open] = await ex
        .select({ id: attendanceMarkers.id })
        .from(attendanceMarkers)
        .where(and(eq(attendanceMarkers.id, ev.sourceId), eq(attendanceMarkers.status, "requested")));
      return open ? targets : [];
    },
    groupKey: (ev) => `attendance.request:${istDate(ev.createdAt)}`,
    text: {
      name: "Request to mark attendance",
      about: "To the office, when a teacher asks to mark a class that is not theirs.",
      fills: { teacher: "Who is asking", section: "The class and section", days: "The day or days", count: "How many", list: "The requests, up to three and “and N more”" },
      cases: {
        one: { when: "One request", title: "{teacher} asks to mark {section}", body: "For {days}. Allow it or say no." },
        many: { when: "Several in a day", title: "{count} requests to mark attendance", body: "{list}" },
      },
      values: ({ params, count, labels }, f) => ({
        teacher: str(params.staffName, "A teacher"),
        section: str(params.section, "a class"),
        days: markerDays(params, f),
        count: f.num(count),
        list: f.list(labels),
      }),
      sample: staffSample({ staffName: "Rahul Das", section: "Class 6 B", from: "2026-12-24", to: "2026-12-24" }),
    },
    link: () => "/attendance/manage/who-marks",
  },

  "attendance.request_answered": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Request to mark: answer",
      about: "To the teacher, when the office answers their request to mark a class.",
      fills: { section: "The class and section", days: "The day or days" },
      cases: {
        approved: { when: "Allowed", title: "You can mark {section}", body: "For {days}." },
        declined: { when: "Not allowed", title: "You can't mark {section}", body: "The office said no for {days}." },
      },
      pick: ({ params }) => (params.answer === "approved" ? "approved" : "declined"),
      values: ({ params }, f) => ({ section: str(params.section, "the class"), days: markerDays(params, f) }),
      sample: staffSample({ section: "Class 6 B", from: "2026-12-24", to: "2026-12-24", answer: "approved" }),
    },
    link: (ev) => (ev.params.answer === "approved" ? markerLink(ev) : "/attendance"),
  },

  "attendance.cover_given": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Marks someone else's class",
      about: "To the teacher, when the office asks them to mark another class for some days.",
      fills: { section: "The class and section", days: "The day or days" },
      cases: { one: { when: "Always", title: "Please mark {section}", body: "You take its attendance for {days}." } },
      values: ({ params }, f) => ({ section: str(params.section, "a class"), days: markerDays(params, f) }),
      sample: staffSample({ section: "Class 6 B", from: "2026-12-24", to: "2026-12-28" }),
    },
    link: (ev) => markerLink(ev),
  },

  // ── One-day cover (ADR-109) ───────────────────────────────────────────────

  "timetable.cover_given": {
    category: "staff",
    audience: "staff",
    // The office may still be choosing.
    delayMs: MIN,
    targets: async (_ex, ev) => userTarget(ev).map((t) => ({ ...t, item: ev.sourceId ? { sourceId: ev.sourceId, label: coverLabel(ev.params) } : undefined })),
    stillValid: async (ex, ev, targets) => {
      if (!ev.sourceId) return [];
      const [row] = await ex.select({ id: timetableCovers.id }).from(timetableCovers).where(eq(timetableCovers.id, ev.sourceId));
      return row ? targets : [];
    },
    groupKey: (ev) => `timetable.cover:${str(ev.params.date)}`,
    text: {
      name: "Takes a period for someone away",
      about: "To the teacher, a minute after the office asks them to take another teacher's period for a day.",
      fills: {
        period: "The period's number",
        section: "The class and section",
        subject: "The subject",
        teacher: "Who is away",
        day: "The day",
        count: "How many periods",
        list: "The periods, up to three and “and N more”",
      },
      cases: {
        one: { when: "One period", title: "Please take period {period} in {section}", body: "{subject} on {day}, in place of {teacher}." },
        many: { when: "Several on a day", title: "Please take {count} more periods on {day}", body: "{list}" },
      },
      values: ({ params, count, labels }, f) => ({ ...coverWords(params, f), count: f.num(count), list: f.list(labels) }),
      sample: staffSample({ date: "2026-12-24", period: 3, section: "Class 7 B", what: "Maths", teacher: "Rita Roy" }),
    },
    link: () => "/timetable",
  },

  "timetable.cover_removed": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Period taken back",
      about: "To the teacher, when a period they were asked to take is no longer theirs.",
      fills: { period: "The period's number", section: "The class and section", subject: "The subject", teacher: "Who was away", day: "The day" },
      cases: { one: { when: "Always", title: "You no longer take period {period} in {section}", body: "{subject} on {day}." } },
      values: ({ params }, f) => coverWords(params, f),
      sample: staffSample({ date: "2026-12-24", period: 3, section: "Class 7 B", what: "Maths", teacher: "Rita Roy" }),
    },
    link: () => "/timetable",
  },

  "attendance.cover_removed": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "No longer marks someone else's class",
      about: "To the teacher, when the office takes back days it gave them.",
      fills: { section: "The class and section", days: "The day or days" },
      cases: { one: { when: "Always", title: "You don't need to mark {section}", body: "The office changed it for {days}." } },
      values: ({ params }, f) => ({ section: str(params.section, "the class"), days: markerDays(params, f) }),
      sample: staffSample({ section: "Class 6 B", from: "2026-12-24", to: "2026-12-28" }),
    },
    link: () => "/attendance",
  },

  // ── Sent by the office from the web desk (2026-12-21) ─────────────────────

  "attendance.remind": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    stillValid: async (ex, ev, targets) => {
      // Marked in the meantime: nothing to remind about.
      const sectionId = str(ev.params.sectionId);
      const date = str(ev.params.date);
      if (!sectionId || !date) return [];
      const [marked] = await ex
        .select({ id: dailyAttendanceStatus.studentId })
        .from(dailyAttendanceStatus)
        .where(and(eq(dailyAttendanceStatus.sectionId, sectionId), eq(dailyAttendanceStatus.date, date)))
        .limit(1);
      return marked ? [] : targets;
    },
    text: {
      name: "Office: mark attendance",
      about: "To whoever marks the class that day, when the office presses Remind on Attendance Today.",
      fills: { section: "The class and section" },
      cases: {
        one: { when: "Always", title: "Please mark attendance for {section}", body: "The office is waiting for today's attendance." },
      },
      values: ({ params }) => ({ section: str(params.section, "your class") }),
      sample: staffSample({ section: "Class 6 A" }),
    },
    link: (ev) => (str(ev.params.sectionId) ? `/attendance?sectionId=${str(ev.params.sectionId)}` : "/attendance"),
  },

  "fees.reminder": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Office: fee reminder",
      about: "To the family, when the office sends a reminder from Fees → Dues.",
      fills: { ...CHILD },
      cases: {
        one: { when: "Always", title: "Fees due for {child}", body: "Please pay at the school office. Open the app to see what is due." },
      },
      values: ({ name }) => ({ child: name }),
      sample: sampleOne(),
    },
    link: () => "/family/fees",
  },

  "exams.marks_pending": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Office: enter marks",
      about: "To each teacher with marks still to enter, when the office presses Remind on an exam's Marks.",
      fills: { exam: "The exam's name", count: "How many papers", list: "The papers, up to three and “and N more”" },
      cases: {
        one: { when: "One paper", title: "Marks to enter for {exam}", body: "{list}" },
        many: { when: "Several papers", title: "{count} papers to enter for {exam}", body: "{list}" },
      },
      pick: ({ params }) => (((params.papers as string[] | undefined) ?? []).length > 1 ? "many" : "one"),
      values: ({ params }, f) => {
        const papers = (params.papers as string[] | undefined) ?? [];
        return { exam: str(params.exam, "the exam"), count: f.num(papers.length), list: f.list(papers) || "Open to see them." };
      },
      sample: staffSample({ exam: "Half-yearly", papers: ["Class 6-A Maths", "Class 6-B Maths"] }),
    },
    link: (ev) => (ev.sourceId ? `/exams/${ev.sourceId}` : "/exams"),
  },
} satisfies Record<string, KindDef>;
