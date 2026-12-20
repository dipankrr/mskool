import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { db } from "@repo/db";
import {
  notificationEvents,
  notificationSeen,
  notifications,
  pushDeliveries,
  pushDevices,
  studentPortalAccess,
  students,
} from "@repo/db/schema";
import { notificationService } from "@repo/services";

import { appRouter } from "../router";
import { buildWorld, findOrCreateUser, type IntegrationWorld } from "./world";

/**
 * NOTIFICATIONS (plan: .kilo/plans/2026-11-09-notifications.md), against the
 * dev database, through the real router.
 *
 * FIXTURE ISOLATION. Other suites and agents write notification events to
 * the same database at the same time, so this file never runs tick() or
 * processDueEvents(): it fans out ITS OWN event rows by hand. Its people are
 * its own (users `ntf-itg-*`, students `NTF-ITG-*` in org A of the shared
 * world), and the clean-up at either end touches only rows that hang off
 * them. Two calls are global by nature and are run anyway, because in dev
 * their effect on other rows is the effect they are built to have:
 * sendDuePushes() (claims every due delivery; with sending off, every one is
 * marked `skipped`) and cleanup() (removes only rows already past their
 * keep time).
 */

type Call = (path: string, input?: unknown) => Promise<any>;

function makeCaller(userId: string): Call {
  const inner = (appRouter as unknown as {
    createCaller: (ctx: unknown) => Record<string, unknown>;
  }).createCaller({ db, session: { user: { id: userId } }, req: { headers: {} }, res: {} });
  return (path, input) => {
    const fn = path.split(".").reduce<any>((acc, key) => acc?.[key], inner);
    return fn(input);
  };
}

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

/**
 * The services package's parsed env, to turn sending on for one test.
 * Imported by URL because this package's rootDir stops a static import; it
 * is the same module instance @repo/services uses (the test checks that the
 * fake Expo was really called).
 */
async function servicesEnv(): Promise<{ PUSH_ENABLED: "true" | "false" }> {
  const url = pathToFileURL(resolve(__dirname, "../../../services/src/env.ts")).href;
  return ((await import(/* @vite-ignore */ url)) as { env: { PUSH_ENABLED: "true" | "false" } }).env;
}

type EventRow = typeof notificationEvents.$inferSelect;

const DAY = 24 * 60 * 60 * 1000;
const RUN = randomUUID().slice(0, 8);
const KEY = (name: string) => `ntf-itg:${RUN}:${name}`;
const token = (name: string) => `ExponentPushToken[ntf-itg-${name}-0000000000]`;

describe("notifications: inbox, fan-out and phones", () => {
  let w: IntegrationWorld;
  let childA: string;
  let childB: string;
  let childC: string; // no family login at all
  const u = { parentA: "", parentB: "", parentR: "", staffX: "", staffY: "" };
  let myUsers: string[] = [];
  let myStudents: string[] = [];

  async function findOrCreateStudent(admissionNumber: string, firstName: string): Promise<string> {
    const [existing] = await db.select().from(students).where(eq(students.admissionNumber, admissionNumber));
    if (existing) return existing.id;
    const [made] = await db
      .insert(students)
      .values({
        organizationId: w.orgAId,
        schoolId: w.schoolA1Id,
        admissionNumber,
        firstName,
        lastName: "Ntf",
        dateOfBirth: "2014-05-01",
        gender: "female",
      })
      .returning();
    return made!.id;
  }

  async function setAccess(userId: string, studentId: string, isActive: boolean) {
    const [row] = await db
      .select()
      .from(studentPortalAccess)
      .where(and(eq(studentPortalAccess.userId, userId), eq(studentPortalAccess.studentId, studentId)));
    if (row) await db.update(studentPortalAccess).set({ isActive }).where(eq(studentPortalAccess.id, row.id));
    else await db.insert(studentPortalAccess).values({ userId, studentId, isActive });
  }

  /** Everything this file ever made that is not a person: inbox, phones, events, seen marks. */
  async function clearMine() {
    await db
      .delete(notifications)
      .where(or(inArray(notifications.studentId, myStudents), inArray(notifications.userId, myUsers)));
    await db.delete(pushDeliveries).where(inArray(pushDeliveries.userId, myUsers));
    await db.delete(pushDevices).where(or(inArray(pushDevices.userId, myUsers), like(pushDevices.token, "ExponentPushToken[ntf-itg-%")));
    await db
      .delete(notificationEvents)
      .where(
        or(
          inArray(notificationEvents.studentId, myStudents),
          inArray(notificationEvents.recipientUserId, myUsers),
          like(notificationEvents.dedupeKey, "ntf-itg:%"),
        ),
      );
    await db.delete(notificationSeen).where(inArray(notificationSeen.userId, myUsers));
  }

  /** An event row as the table holds it, never inserted: fanOut only reads it. */
  function handEvent(over: Partial<EventRow> & Pick<EventRow, "kind">): EventRow {
    const now = new Date();
    return {
      id: randomUUID(),
      organizationId: w.orgAId,
      schoolId: w.schoolA1Id,
      studentId: null,
      recipientUserId: null,
      sourceId: null,
      params: {},
      dedupeKey: null,
      sendAfter: now,
      status: "pending",
      attempts: 0,
      lastError: null,
      processedAt: null,
      createdAt: now,
      ...over,
    };
  }

  const fanOut = (row: EventRow) => db.transaction((tx) => notificationService.fanOut(tx, row));

  const familyRows = (studentId: string) =>
    db.select().from(notifications).where(and(eq(notifications.audience, "family"), eq(notifications.studentId, studentId)));

  const deliveriesOf = (notificationId: string) =>
    db
      .select({ d: pushDeliveries, token: pushDevices.token })
      .from(pushDeliveries)
      .innerJoin(pushDevices, eq(pushDevices.id, pushDeliveries.deviceId))
      .where(eq(pushDeliveries.notificationId, notificationId));

  beforeAll(async () => {
    w = await buildWorld();
    u.parentA = (await findOrCreateUser("ntf-itg-parent-a")).id;
    u.parentB = (await findOrCreateUser("ntf-itg-parent-b")).id;
    u.parentR = (await findOrCreateUser("ntf-itg-parent-r")).id;
    u.staffX = (await findOrCreateUser("ntf-itg-staff-x")).id;
    u.staffY = (await findOrCreateUser("ntf-itg-staff-y")).id;
    myUsers = Object.values(u);

    childA = await findOrCreateStudent("NTF-ITG-A", "Aditi");
    childB = await findOrCreateStudent("NTF-ITG-B", "Bela");
    childC = await findOrCreateStudent("NTF-ITG-C", "Chitra");
    myStudents = [childA, childB, childC];

    await setAccess(u.parentA, childA, true);
    await setAccess(u.parentB, childB, true);
    await setAccess(u.parentR, childA, true); // revoked by a later test
    // Child C: no login rows at all (deactivate any a stray run left).
    await db.update(studentPortalAccess).set({ isActive: false }).where(eq(studentPortalAccess.studentId, childC));

    await clearMine();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (myUsers.length) await clearMine();
    if (u.parentR) await setAccess(u.parentR, childA, true);
  });

  // ── Phones ────────────────────────────────────────────────────────────────

  it("registerDevice refuses a token that is not Expo's", async () => {
    expect(await code(makeCaller(u.parentA)("notifications.registerDevice", { token: "not-an-expo-token", platform: "android" }))).toBe(
      "BAD_REQUEST",
    );
    const rows = await db.select().from(pushDevices).where(eq(pushDevices.userId, u.parentA));
    expect(rows).toHaveLength(0);
  });

  it("the same token registered by a second login moves to it; the wrong login cannot sign it out", async () => {
    const t = token("shared");
    await makeCaller(u.parentR)("notifications.registerDevice", { token: t, platform: "android", appVersion: "1.0.0" });
    await makeCaller(u.parentB)("notifications.registerDevice", { token: t, platform: "android", appVersion: "1.0.1" });
    let [row] = await db.select().from(pushDevices).where(eq(pushDevices.token, t));
    expect(row!.userId).toBe(u.parentB);
    expect(row!.appVersion).toBe("1.0.1");
    expect(row!.disabledAt).toBeNull();

    // parentR no longer owns it: their sign-out changes nothing.
    await makeCaller(u.parentR)("notifications.unregisterDevice", { token: t });
    [row] = await db.select().from(pushDevices).where(eq(pushDevices.token, t));
    expect(row!.disabledAt).toBeNull();

    // The owner's sign-out switches it off; registering again switches it back on.
    await makeCaller(u.parentB)("notifications.unregisterDevice", { token: t });
    [row] = await db.select().from(pushDevices).where(eq(pushDevices.token, t));
    expect(row!.disabledAt).not.toBeNull();
    expect(row!.disabledReason).toBe("signed_out");
    await makeCaller(u.parentB)("notifications.registerDevice", { token: t, platform: "android" });
    [row] = await db.select().from(pushDevices).where(eq(pushDevices.token, t));
    expect(row!.disabledAt).toBeNull();
  });

  it("sets up the phones the push tests use", async () => {
    await makeCaller(u.parentA)("notifications.registerDevice", { token: token("a1"), platform: "android" });
    await makeCaller(u.parentA)("notifications.registerDevice", { token: token("a2"), platform: "android" });
    await makeCaller(u.parentA)("notifications.registerDevice", { token: token("a3"), platform: "android" });
    await makeCaller(u.parentA)("notifications.unregisterDevice", { token: token("a2") }); // signed out
    await makeCaller(u.parentR)("notifications.registerDevice", { token: token("r1"), platform: "android" });
    await makeCaller(u.staffX)("notifications.registerDevice", { token: token("x1"), platform: "android" });
    const live = await db
      .select({ token: pushDevices.token })
      .from(pushDevices)
      .where(and(inArray(pushDevices.userId, myUsers), eq(pushDevices.platform, "android")));
    expect(live.map((r) => r.token)).toEqual(expect.arrayContaining([token("a1"), token("a2"), token("a3"), token("r1"), token("x1")]));
  });

  // ── Emit and fan-out (family) ─────────────────────────────────────────────

  let resultsRowA = "";

  it("emit writes one event (dedupe key holds); fan-out makes rows only for children with a family login", async () => {
    const input = {
      kind: "results.published" as const,
      organizationId: w.orgAId,
      schoolId: w.schoolA1Id,
      sourceId: randomUUID(),
      params: { studentIds: [childA, childB, childC], label: "Half-yearly", examId: randomUUID() },
      dedupeKey: KEY("results"),
    };
    // Written and pushed into the future in one transaction, so no other
    // agent's tick can claim it before this test fans it out by hand.
    await db.transaction(async (tx) => {
      await notificationService.emit(tx, input);
      await notificationService.emit(tx, input); // a retried save
      await tx
        .update(notificationEvents)
        .set({ sendAfter: new Date(Date.now() + 365 * DAY) })
        .where(eq(notificationEvents.dedupeKey, input.dedupeKey));
    });
    const events = await db.select().from(notificationEvents).where(eq(notificationEvents.dedupeKey, input.dedupeKey));
    expect(events).toHaveLength(1);
    const ev = events[0]!;
    expect(ev.status).toBe("pending");
    expect(ev.kind).toBe("results.published");
    expect(ev.organizationId).toBe(w.orgAId);

    expect(await fanOut(ev)).toBe(2);

    const a = await familyRows(childA);
    const b = await familyRows(childB);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(await familyRows(childC)).toHaveLength(0);
    expect(a[0]!.title).toBe("Aditi's Half-yearly result is out");
    expect(a[0]!.category).toBe("results");
    expect(a[0]!.link).toBe(`/family/exam/${(input.params as { examId: string }).examId}`);
    resultsRowA = a[0]!.id;
  });

  it("fan-out makes a push only for live phones of logins linked to the child", async () => {
    const rows = await deliveriesOf(resultsRowA);
    // parentA's a1 and a3 (a2 is signed out) and parentR's r1; never parentB's
    // phone, never staffX's.
    expect(rows.map((r) => r.token).sort()).toEqual([token("a1"), token("a3"), token("r1")].sort());
    for (const r of rows) {
      expect(r.d.status).toBe("pending");
      expect(r.d.studentId).toBe(childA);
      expect(r.d.data.notificationId).toBe(resultsRowA);
      expect(r.d.category).toBe("results");
    }
  });

  // ── Family inbox through the router ───────────────────────────────────────

  it("a parent sees their own child's rows and never another child's", async () => {
    const outA = await makeCaller(u.parentA)("portalNotifications.list");
    const idsA = outA.items.map((i: { studentId: string }) => i.studentId);
    expect(idsA).toContain(childA);
    expect(idsA).not.toContain(childB);
    expect(outA.items.find((i: { id: string }) => i.id === resultsRowA)?.firstName).toBe("Aditi");

    const outB = await makeCaller(u.parentB)("portalNotifications.list");
    const idsB = outB.items.map((i: { studentId: string }) => i.studentId);
    expect(idsB).toContain(childB);
    expect(idsB).not.toContain(childA);
  });

  it("unseenCount counts it, markSeen clears it, a newer row counts again", async () => {
    const parent = makeCaller(u.parentA);
    expect(await parent("portalNotifications.unseenCount")).toBe(1);
    await parent("portalNotifications.markSeen");
    expect(await parent("portalNotifications.unseenCount")).toBe(0);
    expect((await parent("portalNotifications.list")).seenAt).not.toBeNull();

    await fanOut(handEvent({ kind: "fees.received", studentId: childA, sourceId: randomUUID() }));
    expect(await parent("portalNotifications.unseenCount")).toBe(1);
    // parentB's count is untouched by A's row.
    expect(await makeCaller(u.parentB)("portalNotifications.unseenCount")).toBe(1);
  });

  it("a login with no family access is refused the family inbox", async () => {
    expect(await code(makeCaller(u.staffX)("portalNotifications.list"))).toBe("FORBIDDEN");
  });

  // ── Grouping and retract ──────────────────────────────────────────────────

  const sa1 = randomUUID();
  const sa2 = randomUUID();

  it("two grouped events for the same child on the same day make ONE row with count 2", async () => {
    const createdAt = new Date();
    const checked = (saId: string, label: string) =>
      handEvent({
        kind: "homework.checked",
        sourceId: randomUUID(),
        createdAt,
        params: { label, entries: [{ studentId: childA, saId }] },
      });
    await fanOut(checked(sa1, "Maths worksheet"));
    await fanOut(checked(sa2, "Science notes"));

    const rows = (await familyRows(childA)).filter((r) => r.kind === "homework.checked");
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.count).toBe(2);
    expect(row.items.map((i) => i.sourceId)).toEqual([sa1, sa2]);
    expect(row.title).toBe("2 homework checked for Aditi");
    expect(row.body).toBe("Maths worksheet, Science notes");
    expect(row.link).toBe("/family/homework");

    // One waiting push per phone, rewritten in place, not one per event.
    const pushes = await deliveriesOf(row.id);
    expect(pushes.map((p) => p.token).sort()).toEqual([token("a1"), token("a3"), token("r1")].sort());
    for (const p of pushes) expect(p.d.title).toBe("2 homework checked for Aditi");
  });

  it("retract takes the item out; the row goes when it is empty", async () => {
    await notificationService.retract(db, "homework.checked", sa1);
    let rows = (await familyRows(childA)).filter((r) => r.kind === "homework.checked");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.count).toBe(1);
    expect(rows[0]!.items.map((i) => i.sourceId)).toEqual([sa2]);
    expect(rows[0]!.title).toBe("Aditi's homework is checked");
    const pushes = await deliveriesOf(rows[0]!.id);
    for (const p of pushes) expect(p.d.title).toBe("Aditi's homework is checked");

    await notificationService.retract(db, "homework.checked", sa2);
    rows = (await familyRows(childA)).filter((r) => r.kind === "homework.checked");
    expect(rows).toHaveLength(0);
  });

  // ── Staff inbox ───────────────────────────────────────────────────────────

  it("a staff event reaches its user only; read marks are the user's own", async () => {
    const homeworkId = randomUUID();
    const question = () =>
      handEvent({
        kind: "homework.question",
        recipientUserId: u.staffX,
        sourceId: homeworkId,
        params: { label: "Maths worksheet", childName: "Aditi", link: "/homework/x" },
      });
    expect(await fanOut(question())).toBe(1);

    const x = makeCaller(u.staffX);
    const y = makeCaller(u.staffY);
    const listX = await x("notifications.list");
    expect(listX.items).toHaveLength(1);
    const item = listX.items[0];
    expect(item.title).toBe("New question on Maths worksheet");
    expect(item.readAt).toBeNull();
    expect((await y("notifications.list")).items).toHaveLength(0);
    expect(await x("notifications.unreadCount")).toBe(1);

    // Y passing X's id changes nothing.
    await y("notifications.markRead", { ids: [item.id] });
    expect(await x("notifications.unreadCount")).toBe(1);

    await x("notifications.markRead", { ids: [item.id] });
    expect(await x("notifications.unreadCount")).toBe(0);

    // A second question the same day joins the row and makes it unread again.
    await fanOut(question());
    const again = await x("notifications.list");
    expect(again.items).toHaveLength(1);
    expect(again.items[0].count).toBe(2);
    expect(again.items[0].title).toBe("2 new questions on Maths worksheet");
    expect(again.items[0].readAt).toBeNull();
    expect(await x("notifications.unreadCount")).toBe(1);

    await x("notifications.markAllRead");
    expect(await x("notifications.unreadCount")).toBe(0);

    // Staff pushes go to the staff user's own phone only.
    const pushes = await deliveriesOf(item.id);
    expect(pushes.map((p) => p.token)).toEqual([token("x1")]);
    expect(pushes[0]!.d.studentId).toBeNull();
  });

  // ── Sending ───────────────────────────────────────────────────────────────

  it("with sending off (the default), only due deliveries are skipped and nothing goes out", async () => {
    const env = await servicesEnv();
    expect(env.PUSH_ENABLED).toBe("false");

    // Fan-out times pushes by quiet hours, so make this file's own rows due by
    // hand: every delivery of the results row is due, one is held for tomorrow.
    const rows = await deliveriesOf(resultsRowA);
    const [held, ...due] = rows.map((r) => r.d.id);
    await db.update(pushDeliveries).set({ sendAfter: new Date(Date.now() - 60_000) }).where(inArray(pushDeliveries.id, due));
    await db.update(pushDeliveries).set({ sendAfter: new Date(Date.now() + DAY) }).where(eq(pushDeliveries.id, held!));

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const out = await notificationService.sendDuePushes(Date.now() + 20_000);
      expect(out.pushed).toBe(0);
      expect(out.skipped).toBeGreaterThanOrEqual(due.length);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }

    const after = await db.select().from(pushDeliveries).where(eq(pushDeliveries.notificationId, resultsRowA));
    for (const d of after) {
      if (d.id === held) {
        expect(d.status).toBe("pending");
      } else {
        expect(d.status).toBe("skipped");
        expect(d.error).toBe("sending is off here");
        expect(d.sentAt).toBeNull();
      }
    }
  });

  it("with sending on: a revoked parent and a phone that moved to another login get nothing", async () => {
    const env = await servicesEnv();
    // Drain whatever is already due under "off", so only rows made after
    // this line can reach the fake Expo below.
    await notificationService.sendDuePushes(Date.now() + 20_000);

    await fanOut(handEvent({ kind: "fees.received", studentId: childA, sourceId: randomUUID() }));
    const [row] = (await familyRows(childA)).filter((r) => r.kind === "fees.received").sort((p, q) => +q.createdAt - +p.createdAt);
    const before = await deliveriesOf(row!.id);
    expect(before.map((r) => r.token).sort()).toEqual([token("a1"), token("a3"), token("r1")].sort());

    // After the fan-out: parentR loses access, and parentA's phone a3 is
    // signed in by staffX (a handed-over phone).
    await setAccess(u.parentR, childA, false);
    await makeCaller(u.staffX)("notifications.registerDevice", { token: token("a3"), platform: "android" });
    await db
      .update(pushDeliveries)
      .set({ sendAfter: new Date(Date.now() - 60_000) })
      .where(eq(pushDeliveries.notificationId, row!.id));

    const sentTo: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const messages = JSON.parse(String(init?.body)) as { to: string }[];
      sentTo.push(...messages.map((m) => m.to));
      return new Response(JSON.stringify({ data: messages.map((_m, i) => ({ status: "ok", id: `fake-${RUN}-${i}` })) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    env.PUSH_ENABLED = "true";
    try {
      await notificationService.sendDuePushes(Date.now() + 20_000);
    } finally {
      env.PUSH_ENABLED = "false";
      fetchSpy.mockRestore();
      await setAccess(u.parentR, childA, true);
    }

    // The fake Expo really was called: the env flip reached the service.
    expect(sentTo).toContain(token("a1"));
    expect(sentTo).not.toContain(token("r1"));
    expect(sentTo).not.toContain(token("a3"));

    const after = new Map((await deliveriesOf(row!.id)).map((r) => [r.token, r.d]));
    expect(after.get(token("a1"))!.status).toBe("sent");
    expect(after.get(token("a1"))!.ticketId).toMatch(/^fake-/);
    expect(after.get(token("r1"))!.status).toBe("skipped");
    expect(after.get(token("r1"))!.error).toBe("no access or phone off");
    expect(after.get(token("a3"))!.status).toBe("skipped");
  });

  // ── Cleanup ───────────────────────────────────────────────────────────────

  it("cleanup removes inbox rows past 3 weeks and events processed over 7 days ago, and keeps younger ones", async () => {
    const old = await fanOut(handEvent({ kind: "fees.received", studentId: childB, sourceId: randomUUID() }));
    expect(old).toBe(1);
    const bRows = (await familyRows(childB)).sort((p, q) => +p.createdAt - +q.createdAt);
    expect(bRows.length).toBeGreaterThanOrEqual(2);
    const [oldRow, youngRow] = [bRows[bRows.length - 1]!, bRows[0]!];
    await db.update(notifications).set({ updatedAt: new Date(Date.now() - 22 * DAY) }).where(eq(notifications.id, oldRow.id));
    await db.update(notifications).set({ updatedAt: new Date(Date.now() - 20 * DAY) }).where(eq(notifications.id, youngRow.id));

    const [oldEvent] = await db
      .insert(notificationEvents)
      .values({
        organizationId: w.orgAId,
        kind: "fees.received",
        studentId: childB,
        dedupeKey: KEY("old-event"),
        status: "done",
        processedAt: new Date(Date.now() - 8 * DAY),
      })
      .returning();
    const [youngEvent] = await db
      .insert(notificationEvents)
      .values({
        organizationId: w.orgAId,
        kind: "fees.received",
        studentId: childB,
        dedupeKey: KEY("young-event"),
        status: "done",
        processedAt: new Date(Date.now() - 6 * DAY),
      })
      .returning();

    const removed = await notificationService.cleanup(50_000);
    expect(removed).toBeGreaterThanOrEqual(2);

    const inbox = await db.select({ id: notifications.id }).from(notifications).where(inArray(notifications.id, [oldRow.id, youngRow.id]));
    expect(inbox.map((r) => r.id)).toEqual([youngRow.id]);
    const events = await db
      .select({ id: notificationEvents.id })
      .from(notificationEvents)
      .where(inArray(notificationEvents.id, [oldEvent!.id, youngEvent!.id]));
    expect(events.map((r) => r.id)).toEqual([youngEvent!.id]);
  });
});
