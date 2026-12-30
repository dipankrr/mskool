import {
  academicService,
  feesBillingService,
  feesService,
  organizationService,
} from "@repo/services";
import { db } from "@repo/db";
import { academicYears, feeHeads, feeLinePeriods, feeStructureLines, feeStructures, user } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Copying a fee plan to other classes, and one month's prices on every fee, each in
 * one save (ADR-126). A copy must be the plan somebody would build fee by fee.
 */
const RUN = `pc-${randomUUID().slice(0, 8)}`;
const adminId = `admin-${RUN}`;
let n = 0;

async function school() {
  n += 1;
  const name = `${RUN}-${n}`;
  const org = await organizationService.createOrganization({ name, legalName: name, slug: name });
  const made = await organizationService.createSchool(org.id, { name, legalName: name, code: `PC${n}`, board: "cbse" });
  const own = { organizationId: org.id, schoolId: made.id };
  const scope = { ...own, classId: null, sectionId: null };
  const [year] = await db
    .insert(academicYears)
    .values({ ...own, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active" as const })
    .returning();
  await feesBillingService.setSessionSettings(scope, year!.id, { dueDay: 10 } as never);
  const heads = await db
    .insert(feeHeads)
    .values(["Tuition", "Exam", "Admission"].map((h) => ({ ...own, name: h, category: "regular" as const })))
    .returning();
  const classIds: string[] = [];
  for (const [i, c] of ["One", "Two", "Three", "Four"].entries()) {
    classIds.push((await academicService.createClass(scope, { name: c, numericOrder: i + 1 })).id);
  }
  const plan = async (classId: string, name = "Plan") => {
    const p = await feesService.createFeeStructure(scope, { academicYearId: year!.id, classId, name }, adminId);
    const add = (head: number, frequency: string, amount: string, whoPays: string, periodKeys?: string[]) =>
      feesService.createFeeStructureLine(scope, p.id, { feeHeadId: heads[head]!.id, frequency, amount, whoPays, periodKeys } as never);
    await add(0, "monthly", "900.00", "everyone", ["2026-04", "2026-05", "2026-07", "2026-08"]);
    await add(1, "quarterly", "300.50", "everyone");
    await add(2, "once", "5000.00", "new_students");
    const rows = await periods(p.id);
    await feesService.updateLinePeriod(scope, rows.find((r) => r.periodKey === "2026-05")!.id, { amount: "0.00" });
    await feesService.updateLinePeriod(scope, rows.find((r) => r.periodKey === "2026-07")!.id, { amount: "950.00", dueDate: "2026-07-20" });
    return p.id;
  };
  return { scope, schoolId: made.id, yearId: year!.id, classIds, heads, plan };
}

const periods = (structureId: string) =>
  db
    .select({
      id: feeLinePeriods.id,
      head: feeHeads.name,
      frequency: feeStructureLines.frequency,
      lineAmount: feeStructureLines.amount,
      whoPays: feeStructureLines.whoPays,
      periodKey: feeLinePeriods.periodKey,
      label: feeLinePeriods.label,
      startDate: feeLinePeriods.startDate,
      endDate: feeLinePeriods.endDate,
      dueDate: feeLinePeriods.dueDate,
      amount: feeLinePeriods.amount,
      termId: feeLinePeriods.termId,
      amountEdited: feeLinePeriods.amountEdited,
      dueDateEdited: feeLinePeriods.dueDateEdited,
    })
    .from(feeLinePeriods)
    .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
    .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
    .where(eq(feeStructureLines.feeStructureId, structureId))
    .orderBy(feeHeads.name, feeLinePeriods.periodKey);
const shape = async (structureId: string) => (await periods(structureId)).map(({ id: _, ...rest }) => rest);
const plansOf = (schoolId: string, classIds: string[]) =>
  db.select().from(feeStructures).where(and(eq(feeStructures.schoolId, schoolId), inArray(feeStructures.classId, classIds)));

beforeAll(async () => {
  await db.insert(user).values({ id: adminId, name: "Admin", email: `${RUN}@plan-copy.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
});

describe("copying a fee plan", () => {
  it("gives each class the plan somebody would build by hand", async () => {
    const s = await school();
    const from = await s.plan(s.classIds[0]!);
    const byHand = await shape(await s.plan(s.classIds[1]!));
    const out = await feesService.copyFeeStructure(s.scope, from, [{ classId: s.classIds[2]!, name: "Three fees" }, { classId: s.classIds[3]!, name: "Four fees" }], adminId);
    expect(out).toEqual({ made: 2 });
    const plans = await plansOf(s.schoolId, s.classIds.slice(2));
    expect(plans.map((p) => p.name).sort()).toEqual(["Four fees", "Three fees"]);
    expect(plans.every((p) => p.billingStartedAt === null && p.createdBy === adminId)).toBe(true);
    for (const p of plans) expect(await shape(p.id)).toEqual(byHand);
  }, 60_000);

  it("one class that has a plan stops the whole copy", async () => {
    const s = await school();
    const from = await s.plan(s.classIds[0]!);
    await s.plan(s.classIds[1]!);
    await expect(feesService.copyFeeStructure(s.scope, from, [{ classId: s.classIds[2]!, name: "x" }, { classId: s.classIds[1]!, name: "y" }], adminId)).rejects.toThrow(/Two already has a fee plan/);
    expect(await plansOf(s.schoolId, [s.classIds[2]!])).toEqual([]);
  }, 60_000);

  it("pressed twice at once makes one plan a class", async () => {
    const s = await school();
    const from = await s.plan(s.classIds[0]!);
    const press = () => feesService.copyFeeStructure(s.scope, from, [{ classId: s.classIds[2]!, name: "x" }, { classId: s.classIds[3]!, name: "y" }], adminId);
    const presses = await Promise.allSettled([press(), press(), press()]);
    expect(presses.filter((p) => p.status === "fulfilled")).toHaveLength(1);
    expect(await plansOf(s.schoolId, s.classIds.slice(2))).toHaveLength(2);
  }, 60_000);

  it("refuses a retired fee, another school's class and another school's plan", async () => {
    const [s, other] = [await school(), await school()];
    const from = await s.plan(s.classIds[0]!);
    const to = (classId: string) => [{ classId, name: "x" }];
    await expect(feesService.copyFeeStructure(s.scope, from, to(other.classIds[0]!), adminId)).rejects.toThrow(/Class not found/);
    await expect(feesService.copyFeeStructure(other.scope, from, to(other.classIds[0]!), adminId)).rejects.toThrow(/not found/);
    await db.update(feeHeads).set({ isActive: false }).where(eq(feeHeads.id, s.heads[1]!.id));
    await expect(feesService.copyFeeStructure(s.scope, from, to(s.classIds[2]!), adminId)).rejects.toThrow(/Exam has been retired/);
  }, 60_000);
});

describe("one month's prices in one save", () => {
  it("changes them all, or none when one is another school's", async () => {
    const [s, other] = [await school(), await school()];
    const mine = await periods(await s.plan(s.classIds[0]!));
    const theirs = await periods(await other.plan(other.classIds[0]!));
    const [a, b] = [mine[0]!, mine[1]!];
    await expect(feesService.updateLinePeriods(s.scope, [{ id: a.id, amount: "1.00" }, { id: theirs[0]!.id, amount: "1.00" }])).rejects.toThrow(/no longer on the plan/);
    expect((await db.select().from(feeLinePeriods).where(eq(feeLinePeriods.id, a.id)))[0]!.amount).toBe(a.amount);
    await feesService.updateLinePeriods(s.scope, [{ id: a.id, amount: "1.00" }, { id: b.id, dueDate: "2026-06-06" }]);
    const now = await db.select().from(feeLinePeriods).where(inArray(feeLinePeriods.id, [a.id, b.id]));
    expect(now.find((x) => x.id === a.id)).toMatchObject({ amount: "1.00", amountEdited: true, dueDate: a.dueDate, dueDateEdited: a.dueDateEdited });
    expect(now.find((x) => x.id === b.id)).toMatchObject({ amount: b.amount, amountEdited: b.amountEdited, dueDate: "2026-06-06", dueDateEdited: true });
  }, 60_000);
});
