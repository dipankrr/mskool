import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * A SCHOOL'S OWN NOTIFICATION TEXT (ADR-094), against real Postgres.
 *
 *   - save keeps a branch's words per kind and case, refuses fill-ins the
 *     kind does not offer, and forgets text equal to the default;
 *   - the fan-out uses those words (Bangla dates when the branch asks),
 *     the other branch keeps the default, and a kind turned off sends
 *     nothing at all;
 *   - copy-from replaces a branch's text with another's;
 *   - the router lets only school_settings:update in, branch by branch.
 *
 * Writes happen in this suite's own org (two branches) so no other suite's
 * text changes; the router checks against the shared world only read or are
 * refused. The fan-out runs on this suite's own events only (never tick()).
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { notificationEvents, notifications, studentPortalAccess, students, user } from "@repo/db/schema";
import { notificationService, notificationTextService, organizationService } from "@repo/services";
import { and, eq } from "drizzle-orm";

import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

const RUN = `nt-${randomUUID().slice(0, 8)}`;

const w = {} as {
  orgId: string;
  one: DataScope;
  two: DataScope;
  adminId: string;
  childOne: string;
  childTwo: string;
};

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
async function message(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

/** "Corrected" has no still-valid check, so the fan-out always reaches the inbox: the text is what we look at. */
async function sendCorrected(scope: DataScope, studentId: string) {
  const [ev] = await db
    .insert(notificationEvents)
    .values({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      kind: "attendance.corrected",
      studentId,
      params: { date: "2026-12-25" },
      dedupeKey: `${RUN}:${randomUUID()}`,
      sendAfter: new Date(),
    })
    .returning();
  const made = await db.transaction(async (tx) => notificationService.fanOut(tx, ev!));
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.studentId, studentId), eq(notifications.kind, "attendance.corrected")));
  const latest = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return { made, latest };
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const one = await organizationService.createSchool(org.id, { name: `${RUN} One`, legalName: RUN, code: "NT1", board: "cbse" });
  const two = await organizationService.createSchool(org.id, { name: `${RUN} Two`, legalName: RUN, code: "NT2", board: "cbse" });
  w.orgId = org.id;
  w.one = { organizationId: org.id, schoolId: one.id, classId: null, sectionId: null };
  w.two = { organizationId: org.id, schoolId: two.id, classId: null, sectionId: null };

  const person = async (role: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: `${role}-${RUN}`, name: role, email: `${role}-${RUN}@notify.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    return u!.id;
  };
  w.adminId = await person("admin");
  const family = await person("family");

  const kids = await db
    .insert(students)
    .values([
      { organizationId: org.id, schoolId: one.id, admissionNumber: `${RUN}-1`, firstName: "Riya", lastName: "Text", dateOfBirth: "2014-01-01", gender: "female" as const },
      { organizationId: org.id, schoolId: two.id, admissionNumber: `${RUN}-2`, firstName: "Asha", lastName: "Text", dateOfBirth: "2014-01-01", gender: "female" as const },
    ])
    .returning();
  w.childOne = kids[0]!.id;
  w.childTwo = kids[1]!.id;
  await db.insert(studentPortalAccess).values(kids.map((k) => ({ userId: family, studentId: k.id, isActive: true })));
});

describe("a branch's own notification text", () => {
  it("lists every kind with its default text and no custom text at first", async () => {
    const s = await notificationTextService.get(w.one);
    expect(s.banglaDates).toBe(false);
    const corrected = s.kinds.find((k) => k.kind === "attendance.corrected")!;
    expect(corrected.on).toBe(true);
    expect(corrected.cases[0]).toMatchObject({ key: "one", title: null, body: null, defaultTitle: "{child} is marked present" });
    expect(corrected.fills.map((f) => f.name)).toEqual(["child", "date"]);
    expect(corrected.sample.en.child).toBe("Aditi");
  });

  it("refuses fill-ins the kind does not offer, broken braces and unknown kinds", async () => {
    expect(await message(notificationTextService.save(w.one, w.adminId, { kind: "attendance.corrected", textCase: "one", title: "{child} paid {amount}", body: "" }))).toMatch(/\{amount\}/);
    expect(await message(notificationTextService.save(w.one, w.adminId, { kind: "attendance.corrected", textCase: "one", title: "{child", body: "" }))).toMatch(/\{ \}/);
    expect(await code(notificationTextService.save(w.one, w.adminId, { kind: "constructor", textCase: "one", title: "x", body: "" }))).toBe("NOT_FOUND");
    expect(await code(notificationTextService.save(w.one, w.adminId, { kind: "attendance.corrected", textCase: "toString", title: "x", body: "" }))).toBe("NOT_FOUND");
  });

  it("sends the branch's words, with Bangla dates when asked; the other branch keeps the default", async () => {
    await notificationTextService.save(w.one, w.adminId, {
      kind: "attendance.corrected",
      textCase: "one",
      title: "{child} উপস্থিত",
      body: "{date} তারিখের অনুপস্থিতি ঠিক করা হয়েছে।",
    });
    let sent = await sendCorrected(w.one, w.childOne);
    expect(sent.made).toBe(1);
    expect(sent.latest!.title).toBe("Riya উপস্থিত");
    expect(sent.latest!.body).toMatch(/25 Dec/);

    await notificationTextService.setBanglaDates(w.one, true);
    sent = await sendCorrected(w.one, w.childOne);
    expect(sent.latest!.body).toMatch(/^শুক্র.*২৫ ডিসেম্বর তারিখের/);

    const other = await sendCorrected(w.two, w.childTwo);
    expect(other.latest!.title).toBe("Asha is marked present");

    const s = await notificationTextService.get(w.one);
    expect(s.banglaDates).toBe(true);
    expect(s.kinds.find((k) => k.kind === "attendance.corrected")!.cases[0]!.title).toBe("{child} উপস্থিত");
  });

  it("forgets text saved the same as the default, and Reset goes back to it", async () => {
    await notificationTextService.save(w.one, w.adminId, { kind: "fees.received", textCase: "one", title: "Paid for {child}", body: "Thanks." });
    let fees = (await notificationTextService.get(w.one)).kinds.find((k) => k.kind === "fees.received")!;
    expect(fees.cases[0]!.title).toBe("Paid for {child}");
    await notificationTextService.save(w.one, w.adminId, {
      kind: "fees.received",
      textCase: "one",
      title: fees.cases[0]!.defaultTitle,
      body: fees.cases[0]!.defaultBody,
    });
    fees = (await notificationTextService.get(w.one)).kinds.find((k) => k.kind === "fees.received")!;
    expect(fees.cases[0]!.title).toBeNull();

    await notificationTextService.save(w.one, w.adminId, { kind: "fees.received", textCase: "one", title: "Paid for {child}", body: "Thanks." });
    await notificationTextService.reset(w.one, { kind: "fees.received" });
    fees = (await notificationTextService.get(w.one)).kinds.find((k) => k.kind === "fees.received")!;
    expect(fees.cases[0]!.title).toBeNull();
  });

  it("sends nothing for a kind the branch turned off, and sends again once it is on", async () => {
    await notificationTextService.setOn(w.two, { kind: "attendance.corrected", on: false });
    await notificationTextService.setOn(w.two, { kind: "attendance.corrected", on: false });
    const off = (await notificationTextService.get(w.two)).kinds.find((k) => k.kind === "attendance.corrected")!;
    expect(off.on).toBe(false);
    expect((await sendCorrected(w.two, w.childTwo)).made).toBe(0);
    // Turning it off in one branch leaves the other alone.
    expect((await sendCorrected(w.one, w.childOne)).made).toBe(1);

    await notificationTextService.setOn(w.two, { kind: "attendance.corrected", on: true });
    expect((await sendCorrected(w.two, w.childTwo)).made).toBe(1);
  });

  it("copies another branch's text, Bangla dates and on/off, replacing its own", async () => {
    await notificationTextService.save(w.two, w.adminId, { kind: "fees.received", textCase: "one", title: "Two's own {child}", body: "" });
    await notificationTextService.setOn(w.one, { kind: "student.birthday", on: false });
    await notificationTextService.copyFrom(w.two, w.adminId, w.one.schoolId!);
    const two = await notificationTextService.get(w.two);
    expect(two.banglaDates).toBe(true);
    expect(two.kinds.find((k) => k.kind === "attendance.corrected")!.cases[0]!.title).toBe("{child} উপস্থিত");
    expect(two.kinds.find((k) => k.kind === "fees.received")!.cases[0]!.title).toBeNull();
    expect(two.kinds.find((k) => k.kind === "student.birthday")!.on).toBe(false);
    expect(await code(notificationTextService.copyFrom(w.two, w.adminId, w.two.schoolId!))).toBe("BAD_REQUEST");
  });

  it("never reads another organisation's branch", async () => {
    const stranger = { organizationId: randomUUID(), schoolId: w.one.schoolId, classId: null, sectionId: null };
    expect(await code(notificationTextService.get(stranger))).toBe("NOT_FOUND");
  });
});

describe("the notificationText router", () => {
  let world: IntegrationWorld;
  beforeAll(async () => {
    world = await buildWorld();
  });

  it("lets a school-settings holder read, and refuses a bad save before writing", async () => {
    const admin = makeCaller(world.users.adminA);
    const at = { organizationId: world.orgAId, schoolId: world.schoolA1Id };
    const s = await admin("notificationText.get", at);
    expect(s.kinds.length).toBeGreaterThan(20);
    expect(await code(admin("notificationText.save", { ...at, kind: "attendance.absent", textCase: "one", title: "{child} owes {amount}", body: "" }))).toBe("BAD_REQUEST");
    expect(await code(admin("notificationText.save", { ...at, kind: "attendance.absent", textCase: "one", title: "", body: "" }))).toBe("BAD_REQUEST");
    const sources = await admin("notificationText.copySources", at);
    expect(sources.map((b: { id: string }) => b.id)).toContain(world.schoolA2Id);
    expect(sources.map((b: { id: string }) => b.id)).not.toContain(world.schoolA1Id);
  });

  it("refuses a teacher, and an admin of another organisation", async () => {
    const at = { organizationId: world.orgAId, schoolId: world.schoolA1Id };
    expect(await code(makeCaller(world.users.teacherC6)("notificationText.get", at))).toBe("FORBIDDEN");
    expect(await code(makeCaller(world.users.adminB)("notificationText.get", at))).toBe("FORBIDDEN");
  });
});
