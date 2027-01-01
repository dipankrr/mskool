import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * THE PLATFORM OWNER'S DASHBOARD (ADR-135), against real Postgres:
 *
 *   - nobody but the owner gets in, an organization's own admin included, and
 *     taking the mark away works on the next call;
 *   - each student count means what the page says it means;
 *   - money is what the school's own Fees page calls collected;
 *   - setup reads the same as the school's own setup page.
 *
 * Nothing is deleted. One organization per run.
 */
vi.setConfig({ testTimeout: 60_000 });

import type { DataScope } from "@repo/authz";
import { invalidateUserAuthCache } from "@repo/authz";
import { addDays } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { academicYears, dailyAttendanceStatus, feePayments, feeRefunds, schools, studentEnrollments, students, user } from "@repo/db/schema";
import { academicService, todayInIst } from "@repo/services";
import { eq } from "drizzle-orm";
import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = randomUUID().slice(0, 8);
const TODAY = todayInIst();
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
type Caller = ReturnType<typeof callerOf>;

let owner: Caller;
let ownerId: string;
let orgAdmin: Caller;
let own: { organizationId: string; schoolId: string };
let emptyId: string;
let closedId: string;

beforeAll(async () => {
  const org = await findOrCreateOrganization(`pf-${RUN}`, `Platform ${RUN}`);
  await syncDefaultPermissions(org.id);
  const make = (code: string) => findOrCreateSchool(org.id, `${code}${RUN}`.slice(0, 20), `${code} ${RUN}`);
  const [school, empty, closed] = [await make("PF"), await make("PE"), await make("PC")];
  own = { organizationId: org.id, schoolId: school.id };
  emptyId = empty.id;
  closedId = closed.id;
  await db.update(schools).set({ isActive: false }).where(eq(schools.id, closedId));

  ownerId = (await findOrCreateUser(`pf-owner-${RUN}`)).id;
  await db.update(user).set({ isSuperAdmin: true }).where(eq(user.id, ownerId));
  owner = callerOf(ownerId);
  const admin = await findOrCreateUser(`pf-admin-${RUN}`);
  await findOrCreateAssignment({ userId: admin.id, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
  await invalidateUserAuthCache(admin.id);
  orgAdmin = callerOf(admin.id);

  const scope = { ...own, classId: null, sectionId: null } as DataScope & { schoolId: string };
  const old = await academicService.createAcademicYear(scope as never, { name: `PF old ${RUN}`, startDate: addDays(TODAY, -500), endDate: addDays(TODAY, -150) });
  const year = await academicService.createAcademicYear(scope as never, { name: `PF ${RUN}`, startDate: addDays(TODAY, -100), endDate: addDays(TODAY, 200) });
  await db.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.id, old.id));
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, year.id));
  const klass = (await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 })).id;
  const sectionOf = async (name: string, academicYearId: string) => (await academicService.createSection(scope as never, { name, classId: klass, academicYearId })).id;
  const [a, b, before] = [await sectionOf("A", year.id), await sectionOf("B", year.id), await sectionOf("A", old.id)];

  const child = async (n: number, place?: Partial<typeof studentEnrollments.$inferInsert>) => {
    const [row] = await db
      .insert(students)
      .values({ ...own, admissionNumber: `PF-${RUN}-${n}`, firstName: `Child${n}`, lastName: "Roy", dateOfBirth: "2015-01-01", gender: "female" })
      .returning();
    if (place) await db.insert(studentEnrollments).values({ ...own, studentId: row!.id, classId: klass, academicYearId: year.id, ...place } as never);
    return row!.id;
  };
  const first = await child(1, { sectionId: a, enrollmentStatus: "studying" });
  await child(2, { sectionId: b, enrollmentStatus: "admitted" }); // in a section, never moved on from admitted
  await child(3, { enrollmentStatus: "admitted" }); // a class, no section
  await child(4, { sectionId: before, academicYearId: old.id, enrollmentStatus: "studying" }); // last session only
  await child(5); // never enrolled
  await child(6, { sectionId: a, enrollmentStatus: "transferred_out", leftOn: TODAY }); // gone

  await db.insert(dailyAttendanceStatus).values({ ...own, studentId: first, academicYearId: year.id, classId: klass, sectionId: a, date: TODAY, status: "present", derivationMode: "direct" } as never);

  const pay = async (n: number, amount: string, paymentStatus: "cleared" | "pending", paymentDate = TODAY) =>
    (
      await db
        .insert(feePayments)
        .values({ ...own, studentId: first, academicYearId: year.id, receiptNumber: `PF-${RUN}-${n}`, amount, paymentDate, paymentMode: "cash", paymentStatus } as never)
        .returning()
    )[0]!.id;
  const paid = await pay(1, "500.50", "cleared");
  await pay(2, "100.00", "pending");
  await pay(3, "70.00", "cleared", addDays(TODAY, -60));
  await db.insert(feeRefunds).values({ ...own, studentId: first, academicYearId: year.id, originalPaymentId: paid, refundAmount: "50.25", refundDate: TODAY, refundMode: "cash", reason: "test" } as never);
});

// The test password is in the repo and this database is shared: never leave an owner behind.
afterAll(async () => {
  if (ownerId) await db.update(user).set({ isSuperAdmin: false }).where(eq(user.id, ownerId));
});

const mine = async () => (await owner.platform.overview()).schools.filter((s) => s.organizationId === own.organizationId);

describe("who gets in", () => {
  it("refuses an organization's own admin on every route", async () => {
    for (const ask of [
      () => orgAdmin.platform.overview(),
      () => orgAdmin.platform.setup({ schoolId: own.schoolId }),
      () => orgAdmin.platform.school({ schoolId: own.schoolId }),
    ]) {
      await expect(ask()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("refuses someone signed out", async () => {
    const nobody = appRouter.createCaller({ session: null } as never);
    await expect(nobody.platform.overview()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("does not trust a mark the session claims", async () => {
    const liar = appRouter.createCaller({ session: { user: { id: `nobody-${RUN}`, isSuperAdmin: true } } } as never);
    await expect(liar.platform.overview()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("taking the mark away works on the next call", async () => {
    await db.update(user).set({ isSuperAdmin: false }).where(eq(user.id, ownerId));
    await expect(owner.platform.setup({ schoolId: own.schoolId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await db.update(user).set({ isSuperAdmin: true }).where(eq(user.id, ownerId));
    await expect(owner.platform.setup({ schoolId: own.schoolId })).resolves.toBeTruthy();
  });
});

describe("the schools", () => {
  it("counts each kind of student as the page explains it", async () => {
    const school = (await mine()).find((s) => s.id === own.schoolId)!;
    expect(school).toMatchObject({ studying: 2, active: 5, thisSession: 3, notInClass: 3, addedThisMonth: 6, leftThisMonth: 1 });
    expect(school).toMatchObject({ sections: 2, sectionsMarkedToday: 1, joinedOn: TODAY });
    expect(Date.now() - Date.parse(school.lastActiveAt!)).toBeLessThan(10 * 60_000);
  });

  it("counts cleared money less refunds, and not what is waiting to clear", async () => {
    expect((await mine()).find((s) => s.id === own.schoolId)).toMatchObject({ collectedToday: "450.25", collectedThisMonth: "450.25" });
  });

  it("shows a school with nothing in it as zeros, and leaves out a closed one", async () => {
    const all = await mine();
    expect(all.find((s) => s.id === emptyId)).toMatchObject({ studying: 0, active: 0, notInClass: 0, collectedThisMonth: "0.00", lastActiveAt: null, sessionName: null });
    expect(all.some((s) => s.id === closedId)).toBe(false);
    await expect(owner.platform.school({ schoolId: closedId })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("one school", () => {
  it("reads setup the way the school's own setup page does", async () => {
    const [ours, theirs] = await Promise.all([owner.platform.setup({ schoolId: own.schoolId }), orgAdmin.setup.status(own)]);
    const stuck = theirs.steps.find((s) => s.key === ours.stuckOn!.key)!;
    expect(ours).toMatchObject({ done: theirs.done, total: theirs.total, stuckOn: { fact: stuck.fact } });
    expect(["next", "todo"]).toContain(stuck.state);
    expect(ours.stuckOn!.title).not.toBe(stuck.key);
  });

  it("opens with the same figures as the list", async () => {
    const detail = await owner.platform.school({ schoolId: own.schoolId });
    expect(detail.school).toEqual((await mine()).find((s) => s.id === own.schoolId));
    expect(detail.classes).toMatchObject([{ name: "Class 6", studying: 2, sections: 2 }]);
    expect(detail.attendance).toHaveLength(14);
    expect(detail.attendance.at(-1)).toMatchObject({ date: TODAY, sectionsMarked: 1 });
    expect(detail.modules.find((m) => m.key === "fees")!.lastUsedAt).toEqual(expect.any(String));
    expect(detail.modules.find((m) => m.key === "payroll")!.lastUsedAt).toBeNull();
  });

  it("opens a school with nothing in it", async () => {
    const detail = await owner.platform.school({ schoolId: emptyId });
    expect(detail).toMatchObject({ fees: null, classes: [], people: [], staffTotal: 0 });
    expect(detail.setup.stuckOn).toMatchObject({ key: "session.create" });
    expect(detail.setup.stuckOn!.holdsUp).toBeGreaterThan(5);
  });
});
