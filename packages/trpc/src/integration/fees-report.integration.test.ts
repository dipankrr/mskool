import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesReportService,
  feesService,
  organizationService,
  studentService,
} from "@repo/services";
import { feeMonthClassSchema, feeMonthReportSchema } from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, feeHeads, feeInstallments, user } from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * THE MONTHLY FEE REPORT, against a story worked out by hand. Two students,
 * ₹1,000 a month. Asha also owes ₹500 from last session.
 *
 *  5 Apr  Asha pays ₹2,000 cash: April, and May ahead
 * 10 May  Bela's ₹1,000 cheque for April, waiting
 * 20 May  Bela pays ₹400 of May by UPI
 *  3 Jun  that cheque bounces
 * 12 Jun  Asha pays ₹1,500 cash: June, and last session's ₹500
 * 15 Jun  ₹300 of Asha's April receipt is refunded: it comes off May, the newest
 *  2 Jul  Asha's June receipt is reversed
 * 10 Jul  Bela pays ₹1,000 cash for June
 */
const RUN = `fr-${randomUUID().slice(0, 8)}`;
type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as { scope: Scope; other: Scope; yearId: string; admin: string; asha: string; bela: string; classId: string };
const make = {} as { kid: (firstName: string) => Promise<string>; pay: (studentId: string, date: string, mode: string, dues: [number, string][]) => Promise<unknown> };
const on = (date: string) => vi.setSystemTime(new Date(`${date}T05:00:00.000Z`));

async function due(studentId: string, month: number) {
  const [row] = await db.select().from(feeInstallments).where(and(eq(feeInstallments.studentId, studentId), eq(feeInstallments.periodMonth, month)));
  if (!row) throw new Error(`no due for month ${month}`);
  return row.id;
}
const report = async (month?: string, scope = w.scope) => {
  const out = await feesReportService.month([scope], { organizationId: scope.organizationId, academicYearId: w.yearId, month }, true);
  return out && feeMonthReportSchema.parse(out);
};
const must = async (month?: string) => {
  const out = await report(month);
  if (!out) throw new Error("no report");
  return out;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on("2026-04-01");
  const org = await organizationService.createOrganization({ name: RUN, legalName: RUN, slug: RUN });
  const school = async (code: string) => {
    const row = await organizationService.createSchool(org.id, { name: code, legalName: code, code, board: "cbse" });
    return { organizationId: org.id, schoolId: row.id, classId: null, sectionId: null } as Scope;
  };
  w.scope = await school("FRA");
  w.other = await school("FRB");
  const tenant = { organizationId: org.id, schoolId: w.scope.schoolId! };
  const [year] = await db
    .insert(academicYears)
    .values({ ...tenant, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active" })
    .returning();
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${RUN}`, name: "Meena", email: `${RUN}@test.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  const [head] = await db.insert(feeHeads).values({ ...tenant, name: "Tuition", category: "regular" }).returning();
  w.yearId = year!.id;
  w.admin = admin!.id;
  const klass = await academicService.createClass(w.scope, { name: "Six", numericOrder: 6 });
  w.classId = klass.id;
  const plan = await feesService.createFeeStructure(w.scope, { academicYearId: w.yearId, classId: klass.id, name: "Six" }, w.admin);
  await feesService.createFeeStructureLine(w.scope, plan.id, { feeHeadId: head!.id, frequency: "monthly", amount: "1000.00", whoPays: "everyone" } as never);
  await feesBillingService.startBilling(w.scope, plan.id, w.admin);
  const kid = async (firstName: string) => {
    const s = await studentService.createStudent(w.scope, { admissionNumber: `${RUN}-${firstName}`, firstName, lastName: "Sen", dateOfBirth: "2014-01-01", gender: "other" } as never);
    const e = await enrollmentService.createEnrollment(w.scope, { studentId: s.id, academicYearId: w.yearId, classId: klass.id, enrollmentDate: "2026-04-01" } as never);
    const { assignment } = await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id, feeStructureId: plan.id, feeEffectiveFrom: "2026-04-01" } as never, w.admin);
    await feesBillingService.generateInstallments(w.scope, assignment.id, db, { through: "all" });
    return s.id;
  };
  w.asha = await kid("Asha");
  w.bela = await kid("Bela");
  const opening = await feesBillingService.createOpeningBalance(w.scope, { studentId: w.asha, academicYearId: w.yearId, amount: "500.00" } as never, w.admin);

  const pay = (studentId: string, date: string, paymentMode: string, allocations: [number, string][], extra = {}) => {
    on(date);
    return Promise.all(allocations.map(async ([m, amount]) => ({ installmentId: await due(studentId, m), amount }))).then((rows) =>
      feesCollectionService.recordPayment(
        w.scope,
        { studentId, academicYearId: w.yearId, paymentDate: date, paymentMode, allocations: rows, ...extra } as never,
        w.admin,
      ),
    );
  };
  Object.assign(make, { kid, pay });
  const id = (x: unknown) => ((x as { payment?: { id: string } }).payment ?? (x as { id: string })).id;
  const april = id(await pay(w.asha, "2026-04-05", "cash", [[4, "1000.00"], [5, "1000.00"]]));
  const cheque = id(await pay(w.bela, "2026-05-10", "cheque", [[4, "1000.00"]], { transactionReference: "112233", bankName: "SBI", chequeDate: "2026-05-10" }));
  await pay(w.bela, "2026-05-20", "upi", [[5, "400.00"]], { transactionReference: "upi1" });
  on("2026-06-03");
  await feesCollectionService.bouncePayment(w.scope, { paymentId: cheque, reason: "Not enough balance" }, w.admin);
  const june = id(await pay(w.asha, "2026-06-12", "cash", [[6, "1000.00"]], { openingBalanceAllocations: [{ openingBalanceId: opening.id, amount: "500.00" }] }));
  on("2026-06-15");
  await feesCollectionService.recordRefund(w.scope, { originalPaymentId: april, refundAmount: "300.00", refundDate: "2026-06-15", refundMode: "cash", reason: "Paid too much" } as never, w.admin);
  on("2026-07-02");
  await feesCollectionService.reversePayment(w.scope, { paymentId: june, reason: "Entered twice" }, w.admin);
  await pay(w.bela, "2026-07-10", "cash", [[6, "1000.00"]]);
  on("2026-07-20");
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
});

describe("the monthly fee report", () => {
  it("April: a payment that covers a later month too", async () => {
    const r = await must("2026-04");
    expect(r).toMatchObject({ from: "2026-04-01", to: "2026-04-30", running: false });
    expect(r.received).toMatchObject({ net: "2000.00", back: "0.00", ways: [{ mode: "cash", amount: "2000.00" }], before: null });
    expect(r.paidFor).toMatchObject({ thisMonth: "1000.00", ahead: "1000.00", older: "0.00", lastSession: "0.00", heads: [{ name: "Tuition", amount: "2000.00" }] });
    expect(r.fees).toEqual({ billed: "2000.00", discounts: "0.00", left: "1000.00", students: 2, unpaid: 1 });
    expect(r.owed).toEqual({ open: "500.00", again: "0.00", paid: "1000.00", paidBefore: "0.00", close: "1500.00" });
  });

  it("May: a cheque that bounced later was never counted as money, but the due was paid until it did", async () => {
    const r = await must("2026-05");
    expect(r.received).toMatchObject({ net: "400.00", ways: [{ mode: "upi", amount: "400.00" }], before: { month: "2026-04", net: "2000.00" } });
    expect(r.fees).toMatchObject({ left: "600.00", unpaid: 1 });
    expect(r.owed).toEqual({ open: "1500.00", again: "0.00", paid: "2400.00", paidBefore: "1000.00", close: "1100.00" });
    expect(r.corrections).toEqual([]);
  });

  it("June: the bounce and the refund land in the month they happened", async () => {
    const r = await must("2026-06");
    expect(r.received).toMatchObject({ net: "1200.00", back: "300.00", ways: [{ mode: "cash", amount: "1500.00" }] });
    expect(r.paidFor).toMatchObject({ thisMonth: "1000.00", lastSession: "500.00" });
    expect(r.corrections.map((c) => [c.kind, c.counted, c.amount, c.date, c.studentName, c.by])).toEqual([
      ["refund", true, "300.00", "2026-06-15", "Asha Sen", "Meena"],
      ["bounced", false, "1000.00", "2026-06-03", "Bela Sen", "Meena"],
    ]);
    expect(r.fees).toMatchObject({ left: "1000.00", unpaid: 1 });
    // Asha: ₹300 of May. Bela: April, ₹600 of May, June.
    expect(r.owed).toEqual({ open: "1100.00", again: "0.00", paid: "200.00", paidBefore: "0.00", close: "2900.00" });
    expect(r.who).toEqual([{ name: "Meena", receipts: 1, cash: "1500.00", other: "0.00" }]);
  });

  it("July, still running: a reversed June receipt comes off July and leaves June alone", async () => {
    const r = await must();
    expect(r).toMatchObject({ month: "2026-07", to: "2026-07-20", running: true });
    expect(r.received).toMatchObject({ net: "-500.00", back: "1500.00", before: { month: "2026-06", to: "2026-06-20", net: "1200.00" } });
    expect(r.paidFor).toMatchObject({ thisMonth: "0.00", older: "1000.00" });
    expect(r.owed).toEqual({ open: "2900.00", again: "0.00", paid: "-500.00", paidBefore: "0.00", close: "5400.00" });
    expect(r.months.map((m) => m.received)).toEqual(["2000.00", "400.00", "1200.00", "-500.00", ...Array(8).fill(null)]);
    // A month still to come, or outside the session, reads as the running one.
    expect((await must("2026-09")).month).toBe("2026-07");
    expect((await must("2020-01")).month).toBe("2026-07");
  });

  it("a class's list says who hadn't paid, and who has since", async () => {
    const list = async (month: string) =>
      feeMonthClassSchema
        .parse(await feesReportService.classStudents([w.scope], { organizationId: w.scope.organizationId, academicYearId: w.yearId, month, classId: w.classId }, true))
        .students.map((s) => [s.studentName, s.fees, s.left, s.leftNow]);
    expect(await list("2026-04")).toEqual([["Bela Sen", "1000.00", "1000.00", "1000.00"]]);
    expect(await list("2026-05")).toEqual([["Bela Sen", "1000.00", "600.00", "600.00"]]);
    expect(await list("2026-06")).toEqual([["Bela Sen", "1000.00", "1000.00", "0.00"]]);
  });

  it("a refund comes off the newest due first, as everywhere else", async () => {
    const chitra = await make.kid("Chitra");
    const paid = (await make.pay(chitra, "2026-07-20", "cash", [[7, "1000.00"], [8, "1000.00"]])) as { payment?: { id: string }; id?: string };
    on("2026-07-21");
    // ₹1,200 back: all of August, then ₹200 of July.
    await feesCollectionService.recordRefund(w.scope, { originalPaymentId: paid.payment?.id ?? paid.id!, refundAmount: "1200.00", refundDate: "2026-07-21", refundMode: "cash", reason: "Paid twice" } as never, w.admin);
    const list = await feesReportService.classStudents([w.scope], { organizationId: w.scope.organizationId, academicYearId: w.yearId, month: "2026-07", classId: w.classId }, true);
    expect(list?.students.find((s) => s.studentId === chitra)).toMatchObject({ left: "200.00", leftNow: "200.00" });
  });

  it("another branch sees nothing", async () => {
    expect(await report("2026-06", w.other)).toBeNull();
    const list = await feesReportService.classStudents([w.other], { organizationId: w.scope.organizationId, academicYearId: w.yearId, month: "2026-06", classId: w.classId }, true);
    expect(list).toBeNull();
  });

  it("someone limited to one class gets only that class's rows", async () => {
    const teacher = { ...w.scope, classId: randomUUID() } as Scope;
    const r = await feesReportService.month([teacher], { organizationId: w.scope.organizationId, academicYearId: w.yearId, month: "2026-06" }, true);
    expect(r?.classes).toEqual([]);
  });
});
