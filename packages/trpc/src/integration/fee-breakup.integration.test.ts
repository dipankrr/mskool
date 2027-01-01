import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@repo/db";
import { academicYears, feeHeads, feeInstallments, feeLinePeriods, studentEnrollments, studentFeeAssignments, students, user } from "@repo/db/schema";
import {
  academicService,
  admissionSlipService,
  enrollmentService,
  feeDocumentsService,
  feesBillingService,
  feesCollectionService,
  feesService,
  organizationService,
  studentService,
} from "@repo/services";
import type { DataScope } from "@repo/authz";

/**
 * A fee's breakup (ADR-133): saved with the plan, printed on slips and
 * receipts, and never part of what anyone owes.
 */
const RUN = `brk-${Date.now()}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const PARTS = [
  { name: "Registration", amount: "500" },
  { name: "Library", amount: "1000" },
  { name: "Sports", amount: "1500" },
  { name: "Development", amount: "2000" },
];

type W = { scope: DataScope; yearId: string; classId: string; otherClassId: string; adminId: string; today: string; planId: string; admissionLine: string; tuitionLine: string; admissionHead: string; picnicHead: string };
const w = {} as W;
let n = 0;

async function admit(isNew: boolean) {
  n += 1;
  const s = await studentService.createStudent(w.scope, {
    firstName: `Kid${n}`,
    lastName: "Test",
    dateOfBirth: "2016-02-03",
    gender: "female",
    admissionNumber: `${RUN}-${n}`.slice(-30),
    admissionDate: w.today,
  } as Parameters<typeof studentService.createStudent>[1]);
  const e = await enrollmentService.createEnrollment(w.scope, {
    studentId: s.id,
    academicYearId: w.yearId,
    classId: w.classId,
    enrollmentDate: w.today,
  } as Parameters<typeof enrollmentService.createEnrollment>[1]);
  await db.update(studentEnrollments).set({ isNewAdmission: isNew }).where(eq(studentEnrollments.id, e.id));
  await feesBillingService.billEnrollment(w.scope, { enrollmentId: e.id }, w.adminId);
  return s.id;
}
const duesOf = (studentId: string) => db.select().from(feeInstallments).where(eq(feeInstallments.studentId, studentId));
const onceDues = async (studentId: string) => (await duesOf(studentId)).filter((d) => d.periodKey === "once").sort((a, b) => Number(b.amount) - Number(a.amount));
const pay = (studentId: string, allocations: { installmentId: string; amount: string }[]) =>
  feesCollectionService.recordPayment(
    w.scope,
    { studentId, academicYearId: w.yearId, paymentDate: w.today, paymentMode: "cash", allocations } as Parameters<typeof feesCollectionService.recordPayment>[1],
    w.adminId,
  );
const slip = async (studentId: string, fees: "admission_only" | "admission" = "admission_only", firstMonth = false) =>
  (await admissionSlipService.document(w.scope, { studentIds: [studentId], layout: "two", fees, firstMonth } as Parameters<typeof admissionSlipService.document>[1], true, { userId: w.adminId, canIssueCodes: false })).html;
const receipt = async (payment: unknown) => {
  const p = payment as { id?: string; payment?: { id: string } };
  return (await feeDocumentsService.receipt(w.scope, (p.payment?.id ?? p.id)!, "a4_full"))!.html;
};

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: RUN, legalName: RUN, code: "BRK", board: "cbse" });
  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as DataScope;
  const today = iso(new Date(Date.now() + 330 * 60_000));
  const [y, m] = today.split("-").map(Number) as [number, number];
  const start = new Date(Date.UTC(y, m - 3, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 12, 0));
  const [year] = await db
    .insert(academicYears)
    .values({ organizationId: org.id, schoolId: school.id, name: RUN.slice(0, 20), startDate: iso(start), endDate: iso(end), originalEndDate: iso(end), status: "active", isCurrent: true })
    .returning();
  const klass = await academicService.createClass(scope, { name: "Three", numericOrder: 3 });
  const other = await academicService.createClass(scope, { name: "Four", numericOrder: 4 });
  const [admin] = await db.insert(user).values({ id: RUN, name: "Admin", email: `${RUN}@brk.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() }).returning();
  const head = async (name: string, category: "regular" | "one_time") =>
    (await db.insert(feeHeads).values({ organizationId: org.id, schoolId: school.id, name, category }).returning())[0]!.id;
  const [admission, joining, tuition] = [await head("Admission Fee", "one_time"), await head("New join fee", "one_time"), await head("Tuition", "regular")];
  const plan = await feesService.createFeeStructure(scope, { academicYearId: year!.id, classId: klass.id, name: "Three fees" }, admin!.id);
  const a = await feesService.createFeeStructureLine(scope, plan.id, { feeHeadId: admission, frequency: "once", amount: "5000", breakup: PARTS });
  await feesService.createFeeStructureLine(scope, plan.id, { feeHeadId: joining, frequency: "once", amount: "1000", whoPays: "new_students" });
  const t = await feesService.createFeeStructureLine(scope, plan.id, { feeHeadId: tuition, frequency: "monthly", amount: "1500" });
  // Once, due straight away, and nothing to do with joining.
  const picnic = await head("Picnic", "one_time");
  Object.assign(w, { picnicHead: picnic, admissionHead: admission, scope, yearId: year!.id, classId: klass.id, otherClassId: other.id, adminId: admin!.id, today, planId: plan.id, admissionLine: a.id, tuitionLine: t.id });
}, 120_000);

describe("a fee's breakup", () => {
  it("bills the whole fee and nothing for the parts", async () => {
    const dues = await onceDues(await admit(true));
    expect(dues.map((d) => d.amount)).toEqual(["5000.00", "1000.00"]);
    expect((await onceDues(await admit(false))).map((d) => d.amount)).toEqual(["5000.00"]);
  });

  it("the slip has one table: 6,000 for a new student, 5,000 for an old one", async () => {
    const fresh = await slip(await admit(true));
    for (const text of ["Registration", "Development", "New join fee", "Total ₹6,000", "Monthly and other fees are not shown here."]) expect(fresh).toContain(text);
    expect(fresh).not.toContain("Tuition");
    const old = await slip(await admit(false));
    expect(old).toContain("Total ₹5,000");
    expect(old).not.toContain("New join fee");
    expect(await slip(await admit(true), "admission")).toContain("Registration 500 · Library 1,000");
  });

  it("adds the first billed month on request, and only that one", async () => {
    const html = await slip(await admit(true), "admission_only", true);
    expect(html).toContain("Admission and first month");
    expect(html.match(/Tuition, [A-Z][a-z]+/g)).toHaveLength(2); // one a copy
    expect(html).toContain("Total ₹7,500");
    expect(html).toContain("Later fees are not shown here.");
  });

  it("receipts: whole, part, and the rest later", async () => {
    const id = await admit(true);
    const [admission, joining] = await onceDues(id);
    const first = await pay(id, [{ installmentId: admission!.id, amount: "3000.00" }]);
    expect(await receipt(first)).toContain("Full fee ₹5,000.00 · balance ₹2,000.00");
    const second = await pay(id, [{ installmentId: admission!.id, amount: "2000.00" }, { installmentId: joining!.id, amount: "1000.00" }]);
    expect(await receipt(second)).toContain("paid before ₹3,000.00 · balance ₹0.00");
    // The first one printed again says what it said.
    expect(await receipt(first)).toContain("Full fee ₹5,000.00 · balance ₹2,000.00");
    const html = await slip(id);
    expect(html).toContain("Received ₹6,000");

    const whole = await admit(true);
    const all = await onceDues(whole);
    const paper = await receipt(await pay(whole, all.map((d) => ({ installmentId: d.id, amount: d.netAmount }))));
    expect(paper.split('<tr class="part">').length - 1).toBe(4);
    expect(paper).toContain("₹6,000.00");
  });

  it("refuses what doesn't add up, and a breakup on a monthly fee", async () => {
    await expect(feesService.updateFeeStructureLine(w.scope, w.admissionLine, { breakup: PARTS.slice(1) })).rejects.toThrow(/add up/);
    await expect(feesService.updateFeeStructureLine(w.scope, w.admissionLine, { amount: "5500" })).rejects.toThrow(/add up/);
    await expect(feesService.updateFeeStructureLine(w.scope, w.tuitionLine, { breakup: [{ name: "x", amount: "1500" }] })).rejects.toThrow(/charged once/);
    const [period] = await db.select().from(feeLinePeriods).where(eq(feeLinePeriods.feeStructureLineId, w.admissionLine));
    await expect(feesService.updateLinePeriod(w.scope, period!.id, { amount: "5500" })).rejects.toThrow(/breakup/);
    await expect(feesService.updateLinePeriods(w.scope, [{ id: period!.id, amount: "5500" }])).rejects.toThrow(/breakup/);
    await feesService.updateLinePeriod(w.scope, period!.id, { amount: "5000.00", dueDate: period!.dueDate });
  });

  it("another branch can't change it", async () => {
    const elsewhere = { ...w.scope, schoolId: crypto.randomUUID() } as DataScope;
    expect(await feesService.updateFeeStructureLine(elsewhere, w.admissionLine, { breakup: [] })).toBeNull();
  });

  it("copied to another class with the plan", async () => {
    await feesService.copyFeeStructure(w.scope, w.planId, [{ classId: w.otherClassId, name: "Four fees" }], w.adminId);
    const plans = await feesService.listFeeStructures([w.scope], w.yearId, true);
    const four = plans.find((p) => p.classId === w.otherClassId)!;
    const lines = await feesService.listFeeStructureLines(w.scope, four.id);
    expect(lines.find((l) => l.amount === "5000.00")!.breakup).toEqual(PARTS);
  });

  it("a new price: paid receipts and unpaid old dues keep their own parts, new ones get the new", async () => {
    const paidKid = await admit(false);
    const paid = await pay(paidKid, [{ installmentId: (await onceDues(paidKid))[0]!.id, amount: "5000.00" }]);
    const owing = await admit(false);
    const before = await duesOf(owing);
    await feesService.updateFeeStructureLine(w.scope, w.admissionLine, { amount: "5200", breakup: [...PARTS.slice(0, 3), { name: "Building", amount: "2200" }] });
    expect(await duesOf(owing)).toEqual(before);
    expect(await receipt(paid)).toContain("Development");
    expect(await slip(owing)).toContain("Development");
    const next = await slip(await admit(false));
    expect(next).toContain("Building");
    expect(next).toContain("Total ₹5,200");

    await feesService.updateFeeStructureLine(w.scope, w.admissionLine, { breakup: [] });
    expect(await slip(owing)).not.toContain("Development");
    expect(await receipt(paid)).toContain("Development");
    const [assignment] = await db.select().from(studentFeeAssignments).where(and(eq(studentFeeAssignments.studentId, owing)));
    expect(assignment!.feeStructureId).toBe(w.planId);
    expect((await db.select().from(students).where(eq(students.id, owing))).length).toBe(1);
  });

  it("marked fee types replace the guess: the picnic stays off, billing is the same", async () => {
    await feesService.createFeeStructureLine(w.scope, w.planId, { feeHeadId: w.picnicHead, frequency: "once", amount: "400" });
    const kid = await admit(true);
    const before = await duesOf(kid);
    expect(await slip(kid)).toContain("Picnic");
    await feesService.updateFeeHead(w.scope, w.admissionHead, { partOfAdmission: true });
    const html = await slip(kid);
    expect(html).not.toContain("Picnic");
    expect(html).toContain("New join fee");
    expect(html).toContain("Total ₹6,200");
    expect(await duesOf(kid)).toEqual(before);
  });
});
