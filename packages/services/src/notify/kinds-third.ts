import { db } from "@repo/db";
import { academicCalendar, assignments, exams, studentAssignments } from "@repo/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { EventRow, KindDef, Target } from "./kinds";
import { permissionHolders } from "./kinds-more";
import type { RenderInput } from "./text";
import { HOMEWORK_GAP } from "./gaps";
import { istDate } from "./time";

/**
 * The third batch of kinds (2026-12-21): changes families should hear about
 * (a due date moved, a new section, exam dates changed, a half day or a day
 * that is open after all, an exam tomorrow) and staff nudges (marks entry
 * open, a new student in your class, a child away three days running, your
 * role ending). Same rules as kinds.ts: no marks or amounts in the text.
 */

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const MIN = 60_000;
const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v ? v : fallback);
const rows = <T>(r: unknown) => [...(r as Iterable<T>)];

const CHILD = { child: "The child's first name" };
const sampleOne = (params: Record<string, unknown> = {}): RenderInput => ({ name: "Aditi", count: 1, labels: ["Maths worksheet"], params });
const staffSample = (params: Record<string, unknown> = {}, labels: string[] = []): RenderInput => ({ name: "", count: Math.max(1, labels.length), labels, params });
const userTarget = (ev: EventRow): Target[] => (ev.recipientUserId ? [{ userId: ev.recipientUserId }] : []);

type Entry = { studentId: string; saId?: string };

/** Every family of the branch, for a calendar change (same rule as the holiday notice). */
async function schoolChildren(ex: Executor, schoolId: string | null, academicYearId: string): Promise<Target[]> {
  if (!schoolId || !academicYearId) return [];
  const r = await ex.execute(sql`
    SELECT DISTINCT e.student_id FROM student_enrollments e
    WHERE e.school_id = ${schoolId} AND e.academic_year_id = ${academicYearId}
      AND e.enrollment_status IN ('admitted', 'studying')`);
  return rows<{ student_id: string }>(r).map((x) => ({ studentId: x.student_id }));
}

/** Children sitting any paper of the exam (whole class or the paper's section). */
async function examChildren(ex: Executor, examId: string): Promise<Target[]> {
  const r = await ex.execute(sql`
    SELECT DISTINCT e.student_id FROM exam_subject_schedules p
    JOIN exams x ON x.id = p.exam_id
    JOIN student_enrollments e ON e.academic_year_id = x.academic_year_id AND e.class_id = p.class_id
      AND (p.section_id IS NULL OR e.section_id = p.section_id)
      AND e.enrollment_status IN ('admitted', 'studying')
    WHERE p.exam_id = ${examId} AND p.is_term_grade = false`);
  return rows<{ student_id: string }>(r).map((x) => ({ studentId: x.student_id }));
}

export const THIRD_KINDS = {
  // ── Families ──────────────────────────────────────────────────────────────

  "homework.due_moved": {
    category: "homework",
    audience: "family",
    // The teacher may move it again straight away; the last date is what they hear.
    delayMs: 2 * MIN,
    gap: HOMEWORK_GAP,
    targets: async (_ex, ev) =>
      ((ev.params.entries as Entry[] | undefined) ?? []).map((e) => ({
        studentId: e.studentId,
        link: e.saId ? `/family/homework/${e.saId}` : null,
      })),
    stillValid: async (ex, ev, targets) => {
      if (!ev.sourceId) return [];
      const [a] = await ex.select({ status: assignments.status }).from(assignments).where(eq(assignments.id, ev.sourceId));
      if (!a || (a.status !== "published" && a.status !== "closed")) return [];
      // Only the children whose date is still the one this event announces.
      const due = str(ev.params.dueAt);
      const saIds = ((ev.params.entries as Entry[] | undefined) ?? []).map((e) => e.saId).filter((x): x is string => Boolean(x));
      if (!due || saIds.length === 0) return targets;
      const still = new Set(
        (
          await ex
            .select({ id: studentAssignments.id, dueAt: studentAssignments.effectiveDueAt })
            .from(studentAssignments)
            .where(inArray(studentAssignments.id, saIds))
        )
          .filter((r) => r.dueAt && Math.abs(r.dueAt.getTime() - new Date(due).getTime()) < 60_000)
          .map((r) => r.id),
      );
      const entries = (ev.params.entries as Entry[] | undefined) ?? [];
      return targets.filter((t) => entries.some((e) => e.studentId === t.studentId && (!e.saId || still.has(e.saId))));
    },
    text: {
      name: "Homework date moved",
      about: "To the family, 2 minutes after the teacher moves a homework's due date.",
      fills: { ...CHILD, homework: "The homework's title", date: "The new due day" },
      cases: { one: { when: "Always", title: "{child}'s homework date changed", body: "{homework}: now due {date}." } },
      values: ({ name, params }, f) => ({
        child: name,
        homework: str(params.label, "Homework"),
        date: f.day(str(params.dueAt) ? istDate(new Date(str(params.dueAt))) : ""),
      }),
      sample: sampleOne({ label: "Maths worksheet", dueAt: "2026-12-23T12:30:00.000Z" }),
    },
    link: (_ev, t) => t.link ?? "/family/homework",
  },

  "student.section_moved": {
    category: "school",
    audience: "family",
    delayMs: 2 * MIN,
    text: {
      name: "Moved to another section",
      about: "To the family, when the office moves the child to another class or section.",
      fills: { ...CHILD, section: "The new class and section" },
      cases: { one: { when: "Always", title: "{child} is now in {section}", body: "The school moved {child} to {section}." } },
      values: ({ name, params }) => ({ child: name, section: str(params.section, "a new section") }),
      sample: sampleOne({ section: "Class 6 B" }),
    },
    link: () => "/family/home",
  },

  "exams.schedule_changed": {
    category: "results",
    audience: "family",
    // Several papers are usually moved in one sitting; one notice for all of them.
    delayMs: 10 * MIN,
    targets: (ex, ev) => (ev.sourceId ? examChildren(ex, ev.sourceId) : Promise.resolve([])),
    stillValid: async (ex, ev, targets) => {
      if (!ev.sourceId) return [];
      const [x] = await ex.select({ status: exams.status }).from(exams).where(eq(exams.id, ev.sourceId));
      return x && (x.status === "scheduled" || x.status === "ongoing") ? targets : [];
    },
    text: {
      name: "Exam dates changed",
      about: "To families with a paper in the exam, 10 minutes after the school changes the date sheet.",
      fills: { ...CHILD, exam: "The exam's name" },
      cases: { one: { when: "Always", title: "{child}'s {exam} dates changed", body: "Open to see the new date sheet." } },
      values: ({ name, params }) => ({ child: name, exam: str(params.label, "exam") }),
      sample: sampleOne({ label: "Half-yearly" }),
    },
    link: (ev) => (ev.sourceId ? `/family/exam/${ev.sourceId}` : "/family/exams"),
  },

  "exams.tomorrow": {
    category: "results",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Exam tomorrow",
      about: "Reminder at 6 pm to the family, the day before the child's papers.",
      fills: { ...CHILD, subject: "The subject (one paper)", count: "How many papers", list: "The subjects, up to three and “and N more”", exam: "The exam's name" },
      cases: {
        one: { when: "One paper", title: "{subject} exam tomorrow for {child}", body: "{exam}. All the best!" },
        many: { when: "Several papers", title: "{count} exams tomorrow for {child}", body: "{list}" },
      },
      pick: ({ params }) => (((params.subjects as string[] | undefined) ?? []).length > 1 ? "many" : "one"),
      values: ({ name, params }, f) => {
        const subjects = (params.subjects as string[] | undefined) ?? [];
        return { child: name, subject: subjects[0] ?? "An", count: f.num(subjects.length), list: f.list(subjects), exam: str(params.label, "Exam") };
      },
      sample: sampleOne({ subjects: ["Maths"], label: "Half-yearly" }),
    },
    link: (ev) => (str(ev.params.examId) ? `/family/exam/${str(ev.params.examId)}` : "/family/exams"),
  },

  "attendance.day_changed": {
    category: "school",
    audience: "family",
    delayMs: 5 * MIN,
    targets: (ex, ev) => schoolChildren(ex, ev.schoolId, str(ev.params.academicYearId)),
    stillValid: async (ex, ev, targets) => {
      // The day must still be what this notice says.
      const dates = (ev.params.dates as string[] | undefined) ?? [];
      const want = ev.params.change === "half_day" ? ["half_day"] : ["working", "half_day", "exam_day"];
      if (!ev.schoolId || dates.length === 0) return [];
      const [still] = await ex
        .select({ date: academicCalendar.date })
        .from(academicCalendar)
        .where(and(eq(academicCalendar.schoolId, ev.schoolId), inArray(academicCalendar.date, dates), inArray(academicCalendar.dayType, want as ("working" | "half_day" | "exam_day")[])))
        .limit(1);
      return still ? targets : [];
    },
    text: {
      name: "Half day or school open",
      about: "To every family of the branch, 5 minutes after a future day is made a half day, or a holiday is taken back.",
      fills: { date: "The day (the first, if several)", reason: "The note on the calendar, if any" },
      cases: {
        half_day: { when: "Half day", title: "Half day on {date}", body: "{reason}" },
        reopened: { when: "Holiday taken back", title: "School is open on {date}", body: "The holiday was taken off the calendar." },
      },
      pick: ({ params }) => (params.change === "half_day" ? "half_day" : "reopened"),
      values: ({ params }, f) => {
        const dates = (params.dates as string[] | undefined) ?? [];
        return { date: f.day(dates[0] ?? ""), reason: str(params.reason, "School closes early that day.") };
      },
      sample: { name: "", count: 1, labels: [], params: { dates: ["2026-12-24"], change: "half_day", reason: "Christmas Eve" } },
    },
    link: () => "/family/attendance",
  },

  // ── Staff ─────────────────────────────────────────────────────────────────

  "exams.marks_open": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    // Subject teachers of the exam's papers, in the sections that sit them.
    targets: async (ex, ev) => {
      if (!ev.sourceId) return [];
      const r = await ex.execute(sql`
        SELECT DISTINCT st.user_id FROM exam_subject_schedules p
        JOIN exams x ON x.id = p.exam_id
        JOIN sections sec ON sec.class_id = p.class_id AND sec.academic_year_id = x.academic_year_id
          AND (p.section_id IS NULL OR p.section_id = sec.id)
        JOIN section_teacher_assignments t ON t.section_id = sec.id AND t.subject_id = p.subject_id
          AND t.role = 'subject_teacher' AND (t.effective_to IS NULL OR t.effective_to > CURRENT_DATE)
        JOIN staff st ON st.id = t.staff_id AND st.user_id IS NOT NULL AND st.status IN ('active', 'on_leave')
        WHERE p.exam_id = ${ev.sourceId}`);
      return rows<{ user_id: string }>(r).map((x) => ({ userId: x.user_id }));
    },
    text: {
      name: "Marks entry open",
      about: "To the subject teachers of an exam's papers, when the exam moves to marks entry.",
      fills: { exam: "The exam's name" },
      cases: { one: { when: "Always", title: "Marks entry is open for {exam}", body: "Enter marks for the papers you teach." } },
      values: ({ params }) => ({ exam: str(params.label, "the exam") }),
      sample: staffSample({ label: "Half-yearly" }),
    },
    link: (ev) => (ev.sourceId ? `/exams/${ev.sourceId}` : "/exams"),
  },

  "staff.new_student": {
    category: "staff",
    audience: "staff",
    delayMs: 2 * MIN,
    // The class teacher of the section the child joined.
    targets: async (ex, ev) => {
      const sectionId = str(ev.params.sectionId);
      if (!sectionId) return [];
      const r = await ex.execute(sql`
        SELECT DISTINCT st.user_id FROM section_teacher_assignments t
        JOIN staff st ON st.id = t.staff_id AND st.user_id IS NOT NULL AND st.status IN ('active', 'on_leave')
        WHERE t.section_id = ${sectionId} AND t.role = 'class_teacher'
          AND (t.effective_to IS NULL OR t.effective_to > CURRENT_DATE)`);
      return rows<{ user_id: string }>(r).map((x) => ({
        userId: x.user_id,
        item: { sourceId: ev.studentId ?? ev.id, label: str(ev.params.student, "A student") },
      }));
    },
    groupKey: (ev) => `staff.new_student:${str(ev.params.sectionId)}:${istDate(ev.createdAt)}`,
    text: {
      name: "New student in your class",
      about: "To the class teacher, when a student is admitted or moved into their section. Several in a day join one notification.",
      fills: { student: "The student's name (the first)", section: "The class and section", count: "How many", list: "The names, up to three and “and N more”" },
      cases: {
        one: { when: "One student", title: "New student in {section}", body: "{student} joined your class." },
        many: { when: "Several in a day", title: "{count} new students in {section}", body: "{list}" },
      },
      values: ({ count, labels, params }, f) => ({
        student: labels[0] ?? str(params.student, "A student"),
        section: str(params.section, "your class"),
        count: f.num(count),
        list: f.list(labels),
      }),
      sample: staffSample({ section: "Class 6 A" }, ["Aditi Sharma"]),
    },
    link: (ev) => (str(ev.params.sectionId) ? `/attendance?sectionId=${str(ev.params.sectionId)}` : null),
  },

  "attendance.absent_run": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) =>
      ev.recipientUserId ? [{ userId: ev.recipientUserId, item: { sourceId: ev.studentId ?? ev.id, label: str(ev.params.student, "A student") } }] : [],
    groupKey: (ev) => `attendance.absent_run:${istDate(ev.createdAt)}`,
    text: {
      name: "Absent 3 days running",
      about: "Reminder at noon to the class teacher, for a student absent three school days in a row.",
      fills: { student: "The student's name (the first)", count: "How many", list: "The names, up to three and “and N more”" },
      cases: {
        one: { when: "One student", title: "{student} absent 3 days running", body: "You may want to check with the family." },
        many: { when: "Several", title: "{count} students absent 3 days running", body: "{list}" },
      },
      values: ({ count, labels, params }, f) => ({ student: labels[0] ?? str(params.student, "A student"), count: f.num(count), list: f.list(labels) }),
      sample: staffSample({}, ["Aditi Sharma"]),
    },
    link: () => "/attendance",
  },

  "site.enquiry": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    // The website belongs to the organisation, so everyone who can open it hears.
    targets: async (ex, ev) =>
      (await permissionHolders(ex, ev.organizationId, ev.schoolId, "public_site:read")).map((userId) => ({
        userId,
        item: ev.sourceId ? { sourceId: ev.sourceId, label: str(ev.params.parent, "A parent") } : undefined,
      })),
    groupKey: (ev) => `site.enquiry:${ev.organizationId}:${istDate(ev.createdAt)}`,
    text: {
      name: "Website enquiry",
      about: "To staff who can open the website, when a parent sends the admission enquiry form.",
      fills: { parent: "The parent's name (the first)", count: "How many", list: "The names, up to three and “and N more”" },
      cases: {
        one: { when: "One enquiry", title: "New admission enquiry", body: "{parent} wants to hear from the school." },
        many: { when: "Several in a day", title: "{count} new admission enquiries", body: "{list}" },
      },
      values: ({ count, labels }, f) => ({ parent: labels[0] ?? "A parent", count: f.num(count), list: f.list(labels) }),
      sample: staffSample({}, ["Rina Das"]),
    },
    // The phone has no enquiries screen; the desk reads `open` (notifications/lib.ts).
    link: () => "/more?open=enquiries",
  },

  "staff.role_ending": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev) => userTarget(ev),
    text: {
      name: "Your role ends soon",
      about: "Reminder at 9 am, three days before a role given for a limited time ends.",
      fills: { role: "The role", date: "The last day" },
      cases: { one: { when: "Always", title: "Your {role} access ends on {date}", body: "Ask the office if you need it longer." } },
      values: ({ params }, f) => ({ role: str(params.role, "school"), date: f.day(str(params.date)) }),
      sample: staffSample({ role: "Class teacher", date: "2026-12-24" }),
    },
    link: () => "/more",
  },
} satisfies Record<string, KindDef>;

