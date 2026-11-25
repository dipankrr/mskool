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

/** R3: no live due for a period the student was wholly away for. */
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
      if (!live(due)) continue;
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
          const message = error instanceof Error ? error.message : String(error);
          const code = (error as { code?: string }).code;
          const refused = code !== undefined || /cannot|can't|only|already|nothing|not |exceeds|must/i.test(message);
          if (!refused) throw new Error(`seed ${seed}, steps ${steps.join(" → ")}: ${message}`);
        }
        await rulesHold([s.id], `seed ${seed}, steps ${steps.join(" → ")}`);
      }
    }, 600_000);
  }
});
