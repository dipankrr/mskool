import {
  academicService,
  awayRangesOf,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesDashboardService,
  feesIntegrityService,
  feesService,
  feesSessionService,
  organizationService,
  periodSpanOf,
  studentService,
  todayInIst,
  wholeInsideAway,
} from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  openingBalances,
  studentEnrollments,
  studentFeeAssignments,
  user,
} from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A WHOLE SCHOOL YEAR, DAY BY DAY (`docs/design/fee-rules.md`).
 *
 * The clock is faked and walked from April to March and into the next April:
 * the monthly run on the 1st, parents paying on the 5th and the 20th, cheques
 * clearing and bouncing, a pause, a leaver, a rejoiner, a mid-year joiner, a
 * bus service, a concession, an advance payer who leaves, refunds, then the
 * year closing, reopening and closing again.
 *
 * What each student owes is worked out by hand from the agreed rules, not read
 * back from the code. On the 28th of every month: every stored-row rule, the
 * number of tuition dues each student has, no unpaid due for time away, and the
 * dashboard's cash for the month against what this test took in.
 */
const RUN = `fy-${randomUUID().slice(0, 8)}`;
const Y = 2026; // session 2026-27
const S1 = { start: `${Y}-04-01`, end: `${Y + 1}-03-31` };
const S2 = { start: `${Y + 1}-04-01`, end: `${Y + 2}-03-31` };

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const w = {} as {
  scope: Scope;
  orgId: string;
  schoolId: string;
  s1: string;
  s2: string;
  classId: string;
  structureId: string;
  adminId: string;
  tuitionId: string;
  labId: string;
  examId: string;
  admissionId: string;
  busId: string;
};

const KEYS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"] as const;
type Key = (typeof KEYS)[number];
interface Kid {
  key: Key;
  id: string;
  enrollmentId: string;
  assignmentId?: string;
}
const kids = {} as Record<Key, Kid>;

/** Every payment this test made, and what it believes became of it. */
interface Paid {
  id: string;
  key: Key;
  date: string;
  total: number; // paise
  late: number; // paise
  status: "cleared" | "pending" | "bounced" | "reversed";
}
const paid: Paid[] = [];
const refunds: { key: Key; date: string; cents: number; paymentId: string }[] = [];

const cents = (v: string | number) => Math.round(Number(v) * 100);
const rupees = (c: number) => (c / 100).toFixed(2);
const endOfMonth = (iso: string) => {
  const [y, m] = iso.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** 06:00 in India on that day. */
function on(date: string) {
  vi.setSystemTime(new Date(`${date}T00:30:00.000Z`));
  if (todayInIst() !== date) throw new Error(`clock: wanted ${date}, got ${todayInIst()}`);
}

const duesOf = (key: Key, yearId = w.s1) =>
  db
    .select()
    .from(feeInstallments)
    .where(and(eq(feeInstallments.studentId, kids[key].id), eq(feeInstallments.academicYearId, yearId)))
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey);

const isLive = (d: { paymentStatus: string }) =>
  d.paymentStatus === "unpaid" || d.paymentStatus === "partial" || d.paymentStatus === "paid";
const isOpen = (d: { paymentStatus: string }) =>
  d.paymentStatus === "unpaid" || d.paymentStatus === "partial";

async function student(key: Key, yearId: string, enrollmentDate: string, isNewAdmission: boolean) {
  const row = await studentService.createStudent(w.scope, {
    admissionNumber: `${RUN}-${key}`,
    firstName: key,
    lastName: "Year",
    dateOfBirth: "2014-01-01",
    gender: "other",
  } as Parameters<typeof studentService.createStudent>[1]);
  const enrollment = await enrollmentService.createEnrollment(w.scope, {
    studentId: row.id,
    academicYearId: yearId,
    classId: w.classId,
    enrollmentDate,
    isNewAdmission,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  kids[key] = { key, id: row.id, enrollmentId: enrollment.id };
  return kids[key];
}

async function assignmentOf(key: Key) {
  if (kids[key].assignmentId) return kids[key].assignmentId;
  const [row] = await db
    .select({ id: studentFeeAssignments.id })
    .from(studentFeeAssignments)
    .where(eq(studentFeeAssignments.enrollmentId, kids[key].enrollmentId));
  if (!row) throw new Error(`${key} is not billed`);
  kids[key].assignmentId = row.id;
  return row.id;
}

/** Pays every open due dated up to the end of this month, in full. */
async function payOpen(
  key: Key,
  date: string,
  mode: "cash" | "cheque" = "cash",
  through = endOfMonth(date),
) {
  const open = (await duesOf(key)).filter((d) => isOpen(d) && d.dueDate <= through);
  if (open.length === 0) return null;
  const payment = await feesCollectionService.recordPayment(
    w.scope,
    {
      studentId: kids[key].id,
      academicYearId: w.s1,
      paymentDate: date,
      paymentMode: mode,
      allocations: open.map((d) => ({
        installmentId: d.id,
        amount: rupees(cents(d.netAmount) - cents(d.paidAmount)),
      })),
      ...(mode === "cheque"
        ? { transactionReference: `CHQ-${key}-${date}`, bankName: "SBI", chequeDate: date }
        : {}),
    } as Parameters<typeof feesCollectionService.recordPayment>[1],
    w.adminId,
  );
  paid.push({
    id: payment.id,
    key,
    date,
    total: cents(payment.totalAmount ?? "0"),
    late: cents(payment.lateFeeAmount),
    status: mode === "cheque" ? "pending" : "cleared",
  });
  return payment;
}

const pendingOf = (key: Key) => paid.filter((p) => p.key === key && p.status === "pending");

async function sweep() {
  // The lease is shared by every school: another suite sweeping holds it a while.
  for (let attempt = 0; attempt < 90; attempt++) {
    const out = await feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] });
    if (!out.summary.startsWith("skipped")) {
      expect(out.failed).toBe(0);
      return out;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("the sweep lease never freed");
}

// ---------------------------------------------------------------------------
// What the rules say each student owes, worked out by hand
// ---------------------------------------------------------------------------

const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const m = ((3 + i) % 12) + 1;
  const y = i < 9 ? Y : Y + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
});

/** How many tuition months each student should have live on the 28th of month i. */
function tuitionCountOn(key: Key, i: number, date: string): number {
  switch (key) {
    case "J":
      return 12;
    case "M":
      return date >= `${Y}-11-20` ? 8 : 12; // Dec–Mar refunded and cancelled once left
    case "E":
      return i < 4 ? 0 : i - 3; // from August
    case "F":
      return i < 2 ? i + 1 : i < 5 ? 2 : i - 2; // June–August paused
    case "H":
      return i < 4 ? i + 1 : i === 4 ? 4 : i; // August away
    case "K":
      return Math.min(i + 1, 7); // through October
    default:
      return i + 1;
  }
}

const FULL = { tuition: 360000, lab: 240000, exam: 180000 };
/** Live S1 dues, by fee, at the end of the year. */
const EXPECTED_DUES: Record<Key, Partial<Record<"tuition" | "lab" | "exam" | "admission" | "bus", number>>> = {
  A: FULL,
  B: FULL,
  C: FULL,
  D: FULL,
  // Joined 20 August as a new admission: full August, two of three lab months,
  // two of six exam months.
  E: { admission: 100000, tuition: 8 * 30000, lab: 40000 + 2 * 60000, exam: 30000 + 90000 },
  // Paused 20 May, back 15 September: June, July and August are not owed.
  F: { tuition: 9 * 30000, lab: 240000, exam: 180000 },
  G: { ...FULL, bus: 6 * 20000 },
  // Away 12 July to 3 September: only August is wholly away.
  H: { tuition: 11 * 30000, lab: 240000, exam: 180000 },
  I: { tuition: 12 * 27000, lab: 240000, exam: 180000 },
  J: FULL,
  // Left 12 October: owes October and the quarter and half-year it is in.
  K: { tuition: 7 * 30000, lab: 3 * 60000, exam: 180000 },
  L: FULL,
  // Paid the year on 5 April, left 15 November, December to March refunded.
  M: { tuition: 8 * 30000, lab: 3 * 60000, exam: 180000 },
};
/** Still owed when the year closes, carried into 2027-28. */
const EXPECTED_CARRIED: Partial<Record<Key, number>> = {
  B: 780000,
  E: 620000,
  H: 750000,
};
/** Late fee each student is charged in the year (₹50 a month, five days' grace). */
const EXPECTED_LATE: Record<Key, number> = {
  A: 0,
  B: 0,
  C: 12 * 5000, // pays on the 20th every month
  D: 5000, // August's cheque bounced, paid again on the 25th
  E: 0,
  F: 0,
  G: 0,
  H: 0,
  I: 0,
  J: 0,
  K: 5000, // October paid in April, while the year was closing
  L: 5000, // April reopened by a refund in July, paid in July
  M: 0,
};

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

async function schoolRulesHold(context: string) {
  const breaks = await feesIntegrityService.check({ schoolId: w.schoolId });
  for (const key of KEYS) {
    if (!kids[key]) continue;
    breaks.push(...(await unpaidForTimeAway(key)));
  }
  if (breaks.length > 0) {
    throw new Error(
      `Fee rules broken on ${context}:\n${breaks.map((b) => `  ${b.rule}: ${b.message}`).join("\n")}`,
    );
  }
}

/** R3: nothing is owed for a period a student was wholly away for. */
async function unpaidForTimeAway(key: Key) {
  const out: { rule: string; studentId: string; message: string }[] = [];
  const [row] = await db
    .select({ enrollment: studentEnrollments, assignment: studentFeeAssignments })
    .from(studentFeeAssignments)
    .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
    .where(eq(studentFeeAssignments.enrollmentId, kids[key].enrollmentId));
  if (!row) return out;
  const away = awayRangesOf(row.enrollment.leavingHistory, row.assignment.pauses);
  const left = row.enrollment.leavingHistory.find((h) => h.leftOn && !h.rejoinedOn);
  if (row.enrollment.leftOn && !left) away.push({ from: row.enrollment.leftOn, to: null });
  if (away.length === 0) return out;
  for (const due of await duesOf(key)) {
    if (!isOpen(due) || due.periodKey === "once" || due.periodKey.startsWith("one:")) continue;
    const span = periodSpanOf(due.periodKey, { startDate: S1.start, endDate: S1.end }, new Map());
    if (span && wholeInsideAway(span, away)) {
      out.push({ rule: "R3", studentId: kids[key].id, message: `${key} owes ${due.periodKey}, a period wholly away.` });
    }
  }
  return out;
}

async function monthEndChecks(i: number, date: string) {
  await schoolRulesHold(date);

  for (const key of KEYS) {
    if (!kids[key]) continue;
    const tuition = (await duesOf(key)).filter((d) => d.feeHeadId === w.tuitionId && isLive(d));
    expect(tuition.length, `${key}'s tuition months on ${date}`).toBe(tuitionCountOn(key, i, date));
  }

  // The dashboard's cash this month is what was taken in and stayed in.
  const month = date.slice(0, 7);
  const tookIn = paid
    .filter((p) => p.status === "cleared" && p.date.startsWith(month))
    .reduce((a, p) => a + p.total, 0);
  const gaveBack = refunds.filter((r) => r.date.startsWith(month)).reduce((a, r) => a + r.cents, 0);
  const overview = await feesDashboardService.overview(
    [w.scope],
    { organizationId: w.orgId, academicYearId: w.s1 },
    true,
  );
  expect(overview?.month).toBe(month);
  expect(cents(overview?.collectedThisMonth ?? "0"), `cash in ${month}`).toBe(Math.max(0, tookIn - gaveBack));
  // Quarterly: each read is slow on a remote database, and every month would
  // push the year past its time limit.
  if (i % 3 === 2) await deskReadsAgree(month);
}

/**
 * The web desk's reads (Overview, Receipts, Ledger) add money up on their own,
 * apart from the dues and payments code. Each total must match the rows it
 * stands for, and the pages must match each other: a screen that disagrees with
 * the receipt is how staff stop trusting the numbers.
 */
async function deskReadsAgree(month: string) {
  const input = { organizationId: w.orgId, academicYearId: w.s1 };
  const [desk, overview, receipts, ledger] = await Promise.all([
    feesDashboardService.desk([w.scope], input, true),
    feesDashboardService.overview([w.scope], input, true),
    feesDashboardService.receipts([w.scope], { ...input, status: "all", page: 1, pageSize: 5 }, true),
    feesDashboardService.ledger([w.scope], { ...input, kind: "all", page: 1, pageSize: 5 }, true),
  ]);
  if (!desk || !overview || !receipts || !ledger) throw new Error(`a desk read found no session in ${month}`);
  const total = (rows: Record<string, unknown>[], key: string) => rows.reduce((a, r) => a + cents(String(r[key])), 0);
  const at = (what: string) => `${what} in ${month}`;

  const dues = (
    await db
      .select()
      .from(feeInstallments)
      .where(and(eq(feeInstallments.schoolId, w.schoolId), eq(feeInstallments.academicYearId, w.s1)))
  ).filter((d) => d.paymentStatus !== "cancelled" && d.paymentStatus !== "waived");
  const payments = await db
    .select()
    .from(feePayments)
    .where(and(eq(feePayments.schoolId, w.schoolId), eq(feePayments.academicYearId, w.s1)));
  const refunds = await db
    .select()
    .from(feeRefunds)
    .where(and(eq(feeRefunds.schoolId, w.schoolId), eq(feeRefunds.academicYearId, w.s1)));
  const sumOf = <T,>(rows: T[], pick: (r: T) => string | null) => rows.reduce((a, r) => a + cents(pick(r) ?? "0"), 0);

  // Month by month and class by class: the dues as stored.
  expect(total(desk.byMonth, "billed"), at("Overview billed by month")).toBe(sumOf(dues, (d) => d.netAmount));
  expect(total(desk.byMonth, "paid"), at("Overview paid by month")).toBe(sumOf(dues, (d) => d.paidAmount));
  expect(total(desk.byMonth, "owed"), at("Overview owed by month")).toBe(sumOf(dues, (d) => d.balanceAmount));
  expect(total(desk.byClass, "billed"), at("Overview billed by class")).toBe(total(desk.byMonth, "billed"));
  expect(total(desk.byClass, "paid"), at("Overview paid by class")).toBe(total(desk.byMonth, "paid"));
  // Owed now plus owed later is everything owed, last session's dues included.
  expect(total(desk.byClass, "owed"), at("Overview owed by class")).toBe(cents(overview.allTimeDue));
  expect(cents(overview.allTimeDue) + cents(overview.laterThisSession), at("owed now and later")).toBe(
    total(desk.byMonth, "owed") + cents(desk.previous.amount),
  );

  // Receipts: what standing receipts took in, late fees included, and what went back.
  const standing = payments.filter((p) => p.paymentStatus === "cleared" || p.paymentStatus === "pending");
  const taken = sumOf(standing, (p) => p.amount) + sumOf(standing, (p) => p.lateFeeAmount);
  const waiting = payments.filter((p) => p.paymentStatus === "pending");
  expect(cents(receipts.taken), at("Receipts taken")).toBe(taken);
  expect(total(receipts.byMode, "amount"), at("Receipts by mode")).toBe(taken);
  expect(cents(receipts.pendingAmount), at("Receipts waiting")).toBe(
    sumOf(waiting, (p) => p.amount) + sumOf(waiting, (p) => p.lateFeeAmount),
  );
  expect(cents(receipts.refunded), at("Receipts refunded")).toBe(sumOf(refunds, (r) => r.refundAmount));
  expect(receipts.tabs.all, at("Receipts count")).toBe(payments.length);

  // Ledger: the cash book nets to what Receipts says stayed in.
  expect(cents(ledger.moneyIn) - cents(ledger.moneyOut), at("Ledger net cash")).toBe(
    cents(receipts.taken) - cents(receipts.refunded),
  );
}

// ---------------------------------------------------------------------------
// The school
// ---------------------------------------------------------------------------

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on(`${Y}-03-20`);

  const org = await organizationService.createOrganization({
    name: RUN,
    legalName: `${RUN} Trust`,
    slug: RUN,
  });
  const school = await organizationService.createSchool(org.id, {
    name: "Year School",
    legalName: "Year School",
    code: "YRS",
    board: "cbse",
  });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;

  const [s1] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: `${Y}-${String(Y + 1).slice(2)}`,
      startDate: S1.start,
      endDate: S1.end,
      originalEndDate: S1.end,
      status: "upcoming",
    })
    .returning();
  if (!s1) throw new Error("s1");
  w.s1 = s1.id;
  await academicService.setCurrentAcademicYear(w.scope, s1.id);

  const klass = await academicService.createClass(w.scope, { name: "Five", numericOrder: 5 });
  w.classId = klass.id;
  const [admin] = await db
    .insert(user)
    .values({
      id: `admin-${RUN}`,
      name: "Admin",
      email: `${RUN}@fees-year.test`,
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
  w.examId = await head("Exam");
  w.admissionId = await head("Admission");
  w.busId = await head("Bus", "optional");

  await feesBillingService.setSessionSettings(w.scope, w.s1, { dueDay: 10 });
  const structure = await feesService.createFeeStructure(
    w.scope,
    { academicYearId: w.s1, classId: w.classId, name: "Five" },
    w.adminId,
  );
  w.structureId = structure.id;
  const line = (feeHeadId: string, frequency: string, amount: string, whoPays?: string) =>
    feesService.createFeeStructureLine(w.scope, structure.id, {
      feeHeadId,
      frequency,
      amount,
      ...(whoPays ? { whoPays } : {}),
    } as Parameters<typeof feesService.createFeeStructureLine>[2]);
  await line(w.tuitionId, "monthly", "300.00");
  await line(w.labId, "quarterly", "600.00");
  await line(w.examId, "half_yearly", "900.00");
  await line(w.admissionId, "once", "1000.00", "new_students");
  await feesService.createLateFeeRule(
    w.scope,
    {
      gracePeriodDays: 5,
      calculationType: "flat",
      value: "50.00",
      applyPer: "month",
      effectiveFrom: S1.start,
    } as Parameters<typeof feesService.createLateFeeRule>[1],
    w.adminId,
  );

  on(`${Y}-03-25`);
  await feesBillingService.startBilling(w.scope, structure.id, w.adminId);
  for (const key of KEYS) {
    if (key === "E") continue; // joins in August
    await student(key, w.s1, S1.start, false);
  }
}, 600_000);

afterAll(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// The year
// ---------------------------------------------------------------------------

const PAYS_ON_5TH: Key[] = ["A", "F", "G", "I", "L"];

describe("a whole school year", () => {
  it("April to March: every rule holds every month", async () => {
    for (let i = 0; i < 12; i++) {
      const month = MONTHS[i] as string;
      const day = (d: number) => `${month}-${String(d).padStart(2, "0")}`;

      on(day(1));
      await sweep();

      if (i === 0) {
        // Everyone admitted before April was billed by the run.
        for (const key of KEYS) if (kids[key]) await assignmentOf(key);
        on(day(2));
        // A school that creates the whole year at once, for two families who pay ahead.
        for (const key of ["J", "M"] as const) {
          await feesBillingService.generateInstallments(w.scope, await assignmentOf(key), db, {
            through: "all",
          });
        }
        on(day(3));
        await feesService.createConcession(
          w.scope,
          await assignmentOf("I"),
          {
            concessionType: "need_based",
            calculationType: "percentage",
            value: "10.00",
            feeHeadId: w.tuitionId,
            validFrom: S1.start,
          } as Parameters<typeof feesService.createConcession>[2],
          w.adminId,
        );
      }

      on(day(2));
      if (month === `${Y}-07`) {
        // L asks for ₹100 of April back.
        const april = paid.find((p) => p.key === "L" && p.date === `${Y}-04-05`);
        if (!april) throw new Error("L's April payment");
        await feesCollectionService.recordRefund(
          w.scope,
          {
            originalPaymentId: april.id,
            refundAmount: "100.00",
            refundDate: day(2),
            refundMode: "cash",
            reason: "Overpaid",
          },
          w.adminId,
        );
        refunds.push({ key: "L", date: day(2), cents: 10000, paymentId: april.id });
      }
      if (month === `${Y}-09`) {
        on(day(3));
        await studentService.rejoinStudent(w.scope, kids.H.id);
      }

      on(day(5));
      for (const key of PAYS_ON_5TH) await payOpen(key, day(5));
      if (i <= 5) await payOpen("K", day(5)); // K pays through September
      await payOpen("D", day(5), "cheque");
      if (i === 0) {
        for (const key of ["J", "M"] as const) await payOpen(key, day(5), "cash", S1.end);
      }

      on(day(8));
      if (month !== `${Y}-08` && i < 11) {
        for (const p of pendingOf("D")) {
          await feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "Cleared" }, w.adminId);
          p.status = "cleared";
        }
      }

      if (month === `${Y}-05`) {
        on(day(20));
        await feesBillingService.setAssignmentStatus(w.scope, await assignmentOf("F"), "suspended");
      }
      if (month === `${Y}-06`) {
        on(day(25));
        await feesService.createSubscription(
          w.scope,
          {
            studentId: kids.G.id,
            academicYearId: w.s1,
            feeHeadId: w.busId,
            monthlyAmount: "200.00",
            annualAmount: "2400.00",
            subscribedFrom: `${Y}-07-01`,
            serviceDetail: "Route 4",
          } as Parameters<typeof feesService.createSubscription>[1],
          w.adminId,
        );
      }
      if (month === `${Y}-07`) {
        on(day(12));
        await enrollmentService.leaveEnrollment(w.scope, w.adminId, kids.H.enrollmentId, {
          to: "withdrawn",
          leftOn: day(12),
        });
      }
      if (month === `${Y}-08`) {
        on(day(12));
        const [cheque] = pendingOf("D");
        if (!cheque) throw new Error("D's August cheque");
        await feesCollectionService.bouncePayment(w.scope, { paymentId: cheque.id, reason: "Bounced" }, w.adminId);
        cheque.status = "bounced";

        on(day(20));
        const e = await student("E", w.s1, day(20), true);
        await feesBillingService.billIfReady(w.scope, e.enrollmentId, w.adminId);
        await assignmentOf("E");

        on(day(25));
        await payOpen("D", day(25));
      }
      if (month === `${Y}-09`) {
        on(day(15));
        await feesBillingService.setAssignmentStatus(w.scope, await assignmentOf("F"), "active");
        await payOpen("F", day(15));
      }
      if (month === `${Y}-10`) {
        on(day(12));
        await enrollmentService.leaveEnrollment(w.scope, w.adminId, kids.K.enrollmentId, {
          to: "transferred_out",
          leftOn: day(12),
        });
      }
      if (month === `${Y}-11`) {
        on(day(15));
        await enrollmentService.leaveEnrollment(w.scope, w.adminId, kids.M.enrollmentId, {
          to: "transferred_out",
          leftOn: day(15),
        });
        on(day(20));
        // The school gives back what M paid for December to March.
        const year = paid.find((p) => p.key === "M");
        if (!year) throw new Error("M's payment");
        await feesCollectionService.recordRefund(
          w.scope,
          {
            originalPaymentId: year.id,
            refundAmount: "1800.00",
            refundDate: day(20),
            refundMode: "cash",
            reason: "Left in November",
          },
          w.adminId,
        );
        refunds.push({ key: "M", date: day(20), cents: 180000, paymentId: year.id });
      }
      if (month === `${Y}-12`) {
        on(day(15));
        const [sub] = (await feesService.listSubscriptions([w.scope], w.s1, true, kids.G.id)).filter(
          (r) => r.status === "active",
        );
        if (!sub) throw new Error("G's bus");
        await feesService.cancelSubscription(w.scope, sub.id);
      }

      on(day(20));
      await payOpen("C", day(20));

      if (month === `${Y + 1}-02`) {
        // Admissions for next year open early: the school makes 2027-28 current
        // in February. 2026-27 is closing, and must still bill March.
        on(day(21));
        const [s2] = await db
          .insert(academicYears)
          .values({
            organizationId: w.orgId,
            schoolId: w.schoolId,
            name: `${Y + 1}-${String(Y + 2).slice(2)}`,
            startDate: S2.start,
            endDate: S2.end,
            originalEndDate: S2.end,
            status: "upcoming",
          })
          .returning();
        if (!s2) throw new Error("s2");
        w.s2 = s2.id;
        await academicService.setCurrentAcademicYear(w.scope, w.s2);
        const [s1Row] = await db.select().from(academicYears).where(eq(academicYears.id, w.s1));
        expect(s1Row?.status).toBe("closing");
        // Made current early, it waits for its first day (owner's decision, 2026-11-26).
        const [s2Row] = await db.select().from(academicYears).where(eq(academicYears.id, w.s2));
        expect(s2Row?.status).toBe("upcoming");
      }
      if (month === `${Y + 1}-03`) {
        on(day(30));
        await expect(feesSessionService.closeSession(w.scope, w.s1, w.adminId)).rejects.toThrow(
          /runs until/,
        );
      }

      on(day(28));
      await monthEndChecks(i, day(28));
    }
  }, 2_700_000); // 45 min: the monthly dues run is slow on a remote database (FEES-GOTCHAS)

  it("at the end of March, each student's year is what the rules say", async () => {
    on(`${Y + 1}-03-31`);
    for (const key of KEYS) {
      const dues = (await duesOf(key)).filter(isLive);
      const byHead = (headId: string) =>
        dues.filter((d) => d.feeHeadId === headId).reduce((a, d) => a + cents(d.netAmount), 0);
      const got = {
        tuition: byHead(w.tuitionId),
        lab: byHead(w.labId),
        exam: byHead(w.examId),
        admission: byHead(w.admissionId),
        bus: byHead(w.busId),
      };
      const want = { tuition: 0, lab: 0, exam: 0, admission: 0, bus: 0, ...EXPECTED_DUES[key] };
      expect(got, `${key}'s fees`).toEqual(want);

      const late = paid
        .filter((p) => p.key === key && p.status === "cleared")
        .reduce((a, p) => a + p.late, 0);
      // K pays October after the year ends; D's March cheque is still pending.
      if (key !== "K" && key !== "D") expect(late, `${key}'s late fee`).toBe(EXPECTED_LATE[key]);
    }
  }, 300_000);

  it("closing the year: carried forward, reopened, closed again, owed again after close", async () => {
    on(S2.start);
    const statusOf = async (id: string) =>
      (await db.select().from(academicYears).where(eq(academicYears.id, id)))[0]?.status;
    expect(await statusOf(w.s1)).toBe("closing");
    // The scheduled run turns it active on its first day.
    await academicService.activateStartedSessions();
    expect(await statusOf(w.s2)).toBe("active");
    await sweep(); // a closing session bills nothing new
    await schoolRulesHold(S2.start);

    on(`${Y + 1}-04-02`);
    await expect(feesSessionService.closeSession(w.scope, w.s1, w.adminId)).rejects.toThrow(
      /waiting to clear/,
    );
    // Nothing new can be billed into a closing year.
    await expect(
      feesCollectionService.addOneOffCharge(
        w.scope,
        { studentId: kids.A.id, academicYearId: w.s1, description: "Late book", amount: "50.00" },
        w.adminId,
      ),
    ).rejects.toThrow();

    on(`${Y + 1}-04-03`);
    for (const p of pendingOf("D")) {
      await feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "Cleared" }, w.adminId);
      p.status = "cleared";
    }
    expect(paid.filter((p) => p.key === "D" && p.status === "cleared").reduce((a, p) => a + p.late, 0)).toBe(
      EXPECTED_LATE.D,
    );

    const carried = async () => {
      const rows = await db
        .select()
        .from(openingBalances)
        .where(and(eq(openingBalances.academicYearId, w.s2), eq(openingBalances.schoolId, w.schoolId)));
      return rows.filter((r) => r.status !== "cancelled");
    };
    const carriedByKey = async () => {
      const rows = await carried();
      const out: Partial<Record<Key, number>> = {};
      for (const key of KEYS) {
        const mine = rows.filter((r) => r.studentId === kids[key].id && r.sourcePaymentId === null);
        if (mine.length > 0) out[key] = mine.reduce((a, r) => a + cents(r.amount), 0);
      }
      return out;
    };

    // K still owes October, so K is carried too.
    let closed = await feesSessionService.closeSession(w.scope, w.s1, w.adminId);
    expect(await carriedByKey()).toEqual({ ...EXPECTED_CARRIED, K: 180000 });
    expect(closed.carriedCount).toBe(4);
    expect(await statusOf(w.s1)).toBe("closed");
    await schoolRulesHold("first close");

    // Closed means read-only.
    const kOpen = (await duesOf("K")).filter(isOpen);
    await expect(payOpen("K", `${Y + 1}-04-03`, "cash", S1.end)).rejects.toThrow(/closed/);

    // K's family turns up with October's money: reopen, collect, close again.
    on(`${Y + 1}-04-05`);
    await feesSessionService.reopenSession(w.scope, w.s1, "K's family paid October", w.adminId);
    expect(await statusOf(w.s1)).toBe("closing");
    expect(await carriedByKey()).toEqual({});
    expect(kOpen.length).toBe(3);
    const kPaid = await payOpen("K", `${Y + 1}-04-05`, "cash", S1.end);
    expect(cents(kPaid?.lateFeeAmount ?? "0")).toBe(EXPECTED_LATE.K);
    await schoolRulesHold("reopen and pay");

    on(`${Y + 1}-04-06`);
    closed = await feesSessionService.closeSession(w.scope, w.s1, w.adminId);
    expect(await carriedByKey()).toEqual(EXPECTED_CARRIED);
    expect(closed.carriedCount).toBe(3);
    await schoolRulesHold("second close");

    // A's March UPI is reversed by the bank after closing: owed again, in 2027-28.
    on(`${Y + 1}-04-10`);
    const aMarch = paid.find((p) => p.key === "A" && p.date === `${Y + 1}-03-05`);
    if (!aMarch) throw new Error("A's March payment");
    await feesCollectionService.reversePayment(w.scope, { paymentId: aMarch.id, reason: "Bank reversed" }, w.adminId);
    aMarch.status = "reversed";

    // Two refunds in the closed year: money back only, and owed again.
    on(`${Y + 1}-04-11`);
    const cFeb = paid.find((p) => p.key === "C" && p.date === `${Y + 1}-02-20`);
    const iFeb = paid.find((p) => p.key === "I" && p.date === `${Y + 1}-02-05`);
    if (!cFeb || !iFeb) throw new Error("February payments");
    await feesCollectionService.recordRefund(
      w.scope,
      {
        originalPaymentId: cFeb.id,
        refundAmount: "100.00",
        refundDate: `${Y + 1}-04-11`,
        refundMode: "cash",
        reason: "Goodwill",
        reopensDues: false,
      } as Parameters<typeof feesCollectionService.recordRefund>[1],
      w.adminId,
    );
    await feesCollectionService.recordRefund(
      w.scope,
      {
        originalPaymentId: iFeb.id,
        refundAmount: "100.00",
        refundDate: `${Y + 1}-04-11`,
        refundMode: "cash",
        reason: "Paid twice",
        reopensDues: true,
      } as Parameters<typeof feesCollectionService.recordRefund>[1],
      w.adminId,
    );
    await schoolRulesHold("after-close money moves");

    const owedAgain = (await carried()).filter((r) => r.sourcePaymentId !== null);
    expect(
      owedAgain.map((r) => [r.studentId, r.sourcePaymentId, r.amount]).sort(),
    ).toEqual(
      [
        [kids.A.id, aMarch.id, rupees(aMarch.total)],
        [kids.I.id, iFeb.id, "100.00"],
      ].sort(),
    );
    // The closed year shows March unpaid again (true of that year), and it can't
    // be collected there: it is collected in 2027-28, once.
    expect((await duesOf("A")).filter(isOpen).map((d) => d.periodKey)).toEqual([`${Y + 1}-03`]);
    await expect(payOpen("A", `${Y + 1}-04-10`, "cash", S1.end)).rejects.toThrow(/closed/);

    // B pays part of what was carried; now the year can't be reopened.
    on(`${Y + 1}-04-12`);
    const [bCarried] = (await carried()).filter((r) => r.studentId === kids.B.id);
    if (!bCarried) throw new Error("B carried");
    await feesCollectionService.recordPayment(
      w.scope,
      {
        studentId: kids.B.id,
        academicYearId: w.s2,
        paymentDate: `${Y + 1}-04-12`,
        paymentMode: "cash",
        allocations: [],
        openingBalanceAllocations: [{ openingBalanceId: bCarried.id, amount: "1000.00" }],
      } as Parameters<typeof feesCollectionService.recordPayment>[1],
      w.adminId,
    );
    await expect(
      feesSessionService.reopenSession(w.scope, w.s1, "Second thoughts", w.adminId),
    ).rejects.toThrow();
    await schoolRulesHold("paying carried dues");

    // The new year's dashboard owes exactly what was carried and owed again.
    const overview = await feesDashboardService.overview(
      [w.scope],
      { organizationId: w.orgId, academicYearId: w.s2 },
      true,
    );
    const carriedTotal = Object.values(EXPECTED_CARRIED).reduce((a, c) => a + (c ?? 0), 0);
    expect(cents(overview?.allTimeDue ?? "0")).toBe(carriedTotal - 100000 + aMarch.total + 10000);

    // And the old year's payments still add up.
    const s1Cash = await db
      .select({ id: feePayments.id, status: feePayments.paymentStatus })
      .from(feePayments)
      .where(and(eq(feePayments.schoolId, w.schoolId), eq(feePayments.academicYearId, w.s1)));
    for (const p of paid) {
      expect(s1Cash.find((row) => row.id === p.id)?.status, `payment ${p.key} ${p.date}`).toBe(p.status);
    }
  }, 600_000);
});
