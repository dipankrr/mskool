import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesIntegrityService,
  feesService,
  feesSessionService,
  organizationService,
  studentService,
  todayInIst,
} from "@repo/services";
import { db } from "@repo/db";
import { academicYears, feeHeads, feeInstallments, feePayments, openingBalances, user } from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What the 2026-12-24 fees audit found, one test per finding, each written to
 * fail on the code as it was. The random school (`fees-school-fuzz`) found the
 * first ones; reading the code found the rest.
 */
type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const RUN = `fa-${randomUUID().slice(0, 8)}`;
const S = { start: "2026-04-01", end: "2027-03-31" };
const w = {} as {
  scope: Scope;
  schoolId: string;
  orgId: string;
  yearId: string;
  oldYearId: string;
  classId: string;
  adminId: string;
  tuitionId: string;
  labId: string;
  structureId: string;
};
const on = (date: string) => {
  vi.setSystemTime(new Date(`${date}T00:30:00.000Z`));
  if (todayInIst() !== date) throw new Error("clock");
};
const cents = (v: string) => Math.round(Number(v) * 100);

let n = 0;
async function kid(tag: string, yearId = w.yearId, joined = S.start) {
  n += 1;
  const s = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${n}`,
    firstName: tag,
    lastName: "Audit",
    dateOfBirth: "2014-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  const e = await enrollmentService.createEnrollment(w.scope, {
    studentId: s.id,
    academicYearId: yearId,
    classId: w.classId,
    enrollmentDate: joined,
    isNewAdmission: false,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  if (yearId !== w.yearId) return { id: s.id, enrollmentId: e.id, assignmentId: "" };
  const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id }, w.adminId);
  return { id: s.id, enrollmentId: e.id, assignmentId: assignment.id };
}
const duesOf = (id: string) =>
  db.select().from(feeInstallments).where(eq(feeInstallments.studentId, id)).orderBy(feeInstallments.dueDate, feeInstallments.id);
const dueOf = async (id: string, key: string, head = w.tuitionId) => {
  const d = (await duesOf(id)).find((x) => x.periodKey === key && x.feeHeadId === head);
  if (!d) throw new Error(`no ${key}`);
  return d;
};
const all = (k: { assignmentId: string }) =>
  feesBillingService.generateInstallments(w.scope, k.assignmentId, db, { through: "all" });
const pay = (studentId: string, allocations: { installmentId: string; amount: string }[], extra: Record<string, unknown> = {}) =>
  feesCollectionService.recordPayment(
    w.scope,
    { studentId, academicYearId: w.yearId, paymentDate: todayInIst(), paymentMode: "cash", allocations, ...extra } as Parameters<
      typeof feesCollectionService.recordPayment
    >[1],
    w.adminId,
  );
const clean = async (id: string) =>
  expect(await feesIntegrityService.check({ schoolId: w.schoolId, studentIds: [id] })).toEqual([]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on(S.start);
  const org = await organizationService.createOrganization({ name: RUN, legalName: RUN, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "FAU", board: "cbse" });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;
  const year = async (name: string, startDate: string, endDate: string, isCurrent: boolean) => {
    const [row] = await db
      .insert(academicYears)
      .values({ organizationId: org.id, schoolId: school.id, name, startDate, endDate, originalEndDate: endDate, isCurrent, status: isCurrent ? "active" : "closing" })
      .returning();
    if (!row) throw new Error("year");
    return row.id;
  };
  w.oldYearId = await year("2025-26", "2025-04-01", "2026-03-31", false);
  w.yearId = await year("2026-27", S.start, S.end, true);
  w.classId = (await academicService.createClass(w.scope, { name: "Six", numericOrder: 6 })).id;
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${RUN}`, name: "A", email: `${RUN}@audit.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  w.adminId = admin?.id ?? "";
  const head = async (name: string) => {
    const [row] = await db.insert(feeHeads).values({ organizationId: org.id, schoolId: school.id, name, category: "regular" }).returning();
    return row?.id ?? "";
  };
  w.tuitionId = await head("Tuition");
  w.labId = await head("Lab");
  await feesBillingService.setSessionSettings(w.scope, w.yearId, { dueDay: 10 });
  const structure = await feesService.createFeeStructure(w.scope, { academicYearId: w.yearId, classId: w.classId, name: "Six" }, w.adminId);
  w.structureId = structure.id;
  await feesService.createFeeStructureLine(w.scope, structure.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount: "1000.00" });
  await feesService.createLateFeeRule(
    w.scope,
    { gracePeriodDays: 5, calculationType: "flat", value: "50.00", applyPer: "month", effectiveFrom: S.start } as Parameters<
      typeof feesService.createLateFeeRule
    >[1],
    w.adminId,
  );
  await feesBillingService.startBilling(w.scope, structure.id, w.adminId);
}, 120_000);
beforeEach(() => on(S.start));
afterAll(() => {
  vi.useRealTimers();
});

describe("undoing a receipt with a discount on it", () => {
  it("a due the discount settled with no cash is owed again", async () => {
    const k = await kid("DiscZero");
    await all(k);
    const [april, may] = [await dueOf(k.id, "2026-04"), await dueOf(k.id, "2026-05")];
    const p = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }], {
      paymentMode: "cheque",
      transactionReference: "C1",
      bankName: "SBI",
      chequeDate: S.start,
      discounts: [{ installmentId: may.id, amount: "1000.00" }],
      discountReason: "Scholarship",
    });
    expect((await dueOf(k.id, "2026-05")).paymentStatus).toBe("paid");
    await feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "Bounced" }, w.adminId);
    const back = await dueOf(k.id, "2026-05");
    expect([back.paymentStatus, back.netAmount, back.paidAmount]).toEqual(["unpaid", "1000.00", "0.00"]);
    await clean(k.id);
  }, 60_000);

  it("a due part paid by another receipt goes back to part paid", async () => {
    const k = await kid("DiscPart");
    await all(k);
    const [april, may] = [await dueOf(k.id, "2026-04"), await dueOf(k.id, "2026-05")];
    await pay(k.id, [{ installmentId: may.id, amount: "400.00" }]);
    const p = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }], {
      discounts: [{ installmentId: may.id, amount: "600.00" }],
      discountReason: "Rest let go",
    });
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "Wrong child" }, w.adminId);
    expect((await dueOf(k.id, "2026-05")).paymentStatus).toBe("partial");
    await clean(k.id);
  }, 60_000);

  it("after the session closed, the discount is owed in the running session too", async () => {
    const k = await kid("DiscClosed", w.oldYearId, "2025-04-01");
    const [due] = await db
      .insert(feeInstallments)
      .values({
        organizationId: w.orgId, schoolId: w.schoolId, studentId: k.id, academicYearId: w.oldYearId, feeHeadId: w.tuitionId,
        periodKey: `one:${randomUUID()}`, description: "Old", amount: "2000.00", netAmount: "2000.00", dueDate: "2025-12-10", lateFeeExempt: true,
      })
      .returning();
    if (!due) throw new Error("due");
    const p = await pay(k.id, [{ installmentId: due.id, amount: "1500.00" }], {
      academicYearId: w.oldYearId,
      paymentDate: "2026-03-01",
      paymentMode: "cheque",
      transactionReference: "C2",
      bankName: "SBI",
      chequeDate: "2026-03-01",
      discounts: [{ installmentId: due.id, amount: "500.00" }],
      discountReason: "Settled",
    });
    await feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "ok" }, w.adminId);
    await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
    await feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "Bounced late" }, w.adminId);
    const owed = await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, k.id), eq(openingBalances.academicYearId, w.yearId)));
    expect(owed.map((b) => b.amount)).toEqual(["2000.00"]);
    await clean(k.id);
    await feesSessionService.reopenSession(w.scope, w.oldYearId, "test", w.adminId);
  }, 60_000);
});

describe("late fee", () => {
  it("per month: a fee that isn't late yet never pays for one that is, or was", async () => {
    const k = await kid("LateMix");
    const [april] = [await dueOf(k.id, "2026-04")]; // due 10 April
    const [trip] = await db
      .insert(feeInstallments)
      .values({
        organizationId: w.orgId, schoolId: w.schoolId, studentId: k.id, academicYearId: w.yearId, feeHeadId: w.labId,
        periodKey: "q:2026-04", description: "Lab", amount: "300.00", netAmount: "300.00", dueDate: "2026-04-25", studentFeeAssignmentId: k.assignmentId,
      })
      .returning();
    if (!trip) throw new Error("trip");
    on("2026-04-20");
    const early = await pay(k.id, [{ installmentId: trip.id, amount: "100.00" }]);
    expect(early.lateFeeAmount).toBe("0.00");
    const late = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }]);
    expect(late.lateFeeAmount).toBe("50.00");
    on("2026-04-28"); // three days past, inside the five days' grace
    expect((await pay(k.id, [{ installmentId: trip.id, amount: "200.00" }])).lateFeeAmount).toBe("0.00");
    await clean(k.id);
  }, 60_000);

  it("a late fee given back is owed again with the fee", async () => {
    const k = await kid("LateBack");
    on("2026-04-20");
    const april = await dueOf(k.id, "2026-04");
    const p = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }]);
    expect(p.lateFeeAmount).toBe("50.00");
    await feesCollectionService.recordRefund(
      w.scope,
      { originalPaymentId: p.id, refundAmount: "1050.00", refundDate: "2026-04-20", refundMode: "cash", reason: "Wrong child" },
      w.adminId,
    );
    const again = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }]);
    expect(again.lateFeeAmount).toBe("50.00");
    await clean(k.id);
  }, 60_000);
});

describe("away for two reasons at once", () => {
  const future = async (id: string) =>
    (await duesOf(id)).filter((d) => d.periodKey > "2026-06" && d.paymentStatus !== "cancelled").map((d) => d.periodKey);

  it("paused, then left: restoring the record doesn't bill the months after leaving", async () => {
    const k = await kid("PauseLeave");
    await all(k);
    on("2026-06-10");
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "suspended");
    on("2026-06-20");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-06-20" });
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "active").catch(() => undefined);
    expect(await future(k.id)).toEqual([]);
  }, 60_000);

  it("left, then paused: rejoining doesn't bill the paused months", async () => {
    const k = await kid("LeavePause");
    await all(k);
    on("2026-06-10");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-06-10" });
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "suspended").catch(() => undefined);
    on("2026-06-20");
    await studentService.rejoinStudent(w.scope, k.id);
    expect(await future(k.id)).toEqual([]);
    // Restoring brings back every month still ahead, whichever step cancelled it.
    on("2026-07-05");
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "active");
    expect((await future(k.id)).length).toBe(9);
  }, 60_000);

  it("paused, left, rejoined, restored: the months ahead are owed", async () => {
    const k = await kid("PauseLeaveBack");
    await all(k);
    on("2026-06-10");
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "suspended");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-06-10" });
    on("2026-07-05");
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "active").catch(() => undefined);
    await studentService.rejoinStudent(w.scope, k.id);
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "active").catch(() => undefined);
    expect((await future(k.id)).length).toBe(9);
  }, 60_000);
});

describe("two things at the same moment", () => {
  it("a concession and a payment on the same due never leave it overpaid or half counted", async () => {
    for (let i = 0; i < 6; i++) {
      const k = await kid(`Race${i}`);
      await all(k);
      const april = await dueOf(k.id, "2026-04");
      const out = await Promise.allSettled([
        pay(k.id, [{ installmentId: april.id, amount: "1000.00" }]),
        feesService.createConcession(
          w.scope,
          k.assignmentId,
          { concessionType: "other", calculationType: "percentage", value: "10.00", validFrom: S.start } as Parameters<typeof feesService.createConcession>[2],
          w.adminId,
        ),
        feesBillingService.generateThrough(w.scope, { academicYearId: w.yearId, through: "2026-04-30" }),
      ]);
      for (const x of out) if (x.status === "rejected") expect((x.reason as Error).name).toBe("ServiceRefusal");
      await clean(k.id);
    }
  }, 120_000);

  it("paying and leaving at once, or waiving and paying, ends in one honest state", async () => {
    for (let i = 0; i < 6; i++) {
      const k = await kid(`Gone${i}`);
      await all(k);
      on("2026-06-10");
      const aug = await dueOf(k.id, "2026-08");
      const sep = await dueOf(k.id, "2026-09");
      const out = await Promise.allSettled([
        pay(k.id, [{ installmentId: aug.id, amount: "1000.00" }]),
        enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-06-10" }),
        pay(k.id, [{ installmentId: sep.id, amount: "500.00" }]),
        feesCollectionService.waiveInstallment(w.scope, sep.id, w.adminId),
      ]);
      for (const x of out) if (x.status === "rejected") expect((x.reason as Error).name, String(x.reason)).toBe("ServiceRefusal");
      await clean(k.id);
      expect((await duesOf(k.id)).filter((d) => d.periodKey > "2026-06" && (d.paymentStatus === "unpaid" || d.paymentStatus === "partial"))).toEqual([]);
      on(S.start);
    }
  }, 120_000);

  it("the same bounce pressed twice reopens once", async () => {
    const k = await kid("Bounce2");
    const april = await dueOf(k.id, "2026-04");
    const p = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }], {
      paymentMode: "cheque", transactionReference: "C3", bankName: "SBI", chequeDate: S.start,
    });
    const out = await Promise.allSettled([1, 2].map(() => feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "b" }, w.adminId)));
    expect(out.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await clean(k.id);
    expect(cents((await dueOf(k.id, "2026-04")).paidAmount)).toBe(0);
  }, 60_000);
});

describe("receipts", () => {
  it("numbers have no gap after refusals, and no repeat", async () => {
    const k = await kid("Numbers");
    await all(k);
    const before = (await db.select().from(feePayments).where(eq(feePayments.schoolId, w.schoolId))).length;
    for (const m of ["2026-04", "2026-05"]) {
      const d = await dueOf(k.id, m);
      await pay(k.id, [{ installmentId: d.id, amount: "1000.00" }]);
      await expect(pay(k.id, [{ installmentId: d.id, amount: "1000.00" }])).rejects.toThrow(/left to pay/);
    }
    const nums = (await db.select().from(feePayments).where(and(eq(feePayments.schoolId, w.schoolId), eq(feePayments.academicYearId, w.yearId))))
      .map((p) => Number(p.receiptNumber.split("-").pop()))
      .sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(nums.length);
    expect(nums).toEqual(nums.map((_, i) => i + 1));
    expect(before).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
