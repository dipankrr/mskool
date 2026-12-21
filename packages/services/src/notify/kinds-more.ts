import { db } from "@repo/db";
import {
  academicCalendar,
  dailyAttendanceStatus,
  examSubjectSchedules,
  orgRolePermissions,
  roleAssignments,
  staff,
  studentEnrollments,
} from "@repo/db/schema";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { EventRow, KindDef, Target } from "./kinds";
import { istDate, shortDay } from "./time";

/**
 * The second batch of kinds (2026-12-21): the rest of the automatic events
 * and the timed reminders the minute tick sends. Same rules as kinds.ts:
 * push text never carries marks or amounts.
 */

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const MIN = 60_000;
const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v ? v : fallback);

function listLabels(labels: string[]): string {
  if (labels.length <= 3) return labels.join(", ");
  return `${labels.slice(0, 3).join(", ")} and ${labels.length - 3} more`;
}

type Entry = { studentId: string; saId?: string; label?: string };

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
    render: ({ name, params }) => ({
      title: `${name} came late today`,
      body: `Marked late on ${shortDay(str(params.date))}.`,
    }),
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
    render: ({ params }) => {
      const dates = (params.dates as string[] | undefined) ?? [];
      const reason = str(params.reason);
      const when =
        dates.length === 1 ? shortDay(dates[0]!) : `${shortDay(dates[0] ?? "")} to ${shortDay(dates[dates.length - 1] ?? "")}`;
      return {
        title: dates.length > 1 ? `School closed ${when}` : `School closed on ${when}`,
        body: reason ? `${reason}.` : "A holiday was added to the school calendar.",
      };
    },
    link: () => "/family/attendance",
  },

  "homework.reply": {
    category: "homework",
    audience: "family",
    delayMs: 0,
    targets: async (_ex, ev) => entryTargets(ev, (e) => (e.saId ? `/family/homework/questions?id=${e.saId}` : null), "Homework"),
    groupKey: (ev) => `homework.reply:${ev.sourceId}:${istDate(ev.createdAt)}`,
    render: ({ name, labels }) => ({
      title: `The teacher replied on ${name}'s homework`,
      body: labels[0] ?? "Open to read it.",
    }),
    link: (_ev, t) => t.link ?? "/family/homework",
  },

  "homework.missing": {
    category: "homework",
    audience: "family",
    delayMs: 2 * MIN,
    targets: async (_ex, ev) => entryTargets(ev, (e) => (e.saId ? `/family/homework/${e.saId}` : null), "Homework"),
    groupKey: (ev) => `homework.missing:${istDate(ev.createdAt)}`,
    render: ({ name, count, labels }) =>
      count === 1
        ? { title: `${name}'s homework was not done`, body: labels[0] ?? "Open to see it." }
        : { title: `${count} homework not done by ${name}`, body: listLabels(labels) },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "fees.bounced": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    render: ({ name }) => ({
      title: `A cheque for ${name}'s fees bounced`,
      body: "The school could not collect it. Please contact the office.",
    }),
    link: (ev) => (ev.sourceId ? `/family/payment/${ev.sourceId}` : "/family/fees"),
  },

  "fees.refunded": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    render: ({ name, params }) =>
      params.mode === "reversed"
        ? { title: `A payment for ${name} was reversed`, body: "The school took back a fee receipt. Open to see it." }
        : { title: `Refund made for ${name}`, body: "The school recorded a fee refund. Open to see it." },
    link: (ev) => (ev.sourceId ? `/family/payment/${ev.sourceId}` : "/family/fees"),
  },

  "fees.charge_added": {
    category: "fees",
    audience: "family",
    delayMs: 2 * MIN,
    render: ({ name, params }) => ({
      title: `New fee added for ${name}`,
      body: str(params.dueDate) ? `${str(params.label, "A fee")}, due ${shortDay(str(params.dueDate))}.` : str(params.label, "Open to see it."),
    }),
    link: () => "/family/fees",
  },

  "fees.concession": {
    category: "fees",
    audience: "family",
    delayMs: 2 * MIN,
    render: ({ name }) => ({
      title: `Fee concession for ${name}`,
      body: "The school lowered your fees. Open to see them.",
    }),
    link: () => "/family/fees",
  },

  "exams.scheduled": {
    category: "results",
    audience: "family",
    delayMs: 2 * MIN,
    targets: (ex, ev) => (ev.sourceId ? examChildren(ex, ev.sourceId, str(ev.params.academicYearId)) : Promise.resolve([])),
    render: ({ name, params }) => ({
      title: `${name}'s ${str(params.label, "exam")} date sheet is out`,
      body: "Open to see the dates and times.",
    }),
    link: (ev) => (ev.sourceId ? `/family/exam/${ev.sourceId}` : "/family/exams"),
  },

  // ---- Family: reminders from the tick -----------------------------------

  "homework.due_tomorrow": {
    category: "homework",
    audience: "family",
    delayMs: 0,
    targets: async (_ex, ev) => entryTargets(ev, (e) => (e.saId ? `/family/homework/${e.saId}` : null), "Homework"),
    groupKey: (ev) => `homework.due_tomorrow:${istDate(ev.createdAt)}`,
    render: ({ name, count, labels }) =>
      count === 1
        ? { title: `${name}'s homework is due tomorrow`, body: `${labels[0] ?? "Homework"}: not handed in yet.` }
        : { title: `${count} homework due tomorrow for ${name}`, body: listLabels(labels) },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "fees.due_soon": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    render: ({ name, params }) => ({
      title: `${name}'s fee is due on ${shortDay(str(params.dueDate))}`,
      body: "Open to see what is due.",
    }),
    link: () => "/family/fees",
  },

  "fees.overdue": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    render: ({ name, params }) => ({
      title: `${name}'s fee is overdue`,
      body: `It was due on ${shortDay(str(params.dueDate))}. Open to see what is due.`,
    }),
    link: () => "/family/fees",
  },

  "student.birthday": {
    category: "school",
    audience: "family",
    delayMs: 0,
    render: ({ name }) => ({
      title: `Happy birthday, ${name}! 🎂`,
      body: "Everyone at school wishes you a wonderful day.",
    }),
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
    render: ({ count, labels }) => ({
      title: count === 1 ? "A check-in is waiting for you" : `${count} check-ins are waiting for you`,
      body: count === 1 ? `${labels[0] ?? "A staff member"} checked in. Approve or refuse it.` : listLabels(labels),
    }),
    link: (ev) => `/staff-days?date=${str(ev.params.date)}`,
  },

  "staff.checkin_result": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    render: ({ params }) =>
      params.result === "approved"
        ? { title: "Your check-in was approved", body: `For ${shortDay(str(params.date))}.` }
        : { title: "Your check-in was refused", body: `For ${shortDay(str(params.date))}. Talk to the office if this is wrong.` },
    link: () => "/my-attendance",
  },

  "staff.leave_recorded": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    render: ({ params }) => {
      const from = str(params.from);
      const to = str(params.to);
      return {
        title: "Leave recorded for you",
        body: !to || to === from ? `For ${shortDay(from)}.` : `${shortDay(from)} to ${shortDay(to)}.`,
      };
    },
    link: () => "/my-attendance",
  },

  "staff.slip_ready": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    render: ({ params }) => ({
      title: `Your salary slip for ${str(params.monthLabel, "this month")} is ready`,
      body: "Open to see it.",
    }),
    link: () => "/my-salary",
  },

  "staff.salary_paid": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    render: ({ params }) => ({
      title: `Salary paid for ${str(params.monthLabel, "this month")}`,
      body: "The school recorded your salary payment.",
    }),
    link: () => "/my-salary",
  },

  "staff.teaching": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    render: ({ params }) =>
      params.role === "class_teacher"
        ? { title: `You are now class teacher of ${str(params.section, "a section")}`, body: "Open Teaching to see your classes." }
        : {
            title: `You now teach ${str(params.subject, "a subject")} in ${str(params.section, "a section")}`,
            body: "Open Teaching to see your classes.",
          },
    link: () => "/teaching",
  },

  "attendance.not_marked": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    render: ({ params }) => ({
      title: `Attendance not marked for ${str(params.section, "your class")}`,
      body: "Mark today's attendance so families are told on time.",
    }),
    link: (ev) => (str(ev.params.sectionId) ? `/attendance?sectionId=${str(ev.params.sectionId)}` : "/attendance"),
  },
} satisfies Record<string, KindDef>;
