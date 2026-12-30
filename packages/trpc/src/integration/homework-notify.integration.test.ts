import { db } from "@repo/db";
import { notificationEvents, notifications, pushDeliveries, pushDevices, schools, staff, studentAssignments } from "@repo/db/schema";
import { dueCounts, dueReminders, homeworkService, notificationService, uncheckedHomework } from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { buildHomeworkSchool } from "./homework-school";

/**
 * When homework buzzes (ADR-129): reminders that follow each due time and the
 * school's night hours, one evening message for results, counts instead of a
 * buzz per child for teachers, and never two buzzes for a child in ten minutes.
 */

const RUN = `hwn-${Date.now().toString(36)}`;
const MIN = 60_000;
const HOUR = 60 * MIN;
let s: Awaited<ReturnType<typeof buildHomeworkSchool>>;

const day = (n: number) => new Date(Date.now() + 5.5 * HOUR + n * 24 * HOUR).toISOString().slice(0, 10);
const ist = (d: string, hhmm: string) => new Date(`${d}T${hhmm}:00+05:30`);
/** The reminders of our school for the one minute ending at `at`. */
const remindersAt = async (at: Date) =>
  (await dueReminders(at, new Date(at.getTime() - MIN))).filter((e) => e.schoolId === s.schoolId);
const countsAt = async (at: Date) => (await dueCounts(at, new Date(at.getTime() - MIN))).filter((e) => e.schoolId === s.schoolId);
const titles = (list: { studentId?: string | null; params?: Record<string, unknown> }[], studentId: string) =>
  list.filter((e) => e.studentId === studentId).flatMap((e) => (e.params!.entries as { label: string }[]).map((x) => x.label));
const night = (from: number, to: number) =>
  db.update(schools).set({ notificationNightFrom: from, notificationNightTo: to }).where(eq(schools.id, s.schoolId));
const fanOut = async (id: string) => {
  const [ev] = await db.select().from(notificationEvents).where(eq(notificationEvents.id, id));
  return db.transaction((tx) => notificationService.fanOut(tx, ev!));
};
const inbox = (where: { studentId?: string; userId?: string }, kind: string) =>
  db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.kind, kind),
        where.studentId ? eq(notifications.studentId, where.studentId) : undefined,
        where.userId ? eq(notifications.userId, where.userId) : undefined,
      ),
    );

beforeAll(async () => {
  s = await buildHomeworkSchool(RUN);
});

describe("due reminders", () => {
  it("evening before, 3 hours before and 30 minutes before, for unsent app work only", async () => {
    const due = ist(day(3), "18:00");
    await s.give("maths", "Sums", ["6A"], { comesBack: "sent", dueAt: due.toISOString() });
    await s.give("maths", "Copy work", ["6A"], { comesBack: "brought", dueAt: due.toISOString() });
    for (const at of [ist(day(2), "18:00"), ist(day(3), "15:00"), ist(day(3), "17:30")]) {
      const list = await remindersAt(at);
      expect(titles(list, s.kid.asha), at.toISOString()).toEqual(["Maths: Sums"]);
      expect(titles(list, s.kid.mina)).toEqual([]);
    }
    for (const at of [ist(day(2), "18:01"), ist(day(3), "14:59"), ist(day(3), "12:00"), ist(day(3), "17:50")]) {
      expect(await remindersAt(at), at.toISOString()).toHaveLength(0);
    }
  });

  it("stops for a child who sent it, and joins homework due at the same time", async () => {
    const due = ist(day(4), "18:00").toISOString();
    const one = await s.give("maths", "Join one", ["6A"], { comesBack: "sent", dueAt: due });
    await s.give("physics", "Join two", ["6A"], { comesBack: "sent", dueAt: due }, "physics");
    const row = (await s.row(one.id, "asha"))!;
    await homeworkService.portalSend(s.family.asha, [s.kid.asha], { studentId: s.kid.asha, studentAssignmentId: row.id, bodyText: "Done", fileObjectIds: [] });
    const list = await remindersAt(ist(day(4), "15:00"));
    expect(list.filter((e) => e.studentId === s.kid.ravi)).toHaveLength(1);
    expect(titles(list, s.kid.ravi).sort()).toEqual(["Maths: Join one", "Physics: Join two"]);
    expect(titles(list, s.kid.asha)).toEqual(["Physics: Join two"]);
  });

  it("one that falls at night comes an hour before night hours, and follows the school's setting", async () => {
    const due = ist(day(6), "08:00");
    await s.give("classT", "Early", ["7A"], { comesBack: "sent", dueAt: due.toISOString() });
    const tuli = async (at: Date) => titles(await remindersAt(at), s.kid.tuli);
    // 3 hours before is 5 am: told at 9 pm instead. 7:30 am is not night.
    expect(await tuli(ist(day(6), "05:00"))).toEqual([]);
    expect(await tuli(ist(day(5), "21:00"))).toEqual(["Maths: Early"]);
    expect(await tuli(ist(day(6), "07:30"))).toEqual(["Maths: Early"]);
    await night(20 * 60, 8 * 60);
    try {
      expect(await tuli(ist(day(5), "19:00"))).toEqual(["Maths: Early"]);
      expect(await tuli(ist(day(5), "21:00"))).toEqual([]);
      expect(await tuli(ist(day(6), "07:30"))).toEqual([]);
      await night(0, 0);
      expect(await tuli(ist(day(6), "05:00"))).toEqual(["Maths: Early"]);
    } finally {
      await night(22 * 60, 7 * 60);
    }
  });

  it("skips a time already past when the homework was given", async () => {
    const due = new Date(Date.now() + 2 * HOUR);
    await s.give("maths", "Given late", ["6B"], { comesBack: "sent", dueAt: due.toISOString() });
    expect(titles(await dueReminders(new Date(), new Date(Date.now() - 2 * HOUR)), s.kid.mina)).toEqual([]);
  });

  it("the row shows only what is left, and says how long", async () => {
    const due = ist(day(8), "18:00");
    const a = await s.give("maths", "Left one", ["6B"], { comesBack: "sent", dueAt: due.toISOString() });
    await s.give("maths", "Left two", ["6B"], { comesBack: "sent", dueAt: due.toISOString() });
    const send = async (at: Date) => {
      const list = (await remindersAt(at)).filter((e) => e.studentId === s.kid.mina);
      await notificationService.emitMany(db, list);
      const [ev] = await db.select().from(notificationEvents).where(eq(notificationEvents.dedupeKey, list[0]!.dedupeKey!));
      await fanOut(ev!.id);
      return (await inbox({ studentId: s.kid.mina }, "homework.due_tomorrow"))[0]!;
    };
    expect((await send(ist(day(7), "18:00"))).title).toBe("2 homework due tomorrow for mina");
    const row = (await s.row(a.id, "mina"))!;
    await homeworkService.portalSend(s.family.mina, [s.kid.mina], { studentId: s.kid.mina, studentAssignmentId: row.id, bodyText: "Done", fileObjectIds: [] });
    const later = await send(ist(day(8), "15:00"));
    expect(later.title).toBe("mina's homework is due in 3 hours");
    expect(later.body).toBe("Maths: Left two: not handed in yet.");
    expect((await send(ist(day(8), "17:30"))).title).toBe("mina's homework is due in 30 minutes");
    expect(await inbox({ studentId: s.kid.mina }, "homework.due_tomorrow")).toHaveLength(1);
  });
});

describe("teachers", () => {
  it("sent work is listed but never buzzes; the count comes at the due time", async () => {
    const due = ist(day(9), "17:00");
    const hw = await s.give("maths", "Count me", ["6A", "6B"], { comesBack: "sent", dueAt: due.toISOString() });
    await db.insert(pushDevices).values({ userId: s.people.maths, token: `ExponentPushToken[${RUN}-t]`, platform: "android" });
    const row = (await s.row(hw.id, "asha"))!;
    await homeworkService.portalSend(s.family.asha, [s.kid.asha], { studentId: s.kid.asha, studentAssignmentId: row.id, bodyText: "Done", fileObjectIds: [] });
    const [sent] = await s.events("homework.handed_in", hw.id);
    expect(await fanOut(sent!.id)).toBe(1);
    const [listed] = await inbox({ userId: s.people.maths }, "homework.handed_in");
    expect(await db.select().from(pushDeliveries).where(eq(pushDeliveries.notificationId, listed!.id))).toHaveLength(0);

    const [count, ...rest] = await countsAt(due);
    expect(rest).toHaveLength(0);
    expect(count!.recipientUserId).toBe(s.people.maths);
    await notificationService.emit(db, count!);
    await notificationService.emit(db, count!);
    const evs = await db.select().from(notificationEvents).where(eq(notificationEvents.dedupeKey, count!.dedupeKey!));
    expect(evs).toHaveLength(1);
    expect(await fanOut(evs[0]!.id)).toBe(1);
    const [told] = await inbox({ userId: s.people.maths }, "homework.due_count");
    expect(told!.title).toBe("Maths 6A, 6B: 1 of 3 sent");
    expect(told!.link).toBe(`/homework/${hw.id}`);
    expect(await db.select().from(pushDeliveries).where(eq(pushDeliveries.notificationId, told!.id))).toHaveLength(1);
  });

  it("a child given extra time is not the class's deadline", async () => {
    const hw = await s.give("maths", "Extra time", ["6A"], { comesBack: "sent", dueAt: ist(day(10), "10:00").toISOString() });
    const row = (await s.row(hw.id, "ravi"))!;
    await s.as.maths("homework.moveDue", { organizationId: s.organizationId, schoolId: s.schoolId, ...s.pair("6A"), id: hw.id, dueAt: ist(day(11), "10:00").toISOString(), onlyStudentAssignmentId: row.id });
    expect(await countsAt(ist(day(11), "10:00"))).toHaveLength(0);
  });

  it("one reminder two days after the due day, while work is unchecked", async () => {
    const hw = await s.give("maths", "Unchecked", ["7A"], { comesBack: "brought", dueAt: ist(day(12), "08:00").toISOString() }).catch(() => null);
    const mine = hw ?? (await s.give("classT", "Unchecked", ["7A"], { comesBack: "brought", dueAt: ist(day(12), "08:00").toISOString() }));
    const about = async (d: string) =>
      (await uncheckedHomework(d)).filter((e) => (e.params!.lines as { sourceId: string }[]).some((l) => l.sourceId === mine.id));
    expect(await about(day(13))).toHaveLength(0);
    expect(await about(day(14))).toHaveLength(1);
    expect(await about(day(15))).toHaveLength(0);
    await db.update(studentAssignments).set({ status: "checked", checkStatus: "done" }).where(eq(studentAssignments.assignmentId, mine.id));
    expect(await about(day(14))).toHaveLength(0);
  });

  it("when the teacher has left, the one who has the class now is told", async () => {
    const hw = await s.give("physics", "Left behind", ["6A"], { comesBack: "sent", dueAt: ist(day(13), "17:00").toISOString() }, "physics");
    await db.update(staff).set({ status: "terminated" }).where(and(eq(staff.userId, s.people.physics), eq(staff.schoolId, s.schoolId)));
    try {
      expect(await countsAt(ist(day(13), "17:00"))).toHaveLength(0);
    } finally {
      await db.update(staff).set({ status: "active" }).where(and(eq(staff.userId, s.people.physics), eq(staff.schoolId, s.schoolId)));
    }
    expect((await countsAt(ist(day(13), "17:00")))[0]!.recipientUserId).toBe(s.people.physics);
    expect(hw.id).toBeTruthy();
  });

  it("questions on two homework are one row", async () => {
    for (const title of ["Ask one", "Ask two"]) {
      const hw = await s.give("maths", title, ["6A"], { comesBack: "sent", dueAt: ist(day(20), "17:00").toISOString() });
      const row = (await s.row(hw.id, "ravi"))!;
      await homeworkService.portalPostComment(s.family.ravi, [s.kid.ravi], { studentId: s.kid.ravi, studentAssignmentId: row.id, toClass: false, body: "Which page?" });
      const [ev] = await s.events("homework.question", hw.id);
      await fanOut(ev!.id);
    }
    const rows = await inbox({ userId: s.people.maths }, "homework.question");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 2, title: "2 new questions on homework", body: "Maths: Ask one, Maths: Ask two", link: "/homework" });
  });
});

describe("results", () => {
  const check = (id: string, results: [kid: "asha" | "ravi", status: string | null][]) =>
    Promise.all(results.map(async ([k, checkStatus]) => ({ studentAssignmentId: (await s.row(id, k))!.id, checkStatus }))).then((r) =>
      s.as.maths("homework.register.save", { organizationId: s.organizationId, schoolId: s.schoolId, id, ...s.pair("6A"), results: r }),
    );
  const fanAll = async (id: string) => {
    for (const ev of await s.events("homework.checked", id)) if (ev.status === "pending") await fanOut(ev.id);
  };
  const told = async () => (await inbox({ studentId: s.kid.ravi }, "homework.checked"))[0];

  it("checked and not done are one message, waiting for the evening", async () => {
    await db.insert(pushDevices).values({ userId: s.family.ravi, token: `ExponentPushToken[${RUN}-f]`, platform: "android" });
    const due = { comesBack: "brought", dueAt: ist(day(1), "08:00").toISOString() };
    const a = await s.give("maths", "Res A", ["6A"], due);
    const b = await s.give("maths", "Res B", ["6A"], due);
    await check(a.id, [["ravi", "done"]]);
    await check(b.id, [["ravi", "not_done"]]);
    await fanAll(a.id);
    await fanAll(b.id);
    expect(await told()).toMatchObject({ count: 2, title: "2 homework results for ravi", body: "Checked: Maths: Res A. Not done: Maths: Res B." });
    const pushes = await db.select().from(pushDeliveries).where(eq(pushDeliveries.notificationId, (await told())!.id));
    expect(pushes).toHaveLength(1);
    expect(new Date(pushes[0]!.sendAfter.getTime() + 5.5 * HOUR).toISOString().slice(11, 16)).toBe("20:00");

    // Done after all: the same message changes. Taken back: it leaves.
    await check(b.id, [["ravi", "done"]]);
    await fanAll(b.id);
    expect((await told())!.title).toBe("2 homework checked for ravi");
    await check(b.id, [["ravi", null]]);
    expect((await told())!).toMatchObject({ count: 1, title: "ravi's homework is checked" });
    await check(a.id, [["ravi", null]]);
    expect(await told()).toBeUndefined();
  });

  it("moving the date takes reopened work out of the message", async () => {
    const hw = await s.give("maths", "Reopen", ["6A"], { comesBack: "sent", dueAt: ist(day(1), "08:00").toISOString() });
    await s.as.maths("homework.close", { organizationId: s.organizationId, schoolId: s.schoolId, id: hw.id, ...s.pair("6A") });
    await fanAll(hw.id);
    expect((await told())!.title).toBe("ravi's homework was not done");
    await s.as.maths("homework.moveDue", { organizationId: s.organizationId, schoolId: s.schoolId, id: hw.id, ...s.pair("6A"), dueAt: ist(day(3), "09:00").toISOString() });
    expect(await told()).toBeUndefined();
  });
});

describe("ten minutes between buzzes", () => {
  it("the second waits its turn, a third behind it, and another child's goes", async () => {
    const [device] = await db.insert(pushDevices).values({ userId: s.family.asha, token: `ExponentPushToken[${RUN}-g]`, platform: "android" }).returning();
    const push = async (kind: string, studentId: string, category: "homework" | "fees", sentAt?: Date) => {
      const [n] = await db
        .insert(notifications)
        .values({ organizationId: s.organizationId, schoolId: s.schoolId, audience: "family", studentId, category, kind, count: 1, items: [], title: "t", body: "b" })
        .returning();
      const [d] = await db
        .insert(pushDeliveries)
        .values({ notificationId: n!.id, deviceId: device!.id, userId: s.family.asha, studentId, category, title: "t", body: "b", ...(sentAt ? { status: "sent" as const, sentAt } : {}) })
        .returning();
      return { id: d!.id, deviceId: device!.id, studentId, kind, category, schoolId: s.schoolId };
    };
    await night(0, 0);
    try {
      const { forgetSchoolText } = await import("@repo/services");
      forgetSchoolText(s.schoolId);
      const sentAt = new Date(Date.now() - 4 * MIN);
      await push("homework.given", s.kid.asha, "homework", sentAt);
      const second = await push("homework.due_tomorrow", s.kid.asha, "homework");
      const third = await push("homework.redo", s.kid.asha, "homework");
      const sibling = await push("homework.given", s.kid.mina, "homework");
      const fees = await push("fees.due_soon", s.kid.asha, "fees");
      const svc = notificationService as unknown as { tooSoon: (tx: unknown, rows: unknown[]) => Promise<Map<string, Date>> };
      const held = await db.transaction((tx) => svc.tooSoon(tx, [second, third, sibling, fees]));
      expect([...held.keys()].sort()).toEqual([second.id, third.id].sort());
      expect(held.get(second.id)!.getTime()).toBe(sentAt.getTime() + 10 * MIN);
      expect(held.get(third.id)!.getTime()).toBe(sentAt.getTime() + 20 * MIN);
      await db.delete(pushDeliveries).where(inArray(pushDeliveries.id, [second.id, third.id, sibling.id, fees.id]));
    } finally {
      await night(22 * 60, 7 * 60);
    }
  });
});

describe("the setting", () => {
  it("an admin sets night hours; a teacher can't", async () => {
    const at = { organizationId: s.organizationId, schoolId: s.schoolId };
    await s.as.admin("notificationText.setNight", { ...at, from: 1260, to: 390 });
    expect((await s.as.admin("notificationText.get", at)).night).toEqual({ from: 1260, to: 390 });
    await expect(s.as.maths("notificationText.setNight", { ...at, from: 0, to: 0 })).rejects.toThrow();
    await expect(s.as.admin("notificationText.setNight", { ...at, from: 0, to: 1440 })).rejects.toThrow();
  });
});
