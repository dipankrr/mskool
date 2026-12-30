import { db } from "@repo/db";
import { notices, staff } from "@repo/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { EventRow, KindDef, Target } from "./kinds";
import { permissionHolders } from "./kinds-more";

/**
 * Notices (ADR-119): the notice itself, replies and answers, and the approval
 * steps. The words are the school's own, so the title and first lines go on
 * the phone as written.
 */

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const MIN = 60_000;
const str = (v: unknown, fallback = ""): string => (typeof v === "string" && v ? v : fallback);
const rowsOf = <T>(r: unknown) => [...(r as Iterable<T>)];

/** Children of the notice's session it goes to. Shared with the reach count, so both always agree. */
export async function noticeStudents(
  ex: Executor,
  n: { schoolId: string; academicYearId: string; wholeSchool: boolean; classIds: string[]; sectionIds: string[] },
): Promise<string[]> {
  const uuids = (ids: string[]) => sql`ARRAY[${sql.join(ids.map((id) => sql`${id}`), sql`, `)}]::uuid[]`;
  const where = n.wholeSchool
    ? sql`true`
    : sql.join(
        [
          ...(n.classIds.length ? [sql`e.class_id = ANY(${uuids(n.classIds)})`] : []),
          ...(n.sectionIds.length ? [sql`e.section_id = ANY(${uuids(n.sectionIds)})`] : []),
          sql`false`,
        ],
        sql` OR `,
      );
  const r = await ex.execute(sql`
    SELECT DISTINCT e.student_id FROM student_enrollments e
    WHERE e.school_id = ${n.schoolId} AND e.academic_year_id = ${n.academicYearId}
      AND e.enrollment_status IN ('admitted', 'studying') AND (${where})`);
  return rowsOf<{ student_id: string }>(r).map((x) => x.student_id);
}

/** Staff working at the branch who can sign in: posted there, or holding a role there. */
export async function noticeStaff(ex: Executor, organizationId: string, schoolId: string): Promise<string[]> {
  const r = await ex.execute(sql`
    SELECT DISTINCT s.user_id FROM staff s
    WHERE s.organization_id = ${organizationId} AND s.user_id IS NOT NULL AND s.status IN ('active', 'on_leave')
      AND (s.school_id = ${schoolId} OR EXISTS (
        SELECT 1 FROM role_assignments a
        LEFT JOIN scope_nodes sn ON sn.id = a.scope_id
        WHERE a.user_id = s.user_id AND a.organization_id = s.organization_id AND a.revoked_at IS NULL
          AND (a.expires_at IS NULL OR a.expires_at > now()) AND a.scope_type <> 'org' AND sn.school_id = ${schoolId}))`);
  return rowsOf<{ user_id: string }>(r).map((x) => x.user_id);
}

async function liveNotice(ex: Executor, ev: EventRow) {
  if (!ev.sourceId) return null;
  const [n] = await ex.select().from(notices).where(and(eq(notices.id, ev.sourceId), eq(notices.status, "live")));
  return n ?? null;
}

const item = (ev: EventRow) => ({ sourceId: ev.sourceId!, label: str(ev.params.title, "A notice") });

const NOTICE_FILLS = { title: "The notice's title", text: "Its first lines", tag: "What it is about" };
const noticeValues = (params: Record<string, unknown>) => ({
  title: str(params.title, "New notice"),
  text: str(params.text),
  tag: str(params.tag, "Notice"),
});
const SAMPLE = { title: "School closed on Monday", text: "The school will stay closed on Monday for Saraswati Puja.", tag: "Holidays" };

export const NOTICE_KINDS = {
  "school.notice": {
    category: "school",
    audience: "family",
    // A moment to take it back before any phone buzzes.
    delayMs: MIN,
    onePushPerLogin: true,
    targets: async (ex, ev) => {
      const n = await liveNotice(ex, ev);
      if (!n?.toFamilies || !n.academicYearId) return [];
      const picked = rowsOf<{ class_id: string; section_id: string | null }>(
        await ex.execute(sql`SELECT class_id, section_id FROM notice_targets WHERE notice_id = ${n.id}`),
      );
      const ids = await noticeStudents(ex, {
        schoolId: n.schoolId,
        academicYearId: n.academicYearId,
        wholeSchool: n.wholeSchool,
        classIds: picked.filter((p) => !p.section_id).map((p) => p.class_id),
        sectionIds: picked.flatMap((p) => (p.section_id ? [p.section_id] : [])),
      });
      return ids.map((studentId) => ({ studentId, item: item(ev) }));
    },
    text: {
      name: "Notice to families",
      about: "To the families you chose, a minute after a notice is sent.",
      fills: { ...NOTICE_FILLS, child: "The child's first name" },
      cases: { one: { when: "Always", title: "{title}", body: "{text}" } },
      values: ({ name, params }) => ({ ...noticeValues(params), child: name || "Your child" }),
      sample: { name: "Aditi", count: 1, labels: [], params: SAMPLE },
    },
    link: (ev) => `/family/notice/${ev.sourceId}`,
  },

  "staff.notice": {
    category: "staff",
    audience: "staff",
    delayMs: MIN,
    targets: async (ex, ev) => {
      const n = await liveNotice(ex, ev);
      if (!n?.toStaff) return [];
      return (await noticeStaff(ex, n.organizationId, n.schoolId))
        .filter((userId) => userId !== n.createdBy)
        .map((userId) => ({ userId, item: item(ev) }));
    },
    text: {
      name: "Notice to staff",
      about: "To everyone working at the branch, a minute after a notice to staff is sent.",
      fills: NOTICE_FILLS,
      cases: { one: { when: "Always", title: "{title}", body: "{text}" } },
      values: ({ params }) => noticeValues(params),
      sample: { name: "", count: 1, labels: [], params: SAMPLE },
    },
    link: (ev) => `/notices/${ev.sourceId}`,
  },

  // `sourceId` is the notice; each item is one conversation.
  "staff.notice_reply": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (_ex, ev): Promise<Target[]> =>
      ev.recipientUserId
        ? [{ userId: ev.recipientUserId, item: { sourceId: str(ev.params.threadId, ev.id), label: str(ev.params.from, "Someone") } }]
        : [],
    groupKey: (ev) => `notice-reply:${ev.sourceId}`,
    text: {
      name: "Reply to your notice",
      about: "To the person who wrote a notice, when a family or a staff member replies to it.",
      fills: { from: "Who replied (the first)", title: "The notice's title", count: "How many replied", list: "Who, up to three and “and N more”" },
      cases: {
        one: { when: "One reply", title: "{from} replied", body: "To “{title}”" },
        many: { when: "Several", title: "{count} replies to “{title}”", body: "{list}" },
      },
      values: ({ count, labels, params }, f) => ({
        from: labels[0] ?? str(params.from, "Someone"),
        title: str(params.title, "your notice"),
        count: f.num(count),
        list: f.list(labels),
      }),
      sample: { name: "", count: 1, labels: ["Aditi's family"], params: SAMPLE },
    },
    link: (ev) => `/notices/${ev.sourceId}?tab=replies`,
  },

  "school.notice_answer": {
    category: "school",
    audience: "family",
    delayMs: 0,
    text: {
      name: "Answer to a family's reply",
      about: "To the family, when the school answers their reply to a notice.",
      fills: { title: "The notice's title", child: "The child's first name" },
      cases: { one: { when: "Always", title: "The school wrote back", body: "About “{title}”" } },
      values: ({ name, params }) => ({ title: str(params.title, "a notice"), child: name || "Your child" }),
      sample: { name: "Aditi", count: 1, labels: [], params: SAMPLE },
    },
    link: (ev) => `/family/notice/${ev.sourceId}`,
  },

  "staff.notice_answer": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    text: {
      name: "Answer to a staff reply",
      about: "To the staff member, when their reply to a notice is answered.",
      fills: { title: "The notice's title" },
      cases: { one: { when: "Always", title: "Your reply was answered", body: "About “{title}”" } },
      values: ({ params }) => ({ title: str(params.title, "a notice") }),
      sample: { name: "", count: 1, labels: [], params: SAMPLE },
    },
    link: (ev) => `/notices/${ev.sourceId}`,
  },

  "staff.notice_waiting": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    targets: async (ex, ev) => {
      if (!ev.sourceId) return [];
      const [n] = await ex.select({ by: notices.createdBy }).from(notices).where(and(eq(notices.id, ev.sourceId), eq(notices.status, "waiting")));
      if (!n) return [];
      return (await permissionHolders(ex, ev.organizationId, ev.schoolId, "announcement:publish"))
        .filter((userId) => userId !== n.by)
        .map((userId) => ({ userId, item: item(ev) }));
    },
    text: {
      name: "Notice waiting for approval",
      about: "To staff who can approve notices, when a teacher's notice is waiting (only if approval is on).",
      fills: { title: "The notice's title", from: "Who wrote it" },
      cases: { one: { when: "Always", title: "{from}'s notice needs your approval", body: "{title}" } },
      values: ({ params }) => ({ title: str(params.title, "A notice"), from: str(params.from, "A teacher") }),
      sample: { name: "", count: 1, labels: [], params: { ...SAMPLE, from: "Ritika Sen" } },
    },
    link: (ev) => `/notices/${ev.sourceId}`,
  },

  "staff.notice_decided": {
    category: "staff",
    audience: "staff",
    delayMs: 0,
    text: {
      name: "Your notice was approved or sent back",
      about: "To the writer, when their notice is approved or sent back for a change.",
      fills: { title: "The notice's title", note: "What the approver asked to change" },
      cases: {
        approved: { when: "Approved", title: "Your notice was approved", body: "{title}" },
        returned: { when: "Sent back", title: "Your notice needs a change", body: "{title}: {note}" },
      },
      pick: ({ params }) => (params.returned ? "returned" : "approved"),
      values: ({ params }) => ({ title: str(params.title, "Your notice"), note: str(params.note) }),
      sample: { name: "", count: 1, labels: [], params: SAMPLE },
    },
    link: (ev) => `/notices/${ev.sourceId}`,
  },
} satisfies Record<string, KindDef>;

/** Kept for the settings screen's order: staff names come from the staff record. */
export async function staffNameOf(ex: Executor, organizationId: string, userId: string): Promise<string | null> {
  const [s] = await ex
    .select({ firstName: staff.firstName, lastName: staff.lastName })
    .from(staff)
    .where(and(eq(staff.organizationId, organizationId), eq(staff.userId, userId)));
  return s ? [s.firstName, s.lastName].filter(Boolean).join(" ") : null;
}
