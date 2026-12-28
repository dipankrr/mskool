import {
  academicService,
  awayRangesOf,
  enrollmentService,
  feeDocumentsService,
  feesBillingService,
  feesCollectionService,
  feesIntegrityService,
  feesService,
  feesSessionService,
  organizationService,
  periodSpanOf,
  portalFeesService,
  studentService,
  todayInIst,
  wholeInsideAway,
  type FeeRuleBreak,
} from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  financialTransactions,
  openingBalances,
  studentEnrollments,
  studentFeeAssignments,
  user,
} from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * THE FEE RULES, PROVED (`docs/design/fee-rules.md`).
 *
 * Two halves:
 * - one test per fix the hardening made, each written to fail on the old code;
 * - a random-sequence run: realistic chains of staff actions on fresh students,
 *   with every stored-row rule checked after every step. A break prints the
 *   seed and the steps, so it can be replayed. `FEES_FUZZ_RUNS` and
 *   `FEES_FUZZ_SEED` widen or replay it.
 *
 * The session contains today, so "now" is real: leaving dates are in the
 * past, rejoining is today.
 */
const RUN = `fr-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as {
  scope: Scope;
  orgId: string;
  schoolId: string;
  yearId: string;
  oldYearId: string;
  classId: string;
  structureId: string;
  tuitionLineId: string;
  tuitionId: string;
  labId: string;
  admissionId: string;
  busId: string;
  adminId: string;
  sessionStart: string;
  sessionEnd: string;
};

const dayIn = (days: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

let counter = 0;
async function student(tag: string, yearId = w.yearId, enrollmentDate = w.sessionStart) {
  counter += 1;
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${tag}-${counter}`,
    firstName: tag,
    lastName: "Rules",
    dateOfBirth: "2012-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  const enrollment = await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: yearId,
    classId: w.classId,
    enrollmentDate,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  return { id: row.id, enrollmentId: enrollment.id };
}

async function billed(tag: string) {
  const s = await student(tag);
  const { assignment } = await feesBillingService.billEnrollment(
    w.scope,
    { enrollmentId: s.enrollmentId },
    w.adminId,
  );
  return { ...s, assignmentId: assignment.id };
}

const duesOf = (studentId: string) =>
  db
    .select()
    .from(feeInstallments)
    .where(eq(feeInstallments.studentId, studentId))
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey);

const live = (d: { paymentStatus: string }) =>
  d.paymentStatus === "unpaid" || d.paymentStatus === "partial" || d.paymentStatus === "paid";

async function pay(studentId: string, allocations: { installmentId: string; amount: string }[], extra = {}) {
  return feesCollectionService.recordPayment(
    w.scope,
    {
      studentId,
      academicYearId: w.yearId,
      paymentDate: TODAY,
      paymentMode: "cash",
      allocations,
      ...extra,
    } as Parameters<typeof feesCollectionService.recordPayment>[1],
    w.adminId,
  );
}

async function rulesHold(studentIds: string[], context = "") {
  const breaks = await feesIntegrityService.check({ schoolId: w.schoolId, studentIds });
  breaks.push(...(await awayBreaks(studentIds)));
  if (breaks.length > 0) {
    throw new Error(
      `Fee rules broken${context ? ` after ${context}` : ""}:\n${breaks
        .map((b) => `  ${b.rule}: ${b.message}`)
        .join("\n")}`,
    );
  }
}

/** R3: nothing owed for a period the student was wholly away for. */
async function awayBreaks(studentIds: string[]): Promise<FeeRuleBreak[]> {
  const out: FeeRuleBreak[] = [];
  for (const studentId of studentIds) {
    const [row] = await db
      .select({ enrollment: studentEnrollments, assignment: studentFeeAssignments })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .where(eq(studentFeeAssignments.studentId, studentId));
    if (!row) continue;
    const pauses = row.assignment.pauses.filter((p) => p.to !== null);
    const away = awayRangesOf(row.enrollment.leavingHistory, pauses);
    if (away.length === 0) continue;
    for (const due of await duesOf(studentId)) {
      // Owed, not paid: money already paid for time away stays where it was put
      // until staff refund it (and a refund then cancels the due).
      if (due.paymentStatus !== "unpaid" && due.paymentStatus !== "partial") continue;
      const span = periodSpanOf(
        due.periodKey,
        { startDate: w.sessionStart, endDate: w.sessionEnd },
        new Map(),
      );
      if (span && due.periodKey !== "once" && wholeInsideAway(span, away)) {
        out.push({ rule: "R3", studentId, message: `Live due ${due.periodKey} is for time away.` });
      }
    }
  }
  return out;
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({
    name: RUN,
    legalName: `${RUN} Trust`,
    slug: RUN,
  });
  const school = await organizationService.createSchool(org.id, {
    name: "Rules School",
    legalName: "Rules School",
    code: "RUL",
    board: "cbse",
  });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;

  // The running session holds today; the one before it is closing.
  const thisYear = Number(TODAY.slice(0, 4));
  const startYear = Number(TODAY.slice(5, 7)) >= 4 ? thisYear : thisYear - 1;
  w.sessionStart = `${startYear}-04-01`;
  w.sessionEnd = `${startYear + 1}-03-31`;
  const [old] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${startYear - 1}-${String(startYear).slice(2)}`,
      startDate: `${startYear - 1}-04-01`,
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
      endDate: w.sessionEnd,
      originalEndDate: w.sessionEnd,
      isCurrent: true,
      status: "active",
    })
    .returning();
  if (!year || !old) throw new Error("years");
  w.yearId = year.id;
  w.oldYearId = old.id;

  const klass = await academicService.createClass(w.scope, { name: "Seven", numericOrder: 7 });
  w.classId = klass.id;
  const [admin] = await db
    .insert(user)
    .values({
      id: `admin-${RUN}`,
      name: "Admin",
      email: `${RUN}@fees-rules.test`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();
  if (!admin) throw new Error("admin");
  w.adminId = admin.id;

  const head = async (name: string, category: "regular" | "optional" = "regular") => {
    const [row] = await db
      .insert(feeHeads)
      .values({ organizationId: org.id, schoolId: school.id, name, category })
      .returning();
    if (!row) throw new Error("head");
    return row.id;
  };
  w.tuitionId = await head("Tuition");
  w.labId = await head("Lab");
  w.admissionId = await head("Admission");
  w.busId = await head("Bus", "optional");

  await feesBillingService.setSessionSettings(w.scope, w.yearId, { dueDay: 10 });
  const structure = await feesService.createFeeStructure(
    w.scope,
    { academicYearId: w.yearId, classId: w.classId, name: "Seven" },
    w.adminId,
  );
  w.structureId = structure.id;
  const tuition = await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.tuitionId,
    frequency: "monthly",
    amount: "300.00",
  });
  w.tuitionLineId = tuition.id;
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.labId,
    frequency: "quarterly",
    amount: "600.00",
  });
  await feesService.createFeeStructureLine(w.scope, structure.id, {
    feeHeadId: w.admissionId,
    frequency: "once",
    amount: "1000.00",
    whoPays: "new_students",
  });
  await feesBillingService.startBilling(w.scope, structure.id, w.adminId);
}, 300_000);

// ---------------------------------------------------------------------------
// One test per fix
// ---------------------------------------------------------------------------

describe("fixes", () => {
  it("R1: how often a fee charges is locked once it has dues", async () => {
    const s = await billed("Freq");
    await expect(
      feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { frequency: "quarterly" }),
    ).rejects.toThrow(/how often/);
    // The price can still change; created dues keep theirs.
    await feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { amount: "300.00" });
    await rulesHold([s.id]);
  }, 120_000);

  it("R3/R4: leaving keeps periods attended and one-offs; rejoining reopens only what leaving cancelled", async () => {
    const s = await billed("Leave");
    await feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" });
    const oneOff = await feesCollectionService.addOneOffCharge(
      w.scope,
      { studentId: s.id, academicYearId: w.yearId, description: "Uniform", amount: "500.00" },
      w.adminId,
    );
    const before = await duesOf(s.id);
    const later = before.filter((d) => d.periodKey.match(/^\d{4}-\d{2}$/) && d.dueDate > TODAY);
    // A due staff cancelled by hand must stay cancelled through all of this.
    const handCancelled = later[later.length - 1];
    if (!handCancelled) throw new Error("no later due");
    await feesBillingService.cancelDue(w.scope, handCancelled.id);

    const leftOn = `${w.sessionStart.slice(0, 4)}-06-15`;
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, s.enrollmentId, {
      to: "withdrawn",
      leftOn,
    });
    let dues = await duesOf(s.id);
    const june = dues.find((d) => d.periodKey === `${w.sessionStart.slice(0, 4)}-06`);
    expect(june?.paymentStatus).toBe("unpaid"); // there for part of June: owed
    const july = dues.find((d) => d.periodKey === `${w.sessionStart.slice(0, 4)}-07`);
    expect(july?.paymentStatus).toBe("cancelled");
    expect(july?.cancelReason).toBe("left");
    expect(dues.find((d) => d.id === oneOff.due?.id)?.paymentStatus).toBe("unpaid");

    await studentService.rejoinStudent(w.scope, s.id);
    dues = await duesOf(s.id);
    // Wholly away: stays cancelled. Back for any part: owed again.
    expect(dues.find((d) => d.id === july?.id)?.paymentStatus).toBe("cancelled");
    const thisMonth = dues.find((d) => d.periodKey === TODAY.slice(0, 7));
    expect(thisMonth?.paymentStatus).toBe("unpaid");
    expect(dues.find((d) => d.id === handCancelled.id)?.paymentStatus).toBe("cancelled");
    expect(dues.find((d) => d.id === handCancelled.id)?.cancelReason).toBe("staff");
    await rulesHold([s.id]);
  }, 180_000);

  it("R3: pausing cancels the months ahead as paused; restoring reopens them", async () => {
    const s = await billed("Pause");
    await feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" });
    await feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "suspended");
    let dues = await duesOf(s.id);
    const ahead = dues.filter((d) => d.periodKey.match(/^\d{4}-\d{2}$/) && d.periodKey > TODAY.slice(0, 7));
    expect(ahead.length).toBeGreaterThan(0);
    expect(ahead.every((d) => d.paymentStatus === "cancelled" && d.cancelReason === "paused")).toBe(true);
    await feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "active");
    dues = await duesOf(s.id);
    expect(
      dues.filter((d) => ahead.some((a) => a.id === d.id)).every((d) => d.paymentStatus === "unpaid"),
    ).toBe(true);
    await rulesHold([s.id]);
  }, 180_000);

  it("R6: a flat concession gives exactly its amount even after the price changes", async () => {
    const s = await billed("Conc");
    const concession = await feesService.createConcession(
      w.scope,
      s.assignmentId,
      {
        concessionType: "need_based",
        calculationType: "flat",
        value: "1200.00",
        feeHeadId: w.tuitionId,
        validFrom: w.sessionStart,
      } as Parameters<typeof feesService.createConcession>[2],
      w.adminId,
    );
    await feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { amount: "450.00" });
    await feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" });
    const given = (await duesOf(s.id))
      .filter((d) => d.feeHeadId === w.tuitionId)
      .reduce((acc, d) => acc + Math.round(Number(d.concessionAmount) * 100), 0);
    expect(given).toBe(Math.round(Number(concession.concessionAmount) * 100));
    await feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { amount: "300.00" });
    await rulesHold([s.id]);
  }, 180_000);

  it("decision 13: new admission can be corrected until its fee has money on it", async () => {
    const s = await billed("NewAdm");
    const admission = () =>
      duesOf(s.id).then((rows) => rows.find((d) => d.feeHeadId === w.admissionId));
    const start = await admission();
    await feesBillingService.setNewStudent(w.scope, s.assignmentId, !start || !live(start));
    const flipped = await admission();
    if (flipped && live(flipped)) {
      await pay(s.id, [{ installmentId: flipped.id, amount: flipped.netAmount }]);
      await expect(feesBillingService.setNewStudent(w.scope, s.assignmentId, false)).rejects.toThrow(
        /money on it/,
      );
    } else {
      expect(flipped?.cancelReason).toBe("not_new");
    }
    await rulesHold([s.id]);
  }, 120_000);

  it("decision 10: a structure students are billed from can't be retired", async () => {
    await billed("Retire");
    await expect(feesService.deactivateFeeStructure(w.scope, w.structureId)).rejects.toThrow(
      /can't be retired/,
    );
  }, 60_000);

  it("decision 7 and R21: family receipts drop remarks; the day book shows reversals", async () => {
    const s = await billed("Docs");
    const [due] = (await duesOf(s.id)).filter(live);
    if (!due) throw new Error("due");
    const payment = await pay(s.id, [{ installmentId: due.id, amount: due.netAmount }], {
      paymentMode: "upi",
      transactionReference: "UPI-1",
      remarks: "Staff only note",
    });
    const family = await portalFeesService.receipt([s.id], { studentId: s.id, paymentId: payment.id });
    expect(JSON.stringify(family)).not.toContain("Staff only note");
    const staff = await feeDocumentsService.receipt(w.scope, payment.id, undefined);
    expect(JSON.stringify(staff)).toContain("Staff only note");

    await feesCollectionService.reversePayment(
      w.scope,
      { paymentId: payment.id, reason: "Bank reversed" },
      w.adminId,
    );
    const book = await feeDocumentsService.dayBook(w.scope, { academicYearId: w.yearId, date: TODAY });
    expect(JSON.stringify(book)).toContain("Reversed");
    await rulesHold([s.id]);
  }, 120_000);

  it("R22/decision 11: closing carries fees forward; a later bounce lands in the new session", async () => {
    const s = await student("Close", w.oldYearId, `${Number(w.sessionStart.slice(0, 4)) - 1}-04-01`);
    // Old-session fees, entered straight as a due so the old structure needn't exist.
    const [due] = await db
      .insert(feeInstallments)
      .values({
        organizationId: w.orgId,
        schoolId: w.schoolId,
        studentId: s.id,
        academicYearId: w.oldYearId,
        feeHeadId: w.tuitionId,
        periodKey: `one:${randomUUID()}`,
        description: "Old tuition",
        amount: "2000.00",
        netAmount: "2000.00",
        dueDate: `${Number(w.sessionStart.slice(0, 4)) - 1}-12-10`,
        lateFeeExempt: true,
      })
      .returning();
    if (!due) throw new Error("due");
    const cheque = await feesCollectionService.recordPayment(
      w.scope,
      {
        studentId: s.id,
        academicYearId: w.oldYearId,
        paymentDate: `${w.sessionStart.slice(0, 4)}-03-01`,
        paymentMode: "cheque",
        transactionReference: "CHQ-9",
        bankName: "SBI",
        chequeDate: `${w.sessionStart.slice(0, 4)}-03-01`,
        allocations: [{ installmentId: due.id, amount: "1500.00" }],
      } as Parameters<typeof feesCollectionService.recordPayment>[1],
      w.adminId,
    );
    await expect(feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId)).rejects.toThrow(
      /waiting to clear/,
    );
    await feesCollectionService.clearPayment(w.scope, { paymentId: cheque.id, reason: "Cleared" }, w.adminId);
    const closed = await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
    expect(closed.carriedCount).toBeGreaterThanOrEqual(1);

    const carried = () =>
      db
        .select()
        .from(openingBalances)
        .where(and(eq(openingBalances.studentId, s.id), eq(openingBalances.academicYearId, w.yearId)));
    expect((await carried()).map((b) => b.amount)).toEqual(["500.00"]);

    // Nothing can be collected in the closed session.
    await expect(
      feesCollectionService.recordPayment(
        w.scope,
        {
          studentId: s.id,
          academicYearId: w.oldYearId,
          paymentDate: TODAY,
          paymentMode: "cash",
          allocations: [{ installmentId: due.id, amount: "500.00" }],
        } as Parameters<typeof feesCollectionService.recordPayment>[1],
        w.adminId,
      ),
    ).rejects.toThrow(/closed/);

    // The cheque bounces after closing: owed again, in the running session.
    await feesCollectionService.bouncePayment(w.scope, { paymentId: cheque.id, reason: "Bounced" }, w.adminId);
    const after = await carried();
    expect(after.map((b) => b.amount).sort()).toEqual(["1500.00", "500.00"]);
    expect(after.find((b) => b.amount === "1500.00")?.sourcePaymentId).toBe(cheque.id);
    await rulesHold([s.id]);

    // Reopening withdraws what closing carried, while nothing is paid on it.
    await feesSessionService.reopenSession(w.scope, w.oldYearId, "Wrong day", w.adminId);
    expect((await carried()).every((b) => b.status === "cancelled")).toBe(true);
    const [year] = await db.select().from(academicYears).where(eq(academicYears.id, w.oldYearId));
    expect(year?.status).toBe("closing");
    await rulesHold([s.id]);
  }, 180_000);

  it("review: closing and reopening twice withdraws everything closing made, every time", async () => {
    const oldStart = `${Number(w.sessionStart.slice(0, 4)) - 1}-04-01`;
    const s = await student("Twice", w.oldYearId, oldStart);
    const [due] = await db
      .insert(feeInstallments)
      .values({
        organizationId: w.orgId,
        schoolId: w.schoolId,
        studentId: s.id,
        academicYearId: w.oldYearId,
        feeHeadId: w.tuitionId,
        periodKey: `one:${randomUUID()}`,
        description: "Old tuition",
        amount: "1000.00",
        netAmount: "1000.00",
        dueDate: `${oldStart.slice(0, 4)}-12-10`,
        lateFeeExempt: true,
      })
      .returning();
    if (!due) throw new Error("due");
    const payment = await feesCollectionService.recordPayment(
      w.scope,
      {
        studentId: s.id,
        academicYearId: w.oldYearId,
        paymentDate: `${w.sessionStart.slice(0, 4)}-03-01`,
        paymentMode: "cash",
        allocations: [{ installmentId: due.id, amount: "600.00" }],
      } as Parameters<typeof feesCollectionService.recordPayment>[1],
      w.adminId,
    );
    const live = () =>
      db
        .select()
        .from(openingBalances)
        .where(and(eq(openingBalances.studentId, s.id), eq(openingBalances.academicYearId, w.yearId)))
        .then((rows) => rows.filter((r) => r.status !== "cancelled"));
    const refund = (amount: string) =>
      feesCollectionService.recordRefund(
        w.scope,
        {
          originalPaymentId: payment.id,
          refundAmount: amount,
          refundDate: TODAY,
          refundMode: "cash",
          reason: "Back",
          reopensDues: true,
        } as Parameters<typeof feesCollectionService.recordRefund>[1],
        w.adminId,
      );
    const closeAndReopen = async () => {
      await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
      await feesSessionService.reopenSession(w.scope, w.oldYearId, "Again", w.adminId);
      expect(await live()).toEqual([]);
    };

    // Finding 1: a revived carry row is dated now, so the second reopen finds it.
    await closeAndReopen();
    await closeAndReopen();

    // Finding 2: owed again, withdrawn by a reopen, then owed again: the new
    // amount alone, not added to the withdrawn one.
    await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
    await refund("300.00");
    expect((await live()).find((r) => r.sourcePaymentId === payment.id)?.amount).toBe("300.00");
    await feesSessionService.reopenSession(w.scope, w.oldYearId, "Again", w.adminId);
    await feesSessionService.closeSession(w.scope, w.oldYearId, w.adminId);
    await refund("200.00");
    const rows = await live();
    expect(rows.find((r) => r.sourcePaymentId === payment.id)?.amount).toBe("200.00");
    // Owed in one place: 400 never paid + 300 reopened before the close, carried;
    // 200 refunded after it, owed again.
    expect(rows.reduce((a, r) => a + Math.round(Number(r.amount) * 100), 0)).toBe(90000);
    await rulesHold([s.id]);

    // Finding 3: after money back only, a reversal can't owe the whole receipt again.
    await feesCollectionService.recordRefund(
      w.scope,
      {
        originalPaymentId: payment.id,
        refundAmount: "50.00",
        refundDate: TODAY,
        refundMode: "cash",
        reason: "Goodwill",
        reopensDues: false,
      } as Parameters<typeof feesCollectionService.recordRefund>[1],
      w.adminId,
    );
    await expect(
      feesCollectionService.reversePayment(w.scope, { paymentId: payment.id, reason: "Bank" }, w.adminId),
    ).rejects.toThrow(/money back only/);

    // Finding 8: marking a student left in a closed session works and changes no fees.
    const before = await duesOf(s.id);
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, s.enrollmentId, {
      to: "withdrawn",
      leftOn: `${w.sessionStart.slice(0, 4)}-03-15`,
    });
    expect(await duesOf(s.id)).toEqual(before);
    await rulesHold([s.id]);

    await feesSessionService.reopenSession(w.scope, w.oldYearId, "Leave it closing", w.adminId).catch(() => undefined);
  }, 240_000);

  it("R3: a month ahead part paid, then leaving: the rest isn't owed; rejoining owes it again", async () => {
    const s = await billed("PartAhead");
    await feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" });
    const next = (await duesOf(s.id)).find(
      (d) => /^\d{4}-\d{2}$/.test(d.periodKey) && d.periodKey > TODAY.slice(0, 7) && d.paymentStatus === "unpaid",
    );
    if (!next) throw new Error("no month ahead");
    await pay(s.id, [{ installmentId: next.id, amount: "100.00" }]);

    await enrollmentService.leaveEnrollment(w.scope, w.adminId, s.enrollmentId, { to: "withdrawn", leftOn: TODAY });
    const [gone] = await db.select().from(feeInstallments).where(eq(feeInstallments.id, next.id));
    expect(gone?.paymentStatus).toBe("paid");
    expect(gone?.netAmount).toBe("100.00");
    expect(gone?.awayWrittenOff).toBe("200.00");
    await rulesHold([s.id]);

    await studentService.rejoinStudent(w.scope, s.id);
    const [back] = await db.select().from(feeInstallments).where(eq(feeInstallments.id, next.id));
    expect(back?.paymentStatus).toBe("partial");
    expect(back?.netAmount).toBe("300.00");
    expect(back?.awayWrittenOff).toBe("0.00");
    await rulesHold([s.id]);
  }, 120_000);

  it("decision 3: a due staff cancelled can be owed again with a note; automatic ones can't", async () => {
    const s = await billed("Restore");
    await feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" });
    const later = (await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid" && d.dueDate > TODAY);
    const [mine, theirs] = later.slice(-2);
    if (!mine || !theirs) throw new Error("dues");
    await feesBillingService.cancelDue(w.scope, mine.id);
    await expect(feesBillingService.restoreDue(w.scope, mine.id, "", w.adminId)).rejects.toThrow(/why/);
    const back = await feesBillingService.restoreDue(w.scope, mine.id, "Cancelled the wrong month", w.adminId);
    expect(back?.paymentStatus).toBe("unpaid");
    expect(back?.restoreNote).toBe("Cancelled the wrong month");
    expect(back?.cancelReason).toBeNull();

    await feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "suspended");
    const paused = (await duesOf(s.id)).find((d) => d.cancelReason === "paused");
    if (paused) {
      await expect(feesBillingService.restoreDue(w.scope, paused.id, "Try", w.adminId)).rejects.toThrow(
        /automatically/,
      );
    }
    await feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "active");
    await rulesHold([s.id]);
  }, 120_000);

  /**
   * The check is only worth something if it fires. A check that never fires
   * looks exactly like a clean school (the R1 overlap check once lost its
   * pattern and passed everything). Each case breaks one rule on purpose,
   * straight in the database, and the check must name it.
   */
  it("the daily check names each kind of break; the database refuses the rest", async () => {
    const setUp = async (tag: string) => {
      const s = await billed(tag);
      await feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" });
      const months = (await duesOf(s.id)).filter((d) => /^\d{4}-\d{2}$/.test(d.periodKey));
      const [first, second] = months;
      if (!first || !second) throw new Error("dues");
      const payment = await pay(s.id, [{ installmentId: first.id, amount: "100.00" }]);
      await rulesHold([s.id]);
      return { s, first, second, payment };
    };
    const rulesOf = async (studentId: string) =>
      (await feesIntegrityService.check({ schoolId: w.schoolId, studentIds: [studentId] })).map((b) => b.rule);

    // R1: a quarter laid over a month that is already owed.
    {
      const { s, second } = await setUp("BrkR1");
      const { id: _id, balanceAmount: _b, ...copy } = second as typeof second & { balanceAmount?: unknown };
      await db.insert(feeInstallments).values({ ...copy, periodKey: `q:${second.periodKey}` });
      expect(await rulesOf(s.id)).toContain("R1");
    }
    // R9: a due shows money no payment put there.
    {
      const { s, second } = await setUp("BrkR9");
      await db
        .update(feeInstallments)
        .set({ paidAmount: "50.00", paymentStatus: "partial" })
        .where(eq(feeInstallments.id, second.id));
      expect(await rulesOf(s.id)).toContain("R9");
    }
    // R10: a due's status disagrees with its money.
    {
      const { s, first } = await setUp("BrkR10");
      await db.update(feeInstallments).set({ paymentStatus: "paid" }).where(eq(feeInstallments.id, first.id));
      expect(await rulesOf(s.id)).toContain("R10");
    }
    // R18: a cancelled due still holding money.
    {
      const { s, first } = await setUp("BrkR18");
      await db
        .update(feeInstallments)
        .set({ paymentStatus: "cancelled", cancelReason: "staff" })
        .where(eq(feeInstallments.id, first.id));
      expect(await rulesOf(s.id)).toContain("R18");
    }
    // R11: a receipt's total disagrees with its lines.
    {
      const { s, payment } = await setUp("BrkR11");
      await db.update(feePayments).set({ amount: "120.00" }).where(eq(feePayments.id, payment.id));
      expect(await rulesOf(s.id)).toContain("R11");
    }
    // R20: the ledger shows cash the receipt never took. (Losing a ledger row
    // can't happen: the database refuses to delete one.)
    {
      const { s, payment } = await setUp("BrkR20");
      await expect(
        db
          .delete(financialTransactions)
          .where(
            and(
              eq(financialTransactions.schoolId, w.schoolId),
              eq(financialTransactions.receiptNumber, payment.receiptNumber),
            ),
          ),
      ).rejects.toThrow();
      await db.insert(financialTransactions).values({
        organizationId: w.orgId,
        schoolId: w.schoolId,
        studentId: s.id,
        academicYearId: w.yearId,
        transactionType: "fee_payment",
        direction: "credit",
        amount: "10.00",
        receiptNumber: payment.receiptNumber,
        transactionDate: TODAY,
      });
      expect(await rulesOf(s.id)).toContain("R20");
    }
    // R31: a discount no receipt gave (here with the ledger silent about it).
    {
      const { s, second } = await setUp("BrkR31");
      await db
        .update(feeInstallments)
        .set({ discountAmount: "50.00", netAmount: String(Number(second.netAmount) - 50) })
        .where(eq(feeInstallments.id, second.id));
      expect(await rulesOf(s.id)).toContain("R31");
    }
    // R3: a month still owed after the student left.
    {
      const { s } = await setUp("BrkR3");
      await db
        .update(studentEnrollments)
        .set({ enrollmentStatus: "withdrawn", leftOn: `${w.sessionStart.slice(0, 4)}-06-15` })
        .where(eq(studentEnrollments.id, s.enrollmentId));
      expect(await rulesOf(s.id)).toContain("R3");
    }
    // R7 and overpaying: the database itself refuses these rows.
    {
      const { first } = await setUp("BrkDb");
      await expect(
        db.update(feeInstallments).set({ discountAmount: "5.00" }).where(eq(feeInstallments.id, first.id)),
      ).rejects.toThrow();
      await expect(
        db.update(feeInstallments).set({ paidAmount: "100000.00" }).where(eq(feeInstallments.id, first.id)),
      ).rejects.toThrow();
    }
  }, 300_000);

  it("#20: a one-off charge's date must be inside the session", async () => {
    const s = await billed("OneOffDate");
    await expect(
      feesCollectionService.addOneOffCharge(
        w.scope,
        {
          studentId: s.id,
          academicYearId: w.yearId,
          description: "Trip",
          amount: "100.00",
          dueDate: `${Number(w.sessionEnd.slice(0, 4)) + 1}-01-01`,
        },
        w.adminId,
      ),
    ).rejects.toThrow(/inside the session/);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// The random-sequence run
// ---------------------------------------------------------------------------

/**
 * A refusal ("can't, because…") is a right answer; a crash is not. Database
 * errors (a broken constraint, a duplicate key, a deadlock) and programming
 * errors are crashes even when their text says "cannot", e.g. "Cannot read
 * properties of undefined". Only a refusal a person was meant to read counts.
 */
function isRefusal(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "ServiceRefusal") return true;
  if (error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError) return false;
  for (let e: unknown = error; e; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return false;
    if (e instanceof Error && /Failed query/i.test(e.message)) return false;
  }
  return /cannot|can't|only|already|nothing|not |exceeds|must/i.test(error.message);
}

/** A small seeded generator, so a failing run can be replayed exactly. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RUNS = Number(process.env.FEES_FUZZ_RUNS ?? 8);
const STEPS = Number(process.env.FEES_FUZZ_STEPS ?? 14);
const BASE_SEED = Number(process.env.FEES_FUZZ_SEED ?? Date.now() % 100000);

describe("random sequences", () => {
  for (let run = 0; run < RUNS; run++) {
    const seed = BASE_SEED + run;
    it(`seed ${seed}: every rule holds after every step`, async () => {
      const rand = prng(seed);
      const pick = <T,>(xs: T[]): T | undefined => xs[Math.floor(rand() * xs.length)];
      const s = await billed(`Fz${seed}`);
      const steps: string[] = [];
      let left = false;
      let subscriptionId: string | null = null;

      const actions: Record<string, () => Promise<unknown>> = {
        createAll: () =>
          feesBillingService.generateInstallments(w.scope, s.assignmentId, db, { through: "all" }),
        payPart: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid" || d.paymentStatus === "partial"));
          if (!due) return;
          const balance = Math.round((Number(due.netAmount) - Number(due.paidAmount)) * 100);
          if (balance <= 0) return;
          const cents = Math.max(1, Math.floor(balance * (0.3 + rand() * 0.7)));
          const mode = pick(["cash", "upi", "cheque"]) ?? "cash";
          return pay(s.id, [{ installmentId: due.id, amount: (cents / 100).toFixed(2) }], {
            paymentMode: mode,
            ...(mode === "upi" ? { transactionReference: `U${seed}${steps.length}` } : {}),
            ...(mode === "cheque"
              ? { transactionReference: `C${seed}${steps.length}`, bankName: "SBI", chequeDate: TODAY }
              : {}),
          });
        },
        payWithDiscount: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid"));
          if (!due || Number(due.netAmount) < 2) return;
          return pay(s.id, [{ installmentId: due.id, amount: (Number(due.netAmount) - 1).toFixed(2) }], {
            discounts: [{ installmentId: due.id, amount: "1.00" }],
            discountReason: "Rounded off",
          });
        },
        clearCheque: async () => {
          const [p] = await db
            .select()
            .from(feePayments)
            .where(and(eq(feePayments.studentId, s.id), eq(feePayments.paymentStatus, "pending")));
          if (p) return feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "ok" }, w.adminId);
        },
        bounce: async () => {
          const [p] = await db
            .select()
            .from(feePayments)
            .where(and(eq(feePayments.studentId, s.id), eq(feePayments.paymentMode, "cheque")));
          if (p) return feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "bounced" }, w.adminId);
        },
        reverse: async () => {
          const ps = await db
            .select()
            .from(feePayments)
            .where(and(eq(feePayments.studentId, s.id), eq(feePayments.paymentStatus, "cleared")));
          const p = pick(ps);
          if (p) return feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "rev" }, w.adminId);
        },
        refundPart: async () => {
          const ps = await db
            .select()
            .from(feePayments)
            .where(and(eq(feePayments.studentId, s.id), eq(feePayments.paymentStatus, "cleared")));
          const p = pick(ps);
          if (!p || Number(p.amount) < 2) return;
          return feesCollectionService.recordRefund(
            w.scope,
            {
              originalPaymentId: p.id,
              refundAmount: (Math.floor(Number(p.amount) * 50) / 100).toFixed(2),
              refundDate: TODAY,
              refundMode: "cash",
              reason: "Part back",
            },
            w.adminId,
          );
        },
        concession: () =>
          feesService.createConcession(
            w.scope,
            s.assignmentId,
            {
              concessionType: "sibling_discount",
              calculationType: rand() < 0.5 ? "flat" : "percentage",
              value: rand() < 0.5 ? "250.00" : "10.00",
              validFrom: w.sessionStart,
            } as Parameters<typeof feesService.createConcession>[2],
            w.adminId,
          ),
        voidConcession: async () => {
          const list = await feesService.listConcessions(w.scope, s.assignmentId);
          const c = pick(list.filter((x) => x.status === "active"));
          if (c) return feesService.voidConcession(w.scope, c.id, "mistake", w.adminId);
        },
        leave: async () => {
          if (left) return;
          const month = 4 + Math.floor(rand() * 6);
          const leftOn = `${w.sessionStart.slice(0, 4)}-${String(month).padStart(2, "0")}-${String(1 + Math.floor(rand() * 27)).padStart(2, "0")}`;
          if (leftOn > TODAY) return;
          left = true;
          return enrollmentService.leaveEnrollment(w.scope, w.adminId, s.enrollmentId, { to: "withdrawn", leftOn });
        },
        rejoin: async () => {
          if (!left) return;
          left = false;
          return studentService.rejoinStudent(w.scope, s.id);
        },
        pause: async () => (left ? undefined : feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "suspended")),
        restore: () => feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "active"),
        cancelRecord: async () => (left ? undefined : feesBillingService.setAssignmentStatus(w.scope, s.assignmentId, "cancelled")),
        subscribe: async () => {
          if (subscriptionId) return;
          const sub = await feesService.createSubscription(
            w.scope,
            {
              studentId: s.id,
              academicYearId: w.yearId,
              feeHeadId: w.busId,
              monthlyAmount: "200.00",
              annualAmount: "2400.00",
              subscribedFrom: w.sessionStart,
              serviceDetail: "Route 1",
            } as Parameters<typeof feesService.createSubscription>[1],
            w.adminId,
          );
          subscriptionId = sub.id;
        },
        stopService: async () => {
          if (!subscriptionId) return;
          await feesService.cancelSubscription(w.scope, subscriptionId);
          subscriptionId = null;
        },
        // A new price, route or dates, from any month up to the next.
        editService: async () => {
          if (!subscriptionId) return;
          const months = [w.sessionStart, TODAY, dayIn(-60), dayIn(-20), dayIn(31)].filter((d) => d >= w.sessionStart);
          const from = pick([w.sessionStart, w.sessionStart, dayIn(-40)].filter((d) => d >= w.sessionStart)) ?? w.sessionStart;
          const to = pick([null, null, dayIn(40), dayIn(90), TODAY]);
          await feesService.updateSubscription(
            w.scope,
            subscriptionId,
            {
              serviceDetail: pick(["Route 1", "Route 2", null]) ?? null,
              monthlyAmount: pick(["200.00", "250.00", "175.50"]) ?? "200.00",
              subscribedFrom: from,
              subscribedTo: to && to >= from ? to : null,
              changeFrom: (pick(months) ?? TODAY).slice(0, 7),
            },
            w.adminId,
          );
        },
        waive: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid" && Number(d.netAmount) > 0));
          if (due) return feesCollectionService.waiveInstallment(w.scope, due.id, w.adminId);
        },
        cancelDue: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid"));
          if (due) return feesBillingService.cancelDue(w.scope, due.id);
        },
        oneOff: () =>
          feesCollectionService.addOneOffCharge(
            w.scope,
            { studentId: s.id, academicYearId: w.yearId, description: "Notebook", amount: "75.00" },
            w.adminId,
          ),
        newStudent: () => feesBillingService.setNewStudent(w.scope, s.assignmentId, rand() < 0.5),
        // --- the actions the first version never tried ---
        payMany: async () => {
          const open = (await duesOf(s.id)).filter(
            (d) => d.paymentStatus === "unpaid" || d.paymentStatus === "partial",
          );
          const chosen = open.filter(() => rand() < 0.4).slice(0, 4);
          const lines = chosen
            .map((d) => {
              const balance = Math.round((Number(d.netAmount) - Number(d.paidAmount)) * 100);
              const cents = rand() < 0.5 ? balance : Math.max(1, Math.floor(balance * rand()));
              return { installmentId: d.id, amount: (cents / 100).toFixed(2) };
            })
            .filter((l) => Number(l.amount) > 0);
          const balances = (await db.select().from(openingBalances).where(eq(openingBalances.studentId, s.id)))
            .filter((b) => (b.status === "unpaid" || b.status === "partial") && Number(b.amount) > Number(b.paidAmount));
          const owed = pick(balances);
          const balanceLines =
            owed && rand() < 0.6
              ? [{ openingBalanceId: owed.id, amount: (Math.max(0.01, (Number(owed.amount) - Number(owed.paidAmount)) * (rand() < 0.5 ? 1 : 0.5))).toFixed(2) }]
              : [];
          if (lines.length === 0 && balanceLines.length === 0) return;
          return pay(s.id, lines, balanceLines.length > 0 ? { openingBalanceAllocations: balanceLines } : {});
        },
        payBackdated: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid"));
          if (!due) return;
          const from = new Date(`${w.sessionStart}T00:00:00Z`).getTime();
          const to = new Date(`${TODAY}T00:00:00Z`).getTime();
          const day = new Date(from + Math.floor(rand() * Math.max(1, (to - from) / 86_400_000)) * 86_400_000)
            .toISOString()
            .slice(0, 10);
          return pay(s.id, [{ installmentId: due.id, amount: due.netAmount }], { paymentDate: day });
        },
        doubleTap: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.paymentStatus === "unpaid"));
          if (!due) return;
          const ref = `tap-${seed}-${steps.length}`;
          const both = await Promise.allSettled([
            pay(s.id, [{ installmentId: due.id, amount: due.netAmount }], { clientReference: ref }),
            pay(s.id, [{ installmentId: due.id, amount: due.netAmount }], { clientReference: ref }),
          ]);
          const ok = both.filter((r) => r.status === "fulfilled").map((r) => r.value.id);
          const crashed = both.find((r) => r.status === "rejected" && !isRefusal(r.reason));
          if (crashed && crashed.status === "rejected") throw crashed.reason;
          if (new Set(ok).size > 1) throw new Error("A double tap wrote two receipts.");
        },
        addBalance: () =>
          feesBillingService.createOpeningBalance(
            w.scope,
            {
              studentId: s.id,
              academicYearId: w.yearId,
              originAcademicYearId: w.oldYearId,
              amount: pick(["500.00", "1250.50"]) ?? "500.00",
              description: "From last year",
            },
            w.adminId,
          ),
        cancelBalance: async () => {
          const b = pick(
            (await db.select().from(openingBalances).where(eq(openingBalances.studentId, s.id))).filter(
              (x) => x.status === "unpaid" || x.status === "partial",
            ),
          );
          if (b) return feesBillingService.cancelOpeningBalance(w.scope, { id: b.id, reason: "Entered twice" }, w.adminId);
        },
        cancelPending: async () => {
          const [p] = await db
            .select()
            .from(feePayments)
            .where(and(eq(feePayments.studentId, s.id), eq(feePayments.paymentStatus, "pending")));
          if (p) return feesCollectionService.cancelPayment(w.scope, { paymentId: p.id, reason: "Wrong cheque" }, w.adminId);
        },
        restoreDue: async () => {
          const due = pick((await duesOf(s.id)).filter((d) => d.cancelReason === "staff"));
          if (due) return feesBillingService.restoreDue(w.scope, due.id, "Cancelled by mistake", w.adminId);
        },
        refundAll: async () => {
          const p = pick(
            await db
              .select()
              .from(feePayments)
              .where(and(eq(feePayments.studentId, s.id), eq(feePayments.paymentStatus, "cleared"))),
          );
          if (!p) return;
          return feesCollectionService.recordRefund(
            w.scope,
            {
              originalPaymentId: p.id,
              refundAmount: (Number(p.amount) + Number(p.lateFeeAmount)).toFixed(2),
              refundDate: TODAY,
              refundMode: "upi",
              transactionReference: `R${seed}${steps.length}`,
              reason: "All back",
              ...(rand() < 0.3 ? { reopensDues: false } : {}),
            },
            w.adminId,
          );
        },
        priceChange: () =>
          feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, {
            amount: pick(["300.00", "320.00", "275.50"]) ?? "300.00",
          }),
        tryFrequency: () =>
          feesService.updateFeeStructureLine(w.scope, w.tuitionLineId, { frequency: "half_yearly" }),
      };

      const names = Object.keys(actions);
      for (let step = 0; step < STEPS; step++) {
        const name = pick(names) ?? "payPart";
        steps.push(name);
        try {
          await actions[name]?.();
        } catch (error) {
          // A refusal is a correct answer; a crash is not.
          if (!isRefusal(error)) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`seed ${seed}, steps ${steps.join(" → ")}: ${message}`, { cause: error });
          }
        }
        await rulesHold([s.id], `seed ${seed}, steps ${steps.join(" → ")}`);
      }
    }, 600_000);
  }
});
