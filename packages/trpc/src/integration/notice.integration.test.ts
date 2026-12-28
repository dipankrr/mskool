import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * NOTICES (ADR-119), against real Postgres through the router: who may write
 * to whom, who can read it, approval, taking back, editing after it went out,
 * replies, retried taps, and what lands in the inboxes.
 */

import { db } from "@repo/db";
import {
  noticeMessages,
  notices,
  notificationEvents,
  notifications,
  orgRolePermissions,
  schools,
  studentPortalAccess,
} from "@repo/db/schema";
import { invalidateOrgAuthCache } from "@repo/authz";
import { notificationService, storageService } from "@repo/services";
import { and, eq, inArray, sql } from "drizzle-orm";

import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

type Call = (path: string, input?: unknown) => Promise<any>;
function makeCaller(userId: string): Call {
  const inner = (appRouter as unknown as { createCaller: (ctx: unknown) => Record<string, unknown> }).createCaller({
    db,
    session: { user: { id: userId } },
    req: { headers: {} },
    res: {},
  });
  return (path, input) => path.split(".").reduce<any>((acc, key) => acc?.[key], inner)(input);
}
async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

const NOBODY = { toFamilies: false, toStaff: false, wholeSchool: false, classIds: [] as string[], sectionIds: [] as string[] };

describe("notices", () => {
  let w: IntegrationWorld;
  let admin: Call;
  let teacher: Call;
  let family: Call;
  let at: { organizationId: string; schoolId: string };
  const made: string[] = [];

  const draft = (over: Record<string, unknown> = {}) => ({
    ...at,
    clientKey: randomUUID(),
    tag: "academics",
    title: "Bring colour pencils",
    body: "Please send\ncolour pencils tomorrow.",
    repliesOn: true,
    files: [],
    audience: { ...NOBODY, toFamilies: true, sectionIds: [w.section6aId] },
    publishAt: null,
    ...over,
  });
  const words = (id: string, over: Record<string, unknown> = {}) => {
    const { clientKey: _k, audience: _a, publishAt: _p, ...rest } = draft();
    return { ...rest, noticeId: id, ...over };
  };
  const send = async (by: Call, over: Record<string, unknown> = {}) => {
    const r = await by("notice.create", draft(over));
    made.push(r.id);
    return r as { id: string; state: string };
  };
  const portalIds = async (studentId = w.ownedStudentId): Promise<string[]> =>
    (await family("portalNotice.list", { studentId })).rows.map((r: { id: string }) => r.id);
  const setApproval = (on: boolean) => admin("notice.setApproval", { ...at, on });
  const inbox = (kind: string, id: string) =>
    db.select().from(notifications).where(and(eq(notifications.kind, kind), sql`${notifications.link} LIKE ${`%${id}%`}`));
  /** Runs this notice's own events now, and nobody else's. */
  const deliver = async (id: string) => {
    const due = await db.select().from(notificationEvents).where(and(eq(notificationEvents.sourceId, id), eq(notificationEvents.status, "pending")));
    for (const e of due) {
      await db.transaction(async (tx) => {
        const n = await notificationService.fanOut(tx, e);
        await tx.update(notificationEvents).set({ status: n ? "done" : "cancelled", processedAt: new Date() }).where(eq(notificationEvents.id, e.id));
      });
    }
  };

  beforeAll(async () => {
    w = await buildWorld();
    at = { organizationId: w.orgAId, schoolId: w.schoolA1Id };
    admin = makeCaller(w.users.adminA);
    teacher = makeCaller(w.users.teacherC6);
    family = makeCaller(w.users.parent);
    await setApproval(false);
  });

  afterAll(async () => {
    await db.update(schools).set({ noticeApproval: false }).where(eq(schools.id, w.schoolA1Id));
    if (made.length) await db.delete(notificationEvents).where(inArray(notificationEvents.sourceId, made));
  });

  it("offers a teacher only what they cover", async () => {
    const all = await admin("notice.options", at);
    expect(all).toMatchObject({ mayWholeSchool: true, mayStaff: true, needsApproval: false, hasSession: true });
    const own = await teacher("notice.options", at);
    expect(own).toMatchObject({ mayWholeSchool: false, mayStaff: false, needsApproval: false });
    expect(own.classes.map((c: { id: string }) => c.id)).toEqual([w.class6Id]);
    expect(all.classes.length).toBeGreaterThan(own.classes.length);
  });

  it("refuses the whole notice when one class isn't theirs", async () => {
    const to = (a: Record<string, unknown>) => code(teacher("notice.create", draft({ audience: { ...NOBODY, toFamilies: true, ...a } })));
    expect(await to({ sectionIds: [w.section6aId], classIds: [w.class7Id] })).toBe("BAD_REQUEST");
    expect(await to({ classIds: [w.class7Id] })).toBe("BAD_REQUEST");
    expect(await to({ wholeSchool: true })).toBe("BAD_REQUEST");
    expect(await to({ toStaff: true, sectionIds: [w.section6aId] })).toBe("BAD_REQUEST");
    expect(await to({ sectionIds: [] })).toBe("BAD_REQUEST");
    // A section of another organisation, even for the admin.
    expect(await code(admin("notice.create", draft({ audience: { ...NOBODY, toFamilies: true, sectionIds: [w.sectionB1Id] } })))).toBe("BAD_REQUEST");
    expect(await code(admin("notice.create", { ...draft(), schoolId: w.schoolB1Id }))).toBe("FORBIDDEN");
  });

  it("goes to the family of the chosen section and to nobody else", async () => {
    const mine = await send(teacher);
    expect(mine.state).toBe("sent");
    const other = await send(admin, { audience: { ...NOBODY, toFamilies: true, classIds: [w.class7Id] } });
    const everyone = await send(admin, { audience: { ...NOBODY, toFamilies: true, wholeSchool: true }, tag: "holidays" });
    const staffOnly = await send(admin, { audience: { ...NOBODY, toStaff: true } });
    const ids = await portalIds();
    expect(ids).toContain(mine.id);
    expect(ids).toContain(everyone.id);
    expect(ids).not.toContain(other.id);
    expect(ids).not.toContain(staffOnly.id);
    const get = (noticeId: string, studentId = w.ownedStudentId) => code(family("portalNotice.get", { studentId, noticeId }));
    expect(await get(mine.id)).toBe("OK");
    expect(await get(other.id)).toBe("NOT_FOUND");
    expect(await get(staffOnly.id)).toBe("NOT_FOUND");
    expect(await get(mine.id, w.ungrantedStudentId)).toBe("NOT_FOUND");
    const only = await family("portalNotice.list", { studentId: w.ownedStudentId, tag: "holidays" });
    expect(only.rows.every((r: { tag: string }) => r.tag === "holidays")).toBe(true);
    expect(only.tags).toEqual(expect.arrayContaining(["academics", "holidays"]));

    // The teacher of class 6 sees what class 6, everyone and staff got, not class 7's.
    const seen = (await teacher("notice.list", at)).rows.map((r: { id: string }) => r.id);
    expect(seen).toEqual(expect.arrayContaining([mine.id, everyone.id, staffOnly.id]));
    expect(seen).not.toContain(other.id);
    expect(await code(teacher("notice.get", { ...at, noticeId: other.id }))).toBe("NOT_FOUND");
  });

  it("a Send that arrives twice makes one notice and one announcement", async () => {
    const input = draft();
    const [a, b] = await Promise.all([teacher("notice.create", input), teacher("notice.create", input)]);
    made.push(a.id);
    expect(b.id).toBe(a.id);
    const again = await teacher("notice.create", input);
    expect(again.id).toBe(a.id);
    expect(await db.select().from(notificationEvents).where(eq(notificationEvents.sourceId, a.id))).toHaveLength(1);
  });

  it("puts it in the family inbox once, rewords it on an edit, removes it when taken back", async () => {
    const n = await send(teacher, { title: "Class picnic", body: "On Friday." });
    await deliver(n.id);
    const rows = await inbox("school.notice", n.id);
    const mine = rows.filter((r) => r.studentId === w.ownedStudentId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: "Class picnic", body: "On Friday.", category: "school", link: `/family/notice/${n.id}` });

    expect(await code(teacher("notice.update", words(n.id, { audience: { ...NOBODY, toFamilies: true, sectionIds: [w.section6bId] } })))).toBe("CONFLICT");
    await teacher("notice.update", words(n.id, { title: "Class picnic moved", body: "On Saturday." }));
    const [after] = (await inbox("school.notice", n.id)).filter((r) => r.studentId === w.ownedStudentId);
    expect(after).toMatchObject({ id: mine[0]!.id, title: "Class picnic moved", body: "On Saturday." });
    expect(after!.updatedAt.getTime()).toBe(mine[0]!.updatedAt.getTime());
    expect(await family("portalNotice.get", { studentId: w.ownedStudentId, noticeId: n.id })).toMatchObject({ edited: true, title: "Class picnic moved" });

    await teacher("notice.takeBack", { ...at, noticeId: n.id });
    expect(await inbox("school.notice", n.id)).toHaveLength(0);
    expect(await portalIds()).not.toContain(n.id);
    expect(await code(family("portalNotice.reply", { studentId: w.ownedStudentId, noticeId: n.id, clientKey: randomUUID(), body: "Ok" }))).toBe("NOT_FOUND");
    expect(await code(teacher("notice.update", words(n.id)))).toBe("CONFLICT");
  });

  it("a notice set for later stays hidden, and can still change completely", async () => {
    const later = new Date(Date.now() + 3 * 3600_000).toISOString();
    const n = await send(teacher, { publishAt: later });
    expect(n.state).toBe("scheduled");
    expect(await portalIds()).not.toContain(n.id);
    const pending = () => db.select().from(notificationEvents).where(and(eq(notificationEvents.sourceId, n.id), eq(notificationEvents.status, "pending")));
    expect((await pending())[0]!.sendAfter.toISOString()).toBe(later);
    // Words only: the time stays.
    expect((await teacher("notice.update", words(n.id, { title: "New words" }))).state).toBe("scheduled");
    expect(await pending()).toHaveLength(1);
    expect((await pending())[0]!.sendAfter.toISOString()).toBe(later);
    // Send it now, to 6 B instead.
    const now = await teacher("notice.update", words(n.id, { audience: { ...NOBODY, toFamilies: true, sectionIds: [w.section6bId] }, publishAt: null }));
    expect(now.state).toBe("sent");
    expect(await pending()).toHaveLength(1);
    const d = await teacher("notice.get", { ...at, noticeId: n.id });
    expect(d.picked).toEqual({ classIds: [], sectionIds: [w.section6bId] });
    expect(await code(teacher("notice.create", draft({ publishAt: new Date(Date.now() - 3600_000).toISOString() })))).toBe("BAD_REQUEST");
  });

  it("approval: a teacher's notice waits, the office's doesn't", async () => {
    await setApproval(true);
    try {
      expect((await teacher("notice.options", at)).needsApproval).toBe(true);
      const direct = await send(admin);
      expect(direct.state).toBe("sent");
      const n = await send(teacher);
      expect(n.state).toBe("waiting");
      expect(await portalIds()).not.toContain(n.id);
      expect((await admin("notice.counts", at)).toApprove).toBeGreaterThan(0);
      expect((await teacher("notice.counts", at)).toApprove).toBe(0);
      expect(await code(teacher("notice.approve", { ...at, noticeId: n.id }))).toBe("FORBIDDEN");

      await admin("notice.sendBack", { ...at, noticeId: n.id, note: "Say which day." });
      expect(await teacher("notice.get", { ...at, noticeId: n.id })).toMatchObject({ state: "returned", returnNote: "Say which day.", may: { edit: true } });
      expect((await teacher("notice.update", words(n.id, { body: "Tomorrow, Tuesday." }))).state).toBe("waiting");
      // The approver fixes a word: still waiting until approved.
      expect((await admin("notice.update", words(n.id, { title: "Colour pencils" }))).state).toBe("waiting");

      const both = await Promise.all([code(admin("notice.approve", { ...at, noticeId: n.id })), code(admin("notice.approve", { ...at, noticeId: n.id }))]);
      expect(both.sort()).toEqual(["CONFLICT", "OK"]);
      expect(await portalIds()).toContain(n.id);
      expect(await db.select().from(notificationEvents).where(and(eq(notificationEvents.sourceId, n.id), eq(notificationEvents.kind, "school.notice")))).toHaveLength(1);
      // Approved words can't be swapped for others.
      expect(await teacher("notice.get", { ...at, noticeId: n.id })).toMatchObject({ may: { edit: false, takeBack: true } });
      expect(await code(teacher("notice.update", words(n.id, { body: "Something else" })))).toBe("CONFLICT");
    } finally {
      await setApproval(false);
    }
    expect(await code(teacher("notice.setApproval", { ...at, on: true }))).toBe("FORBIDDEN");
  });

  it("replies: private to the child's family and the school, answered both ways", async () => {
    const n = await send(teacher);
    const key = randomUUID();
    const reply = { studentId: w.ownedStudentId, noticeId: n.id, clientKey: key, body: "Which colours?" };
    await Promise.all([family("portalNotice.reply", reply), family("portalNotice.reply", reply)]);
    const [t] = await teacher("notice.threads", { ...at, noticeId: n.id });
    expect(t).toMatchObject({ from: "family", needsAnswer: true, lastBody: "Which colours?" });
    expect(t.messages).toHaveLength(1);
    expect((await teacher("notice.counts", at)).needAnswer).toBeGreaterThan(0);
    expect((await teacher("notice.list", { ...at, view: "need_answer" })).rows.map((r: { id: string }) => r.id)).toContain(n.id);

    await teacher("notice.answer", { ...at, threadId: t.id, clientKey: randomUUID(), body: "Any twelve." });
    const d = await family("portalNotice.get", { studentId: w.ownedStudentId, noticeId: n.id });
    expect(d.messages.map((m: { fromSchool: boolean }) => m.fromSchool)).toEqual([false, true]);
    expect(d.answered).toBe(true);
    expect((await teacher("notice.threads", { ...at, noticeId: n.id }))[0].needsAnswer).toBe(false);
    await deliver(n.id);
    expect((await inbox("staff.notice_reply", n.id))[0]).toMatchObject({ userId: w.users.teacherC6, count: 1 });
    expect((await inbox("school.notice_answer", n.id)).map((r) => r.studentId)).toEqual([w.ownedStudentId]);

    // Someone who neither wrote it nor approves can't read the replies.
    const office = await send(admin, { audience: { ...NOBODY, toFamilies: true, wholeSchool: true } });
    await family("portalNotice.reply", { ...reply, noticeId: office.id, clientKey: randomUUID() });
    expect(await code(teacher("notice.threads", { ...at, noticeId: office.id }))).toBe("NOT_FOUND");
    expect((await teacher("notice.get", { ...at, noticeId: office.id })).replies).toBeNull();
    const [ot] = await admin("notice.threads", { ...at, noticeId: office.id });
    expect(await code(teacher("notice.answer", { ...at, threadId: ot.id, clientKey: randomUUID(), body: "Hi" }))).toBe("NOT_FOUND");
    await admin("notice.markAnswered", { ...at, threadId: ot.id });
    expect((await admin("notice.threads", { ...at, noticeId: office.id }))[0].needsAnswer).toBe(false);
  });

  it("replies off: refused for families and staff; turning them off keeps what was said", async () => {
    const quiet = await send(admin, { repliesOn: false, audience: { ...NOBODY, toFamilies: true, toStaff: true, wholeSchool: true } });
    expect((await family("portalNotice.get", { studentId: w.ownedStudentId, noticeId: quiet.id })).mayReply).toBe(false);
    expect(await code(family("portalNotice.reply", { studentId: w.ownedStudentId, noticeId: quiet.id, clientKey: randomUUID(), body: "Hi" }))).toBe("CONFLICT");
    expect(await code(teacher("notice.reply", { ...at, noticeId: quiet.id, clientKey: randomUUID(), body: "Hi" }))).toBe("CONFLICT");

    const open = await send(admin, { audience: { ...NOBODY, toStaff: true } });
    const said = await teacher("notice.reply", { ...at, noticeId: open.id, clientKey: randomUUID(), body: "I will be late" });
    expect(said).toHaveLength(1);
    expect(await code(admin("notice.reply", { ...at, noticeId: open.id, clientKey: randomUUID(), body: "Me too" }))).toBe("CONFLICT");
    expect((await admin("notice.threads", { ...at, noticeId: open.id }))[0]).toMatchObject({ from: "staff", needsAnswer: true });
    await admin("notice.update", words(open.id, { repliesOn: false }));
    const d = await teacher("notice.get", { ...at, noticeId: open.id });
    expect(d.may.reply).toBe(false);
    expect(d.myMessages).toHaveLength(1);
  });

  it("stops a flood of replies", async () => {
    const n = await send(admin, { audience: { ...NOBODY, toFamilies: true, wholeSchool: true } });
    const say = () => code(family("portalNotice.reply", { studentId: w.ownedStudentId, noticeId: n.id, clientKey: randomUUID(), body: "Hello" }));
    const all: string[] = [];
    for (let i = 0; i < 21; i++) all.push(await say());
    expect(all.filter((c) => c === "OK")).toHaveLength(20);
    expect(all.at(-1)).toBe("CONFLICT");
  });

  it("a file belongs to one notice, and leaves with it", async () => {
    const make = async () => {
      const [t] = await admin("notice.fileUpload", { ...at, files: [{ contentType: "application/pdf", sizeBytes: 1000 }] });
      return t.objectId as string;
    };
    let objectId: string;
    try {
      objectId = await make();
    } catch {
      return; // No bucket on this machine: storage.integration covers the bytes.
    }
    // Not uploaded yet, so it can't be used.
    expect(await code(admin("notice.create", draft({ files: [{ objectId, name: "Routine.pdf" }] })))).toBe("BAD_REQUEST");
    await db.execute(sql`UPDATE storage_objects SET status = 'ready', content_type = 'application/pdf', path = 'x/display.pdf',
      variants = '[{"name":"display","path":"x/display.pdf","contentType":"application/pdf","sizeBytes":1000,"width":0,"height":0}]'::jsonb WHERE id = ${objectId}`);
    const n = await send(admin, { audience: { ...NOBODY, toFamilies: true, wholeSchool: true }, files: [{ objectId, name: "Routine.pdf" }] });
    const d = await family("portalNotice.get", { studentId: w.ownedStudentId, noticeId: n.id });
    expect(d.files).toEqual([expect.objectContaining({ kind: "pdf", name: "Routine.pdf", thumbUrl: null })]);
    expect(await code(admin("notice.create", draft({ files: [{ objectId, name: "Again.pdf" }] })))).toBe("BAD_REQUEST");
    await admin("notice.update", words(n.id, { files: [] }));
    expect((await storageService.getMeta(w.orgAId, objectId))!.status).toBe("deleted");
  });

  it("a role without the right can't write, and every message has one author", async () => {
    const drop = and(eq(orgRolePermissions.organizationId, w.orgAId), eq(orgRolePermissions.roleType, "class_teacher"), eq(orgRolePermissions.permission, "announcement:create"));
    await db.delete(orgRolePermissions).where(drop);
    await invalidateOrgAuthCache(w.orgAId);
    try {
      expect(await code(teacher("notice.create", draft()))).toBe("FORBIDDEN");
      expect(await code(teacher("notice.list", at))).toBe("OK");
    } finally {
      await db.insert(orgRolePermissions).values({ organizationId: w.orgAId, roleType: "class_teacher", permission: "announcement:create" }).onConflictDoNothing();
      await invalidateOrgAuthCache(w.orgAId);
    }
    expect(await db.select().from(noticeMessages).where(sql`author_user_id IS NULL`)).toHaveLength(0);
    expect(await db.select().from(notices).where(and(inArray(notices.id, made), eq(notices.status, "waiting")))).toHaveLength(0);
    expect((await db.select().from(studentPortalAccess).limit(1)).length).toBe(1);
  });
});
