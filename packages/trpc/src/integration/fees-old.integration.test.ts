import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesDashboardService,
  feesIntegrityService,
  feesOldService,
  feesService,
  feesSessionService,
  organizationService,
  portalFeesService,
  setupService,
  studentService,
  todayInIst,
} from "@repo/services";
import {
  emptyOldFeeRow,
  markPaid,
  oldFeeCells,
  oldFeeIssues,
  oldFeeTotals,
  type OldFeeReceipt,
  type OldFeeRow,
} from "@repo/contracts/old-fees";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feeOldRows,
  feePayments,
  openingBalances,
  studentEnrollments,
  studentFeeAssignments,
  studentPortalAccess,
  user,
} from "@repo/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Fees already paid (ADR-113): the class sheet filled before billing starts. What
 * the sheet shows must be exactly what is saved, saved once, or not at all.
 */
const RUN = `fo-${randomUUID().slice(0, 8)}`;
const TODAY = todayInIst();
type Scope = Parameters<typeof feesBillingService.generateThrough>[0];

/** First day of the month `n` months from this one. */
const monthStart = (n: number) => {
  const [y, m] = TODAY.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};
const plusDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const START = monthStart(-3);
const JOINED = plusDays(TODAY, -5) > START ? plusDays(TODAY, -5) : TODAY;
const paise = (s: string) => Math.round(Number(s) * 100);

let adminId = "";
let n = 0;

async function makeSchool(opts: { joined?: boolean; from?: boolean | null; starts?: number } = {}) {
  n += 1;
  const first = monthStart(opts.starts ?? -3);
  const last = plusDays(monthStart((opts.starts ?? -3) + 12), -1);
  const org = await organizationService.createOrganization({ name: `${RUN}-${n}`, legalName: `${RUN}-${n}`, slug: `${RUN}-${n}` });
  const school = await organizationService.createSchool(org.id, { name: "Old Fees", legalName: "Old Fees", code: `OF${n}`, board: "cbse" });
  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: "This session",
      startDate: first,
      endDate: last,
      originalEndDate: last,
      onMskoolFrom: opts.joined === false ? null : JOINED,
      isCurrent: true,
      status: "active",
    })
    .returning();
  const head = async (name: string) => (await db.insert(feeHeads).values({ organizationId: org.id, schoolId: school.id, name }).returning())[0]!.id;
  const heads = { tuition: await head("Tuition"), annual: await head("Annual"), admission: await head("Admission") };
  const yearId = year!.id;
  if (opts.from !== null) await feesOldService.setFrom(scope, { academicYearId: yearId, billFromStart: opts.from ?? true }, adminId);
  await feesService.createLateFeeRule(scope, { gracePeriodDays: 0, calculationType: "per_day", value: "10.00", effectiveFrom: START } as never, adminId);

  const s = {
    scope,
    schoolId: school.id,
    yearId,
    heads,
    async klass() {
      n += 1;
      const c = await academicService.createClass(scope, { name: `Class ${n}`, numericOrder: n });
      const plan = await feesService.createFeeStructure(scope, { academicYearId: yearId, classId: c.id, name: `Plan ${n}` }, adminId);
      await feesService.createFeeStructureLine(scope, plan.id, { feeHeadId: heads.tuition, frequency: "monthly", amount: "500.00" });
      await feesService.createFeeStructureLine(scope, plan.id, { feeHeadId: heads.annual, frequency: "once", amount: "2000.00" });
      await feesService.createFeeStructureLine(scope, plan.id, { feeHeadId: heads.admission, frequency: "once", amount: "1000.00", whoPays: "new_students" });
      return { classId: c.id, planId: plan.id, at: { academicYearId: yearId, classId: c.id } };
    },
    async kid(classId: string, name: string, o: { isNew?: boolean | null; admitted?: string } = {}) {
      n += 1;
      const row = await studentService.createStudent(scope, {
        admissionNumber: `${RUN}-${n}`,
        firstName: name,
        lastName: "K",
        dateOfBirth: "2014-01-01",
        gender: "other",
        ...(o.admitted ? { admissionDate: o.admitted } : {}),
      } as never);
      await enrollmentService.createEnrollment(scope, {
        studentId: row.id,
        academicYearId: yearId,
        classId,
        enrollmentDate: first,
        ...(o.isNew === null ? {} : { isNewAdmission: o.isNew ?? false }),
      } as never);
      return row.id;
    },
    tuition: (m: number) => `${heads.tuition}:${monthStart(m).slice(0, 7)}`,
    async sheet(classId: string) {
      const sheet = await feesOldService.sheet(scope, { academicYearId: yearId, classId }, true);
      return { ...sheet, of: (id: string) => sheet.students.find((x) => x.studentId === id)! };
    },
    async save(classId: string, rows: Record<string, OldFeeRow>, canLetOff = true) {
      const sheet = await s.sheet(classId);
      return feesOldService.save(
        scope,
        { academicYearId: yearId, classId, rows: Object.entries(rows).map(([studentId, row]) => ({ studentId, version: sheet.of(studentId).version, row })) },
        adminId,
        canLetOff,
      );
    },
    /** As the screen does: again until nobody is left. */
    async start(classId: string) {
      const failed: { studentId: string; reason: string }[] = [];
      let done = 0;
      for (let i = 0; i < 20; i += 1) {
        const out = await feesOldService.start(scope, { academicYearId: yearId, classId, skip: failed.map((f) => f.studentId) }, adminId);
        done += out.done;
        failed.push(...out.failed);
        if (out.left === 0) return { done, failed };
      }
      throw new Error("never finished");
    },
    duesOf: (studentId: string) => db.select().from(feeInstallments).where(eq(feeInstallments.studentId, studentId)).orderBy(feeInstallments.dueDate),
    paymentsOf: (studentId: string) => db.select().from(feePayments).where(eq(feePayments.studentId, studentId)).orderBy(feePayments.paymentDate),
    /** The next session current, this one over: then it can be closed. */
    async closeAfterNext() {
      await db.update(academicYears).set({ endDate: plusDays(TODAY, -2) }).where(eq(academicYears.id, yearId));
      await db
        .insert(academicYears)
        .values({ organizationId: org.id, schoolId: school.id, name: "Next session", startDate: plusDays(TODAY, -1), endDate: plusDays(TODAY, 300), originalEndDate: plusDays(TODAY, 300), isCurrent: true, status: "active" })
        .onConflictDoNothing();
      return feesSessionService.closeSession(scope, yearId, adminId, { leaveUnbilled: true });
    },
    breaks: () => feesIntegrityService.check({ schoolId: school.id }),
    /** Due now, by the student's own fee page. */
    async dueNow(studentId: string) {
      const summary = await feesDashboardService.studentSummary([scope], { organizationId: org.id, academicYearId: yearId, studentId }, true);
      const monthEnd = plusDays(monthStart(1), -1);
      return (
        summary!.dues.filter((d) => d.dueDate <= monthEnd && ["unpaid", "partial"].includes(d.paymentStatus)).reduce((a, d) => a + paise(d.netAmount) - paise(d.paidAmount), 0) +
        summary!.previousDues.filter((d) => ["unpaid", "partial"].includes(d.status)).reduce((a, d) => a + paise(d.amount) - paise(d.paidAmount), 0)
      );
    },
  };
  return s;
}
type School = Awaited<ReturnType<typeof makeSchool>>;

const receipt = (r: Partial<OldFeeReceipt> & { items: Record<string, number> }): OldFeeReceipt => ({
  id: randomUUID().slice(0, 8),
  date: plusDays(START, 3),
  mode: "cash",
  ...r,
});
const row = (r: Partial<OldFeeRow>): OldFeeRow => ({ ...emptyOldFeeRow(), ...r });

beforeAll(async () => {
  const [admin] = await db
    .insert(user)
    .values({ id: `admin-${RUN}`, name: "Admin", email: `${RUN}@fees-old.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  adminId = admin!.id;
}, 300_000);

describe("the class sheet, before billing", () => {
  let s: School;
  beforeAll(async () => {
    s = await makeSchool({ from: null });
  }, 300_000);

  it("asks from when, and shows the months of the answer", async () => {
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Asha");
    const months = async () => (await s.sheet(c.classId)).of(kid).facts.dues.filter((d) => d.month && !d.ahead).length;
    expect((await feesOldService.board(s.scope, s.yearId)).billFromStart).toBeNull();
    await expect(feesOldService.start(s.scope, { ...c.at, skip: [] }, adminId)).rejects.toThrow(/from when/);
    await feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: false }, adminId);
    const fromJoining = await months();
    await feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: true }, adminId);
    expect(await months()).toBe(4);
    expect(fromJoining).toBeLessThan(4);
    // A fee ticked as "already collected" is on the sheet all the same: that is where it is ticked now.
    await feesBillingService.setSessionSettings(s.scope, s.yearId, { takenBeforeMskool: [s.heads.annual] });
    expect((await s.sheet(c.classId)).of(kid).facts.dues.some((d) => d.headId === s.heads.annual)).toBe(true);
  });

  it("filling it bills nobody and shows no money anywhere", async () => {
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Bina");
    await s.save(c.classId, { [kid]: row({ receipts: [receipt({ items: { [s.tuition(-3)]: 50000 } })] }) });
    expect(await s.duesOf(kid)).toHaveLength(0);
    expect(await s.paymentsOf(kid)).toHaveLength(0);
    const board = (await feesOldService.board(s.scope, s.yearId)).classes.find((x) => x.classId === c.classId)!;
    expect(board).toMatchObject({ state: "filling", students: 1, looked: 1, received: 50000, waiting: 1, billed: 0 });
  });

  it("two people on one student: the second is shown the first one's row", async () => {
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Chitra");
    const mine = row({ nothingPaid: true });
    const theirs = row({ oldDue: 70000 });
    const send = (r: OldFeeRow) => feesOldService.save(s.scope, { ...c.at, rows: [{ studentId: kid, version: 0, row: r }] }, adminId, true);
    expect((await send(theirs)).saved).toEqual([{ studentId: kid, version: 1 }]);
    const second = await send(mine);
    expect(second.saved).toEqual([]);
    expect(second.conflicts[0]).toMatchObject({ version: 1, row: { oldDue: 70000 }, by: "Admin" });
  });

  it("letting fees off needs the right to", async () => {
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Dipu");
    await expect(s.save(c.classId, { [kid]: row({ free: "rte" }) }, false)).rejects.toThrow(/can't let fees off/);
    await s.save(c.classId, { [kid]: row({ free: "rte" }) }, true);
    // Someone without the right can still save the rest of that row.
    await s.save(c.classId, { [kid]: row({ free: "rte", ok: ["x"] }) }, false);
  });

  it("asks who is new, and nothing is billed until it is answered", async () => {
    const c = await s.klass();
    const unsure = await s.kid(c.classId, "Esha", { isNew: null, admitted: plusDays(START, -4) });
    const known = await s.kid(c.classId, "Farid");
    const sheet = await s.sheet(c.classId);
    expect(sheet.of(unsure).facts.newUnknown).toBe(true);
    expect(sheet.of(known).facts.newUnknown).toBe(false);
    await expect(s.start(c.classId)).rejects.toThrow(/Esha K needs checking/);
    expect(await s.duesOf(known)).toHaveLength(0);
    await s.save(c.classId, { [unsure]: row({ isNew: true }) });
    await s.start(c.classId);
    expect((await s.duesOf(unsure)).some((d) => d.feeHeadId === s.heads.admission)).toBe(true);
    expect((await s.duesOf(known)).some((d) => d.feeHeadId === s.heads.admission)).toBe(false);
  });
});

describe("joined in the session's first month", () => {
  const TENTH = plusDays(START, 9);
  const LATER = plusDays(monthStart(-1), 9);
  const from = async (s: School) => (await feesOldService.board(s.scope, s.yearId)).billFromStart;
  const move = (s: School, onMskoolFrom: string | null) => academicService.updateAcademicYear(s.scope, s.yearId, { onMskoolFrom });

  it("isn't asked from when: the session's start, every month in full", async () => {
    const s = await makeSchool({ joined: false, from: null });
    await move(s, TENTH);
    expect(await from(s)).toBe(true);
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Asha");
    const sheet = await s.sheet(c.classId);
    const months = sheet.of(kid).facts.dues.filter((d) => d.month && !d.ahead);
    expect(months.map((d) => d.net)).toEqual([50_000, 50_000, 50_000, 50_000]);
    // January ticked, the rest left: what is due is the other three months and the annual fee, once.
    await s.save(c.classId, { [kid]: row({ receipts: [receipt({ items: { [s.tuition(-3)]: 50_000 } })], prices: { [s.tuition(-3)]: 50_000 } }) });
    expect((await s.start(c.classId)).failed).toEqual([]);
    expect(await s.dueNow(kid)).toBe(3 * 50_000 + 200_000);
    expect(await s.breaks()).toMatchObject([]);
    // Billed now: the first day stays put, and so does the choice.
    await expect(move(s, LATER)).rejects.toThrow(/can't change now/);
    expect(await from(s)).toBe(true);
  });

  it("is asked when the first day is in a later month, or moved to one", async () => {
    const s = await makeSchool({ joined: false, from: null });
    await move(s, LATER);
    expect(await from(s)).toBeNull();
    await move(s, TENTH);
    expect(await from(s)).toBe(true);
    await move(s, LATER);
    expect(await from(s)).toBeNull();
  });

  it("a school that already said from when keeps its answer when the day moves between later months", async () => {
    const s = await makeSchool({ joined: false, from: null });
    await move(s, LATER);
    await feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: false }, adminId);
    await move(s, plusDays(LATER, 1));
    expect(await from(s)).toBe(false);
  });

  it("holds from the first setup screen and for a session made with its first day", async () => {
    const s = await makeSchool({ joined: false, from: null });
    await setupService.saveAnswers(s.scope, adminId, { answers: { oldDues: "no" }, onMskoolFrom: TENTH });
    expect(await from(s)).toBe(true);
    await setupService.saveAnswers(s.scope, adminId, { answers: { oldDues: "no" }, onMskoolFrom: LATER });
    expect(await from(s)).toBeNull();

    const next = monthStart(12);
    const made = await academicService.createAcademicYear(s.scope, { name: "Next one", startDate: next, endDate: plusDays(monthStart(24), -1), onMskoolFrom: plusDays(next, 4) });
    expect((await feesOldService.board(s.scope, made.id)).billFromStart).toBe(true);
  });
});

describe("Start billing with old payments", () => {
  let s: School;
  let c: Awaited<ReturnType<School["klass"]>>;
  const kids: Record<string, string> = {};
  const rows: Record<string, OldFeeRow> = {};
  let before: Awaited<ReturnType<School["sheet"]>>;
  beforeAll(async () => {
    s = await makeSchool();
    c = await s.klass();
    for (const k of ["full", "once", "monthly", "old", "rte", "none", "cheque", "nodate", "ahead"]) kids[k] = await s.kid(c.classId, k);
    const T = s.tuition;
    const annual = `${s.heads.annual}:once`;
    const annualKey = (await s.sheet(c.classId)).of(kids.full!).facts.dues.find((d) => d.headId === s.heads.annual)!.key;
    void annual;
    rows.full = row({
      receipts: [
        receipt({ id: "a", number: "112", items: { [annualKey]: 200000, [T(-3)]: 50000 } }),
        receipt({ id: "b", date: plusDays(START, 40), mode: "upi", number: "230", items: { [T(-2)]: 50000, [T(-1)]: 50000 } }),
        receipt({ id: "c", date: TODAY, mode: "neft_rtgs", items: { [T(0)]: 50000 } }),
      ],
    });
    rows.once = row({ receipts: [receipt({ items: { [T(-3)]: 45000 } })], off: { [T(-3)]: "once" } });
    rows.monthly = row({ receipts: [receipt({ items: { [T(-3)]: 40000, [T(-2)]: 40000 } })], off: { [T(-3)]: "monthly" } });
    rows.old = row({
      oldDue: 100000,
      receipts: [receipt({ items: { old: 50000, [T(-3)]: 50000 }, other: { what: "Late fee", amount: 2500 } })],
    });
    rows.rte = row({ free: "rte" });
    rows.none = row({ nothingPaid: true });
    rows.cheque = row({ receipts: [receipt({ mode: "cheque", waiting: true, chequeNo: "004512", bank: "SBI", items: { [T(-3)]: 50000 } })] });
    rows.nodate = row({ receipts: [receipt({ date: null, items: { [T(-3)]: 50000 } })] });
    rows.ahead = row({ receipts: [receipt({ items: { [T(-3)]: 50000, [T(-2)]: 50000, [T(-1)]: 50000, [T(0)]: 50000, [T(1)]: 50000, [T(2)]: 20000 } })] });
    await s.save(c.classId, Object.fromEntries(Object.entries(rows).map(([k, r]) => [kids[k]!, r])));
    before = await s.sheet(c.classId);
    const out = await s.start(c.classId);
    expect(out).toEqual({ done: 9, failed: [] });
  }, 300_000);

  it("every student owes exactly what the sheet showed", async () => {
    for (const [k, r] of Object.entries(rows)) {
      expect([k, await s.dueNow(kids[k]!)]).toEqual([k, oldFeeTotals(before.of(kids[k]!).facts, r).due]);
      const got = (await s.paymentsOf(kids[k]!)).reduce((a, p) => a + paise(p.amount) + paise(p.lateFeeAmount), 0);
      expect([k, got]).toEqual([k, oldFeeTotals(before.of(kids[k]!).facts, r).received]);
    }
  });

  it("keeps the day, the way and the paper number, and never adds a late fee", async () => {
    const got = await s.paymentsOf(kids.full!);
    expect(got.map((p) => [p.paymentDate, p.paymentMode, p.paperReceiptNumber, p.amount, p.lateFeeAmount, p.paymentStatus])).toEqual([
      [plusDays(START, 3), "cash", "112", "2500.00", "0.00", "cleared"],
      [plusDays(START, 40), "upi", "230", "1000.00", "0.00", "cleared"],
      [TODAY, "neft_rtgs", null, "500.00", "0.00", "cleared"],
    ]);
    const [cheque] = await s.paymentsOf(kids.cheque!);
    expect(cheque).toMatchObject({ paymentStatus: "pending", transactionReference: "004512", bankName: "SBI" });
    const [nodate] = await s.paymentsOf(kids.nodate!);
    expect(nodate!.paymentDate).toBe(plusDays(JOINED, -1));
    expect(nodate!.remarks).toMatch(/day isn't known/);
  });

  it("pays less every month: the coming months come lower too", async () => {
    await feesBillingService.generateInstallments(s.scope, (await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, kids.monthly!)))[0]!.id, db, { through: "all" });
    const tuition = (await s.duesOf(kids.monthly!)).filter((d) => d.feeHeadId === s.heads.tuition);
    expect(tuition).toHaveLength(12);
    expect(new Set(tuition.map((d) => d.netAmount))).toEqual(new Set(["400.00"]));
  });

  it("makes the bills of months paid ahead now, and only those", async () => {
    const last = (await s.duesOf(kids.ahead!)).at(-1)!;
    expect(last).toMatchObject({ periodKey: monthStart(2).slice(0, 7), paidAmount: "200.00", paymentStatus: "partial" });
    expect((await s.duesOf(kids.none!)).at(-1)!.dueDate <= plusDays(monthStart(1), -1)).toBe(true);
  });

  it("pressing Start again saves nothing twice", async () => {
    const count = async () => (await db.select({ id: feePayments.id }).from(feePayments).where(eq(feePayments.schoolId, s.schoolId))).length;
    const was = await count();
    expect(await s.start(c.classId)).toEqual({ done: 0, failed: [] });
    expect(await count()).toBe(was);
  });

  it("an old tab can't put a saved row back", async () => {
    const stale = await feesOldService.save(s.scope, { ...c.at, rows: [{ studentId: kids.full!, version: before.of(kids.full!).version, row: rows.full! }] }, adminId, true);
    expect(stale.saved).toEqual([]);
    expect(stale.conflicts).toHaveLength(1);
  });

  it("families see no amount and no late fee is charged until Finished", async () => {
    const see = () => portalFeesService.summary([kids.none!], { studentId: kids.none! });
    expect(await see()).toMatchObject({ settling: true, dues: [], months: [], totals: { dueNow: "0.00", overdue: "0.00" } });
    const due = (await s.duesOf(kids.none!)).find((d) => d.feeHeadId === s.heads.tuition)!;
    // As if billing had started ten days ago.
    await db.update(feeInstallments).set({ dueDate: plusDays(TODAY, -10) }).where(eq(feeInstallments.id, due.id));
    const quote = await feesCollectionService.quotePayment(s.scope, {
      studentId: kids.none!,
      academicYearId: s.yearId,
      paymentDate: TODAY,
      allocations: [{ installmentId: due.id, amount: "500.00" }],
    });
    expect(quote.lateFeeAmount).toBe("0.00");
    await feesOldService.finish(s.scope, c.at, adminId);
    expect(await see()).toMatchObject({ settling: false, totals: { dueNow: "4000.00" } });
  });

  it("the books add up", async () => {
    expect(await s.breaks()).toEqual([]);
  });

  it("the board and the sheet count saved money, and not a cheque that bounced", async () => {
    const received = async () => {
      const board = (await feesOldService.board(s.scope, s.yearId)).classes.find((x) => x.classId === c.classId)!;
      const saved = Object.values(kids).flatMap((id) => sheet.of(id).saved);
      return { looked: board.looked, board: board.received, sheet: saved.reduce((n, p) => n + p.amount, 0) };
    };
    let sheet = await s.sheet(c.classId);
    const was = await received();
    const marked = Object.entries(rows).reduce((n, [k, r]) => n + oldFeeTotals(before.of(kids[k]!).facts, r).received, 0);
    expect(was).toEqual({ looked: 9, board: marked, sheet: marked });
    const [cheque] = await s.paymentsOf(kids.cheque!);
    await feesCollectionService.bouncePayment(s.scope, { paymentId: cheque!.id, reason: "No money in the account" } as never, adminId);
    sheet = await s.sheet(c.classId);
    expect(await received()).toEqual({ looked: 9, board: marked - 50000, sheet: marked - 50000 });
    expect(await s.breaks()).toEqual([]);
  });

  it("once anyone is billed, from when can't change", async () => {
    await expect(feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: false }, adminId)).rejects.toThrow(/can't change any more/);
  });

  it("opened again after Finished: a found receipt goes in, and a wrong one stops only that student", async () => {
    await expect(s.save(c.classId, { [kids.none!]: row({ nothingPaid: true }) })).rejects.toThrow(/Open it again/);
    await feesOldService.reopen(s.scope, c.at, adminId);
    const now = (await s.sheet(c.classId)).of(kids.none!);
    const key = now.facts.dues.find((d) => d.month)!.key;
    await s.save(c.classId, {
      [kids.none!]: row({ receipts: [receipt({ items: { [key]: 50000 } })] }),
      [kids.full!]: row({ receipts: [receipt({ items: { [key]: 50000 } })] }),
    });
    await expect(feesOldService.finish(s.scope, c.at, adminId)).rejects.toThrow(/2 students have payments/);
    const out = await s.start(c.classId);
    expect(out.done).toBe(1);
    expect(out.failed).toMatchObject([{ studentId: kids.full!, reason: expect.stringMatching(/More is marked/) }]);
    expect((await s.sheet(c.classId)).of(kids.full!).saveError).toMatch(/More is marked/);
    await s.save(c.classId, { [kids.full!]: emptyOldFeeRow() });
    await feesOldService.finish(s.scope, c.at, adminId);
    expect(await s.breaks()).toEqual([]);
  });
});

describe("billing started another way", () => {
  it("the plan's own Start billing button uses the sheet too, and holds the class", async () => {
    const s = await makeSchool();
    const c = await s.klass();
    const paid = await s.kid(c.classId, "Gita");
    await s.save(c.classId, { [paid]: row({ receipts: [receipt({ items: { [s.tuition(-3)]: 50000 } })] }) });
    await feesBillingService.startBilling(s.scope, c.planId, adminId);
    expect(await s.paymentsOf(paid)).toHaveLength(1);
    expect((await s.sheet(c.classId)).state).toBe("started");
    expect((await portalFeesService.summary([paid], { studentId: paid })).settling).toBe(true);
  });

  it("without a sheet nothing changes: no hold", async () => {
    const s = await makeSchool({ joined: false, from: null });
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Hari");
    await feesBillingService.startBilling(s.scope, c.planId, adminId);
    expect((await s.sheet(c.classId)).state).toBe("billing");
    expect((await portalFeesService.summary([kid], { studentId: kid })).settling).toBe(false);
  });

  it("two people press Start together: everything is saved once", async () => {
    const s = await makeSchool();
    const c = await s.klass();
    const kids = await Promise.all(["I", "J", "K", "L", "M", "N"].map((x) => s.kid(c.classId, x)));
    await s.save(c.classId, Object.fromEntries(kids.map((k) => [k, row({ oldDue: 10000, receipts: [receipt({ items: { [s.tuition(-3)]: 50000 } })] })])));
    const go = () => feesOldService.start(s.scope, { ...c.at, skip: [] }, adminId).catch((e: Error) => e);
    await Promise.all([go(), go(), go()]);
    await s.start(c.classId);
    const payments = await db.select().from(feePayments).where(inArray(feePayments.studentId, kids));
    expect(payments).toHaveLength(6);
    expect(await db.select().from(openingBalances).where(inArray(openingBalances.studentId, kids))).toHaveLength(6);
    expect(await s.breaks()).toEqual([]);
  });

  it("a student whose row can't be saved is left completely as before", async () => {
    const s = await makeSchool();
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Omar");
    await s.save(c.classId, { [kid]: row({ oldDue: 5000, receipts: [receipt({ items: { [s.tuition(-3)]: 50100 } })] }) });
    const out = await feesBillingService.startBilling(s.scope, c.planId, adminId);
    expect(out.refused).toMatchObject([{ studentId: kid, reason: expect.stringMatching(/More is marked/) }]);
    expect(await s.duesOf(kid)).toHaveLength(0);
    expect(await s.paymentsOf(kid)).toHaveLength(0);
    expect(await db.select().from(openingBalances).where(eq(openingBalances.studentId, kid))).toHaveLength(0);
    const [kept] = await db.select().from(feeOldRows).where(eq(feeOldRows.studentId, kid));
    expect(kept!.values).toMatchObject({ oldDue: 5000 });
  });
});

describe("broken on purpose", () => {
  const april = (s: School, extra: Partial<OldFeeRow> = {}) => row({ receipts: [receipt({ items: { [s.tuition(-3)]: 50000 } })], ...extra });
  const waitingRows = async (ids: string[]) =>
    (await db.select().from(feeOldRows).where(inArray(feeOldRows.studentId, ids))).filter((r) => (r.values as OldFeeRow).receipts.length > 0);

  it("typing while somebody presses Finished: the row is refused or the class stays open, never lost", async () => {
    const s = await makeSchool();
    for (let round = 0; round < 12; round += 1) {
      const c = await s.klass();
      const kids = [await s.kid(c.classId, "A"), await s.kid(c.classId, "B")];
      await s.save(c.classId, { [kids[0]!]: april(s) });
      await s.start(c.classId);
      const sheet = await s.sheet(c.classId);
      const late = new Promise((r) => setTimeout(r, round % 4)).then(() =>
        feesOldService.save(s.scope, { ...c.at, rows: kids.map((k) => ({ studentId: k, version: sheet.of(k).version, row: april(s, { oldDue: 700 }) })) }, adminId, true));
      await Promise.allSettled([late, feesOldService.finish(s.scope, c.at, adminId)]);
      const { state } = await s.sheet(c.classId);
      if (state === "finished") expect(await waitingRows(kids), `round ${round}`).toEqual([]);
    }
  }, 120_000);

  it("typing while somebody presses the plan's Start billing: never left out of a class that is billing", async () => {
    const s = await makeSchool();
    for (let round = 0; round < 12; round += 1) {
      const c = await s.klass();
      const kids = await Promise.all(["A", "B", "C"].map((x) => s.kid(c.classId, x)));
      const typing = new Promise((r) => setTimeout(r, round * 3)).then(() =>
        feesOldService.save(s.scope, { ...c.at, rows: kids.map((k) => ({ studentId: k, version: 0, row: april(s) })) }, adminId, true));
      await Promise.allSettled([typing, feesBillingService.startBilling(s.scope, c.planId, adminId)]);
      const { state } = await s.sheet(c.classId);
      if (state === "billing") expect(await waitingRows(kids), `round ${round}`).toEqual([]);
    }
  }, 120_000);

  it("the database connection cut while billing: each student in once, or not at all", async () => {
    const s = await makeSchool();
    const c = await s.klass();
    const kids = await Promise.all(Array.from({ length: 14 }, (_, i) => s.kid(c.classId, `Z${i}`)));
    await s.save(c.classId, Object.fromEntries(kids.map((k) => [k, april(s, { oldDue: 10000 })])));
    let cutting = true;
    let cuts = 0;
    const cutter = (async () => {
      while (cutting) {
        const hit = await db
          .execute(sql`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database()
            and pid <> pg_backend_pid() and xact_start is not null order by random() limit 1`)
          .catch(() => []);
        cuts += hit.length;
        await new Promise((r) => setTimeout(r, 40));
      }
    })();
    let left = 1;
    for (let i = 0; i < 80 && left > 0; i += 1) {
      if (i === 40) cutting = false;
      left = await feesOldService.start(s.scope, { ...c.at, skip: [] }, adminId).then((o) => o.left + o.failed.length, () => 1);
    }
    cutting = false;
    await cutter;
    for (let i = 0; i < 3; i += 1) await Promise.allSettled(Array.from({ length: 60 }, () => db.execute(sql`select pg_sleep(0.02)`)));
    expect(cuts).toBeGreaterThan(3);
    expect(left).toBe(0);
    for (const k of kids) {
      expect(await s.paymentsOf(k)).toHaveLength(1);
      expect(await db.select().from(openingBalances).where(eq(openingBalances.studentId, k))).toHaveLength(1);
    }
    expect(await s.breaks()).toEqual([]);
  }, 120_000);

  it("the next session is made current before the sheet is done: it can still be finished, and closing waits for it", async () => {
    const s = await makeSchool();
    const c = await s.klass();
    const kid = await s.kid(c.classId, "Late");
    await s.save(c.classId, { [kid]: april(s) });
    await s.start(c.classId);
    await s.save(c.classId, { [kid]: row({ receipts: [receipt({ items: { [s.tuition(-2)]: 50000 }, other: { what: "Book", amount: 3000 } })] }) });
    await db.update(academicYears).set({ status: "closing", isCurrent: false }).where(eq(academicYears.id, s.yearId));
    expect((await s.start(c.classId)).failed).toEqual([]);
    expect(await s.paymentsOf(kid)).toHaveLength(2);
    await expect(s.closeAfterNext()).rejects.toThrow(/still being added for/);
    await feesOldService.finish(s.scope, c.at, adminId);
    expect((await s.sheet(c.classId)).state).toBe("finished");
    expect(await s.breaks()).toEqual([]);
    await s.closeAfterNext();
    expect(await s.breaks()).toEqual([]);
  });
});

/** Random rows, as an office might really fill them. */
function rng(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

describe("random sheets", () => {
  const FROM = Number(process.env.OLD_FEES_SEED ?? 6);
  const RUNS = Number(process.env.OLD_FEES_RUNS ?? 2);
  const KIDS = Number(process.env.OLD_FEES_KIDS ?? 60);
  it.each(Array.from({ length: RUNS }, (_, i) => FROM + i))(`seed %i, ${KIDS} students: what the sheet says is what is saved`, async (SEED) => {
    const s = await makeSchool({ from: SEED % 2 === 0 ? false : true });
    const c = await s.klass();
    const r = rng(SEED);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
    const ids: string[] = [];
    for (let i = 0; i < KIDS; i += 1) ids.push(await s.kid(c.classId, `R${i}`, { isNew: r() < 0.3 ? true : false }));
    const sheet = await s.sheet(c.classId);
    const made: Record<string, OldFeeRow> = {};
    const dates = { today: sheet.today, earliest: sheet.earliest };
    for (const id of ids) {
      const facts = sheet.of(id).facts;
      let x = emptyOldFeeRow();
      if (r() < 0.08) x = { ...x, free: pick(["rte", "staff", "other"] as const) };
      else {
        const dues = facts.dues.filter((d) => d.only === null || (d.only === "new") === facts.isNew);
        const far = Math.floor(r() * (dues.length + 1));
        for (const [i, d] of dues.slice(0, far).entries()) {
          if (d.ahead && r() < 0.7) break;
          if (r() < 0.12) continue;
          const day = r() < 0.1 ? null : plusDays(START, Math.floor(r() * ((Date.parse(TODAY) - Date.parse(START)) / 86_400_000 + 1)));
          const mode = pick(["cash", "upi", "card", "neft_rtgs", "cheque"] as const);
          if (r() < 0.75) x = markPaid(facts, x, d.key, { date: day, mode }, `r${i}`);
          else {
            const part = 100 * (1 + Math.floor(r() * (d.net / 100 - 1)));
            x = { ...x, receipts: [...x.receipts, receipt({ id: `p${i}`, date: day, mode, items: { [d.key]: part } })] };
            if (r() < 0.25) x = { ...x, off: { ...x.off, [d.key]: "once" } };
            else if (r() < 0.25 && d.month) x = { ...x, off: { ...x.off, [d.key]: "monthly" } };
          }
        }
        // A cheque still at the bank, a paper late fee, last year's money.
        x = { ...x, receipts: x.receipts.map((p) => (p.mode === "cheque" && r() < 0.5 ? { ...p, waiting: true, chequeNo: "1", bank: "SBI" } : p)) };
        if (r() < 0.2 && x.receipts[0]) x.receipts[0] = { ...x.receipts[0], other: { what: "Late fee", amount: 100 * Math.ceil(r() * 50) } };
        if (r() < 0.3) x = { ...x, oldDue: 100 * Math.floor(r() * 3000) };
        if (r() < 0.15 && x.receipts[0]) x.receipts[0] = { ...x.receipts[0], items: { ...x.receipts[0].items, old: 100 * Math.ceil(r() * 500) } };
      }
      // Let-offs can shrink a month already marked in full: the sheet stops that, so does this.
      if (oldFeeIssues(facts, x, dates).some((i) => i.blocks)) x = { ...x, off: {} };
      expect(oldFeeIssues(facts, x, dates).filter((i) => i.blocks)).toEqual([]);
      made[id] = x;
    }
    await s.save(c.classId, made);
    expect((await s.start(c.classId)).failed).toEqual([]);

    const wrong: unknown[] = [];
    for (const id of ids) {
      const facts = sheet.of(id).facts;
      const want = oldFeeTotals(facts, made[id]!);
      const payments = await s.paymentsOf(id);
      const got = { due: await s.dueNow(id), received: payments.reduce((a, p) => a + paise(p.amount), 0), waiting: payments.filter((p) => p.paymentStatus === "pending").reduce((a, p) => a + paise(p.amount), 0) };
      const dues = await s.duesOf(id);
      if (got.due !== want.due || got.received !== want.received || got.waiting !== want.waiting) wrong.push({ id, want, got, row: made[id] });
      for (const cell of oldFeeCells(facts, made[id]!)) {
        const due = dues.find((d) => `${d.feeHeadId}:${d.periodKey}` === cell.due.key);
        if (!due) {
          if (cell.marked > 0 || !cell.due.ahead) wrong.push({ id, missing: cell });
          continue;
        }
        if (paise(due.netAmount) - paise(due.paidAmount) !== cell.left || paise(due.paidAmount) !== cell.marked) wrong.push({ id, cell, net: due.netAmount, paid: due.paidAmount });
      }
      if (payments.some((p) => paise(p.lateFeeAmount) !== 0)) wrong.push({ id, lateFee: true });
    }
    expect(wrong).toEqual([]);
    expect(await s.breaks()).toEqual([]);
    await feesOldService.finish(s.scope, c.at, adminId);
    expect(await s.breaks()).toEqual([]);
    const left = await db
      .select()
      .from(studentEnrollments)
      .innerJoin(feeOldRows, and(eq(feeOldRows.studentId, studentEnrollments.studentId)))
      .where(and(eq(studentEnrollments.classId, c.classId)));
    expect(left.filter((x) => (x.fee_old_rows.values as OldFeeRow).receipts.length > 0)).toEqual([]);
  }, 600_000);
});

describe("the setup list, as classes are brought in", () => {
  it("an empty class never holds a step open, and one class billing is enough to collect", async () => {
    const s = await makeSchool({ from: true });
    const a = await s.klass();
    const b = await s.klass();
    await s.klass(); // has a plan and nobody in it
    const kid = await s.kid(a.classId, "Asha");
    await s.kid(b.classId, "Bina");
    const at = async () => {
      const status = await setupService.getStatus(s.scope);
      const step = (key: string) => status.steps.find((x) => x.key === key)!;
      return { collecting: status.collecting, paid: step("before.oldPayments"), billing: step("fees.billing"), families: step("golive.families"), marks: step("before.termOneMarks") };
    };
    expect(await at()).toMatchObject({ collecting: false, paid: { module: "fees", fact: "Enter what families have paid, then start billing" }, families: { state: "todo" } });

    await s.start(a.classId);
    await feesOldService.finish(s.scope, { ...a.at }, adminId);
    expect(await at()).toMatchObject({ collecting: true, paid: { fact: "1 of 2 classes done" } });

    await s.start(b.classId);
    await feesOldService.finish(s.scope, { ...b.at }, adminId);
    expect(await at()).toMatchObject({ paid: { state: "done" }, billing: { state: "done", fact: "Every class with students is billing" } });

    await db.insert(studentPortalAccess).values({ userId: adminId, studentId: kid });
    expect((await at()).families).toMatchObject({ state: "done", fact: "1 student's family has signed in" });
  });
});

/**
 * "Has anyone paid?" answered No too soon, on the first class. The school is billed
 * from the day it joined, then finds the paper receipts.
 */
describe("billed from the day it joined, then the older fees are found", () => {
  const admitted = plusDays(monthStart(-1), 4);
  async function kids(s: School, classId: string) {
    return {
      plain: await s.kid(classId, "Plain"),
      paid: await s.kid(classId, "Paid"),
      newcomer: await s.kid(classId, "Newcomer", { isNew: null, admitted }),
      tenth: await s.kid(classId, "Tenth"),
    };
  }
  /** Bills the class, then a tenth off everything for one of them. */
  async function bill(s: School, planId: string, tenth: string) {
    await feesBillingService.startBilling(s.scope, planId, adminId);
    const [record] = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, tenth));
    await feesService.createConcession(
      s.scope,
      record!.id,
      { concessionType: "other", calculationType: "percentage", value: "10.00", validFrom: START } as Parameters<typeof feesService.createConcession>[2],
      adminId,
    );
  }
  const shape = async (s: School, id: string) =>
    (await s.duesOf(id)).map((d) => `${Object.entries(s.heads).find(([, h]) => h === d.feeHeadId)![0]} ${d.periodKey} ${d.netAmount}`).sort();

  it("the other classes can still say from when, and start from their sheet", async () => {
    const s = await makeSchool({ from: null });
    const a = await s.klass();
    const b = await s.klass();
    await s.kid(a.classId, "One");
    const two = await s.kid(b.classId, "Two");
    await feesBillingService.startBilling(s.scope, a.planId, adminId);
    await s.save(b.classId, { [two]: row({ nothingPaid: true }) });
    await expect(s.start(b.classId)).rejects.toThrow(/from when/);
    await feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: false }, adminId);
    expect(await s.start(b.classId)).toEqual({ done: 1, failed: [] });
    expect(await s.breaks()).toEqual([]);
  }, 120_000);

  it("going back to the start gives everyone the bills a school that began there has, and changes none already made", async () => {
    const right = await makeSchool({ from: true });
    const rc = await right.klass();
    const rk = await kids(right, rc.classId);
    await bill(right, rc.planId, rk.tenth);

    const s = await makeSchool({ from: null });
    const c = await s.klass();
    const k = await kids(s, c.classId);
    await bill(s, c.planId, k.tenth);
    const before = await s.duesOf(k.paid);
    const due = before.find((d) => d.periodKey === monthStart(0).slice(0, 7))!;
    await feesCollectionService.recordPayment(
      s.scope,
      { studentId: k.paid, academicYearId: s.yearId, paymentDate: TODAY, paymentMode: "cash", allocations: [{ installmentId: due.id, amount: "500.00" }] } as never,
      adminId,
    );
    const paidBefore = (await s.duesOf(k.paid)).filter((d) => before.some((b) => b.id === d.id));

    expect((await feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: true }, adminId)).students).toBe(4);
    for (const who of ["plain", "paid", "newcomer", "tenth"] as const) expect(await shape(s, k[who]), who).toEqual(await shape(right, rk[who]));
    const after = await s.duesOf(k.paid);
    for (const d of paidBefore) expect(after.find((x) => x.id === d.id)).toEqual(d);
    // Nobody is told an amount until the paper receipts are in.
    const board = await feesOldService.board(s.scope, s.yearId);
    expect(board.classes.find((x) => x.classId === c.classId)!.state).toBe("started");
    expect(await s.breaks()).toEqual([]);

    // The older month goes in as any other, and only what is left is due.
    const owed = await s.dueNow(k.paid);
    await s.save(c.classId, { [k.paid]: row({ receipts: [receipt({ items: { [s.tuition(-3)]: 50000, [s.tuition(-2)]: 50000 } })] }) });
    expect(await s.start(c.classId)).toEqual({ done: 1, failed: [] });
    expect(await s.dueNow(k.paid)).toBe(owed - 100000);
    await feesOldService.finish(s.scope, { academicYearId: s.yearId, classId: c.classId }, adminId);
    // Twice is once, and back again would take bills away.
    expect((await feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: true }, adminId)).students).toBe(0);
    await expect(feesOldService.setFrom(s.scope, { academicYearId: s.yearId, billFromStart: false }, adminId)).rejects.toThrow(/can't change any more/);
    expect(await s.breaks()).toEqual([]);
  }, 120_000);

  it("a student moved with payments not saved yet: the new class opens again until they are", async () => {
    const s = await makeSchool({ from: true });
    const a = await s.klass();
    const b = await s.klass();
    const mover = await s.kid(a.classId, "Mover");
    await s.kid(b.classId, "Settled");
    await feesBillingService.startBilling(s.scope, a.planId, adminId);
    await feesBillingService.startBilling(s.scope, b.planId, adminId);
    const stateOf = async (id: string) => (await feesOldService.board(s.scope, s.yearId)).classes.find((x) => x.classId === id)!.state;
    expect(await stateOf(b.classId)).toBe("billing");
    await feesOldService.reopen(s.scope, a.at, adminId);
    await s.save(a.classId, { [mover]: row({ receipts: [receipt({ items: { [s.tuition(-3)]: 50000 } })] }) });
    const [e] = await db.select().from(studentEnrollments).where(eq(studentEnrollments.studentId, mover));
    await enrollmentService.moveEnrollment(
      s.scope,
      e!.id,
      { classId: b.classId, sectionId: null, feePlan: { feeStructureId: b.planId, startsOn: null, skipHeads: [] } },
      adminId,
    );
    expect(await stateOf(b.classId)).toBe("started");
    const owed = await s.dueNow(mover);
    expect(await s.start(b.classId)).toEqual({ done: 1, failed: [] });
    expect(await s.dueNow(mover)).toBe(owed - 50000);
    expect(await s.breaks()).toEqual([]);
  }, 120_000);
});

describe("set up before the session starts", () => {
  it("takes what was paid early, and asks for nothing else until the session's first month", async () => {
    const s = await makeSchool({ joined: false, from: true, starts: 1 });
    const c = await s.klass();
    const early = await s.kid(c.classId, "Early");
    const later = await s.kid(c.classId, "Later");
    const facts = (await s.sheet(c.classId)).of(early).facts;
    expect(facts.dues.every((d) => d.ahead)).toBe(true);
    await s.save(c.classId, { [early]: row({ receipts: [receipt({ date: null, items: { [s.tuition(1)]: 50000 } })] }) });
    expect(await s.start(c.classId)).toEqual({ done: 2, failed: [] });

    // Only the fee that was paid is made: the annual fee, due the same day, isn't owed yet.
    expect((await s.duesOf(early)).map((d) => [d.feeHeadId, d.netAmount, d.paidAmount])).toEqual([[s.heads.tuition, "500.00", "500.00"]]);
    expect(await s.duesOf(later)).toEqual([]);
    // Nobody said which day, so it isn't in today's cash.
    expect((await s.paymentsOf(early))[0]!.paymentDate < TODAY).toBe(true);

    await feesBillingService.generateThrough(s.scope, { academicYearId: s.yearId, through: plusDays(monthStart(2), -1) });
    const owed = async (id: string) => (await s.duesOf(id)).reduce((sum, d) => sum + paise(d.netAmount) - paise(d.paidAmount), 0);
    expect(await owed(early)).toBe(200000);
    expect(await owed(later)).toBe(250000);
    expect(await s.breaks()).toEqual([]);
  }, 120_000);
});

describe("a service on the sheet", () => {
  it("is named by its fee, however long its route is", async () => {
    const s = await makeSchool({ from: true });
    const c = await s.klass();
    const rider = await s.kid(c.classId, "Rider");
    const plain = await s.kid(c.classId, "Plain");
    const [bus] = await db.insert(feeHeads).values({ organizationId: s.scope.organizationId, schoolId: s.schoolId, name: "Bus", category: "optional" }).returning();
    const ride = (studentId: string, serviceDetail: string | null) =>
      feesService.createSubscription(
        s.scope,
        { studentId, academicYearId: s.yearId, feeHeadId: bus!.id, serviceDetail, monthlyAmount: "300.00", annualAmount: "3600.00", subscribedFrom: START } as never,
        adminId,
      );
    await ride(rider, "Route 3 ".repeat(30).trim());
    await ride(plain, null);
    const key = `${bus!.id}:${monthStart(-3).slice(0, 7)}`;
    await s.save(c.classId, { [rider]: row({ receipts: [receipt({ items: { [key]: 30000 } })] }) });
    expect(await s.start(c.classId)).toEqual({ done: 2, failed: [] });
    const named = async (id: string) => (await s.duesOf(id)).filter((d) => d.feeHeadId === bus!.id).map((d) => d.description);
    expect((await named(rider))[0]).toMatch(/^Bus, Route 3 /);
    expect((await named(plain))[0]).toBe(`Bus — ${monthStart(-3).slice(0, 7)}`);
    expect(await s.breaks()).toEqual([]);
  }, 120_000);
});
