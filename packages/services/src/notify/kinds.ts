import { db } from "@repo/db";
import { assignments, dailyAttendanceStatus, studentAssignments, studentEnrollments } from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { istDate, shortDay } from "./time";
import { MORE_KINDS } from "./kinds-more";

/**
 * THE KIND LIST. Adding a notification is one entry here plus one `emit` call
 * where it happens. Push text never carries marks or amounts: lock screens
 * are public.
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
  item?: { sourceId: string; label: string };
  link?: string | null;
};

export type RenderInput = {
  /** The child's first name (family kinds). */
  name: string;
  /** How many items the row now holds (1 when not grouped). */
  count: number;
  /** Every item's label, oldest first. */
  labels: string[];
  params: Record<string, unknown>;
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
  render: (input: RenderInput) => { title: string; body: string };
  /** Where a tap opens. A grouped row with several items opens `groupLink` instead. */
  link: (ev: EventRow, target: Target) => string | null;
  groupLink?: string;
};

const MIN = 60_000;

const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v ? v : fallback);

function listLabels(labels: string[]): string {
  if (labels.length <= 3) return labels.join(", ");
  return `${labels.slice(0, 3).join(", ")} and ${labels.length - 3} more`;
}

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
    render: ({ name, params }) => ({
      title: `${name} was marked absent today`,
      body: `Marked absent on ${shortDay(str(params.date))}. Contact the school if this is wrong.`,
    }),
    link: () => "/family/attendance",
  },

  "attendance.corrected": {
    category: "attendance",
    audience: "family",
    delayMs: 0,
    render: ({ name, params }) => ({
      title: `${name} is marked present`,
      body: `The absent mark for ${shortDay(str(params.date))} was corrected.`,
    }),
    link: () => "/family/attendance",
  },

  "homework.given": {
    category: "homework",
    audience: "family",
    // The teacher's Give toast offers Undo; most undos happen in seconds.
    delayMs: 2 * MIN,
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
    render: ({ name, count, labels }) =>
      count === 1
        ? { title: `New homework for ${name}`, body: labels[0] ?? "Open to see it." }
        : { title: `${count} new homework for ${name}`, body: listLabels(labels) },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "homework.checked": {
    category: "homework",
    audience: "family",
    delayMs: 2 * MIN,
    targets: async (_ex, ev) => {
      const entries = (ev.params.entries as { studentId: string; saId: string }[] | undefined) ?? [];
      const label = str(ev.params.label, "Homework");
      return entries.map((e) => ({
        studentId: e.studentId,
        item: { sourceId: e.saId, label },
        link: `/family/homework/${e.saId}`,
      }));
    },
    groupKey: (ev) => `homework.checked:${istDate(ev.createdAt)}`,
    render: ({ name, count, labels }) =>
      count === 1
        ? { title: `${name}'s homework is checked`, body: labels[0] ?? "Open to see what the teacher said." }
        : { title: `${count} homework checked for ${name}`, body: listLabels(labels) },
    link: (_ev, t) => t.link ?? "/family/homework",
    groupLink: "/family/homework",
  },

  "homework.redo": {
    category: "homework",
    audience: "family",
    delayMs: 2 * MIN,
    render: ({ name, params }) => ({
      title: `${name}'s homework was sent back`,
      body: `${str(params.label, "Homework")}: the teacher asked for it again.`,
    }),
    link: (ev) => (ev.sourceId ? `/family/homework/${ev.sourceId}` : "/family/homework"),
  },

  "fees.received": {
    category: "fees",
    audience: "family",
    delayMs: 0,
    render: ({ name }) => ({
      title: `Payment received for ${name}`,
      body: "The school has recorded your fee payment. Open to see the receipt.",
    }),
    link: (ev) => (ev.sourceId ? `/family/payment/${ev.sourceId}` : "/family/fees"),
  },

  "results.published": {
    category: "results",
    audience: "family",
    delayMs: 0,
    targets: async (_ex, ev) =>
      ((ev.params.studentIds as string[] | undefined) ?? []).map((studentId) => ({ studentId })),
    render: ({ name, params }) => ({
      title: `${name}'s ${str(params.label, "result")} result is out`,
      body: "Open the app to see it.",
    }),
    link: (ev) => (str(ev.params.examId) ? `/family/exam/${str(ev.params.examId)}` : "/family/exams"),
  },

  "homework.question": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    groupKey: (ev) => `homework.question:${ev.sourceId}:${istDate(ev.createdAt)}`,
    render: ({ count, params }) => ({
      title: count === 1 ? `New question on ${str(params.label, "homework")}` : `${count} new questions on ${str(params.label, "homework")}`,
      body: count === 1 ? `${str(params.childName, "A student")}'s family wrote to you.` : "Families wrote to you.",
    }),
    link: (ev) => str(ev.params.link) || null,
  },

  "homework.handed_in": {
    category: "staff",
    audience: "staff",
    delayMs: 10 * MIN,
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
    render: ({ count, params }) => ({
      title: `${count} handed in ${str(params.label, "homework")}`,
      body: count === 1 ? `${str(params.childName, "A student")} sent their work.` : "Open to check their work.",
    }),
    link: (ev) => str(ev.params.link) || null,
  },
} satisfies Record<string, KindDef>;

export const KINDS = { ...BASE_KINDS, ...MORE_KINDS };

export type NotificationKind = keyof typeof KINDS;

export function kindDef(kind: string): KindDef | null {
  return (KINDS as Record<string, KindDef>)[kind] ?? null;
}

/** Used by tests and the sender: every kind's channel exists on the phone. */
export const CATEGORIES: NotificationCategory[] = ["attendance", "homework", "fees", "results", "account", "school", "staff"];
