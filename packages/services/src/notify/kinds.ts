import { db } from "@repo/db";
import { assignments, dailyAttendanceStatus, studentAssignments, studentEnrollments } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { HOMEWORK_GAP, type PushGap } from "./gaps";
import { eveningDate, eveningFor, istDate, type NightHours } from "./time";
import { MORE_KINDS } from "./kinds-more";
import { NOTICE_KINDS } from "./kinds-notice";
import { THIRD_KINDS } from "./kinds-third";
import { renderText, type KindText, type RenderInput, type SchoolText } from "./text";

export type { RenderInput } from "./text";

/**
 * THE KIND LIST. Adding a notification is one entry here plus one `emit` call
 * where it happens. Push text never carries marks or amounts: lock screens
 * are public. Each kind's text is a template a school may reword (text.ts).
 */

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export type NotificationCategory = "attendance" | "homework" | "fees" | "results" | "account" | "school" | "staff";

/** The event row as the fan-out sees it. */
export type EventRow = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  kind: string;
  studentId: string | null;
  recipientUserId: string | null;
  sourceId: string | null;
  params: Record<string, unknown>;
  createdAt: Date;
};

/** One child (or, for staff kinds, one user) an event reaches, with what it points at. */
export type Target = {
  studentId?: string;
  userId?: string;
  /** The item this target's row adds to a grouped row (e.g. a homework). */
  item?: { sourceId: string; label: string; notDone?: boolean };
  link?: string | null;
};

export type KindDef = {
  category: NotificationCategory;
  audience: "family" | "staff";
  /** How long after the event the fan-out may run (an Undo or a correction window). */
  delayMs: number;
  /** Who it reaches. Default: the event's own student (family) or recipient user (staff). */
  targets?: (ex: Executor, ev: EventRow) => Promise<Target[]>;
  /** Drops targets whose reason went away before the fan-out ran. Default: all still valid. */
  stillValid?: (ex: Executor, ev: EventRow, targets: Target[]) => Promise<Target[]>;
  /** Rows with the same key for the same child or user are merged. Null: never grouped. */
  groupKey?: (ev: EventRow) => string | null;
  /** A parent of three gets the row under each child but one buzz, not three. */
  onePushPerLogin?: true;
  /** The default text, its fill-ins, and the cases a school can reword. */
  text: KindText;
  /** Where a tap opens. A grouped row with several items opens `groupLink` instead. */
  link: (ev: EventRow, target: Target) => string | null;
  groupLink?: string | ((ev: EventRow, items: { sourceId: string; label: string }[]) => string);
  /** False: only the list in the app, never a buzz. */
  push?: false;
  /** When the push goes out, if not straight away. The inbox row never waits. */
  pushAt?: (ev: EventRow, night: NightHours) => Date;
  /** A push too soon after the last one waits its turn; what comes meanwhile joins it. */
  gap?: PushGap;
  /** The row holds only what this event names, not what earlier ones added (a reminder). */
  fresh?: true;
};

const MIN = 60_000;

const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v ? v : fallback);

/** Fill-ins most family kinds share. */
export const CHILD = { child: "The child's first name" };
const HOMEWORK_MANY = {
  count: "How many",
  homework: "The first homework's title",
  list: "The titles, up to three and “and N more”",
};
const sampleOne = (params: Record<string, unknown> = {}): RenderInput => ({ name: "Aditi", count: 1, labels: ["Maths worksheet"], params });
const sampleMany: RenderInput = { name: "Aditi", count: 4, labels: ["Maths worksheet", "English essay", "Science diagram", "Map work"], params: {} };

/** Children given a homework, with their own row id for the link. */
async function homeworkChildren(ex: Executor, assignmentId: string): Promise<Target[]> {
  const rows = await ex
    .select({
      saId: studentAssignments.id,
      studentId: studentEnrollments.studentId,
    })
    .from(studentAssignments)
    .innerJoin(studentEnrollments, eq(studentAssignments.studentEnrollmentId, studentEnrollments.id))
    .where(eq(studentAssignments.assignmentId, assignmentId));
  return rows.map((r) => ({ studentId: r.studentId, link: `/family/homework/${r.saId}` }));
}

const BASE_KINDS = {
  "attendance.absent": {
    category: "attendance",
    audience: "family",
    // A mistaken mark can be fixed before anyone is told.
    delayMs: 15 * MIN,
    stillValid: async (ex, ev, targets) => {
      const date = str(ev.params.date);
      if (!date || !ev.studentId) return [];
      const [row] = await ex
        .select({ status: dailyAttendanceStatus.status })
        .from(dailyAttendanceStatus)
        .where(and(eq(dailyAttendanceStatus.studentId, ev.studentId), eq(dailyAttendanceStatus.date, date)));
      return row?.status === "absent" ? targets : [];
    },
    text: {
      name: "Marked absent",
      about: "To the family, 15 minutes after a child is marked absent (not if the mark is fixed first).",
      fills: { ...CHILD, date: "The day" },
      cases: {
        one: {
          when: "Always",
          title: "{child} was marked absent today",
          body: "Marked absent on {date}. Contact the school if this is wrong.",
        },
      },
      values: ({ name, params }, f) => ({ child: name, date: f.day(str(params.date)) }),
      sample: sampleOne({ date: "2026-12-21" }),
    },
    link: () => "/family/attendance",
  },

  "attendance.corrected": {
    category: "attendance",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Absent mark corrected",
      about: "To the family, when an absent mark they were told about is changed to present.",
      fills: { ...CHILD, date: "The day" },
      cases: {
        one: { when: "Always", title: "{child} is marked present", body: "The absent mark for {date} was corrected." },
      },
      values: ({ name, params }, f) => ({ child: name, date: f.day(str(params.date)) }),
      sample: sampleOne({ date: "2026-12-21" }),
    },
    link: () => "/family/attendance",
  },

  "homework.given": {
    category: "homework",
    audience: "family",
    // The teacher's Give toast offers Undo; most undos happen in seconds.
    delayMs: 2 * MIN,
    gap: HOMEWORK_GAP,
    targets: async (ex, ev) => {
      if (!ev.sourceId) return [];
      const label = str(ev.params.label, "Homework");
      return (await homeworkChildren(ex, ev.sourceId)).map((t) => ({
        ...t,
        item: { sourceId: ev.sourceId!, label },
      }));
    },
    stillValid: async (ex, ev, targets) => {
      if (!ev.sourceId) return [];
      const [a] = await ex
        .select({ status: assignments.status })
        .from(assignments)
        .where(eq(assignments.id, ev.sourceId));
      return a && (a.status === "published" || a.status === "closed") ? targets : [];
    },
    groupKey: (ev) => `homework.given:${istDate(ev.createdAt)}`,
    text: {
      name: "New homework",
      about: "To the family, 2 minutes after a teacher gives homework. Several in a day join one notification.",
      fills: { ...CHILD, ...HOMEWORK_MANY },
      cases: {
        one: { when: "One homework", title: "New homework for {child}", body: "{homework}" },
        many: { when: "Several in a day", title: "{count} new homework for {child}", body: "{list}" },
      },
      values: ({ name, count, labels }, f) => ({ child: name, count: f.num(count), homework: labels[0] ?? "Homework", list: f.list(labels) }),
      sample: sampleMany,
    },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "homework.checked": {
    category: "homework",
    audience: "family",
    delayMs: 2 * MIN,
    targets: async (_ex, ev) => {
      const entries = (ev.params.entries as { studentId: string; saId: string; notDone?: boolean }[] | undefined) ?? [];
      const label = str(ev.params.label, "Homework");
      return entries.map((e) => ({
        studentId: e.studentId,
        item: { sourceId: e.saId, label, ...(e.notDone ? { notDone: true } : {}) },
        link: `/family/homework/${e.saId}`,
      }));
    },
    // A result changed or taken back within the two minutes is told as it is now.
    stillValid: async (ex, _ev, targets) => {
      const ids = targets.map((t) => t.item?.sourceId).filter((x): x is string => Boolean(x));
      if (ids.length === 0) return targets;
      const now = new Map(
        (
          await ex
            .select({ id: studentAssignments.id, status: studentAssignments.status, check: studentAssignments.checkStatus })
            .from(studentAssignments)
            .where(inArray(studentAssignments.id, ids))
        ).map((r) => [r.id, r]),
      );
      return targets.filter((t) => {
        const r = now.get(t.item?.sourceId ?? "");
        if (!r) return true;
        const missed = r.status === "missing" || (r.status === "checked" && r.check === "not_done");
        return t.item?.notDone ? missed : r.status === "checked" && !missed && r.check !== "absent";
      });
    },
    // Nobody has to act on a result, so a day's results are one message in the evening.
    groupKey: (ev) => `homework.checked:${eveningDate(ev.createdAt)}`,
    pushAt: (ev, night) => eveningFor(ev.createdAt, night),
    gap: HOMEWORK_GAP,
    text: {
      name: "Homework results",
      about: "To the family at 8 pm: the day's homework that was checked, and any that was not done. The app's list shows each one straight away.",
      fills: { ...CHILD, ...HOMEWORK_MANY, checked: "The titles that were checked", not_done: "The titles that were not done" },
      cases: {
        one: { when: "One, checked", title: "{child}'s homework is checked", body: "{homework}" },
        many: { when: "Several, all checked", title: "{count} homework checked for {child}", body: "{list}" },
        not_done: { when: "One, not done", title: "{child}'s homework was not done", body: "{homework}" },
        mixed: { when: "Several, some not done", title: "{count} homework results for {child}", body: "Checked: {checked}. Not done: {not_done}." },
        many_not_done: { when: "Several, none done", title: "{count} homework not done by {child}", body: "{list}" },
      },
      pick: ({ count, notDone }) => {
        const missed = notDone?.length ?? 0;
        if (missed === 0) return count > 1 ? "many" : "one";
        if (count === 1) return "not_done";
        return missed >= count ? "many_not_done" : "mixed";
      },
      values: ({ name, count, labels, notDone = [] }, f) => ({
        child: name,
        count: f.num(count),
        homework: labels[0] ?? "Homework",
        list: f.list(labels),
        checked: f.list(labels.filter((l) => !notDone.includes(l))),
        not_done: f.list(notDone),
      }),
      sample: { ...sampleMany, notDone: ["Map work"] },
    },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "homework.redo": {
    category: "homework",
    audience: "family",
    delayMs: 2 * MIN,
    gap: HOMEWORK_GAP,
    text: {
      name: "Homework sent back",
      about: "To the family, when the teacher asks for a homework again.",
      fills: { ...CHILD, homework: "The homework's title" },
      cases: {
        one: { when: "Always", title: "{child}'s homework was sent back", body: "{homework}: the teacher asked for it again." },
      },
      values: ({ name, params }) => ({ child: name, homework: str(params.label, "Homework") }),
      sample: sampleOne({ label: "Maths worksheet" }),
    },
    link: (ev) => (ev.sourceId ? `/family/homework/${ev.sourceId}` : "/family/homework"),
  },

  "fees.received": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Payment received",
      about: "To the family, when the office records a fee payment.",
      fills: { ...CHILD },
      cases: {
        one: { when: "Always", title: "Payment received for {child}", body: "The school has recorded your fee payment. Open to see the receipt." },
      },
      values: ({ name }) => ({ child: name }),
      sample: sampleOne(),
    },
    link: (ev) => (ev.sourceId ? `/family/payment/${ev.sourceId}` : "/family/fees"),
  },

  "results.published": {
    category: "results",
    audience: "family",
    delayMs: 0,
    targets: async (_ex, ev) =>
      ((ev.params.studentIds as string[] | undefined) ?? []).map((studentId) => ({ studentId })),
    text: {
      name: "Result published",
      about: "To the family, when an exam's results are published.",
      fills: { ...CHILD, exam: "The exam's name" },
      cases: {
        one: { when: "Always", title: "{child}'s {exam} result is out", body: "Open the app to see it." },
      },
      values: ({ name, params }) => ({ child: name, exam: str(params.label, "exam") }),
      sample: sampleOne({ label: "Half-yearly" }),
    },
    link: (ev) => (str(ev.params.examId) ? `/family/exam/${str(ev.params.examId)}` : "/family/exams"),
  },

  "homework.question": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    // Questions on any of their homework join: a busy evening is one row, and
    // the phone buzzes for it at most every half hour.
    targets: async (_ex, ev) =>
      ev.recipientUserId
        ? [{ userId: ev.recipientUserId, item: { sourceId: `${ev.sourceId}#${ev.id}`, label: str(ev.params.label, "homework") }, link: str(ev.params.link) || null }]
        : [],
    groupKey: (ev) => `homework.question:${istDate(ev.createdAt)}`,
    gap: { minutes: 30, across: "kind" },
    groupLink: (_ev, items) => {
      const ids = new Set(items.map((i) => i.sourceId.split("#")[0]!));
      return ids.size === 1 ? `/homework/comments?id=${[...ids][0]}` : "/homework";
    },
    text: {
      name: "Question on homework",
      about: "To the teacher, when a family asks about a homework. Several in a day join one notification, and the phone buzzes at most every 30 minutes.",
      fills: { homework: "The homework's title", student: "The student's name", count: "How many", list: "The homework titles, up to three and “and N more”" },
      cases: {
        one: { when: "One question", title: "New question on {homework}", body: "{student}'s family wrote to you." },
        many: { when: "Several on one homework", title: "{count} new questions on {homework}", body: "Families wrote to you." },
        many_homework: { when: "Several on different homework", title: "{count} new questions on homework", body: "{list}" },
      },
      pick: ({ count, labels }) => (count <= 1 ? "one" : new Set(labels).size > 1 ? "many_homework" : "many"),
      values: ({ count, labels, params }, f) => ({
        list: f.list([...new Set(labels)]),
        homework: str(params.label, "homework"),
        student: str(params.childName, "A student"),
        count: f.num(count),
      }),
      sample: { name: "", count: 2, labels: [], params: { label: "Maths worksheet", childName: "Aditi Das" } },
    },
    link: (ev) => str(ev.params.link) || null,
  },

  "homework.handed_in": {
    category: "staff",
    audience: "staff",
    delayMs: 2 * MIN,
    // A class of 40 would buzz 40 times: the count at the due time
    // (homework.due_count) is the buzz, this is only the list in the app.
    push: false,
    // One item per child, so a child sending again does not count twice.
    targets: async (_ex, ev) =>
      ev.recipientUserId
        ? [
            {
              userId: ev.recipientUserId,
              item: str(ev.params.saId) ? { sourceId: str(ev.params.saId), label: str(ev.params.childName, "A student") } : undefined,
            },
          ]
        : [],
    groupKey: (ev) => `homework.handed_in:${ev.sourceId}:${istDate(ev.createdAt)}`,
    text: {
      name: "Homework handed in",
      about: "In the teacher's list in the app as students send work or finish a quiz. The phone does not buzz for these.",
      fills: { homework: "The homework's title", student: "The student's name", count: "How many" },
      cases: {
        one: { when: "One student", title: "{count} handed in {homework}", body: "{student} sent their work." },
        many: { when: "Several", title: "{count} handed in {homework}", body: "Open to check their work." },
      },
      values: ({ count, params }, f) => ({
        homework: str(params.label, "homework"),
        student: str(params.childName, "A student"),
        count: f.num(count),
      }),
      sample: { name: "", count: 3, labels: ["Aditi Das", "Rahul Roy", "Sana Khan"], params: { label: "Maths worksheet", childName: "Aditi Das" } },
    },
    link: (ev) => str(ev.params.link) || null,
  },
} satisfies Record<string, KindDef>;

export const KINDS = { ...BASE_KINDS, ...MORE_KINDS, ...THIRD_KINDS, ...NOTICE_KINDS };

export type NotificationKind = keyof typeof KINDS;

export function kindDef(kind: string): KindDef | null {
  return (KINDS as Record<string, KindDef>)[kind] ?? null;
}

/** One row's title and body: the school's own words if it has them, else the built-in text. */
export function renderKind(kind: string, def: KindDef, input: RenderInput, school?: SchoolText | null) {
  return renderText(kind, def.text, input, school);
}

/** Used by tests and the sender: every kind's channel exists on the phone. */
export const CATEGORIES: NotificationCategory[] = ["attendance", "homework", "fees", "results", "account", "school", "staff"];
