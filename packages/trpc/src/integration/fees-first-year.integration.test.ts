import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft, type TemplateDraft } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import { academicYears, classes, feeHeads, feeInstallments, feeStructureLines, feeStructures, openingBalances, sections, studentEnrollments, studentFeeAssignments, user } from "@repo/db/schema";
import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCheckService,
  feesCollectionService,
  feesCorrectionService,
  feesIntegrityService,
  feesService,
  feesSessionService,
  organizationService,
  setupFeesService,
  setupTemplateService,
  studentDraftService,
  todayInIst,
} from "@repo/services";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A SCHOOL'S FIRST YEAR ON MSKOOL, through the doors a school really uses: the
 * set-up template with its fee plans, students typed in as a list, a start in
 * August with the annual fee already taken, the mistakes of the first weeks put
 * right, a bounced cheque, an admission, a leaver, a concession, a year paid
 * ahead, the close, and the next session billed. Every amount expected here is
 * worked out by hand.
 */
type Scope = Parameters<typeof feesBillingService.generateThrough>[0];
const RUN = `fy-${randomUUID().slice(0, 8)}`;
const w = {} as { scope: Scope; yearId: string; nextId: string; adminId: string };
const as = <T>(value: unknown) => value as T;
const on = (date: string) => vi.setSystemTime(new Date(`${date}T04:30:00.000Z`));
const kids: Record<string, { id: string; enrollmentId: string }> = {};

const monthEnd = () => {
  const [y, m] = todayInIst().split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const nightly = async (yearId = w.yearId) => {
  const out = await feesBillingService.generateThrough(w.scope, as({ academicYearId: yearId, through: monthEnd() }));
  expect(out.failed).toEqual([]);
};
const classId = async (order: number) =>
  (await db.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, w.scope.schoolId ?? ""), eq(classes.numericOrder, order))))[0]!.id;
const sectionId = async (cls: string, name = "A", yearId = w.yearId) =>
  (await db.select({ id: sections.id }).from(sections).where(and(eq(sections.classId, cls), eq(sections.name, name), eq(sections.academicYearId, yearId))))[0]!.id;
const planOf = async (cls: string, yearId = w.yearId) =>
  (await db.select({ id: feeStructures.id }).from(feeStructures).where(and(eq(feeStructures.classId, cls), eq(feeStructures.academicYearId, yearId))))[0]!.id;
const dues = (who: string, yearId = w.yearId) =>
  db
    .select({ id: feeInstallments.id, head: feeHeads.name, key: feeInstallments.periodKey, net: feeInstallments.netAmount, paid: feeInstallments.paidAmount, status: feeInstallments.paymentStatus })
    .from(feeInstallments)
    .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
    .where(and(eq(feeInstallments.studentId, kids[who]!.id), eq(feeInstallments.academicYearId, yearId)))
    .orderBy(feeInstallments.dueDate, feeInstallments.periodKey);
const open = async (who: string, yearId = w.yearId) => (await dues(who, yearId)).filter((d) => d.status === "unpaid" || d.status === "partial");
const owes = async (who: string, yearId = w.yearId) => {
  const carried = await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, kids[who]!.id), eq(openingBalances.academicYearId, yearId)));
  return (
    (await open(who, yearId)).reduce((n, d) => n + Number(d.net) - Number(d.paid), 0) +
    carried.filter((b) => b.status === "unpaid" || b.status === "partial").reduce((n, b) => n + Number(b.amount) - Number(b.paidAmount), 0)
  );
};
const pay = async (who: string, mode: string, extra: Record<string, unknown> = {}, yearId = w.yearId) =>
  feesCollectionService.recordPayment(
    w.scope,
    as({
      studentId: kids[who]!.id,
      academicYearId: yearId,
      paymentDate: todayInIst(),
      paymentMode: mode,
      ...(mode === "cheque" ? { transactionReference: "000123", bankName: "SBI", chequeDate: todayInIst() } : {}),
      ...(mode === "upi" ? { transactionReference: `UPI${todayInIst()}` } : {}),
      allocations: (await open(who, yearId)).map((d) => ({ installmentId: d.id, amount: (Number(d.net) - Number(d.paid)).toFixed(2) })),
      ...extra,
    }),
    w.adminId,
  );
const correct = async (planId: string) => {
  const o = await feesCorrectionService.oldPrices(w.scope, planId);
  const periods = o.fees.flatMap((f) => f.periods.map((p) => ({ feeHeadId: f.feeHeadId, ...p })));
  await feesCorrectionService.correctPrices(
    w.scope,
    planId,
    { periods: periods.map(({ feeHeadId, periodKey }) => ({ feeHeadId, periodKey })), expected: { dues: periods.reduce((n, p) => n + p.dues, 0), after: periods.reduce((n, p) => n + Number(p.after), 0).toFixed(2) } },
    w.adminId,
  );
  return o;
};
const clean = async () => expect(await feesIntegrityService.check({ schoolId: w.scope.schoolId ?? "" })).toEqual([]);
/** Types children into a section's list and saves it, as the office does. */
const admit = async (cls: string, names: string[], values: Record<string, string>) => {
  const sec = await sectionId(cls);
  const target = { academicYearId: w.yearId, classId: cls, sectionId: sec };
  await studentDraftService.apply(w.scope, w.adminId, as({
    ...target,
    upserts: names.map((name, i) => ({
      id: randomUUID(), sectionId: sec, position: i, page: 1, line: i + 1, unsure: [],
      values: { name: `${name} Roy`, dateOfBirth: `2018-05-0${i + 1}`, gender: "F", guardianName: `${name} Parent`, relation: "Mother", phone: `98300${String(Object.keys(kids).length + i).padStart(5, "0")}`, ...values },
    })),
  }));
  const out = await studentDraftService.save(w.scope, w.adminId, as(target));
  expect(out.failed).toEqual([]);
  expect(out.saved).toHaveLength(names.length);
  for (const [i, s] of out.saved.entries()) {
    const [e] = await db.select({ id: studentEnrollments.id }).from(studentEnrollments).where(eq(studentEnrollments.studentId, s.studentId));
    kids[names[i]!] = { id: s.studentId, enrollmentId: e!.id };
  }
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on("2026-07-28");
  const org = await organizationService.createOrganization({ name: RUN, legalName: RUN, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "FYR", board: "cbse" });
  w.scope = as({ organizationId: org.id, schoolId: school.id, classId: null, sectionId: null });
  const [year] = await db
    .insert(academicYears)
    .values({ organizationId: org.id, schoolId: school.id, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active", onMskoolFrom: "2026-08-01" })
    .returning();
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${RUN}`, name: "Office", email: `${RUN}@first.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  w.yearId = year!.id;
  w.adminId = admin!.id;
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
});

describe("a school's first year on mskool", () => {
  it("sets up classes and fee plans from the template", async () => {
    const draft: TemplateDraft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 2 }, { startDate: "2026-04-01", endDate: "2027-03-31" });
    draft.fees = {
      ...draft.fees,
      on: true,
      dueDay: 10,
      lateFee: null,
      plans: [1000, 1500].map((tuition, i) => ({
        className: draft.classes[i]!.name,
        name: `${draft.classes[i]!.name} fees`,
        sections: [],
        lines: [
          { type: "Tuition Fee", frequency: "monthly", whoPays: "everyone", amount: tuition, periods: null },
          { type: "Annual Fee", frequency: "once", whoPays: "everyone", amount: 3000, periods: null },
        ],
      })),
      types: [
        { name: "Tuition Fee", kind: "regular" },
        { name: "Annual Fee", kind: "regular" },
      ],
    } as unknown as TemplateDraft["fees"];
    await setupTemplateService.applyTemplate(w.scope, w.adminId, draft);
    expect(await setupFeesService.applyFees(w.scope, w.adminId, draft)).toMatchObject({ plans: 2, skipped: [] });
    const [annual] = await db.select().from(feeHeads).where(and(eq(feeHeads.schoolId, w.scope.schoolId ?? ""), eq(feeHeads.name, "Annual Fee")));
    await feesBillingService.setSessionSettings(w.scope, w.yearId, as({ takenBeforeMskool: [annual!.id] }));
  }, 60_000);

  it("types the students in, adds last year's dues and starts billing in August", async () => {
    const old = { isNewAdmission: "No", admissionDate: "01-04-2024" };
    await admit(await classId(1), ["Asha", "Bina", "Chitra"], old);
    await admit(await classId(2), ["Dev"], old);
    await feesBillingService.createOpeningBalance(w.scope, as({ studentId: kids.Asha!.id, academicYearId: w.yearId, amount: "2500.00", description: "From 2025-26" }), w.adminId);
    on("2026-08-01");
    expect((await feesCheckService.list(w.scope, w.yearId)).groups.find((g) => g.kind === "not_started")?.count).toBe(2);
    for (const order of [1, 2]) await feesBillingService.startBilling(w.scope, await planOf(await classId(order)), w.adminId);
    // Only August, and no annual fee: the school took it in April.
    expect((await dues("Asha")).map((d) => [d.head, d.key, d.net])).toEqual([["Tuition Fee", "2026-08", "1000.00"]]);
    expect(await Promise.all(["Asha", "Bina", "Chitra", "Dev"].map((k) => owes(k)))).toEqual([3500, 1000, 1000, 1500]);
    await clean();
  }, 60_000);

  it("puts the first weeks' mistakes right: a wrong price and a child in the wrong class", async () => {
    on("2026-08-05");
    const [prev] = await db.select().from(openingBalances).where(eq(openingBalances.studentId, kids.Asha!.id));
    await pay("Asha", "upi", { openingBalanceAllocations: [{ openingBalanceId: prev!.id, amount: "500.00" }] });
    const cheque = await pay("Bina", "cheque");
    kids.cheque = { id: cheque.id, enrollmentId: "" };

    on("2026-08-20");
    const plan1 = await planOf(await classId(1));
    const [line] = await db
      .select({ id: feeStructureLines.id })
      .from(feeStructureLines)
      .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
      .where(and(eq(feeStructureLines.feeStructureId, plan1), eq(feeHeads.name, "Tuition Fee")));
    await feesService.updateFeeStructureLine(w.scope, line!.id, as({ amount: "1200.00" }));
    const o = await correct(plan1);
    expect(o.left.map((l) => [l.name, l.why])).toEqual([["Asha Roy", "paid"], ["Bina Roy", "paid"]]);
    expect(await owes("Chitra")).toBe(1200);

    on("2026-08-25");
    const two = await classId(2);
    const plan2 = await planOf(two);
    const p = await feesCorrectionService.previewMove(w.scope, { studentId: kids.Chitra!.id, academicYearId: w.yearId, feeStructureId: plan2, classId: two });
    await enrollmentService.moveEnrollment(
      w.scope,
      kids.Chitra!.enrollmentId,
      { classId: two, sectionId: await sectionId(two), feePlan: { feeStructureId: plan2, startsOn: p.startsOn, skipHeads: [], expected: p.dueAfter } },
      w.adminId,
    );
    expect(await owes("Chitra")).toBe(1500);
    await clean();
  }, 60_000);

  it("autumn: a cheque bounces, a child joins, one leaves", async () => {
    on("2026-09-01");
    await nightly();
    on("2026-09-03");
    await feesCollectionService.bouncePayment(w.scope, { paymentId: kids.cheque!.id, reason: "Bounced" }, w.adminId);
    // August comes back at the price it was billed at, and can now be corrected.
    expect(await owes("Bina")).toBe(1000 + 1200);
    await correct(await planOf(await classId(1)));
    expect(await owes("Bina")).toBe(2400);

    on("2026-09-15");
    await admit(await classId(1), ["Esha"], { isNewAdmission: "Yes", admissionDate: "15-09-2026", dateOfBirth: "09-09-2018" });
    expect((await dues("Esha")).map((d) => [d.head, d.key, d.net]).sort()).toEqual([["Annual Fee", "once", "3000.00"], ["Tuition Fee", "2026-09", "1200.00"]]);

    on("2026-10-01");
    await nightly();
    on("2026-10-10");
    await enrollmentService.leaveEnrollment(w.scope, w.adminId, kids.Dev!.enrollmentId, { to: "transferred_out", leftOn: "2026-10-10" });
    on("2026-11-01");
    await nightly();
    expect(await owes("Dev")).toBe(4500);
    await clean();
  }, 60_000);

  it("winter: a concession from December, and one family pays the year ahead", async () => {
    on("2026-12-01");
    await nightly();
    const [record] = await db.select({ id: studentFeeAssignments.id }).from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, kids.Chitra!.id));
    await feesService.createConcession(w.scope, record!.id, as({ concessionType: "sibling_discount", calculationType: "percentage", value: "50.00", validFrom: "2026-12-01" }), w.adminId);
    const [asha] = await db.select({ id: studentFeeAssignments.id }).from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, kids.Asha!.id));
    await feesBillingService.generateInstallments(w.scope, asha!.id, db, { through: "all" });
    await pay("Asha", "cash");
    expect(await owes("Asha")).toBe(2000); // what is left of last year's
    for (const day of ["2027-01-01", "2027-02-01", "2027-03-01"]) {
      on(day);
      await nightly();
    }
    expect(await Promise.all(["Asha", "Bina", "Chitra", "Dev", "Esha"].map((k) => owes(k)))).toEqual([
      2000,
      8 * 1200, // August to March
      4 * 1500 + 4 * 750,
      3 * 1500, // left in October
      3000 + 7 * 1200, // September to March, and the annual fee
    ]);
    // Only what is really wrong is on the list: nothing, in a school set up right.
    expect((await feesCheckService.list(w.scope, w.yearId)).groups).toEqual([]);
    await clean();
  }, 60_000);

  it("closes the year: every rupee owed moves once, and the next session bills on top of it", async () => {
    on("2027-04-02");
    const [next] = await db
      .insert(academicYears)
      .values({ organizationId: w.scope.organizationId, schoolId: w.scope.schoolId ?? "", name: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31", originalEndDate: "2028-03-31", isCurrent: false, status: "upcoming" })
      .returning();
    w.nextId = next!.id;
    await academicService.setCurrentAcademicYear(w.scope, w.nextId);
    await feesSessionService.closeSession(w.scope, w.yearId, w.adminId);
    const all = ["Asha", "Bina", "Chitra", "Dev", "Esha"];
    expect(await Promise.all(all.map((k) => owes(k, w.nextId)))).toEqual([2000, 9600, 9000, 4500, 11400]);
    await clean();

    // Everyone still here goes up a class, by hand: nothing does it for the school yet.
    const two = await classId(2);
    const sec = await academicService.createSection(w.scope, as({ academicYearId: w.nextId, classId: two, name: "A" }));
    const plan = await feesService.createFeeStructure(w.scope, as({ academicYearId: w.nextId, classId: two, name: "Class 2 fees" }), w.adminId);
    const headsBy = new Map((await db.select().from(feeHeads).where(eq(feeHeads.schoolId, w.scope.schoolId ?? ""))).map((h) => [h.name, h.id]));
    await feesService.createFeeStructureLine(w.scope, plan.id, as({ feeHeadId: headsBy.get("Tuition Fee"), frequency: "monthly", amount: "1600.00" }));
    await feesService.createFeeStructureLine(w.scope, plan.id, as({ feeHeadId: headsBy.get("Annual Fee"), frequency: "once", amount: "3200.00" }));
    for (const k of ["Asha", "Bina", "Esha"]) {
      await enrollmentService.createEnrollment(w.scope, as({ studentId: kids[k]!.id, academicYearId: w.nextId, classId: two, sectionId: sec.id, enrollmentDate: "2027-04-01", isNewAdmission: false }));
    }
    await feesBillingService.startBilling(w.scope, plan.id, w.adminId);
    // April and this year's annual fee, with last year's dues beside them.
    expect(await Promise.all(["Asha", "Bina", "Esha", "Dev"].map((k) => owes(k, w.nextId)))).toEqual([2000 + 4800, 9600 + 4800, 11400 + 4800, 4500]);

    const [carried] = await db.select().from(openingBalances).where(and(eq(openingBalances.studentId, kids.Bina!.id), eq(openingBalances.academicYearId, w.nextId)));
    await pay("Bina", "cash", { openingBalanceAllocations: [{ openingBalanceId: carried!.id, amount: "9600.00" }] }, w.nextId);
    expect(await owes("Bina", w.nextId)).toBe(0);
    on("2027-05-01");
    await nightly(w.nextId);
    expect(await owes("Bina", w.nextId)).toBe(1600);
    // The child nobody moved up isn't billed at all, and Fees check says so.
    expect((await dues("Chitra", w.nextId)).length).toBe(0);
    const noClass = (await feesCheckService.list(w.scope, w.nextId)).groups.find((g) => g.kind === "no_class");
    expect(noClass?.items.map((i) => i.studentId)).toEqual([kids.Chitra!.id]);
    await clean();
  }, 60_000);
});
