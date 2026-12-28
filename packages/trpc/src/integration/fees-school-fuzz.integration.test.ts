import {
  academicService,
  awayRangesOf,
  enrollmentService,
  feeDocumentsService,
  feesBillingService,
  feesCollectionService,
  feesCorrectionService,
  feesDashboardService,
  feesReportService,
  feesIntegrityService,
  feesService,
  feesSecondLookService,
  feesSessionService,
  organizationService,
  periodSpanOf,
  portalFeesService,
  studentService,
  todayInIst,
  wholeInsideAway,
} from "@repo/services";
import { db } from "@repo/db";
import {
  academicYears,
  feeAlerts,
  feeDuesRuns,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  openingBalances,
  paymentAllocations,
  studentEnrollments,
  studentFeeAssignments,
  terms,
  user,
} from "@repo/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, it, vi } from "vitest";

/**
 * A WHOLE SMALL SCHOOL, AT RANDOM (`docs/design/fee-rules.md`).
 *
 * `fees-rules` runs random actions on one student on one day. This one makes a
 * new school per seed (its own late-fee rule, terms that meet mid-month, monthly,
 * quarterly, half-yearly and once fees, three students who joined on different
 * days) and lets the calendar move. After every step it checks, by its own
 * arithmetic from stored rows and not through the services' helpers:
 *
 * - every rule in `feesIntegrityService`;
 * - the ledger's concessions, discounts, waivers and previous dues against dues;
 * - what a due remembers (late fee, discount) against its standing receipts;
 * - nothing owed for time away, and nothing the plan asks for missing;
 * - the quoted late fee is the late fee charged, and only on something late;
 * - a payment undone at once leaves every due exactly as it was;
 * - a student moved to another plan, or dues given a corrected price, end where
 *   the preview said;
 * - and, every few steps, that every screen's totals agree with the rows.
 *
 * `FEES_SCHOOL_RUNS`, `FEES_SCHOOL_STEPS` and `FEES_SCHOOL_SEED` widen or replay.
 * `FEES_SCHOOL_TOGETHER=80` makes most steps two people at the same instant.
 * Four in ten schools join mskool part-way through the session, with their
 * students already there (`FEES_SCHOOL_MID=1` all of them, `0` none).
 */
const RUNS = Number(process.env.FEES_SCHOOL_RUNS ?? 4);
const STEPS = Number(process.env.FEES_SCHOOL_STEPS ?? 25);
const BASE_SEED = Number(process.env.FEES_SCHOOL_SEED ?? Date.now() % 1_000_000);

const START = "2026-04-01";
const END = "2027-03-31";

type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
type Due = typeof feeInstallments.$inferSelect;

const c = (v: string | null | undefined) => {
  const n = Number(v ?? "0");
  return Math.round(n * 100);
};
const r = (cents: number) => (cents / 100).toFixed(2);
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const endOfMonth = (iso: string) => {
  const [y, m] = iso.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const isOpen = (d: { paymentStatus: string }) => d.paymentStatus === "unpaid" || d.paymentStatus === "partial";
const leftOf = (d: Due) => c(d.netAmount) - c(d.paidAmount);
const standing = (p: { paymentStatus: string }) => p.paymentStatus === "cleared" || p.paymentStatus === "pending";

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

function isRefusal(error: unknown) {
  if (!(error instanceof Error)) return false;
  // The check on every save stopped it: that is a bug found, not a rule of the app.
  if (error.message.includes("would not add up")) return false;
  // The student services refuse with a plain sentence.
  return error.name === "ServiceRefusal" || /^(This student is already with|A leaving date|An enrollment cannot|This enrollment changed state|A student who)/.test(error.message);
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
});

const on = (date: string) => vi.setSystemTime(new Date(`${date}T00:30:00.000Z`));

interface Kid {
  id: string;
  enrollmentId: string;
  assignmentId: string;
  busId: string | null;
}

async function makeSchool(seed: number, rand: () => number, first: string | null, taken: string[]) {
  const tag = `fs-${seed}-${randomUUID().slice(0, 6)}`;
  const org = await organizationService.createOrganization({ name: tag, legalName: tag, slug: tag });
  const school = await organizationService.createSchool(org.id, { name: tag, legalName: tag, code: "FSZ", board: "cbse" });
  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;
  const year = async (name: string, startDate: string, endDate: string, isCurrent: boolean) => {
    const [row] = await db
      .insert(academicYears)
      .values({
        organizationId: org.id,
        schoolId: school.id,
        name,
        startDate,
        endDate,
        originalEndDate: endDate,
        isCurrent,
        ...(isCurrent ? { onMskoolFrom: first } : {}),
        status: isCurrent ? "active" : "closing",
      })
      .returning();
    if (!row) throw new Error("year");
    return row.id;
  };
  const oldYearId = await year("2025-26", "2025-04-01", "2026-03-31", false);
  const yearId = await year("2026-27", START, END, true);
  // Terms that meet in the middle of a month, as real ones do.
  for (const [i, [name, startDate, endDate]] of (
    [
      ["Term 1", START, "2026-09-15"],
      ["Term 2", "2026-09-16", END],
    ] as const
  ).entries()) {
    await db.insert(terms).values({
      organizationId: org.id,
      schoolId: school.id,
      academicYearId: yearId,
      name,
      sequenceNumber: i + 1,
      startDate,
      endDate,
      weightage: "50.00",
    });
  }
  const klass = await academicService.createClass(scope, { name: "Six", numericOrder: 6 });
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${tag}`, name: "Admin", email: `${tag}@fuzz.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  if (!admin) throw new Error("admin");

  const head = async (name: string, category: "regular" | "optional" = "regular") => {
    const [row] = await db.insert(feeHeads).values({ organizationId: org.id, schoolId: school.id, name, category }).returning();
    if (!row) throw new Error("head");
    return row.id;
  };
  const heads = {
    tuition: await head("Tuition"),
    lab: await head("Lab"),
    exam: await head("Exam"),
    activity: await head("Activity"),
    admission: await head("Admission"),
    sports: await head("Sports"),
    art: await head("Art"),
    bus: await head("Bus", "optional"),
  };
  await feesBillingService.setSessionSettings(scope, yearId, { dueDay: [1, 10, 28][Math.floor(rand() * 3)] ?? 10 });
  const structure = await feesService.createFeeStructure(scope, { academicYearId: yearId, classId: klass.id, name: "Six" }, admin.id);
  if (first) {
    await feesBillingService.setSessionSettings(scope, yearId, { takenBeforeMskool: taken.map((k) => heads[k as keyof typeof heads]) } as Parameters<typeof feesBillingService.setSessionSettings>[2]);
  }
  // A second plan for the same class, splitting the year differently.
  const second = await feesService.createFeeStructure(scope, { academicYearId: yearId, classId: klass.id, name: "Six day boarding" }, admin.id);
  const lineIds: Record<string, string> = {};
  const line = async (h: keyof typeof heads, frequency: string, amount: string, whoPays = "everyone", on = structure.id) => {
    const row = await feesService.createFeeStructureLine(scope, on, {
      feeHeadId: heads[h],
      frequency,
      amount,
      whoPays,
    } as Parameters<typeof feesService.createFeeStructureLine>[2]);
    lineIds[on === structure.id ? h : `${h}2`] = row.id;
  };
  await line("tuition", "monthly", "333.35");
  await line("lab", "quarterly", "500.00");
  await line("exam", "term_wise", "700.00");
  await line("activity", "half_yearly", "901.00");
  await line("admission", "once", "1000.00", "new_students");
  await line("tuition", "monthly", "512.05", "everyone", second.id);
  await line("lab", ["monthly", "quarterly"][Math.floor(rand() * 2)] ?? "monthly", "180.00", "everyone", second.id);
  await line("activity", "half_yearly", "450.00", "everyone", second.id);
  await line("admission", "once", "1300.00", "new_students", second.id);
  await line("sports", "once", "600.00", "everyone", second.id);
  await line("art", "monthly", "75.00", "everyone", second.id);

  const rule = {
    gracePeriodDays: [0, 5, 10][Math.floor(rand() * 3)] ?? 0,
    calculationType: (["flat", "percentage", "per_day"] as const)[Math.floor(rand() * 3)] ?? "flat",
    value: "50.00",
    maxLateFee: rand() < 0.5 ? "150.00" : null,
    applyPer: rand() < 0.6 ? ("month" as const) : ("fee" as const),
    effectiveFrom: START,
  };
  if (rule.calculationType === "percentage") rule.value = "5.00";
  if (rule.calculationType === "per_day") rule.value = "2.00";
  await feesService.createLateFeeRule(scope, rule as Parameters<typeof feesService.createLateFeeRule>[1], admin.id);
  await feesBillingService.startBilling(scope, structure.id, admin.id);
  await feesBillingService.startBilling(scope, second.id, admin.id);
  const planIds = [structure.id, second.id];

  const kids: Kid[] = [];
  const kid = async (joined: string, isNew: boolean, fullMonth: boolean) => {
    const s = await studentService.createStudent(scope, {
      admissionNumber: `${tag}-${kids.length}`,
      firstName: `Kid${kids.length}`,
      lastName: "Fuzz",
      dateOfBirth: "2014-01-01",
      gender: "other",
    } as Parameters<typeof studentService.createStudent>[1]);
    const e = await enrollmentService.createEnrollment(scope, {
      studentId: s.id,
      academicYearId: yearId,
      classId: klass.id,
      enrollmentDate: joined,
      isNewAdmission: isNew,
    } as Parameters<typeof enrollmentService.createEnrollment>[1]);
    const { assignment } = await feesBillingService.billEnrollment(
      scope,
      {
        enrollmentId: e.id,
        feeStructureId: structure.id,
        // A school joining part-way leaves the start to the app, as onboarding does.
        ...(first ? {} : { feeEffectiveFrom: joined }),
        joiningMonthFullCharge: fullMonth,
      } as Parameters<
        typeof feesBillingService.billEnrollment
      >[1],
      admin.id,
    );
    kids.push({ id: s.id, enrollmentId: e.id, assignmentId: assignment.id, busId: null });
  };
  return { orgId: org.id, schoolId: school.id, scope, yearId, oldYearId, adminId: admin.id, heads, lineIds, planIds, rule, kids, kid, year, settleMs: 0 };
}
type World = Awaited<ReturnType<typeof makeSchool>>;

const duesOf = (studentId: string) =>
  db.select().from(feeInstallments).where(eq(feeInstallments.studentId, studentId)).orderBy(feeInstallments.dueDate, feeInstallments.id);
const paymentsOf = (studentId: string) =>
  db.select().from(feePayments).where(eq(feePayments.studentId, studentId)).orderBy(feePayments.receiptNumber);

/** Everything a stored row can say, for every student, by this file's own sums. */
async function rowBreaks(w: World, afterRun: boolean): Promise<string[]> {
  const out: string[] = (await feesIntegrityService.check({ schoolId: w.schoolId })).map((b) => `${b.rule}: ${b.message}`);
  // Worked out again, on its own. Only after a monthly run is every due expected to be there.
  const second = await feesSecondLookService.check(w.schoolId, { settleMs: w.settleMs });
  out.push(...second.filter((b) => afterRun || b.rule !== "R4").map((b) => `${b.rule}: ${b.message}`));
  const termRows = await db.select().from(terms).where(eq(terms.academicYearId, w.yearId));
  const termSpans = new Map(termRows.map((t) => [t.id, { startDate: t.startDate, endDate: t.endDate }]));
  const allocations = await db.select().from(paymentAllocations).where(eq(paymentAllocations.schoolId, w.schoolId));
  const ledger = await db.select().from(financialTransactions).where(eq(financialTransactions.schoolId, w.schoolId));
  const net = (rows: typeof ledger) => sum(rows, (x) => (x.direction === "debit" ? 1 : -1) * c(x.amount));

  for (const [k, kid] of w.kids.entries()) {
    const say = (m: string) => out.push(`Kid${k} ${m}`);
    const eqs = (what: string, a: number, b: number) => {
      if (a !== b) say(`${what}: ${r(a)} but should be ${r(b)}`);
    };
    const dues = await duesOf(kid.id);
    const payments = await paymentsOf(kid.id);
    const up = new Set(payments.filter(standing).map((p) => p.id));
    const mine = ledger.filter((x) => x.studentId === kid.id);
    const balances = await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid.id));

    for (const d of dues) {
      const at = allocations.filter((a) => a.installmentId === d.id && up.has(a.paymentId));
      eqs(`${d.description} remembers discount`, c(d.discountAmount) - c(d.awayWrittenOff) - c(d.forgivenAmount), sum(at, (a) => c(a.discountAmount)));
      if (c(d.lateFeeCharged) > sum(at, (a) => c(a.lateFeeAmount)) || c(d.lateFeeCharged) < 0) {
        say(`${d.description} remembers late fee ${d.lateFeeCharged}, receipts charged ${r(sum(at, (a) => c(a.lateFeeAmount)))}`);
      }
      eqs(`${d.description} remembers forgiven late fee`, c(d.lateFeeWaived), sum(at, (a) => c(a.lateFeeWaived)));
      if (d.paymentStatus === "paid" && c(d.paidAmount) !== c(d.netAmount)) {
        say(`${d.description} says paid with ${d.paidAmount} of ${d.netAmount}: the rest can never be collected`);
      }
      if (isOpen(d) && c(d.netAmount) > 0 && c(d.paidAmount) >= c(d.netAmount)) say(`${d.description} is open with nothing left`);
    }

    const conc = mine.filter((x) => x.transactionType === "concession_applied");
    eqs("ledger discounts", net(conc.filter((x) => x.referenceTable === "fee_payments")), sum(payments.filter(standing), (p) => c(p.discountAmount)));
    eqs(
      "ledger concessions",
      net(conc.filter((x) => x.referenceTable === "student_fee_assignments")),
      sum(dues.filter((d) => d.paymentStatus !== "cancelled"), (d) => c(d.concessionAmount)),
    );
    eqs(
      "ledger waivers",
      net(mine.filter((x) => x.transactionType === "waiver_applied")),
      sum(dues.filter((d) => d.paymentStatus === "waived"), (d) => c(d.netAmount)) + sum(dues, (d) => c(d.awayWrittenOff) + c(d.forgivenAmount)),
    );
    eqs(
      "ledger previous dues",
      -net(mine.filter((x) => x.transactionType === "opening_balance")),
      sum(balances.filter((b) => b.status !== "cancelled"), (b) => c(b.amount)),
    );

    // Time away: history, pauses, and right now.
    const [row] = await db
      .select({ e: studentEnrollments, a: studentFeeAssignments })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .where(eq(studentFeeAssignments.id, kid.assignmentId));
    if (!row) throw new Error("record");
    const goneNow = ["withdrawn", "transferred_out", "expelled"].includes(row.e.enrollmentStatus);
    const away = awayRangesOf(row.e.leavingHistory, row.a.pauses);
    if (goneNow && row.e.leftOn) away.push({ from: row.e.leftOn, to: null });
    for (const d of dues) {
      if (!isOpen(d) || d.periodKey === "once") continue;
      const span = periodSpanOf(d.periodKey, { startDate: START, endDate: END }, termSpans);
      if (span && wholeInsideAway(span, away)) {
        say(`owes ${d.description} (${span.startDate} to ${span.endDate}) but was away ${JSON.stringify(away)}`);
      }
    }

    // Nothing the plan asks for is missing or cancelled; nothing it doesn't ask for is owed.
    if (row.a.status === "active" && !goneNow) {
      const plan = await feesBillingService.planFor(db, row.a);
      const byKey = new Map(dues.map((d) => [`${d.feeHeadId}|${d.periodKey}`, d]));
      const [ahead] = await db.select({ id: feeDuesRuns.id }).from(feeDuesRuns).where(eq(feeDuesRuns.academicYearId, w.yearId)).limit(1);
      const through = ahead ? END : endOfMonth(todayInIst());
      for (const p of plan) {
        const d = byKey.get(`${p.feeHeadId}|${p.periodKey}`);
        if (afterRun && !d && p.dueDate <= through) say(`plan asks for ${p.description} and it doesn't exist`);
        if (d?.paymentStatus === "cancelled" && ["left", "paused", "record_cancelled", "not_new", "moved"].includes(d.cancelReason ?? "")) {
          say(`plan asks for ${p.description} but it is cancelled as ${d.cancelReason}`);
        }
      }
      const planned = new Set(plan.map((p) => `${p.feeHeadId}|${p.periodKey}`));
      for (const d of dues) {
        // Part paid on a plan they were moved off: the school decides about the rest.
        if (isOpen(d) && !(c(d.paidAmount) > 0 && row.a.planMoves.length > 0) && !d.periodKey.startsWith("one:") && d.feeHeadId !== w.heads.bus && !planned.has(`${d.feeHeadId}|${d.periodKey}`)) {
          say(`owes ${d.description}, which the plan doesn't ask for`);
        }
      }
    }
  }
  return out;
}

/** Every screen's totals against the rows. */
async function screenBreaks(w: World): Promise<string[]> {
  const out: string[] = [];
  const eqs = (what: string, a: number, b: number) => {
    if (a !== b) out.push(`${what}: shows ${r(a)}, rows say ${r(b)}`);
  };
  const today = todayInIst();
  const monthEnd = endOfMonth(today);
  const input = { organizationId: w.orgId, academicYearId: w.yearId };
  const [desk, overview, receipts, ledger, list] = await Promise.all([
    feesDashboardService.desk([w.scope], input, true),
    feesDashboardService.overview([w.scope], input, true),
    feesDashboardService.receipts([w.scope], { ...input, status: "all", page: 1, pageSize: 50, days: true }, true),
    feesDashboardService.ledger([w.scope], { ...input, kind: "all", page: 1, pageSize: 50, days: true }, true),
    feesDashboardService.list([w.scope], { ...input, show: "all", sort: "name", page: 1, pageSize: 50, view: "list" }, true),
  ]);
  if (!desk || !overview || !receipts || !ledger || !list) throw new Error("a screen found no session");
  const total = (rows: Record<string, unknown>[], key: string) => sum(rows, (x) => c(String(x[key])));

  const allDues = await db.select().from(feeInstallments).where(eq(feeInstallments.schoolId, w.schoolId));
  const live = allDues.filter((d) => d.paymentStatus !== "cancelled" && d.paymentStatus !== "waived");
  const left = (d: Due) => (isOpen(d) ? c(d.netAmount) - c(d.paidAmount) : 0);
  const balances = (await db.select().from(openingBalances).where(eq(openingBalances.schoolId, w.schoolId))).filter(
    (b) => b.status === "unpaid" || b.status === "partial",
  );
  const prev = sum(balances, (b) => c(b.amount) - c(b.paidAmount));
  const now = sum(live.filter((d) => d.dueDate <= monthEnd), left);
  const later = sum(live.filter((d) => d.dueDate > monthEnd), left);

  eqs("Overview billed by month", total(desk.byMonth, "billed"), sum(live, (d) => c(d.netAmount)));
  eqs("Overview paid by month", total(desk.byMonth, "paid"), sum(live, (d) => c(d.paidAmount)));
  eqs("Overview owed by month", total(desk.byMonth, "owed"), now + later);
  eqs("Overview billed by class", total(desk.byClass, "billed"), sum(live, (d) => c(d.netAmount)));
  eqs("Overview owed by class", total(desk.byClass, "owed"), now + prev);
  eqs("Overview due", c(overview.allTimeDue), now + prev);
  eqs("Overview later", c(overview.laterThisSession), later);
  eqs("Dues list", total(list.rows, "dueNow"), now + prev);

  const payments = await db.select().from(feePayments).where(eq(feePayments.schoolId, w.schoolId));
  const refunds = await db.select().from(feeRefunds).where(eq(feeRefunds.schoolId, w.schoolId));
  const taken = sum(payments.filter(standing), (p) => c(p.amount) + c(p.lateFeeAmount));
  eqs("Receipts taken", c(receipts.taken), taken);
  const month = today.slice(0, 7);
  const inMonth = sum(payments.filter((p) => p.paymentStatus === "cleared" && p.paymentDate.startsWith(month)), (p) => c(p.amount) + c(p.lateFeeAmount));
  const outMonth = sum(
    refunds.filter((x) => x.refundDate.startsWith(month) && payments.some((p) => p.id === x.originalPaymentId && p.paymentStatus === "cleared")),
    (x) => c(x.refundAmount),
  );
  eqs("Overview collected this month", c(overview.collectedThisMonth), Math.max(0, inMonth - outMonth));
  // A receipt refunded in part and then reversed is out of both totals.
  const standingRefunds = refunds.filter((x) => payments.some((p) => p.id === x.originalPaymentId && standing(p)));
  eqs("Receipts refunded", c(receipts.refunded), sum(standingRefunds, (x) => c(x.refundAmount)));
  eqs("Ledger net cash", c(ledger.moneyIn) - c(ledger.moneyOut), taken - sum(standingRefunds, (x) => c(x.refundAmount)));

  // The phone's Payments and Ledger head each day with its own total.
  const whole = (p: (typeof payments)[number]) => c(p.amount) + c(p.lateFeeAmount);
  const cleared = payments.filter((p) => p.paymentStatus === "cleared");
  eqs("Payment days cleared", total(receipts.byDay, "cleared"), sum(cleared, whole));
  eqs("Payment days late fees", total(receipts.byDay, "lateFees"), sum(cleared, (p) => c(p.lateFeeAmount)));
  eqs("Payment days pending", total(receipts.byDay, "pending"), sum(payments.filter((p) => p.paymentStatus === "pending"), whole));
  eqs("Payment days undone", total(receipts.byDay, "undone"), sum(payments.filter((p) => !standing(p)), whole));
  const entries = await db.select().from(financialTransactions).where(and(eq(financialTransactions.schoolId, w.schoolId), eq(financialTransactions.academicYearId, w.yearId)));
  const way = (effect: string) => total(ledger.dayTypes.filter((x) => x.cashEffect === effect), "amount");
  eqs("Ledger days in", way("in"), c(ledger.moneyIn));
  eqs("Ledger days out", way("out"), c(ledger.moneyOut));
  eqs("Ledger days in all", total(ledger.dayTypes, "amount"), sum(entries, (x) => c(x.amount)));
  eqs("Ledger day entries", sum(ledger.dayTypes, (x) => x.rows), entries.length);
  const kinds = ["fee_payment", "waiver_applied"] as const;
  const some = await feesDashboardService.ledger([w.scope], { ...input, kind: "all", page: 1, pageSize: 200, types: [...kinds], studentId: w.kids[0]!.id }, true);
  const wanted = entries.filter((x) => x.studentId === w.kids[0]!.id && kinds.some((k) => k === x.transactionType));
  eqs("Ledger one student, two types", some?.total ?? -1, wanted.length);
  const paymentIds = new Map(payments.map((p) => [p.receiptNumber, p.id]));
  for (const row of some?.rows ?? []) {
    if (row.receiptNumber && row.paymentId !== paymentIds.get(row.receiptNumber)) out.push(`Ledger row ${row.receiptNumber} opens the wrong payment`);
  }

  for (const [k, kid] of w.kids.entries()) {
    const mine = live.filter((d) => d.studentId === kid.id);
    const s = await feesDashboardService.studentSummary([w.scope], { ...input, studentId: kid.id }, true);
    if (!s) throw new Error("summary");
    const myPrev = sum(balances.filter((b) => b.studentId === kid.id), (b) => c(b.amount) - c(b.paidAmount));
    eqs(`Kid${k} page due now`, c(s.totals.dueNow), sum(mine.filter((d) => d.dueDate <= monthEnd), left) + myPrev);
    eqs(`Kid${k} page later`, c(s.totals.later), sum(mine.filter((d) => d.dueDate > monthEnd), left));
    eqs(`Kid${k} page paid`, c(s.totals.paid), sum(mine, (d) => c(d.paidAmount)));
    eqs(`Kid${k} page months`, total(s.months, "balance"), sum(mine, left));
    const listed = list.rows.find((x) => x.studentId === kid.id);
    eqs(`Kid${k} list due now`, c(listed?.dueNow), c(s.totals.dueNow));
    const family = await portalFeesService.summary([kid.id], { studentId: kid.id });
    eqs(`Kid${k} family due now`, c(family.totals.dueNow), c(s.totals.dueNow));
    await feeDocumentsService.statement(w.scope, { academicYearId: w.yearId, studentId: kid.id } as never, undefined as never);
  }
  await feeDocumentsService.dayBook(w.scope, { academicYearId: w.yearId, date: today });
  return out;
}

/** The monthly report, every month so far: against the ledger, the rows, and the month before. */
async function reportBreaks(w: World): Promise<string[]> {
  const out: string[] = [];
  const input = { organizationId: w.orgId, academicYearId: w.yearId };
  const latest = await feesReportService.month([w.scope], input, true);
  if (!latest) throw new Error("no report");
  const [dues, balances, payments, ledger] = await Promise.all([
    db.select().from(feeInstallments).where(and(eq(feeInstallments.schoolId, w.schoolId), eq(feeInstallments.academicYearId, w.yearId))),
    db.select().from(openingBalances).where(and(eq(openingBalances.schoolId, w.schoolId), eq(openingBalances.academicYearId, w.yearId))),
    db.select().from(feePayments).where(and(eq(feePayments.schoolId, w.schoolId), eq(feePayments.academicYearId, w.yearId))),
    db.select().from(financialTransactions).where(and(eq(financialTransactions.schoolId, w.schoolId), eq(financialTransactions.academicYearId, w.yearId))),
  ]);
  const monthOf = (d: Due) =>
    d.periodYear && d.periodMonth ? `${d.periodYear}-${String(d.periodMonth).padStart(2, "0")}` : /^[qh]:/.test(d.periodKey) ? d.periodKey.slice(2) : d.dueDate.slice(0, 7);
  // Money that never arrived: still waiting, cancelled, or a cheque that bounced.
  const never = new Set(
    payments
      .filter((p) => p.paymentStatus === "pending" || p.paymentStatus === "cancelled" || (p.paymentStatus === "bounced" && ["cheque", "dd", "neft_rtgs"].includes(p.paymentMode)))
      .map((p) => p.receiptNumber),
  );
  const cash = ledger.filter((x) => !["opening_balance", "concession_applied", "waiver_applied"].includes(x.transactionType) && !never.has(x.receiptNumber ?? ""));
  let carried: number | null = null;
  for (const { month } of latest.months.filter((m) => m.received !== null)) {
    const rep = month === latest.month ? latest : await feesReportService.month([w.scope], { ...input, month }, true);
    if (!rep) throw new Error("no report");
    const eqs = (what: string, a: number, b: number) => {
      if (a !== b) out.push(`Report ${month} ${what}: shows ${r(a)}, should be ${r(b)}`);
    };
    const add = (xs: { amount: string }[]) => sum(xs, (x) => c(x.amount));
    const ways = add(rep.received.ways);
    eqs("received", c(rep.received.net), sum(cash.filter((x) => x.transactionDate.startsWith(month)), (x) => (x.direction === "credit" ? 1 : -1) * c(x.amount)));
    eqs("ways less money back", ways - c(rep.received.back), c(rep.received.net));
    eqs("strip", c(latest.months.find((m) => m.month === month)?.received), c(rep.received.net));
    eqs("days", sum(rep.days, (d) => add(d.ways)), ways);
    eqs("who", sum(rep.who, (x) => c(x.cash) + c(x.other)), ways);
    const p = rep.paidFor;
    eqs("which month", c(p.thisMonth) + c(p.older) + c(p.ahead) + c(p.lastSession) + c(p.lateFees), ways);
    eqs("which fee", add(p.heads) + c(p.lastSession) + c(p.lateFees), ways);
    eqs("money back rows", add(rep.corrections.filter((x) => x.counted)), c(rep.received.back));
    const o = rep.owed;
    eqs("owed adds up", c(o.open) + c(rep.fees.billed) + c(o.again) - c(o.paid), c(o.close));
    if (carried !== null) eqs("starts where the last month ended", c(o.open), carried);
    carried = c(o.close);
    eqs("billed", c(rep.fees.billed), sum(dues.filter((d) => monthOf(d) === month && d.paymentStatus !== "waived" && d.paymentStatus !== "cancelled"), (d) => c(d.netAmount)));
    eqs("class fees", sum(rep.classes, (x) => c(x.fees)), c(rep.fees.billed));
    eqs("class left", sum(rep.classes, (x) => c(x.left)), c(rep.fees.left));
    eqs("class owed", sum(rep.classes, (x) => c(x.owed)), c(o.close));
    if (month === latest.month) {
      const open = dues.filter(isOpen);
      const prev = sum(balances.filter((b) => b.status === "unpaid" || b.status === "partial"), (b) => c(b.amount) - c(b.paidAmount));
      eqs("owed now", c(o.close), sum(open.filter((d) => monthOf(d) <= month), leftOf) + prev);
      eqs("month left now", c(rep.fees.left), sum(open.filter((d) => monthOf(d) === month), leftOf));
    }
    for (const k of rep.classes) {
      if (!k.classId) continue;
      const list = await feesReportService.classStudents([w.scope], { ...input, month, classId: k.classId }, true);
      eqs("class list", sum(list?.students ?? [], (x) => c(x.left)), c(k.left));
      eqs("class list count", list?.students.length ?? 0, k.unpaid);
      if (month === latest.month) eqs("class list now", sum(list?.students ?? [], (x) => c(x.leftNow)), c(k.left));
    }
  }
  return out;
}

const PICKED = (d: Due) => ({
  net: d.netAmount,
  paid: d.paidAmount,
  discount: d.discountAmount,
  concession: d.concessionAmount,
  late: d.lateFeeCharged,
  forgiven: d.lateFeeWaived,
  letOff: d.forgivenAmount,
  status: d.paymentStatus,
});

/**
 * What a child already in the school owes for the rest of the session, worked
 * out from the calendar alone: nothing that ended before the first day, nothing
 * already taken, a quarter or half joined part-way by its months left.
 */
function midYearByHand(first: string, taken: string[], heads: Record<string, string>, termIds: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const months = Array.from({ length: 12 }, (_, i) => `${i < 9 ? 2026 : 2027}-${String(((i + 3) % 12) + 1).padStart(2, "0")}`);
  const now = months.indexOf(first.slice(0, 7));
  const skip = (head: string, startMonth: number) => taken.includes(head) && `${months[startMonth]}-01` < first;
  months.forEach((m, i) => {
    if (i >= now && !skip("tuition", i)) out[`${heads.tuition}|${m}`] = "333.35";
  });
  const block = (head: string, size: number, paise: number, key: (n: number) => string) => {
    for (let n = 0; n * size < 12; n++) {
      const left = Math.min(size, (n + 1) * size - now);
      if (left > 0 && !skip(head, n * size)) out[`${heads[head]}|${key(n)}`] = r(Math.floor((paise * left) / size));
    }
  };
  block("lab", 3, 500_00, (n) => `q:${months[n * 3]}`);
  block("activity", 6, 901_00, (n) => `h:${months[n * 6]}`);
  // A term is charged whole; one that has ended is not.
  for (const [i, [start, end]] of [[START, "2026-09-15"], ["2026-09-16", END]].entries()) {
    if (end! >= first && !(taken.includes("exam") && start! < first)) out[`${heads.exam}|term:${termIds[i]}`] = "700.00";
  }
  return out;
}

describe("a small school at random", () => {
  for (let run = 0; run < RUNS; run++) {
    const seed = BASE_SEED + run;
    it(`seed ${seed}`, async () => {
      const rand = prng(seed);
      const pick = <T,>(xs: T[]): T | undefined => xs[Math.floor(rand() * xs.length)];
      let today = START;
      on(today);
      // Its own dice, so a seed is the same school as before in everything else.
      const dice = prng(seed ^ 0x51ed);
      const midChance = process.env.FEES_SCHOOL_MID === undefined ? 0.4 : Number(process.env.FEES_SCHOOL_MID);
      const first = dice() < midChance ? addDays(START, 1 + Math.floor(dice() * 340)) : null;
      const taken = ["tuition", "lab", "exam", "activity", "admission", "sports", "art"].filter(() => dice() < 0.5);
      if (first) {
        today = first;
        on(today);
      }
      const w = await makeSchool(seed, rand, first, taken);
      const steps: string[] = first ? [`joined mskool on ${first}, had taken ${taken.join(", ") || "nothing"}`] : [];
      let atOnce = false;
      const why = () => `@@ seed ${seed} (${JSON.stringify(w.rule)}):\n  ${steps.join("\n  ")}`;
      await w.kid(START, false, true);
      await w.kid(START, true, true);
      if (first) {
        const wrong: string[] = [];
        const termIds = (await db.select().from(terms).where(eq(terms.academicYearId, w.yearId)).orderBy(terms.sequenceNumber)).map((t) => t.id);
        for (const [k, kid] of w.kids.entries()) {
          const [rec] = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.id, kid.assignmentId));
          if (!rec) throw new Error("record");
          const plan = await feesBillingService.planFor(db, rec);
          const got = Object.fromEntries(plan.map((p) => [`${p.feeHeadId}|${p.periodKey}`, r(Number(p.amountCents))]));
          const want = midYearByHand(first, taken, w.heads, termIds);
          // Marked a new admission, and the school didn't say it had taken the admission fee.
          if (k === 1 && !taken.includes("admission")) want[`${w.heads.admission}|once`] = "1000.00";
          for (const key of new Set([...Object.keys(got), ...Object.keys(want)])) {
            const name = Object.entries(w.heads).find(([, id]) => key.startsWith(id))?.[0];
            if (got[key] !== want[key]) wrong.push(`Kid${k} ${name} ${key.split("|")[1]}: billed ${got[key] ?? "nothing"}, by hand ${want[key] ?? "nothing"}`);
          }
          for (const p of plan) if (p.dueDate < first) wrong.push(`Kid${k} ${p.description} is due ${p.dueDate}, before the first day`);
          // What they still owed the school on paper, typed in by hand.
          if (dice() < 0.6) {
            await feesBillingService.createOpeningBalance(w.scope, { studentId: kid.id, academicYearId: w.yearId, amount: "1810.75", description: "Before mskool" }, w.adminId);
          }
        }
        if (wrong.length) throw new Error(`BROKEN ${wrong.join("\nBROKEN ")}\n${why()}`);
      }

      const sweep = () => feesBillingService.generateThrough(w.scope, { academicYearId: w.yearId });
      const modeOf = (mode: string) => ({
        paymentMode: mode,
        ...(mode === "cash" ? {} : { transactionReference: `T${steps.length}` }),
        ...(mode === "cheque" ? { bankName: "SBI", chequeDate: today } : {}),
      });

      /** Pays, first checking the quote, then that the charge is the quote and is fair. */
      const pay = async (kid: Kid, allocations: { installmentId: string; amount: string }[], extra: Record<string, unknown> = {}) => {
        const date = String(extra.paymentDate ?? today);
        const cash = allocations.filter((a) => c(a.amount) > 0);
        const quote = await feesCollectionService.quotePayment(w.scope, {
          studentId: kid.id,
          academicYearId: w.yearId,
          paymentDate: date,
          allocations: cash,
        } as Parameters<typeof feesCollectionService.quotePayment>[1]);
        const before = await duesOf(kid.id);
        const p = await feesCollectionService.recordPayment(
          w.scope,
          { studentId: kid.id, academicYearId: w.yearId, paymentDate: date, ...modeOf("cash"), allocations: cash, ...extra } as Parameters<
            typeof feesCollectionService.recordPayment
          >[1],
          w.adminId,
        );
        if (!atOnce && !extra.waiveLateFee && c(quote.lateFeeAmount) !== c(p.lateFeeAmount)) {
          throw new Error(`BUG quoted late fee ${quote.lateFeeAmount}, charged ${p.lateFeeAmount}`);
        }
        const paidDues = before.filter((d) => cash.some((a) => a.installmentId === d.id));
        const anyLate = paidDues.some((d) => addDays(d.dueDate, w.rule.gracePeriodDays) < date && !d.lateFeeExempt);
        if (!atOnce && c(p.lateFeeAmount) > 0 && !anyLate) {
          throw new Error(
            `BUG late fee ${p.lateFeeAmount} on ${date} for dues not late: ${paidDues.map((d) => `${d.description} due ${d.dueDate}`).join(", ")}`,
          );
        }
        return p;
      };
      const openDues = async (kid: Kid) => (await duesOf(kid.id)).filter((d) => isOpen(d) && c(d.netAmount) > c(d.paidAmount));
      const cleared = async (kid: Kid, status = "cleared") => pick((await paymentsOf(kid.id)).filter((p) => p.paymentStatus === status));

      /** Dues at random, each paid in full, in part, or partly by discount. */
      const basket = async (kid: Kid) => {
        const chosen = (await openDues(kid)).filter(() => rand() < 0.45).slice(0, 5);
        const allocations: { installmentId: string; amount: string }[] = [];
        const discounts: { installmentId: string; amount: string }[] = [];
        for (const d of chosen) {
          const owed = leftOf(d);
          const kind = rand();
          if (kind < 0.5) allocations.push({ installmentId: d.id, amount: r(owed) });
          else if (kind < 0.75) allocations.push({ installmentId: d.id, amount: r(Math.max(1, Math.floor(owed * rand()))) });
          else if (kind < 0.88) discounts.push({ installmentId: d.id, amount: r(owed) });
          else {
            const off = Math.max(1, Math.floor(owed * rand() * 0.5));
            discounts.push({ installmentId: d.id, amount: r(off) });
            if (owed - off > 0) allocations.push({ installmentId: d.id, amount: r(owed - off) });
          }
        }
        const owedBalance = pick(
          (await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid.id))).filter((b) => isOpen({ paymentStatus: b.status })),
        );
        return {
          allocations,
          extra: {
            ...(discounts.length ? { discounts, discountReason: "Rounded" } : {}),
            ...(owedBalance && rand() < 0.5
              ? { openingBalanceAllocations: [{ openingBalanceId: owedBalance.id, amount: r(Math.max(1, Math.floor((c(owedBalance.amount) - c(owedBalance.paidAmount)) * (rand() < 0.5 ? 1 : rand())))) }] }
              : {}),
            ...(rand() < 0.15 ? { waiveLateFee: true } : {}),
          } as Record<string, unknown>,
        };
      };

      const actions: Record<string, [number, (kid: Kid) => Promise<unknown>]> = {
        advance: [
          6,
          async () => {
            const next = addDays(today, 1 + Math.floor(rand() * 45));
            today = next > END ? END : next;
            on(today);
            steps.push(`  → ${today}`);
            const out = await sweep();
            if (out.failed.length) throw new Error(`BUG monthly run failed: ${JSON.stringify(out.failed)}`);
          },
        ],
        createAll: [1, (kid) => feesBillingService.generateInstallments(w.scope, kid.assignmentId, db, { through: "all" })],
        // "Create all remaining months": from then on everyone is billed the whole session.
        billAhead: [0.4, () => feesBillingService.startDuesRun(w.scope, { academicYearId: w.yearId, upTo: "rest" }, w.adminId, { wait: true })],
        payBasket: [
          6,
          async (kid) => {
            const b = await basket(kid);
            if (!b.allocations.length && !b.extra.openingBalanceAllocations) return;
            await pay(kid, b.allocations, { ...b.extra, ...modeOf(pick(["cash", "upi", "cheque"]) ?? "cash") });
          },
        ],
        payThenUndo: [
          4,
          async (kid) => {
            const b = await basket(kid);
            if (!b.allocations.length && !b.extra.openingBalanceAllocations) return;
            const before = new Map((await duesOf(kid.id)).map((d) => [d.id, PICKED(d)]));
            const how = pick(["bounce", "reverse", "cancel"]) ?? "bounce";
            const p = await pay(kid, b.allocations, { ...b.extra, ...modeOf(how === "reverse" ? "cash" : "cheque") });
            const input = { paymentId: p.id, reason: "undo" };
            if (how === "bounce") await feesCollectionService.bouncePayment(w.scope, input, w.adminId);
            if (how === "reverse") await feesCollectionService.reversePayment(w.scope, input, w.adminId);
            if (how === "cancel") await feesCollectionService.cancelPayment(w.scope, input, w.adminId);
            for (const d of await duesOf(kid.id)) {
              const a = JSON.stringify(PICKED(d));
              const was = JSON.stringify(before.get(d.id));
              if (a !== was && !d.cancelReason) throw new Error(`BUG ${how} didn't put ${d.description} back: was ${was}, now ${a}`);
            }
          },
        ],
        clear: [
          2,
          async (kid) => {
            const p = await cleared(kid, "pending");
            if (p) await feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "ok" }, w.adminId);
          },
        ],
        bounce: [
          2,
          async (kid) => {
            const p = pick((await paymentsOf(kid.id)).filter((x) => x.paymentMode === "cheque" && standing(x)));
            if (p) await feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "bounced" }, w.adminId);
          },
        ],
        reverse: [
          2,
          async (kid) => {
            const p = await cleared(kid);
            if (p) await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "rev" }, w.adminId);
          },
        ],
        refund: [
          3,
          async (kid) => {
            const p = await cleared(kid);
            if (!p) return;
            const whole = c(p.amount) + c(p.lateFeeAmount);
            const cents = rand() < 0.35 ? whole : Math.max(1, Math.floor(whole * rand()));
            await feesCollectionService.recordRefund(
              w.scope,
              { originalPaymentId: p.id, refundAmount: r(cents), refundDate: today, refundMode: "cash", reason: "back" },
              w.adminId,
            );
          },
        ],
        concession: [
          2,
          (kid) =>
            feesService.createConcession(
              w.scope,
              kid.assignmentId,
              {
                concessionType: "sibling_discount",
                ...(rand() < 0.5
                  ? { calculationType: "flat", value: pick(["100.00", "777.77"]) }
                  : { calculationType: "percentage", value: pick(["10.00", "33.33", "100.00"]) }),
                ...(rand() < 0.4 ? { feeHeadId: w.heads.tuition } : {}),
                validFrom: rand() < 0.5 ? START : today,
              } as Parameters<typeof feesService.createConcession>[2],
              w.adminId,
            ),
        ],
        voidConcession: [
          1,
          async (kid) => {
            const x = pick((await feesService.listConcessions(w.scope, kid.assignmentId)).filter((y) => y.status === "active"));
            if (x) await feesService.voidConcession(w.scope, x.id, "mistake", w.adminId);
          },
        ],
        leave: [
          2,
          (kid) =>
            enrollmentService.leaveEnrollment(w.scope, w.adminId, kid.enrollmentId, {
              to: "withdrawn",
              leftOn: addDays(today, -Math.floor(rand() * 20)),
            }),
        ],
        rejoin: [2, (kid) => studentService.rejoinStudent(w.scope, kid.id)],
        pause: [1.5, (kid) => feesBillingService.setAssignmentStatus(w.scope, kid.assignmentId, "suspended")],
        restore: [2, (kid) => feesBillingService.setAssignmentStatus(w.scope, kid.assignmentId, "active")],
        cancelRecord: [0.5, (kid) => feesBillingService.setAssignmentStatus(w.scope, kid.assignmentId, "cancelled")],
        startBus: [
          1.5,
          async (kid) => {
            if (kid.busId) return;
            const s = await feesService.createSubscription(
              w.scope,
              { studentId: kid.id, academicYearId: w.yearId, feeHeadId: w.heads.bus, monthlyAmount: "250.00", annualAmount: "3000.00", subscribedFrom: rand() < 0.5 ? START : today } as Parameters<
                typeof feesService.createSubscription
              >[1],
              w.adminId,
            );
            kid.busId = s.id;
          },
        ],
        stopBus: [
          1,
          async (kid) => {
            if (!kid.busId) return;
            await feesService.cancelSubscription(w.scope, kid.busId);
            kid.busId = null;
          },
        ],
        // A new price, route or dates, from any month up to the next.
        editBus: [
          1.5,
          async (kid) => {
            if (!kid.busId) return;
            const from = pick([START, START, today]) ?? START;
            const to = pick([null, null, null, addDays(today, 40), addDays(today, 120), today]) ?? null;
            await feesService.updateSubscription(
              w.scope,
              kid.busId,
              {
                serviceDetail: pick(["Route 1", "Route 2", null]) ?? null,
                monthlyAmount: pick(["250.00", "250.00", "300.00", "175.50"]) ?? "250.00",
                subscribedFrom: from,
                subscribedTo: to,
                changeFrom: (pick([START, addDays(today, -60), today, today, addDays(today, 31)]) ?? today).slice(0, 7),
              },
              w.adminId,
            );
          },
        ],
        waive: [
          1.5,
          async (kid) => {
            const open = await openDues(kid);
            const d = pick(open.filter((x) => x.paymentStatus === "partial")) ?? pick(open);
            if (d) await feesCollectionService.waiveInstallment(w.scope, d.id, w.adminId);
          },
        ],
        undoWaive: [
          1.5,
          async (kid) => {
            const d = pick((await duesOf(kid.id)).filter((x) => x.paymentStatus === "waived" || c(x.forgivenAmount) > 0));
            if (d) await feesCollectionService.undoWaiver(w.scope, d.id, "by mistake", w.adminId);
          },
        ],
        cancelDue: [
          1,
          async (kid) => {
            const d = pick((await openDues(kid)).filter((x) => x.paymentStatus === "unpaid"));
            if (d) await feesBillingService.cancelDue(w.scope, d.id);
          },
        ],
        restoreDue: [
          1,
          async (kid) => {
            const d = pick((await duesOf(kid.id)).filter((x) => x.cancelReason === "staff"));
            if (d) await feesBillingService.restoreDue(w.scope, d.id, "by mistake", w.adminId);
          },
        ],
        oneOff: [
          1.5,
          (kid) =>
            feesCollectionService.addOneOffCharge(
              w.scope,
              {
                studentId: kid.id,
                academicYearId: w.yearId,
                description: "Notebook",
                amount: "75.50",
                ...(rand() < 0.4 ? { paid: { paymentMode: "cash" } } : {}),
              } as Parameters<typeof feesCollectionService.addOneOffCharge>[1],
              w.adminId,
            ),
        ],
        newStudent: [1, (kid) => feesBillingService.setNewStudent(w.scope, kid.assignmentId, rand() < 0.5)],
        addPrevious: [
          1,
          (kid) =>
            feesBillingService.createOpeningBalance(
              w.scope,
              { studentId: kid.id, academicYearId: w.yearId, originAcademicYearId: w.oldYearId, amount: "1250.50", description: "Last year" },
              w.adminId,
            ),
        ],
        cancelPrevious: [
          0.5,
          async (kid) => {
            const b = pick(await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid.id)));
            if (b) await feesBillingService.cancelOpeningBalance(w.scope, { id: b.id, reason: "twice" }, w.adminId);
          },
        ],
        price: [
          0.7,
          () =>
            feesService.updateFeeStructureLine(w.scope, w.lineIds[pick(["tuition", "tuition2", "lab", "lab2", "activity", "admission"]) ?? "tuition"] ?? "", {
              amount: pick(["333.35", "350.00", "299.99", "120.00"]) ?? "350.00",
            }),
        ],
        correct: [
          2,
          async () => {
            const id = pick(w.planIds) ?? "";
            const o = await feesCorrectionService.oldPrices(w.scope, id);
            const seen = o.fees.flatMap((f) => f.periods.filter(() => rand() < 0.8).map((p) => ({ feeHeadId: f.feeHeadId, ...p })));
            if (!seen.length) return;
            const { corrected } = await feesCorrectionService.correctPrices(
              w.scope,
              id,
              { periods: seen.map(({ feeHeadId, periodKey }) => ({ feeHeadId, periodKey })), expected: { dues: sum(seen, (p) => p.dues), after: r(sum(seen, (p) => c(p.after))) } },
              w.adminId,
            );
            if (atOnce) return;
            if (corrected !== sum(seen, (p) => p.dues)) throw new Error(`BUG corrected ${corrected} of ${sum(seen, (p) => p.dues)}`);
            const again = (await feesCorrectionService.oldPrices(w.scope, id)).fees.flatMap((f) => f.periods.map((p) => `${f.feeHeadId}|${p.periodKey}`));
            const still = seen.filter((p) => again.includes(`${p.feeHeadId}|${p.periodKey}`));
            if (still.length) throw new Error(`BUG still at an old price after correcting: ${JSON.stringify(still)}`);
          },
        ],
        movePlan: [
          2.5,
          async (kid) => {
            const [rec] = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.id, kid.assignmentId));
            const to = w.planIds.find((id) => id !== rec?.feeStructureId) ?? "";
            const at = { studentId: kid.id, academicYearId: w.yearId, feeStructureId: to };
            const first = await feesCorrectionService.previewMove(w.scope, { ...at, later: rand() < 0.5 });
            const startsOn = rand() < 0.5 ? first.startsOn : (pick(first.starts) ?? { startsOn: null }).startsOn;
            const skipHeads = first.oneTime.filter(() => rand() < 0.3).map((o) => o.feeHeadId);
            const before = JSON.stringify((await duesOf(kid.id)).map(PICKED));
            const shown = await feesCorrectionService.previewMove(w.scope, { ...at, startsOn, skipHeads });
            if (!atOnce && JSON.stringify((await duesOf(kid.id)).map(PICKED)) !== before) throw new Error("BUG the preview changed a due");
            const done = await feesCorrectionService.movePlan(w.scope, { ...at, startsOn, skipHeads, expected: shown.dueAfter }, w.adminId);
            steps.push(`  to plan ${w.planIds.indexOf(to) + 1} from ${startsOn ?? "the start"}, owes ${done.dueBefore} → ${done.dueAfter}`);
            if (!atOnce && JSON.stringify(done) !== JSON.stringify(shown)) throw new Error(`BUG preview said ${JSON.stringify(shown)}, move did ${JSON.stringify(done)}`);
            if (!atOnce) {
              const owes = sum((await duesOf(kid.id)).filter(isOpen), leftOf);
              if (owes !== c(done.dueAfter)) throw new Error(`BUG move said ${done.dueAfter} owed, rows say ${r(owes)}`);
            }
          },
        ],
        joiner: [
          0.7,
          async () => {
            // A child who was there all along, typed in late, or one who joins today.
            const late = first !== null && dice() < 0.5;
            if (w.kids.length < 4) await w.kid(late ? START : today, late ? false : rand() < 0.5, rand() < 0.5);
          },
        ],
        twoCashiers: [
          1.5,
          async (kid) => {
            const d = pick(await openDues(kid));
            if (!d) return;
            const go = () =>
              feesCollectionService.recordPayment(
                w.scope,
                { studentId: kid.id, academicYearId: w.yearId, paymentDate: today, paymentMode: "cash", allocations: [{ installmentId: d.id, amount: r(leftOf(d)) }] } as Parameters<
                  typeof feesCollectionService.recordPayment
                >[1],
                w.adminId,
              );
            const both = await Promise.allSettled([go(), go()]);
            const won = both.filter((x) => x.status === "fulfilled").length;
            const crash = both.find((x) => x.status === "rejected" && !isRefusal(x.reason));
            if (crash?.status === "rejected") throw crash.reason;
            if (won !== 1) throw new Error(`BUG two cashiers took the same due ${won} times`);
          },
        ],
      };
      // Two people doing two things to one student at the same instant.
      const alone = Object.keys(actions).filter((n) => !["advance", "payThenUndo", "twoCashiers", "joiner"].includes(n));
      actions.together = [
        Number(process.env.FEES_SCHOOL_TOGETHER ?? 5),
        async (kid) => {
          const pair = [pick(alone) ?? "leave", pick(alone) ?? "payBasket"];
          steps.push(`  ${pair.join(" + ")}`);
          // Dues made while a price is being saved may have the one from just before,
          // which is what the margin in real use is for.
          if (pair.includes("price")) w.settleMs = 60_000;
          // The dues may rightly change between this step's quote and its save.
          atOnce = true;
          const both = await Promise.allSettled(pair.map((n) => actions[n]?.[1](kid)));
          atOnce = false;
          const crash = both.find((x) => x.status === "rejected" && !isRefusal(x.reason));
          if (crash?.status === "rejected") throw crash.reason;
        },
      ];
      const names = Object.keys(actions);
      const weight = sum(names, (n) => actions[n]?.[0] ?? 0);
      // Some families pay before the session's first day.
      if (rand() < 0.4 && !first) {
        for (const kid of w.kids) await feesBillingService.generateInstallments(w.scope, kid.assignmentId, db, { through: "all" });
        today = "2026-03-20";
        on(today);
        steps.push("  → 2026-03-20, before the session");
        for (const kid of w.kids) {
          const b = await basket(kid);
          if (b.allocations.length) await pay(kid, b.allocations, { ...b.extra, ...modeOf(pick(["cash", "cheque"]) ?? "cash") });
        }
        today = START;
        on(today);
      }
      const choose = () => {
        let x = rand() * weight;
        for (const n of names) {
          x -= actions[n]?.[0] ?? 0;
          if (x <= 0) return n;
        }
        return "advance";
      };

      for (let i = 0; i < STEPS; i++) {
        const name = choose();
        const at = Math.floor(rand() * w.kids.length);
        const kid = w.kids[at];
        if (!kid) continue;
        steps.push(`${name} Kid${at}`);
        try {
          await actions[name]?.[1](kid);
        } catch (error) {
          if (!isRefusal(error)) {
            const m = error instanceof Error ? `${error.message} ${(error.cause as Error | undefined)?.message ?? ""}` : String(error);
            throw new Error(`${m}\n${why()}`, { cause: error });
          }
          steps[steps.length - 1] += ` (refused: ${(error as Error).message.slice(0, 60)})`;
        }
        const breaks = [...(await rowBreaks(w, name === "advance")), ...(i % 6 === 5 || i === STEPS - 1 ? [...(await screenBreaks(w)), ...(await reportBreaks(w))] : [])];
        if (breaks.length) throw new Error(`BROKEN ${breaks.join("\nBROKEN ")}\n${why()}`);
      }

      // The year ends: every rupee still owed moves into the next session, once.
      on("2027-04-05");
      steps.push("year ends");
      for (const kid of w.kids) {
        for (const p of (await paymentsOf(kid.id)).filter((x) => x.paymentStatus === "pending")) {
          await feesCollectionService.clearPayment(w.scope, { paymentId: p.id, reason: "year end" }, w.adminId);
        }
      }
      const nextYearId = await w.year("2027-28", "2027-04-01", "2028-03-31", false);
      await academicService.setCurrentAcademicYear(w.scope, nextYearId);
      const oweNow = async (kid: Kid, yearId: string) =>
        sum((await openDues(kid)).filter((d) => d.academicYearId === yearId), leftOf) +
        sum(
          (await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid.id))).filter(
            (b) => b.academicYearId === yearId && isOpen({ paymentStatus: b.status }),
          ),
          (b) => c(b.amount) - c(b.paidAmount),
        );
      // Closing bills what the hourly job had not yet, so let it catch up first.
      // Another test run on this computer may be holding the billing lease.
      while ((await feesBillingService.runMonthlySweep({ schoolIds: [w.schoolId] })).summary.startsWith("skipped")) await new Promise((r) => setTimeout(r, 200));
      const owed = await Promise.all(w.kids.map((k) => oweNow(k, w.yearId)));
      await feesSessionService.closeSession(w.scope, w.yearId, w.adminId);
      const check = async (what: string, want: number[]) => {
        const got = await Promise.all(w.kids.map((k) => oweNow(k, nextYearId)));
        if (JSON.stringify(got) !== JSON.stringify(want)) {
          throw new Error(`BROKEN ${what}: next session owes ${got.map(r).join(", ")}, should owe ${want.map(r).join(", ")}\n${why()}`);
        }
        const bad = await feesIntegrityService.check({ schoolId: w.schoolId });
        if (bad.length) throw new Error(`BROKEN ${what}: ${bad.map((b) => b.message).join("; ")}\n${why()}`);
      };
      await check("close", owed);
      // A receipt falls through after the close: what it settled is owed again now.
      for (const [k, kid] of w.kids.entries()) {
        const p = await cleared(kid);
        if (!p) continue;
        const before = await openDues(kid);
        const beforeBal = await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, kid.id), eq(openingBalances.academicYearId, w.yearId)));
        steps.push(`reverse ${p.receiptNumber} Kid${k} after closing`);
        await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "late" }, w.adminId).catch((e: unknown) => {
          if (!isRefusal(e)) throw e;
        });
        const afterBal = await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, kid.id), eq(openingBalances.academicYearId, w.yearId)));
        const paidOf = (rows: typeof beforeBal) => sum(rows.filter((b) => b.status !== "cancelled"), (b) => c(b.paidAmount));
        // The unpaid rest of a due from a plan they were moved off was carried
        // forward at the close; cancelling the due now doesn't take that back.
        const moved = new Set((await duesOf(kid.id)).filter((d) => d.cancelReason === "moved").map((d) => d.id));
        const stays = before.filter((d) => !moved.has(d.id));
        owed[k] = (owed[k] ?? 0) + sum(await openDues(kid), leftOf) - sum(stays, leftOf) + paidOf(beforeBal) - paidOf(afterBal);
      }
      await check("reversed after close", owed);
      // Not one alert, from any save of the whole year.
      const alerts = await db.select().from(feeAlerts).where(eq(feeAlerts.schoolId, w.schoolId));
      if (alerts.length) throw new Error(`BROKEN alerts: ${alerts.map((a) => `${a.foundBy}: ${a.message}`).join("; ")}\n${why()}`);
    }, 600_000);
  }
});
