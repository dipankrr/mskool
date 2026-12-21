import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * REMINDERS SENT FROM THE DESK, against real Postgres through the router:
 * attendance (teachers of unmarked sections), fees (families of ticked
 * students), marks (teachers short of marks), and the "family told?" read.
 *
 * Runs in the shared world's org A. It only writes notification events (each
 * press is keyed, so a second press in the window sends nothing) and never
 * runs the tick.
 */

import { db } from "@repo/db";
import { notificationEvents } from "@repo/db/schema";
import { and, eq, like } from "drizzle-orm";

import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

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

describe("desk reminders", () => {
  let w: IntegrationWorld;
  let admin: Call;
  let at: { organizationId: string; schoolId: string };

  beforeAll(async () => {
    w = await buildWorld();
    admin = makeCaller(w.users.adminA);
    at = { organizationId: w.orgAId, schoolId: w.schoolA1Id };
  });

  it("attendance: accounts for every section, and a second press sends nothing new", async () => {
    const first = await admin("deskReminders.attendance", { ...at, sectionIds: [w.section6aId, w.section6bId] });
    expect(first.sections + first.alreadyMarked).toBe(2);
    const again = await admin("deskReminders.attendance", { ...at, sectionIds: [w.section6aId, w.section6bId] });
    expect(again.sent).toBe(0);
    expect(again.recently).toBe(first.sent + first.recently);
    for (const e of await db
      .select()
      .from(notificationEvents)
      .where(and(eq(notificationEvents.kind, "attendance.remind"), like(notificationEvents.dedupeKey, `attendance.remind:${w.section6aId}:%`)))) {
      expect(e.recipientUserId).toBeTruthy();
      expect(e.schoolId).toBe(w.schoolA1Id);
    }
  });

  it("attendance: refuses a section of another branch, and a teacher", async () => {
    expect(await code(admin("deskReminders.attendance", { ...at, sectionIds: [w.sectionB1Id] }))).toBe("NOT_FOUND");
    expect(await code(makeCaller(w.users.teacherC6)("deskReminders.attendance", { ...at, sectionIds: [w.section6aId] }))).toBe("FORBIDDEN");
  });

  it("fees: reaches only families with the app, once a day", async () => {
    const first = await admin("deskReminders.fees", { ...at, studentIds: [w.ownedStudentId, w.ungrantedStudentId] });
    expect(first.sent + first.recently + first.noApp).toBe(first.students);
    const again = await admin("deskReminders.fees", { ...at, studentIds: [w.ownedStudentId, w.ungrantedStudentId] });
    expect(again.sent).toBe(0);
    // A student of another organisation is never counted.
    const foreign = await admin("deskReminders.fees", { ...at, studentIds: [w.studentB1Id] });
    expect(foreign.students).toBe(0);
  });

  it("marks: an unknown exam is refused; familyNotices answers for each child", async () => {
    expect(await code(admin("deskReminders.marks", { ...at, examId: randomUUID() }))).toBe("NOT_FOUND");
    const notices = await admin("deskReminders.familyNotices", { ...at, date: "2026-12-21", studentIds: [w.ownedStudentId, w.ungrantedStudentId] });
    expect(notices.map((n: { studentId: string }) => n.studentId).sort()).toEqual([w.ownedStudentId, w.ungrantedStudentId].sort());
    for (const n of notices) expect(["told", "soon", "no_app", "not_sent"]).toContain(n.state);
  });
});
