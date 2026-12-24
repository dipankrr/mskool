import type { PortalFeeSummary } from "@repo/contracts";
import { db } from "@repo/db";
import { academicYears, feeHeads, feeInstallments, studentFeeAssignments, user } from "@repo/db/schema";
import {
  academicService,
  enrollmentService,
  feeDocumentsService,
  feesBillingService,
  feesCollectionService,
  feesCorrectionService,
  feesDashboardService,
  feesIntegrityService,
  feesService,
  organizationService,
  portalFeesService,
  REMINDERS,
  studentService,
  todayInIst,
} from "@repo/services";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * ONE SCHOOL TWICE: billed a month at a time, and with the whole session made up
 * front ("Create all remaining months"). Everything else is the same: plans,
 * students, payments, the days things happen. Making dues early may only change
 * what is listed as coming up. So on several days of every month, every screen
 * must say the same about now: what is owed, overdue, paid, who owes, the
 * notices, what a parent sees, the late fee at the counter.
 */
type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const as = <T>(value: unknown) => value as T;
const RUN = `mu-${randomUUID().slice(0, 8)}`;
const on = (date: string) => vi.setSystemTime(new Date(`${date}T04:30:00.000Z`));
const MODES = ["monthly", "upfront"] as const;
type Mode = (typeof MODES)[number];
interface School {
  scope: Scope;
  yearId: string;
  classes: string[];
  plans: string[];
  busId: string;
  kids: Record<string, { id: string; enrollmentId: string }>;
}
const schools = {} as Record<Mode, School>;
let adminId = "";
const both = async (fn: (s: School, mode: Mode) => Promise<unknown>) => {
  for (const mode of MODES) await fn(schools[mode], mode);
};
const MONTHS = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"];

async function admit(s: School, name: string, klass: number, date: string, isNewAdmission: boolean) {
  const row = await studentService.createStudent(
    s.scope,
    as({ admissionNumber: name, firstName: name, lastName: "Das", dateOfBirth: "2015-01-01", gender: "other", admissionDate: date }),
  );
  const e = await enrollmentService.createEnrollment(
    s.scope,
    as({ studentId: row.id, academicYearId: s.yearId, classId: s.classes[klass], enrollmentDate: date, isNewAdmission }),
  );
  s.kids[name] = { id: row.id, enrollmentId: e.id };
}
const duesOf = (s: School, name: string) =>
  db
    .select({
      id: feeInstallments.id,
      head: feeHeads.name,
      key: feeInstallments.periodKey,
      due: feeInstallments.dueDate,
      amount: feeInstallments.amount,
      concession: feeInstallments.concessionAmount,
      net: feeInstallments.netAmount,
      paid: feeInstallments.paidAmount,
      status: feeInstallments.paymentStatus,
    })
    .from(feeInstallments)
    .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
    .where(and(eq(feeInstallments.studentId, s.kids[name]!.id), eq(feeInstallments.academicYearId, s.yearId)))
    .orderBy(feeInstallments.dueDate, feeHeads.name, feeInstallments.periodKey);
const record = async (s: School, name: string) =>
  (await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.enrollmentId, s.kids[name]!.enrollmentId)))[0]!;
const live = (d: { status: string }) => d.status !== "cancelled";
const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** Pays what is owed up to the end of this month, late fee and all. */
async function pay(s: School, name: string, part = 1) {
  const until = monthEnd(todayInIst().slice(0, 7));
  const open = (await duesOf(s, name)).filter((d) => (d.status === "unpaid" || d.status === "partial") && d.due <= until);
  if (open.length === 0) return;
  await feesCollectionService.recordPayment(
    s.scope,
    as({
      studentId: s.kids[name]!.id,
      academicYearId: s.yearId,
      paymentDate: todayInIst(),
      paymentMode: "cash",
      allocations: open.map((d) => ({ installmentId: d.id, amount: ((Number(d.net) - Number(d.paid)) * part).toFixed(2) })),
    }),
    adminId,
  );
}
const sweep = (s: School) => feesBillingService.generateThrough(s.scope, { academicYearId: s.yearId });

/** Everything the screens say about now; ids and what is still to come left out. */
async function screens(s: School) {
  const month = todayInIst().slice(0, 7);
  const input = { organizationId: s.scope.organizationId, academicYearId: s.yearId };
  const names = new Map(Object.entries(s.kids).map(([name, kid]) => [kid.id, name]));
  const { laterThisSession: _later, ...overview } = (await feesDashboardService.overview([s.scope], input, true))!;
  const desk = (await feesDashboardService.desk([s.scope], input, true))!;
  const list = async (show: string) => {
    const out = (await feesDashboardService.list([s.scope], as({ ...input, show, sort: "name", page: 1, pageSize: 50, view: "list" }), true))!;
    return JSON.parse(
      JSON.stringify(out, (key, value) =>
        /Id$|^id$|^later|^session|Year$|^at$/.test(key) ? undefined : value,
      ),
    ) as unknown;
  };
  const people: Record<string, unknown> = {};
  for (const [name, kid] of Object.entries(s.kids)) {
    const sum = (await feesDashboardService.studentSummary([s.scope], { ...input, studentId: kid.id }, true))!;
    const portal = await portalFeesService.summary([kid.id], { studentId: kid.id, academicYearId: s.yearId });
    const { later: l1, notBilled: n1, concession: _c1, ...totals } = sum.totals;
    const { later: l2, concession: _c2, ...family } = as<PortalFeeSummary["totals"] & { notBilled?: string }>(portal.totals);
    delete family.notBilled;
    const until = monthEnd(month);
    const openNow = sum.dues.filter((d) => ["unpaid", "partial"].includes(d.paymentStatus) && d.dueDate <= until);
    const quote = openNow.length
      ? await feesCollectionService.quotePayment(
          s.scope,
          as({
            studentId: kid.id,
            academicYearId: s.yearId,
            paymentDate: todayInIst(),
            allocations: openNow.map((d) => ({ installmentId: d.id, amount: (Number(d.netAmount) - Number(d.paidAmount)).toFixed(2) })),
          }),
        )
      : null;
    people[name] = {
      totals,
      family,
      // Coming up is worded differently, but is the same money.
      ahead: Number(l1) + Number(n1),
      familyAhead: Number(l2),
      months: sum.months.map((m) => ({ month: m.month, money: Number(m.net) + Number(m.planned), paid: m.paid, state: m.state === "planned" ? "upcoming" : m.state })),
      familyMonths: portal.months.map((m) => ({ month: m.month, net: m.net, paid: m.paid, balance: m.balance, state: m.state })),
      payments: sum.payments.map((p) => [p.paymentDate, p.amount, p.lateFeeAmount, p.coverMonths]),
      late: quote ? JSON.parse(JSON.stringify(quote, (key, value) => (/Id$|^id$/.test(key) ? undefined : value))) : null,
    };
  }
  const dues = await db
    .select({ student: feeInstallments.studentId, key: feeInstallments.periodKey, due: feeInstallments.dueDate, net: feeInstallments.netAmount, status: feeInstallments.paymentStatus, head: feeHeads.name })
    .from(feeInstallments)
    .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
    .where(eq(feeInstallments.academicYearId, s.yearId));
  const papers = await Promise.all([
    feeDocumentsService.notices(s.scope, as({ academicYearId: s.yearId }), true).catch((e: Error) => e.message),
    feeDocumentsService.defaulters(s.scope, as({ academicYearId: s.yearId }), true).catch((e: Error) => e.message),
  ]);
  return {
    overview,
    desk: {
      byMonth: desk.byMonth.filter((m) => m.month <= month),
      byClass: desk.byClass.map(({ classId: _, billed: _b, ...row }) => row),
      lastMonth: desk.lastMonth,
      daily: desk.daily,
      previous: desk.previous,
    },
    owes: await list("owes"),
    paid: await list("paid"),
    all: await list("all"),
    notBilled: await list("not_billed"),
    people,
    dues: dues
      .filter((d) => d.status !== "cancelled" && d.due <= monthEnd(month))
      .map((d) => [names.get(d.student), d.head, d.key, d.due, d.net, d.status].join(" "))
      .sort(),
    papers: JSON.parse(
      JSON.stringify(papers, (key, value) => (/Id$|^id$|generatedAt|Url$|code|number/i.test(key) ? undefined : value)).replaceAll(`${RUN}-monthly`, "S").replaceAll(`${RUN}-upfront`, "S"),
    ) as unknown,
  };
}
/** Who gets a fee reminder today, by name. */
async function reminded(s: School) {
  const names = new Map(Object.entries(s.kids).map(([name, kid]) => [kid.id, name]));
  const out: string[] = [];
  for (const rem of REMINDERS.filter((r) => r.name.startsWith("fees."))) {
    for (const e of await rem.run(todayInIst())) {
      if (e.schoolId === s.scope.schoolId) out.push(`${rem.name} ${names.get(e.studentId ?? "")} ${String((e.params as { dueDate?: string }).dueDate)}`);
    }
  }
  return out.sort();
}
async function remindersAgree(day: string) {
  on(day);
  const [monthly, upfront] = [await reminded(schools.monthly), await reminded(schools.upfront)];
  expect(upfront, `${day}: reminders`).toEqual(monthly);
  expect(monthly.some((line) => line.includes("Never")), `${day}: someone is reminded`).toBe(true);
}
async function same(when: string) {
  const [monthly, upfront] = [await screens(schools.monthly), await screens(schools.upfront)];
  for (const key of Object.keys(monthly) as (keyof typeof monthly)[]) {
    expect(upfront[key], `${when}: ${key}`).toEqual(monthly[key]);
  }
  for (const mode of MODES) {
    expect(await feesIntegrityService.check({ schoolId: schools[mode].scope.schoolId ?? "" }), `${when}: ${mode} rules`).toEqual([]);
  }
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on("2026-04-01");
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${RUN}`, name: "Office", email: `${RUN}@mu.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  adminId = admin!.id;
  for (const mode of MODES) {
    const name = `${RUN}-${mode}`;
    const org = await organizationService.createOrganization({ name, legalName: name, slug: name });
    const school = await organizationService.createSchool(org.id, { name, legalName: name, code: "MUS", board: "cbse" });
    const scope = as<Scope>({ organizationId: org.id, schoolId: school.id, classId: null, sectionId: null });
    const [year] = await db
      .insert(academicYears)
      .values({ organizationId: org.id, schoolId: school.id, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", status: "upcoming" })
      .returning();
    await academicService.setCurrentAcademicYear(scope, year!.id);
    const classIds = [];
    for (const n of [5, 6]) classIds.push((await academicService.createClass(scope, { name: `Class ${n}`, numericOrder: n })).id);
    const heads: Record<string, string> = {};
    for (const [head, category] of [["Tuition", "regular"], ["Exam", "regular"], ["Annual", "regular"], ["Admission", "regular"], ["Bus", "optional"]] as const) {
      const [row] = await db.insert(feeHeads).values({ organizationId: org.id, schoolId: school.id, name: head, category }).returning();
      heads[head] = row!.id;
    }
    await feesBillingService.setSessionSettings(scope, year!.id, { dueDay: 10 });
    const plans = [];
    for (const [i, tuition] of ["1000.00", "1300.00"].entries()) {
      const plan = await feesService.createFeeStructure(scope, { academicYearId: year!.id, classId: classIds[i]!, name: `Plan ${i + 5}` }, adminId);
      const line = (feeHeadId: string, frequency: string, amount: string, whoPays?: string) =>
        feesService.createFeeStructureLine(scope, plan.id, as({ feeHeadId, frequency, amount, ...(whoPays ? { whoPays } : {}) }));
      await line(heads.Tuition!, "monthly", tuition);
      await line(heads.Exam!, "quarterly", "450.00");
      await line(heads.Annual!, "once", "2000.00");
      await line(heads.Admission!, "once", "3000.00", "new_students");
      plans.push(plan.id);
    }
    await feesService.createLateFeeRule(scope, as({ gracePeriodDays: 5, calculationType: "flat", value: "50.00", applyPer: "month", effectiveFrom: "2026-04-01" }), adminId);
    const s: School = { scope, yearId: year!.id, classes: classIds, plans, busId: heads.Bus!, kids: {} };
    schools[mode] = s;
    for (const kid of ["Pays", "Part", "Never", "Leaves", "Moves", "Rests"]) await admit(s, kid, 0, "2026-04-01", false);
    for (const plan of plans) await feesBillingService.startBilling(scope, plan, adminId);
  }
  // The only difference between the two.
  const run = await feesBillingService.startDuesRun(schools.upfront.scope, { academicYearId: schools.upfront.yearId, upTo: "rest" }, adminId, { wait: true });
  expect(run.through).toBe("2027-03-31");
}, 300_000);
afterAll(() => {
  vi.useRealTimers();
});

describe("billed monthly, and all dues up front", () => {
  it("makes this month's dues for one, the whole session's for the other", async () => {
    const count = async (s: School) => (await duesOf(s, "Pays")).filter((d) => d.head === "Tuition").length;
    expect([await count(schools.monthly), await count(schools.upfront)]).toEqual([1, 12]);
    await same("first day");
    const made = async (s: School) => (await feesDashboardService.setupDesk(s.scope, s.yearId)).months.filter((m) => m.made).map((m) => m.month);
    expect(await made(schools.monthly)).toEqual(["2026-04"]);
    expect(await made(schools.upfront)).toEqual(MONTHS);
    // One family paying ahead isn't the school billing those months.
    await both(async (s) => feesBillingService.generateInstallments(s.scope, (await record(s, "Part")).id, db, { through: "all" }));
    expect(await made(schools.monthly)).toEqual(["2026-04"]);
    const desk = await feesDashboardService.desk([schools.monthly.scope], as({ academicYearId: schools.monthly.yearId }), true);
    expect(desk!.byMonth.filter((m) => m.made).map((m) => m.month)).toEqual(["2026-04"]);
  }, 120_000);

  it("says the same about now all year, whatever happens to a student", async () => {
    const events: Record<string, () => Promise<unknown>> = {
      "2026-05": () =>
        both(async (s) =>
          feesService.createConcession(
            s.scope,
            (await record(s, "Never")).id,
            as({ concessionType: "need_based", calculationType: "flat", value: "1000.00", validFrom: "2026-04-01" }),
            adminId,
          ),
        ),
      "2026-07": () => both((s) => admit(s, "Joins", 0, todayInIst(), true)),
      "2026-08": () =>
        both((s) =>
          feesService.createSubscription(s.scope, as({ studentId: s.kids.Part!.id, academicYearId: s.yearId, feeHeadId: s.busId, serviceDetail: "Route 4", monthlyAmount: "400.00", annualAmount: "4800.00", subscribedFrom: todayInIst() }), adminId),
        ),
      "2026-09": () =>
        both(async (s) => {
          const target = { studentId: s.kids.Moves!.id, academicYearId: s.yearId, feeStructureId: s.plans[1]!, startsOn: "2026-10-01", skipHeads: [], classId: s.classes[1]! };
          const seen = await feesCorrectionService.previewMove(s.scope, as(target));
          return enrollmentService.moveEnrollment(s.scope, s.kids.Moves!.enrollmentId, as({ classId: s.classes[1]!, sectionId: null, feePlan: { feeStructureId: target.feeStructureId, startsOn: target.startsOn, skipHeads: [], expected: seen.dueAfter } }), adminId);
        }),
      "2026-10": () => both(async (s) => feesBillingService.setAssignmentStatus(s.scope, (await record(s, "Rests")).id, "suspended")),
      "2026-11": () => both((s) => enrollmentService.leaveEnrollment(s.scope, adminId, s.kids.Leaves!.enrollmentId, as({ to: "withdrawn", leftOn: todayInIst() }))),
      "2027-01": () => both(async (s) => feesBillingService.setAssignmentStatus(s.scope, (await record(s, "Rests")).id, "active")),
    };
    for (const month of MONTHS) {
      on(`${month}-01`);
      await both(sweep);
      on(`${month}-05`);
      await both((s) => pay(s, "Pays"));
      await remindersAgree(`${month}-07`);
      on(`${month}-12`);
      await events[month]?.();
      await both((s) => pay(s, "Part", 0.5));
      await same(`${month}-12`);
      await remindersAgree(`${month}-17`);
      on(`${month}-24`);
      await both((s) => pay(s, "Leaves"));
      await same(`${month}-24`);
    }
  }, 900_000);

  it("reminds a family of a due made too late for three days' notice", async () => {
    on("2027-03-28");
    await both((s) =>
      feesBillingService.createOneOffCharge(s.scope, as({ studentId: s.kids.Pays!.id, academicYearId: s.yearId, description: "Picnic", amount: "200.00", dueDate: todayInIst() })),
    );
    for (const mode of MODES) expect(await reminded(schools[mode])).toContain("fees.due_soon Pays 2027-03-28");
  });

  it("ends the year with the same dues, for the ones who joined or changed too", async () => {
    for (const name of Object.keys(schools.monthly.kids)) {
      const rows = async (s: School) => (await duesOf(s, name)).filter(live).map(({ id: _, ...d }) => ({ ...d, key: d.key.startsWith("one:") ? "one" : d.key }));
      expect(await rows(schools.upfront), name).toEqual(await rows(schools.monthly));
    }
  });
});
