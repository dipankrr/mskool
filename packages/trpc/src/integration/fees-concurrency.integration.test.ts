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
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  openingBalances,
  user,
} from "@repo/db/schema";
import { and, eq, inArray, ne } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * TWO PEOPLE AT ONCE (fee rules R15, R17, R22).
 *
 * Every test fires its writes together with `Promise.allSettled`, the way two
 * cashiers, a double-tapped Save, or a cashier and the owner closing the year
 * would. Each one repeats a few times so the writes land in different orders.
 * Refusals are fine; money counted twice or lost is not.
 */
const RUN = `fc-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
const REPEAT = Number(process.env.FEES_RACE_REPEAT ?? 5);

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as {
  scope: Scope;
  orgId: string;
  schoolId: string;
  yearId: string;
  oldYearId: string;
  classId: string;
  adminId: string;
  tuitionId: string;
  labId: string;
  sessionStart: string;
  oldStart: string;
};

let counter = 0;
async function billed(tag: string) {
  counter += 1;
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}-${counter}`,
    firstName: tag,
    lastName: "Race",
    dateOfBirth: "2012-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  const enrollment = await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: w.yearId,
    classId: w.classId,
    enrollmentDate: w.sessionStart,
    isNewAdmission: false,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  const { assignment } = await feesBillingService.billEnrollment(
    w.scope,
    { enrollmentId: enrollment.id },
    w.adminId,
  );
  return { id: row.id, assignmentId: assignment.id };
}

/** A student of the old (closing) session with one due of `amount`. */
async function oldStudent(tag: string, amount: string) {
  counter += 1;
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}-${counter}`,
    firstName: tag,
    lastName: "Old",
    dateOfBirth: "2012-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: w.oldYearId,
    classId: w.classId,
    enrollmentDate: w.oldStart,
    isNewAdmission: false,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  const [due] = await db
    .insert(feeInstallments)
    .values({
      organizationId: w.orgId,
      schoolId: w.schoolId,
      studentId: row.id,
      academicYearId: w.oldYearId,
      feeHeadId: w.tuitionId,
      periodKey: `one:${randomUUID()}`,
      description: "Old tuition",
      amount,
      netAmount: amount,
      dueDate: `${w.oldStart.slice(0, 4)}-12-10`,
      lateFeeExempt: true,
    })
    .returning();
  if (!due) throw new Error("due");
  return { id: row.id, due };
}

const duesOf = (studentId: string) =>
  db
    .select()
    .from(feeInstallments)
    .where(and(eq(feeInstallments.studentId, studentId), ne(feeInstallments.paymentStatus, "cancelled")))
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey);

function pay(
  studentId: string,
  allocations: { installmentId: string; amount: string }[],
  extra: Record<string, unknown> = {},
  yearId = w.yearId,
) {
  // The old session's money is dated inside it: its last March.
  const date = yearId === w.oldYearId ? `${w.sessionStart.slice(0, 4)}-03-20` : TODAY;
  return feesCollectionService.recordPayment(
    w.scope,
    {
      studentId,
      academicYearId: yearId,
      paymentDate: date,
      paymentMode: "cash",
      allocations,
      ...extra,
    } as Parameters<typeof feesCollectionService.recordPayment>[1],
    w.adminId,
  );
}

async function rulesHold(studentIds: string[], context: string) {
  const breaks = await feesIntegrityService.check({ schoolId: w.schoolId, studentIds });
  if (breaks.length > 0) {
    throw new Error(`Fee rules broken after ${context}:\n${breaks.map((b) => `  ${b.rule}: ${b.message}`).join("\n")}`);
  }
}

/** A refusal is a correct answer to a race. A crash or a raw database error is not. */
function onlyRefusals(results: PromiseSettledResult<unknown>[], context: string) {
  for (const r of results) {
    if (r.status === "rejected") {
      const code = (r.reason as { code?: string }).code;
      const message = r.reason instanceof Error ? r.reason.message : String(r.reason);
      if (!code || /^\d/.test(code)) throw new Error(`${context}: not a refusal (${code ?? "no code"}): ${message}`);
    }
  }
}

const cents = (v: string | null | undefined) => Math.round(Number(v ?? 0) * 100);

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, {
    name: "Race School",
    legalName: "Race School",
    code: "RAC",
    board: "cbse",
  });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;

  const thisYear = Number(TODAY.slice(0, 4));
  const startYear = Number(TODAY.slice(5, 7)) >= 4 ? thisYear : thisYear - 1;
  w.sessionStart = `${startYear}-04-01`;
  w.oldStart = `${startYear - 1}-04-01`;
  const [old] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${startYear - 1}-${String(startYear).slice(2)}`,
      startDate: w.oldStart,
      endDate: `${startYear}-03-31`,
      originalEndDate: `${startYear}-03-31`,
      status: "closing",
    })
    .returning();
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${startYear}-${String(startYear + 1).slice(2)}`,
      startDate: w.sessionStart,
      endDate: `${startYear + 1}-03-31`,
      originalEndDate: `${startYear + 1}-03-31`,
      isCurrent: true,
      status: "active",
    })
    .returning();
  if (!year || !old) throw new Error("years");
  w.yearId = year.id;
  w.oldYearId = old.id;

  const klass = await academicService.createClass(w.scope, { name: "Six", numericOrder: 6 });
  w.classId = klass.id;
  const [admin] = await db
    .insert(user)
    .values({
      id: `admin-${RUN}`,
      name: "Admin",
      email: `${RUN}@fees-race.test`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();
  if (!admin) throw new Error("admin");
  w.adminId = admin.id;

  const head = async (name: string) => {
    const [row] = await db
      .insert(feeHeads)
      .values({ organizationId: org.id, schoolId: school.id, name, category: "regular" })
      .returning();
    if (!row) throw new Error("head");
    return row.id;
  };
  w.tuitionId = await head("Tuition");
  w.labId = await head("Lab");

  await feesBillingService.setSessionSettings(w.scope, w.yearId, { dueDay: 10 });
  const structure = await feesService.createFeeStructure(
    w.scope,
    { academicYearId: w.yearId, classId: w.classId, name: "Six" },
    w.adminId,
  );
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.tuitionId,
    frequency: "monthly",
    amount: "300.00",
  });
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.labId,
    frequency: "quarterly",
    amount: "600.00",
  });
  await feesService.createLateFeeRule(
    w.scope,
    {
      gracePeriodDays: 0,
      calculationType: "flat",
      value: "50.00",
      applyPer: "month",
      effectiveFrom: w.sessionStart,
    } as Parameters<typeof feesService.createLateFeeRule>[1],
    w.adminId,
  );
  await feesBillingService.startBilling(w.scope, structure.id, w.adminId);
}, 300_000);

describe("two cashiers at once (R15)", () => {
  it("both take the whole balance of one due: one payment, never paid twice", async () => {
    for (let i = 0; i < REPEAT; i++) {
      const s = await billed(`Same${i}`);
      const [due] = await duesOf(s.id);
      if (!due) throw new Error("due");
      const results = await Promise.allSettled([
        pay(s.id, [{ installmentId: due.id, amount: due.netAmount }]),
        pay(s.id, [{ installmentId: due.id, amount: due.netAmount }]),
      ]);
      onlyRefusals(results, "same due");
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const [after] = await db.select().from(feeInstallments).where(eq(feeInstallments.id, due.id));
      expect(after?.paidAmount).toBe(due.netAmount);
      await rulesHold([s.id], "two cashiers on one due");
    }
  }, 300_000);

  it("each pays a different due of the same late month: one late fee between them", async () => {
    for (let i = 0; i < REPEAT; i++) {
      const s = await billed(`Late${i}`);
      // April's tuition and April's lab fee. Billed today they'd be due today (a
      // due can't be late before it existed), so date them as if made in April.
      const aprilKey = w.sessionStart.slice(0, 7);
      const april = (await duesOf(s.id)).filter((d) => d.periodKey === aprilKey || d.periodKey === `q:${aprilKey}`);
      expect(april).toHaveLength(2);
      await db
        .update(feeInstallments)
        .set({ dueDate: `${aprilKey}-10` })
        .where(inArray(feeInstallments.id, april.map((d) => d.id)));
      for (const d of april) d.dueDate = `${aprilKey}-10`;
      const results = await Promise.allSettled(
        april.map((d) => pay(s.id, [{ installmentId: d.id, amount: d.netAmount }])),
      );
      onlyRefusals(results, "same month");
      const made = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      expect(made).toHaveLength(2);
      expect(made.reduce((a, p) => a + cents(p.lateFeeAmount), 0)).toBe(5000);
      await rulesHold([s.id], "two cashiers in one month");
    }
  }, 300_000);

  it("ten receipts at once get ten different numbers", async () => {
    const kids = await Promise.all(Array.from({ length: 10 }, (_, i) => billed(`Many${i}`)));
    const firsts = await Promise.all(kids.map(async (k) => (await duesOf(k.id))[0]));
    const results = await Promise.allSettled(
      kids.map((k, i) => {
        const due = firsts[i];
        if (!due) throw new Error("due");
        return pay(k.id, [{ installmentId: due.id, amount: due.netAmount }]);
      }),
    );
    onlyRefusals(results, "ten receipts");
    const numbers = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.receiptNumber] : []));
    expect(numbers).toHaveLength(10);
    expect(new Set(numbers).size).toBe(10);
    await rulesHold(
      kids.map((k) => k.id),
      "ten receipts",
    );
  }, 300_000);

  it("a double-tapped Save with one reference makes one payment, and both taps get it", async () => {
    for (let i = 0; i < REPEAT; i++) {
      const s = await billed(`Tap${i}`);
      const [due] = await duesOf(s.id);
      if (!due) throw new Error("due");
      const ref = `tap-${RUN}-${i}`;
      const results = await Promise.allSettled([
        pay(s.id, [{ installmentId: due.id, amount: due.netAmount }], { clientReference: ref }),
        pay(s.id, [{ installmentId: due.id, amount: due.netAmount }], { clientReference: ref }),
      ]);
      onlyRefusals(results, "double tap");
      const rows = await db.select().from(feePayments).where(eq(feePayments.studentId, s.id));
      expect(rows).toHaveLength(1);
      // The phone retries on any error, so the second tap must not see one.
      expect(results.every((r) => r.status === "fulfilled" && r.value.id === rows[0]?.id)).toBe(true);
      await rulesHold([s.id], "double tap");
    }
  }, 300_000);
});

describe("two refunds at once (R17)", () => {
  it("two refunds that together exceed the receipt: one goes through", async () => {
    for (let i = 0; i < REPEAT; i++) {
      const s = await billed(`Refund${i}`);
      const dues = (await duesOf(s.id)).slice(0, 2);
      const payment = await pay(
        s.id,
        dues.map((d) => ({ installmentId: d.id, amount: d.netAmount })),
        { waiveLateFee: true },
      );
      const total = cents(payment.amount);
      const each = ((Math.floor(total * 0.6)) / 100).toFixed(2);
      const refund = () =>
        feesCollectionService.recordRefund(
          w.scope,
          { originalPaymentId: payment.id, refundAmount: each, refundDate: TODAY, refundMode: "cash", reason: "Race" },
          w.adminId,
        );
      const results = await Promise.allSettled([refund(), refund()]);
      onlyRefusals(results, "two refunds");
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      await rulesHold([s.id], "two refunds");
    }
  }, 300_000);

  it("a bounce and a refund of one cheque at once: exactly one wins", async () => {
    for (let i = 0; i < REPEAT; i++) {
      const s = await billed(`Bounce${i}`);
      const [due] = await duesOf(s.id);
      if (!due) throw new Error("due");
      const cheque = await pay(
        s.id,
        [{ installmentId: due.id, amount: due.netAmount }],
        { paymentMode: "cheque", transactionReference: `C-${i}`, bankName: "SBI", chequeDate: TODAY, waiveLateFee: true },
      );
      await feesCollectionService.clearPayment(w.scope, { paymentId: cheque.id, reason: "Cleared" }, w.adminId);
      const results = await Promise.allSettled([
        feesCollectionService.bouncePayment(w.scope, { paymentId: cheque.id, reason: "Bounced" }, w.adminId),
        feesCollectionService.recordRefund(
          w.scope,
          { originalPaymentId: cheque.id, refundAmount: "100.00", refundDate: TODAY, refundMode: "cash", reason: "Race" },
          w.adminId,
        ),
      ]);
      onlyRefusals(results, "bounce and refund");
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      await rulesHold([s.id], "bounce and refund");
    }
  }, 300_000);
});

describe("collecting while the year is being closed (R22)", () => {
  /** Old-session money is owed exactly once: in the old year's dues, or carried, never both. */
  async function owedOnce(studentId: string, net: number, context: string) {
    const [year] = await db.select().from(academicYears).where(eq(academicYears.id, w.oldYearId));
    const old = await db
      .select()
      .from(feeInstallments)
      .where(and(eq(feeInstallments.studentId, studentId), eq(feeInstallments.academicYearId, w.oldYearId)));
    const stillOwedOld = old.reduce((a, d) => a + cents(d.netAmount) - cents(d.paidAmount), 0);
    const carried = await db
      .select()
      .from(openingBalances)
      .where(
        and(
          eq(openingBalances.studentId, studentId),
          eq(openingBalances.academicYearId, w.yearId),
          ne(openingBalances.status, "cancelled"),
        ),
      );
    const carriedOpen = carried.reduce((a, b) => a + cents(b.amount) - cents(b.paidAmount), 0);
    const held = await db
      .select({ amount: feePayments.amount })
      .from(feePayments)
      .where(
        and(
          eq(feePayments.studentId, studentId),
          eq(feePayments.academicYearId, w.oldYearId),
          inArray(feePayments.paymentStatus, ["cleared", "pending"]),
        ),
      );
    const heldCents = held.reduce((a, p) => a + cents(p.amount), 0);
    if (year?.status === "closed") {
      // Closed: what is still owed is owed in the new year, once.
      expect(carriedOpen, `${context}: carried`).toBe(net - heldCents);
    } else {
      expect(carriedOpen, `${context}: nothing carried while closing`).toBe(0);
      expect(stillOwedOld, `${context}: owed in the old year`).toBe(net - heldCents);
    }
  }

  it("a payment landing as the year closes is never owed twice", async () => {
    let paidRounds = 0;
    for (let i = 0; i < REPEAT; i++) {
      const s = await oldStudent(`CloseRace${i}`, "1000.00");
      // Close starts a little later each round, so the two land in both orders.
      const results = await Promise.allSettled([
        pay(s.id, [{ installmentId: s.due.id, amount: "400.00" }], {}, w.oldYearId),
        new Promise((r) => setTimeout(r, i * 250)).then(() =>
          feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId),
        ),
      ]);
      onlyRefusals(results, "pay while closing");
      if (results[0]?.status === "rejected") {
        expect(String((results[0].reason as Error).message)).toMatch(/closed/);
      }
      if (results[0]?.status === "fulfilled") paidRounds += 1;
      await owedOnce(s.id, 100000, `round ${i}`);
      await rulesHold([s.id], "pay while closing");
      await feesSessionService.reopenSession(w.scope, w.oldYearId, "Race test", w.adminId).catch(() => undefined);
    }
    // Some rounds the payment lands first and is carried net of it.
    expect(paidRounds).toBeGreaterThan(0);
  }, 300_000);

  it("a cheque bouncing as the year closes is owed once, in one place", async () => {
    for (let i = 0; i < REPEAT; i++) {
      const s = await oldStudent(`BounceRace${i}`, "1000.00");
      const cheque = await pay(
        s.id,
        [{ installmentId: s.due.id, amount: "1000.00" }],
        { paymentMode: "cheque", transactionReference: `CR-${i}`, bankName: "SBI", chequeDate: `${w.sessionStart.slice(0, 4)}-03-20` },
        w.oldYearId,
      );
      await feesCollectionService.clearPayment(w.scope, { paymentId: cheque.id, reason: "Cleared" }, w.adminId);
      const results = await Promise.allSettled([
        feesCollectionService.bouncePayment(w.scope, { paymentId: cheque.id, reason: "Bounced" }, w.adminId),
        new Promise((r) => setTimeout(r, i * 250)).then(() =>
          feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId),
        ),
      ]);
      onlyRefusals(results, "bounce while closing");
      await owedOnce(s.id, 100000, `round ${i}`);
      await rulesHold([s.id], "bounce while closing");
      await feesSessionService.reopenSession(w.scope, w.oldYearId, "Race test", w.adminId).catch(() => undefined);
    }
  }, 300_000);
});
