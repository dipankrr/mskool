import { randomUUID } from "node:crypto";
import { db } from "@repo/db";
import { academicYears, feeInstallments, feeHeads, feeStructureLines, studentFeeAssignments, user } from "@repo/db/schema";
import {
  academicService,
  enrollmentService,
  feesBillingService,
  feesCollectionService,
  feesCorrectionService,
  feesDashboardService,
  feesIntegrityService,
  feesService,
  feesWarningService,
  organizationService,
  studentService,
  todayInIst,
} from "@repo/services";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Putting fees right after billing (docs/design/fee-corrections.md): dues made
 * at an old price, and a student on the wrong plan. Every test ends with the
 * daily money rules clean.
 */
type Scope = Parameters<typeof feesService.createFeeStructure>[0];
const RUN = `fx-${randomUUID().slice(0, 8)}`;
const w = {} as { scope: Scope; orgId: string; schoolId: string; yearId: string; adminId: string; tuitionId: string };
const as = <T>(value: unknown) => value as T;
const on = (date: string) => vi.setSystemTime(new Date(`${date}T00:30:00.000Z`));

let n = 0;
const klass = async (name: string) => {
  n += 1;
  return (await academicService.createClass(w.scope, { name, numericOrder: n })).id;
};
const section = async (classId: string, name: string) =>
  (await academicService.createSection(w.scope, as({ academicYearId: w.yearId, classId, name }))).id;
const head = async (name: string) => {
  const [row] = await db
    .insert(feeHeads)
    .values({ organizationId: w.orgId, schoolId: w.schoolId, name: `${name} ${(n += 1)}`, category: "regular" })
    .returning();
  if (!row) throw new Error("head");
  return row.id;
};
type Line = { feeHeadId?: string; frequency?: string; amount?: string; periodKeys?: string[]; whoPays?: string };
const plan = async (classId: string, name: string, lines: Line[] = [{}], more: { sectionIds?: string[]; start?: boolean } = {}) => {
  const row = await feesService.createFeeStructure(w.scope, as({ academicYearId: w.yearId, classId, name }), w.adminId);
  if (more.sectionIds) await feesService.setStructureSections(w.scope, row.id, more.sectionIds);
  for (const l of lines) {
    await feesService.createFeeStructureLine(w.scope, row.id, as({ feeHeadId: w.tuitionId, frequency: "monthly", amount: "1000.00", ...l }));
  }
  if (more.start !== false) await feesBillingService.startBilling(w.scope, row.id, w.adminId);
  return row.id;
};
const child = async (firstName: string) => {
  n += 1;
  return studentService.createStudent(
    w.scope,
    as({ admissionNumber: `${RUN}-${n}`, firstName, lastName: "Fix", dateOfBirth: "2014-01-01", gender: "other" }),
  );
};
const enrol = async (firstName: string, classId: string, sectionId: string | null = null, enrollmentDate = "2026-04-01") => {
  const student = await child(firstName);
  const enrollment = await enrollmentService.createEnrollment(
    w.scope,
    as({ studentId: student.id, academicYearId: w.yearId, classId, sectionId, enrollmentDate, isNewAdmission: false }),
  );
  return { id: student.id, enrollmentId: enrollment.id };
};
const bill = async (k: { enrollmentId: string }) =>
  (await feesBillingService.billEnrollment(w.scope, { enrollmentId: k.enrollmentId }, w.adminId)).assignment.id;
const recordOf = async (studentId: string) => {
  const [row] = await db.select({ id: studentFeeAssignments.id }).from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, studentId));
  if (!row) throw new Error("not billed");
  return row.id;
};

const dues = async (studentId: string) =>
  db.select().from(feeInstallments).where(eq(feeInstallments.studentId, studentId)).orderBy(feeInstallments.dueDate, feeInstallments.id);
/** "tuition 2026-04 1000/0 unpaid": what each due charges, what came off, and where it stands. */
const show = async (studentId: string, all = false) =>
  (await dues(studentId))
    .filter((d) => all || d.paymentStatus !== "cancelled")
    .map((d) => `${d.periodKey} ${Number(d.netAmount)}/${Number(d.paidAmount)} ${d.paymentStatus}${d.cancelReason ? `:${d.cancelReason}` : ""}`);
const due = async (studentId: string, key: string, feeHeadId = w.tuitionId) => {
  const d = (await dues(studentId)).find((x) => x.periodKey === key && x.feeHeadId === feeHeadId);
  if (!d) throw new Error(`no ${key}`);
  return d;
};
const pay = async (studentId: string, key: string, amount: string, more: Record<string, unknown> = {}, feeHeadId = w.tuitionId) =>
  feesCollectionService.recordPayment(
    w.scope,
    as({
      studentId, academicYearId: w.yearId, paymentDate: todayInIst(), paymentMode: "cash",
      allocations: [{ installmentId: (await due(studentId, key, feeHeadId)).id, amount }], ...more,
    }),
    w.adminId,
  );
const lineOf = async (planId: string, feeHeadId = w.tuitionId) => {
  const [l] = await db.select().from(feeStructureLines).where(and(eq(feeStructureLines.feeStructureId, planId), eq(feeStructureLines.feeHeadId, feeHeadId)));
  if (!l) throw new Error("line");
  return l.id;
};
const price = async (planId: string, amount: string, feeHeadId = w.tuitionId) => feesService.updateFeeStructureLine(w.scope, await lineOf(planId, feeHeadId), as({ amount }));
const old = (planId: string) => feesCorrectionService.oldPrices(w.scope, planId);
const expected = (o: Awaited<ReturnType<typeof old>>) => ({
  periods: o.fees.flatMap((f) => f.periods.map((p) => ({ feeHeadId: f.feeHeadId, periodKey: p.periodKey }))),
  expected: {
    dues: o.fees.flatMap((f) => f.periods).reduce((n, p) => n + p.dues, 0),
    after: o.fees.flatMap((f) => f.periods).reduce((n, p) => n + Number(p.after), 0).toFixed(2),
  },
});
const correct = async (planId: string) => feesCorrectionService.correctPrices(w.scope, planId, expected(await old(planId)), w.adminId);
const preview = (studentId: string, feeStructureId: string, more: { startsOn?: string | null; skipHeads?: string[]; classId?: string; later?: boolean } = {}) =>
  feesCorrectionService.previewMove(w.scope, { studentId, academicYearId: w.yearId, feeStructureId, ...more });
const move = (studentId: string, feeStructureId: string, startsOn: string | null, more: { skipHeads?: string[]; expected?: string } = {}) =>
  feesCorrectionService.movePlan(w.scope, { studentId, academicYearId: w.yearId, feeStructureId, startsOn, skipHeads: [], ...more }, w.adminId);
const endOfMonth = () => new Date(Date.UTC(Number(todayInIst().slice(0, 4)), Number(todayInIst().slice(5, 7)), 0)).toISOString().slice(0, 10);
const nightly = () => feesBillingService.generateThrough(w.scope, { academicYearId: w.yearId, through: endOfMonth() } as never);
const clean = async (...ids: string[]) =>
  expect(await feesIntegrityService.check({ schoolId: w.schoolId, studentIds: ids })).toEqual([]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on("2026-04-01");
  const org = await organizationService.createOrganization({ name: RUN, legalName: RUN, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "FCX", board: "cbse" });
  w.orgId = org.id;
  w.schoolId = school.id;
  w.scope = as({ organizationId: org.id, schoolId: school.id, classId: null, sectionId: null });
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id, schoolId: school.id, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31",
      originalEndDate: "2027-03-31", isCurrent: true, status: "active",
    })
    .returning();
  const [admin] = await db
    .insert(user)
    .values({ id: `u-${RUN}`, name: "A", email: `${RUN}@check.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  if (!year || !admin) throw new Error("setup");
  w.yearId = year.id;
  w.adminId = admin.id;
  w.tuitionId = await head("Tuition");
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
});

describe("correcting dues made at an old price", () => {
  it("unpaid and part-paid dues take the new price; paid ones are listed, not changed", async () => {
    on("2026-06-01");
    const c = await klass("P1");
    const p = await plan(c, "P1");
    const [a, b, e] = [await enrol("Un", c), await enrol("Part", c), await enrol("Full", c)];
    for (const k of [a, b, e]) await bill(k);
    await pay(b.id, "2026-04", "600.00");
    await pay(b.id, "2026-05", "900.00");
    await pay(e.id, "2026-04", "1000.00");
    expect((await old(p)).fees).toEqual([]);

    await price(p, "800.00");
    const o = await old(p);
    // Apr: Un and Part; May: Un and Full (Part paid more than ₹800); June: all three.
    expect(o.fees[0]?.periods.map((x) => [x.periodKey, x.dues, x.before, x.after])).toEqual([
      ["2026-04", 2, "2000.00", "1600.00"],
      ["2026-05", 2, "2000.00", "1600.00"],
      ["2026-06", 3, "3000.00", "2400.00"],
    ]);
    expect(o.left.map((l) => [l.name, l.why]).sort()).toEqual([["Full Fix", "paid"], ["Part Fix", "paid_more"]]);

    expect(await correct(p)).toEqual({ corrected: 7 });
    expect(await show(a.id)).toEqual(["2026-04 800/0 unpaid", "2026-05 800/0 unpaid", "2026-06 800/0 unpaid"]);
    expect(await show(b.id)).toEqual(["2026-04 800/600 partial", "2026-05 1000/900 partial", "2026-06 800/0 unpaid"]);
    expect(await show(e.id)).toEqual(["2026-04 1000/1000 paid", "2026-05 800/0 unpaid", "2026-06 800/0 unpaid"]);
    expect((await due(a.id, "2026-04")).priceHistory).toMatchObject([{ from: "1000.00", to: "800.00", by: w.adminId }]);
    expect((await old(p)).fees).toEqual([]);
    await clean(a.id, b.id, e.id);
  });

  it("a due paid exactly the new price becomes paid; raising works too", async () => {
    on("2026-04-01");
    const c = await klass("P2");
    const p = await plan(c, "P2");
    const k = await enrol("Exact", c);
    await bill(k);
    await pay(k.id, "2026-04", "700.00");
    await price(p, "700.00");
    await correct(p);
    expect(await show(k.id)).toEqual(["2026-04 700/700 paid"]);
    const j = await enrol("Up", c);
    await bill(j);
    await price(p, "1500.00");
    await correct(p);
    expect(await show(j.id)).toEqual(["2026-04 1500/0 unpaid"]);
    await clean(k.id, j.id);
  });

  it("a percentage concession is worked out again; a flat one keeps its share, never above the price", async () => {
    on("2026-04-01");
    const c = await klass("P3");
    const p = await plan(c, "P3");
    const [a, b] = [await enrol("Pct", c), await enrol("Flat", c)];
    const [ra, rb] = [await bill(a), await bill(b)];
    const give = (id: string, calculationType: string, value: string) =>
      feesService.createConcession(w.scope, id, as({ concessionType: "other", calculationType, value, validFrom: "2026-04-01" }), w.adminId);
    await give(ra, "percentage", "50.00");
    await give(rb, "flat", "3600.00"); // ₹300 a month
    expect(await show(b.id)).toEqual(["2026-04 700/0 unpaid"]);
    await price(p, "200.00");
    await correct(p);
    expect(await show(a.id)).toEqual(["2026-04 100/0 unpaid"]);
    expect(await show(b.id)).toEqual(["2026-04 0/0 unpaid"]);
    await price(p, "2000.00");
    await correct(p);
    expect(await show(a.id)).toEqual(["2026-04 1000/0 unpaid"]);
    expect(await show(b.id)).toEqual(["2026-04 1700/0 unpaid"]);
    await clean(a.id, b.id);
  });

  it("a joiner's part month stays a part month; one month's own price is followed", async () => {
    on("2026-04-01");
    const c = await klass("P4");
    const p = await plan(c, "P4");
    on("2026-06-16");
    const k = await enrol("Join", c, null, "2026-06-16");
    await feesBillingService.assignFeeStructure(w.scope, as({ enrollmentId: k.enrollmentId, joiningMonthFullCharge: false }), w.adminId);
    await feesBillingService.generateInstallments(w.scope, await recordOf(k.id));
    expect(await show(k.id)).toEqual(["2026-06 500/0 unpaid"]);
    await price(p, "1200.00");
    await correct(p);
    expect(await show(k.id)).toEqual(["2026-06 600/0 unpaid"]);
    await clean(k.id);
  });

  it("only the chosen months change; a counter discount, a waiver and a cancelled due are left", async () => {
    on("2026-06-01");
    const c = await klass("P5");
    const p = await plan(c, "P5");
    const [a, b] = [await enrol("Some", c), await enrol("Disc", c)];
    await bill(a);
    await bill(b);
    await pay(b.id, "2026-04", "500.00", {
      discounts: [{ installmentId: (await due(b.id, "2026-04")).id, amount: "100.00" }], discountReason: "Counter",
    });
    await feesBillingService.cancelDue(w.scope, (await due(b.id, "2026-05")).id);
    await price(p, "900.00");
    const o = await old(p);
    expect(o.left.map((l) => l.why)).toEqual(["discount"]);
    const june = o.fees[0]?.periods.find((x) => x.periodKey === "2026-06");
    await feesCorrectionService.correctPrices(
      w.scope, p,
      { periods: [{ feeHeadId: w.tuitionId, periodKey: "2026-06" }], expected: { dues: june?.dues ?? 0, after: june?.after ?? "" } },
      w.adminId,
    );
    expect(await show(a.id)).toEqual(["2026-04 1000/0 unpaid", "2026-05 1000/0 unpaid", "2026-06 900/0 unpaid"]);
    await clean(a.id, b.id);
  });

  it("a list that changed since it was shown is refused; pressing again after a lost reply changes nothing", async () => {
    on("2026-04-01");
    const c = await klass("P6");
    const p = await plan(c, "P6");
    const k = await enrol("Stale", c);
    await bill(k);
    await price(p, "900.00");
    const seen = expected(await old(p));
    await price(p, "800.00");
    await expect(feesCorrectionService.correctPrices(w.scope, p, seen, w.adminId)).rejects.toThrow(/changed since you looked/);
    const now = expected(await old(p));
    await feesCorrectionService.correctPrices(w.scope, p, now, w.adminId);
    await expect(feesCorrectionService.correctPrices(w.scope, p, now, w.adminId)).rejects.toThrow(/changed since you looked/);
    expect((await due(k.id, "2026-04")).priceHistory).toHaveLength(1);
  });

  it("a payment at the same moment never ends above the price; two people pressing change it once", async () => {
    on("2026-04-01");
    const c = await klass("P7");
    const p = await plan(c, "P7");
    const kids = await Promise.all(Array.from({ length: 8 }, (_, i) => i).map(async (i) => enrol(`Race${i}`, c)));
    for (const k of kids) await bill(k);
    await price(p, "600.00");
    const seen = expected(await old(p));
    const out = await Promise.allSettled([
      ...kids.map((k) => pay(k.id, "2026-04", "1000.00")),
      feesCorrectionService.correctPrices(w.scope, p, seen, w.adminId),
      feesCorrectionService.correctPrices(w.scope, p, seen, w.adminId),
    ]);
    for (const o of out) if (o.status === "rejected") expect(String(o.reason)).not.toMatch(/deadlock|violates|constraint/i);
    for (const k of kids) expect((await due(k.id, "2026-04")).priceHistory.length).toBeLessThanOrEqual(1);
    await clean(...kids.map((k) => k.id));
  });
});

describe("moving a student to another plan", () => {
  const two = async (name: string, a: Line[], b: Line[], start = true) => {
    const c = await klass(name);
    const [s1, s2] = [await section(c, "A"), await section(c, "B")];
    const p1 = await plan(c, `${name} A`, a, { sectionIds: [s1] });
    const p2 = await plan(c, `${name} B`, b, { sectionIds: [s2], start });
    return { c, s1, s2, p1, p2 };
  };

  it("from next month: unpaid months take the new price, paid ones stay, months before stay", async () => {
    on("2026-07-05");
    const t = await two("M1", [{}], [{ amount: "2000.00" }]);
    const k = await enrol("Mover", t.c, t.s1);
    await bill(k);
    await pay(k.id, "2026-05", "1000.00");
    const p = await preview(k.id, t.p2, { later: true });
    expect(p.startsOn).toBe("2026-08-01");
    expect(await show(k.id)).toHaveLength(4); // the preview changed nothing
    expect((await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, k.id)))[0]?.planMoves).toEqual([]);

    const done = await move(k.id, t.p2, "2026-06-01", {});
    expect(done.changes.map((x) => [x.kind, x.was, x.now])).toEqual([["price", "1000.00", "2000.00"], ["price", "1000.00", "2000.00"]]);
    expect(await show(k.id)).toEqual(["2026-04 1000/0 unpaid", "2026-05 1000/1000 paid", "2026-06 2000/0 unpaid", "2026-07 2000/0 unpaid"]);
    on("2026-08-01");
    await nightly();
    expect((await show(k.id)).at(-1)).toBe("2026-08 2000/0 unpaid");
    // 2 x 1000 + 10 x 2000
    expect(done.sessionAfter).toBe("22000.00");
    await expect(move(k.id, t.p2, "2026-06-01")).rejects.toThrow(/already on/);
    await clean(k.id);
  });

  const undo = async (studentId: string, key: string, amount = "2000.00") => {
    const p = await pay(studentId, key, amount);
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "undo" }, w.adminId);
  };

  it("a payment made and undone after the move leaves the price alone, whatever the plan costs by then", async () => {
    on("2026-07-05");
    const t = await two("MU1", [{}], [{ amount: "2000.00" }]);
    const k = await enrol("SameDay", t.c, t.s1);
    await bill(k);
    await move(k.id, t.p2, null);
    await price(t.p2, "2500.00");
    await undo(k.id, "2026-04"); // on the day of the move
    expect((await show(k.id))[0]).toBe("2026-04 2000/0 unpaid");
    await clean(k.id);
  });

  it("a month paid at the move takes the new price once, when that payment is undone, and keeps it", async () => {
    on("2026-07-05");
    const t = await two("MU2", [{}], [{ amount: "2000.00" }]);
    const k = await enrol("Bounced", t.c, t.s1);
    await bill(k);
    const p = await pay(k.id, "2026-04", "1000.00");
    await move(k.id, t.p2, null);
    expect((await show(k.id))[0]).toBe("2026-04 1000/1000 paid");
    on("2026-07-20");
    await feesCollectionService.reversePayment(w.scope, { paymentId: p.id, reason: "undo" }, w.adminId);
    expect((await show(k.id))[0]).toBe("2026-04 2000/0 unpaid");
    await price(t.p2, "2500.00");
    await undo(k.id, "2026-04");
    expect((await show(k.id))[0]).toBe("2026-04 2000/0 unpaid");
    await clean(k.id);
  });

  it("paid and undone before the move, at a price both plans share: undoing a later payment doesn't change it", async () => {
    on("2026-07-05");
    const t = await two("MU3", [{ amount: "2000.00" }], [{ amount: "2000.00" }]);
    const k = await enrol("Before", t.c, t.s1);
    await bill(k);
    await undo(k.id, "2026-04");
    await move(k.id, t.p2, null);
    await price(t.p2, "2500.00");
    on("2026-08-20");
    await undo(k.id, "2026-04");
    expect((await show(k.id))[0]).toBe("2026-04 2000/0 unpaid");
    await clean(k.id);
  });

  it("a fee the new plan doesn't have stops; one it adds starts; moving back brings the first one back once", async () => {
    on("2026-07-01");
    const lab = await head("Lab");
    const gym = await head("Gym");
    const t = await two("M2", [{}, { feeHeadId: lab, amount: "100.00" }], [{}, { feeHeadId: gym, amount: "50.00" }]);
    const k = await enrol("Back", t.c, t.s1);
    await bill(k);
    await move(k.id, t.p2, "2026-06-01");
    const of = async (h: string) => (await dues(k.id)).filter((d) => d.feeHeadId === h).map((d) => `${d.periodKey} ${d.paymentStatus}${d.cancelReason ? `:${d.cancelReason}` : ""}`);
    expect(await of(lab)).toEqual(["2026-04 unpaid", "2026-05 unpaid", "2026-06 cancelled:moved", "2026-07 cancelled:moved"]);
    expect(await of(gym)).toEqual(["2026-06 unpaid", "2026-07 unpaid"]);
    await move(k.id, t.p1, "2026-06-01");
    expect(await of(lab)).toEqual(["2026-04 unpaid", "2026-05 unpaid", "2026-06 unpaid", "2026-07 unpaid"]);
    expect(await of(gym)).toEqual(["2026-06 cancelled:moved", "2026-07 cancelled:moved"]);
    const [r] = await db.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.studentId, k.id));
    expect(r?.plans).toEqual([]);
    expect(r?.planMoves).toHaveLength(2);
    await clean(k.id);
  });

  it("a quarter is never cut: only days both plans begin on are offered, and a paid quarter isn't charged again", async () => {
    on("2026-07-05");
    const t = await two("M3", [{ frequency: "quarterly", amount: "3000.00" }], [{ amount: "1200.00" }]);
    const k = await enrol("Quarter", t.c, t.s1);
    await bill(k);
    expect((await preview(k.id, t.p2)).starts.map((s) => s.startsOn)).toEqual([null, "2026-07-01", "2026-10-01", "2027-01-01"]);
    await pay(k.id, "q:2026-07", "3000.00");
    expect((await preview(k.id, t.p2)).starts.map((s) => s.startsOn)).toEqual([null, "2026-10-01", "2027-01-01"].slice(1));
    await expect(move(k.id, t.p2, "2026-07-01")).rejects.toThrow(/can't start on that day/);
    await move(k.id, t.p2, "2026-10-01");
    on("2026-11-01");
    await nightly();
    expect(await show(k.id)).toEqual(["q:2026-04 3000/0 unpaid", "q:2026-07 3000/3000 paid", "2026-10 1200/0 unpaid", "2026-11 1200/0 unpaid"]);
    await clean(k.id);
  });

  it("the annual fee isn't charged twice; a new one-time fee can be left out", async () => {
    on("2026-07-05");
    const annual = await head("Annual");
    const kit = await head("Kit");
    const t = await two(
      "M4",
      [{}, { feeHeadId: annual, frequency: "once", amount: "5000.00" }],
      [{}, { feeHeadId: annual, frequency: "once", amount: "7000.00" }, { feeHeadId: kit, frequency: "once", amount: "900.00" }],
    );
    const [k, j] = [await enrol("Once", t.c, t.s1), await enrol("Skip", t.c, t.s1)];
    await bill(k);
    await bill(j);
    const p = await preview(k.id, t.p2, { startsOn: "2026-08-01" });
    expect(p.oneTime.map((o) => [o.feeHeadId, o.amount, o.skipped])).toEqual([[kit, "900.00", false]]);
    await move(k.id, t.p2, "2026-08-01");
    await move(j.id, t.p2, "2026-08-01", { skipHeads: [kit] });
    const once = async (id: string) => (await dues(id)).filter((d) => d.periodKey === "once" && d.paymentStatus !== "cancelled").map((d) => Number(d.netAmount));
    expect((await once(k.id)).sort()).toEqual([5000, 900].sort());
    expect(await once(j.id)).toEqual([5000]);
    await nightly();
    expect(await once(j.id)).toEqual([5000]);
    // The whole session instead: the annual fee is the new plan's.
    const m = await enrol("Whole", t.c, t.s1);
    await bill(m);
    await move(m.id, t.p2, null);
    expect((await once(m.id)).sort()).toEqual([7000, 900].sort());
    await clean(k.id, j.id, m.id);
  });

  it("a wrong class is corrected with its fees in one save, from the first month", async () => {
    on("2026-06-01");
    const [c7, c8] = [await klass("Seven"), await klass("Eight")];
    await plan(c7, "Seven");
    const p8 = await plan(c8, "Eight", [{ amount: "1500.00" }]);
    const k = await enrol("Wrong", c7);
    await bill(k);
    await pay(k.id, "2026-04", "1000.00");
    await expect(enrollmentService.moveEnrollment(w.scope, k.enrollmentId, { classId: c8, sectionId: null }, w.adminId)).rejects.toThrow(/already on this class's fees/);
    const choices = await feesCorrectionService.planChoices(w.scope, { studentId: k.id, academicYearId: w.yearId, classId: c8, sectionId: null });
    expect(choices.suggestedId).toBe(p8);
    const p = await preview(k.id, p8, { classId: c8 });
    expect(p.startsOn).toBeNull();
    expect(p.changes.map((x) => x.kind)).toEqual(["kept", "price", "price"]);
    const feePlan = { feeStructureId: p8, startsOn: null, skipHeads: [], expected: p.dueAfter };
    await expect(
      enrollmentService.moveEnrollment(w.scope, k.enrollmentId, { classId: c8, sectionId: null, feePlan: { ...feePlan, expected: "1.00" } }, w.adminId),
    ).rejects.toThrow(/changed since you looked/);
    expect((await enrollmentService.getEnrollmentById(w.scope, k.enrollmentId))?.classId).toBe(c7);
    await enrollmentService.moveEnrollment(w.scope, k.enrollmentId, { classId: c8, sectionId: null, feePlan }, w.adminId);
    expect(await show(k.id)).toEqual(["2026-04 1000/1000 paid", "2026-05 1500/0 unpaid", "2026-06 1500/0 unpaid"]);
    await clean(k.id);
  });

  it("pressing again after a lost reply moves no money a second time: a new plan, a wrong class, the months ahead", async () => {
    on("2026-06-01");
    const [c9, c10] = [await klass("Nine"), await klass("Ten")];
    const p9 = await plan(c9, "Nine");
    const p9b = await plan(c9, "Nine B", [{ amount: "1200.00" }]);
    const p10 = await plan(c10, "Ten", [{ amount: "1500.00" }]);
    const [a, b] = [await enrol("Twice", c9), await enrol("TwiceClass", c9)];
    for (const k of [a, b]) await feesBillingService.billEnrollment(w.scope, { enrollmentId: k.enrollmentId, feeStructureId: p9 }, w.adminId);

    const toB = (await preview(a.id, p9b, { startsOn: "2026-06-01" })).dueAfter;
    await move(a.id, p9b, "2026-06-01", { expected: toB });
    const once = await show(a.id, true);
    await expect(move(a.id, p9b, "2026-06-01", { expected: toB })).rejects.toThrow(/already on Nine B/);
    expect(await show(a.id, true)).toEqual(once);

    const feePlan = { feeStructureId: p10, startsOn: null, skipHeads: [], expected: (await preview(b.id, p10, { classId: c10 })).dueAfter };
    const place = () => enrollmentService.moveEnrollment(w.scope, b.enrollmentId, { classId: c10, sectionId: null, feePlan }, w.adminId);
    // Pressed twice at once: one goes through.
    const both = await Promise.allSettled([place(), place()]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const moved = await show(b.id, true);
    await expect(place()).rejects.toThrow(/already in that class/);
    expect(await show(b.id, true)).toEqual(moved);

    const ahead = () => feesBillingService.startDuesRun(w.scope, { academicYearId: w.yearId, upTo: "rest", classId: c10 }, w.adminId, { wait: true });
    await ahead();
    const whole = await show(b.id, true);
    expect(whole).toHaveLength(12);
    await ahead();
    expect(await show(b.id, true)).toEqual(whole);

    // That class is billed up front now, so whoever joins it is too; no other class is.
    const [late, other] = [await enrol("LateTen", c10, null, "2026-06-01"), await enrol("LateNine", c9, null, "2026-06-01")];
    await bill(late);
    await feesBillingService.billEnrollment(w.scope, { enrollmentId: other.enrollmentId, feeStructureId: p9 }, w.adminId);
    expect([(await show(late.id)).length, (await show(other.id)).length]).toEqual([10, 1]);
    await nightly();
    expect((await show(other.id)).length).toBe(1);
    await clean(a.id, b.id, late.id, other.id);
  });

  it("a percentage concession follows to months named differently; a flat one that can't is listed", async () => {
    on("2026-04-01");
    const t = await two("M5", [{}], [{ frequency: "quarterly", amount: "3000.00" }]);
    const [a, b] = [await enrol("Half", t.c, t.s1), await enrol("Off", t.c, t.s1)];
    const [ra, rb] = [await bill(a), await bill(b)];
    const give = (id: string, calculationType: string, value: string) =>
      feesService.createConcession(w.scope, id, as({ concessionType: "other", calculationType, value, validFrom: "2026-04-01" }), w.adminId);
    await give(ra, "percentage", "50.00");
    await give(rb, "flat", "1200.00");
    expect((await move(a.id, t.p2, null)).concessionsLost).toEqual([]);
    expect(await show(a.id)).toEqual(["q:2026-04 1500/0 unpaid"]);
    expect((await move(b.id, t.p2, null)).concessionsLost.map((l) => l.amount)).toEqual(["1200.00"]);
    await clean(a.id, b.id);
  });

  it("money given back on the old plan's fee isn't owed again; on the same fee it is", async () => {
    on("2026-06-01");
    const lab = await head("Lab2");
    const t = await two("M6", [{}, { feeHeadId: lab, amount: "100.00" }], [{ amount: "2000.00" }]);
    const k = await enrol("Refund", t.c, t.s1);
    await bill(k);
    const p = await pay(k.id, "2026-06", "100.00", { paymentMode: "cheque", chequeNumber: "123456", chequeDate: "2026-06-01", bankName: "SBI" }, lab);
    const done = await move(k.id, t.p2, "2026-06-01");
    expect(done.changes.find((x) => x.kind === "kept")).toMatchObject({ was: "100.00", now: null, paid: "100.00" });
    await feesCollectionService.bouncePayment(w.scope, { paymentId: p.id, reason: "Bounced" }, w.adminId);
    expect((await due(k.id, "2026-06", lab)).cancelReason).toBe("moved");
    await clean(k.id);
  });

  it("paused, left or unstarted: refused in plain words; paused months before a move don't come back at the old price", async () => {
    on("2026-06-01");
    const t = await two("M7", [{}], [{ amount: "2000.00" }], false);
    const k = await enrol("Pause", t.c, t.s1);
    const r = await bill(k);
    await expect(move(k.id, t.p2, null)).rejects.toThrow(/hasn't started billing/);
    await feesBillingService.startBilling(w.scope, t.p2, w.adminId);
    await feesBillingService.generateInstallments(w.scope, r, db, { through: "all" });
    await feesBillingService.setAssignmentStatus(w.scope, r, "suspended");
    await expect(move(k.id, t.p2, null)).rejects.toThrow(/billing is stopped/);
    on("2026-08-15");
    await feesBillingService.setAssignmentStatus(w.scope, r, "active");
    await move(k.id, t.p2, "2026-08-01"); // July isn't offered: they were away for all of it
    const live = await show(k.id);
    expect(live.filter((d) => d >= "2026-07" && !d.includes(" 2000/"))).toEqual([]);
    expect(live.some((d) => d.startsWith("2026-07"))).toBe(false); // away all July
    await clean(k.id);
  });

  it("the counts follow the move: nothing missing after it, the old plan can't be retired, and a month not made is counted", async () => {
    on("2026-04-01");
    const t = await two("M8", [{}], [{ amount: "2000.00" }]);
    const k = await enrol("Count", t.c, t.s1);
    await bill(k);
    await move(k.id, t.p2, "2026-06-01");
    const missing = (until: string) => feesDashboardService.countMissingDues({ id: w.yearId, schoolId: w.schoolId }, until);
    await nightly();
    const base = await missing("2026-04-30");
    expect(base).toBe(0);
    await db.delete(feeInstallments).where(eq(feeInstallments.studentId, k.id));
    expect(await missing("2026-04-30")).toBe(1);
    await expect(feesService.deactivateFeeStructure(w.scope, t.p1)).rejects.toThrow(/can't be retired/);
    on("2026-07-01");
    await nightly();
    expect(await missing("2026-07-31")).toBe(0);
    expect(await show(k.id)).toEqual(["2026-04 1000/0 unpaid", "2026-05 1000/0 unpaid", "2026-06 2000/0 unpaid", "2026-07 2000/0 unpaid"]);
  });

  it("moving while paying and while the nightly job runs keeps the books right", async () => {
    on("2026-07-01");
    const t = await two("M9", [{}], [{ amount: "600.00" }, { feeHeadId: await head("Extra"), amount: "50.00" }]);
    const kids = [];
    for (let i = 0; i < 6; i += 1) kids.push(await enrol(`Busy${i}`, t.c, t.s1));
    for (const k of kids) await bill(k);
    const out = await Promise.allSettled([
      ...kids.map((k) => pay(k.id, "2026-06", "1000.00")),
      ...kids.map((k) => move(k.id, t.p2, "2026-05-01")),
      nightly(),
      ...kids.map((k) => move(k.id, t.p2, "2026-05-01")),
    ]);
    for (const o of out) if (o.status === "rejected") expect(String(o.reason)).not.toMatch(/deadlock|violates|constraint|duplicate/i);
    await clean(...kids.map((k) => k.id));
  });
});

describe("what an edit would do, before it is saved", () => {
  it("an admission date that adds the annual fee says so, and changes nothing by asking", async () => {
    on("2026-06-01");
    const annual = await head("AnnualW");
    const c = await klass("W1");
    await plan(c, "W1", [{}, { feeHeadId: annual, frequency: "once", amount: "5000.00" }]);
    await db.update(academicYears).set({ onMskoolFrom: "2026-06-01" }).where(eq(academicYears.id, w.yearId));
    await feesBillingService.setSessionSettings(w.scope, w.yearId, as({ takenBeforeMskool: [annual] }));
    const k = await enrol("Dated", c);
    await bill(k);
    const ask = (admissionDate: string | null) => feesWarningService.before(w.scope, { kind: "admission_date", studentId: k.id, admissionDate });
    expect(await ask("2026-04-10")).toEqual({ students: 0, amount: "0.00", names: [] });
    expect(await ask(null)).toEqual({ students: 0, amount: "0.00", names: [] });
    expect(await ask("2026-06-10")).toMatchObject({ students: 1, amount: "5000.00" });
    expect((await dues(k.id)).some((d) => d.feeHeadId === annual)).toBe(false);
    expect((await studentService.getStudentById(w.scope, k.id))?.admissionDate ?? null).toBeNull();
    await feesBillingService.setSessionSettings(w.scope, w.yearId, as({ takenBeforeMskool: [] }));
    await db.update(academicYears).set({ onMskoolFrom: null }).where(eq(academicYears.id, w.yearId));
  });

  it("a late fee rule, a retired fee and months taken off each say who they touch", async () => {
    on("2026-04-01");
    const c = await klass("W2");
    const own = await head("OwnW");
    const p = await plan(c, "W2", [{ feeHeadId: own }]);
    const [a, b] = [await enrol("LateA", c), await enrol("LateB", c)];
    await bill(a);
    await bill(b);
    const rule = await feesService.createLateFeeRule(w.scope, as({ feeStructureId: p, gracePeriodDays: 5, calculationType: "flat", value: "50.00", applyPer: "month", effectiveFrom: "2026-04-01" }), w.adminId);
    on("2026-05-20");
    await pay(a.id, "2026-04", "1000.00", { waiveLateFee: true }, own);
    expect(await feesWarningService.before(w.scope, { kind: "late_fee_rule", ruleIds: [rule.id] })).toEqual({ students: 1, amount: "50.00", names: [] });
    // A second rule covers the first, so only taking both away forgives anything.
    const twin = await feesService.createLateFeeRule(w.scope, as({ feeStructureId: null, gracePeriodDays: 5, calculationType: "flat", value: "50.00", applyPer: "month", effectiveFrom: "2026-04-01" }), w.adminId);
    const late = async (ruleIds: string[]) => Number((await feesWarningService.before(w.scope, { kind: "late_fee_rule", ruleIds })).amount);
    expect(await late([rule.id])).toBe(0);
    expect(await late([rule.id, twin.id])).toBeGreaterThanOrEqual(50);
    await feesService.deactivateLateFeeRule(w.scope, twin.id);
    expect(await feesWarningService.before(w.scope, { kind: "retire_fee", feeHeadId: own })).toEqual({ students: 2, amount: "0.00", names: ["W2"] });
    const months = ["2026-05", "2026-06"];
    expect(await feesWarningService.before(w.scope, { kind: "drop_months", lineId: await lineOf(p, own), keep: months })).toMatchObject({ students: 1, amount: "1000.00" });
    await feesService.deactivateLateFeeRule(w.scope, rule.id);
  });
});
