import {
  academicService,
  alertMail,
  enrollmentService,
  feeDocumentsService,
  feesAlertService,
  feesBillingService,
  feesCollectionService,
  feesCorrectionService,
  feesGuard,
  feesIntegrityService,
  feesSecondLookService,
  feesService,
  feesSessionService,
  organizationService,
  studentService,
  todayInIst,
} from "@repo/services";
import { db } from "@repo/db";
import { academicYears, feeAlerts, feeHeads, feeLinePeriods, financialTransactions, feeInstallments, feePayments, openingBalances, schools, user } from "@repo/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { isUnbilledQuestion } from "@repo/contracts/fee-questions";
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
  tuitionLineId: string;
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
  w.tuitionLineId = (
    await feesService.createFeeStructureLine(w.scope, structure.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount: "1000.00" })
  ).id;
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

  it("paused until the 28th, then left from the 21st: the month in between isn't owed", async () => {
    const k = await kid("Overlap");
    await all(k);
    on("2026-04-20");
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "suspended");
    on("2026-05-28");
    await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "active");
    expect((await dueOf(k.id, "2026-05")).paymentStatus).toBe("unpaid");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-05-21" });
    expect((await dueOf(k.id, "2026-05")).paymentStatus).toBe("cancelled");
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

describe("concessions on top of each other", () => {
  it("a second one records only what it really takes off", async () => {
    const k = await kid("Stack");
    await all(k);
    const add = (calculationType: string, value: string) =>
      feesService.createConcession(
        w.scope,
        k.assignmentId,
        { concessionType: "other", calculationType, value, feeHeadId: w.tuitionId, validFrom: S.start } as Parameters<typeof feesService.createConcession>[2],
        w.adminId,
      );
    const onDues = async () => (await duesOf(k.id)).reduce((a, d) => a + cents(d.concessionAmount), 0);
    const ten = await add("percentage", "10.00");
    expect(cents(ten.concessionAmount)).toBe(120000);
    await expect(add("flat", "11000.00")).rejects.toThrow(/10800\.00/);
    const flat = await add("flat", "10000.00");
    expect(cents(flat.concessionAmount)).toBe(1000000);
    expect(await onDues()).toBe(1120000);
    const rest = await add("percentage", "50.00");
    expect(cents(rest.concessionAmount)).toBe(80000);
    expect(await onDues()).toBe(1200000);
    await expect(add("percentage", "5.00")).rejects.toThrow(/already cover/);
  }, 60_000);
});

describe("the dues run and staff at the same moment", () => {
  it("never bills a student being marked left, or paused, right then", async () => {
    for (let i = 0; i < 8; i++) {
      const k = await kid(`Run${i}`);
      on("2026-06-10");
      const out = await Promise.allSettled([
        feesBillingService.generateInstallments(w.scope, k.assignmentId, db, { through: "all" }),
        i % 2
          ? feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "suspended")
          : enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-06-10" }),
        feesBillingService.generateInstallments(w.scope, k.assignmentId, db, { through: "all" }),
      ]);
      for (const x of out) if (x.status === "rejected") throw x.reason;
      expect((await duesOf(k.id)).filter((d) => d.periodKey > "2026-06" && d.paymentStatus !== "cancelled")).toEqual([]);
      on(S.start);
    }
  }, 120_000);
});

describe("the monthly run keeps going", () => {
  it("a price cut after a full concession doesn't stop later months being billed", async () => {
    const k = await kid("PriceCut");
    await feesService.createConcession(
      w.scope,
      k.assignmentId,
      { concessionType: "other", calculationType: "percentage", value: "100.00", validFrom: S.start } as Parameters<typeof feesService.createConcession>[2],
      w.adminId,
    );
    await feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { amount: "800.00" });
    try {
      await feesBillingService.generateInstallments(w.scope, k.assignmentId, db, { through: "2026-05-31" });
      expect((await dueOf(k.id, "2026-05")).amount).toBe("800.00");
      expect((await dueOf(k.id, "2026-04")).amount).toBe("1000.00");
    } finally {
      await feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { amount: "1000.00" });
    }
  }, 60_000);

  it("a record cancelled and restored owes the same whether or not its months were made ahead", async () => {
    const live = async (id: string) => (await duesOf(id)).filter((d) => d.paymentStatus !== "cancelled").map((d) => d.periodKey).sort();
    const ends: string[][] = [];
    for (const ahead of [true, false]) {
      const k = await kid(`Cancel${ahead}`);
      if (ahead) await all(k);
      on("2026-06-10");
      if (!ahead) await feesBillingService.generateInstallments(w.scope, k.assignmentId, db);
      await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "suspended");
      on("2026-07-15");
      await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "cancelled");
      on("2026-09-20");
      await feesBillingService.setAssignmentStatus(w.scope, k.assignmentId, "active");
      await all(k);
      ends.push(await live(k.id));
      on(S.start);
    }
    expect(ends[0]).toEqual(ends[1]);
    expect(ends[0]).not.toContain("2026-07");
    expect(ends[0]).not.toContain("2026-08");
    expect(ends[0]).toContain("2026-09");
  }, 60_000);
});

describe("what the screen showed is what is saved", () => {
  it("a payment whose total changed under the cashier is refused, and nothing is saved", async () => {
    const k = await kid("Shown");
    on("2026-04-20");
    const april = await dueOf(k.id, "2026-04");
    const lines = [{ installmentId: april.id, amount: "1000.00" }];
    await expect(pay(k.id, lines, { expectedTotal: "1000.00" })).rejects.toThrow(/total is now ₹1050\.00.*late fee of ₹50\.00/);
    expect((await dueOf(k.id, "2026-04")).paymentStatus).toBe("unpaid");
    expect((await pay(k.id, lines, { expectedTotal: "1050.00" })).totalAmount).toBe("1050.00");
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

/**
 * Found by clicking through the web desk with the reply cut off (2026-12-24): the
 * work was done, the screen said it wasn't, and staff pressed again.
 */
describe("pressing again after a lost reply", () => {
  it("a second refund from the same open box is refused; one opened since goes through", async () => {
    const k = await kid("RefundTwice");
    await all(k);
    const p = await pay(k.id, [{ installmentId: (await dueOf(k.id, "2026-04")).id, amount: "1000.00" }]);
    const refund = (alreadyRefunded: string) =>
      feesCollectionService.recordRefund(
        w.scope,
        { originalPaymentId: p.id, refundAmount: "300.00", refundDate: todayInIst(), refundMode: "cash", reason: "Overpaid", alreadyRefunded },
        w.adminId,
      );
    await refund("0.00");
    await expect(refund("0.00")).rejects.toThrow(/₹300\.00 has already been refunded/);
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("700.00");
    await refund("300.00");
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("400.00");
    await clean(k.id);
  }, 60_000);

  it("the same reference for another month of the same price is refused, naming the saved receipt", async () => {
    const k = await kid("NextMonth");
    await all(k);
    const ref = { clientReference: `web-${k.id}` };
    const april = [{ installmentId: (await dueOf(k.id, "2026-04")).id, amount: "1000.00" }];
    const p = await pay(k.id, april, ref);
    expect((await pay(k.id, april, ref)).id).toBe(p.id);
    await expect(
      pay(k.id, [{ installmentId: (await dueOf(k.id, "2026-05")).id, amount: "1000.00" }], ref),
    ).rejects.toThrow(`The payment before this was saved: ${p.receiptNumber}`);
    expect((await dueOf(k.id, "2026-05")).paidAmount).toBe("0.00");
    await clean(k.id);
  }, 60_000);

  it("a charge is added once, paid or not, and a different one is refused", async () => {
    const k = await kid("ChargeTwice");
    const add = (description: string, ref: string, paid: boolean) =>
      feesCollectionService.addOneOffCharge(
        w.scope,
        {
          studentId: k.id, academicYearId: w.yearId, description, amount: "250.00", clientReference: ref,
          paid: paid ? { paymentMode: "cash", clientReference: ref } : undefined,
        } as Parameters<typeof feesCollectionService.addOneOffCharge>[1],
        w.adminId,
      );
    const first = await add("ID card", `p-${k.id}`, true);
    expect((await add("ID card", `p-${k.id}`, true)).payment?.id).toBe(first.payment?.id);
    await expect(add("Diary", `p-${k.id}`, true)).rejects.toThrow(/The payment before this was saved/);
    const unpaid = await add("Picnic", `u-${k.id}`, false);
    expect((await add("Picnic", `u-${k.id}`, false)).due?.id).toBe(unpaid.due?.id);
    await expect(add("Trip", `u-${k.id}`, false)).rejects.toThrow(/The charge before this was saved/);
    expect((await duesOf(k.id)).filter((d) => d.periodKey.startsWith("one:"))).toHaveLength(2);
    await clean(k.id);
  }, 60_000);

  it("the same concession isn't given twice, but can be given again once withdrawn", async () => {
    const k = await kid("ConcTwice");
    await all(k);
    const give = () =>
      feesService.createConcession(
        w.scope,
        k.assignmentId,
        { concessionType: "sibling_discount", calculationType: "percentage", value: "10", feeHeadId: null, reason: "Sibling", validFrom: S.start, validTo: null } as Parameters<
          typeof feesService.createConcession
        >[2],
        w.adminId,
      );
    const first = await give();
    await expect(give()).rejects.toThrow(/already has this same concession/);
    expect((await dueOf(k.id, "2026-05")).netAmount).toBe("900.00");
    await feesService.voidConcession(w.scope, first.id, "Wrong", w.adminId);
    await give();
    expect((await dueOf(k.id, "2026-05")).netAmount).toBe("900.00");
    await clean(k.id);
  }, 60_000);
});

describe("a service started mid-year", () => {
  it("has its dues at once, so the counter asks for them today", async () => {
    const k = await kid("BusNow");
    await all(k);
    const [bus] = await db
      .insert(feeHeads)
      .values({ organizationId: w.scope.organizationId, schoolId: w.scope.schoolId!, name: `Bus ${k.id.slice(0, 8)}`, category: "optional" })
      .returning();
    const input = { studentId: k.id, academicYearId: w.yearId, feeHeadId: bus!.id, monthlyAmount: "400.00", annualAmount: "4800.00", subscribedFrom: S.start } as Parameters<
      typeof feesService.createSubscription
    >[1];
    await feesService.createSubscription(w.scope, input, w.adminId);
    const mine = async () => (await duesOf(k.id)).filter((d) => d.feeHeadId === bus!.id && d.paymentStatus !== "cancelled");
    const made = await mine();
    expect(made.length).toBeGreaterThan(0);
    expect(made.every((d) => d.netAmount === "400.00")).toBe(true);
    await expect(feesService.createSubscription(w.scope, input, w.adminId)).rejects.toThrow(/already on this service/);
    expect(await mine()).toHaveLength(made.length);
    await clean(k.id);
  }, 60_000);

  it("started again at a new price: a month a receipt already took something off keeps its own", async () => {
    const k = await kid("BusBack");
    await all(k);
    const [bus] = await db
      .insert(feeHeads)
      .values({ organizationId: w.scope.organizationId, schoolId: w.scope.schoolId!, name: `Bus back ${k.id}`, category: "optional" })
      .returning();
    const start = (monthly: string) =>
      feesService.createSubscription(
        w.scope,
        { studentId: k.id, academicYearId: w.yearId, feeHeadId: bus!.id, monthlyAmount: monthly, annualAmount: String(Number(monthly) * 12), subscribedFrom: S.start } as Parameters<
          typeof feesService.createSubscription
        >[1],
        w.adminId,
      );
    const first = await start("400.00");
    await all(k);
    const [april, june] = [await dueOf(k.id, "2026-04", bus!.id), await dueOf(k.id, "2026-06", bus!.id)];
    const p = await pay(k.id, [{ installmentId: april.id, amount: "400.00" }], {
      discounts: [{ installmentId: june.id, amount: "100.00" }], discountReason: "x",
    });
    await feesService.cancelSubscription(w.scope, first.id);
    expect((await dueOf(k.id, "2026-06", bus!.id)).paymentStatus).toBe("cancelled");
    await start("500.00");
    await all(k);
    await expect(
      feesService.createConcession(
        w.scope,
        k.assignmentId,
        { feeHeadId: bus!.id, concessionType: "sibling_discount", calculationType: "percentage", value: "50.00", validFrom: S.start } as Parameters<
          typeof feesService.createConcession
        >[2],
        w.adminId,
      ),
    ).rejects.toThrow(/don't cover services/);
    const now = async (key: string) => {
      const d = await dueOf(k.id, key, bus!.id);
      return [d.paymentStatus, d.amount, d.netAmount];
    };
    expect(await now("2026-04")).toEqual(["paid", "400.00", "400.00"]);
    expect(await now("2026-06")).toEqual(["unpaid", "400.00", "300.00"]);
    expect(await now("2026-07")).toEqual(["unpaid", "500.00", "500.00"]);
    await clean(k.id);
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "Wrong child" }, w.adminId);
    expect(await now("2026-06")).toEqual(["unpaid", "400.00", "400.00"]);
    await clean(k.id);
  }, 60_000);
});

describe("deactivating a student", () => {
  it("stops the months after today, like marking them left, and a rejoin brings them back", async () => {
    const k = await kid("Deactivated");
    await all(k);
    on("2026-08-10");
    const owed = async () => (await duesOf(k.id)).filter((d) => d.paymentStatus !== "cancelled").map((d) => d.periodKey);
    expect(await owed()).toHaveLength(12);
    await studentService.deactivateStudent(w.scope, k.id, w.adminId);
    expect(await owed()).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08"]);
    await clean(k.id);
    on("2026-08-20");
    await studentService.rejoinStudent(w.scope, k.id, w.adminId);
    expect(await owed()).toHaveLength(12);
    await clean(k.id);
  }, 60_000);
});

describe("paying before the session starts", () => {
  it("April's fee can be paid in March, and stays paid", async () => {
    const k = await kid("Early");
    on("2026-03-15");
    const p = await pay(k.id, [{ installmentId: (await dueOf(k.id, "2026-04")).id, amount: "1000.00" }]);
    expect([p.paymentDate, p.lateFeeAmount]).toEqual(["2026-03-15", "0.00"]);
    on("2026-05-01");
    expect((await dueOf(k.id, "2026-04")).paymentStatus).toBe("paid");
    // Typed in from the register once the session has begun.
    const may = await dueOf(k.id, "2026-04").then(() => all(k)).then(() => dueOf(k.id, "2026-05"));
    await pay(k.id, [{ installmentId: may.id, amount: "1000.00" }], { paymentDate: "2026-03-20" });
    await clean(k.id);
  }, 60_000);

  it("a date from the wrong year is still refused", async () => {
    const k = await kid("WrongYear");
    const april = await dueOf(k.id, "2026-04");
    const on1 = [{ installmentId: april.id, amount: "1000.00" }];
    await expect(pay(k.id, on1, { paymentDate: "2025-04-01" })).rejects.toThrow(/before|session/i);
    on("2027-01-10"); // means 10 Jan 2027, typed 2026
    await expect(pay(k.id, on1, { paymentDate: "2026-01-10" })).rejects.toThrow(/before|session/i);
  }, 60_000);
});

describe("the same payment sent again", () => {
  it("answers with the receipt when nothing changed, and says so when something did", async () => {
    const k = await kid("Again");
    const april = await dueOf(k.id, "2026-04");
    const ref = randomUUID();
    const send = (extra: Record<string, unknown> = {}) =>
      pay(k.id, [{ installmentId: april.id, amount: "500.00" }], { clientReference: ref, ...extra });
    const first = await send();
    expect((await send()).id).toBe(first.id);
    await expect(send({ paymentMode: "upi", transactionReference: "U1" })).rejects.toThrow(/payment before this was saved/);
    on("2026-04-02");
    await expect(send({ paymentDate: "2026-04-02" })).rejects.toThrow(/payment before this was saved/);
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("500.00");
  }, 60_000);
});

describe("the same amount typed again after the page reloaded", () => {
  it("asks first, and a yes takes it", async () => {
    const k = await kid("Twice");
    const april = await dueOf(k.id, "2026-04");
    const take = (amount: string, extra: Record<string, unknown> = { askIfRepeated: true }) =>
      pay(k.id, [{ installmentId: april.id, amount }], { clientReference: randomUUID(), ...extra });
    const first = await take("300.00");
    await expect(take("300.00")).rejects.toThrow(/300\.00 was already taken from this student just now \(receipt .+\)\. Take it again\?$/);
    await take("200.00"); // another amount is another payment
    await take("300.00", {}); // yes
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("800.00");
    // One that was undone doesn't count, nor one from a while ago.
    const other = await kid("Undone");
    const theirs = await dueOf(other.id, "2026-04");
    const p = await pay(other.id, [{ installmentId: theirs.id, amount: "300.00" }]);
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "wrong" }, w.adminId);
    const again = await pay(other.id, [{ installmentId: theirs.id, amount: "300.00" }], { askIfRepeated: true });
    await db.update(feePayments).set({ createdAt: sql`now() - interval '20 minutes'` }).where(eq(feePayments.id, again.id));
    await pay(other.id, [{ installmentId: theirs.id, amount: "300.00" }], { askIfRepeated: true });
    expect(first.receiptNumber).toBeTruthy();
    await clean(k.id);
    await clean(other.id);
  }, 60_000);

  it("asks even when only the first receipt carried a late fee", async () => {
    const k = await kid("LateTwice");
    on("2026-06-20");
    const april = await dueOf(k.id, "2026-04");
    const half = [{ installmentId: april.id, amount: "500.00" }];
    const first = await pay(k.id, half, { askIfRepeated: true });
    expect(first.lateFeeAmount).toBe("50.00");
    await expect(pay(k.id, half, { askIfRepeated: true })).rejects.toThrow(/₹550.00 was already taken .*Take it again\?$/);
    expect((await pay(k.id, half)).lateFeeAmount).toBe("0.00");
    await clean(k.id);
  }, 60_000);
});

describe("letting a family off", () => {
  const waive = (id: string) => feesCollectionService.waiveInstallment(w.scope, id, w.adminId);
  const undo = (id: string) => feesCollectionService.undoWaiver(w.scope, id, "by mistake", w.adminId);
  const now = async (id: string, key = "2026-04") => {
    const d = await dueOf(id, key);
    return [d.paymentStatus, d.netAmount, d.paidAmount, d.forgivenAmount];
  };

  it("the rest of a part-paid due; a bounce then asks for the paid part only", async () => {
    const k = await kid("Rest");
    const april = await dueOf(k.id, "2026-04");
    const p = await pay(k.id, [{ installmentId: april.id, amount: "700.00" }], {
      paymentMode: "cheque", transactionReference: "C7", bankName: "SBI", chequeDate: S.start,
    });
    await waive(april.id);
    expect(await now(k.id)).toEqual(["paid", "700.00", "700.00", "300.00"]);
    await expect(waive(april.id)).rejects.toThrow(/nothing left/);
    await clean(k.id);
    await feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "Bounced" }, w.adminId);
    expect(await now(k.id)).toEqual(["unpaid", "700.00", "0.00", "300.00"]);
    await waive(april.id);
    expect((await now(k.id))[0]).toBe("waived");
    await clean(k.id);
    await undo(april.id);
    expect(await now(k.id)).toEqual(["unpaid", "1000.00", "0.00", "0.00"]);
    await clean(k.id);
  }, 60_000);

  it("undoing it makes exactly that owed again", async () => {
    const k = await kid("Undo");
    const april = await dueOf(k.id, "2026-04");
    await expect(undo(april.id)).rejects.toThrow(/Nothing is waived/);
    await pay(k.id, [{ installmentId: april.id, amount: "400.00" }]);
    await waive(april.id);
    await undo(april.id);
    expect(await now(k.id)).toEqual(["partial", "1000.00", "400.00", "0.00"]);
    await expect(undo(april.id)).rejects.toThrow(/Nothing is waived/);
    await clean(k.id);
  }, 60_000);

  it("a concession withdrawn while the due was waived is gone from it when the waiver is undone", async () => {
    const k = await kid("Conc");
    const april = await dueOf(k.id, "2026-04");
    const c = await feesService.createConcession(
      w.scope,
      k.assignmentId,
      { concessionType: "sibling_discount", calculationType: "percentage", value: "10.00", validFrom: S.start } as Parameters<
        typeof feesService.createConcession
      >[2],
      w.adminId,
    );
    await waive(april.id);
    await feesService.voidConcession(w.scope, c.id, "mistake", w.adminId);
    expect((await now(k.id)).slice(0, 2)).toEqual(["waived", "900.00"]);
    await undo(april.id);
    expect(await now(k.id)).toEqual(["unpaid", "1000.00", "0.00", "0.00"]);
    await clean(k.id);
  }, 60_000);

  it("not for a month the student was away", async () => {
    const k = await kid("Gone");
    await all(k);
    const may = await dueOf(k.id, "2026-05");
    await waive(may.id);
    on("2026-04-20");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, k.enrollmentId, { to: "withdrawn", leftOn: "2026-04-20" });
    await expect(undo(may.id)).rejects.toThrow(/away/);
    expect((await now(k.id, "2026-05"))[0]).toBe("waived");
    await clean(k.id);
  }, 60_000);

  it("a waived due whose receipt's discount falls through is waived for that too", async () => {
    const k = await kid("DiscWaive");
    await all(k);
    const [april, may] = [await dueOf(k.id, "2026-04"), await dueOf(k.id, "2026-05")];
    const p = await pay(k.id, [{ installmentId: april.id, amount: "1000.00" }], {
      discounts: [{ installmentId: may.id, amount: "100.00" }], discountReason: "x",
    });
    await waive(may.id);
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "Wrong child" }, w.adminId);
    expect((await now(k.id, "2026-05")).slice(0, 2)).toEqual(["waived", "1000.00"]);
    await clean(k.id);
  }, 60_000);
});

describe("the check on every save", () => {
  const alertsOf = (studentId: string) => db.select().from(feeAlerts).where(eq(feeAlerts.studentId, studentId));
  /** The books made wrong by hand, as a bug would. */
  const spoil = (id: string) => db.update(feeInstallments).set({ paidAmount: "300.00", paymentStatus: "partial" }).where(eq(feeInstallments.id, id));
  type Inside = { applyToOpeningBalances: (tx: Pick<typeof db, "update">) => Promise<void> };
  /** A payment that writes one amount too many. */
  const buggy = (id: string) =>
    vi.spyOn(feesCollectionService as unknown as Inside, "applyToOpeningBalances").mockImplementation(async (tx) => {
      await tx.update(feeInstallments).set({ paidAmount: sql`paid_amount + 1` }).where(eq(feeInstallments.id, id));
    });
  beforeEach(() => {
    feesGuard.mode = "block";
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterAll(() => {
    feesGuard.mode = "block";
    vi.restoreAllMocks();
  });

  it("block: a save that breaks the books is undone, whole", async () => {
    const k = await kid("Block");
    const april = await dueOf(k.id, "2026-04");
    buggy(april.id);
    await expect(pay(k.id, [{ installmentId: april.id, amount: "500.00" }])).rejects.toThrow(/not saved/);
    expect(await db.select().from(feePayments).where(eq(feePayments.studentId, k.id))).toEqual([]);
    expect(await db.select().from(financialTransactions).where(eq(financialTransactions.studentId, k.id))).toEqual([]);
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("0.00");
    expect((await alertsOf(k.id)).map((a) => [a.rule, a.foundBy])).toEqual([["R9", "payment"]]);
  }, 60_000);

  it("watch: it is saved, and told once", async () => {
    const k = await kid("Watch");
    const april = await dueOf(k.id, "2026-04");
    feesGuard.mode = "watch";
    buggy(april.id);
    await pay(k.id, [{ installmentId: april.id, amount: "500.00" }]);
    vi.mocked((feesCollectionService as unknown as Inside).applyToOpeningBalances).mockRestore();
    await pay(k.id, [{ installmentId: april.id, amount: "100.00" }]);
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("601.00");
    expect(await alertsOf(k.id)).toHaveLength(1);
  }, 60_000);

  it("block: what was already wrong never stops a new payment", async () => {
    const k = await kid("Old");
    await all(k);
    await spoil((await dueOf(k.id, "2026-04")).id);
    const p = await pay(k.id, [{ installmentId: (await dueOf(k.id, "2026-05")).id, amount: "1000.00" }]);
    expect(p.receiptNumber).toBeTruthy();
    expect(await alertsOf(k.id)).toHaveLength(1);
  }, 60_000);

  it("a check that fails or is too slow costs nothing but itself", async () => {
    const k = await kid("Crash");
    const april = await dueOf(k.id, "2026-04");
    vi.spyOn(feesIntegrityService, "check").mockImplementation(async (_filter, exec) => {
      await exec?.execute(sql`select nothing from nowhere`);
      return [];
    });
    await pay(k.id, [{ installmentId: april.id, amount: "500.00" }]);
    vi.mocked(feesIntegrityService.check).mockRestore();
    expect((await dueOf(k.id, "2026-04")).paidAmount).toBe("500.00");
    const told = await db.select().from(feeAlerts).where(and(eq(feeAlerts.schoolId, w.schoolId), eq(feeAlerts.rule, "CHECK")));
    expect(told).toHaveLength(1);
    await clean(k.id);

    const slow = db.transaction(async (tx) => {
      const failed = await tx
        .transaction((inner) => feesIntegrityService.check({ schoolId: w.schoolId, studentIds: [k.id], giveUpMs: 1 }, inner))
        .then(() => false, () => true);
      // The transaction lives on, with no limit left on it.
      const [row] = await tx.execute<{ t: string }>(sql`select current_setting('statement_timeout') as t`);
      return [failed, row?.t];
    });
    expect((await slow)[1]).toBe("0");
  }, 60_000);
});

describe("what closing a session and a No Dues paper used to miss", () => {
  it("No Dues: refused for money owed in last session while it is still closing", async () => {
    on("2026-04-20");
    const k = await kid("TwoYears");
    await all(k);
    for (const d of (await duesOf(k.id)).filter((x) => x.academicYearId === w.yearId)) {
      await feesCollectionService.waiveInstallment(w.scope, d.id, w.adminId);
    }
    const paper = () => feeDocumentsService.noDues(w.scope, { academicYearId: w.yearId, studentId: k.id }, true);
    expect((await paper())?.html).toBeTruthy();
    const [old] = await db
      .insert(feeInstallments)
      .values({
        organizationId: w.orgId, schoolId: w.schoolId, studentId: k.id, academicYearId: w.oldYearId, feeHeadId: w.tuitionId,
        periodKey: `one:${randomUUID()}`, description: "Old", amount: "700.00", netAmount: "700.00", dueDate: "2026-02-10", lateFeeExempt: true,
      })
      .returning();
    await expect(paper()).rejects.toThrow(/still owes .*700.* from 2025-26/);
    await feesCollectionService.waiveInstallment(w.scope, old!.id, w.adminId);
    expect((await paper())?.html).toBeTruthy();
  }, 60_000);

  it("No Dues: refused while a month up to now was never charged", async () => {
    on("2026-06-20");
    const k = await kid("Uncharged");
    await feesBillingService.generateInstallments(w.scope, k.assignmentId, undefined, { through: "2026-06-30" });
    const mine = (await duesOf(k.id)).filter((d) => d.dueDate <= "2026-06-30");
    for (const d of mine) await feesCollectionService.waiveInstallment(w.scope, d.id, w.adminId);
    await db.delete(feeInstallments).where(eq(feeInstallments.id, (await dueOf(k.id, "2026-06")).id));
    await expect(feeDocumentsService.noDues(w.scope, { academicYearId: w.yearId, studentId: k.id }, true)).rejects.toThrow(/never charged/);
    await feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] });
  }, 60_000);

  it("closing: automatic bills what was missed and carries it; paused asks first", async () => {
    on("2026-04-20");
    const oldPlan = await feesService.createFeeStructure(w.scope, { academicYearId: w.oldYearId, classId: w.classId, name: "Old six" }, w.adminId);
    await db.update(academicYears).set({ status: "active" }).where(eq(academicYears.id, w.oldYearId));
    await feesService.createFeeStructureLine(w.scope, oldPlan.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount: "500.00", periodKeys: ["2026-02", "2026-03"] });
    const k = await kid("Unbilled", w.oldYearId, "2025-04-01");
    on("2026-02-20");
    await feesBillingService.startBilling(w.scope, oldPlan.id, w.adminId);
    on("2026-04-20");
    // The hourly job never ran in March: that is missing for both students here.
    await db.update(academicYears).set({ status: "closing" }).where(eq(academicYears.id, w.oldYearId));
    const mode = (m: "monthly_auto" | "monthly_manual") => db.update(schools).set({ feeGenerationMode: m }).where(eq(schools.id, w.schoolId));
    const carried = async () =>
      (await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, k.id), eq(openingBalances.status, "unpaid")))).map((b) => b.amount);

    await mode("monthly_manual");
    const asked = await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId).catch((e: Error) => e.message);
    expect(asked).toMatch(/^2 fees of 2025-26, ₹1000\.00 in all, were never charged/);
    expect(isUnbilledQuestion(String(asked))).toBe(true);
    await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId, { leaveUnbilled: true });
    expect(await carried()).toEqual(["500.00"]);
    await feesSessionService.reopenSession(w.scope, w.oldYearId, "charge March", w.adminId);

    await mode("monthly_auto");
    await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
    expect(await carried()).toEqual(["1000.00"]);
    await feesSessionService.reopenSession(w.scope, w.oldYearId, "test", w.adminId);
    await clean(k.id);
  }, 60_000);

  it("asks about months of a session whose billing started only after it had ended", async () => {
    on("2026-04-20");
    const status = (st: "upcoming" | "closing") => db.update(academicYears).set({ status: st }).where(eq(academicYears.id, w.oldYearId));
    await status("upcoming");
    const seven = await academicService.createClass(w.scope, { name: "Seven", numericOrder: 7 });
    const plan = await feesService.createFeeStructure(w.scope, { academicYearId: w.oldYearId, classId: seven.id, name: "Late start" }, w.adminId);
    await feesService.createFeeStructureLine(w.scope, plan.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount: "900.00" });
    await feesBillingService.startBilling(w.scope, plan.id, w.adminId);
    n += 1;
    const s = await studentService.createStudent(w.scope, {
      admissionNumber: `${RUN}-${n}`, firstName: "LateStart", lastName: "Audit", dateOfBirth: "2014-01-01", gender: "other",
    } as Parameters<typeof studentService.createStudent>[1]);
    const e = await enrollmentService.createEnrollment(w.scope, {
      studentId: s.id, academicYearId: w.oldYearId, classId: seven.id, enrollmentDate: "2025-04-01", isNewAdmission: false,
    } as Parameters<typeof enrollmentService.createEnrollment>[1]);
    await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id }, w.adminId);
    const made = await duesOf(s.id);
    expect(made).toHaveLength(12);
    expect(made.every((d) => d.dueDate > "2026-03-31")).toBe(true);
    await db.delete(feeInstallments).where(and(eq(feeInstallments.studentId, s.id), sql`period_key in ('2026-02', '2026-03')`));
    await status("closing");
    await db.update(schools).set({ feeGenerationMode: "monthly_manual" }).where(eq(schools.id, w.schoolId));
    const asked = await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId).catch((err: Error) => err.message);
    expect(asked).toMatch(/2 fees of 2025-26, ₹1800\.00 in all/);
    await db.update(schools).set({ feeGenerationMode: "monthly_auto" }).where(eq(schools.id, w.schoolId));
    await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
    expect(await duesOf(s.id)).toHaveLength(12);
    await feesSessionService.reopenSession(w.scope, w.oldYearId, "test", w.adminId);
  }, 60_000);
});

describe("a concession withdrawn while a due wasn't owed", () => {
  // Withdrawing says: dues not yet paid go back to full, money received isn't changed.
  const world = async (tag: string) => {
    const k = await kid(tag);
    await all(k);
    const c = await feesService.createConcession(
      w.scope,
      k.assignmentId,
      { concessionType: "sibling_discount", calculationType: "percentage", value: "10.00", validFrom: S.start } as Parameters<typeof feesService.createConcession>[2],
      w.adminId,
    );
    const withdraw = () => feesService.voidConcession(w.scope, c.id, "mistake", w.adminId);
    const net = async (key: string) => {
      const d = await dueOf(k.id, key);
      return [d.paymentStatus, d.netAmount];
    };
    const good = async () => {
      await clean(k.id);
      expect(await feesSecondLookService.check(w.schoolId, { studentIds: [k.id], settleMs: 0 })).toEqual([]);
    };
    return { k, c, withdraw, net, good };
  };

  it("a paid month keeps it, and loses it when the payment is undone", async () => {
    const { k, withdraw, net, good } = await world("VoidUndo");
    const [april, may, june] = [await dueOf(k.id, "2026-04"), await dueOf(k.id, "2026-05"), await dueOf(k.id, "2026-06")];
    const one = (d: { id: string }) => [{ installmentId: d.id, amount: "900.00" }];
    const cash = await pay(k.id, one(april));
    const cheque = await pay(k.id, one(may), { paymentMode: "cheque", transactionReference: "V1", bankName: "SBI", chequeDate: S.start });
    const back = await pay(k.id, one(june));
    await withdraw();
    expect(await net("2026-04")).toEqual(["paid", "900.00"]);
    await good();
    await feesCollectionService.reversePayment(w.scope, { paymentId: cash.id, reason: "Wrong child" }, w.adminId);
    await feesCollectionService.bouncePayment(w.scope, { paymentId: cheque.id, reason: "Bounced" }, w.adminId);
    await feesCollectionService.recordRefund(w.scope, { originalPaymentId: back.id, refundAmount: "900.00", refundDate: S.start, refundMode: "cash", reason: "Paid twice" } as Parameters<typeof feesCollectionService.recordRefund>[1], w.adminId);
    for (const key of ["2026-04", "2026-05", "2026-06"]) expect(await net(key)).toEqual(["unpaid", "1000.00"]);
    await good();
  }, 60_000);

  it("one still given stays on the month when the payment is undone", async () => {
    const { k, net, good } = await world("KeptUndo");
    const april = await dueOf(k.id, "2026-04");
    const p = await pay(k.id, [{ installmentId: april.id, amount: "900.00" }]);
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "Wrong child" }, w.adminId);
    expect(await net("2026-04")).toEqual(["unpaid", "900.00"]);
    await good();
  }, 60_000);

  it("a cancelled month comes back at full: charged again, un-paused, rejoined", async () => {
    const a = await world("VoidStaff");
    const may = await dueOf(a.k.id, "2026-05");
    await feesBillingService.cancelDue(w.scope, may.id);
    await a.withdraw();
    await feesBillingService.restoreDue(w.scope, may.id, "owed after all", w.adminId);
    expect(await a.net("2026-05")).toEqual(["unpaid", "1000.00"]);
    await a.good();

    const b = await world("VoidPause");
    await feesBillingService.setAssignmentStatus(w.scope, b.k.assignmentId, "suspended");
    await b.withdraw();
    await feesBillingService.setAssignmentStatus(w.scope, b.k.assignmentId, "active");
    expect(await b.net("2026-06")).toEqual(["unpaid", "1000.00"]);
    await b.good();

    const c = await world("VoidLeft");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, c.k.enrollmentId, { to: "withdrawn", leftOn: S.start });
    await c.withdraw();
    await studentService.rejoinStudent(w.scope, c.k.id, w.adminId);
    expect(await c.net("2026-06")).toEqual(["unpaid", "1000.00"]);
    await c.good();
  }, 60_000);

  it("undoing something while a payment is being saved: one waits for the other, neither fails", async () => {
    const { k } = await world("LockOrder");
    const dues = (await db.select().from(feeInstallments).where(eq(feeInstallments.studentId, k.id))).sort((a, b) => (a.id < b.id ? -1 : 1));
    const [first, last] = [dues[0]!, dues.at(-1)!];
    const paid = () => pay(k.id, [{ installmentId: last.id, amount: last.netAmount }]);
    /** Takes the student's dues one after the other, as saving a payment does, with `undo` in the middle. */
    const during = async (undo: () => Promise<unknown>) => {
      let running: Promise<unknown> = Promise.resolve();
      await db.transaction(async (tx) => {
        await tx.select().from(feeInstallments).where(eq(feeInstallments.id, first.id)).for("update");
        running = undo().then(() => "done", (e: unknown) => e);
        await new Promise((r) => setTimeout(r, 400));
        await tx.select().from(feeInstallments).where(eq(feeInstallments.id, last.id)).for("update");
      });
      expect(await running).toBe("done");
    };
    const one = await paid();
    await during(() => feesCollectionService.reversePayment(w.scope, { paymentId: one.id, reason: "Wrong child" }, w.adminId));
    const two = await paid();
    await during(() =>
      feesCollectionService.recordRefund(w.scope, { originalPaymentId: two.id, refundAmount: last.netAmount, refundDate: S.start, refundMode: "cash", reason: "Paid twice" } as Parameters<typeof feesCollectionService.recordRefund>[1], w.adminId),
    );
    await feesBillingService.cancelDue(w.scope, last.id);
    await during(() => feesBillingService.restoreDue(w.scope, last.id, "owed after all", w.adminId));
    await feesCollectionService.waiveInstallment(w.scope, last.id, w.adminId);
    await during(() => feesCollectionService.undoWaiver(w.scope, last.id, "by mistake", w.adminId));
    await clean(k.id);
  }, 60_000);
});

describe("what the last random schools found", () => {
  it("a month refunded while billing was paused is owed again after it restarts, also on a new plan", async () => {
    const eight = await academicService.createClass(w.scope, { name: "Eight", numericOrder: 8 });
    const plan = async (name: string, amount: string) => {
      const p = await feesService.createFeeStructure(w.scope, { academicYearId: w.yearId, classId: eight.id, name }, w.adminId);
      await feesService.createFeeStructureLine(w.scope, p.id, { feeHeadId: w.tuitionId, frequency: "monthly", amount });
      await feesBillingService.startBilling(w.scope, p.id, w.adminId);
      return p.id;
    };
    const [one, two] = [await plan("Eight one", "1000.00"), await plan("Eight two", "800.00")];
    n += 1;
    const s = await studentService.createStudent(w.scope, {
      admissionNumber: `${RUN}-${n}`, firstName: "MovedPaused", lastName: "Audit", dateOfBirth: "2014-01-01", gender: "other",
    } as Parameters<typeof studentService.createStudent>[1]);
    const e = await enrollmentService.createEnrollment(w.scope, {
      studentId: s.id, academicYearId: w.yearId, classId: eight.id, enrollmentDate: S.start, isNewAdmission: false,
    } as Parameters<typeof enrollmentService.createEnrollment>[1]);
    const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id, feeStructureId: one }, w.adminId);
    const at = { studentId: s.id, academicYearId: w.yearId, feeStructureId: two, startsOn: null, skipHeads: [] };
    const shown = await feesCorrectionService.previewMove(w.scope, at);
    await feesCorrectionService.movePlan(w.scope, { ...at, expected: shown.dueAfter }, w.adminId);
    await feesBillingService.generateInstallments(w.scope, assignment.id, db, { through: "all" });
    const july = await dueOf(s.id, "2026-07");
    expect(july.netAmount).toBe("800.00");
    const p = await pay(s.id, [{ installmentId: july.id, amount: "800.00" }]);
    on("2026-05-10");
    await feesBillingService.setAssignmentStatus(w.scope, assignment.id, "suspended");
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "Wrong child" }, w.adminId);
    expect((await dueOf(s.id, "2026-07")).cancelReason).toBe("paused");
    await feesBillingService.setAssignmentStatus(w.scope, assignment.id, "active");
    const now = await dueOf(s.id, "2026-07");
    expect([now.paymentStatus, now.netAmount]).toEqual(["unpaid", "800.00"]);
    await clean(s.id);
  }, 60_000);

  it("a new-students-only fee can't be charged again once they aren't new", async () => {
    const nine = await academicService.createClass(w.scope, { name: "Nine", numericOrder: 9 });
    const [adm] = await db.insert(feeHeads).values({ organizationId: w.orgId, schoolId: w.schoolId, name: "Admission nine", category: "regular" }).returning();
    const p = await feesService.createFeeStructure(w.scope, { academicYearId: w.yearId, classId: nine.id, name: "Nine" }, w.adminId);
    await feesService.createFeeStructureLine(w.scope, p.id, { feeHeadId: adm!.id, frequency: "once", amount: "500.00", whoPays: "new_students" } as Parameters<typeof feesService.createFeeStructureLine>[2]);
    await feesBillingService.startBilling(w.scope, p.id, w.adminId);
    n += 1;
    const s = await studentService.createStudent(w.scope, {
      admissionNumber: `${RUN}-${n}`, firstName: "NotNew", lastName: "Audit", dateOfBirth: "2014-01-01", gender: "other",
    } as Parameters<typeof studentService.createStudent>[1]);
    const e = await enrollmentService.createEnrollment(w.scope, {
      studentId: s.id, academicYearId: w.yearId, classId: nine.id, enrollmentDate: S.start, isNewAdmission: true,
    } as Parameters<typeof enrollmentService.createEnrollment>[1]);
    const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id }, w.adminId);
    const due = await dueOf(s.id, "once", adm!.id);
    await feesBillingService.cancelDue(w.scope, due.id);
    await feesBillingService.setNewStudent(w.scope, assignment.id, false);
    await expect(feesBillingService.restoreDue(w.scope, due.id, "by mistake", w.adminId)).rejects.toThrow(/only for new students/);
    await feesBillingService.setNewStudent(w.scope, assignment.id, true);
    await feesBillingService.restoreDue(w.scope, due.id, "by mistake", w.adminId);
    expect((await dueOf(s.id, "once", adm!.id)).paymentStatus).toBe("unpaid");
    await clean(s.id);
  }, 60_000);
});

describe("the second calculation", () => {
  beforeEach(() => on("2026-06-20"));
  const look = async (studentId: string) => (await feesSecondLookService.check(w.schoolId, { studentIds: [studentId], settleMs: 0 })).map((b) => `${b.rule}: ${b.message}`);
  const bill = () => feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] });
  const lineOf = async (key: string) => {
    const rows = await db
      .select({ id: feeLinePeriods.id, amount: feeLinePeriods.amount })
      .from(feeLinePeriods)
      .where(and(eq(feeLinePeriods.schoolId, w.schoolId), eq(feeLinePeriods.periodKey, key)));
    return rows[0]!;
  };

  it("says nothing about a student billed right, and finds each thing done wrong", async () => {
    const k = await kid("Looked");
    await bill();
    expect(await look(k.id)).toEqual([]);
    const april = await dueOf(k.id, "2026-04");
    const may = await dueOf(k.id, "2026-05");

    // Charged the wrong price, with books that still agree.
    await db.update(feeInstallments).set({ amount: "900.00", netAmount: "900.00" }).where(eq(feeInstallments.id, april.id));
    expect(await feesIntegrityService.check({ schoolId: w.schoolId, studentIds: [k.id] })).toEqual([]);
    expect(await look(k.id)).toEqual([expect.stringMatching(/^R2: .*2026-04 is ₹900\.00; the plan says ₹1000\.00/)]);
    await db.update(feeInstallments).set({ amount: april.amount, netAmount: april.netAmount }).where(eq(feeInstallments.id, april.id));

    // A concession nobody granted.
    await db.update(feeInstallments).set({ concessionAmount: "100.00", netAmount: sql`net_amount - 100` }).where(eq(feeInstallments.id, april.id));
    expect(await look(k.id)).toEqual([expect.stringMatching(/^R6: .*2026-04 has ₹100\.00 of concession; what was granted comes to ₹0\.00/)]);
    await db.update(feeInstallments).set({ concessionAmount: "0.00", netAmount: april.netAmount }).where(eq(feeInstallments.id, april.id));

    // Cancelled as if they had left; then not there at all.
    await db.update(feeInstallments).set({ paymentStatus: "cancelled", cancelReason: "left" }).where(eq(feeInstallments.id, may.id));
    expect(await look(k.id)).toEqual([expect.stringMatching(/^R4: .*2026-05 is cancelled \(left\)/)]);
    await db.delete(feeInstallments).where(eq(feeInstallments.id, may.id));
    expect(await look(k.id)).toEqual([expect.stringMatching(/^R4: .*2026-05 was never charged/)]);
    await bill();
    expect(await look(k.id)).toEqual([]);
  }, 60_000);

  it("a price changed later says nothing about dues already made, staff cancelling one is their call", async () => {
    const k = await kid("Repriced");
    await bill();
    const may = await lineOf("2026-05");
    await feesService.updateLinePeriod(w.scope, may.id, { amount: "1500.00" });
    expect(await look(k.id)).toEqual([]);
    await feesService.updateLinePeriod(w.scope, may.id, { amount: may.amount });
    expect(await look(k.id)).toEqual([]);
    const due = await dueOf(k.id, "2026-05");
    await db.update(feeInstallments).set({ paymentStatus: "cancelled", cancelReason: "staff" }).where(eq(feeInstallments.id, due.id));
    expect(await look(k.id)).toEqual([]);
  }, 60_000);

  it("a daily check mails each problem once, tries again when the mail fails, and closes what was put right", async () => {
    const mails: { subject: string; text: string; to: string[] }[] = [];
    let up = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      if (!up) return new Response("down", { status: 500 });
      mails.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.assign(alertMail, { key: "test-only", to: "owner@example.test" });
    try {
      await db.update(feeAlerts).set({ resolvedAt: sql`now()` }).where(isNull(feeAlerts.resolvedAt));
      vi.spyOn(feesIntegrityService, "schoolsToCheck").mockResolvedValue([w.schoolId]);
      const k = await kid("Mailed");
      await bill();
      const april = await dueOf(k.id, "2026-04");
      await db.delete(feeInstallments).where(eq(feeInstallments.id, april.id));
      await feesIntegrityService.checkAll();
      await expect(feesAlertService.tell()).rejects.toThrow(/500/);
      up = true;
      expect((await feesAlertService.tell()).sent).toBeGreaterThan(0);
      expect(mails).toHaveLength(1);
      expect(mails[0]!.to).toEqual(["owner@example.test"]);
      expect(mails[0]!.text).toMatch(/Mailed[\s\S]*2026-04 was never charged/);
      // Found again the next day: not told again.
      await feesIntegrityService.checkAll();
      expect(await feesAlertService.tell()).toEqual({ sent: 0, waiting: 0 });
      // Put right: closed. Broken again: a new mail.
      await bill();
      await feesIntegrityService.checkAll();
      expect(await db.select().from(feeAlerts).where(and(eq(feeAlerts.studentId, k.id), isNull(feeAlerts.resolvedAt)))).toEqual([]);
      await db.delete(feeInstallments).where(eq(feeInstallments.id, (await dueOf(k.id, "2026-04")).id));
      await feesIntegrityService.checkAll();
      expect((await feesAlertService.tell()).sent).toBe(1);
      await bill();
      // One look failing is told, and hides nothing the other found.
      vi.spyOn(feesSecondLookService, "check").mockRejectedValue(new Error("boom"));
      const { breaks } = await feesIntegrityService.checkAll();
      expect(breaks.some((b) => b.rule === "CHECK")).toBe(true);
    } finally {
      Object.assign(alertMail, { key: undefined, to: undefined });
      vi.restoreAllMocks();
    }
  }, 60_000);
});
