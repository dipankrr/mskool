import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft, templateDraftSchema } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import { academicYears, classes, classSubjectMappings, feeHeads, feeLinePeriods, feeStructureLines, feeStructures, gradingScaleBands, roleAssignments, staff, subjects, subjectTypes, terms, user } from "@repo/db/schema";
import { feesBillingService, feesService, organizationService, setupCopyService, setupTemplateService, staffService } from "@repo/services";
import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Copy from another branch (ADR-087, D9): the first branch's setup becomes a
 * draft in the second one's session, creating it merges, and fee plans come
 * across with their amounts but without billing.
 */
const RUN = `sc-${randomUUID().slice(0, 8)}`;
type Scope = Parameters<typeof setupTemplateService.applyTemplate>[0];
const w = {} as { a: Scope; b: Scope; aYear: string; bYear: string; admin: string };

async function branch(orgId: string, name: string, code: string, startDate: string, endDate: string) {
  const school = await organizationService.createSchool(orgId, { name, legalName: name, code, board: "cbse" });
  const [year] = await db
    .insert(academicYears)
    .values({ organizationId: orgId, schoolId: school.id, name: startDate.slice(0, 4), startDate, endDate, originalEndDate: endDate, isCurrent: true, status: "active" })
    .returning();
  return { scope: { organizationId: orgId, schoolId: school.id, classId: null, sectionId: null } as Scope, yearId: year!.id };
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const a = await branch(org.id, "Main", "MN", "2025-04-01", "2026-03-31");
  const b = await branch(org.id, "Second", "SC", "2026-04-01", "2027-03-31");
  Object.assign(w, { a: a.scope, b: b.scope, aYear: a.yearId, bYear: b.yearId });
  const [admin] = await db
    .insert(user)
    .values({ id: `admin-${RUN}`, name: "Admin", email: `${RUN}@setup-copy.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  w.admin = admin!.id;

  const draft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 2, secondLanguage: "Urdu" }, { startDate: "2025-04-01", endDate: "2026-03-31" });
  draft.subjectTypes = [...draft.subjectTypes, { name: "Vocational", kind: "extra" }];
  draft.typeOf["Computer"] = "Vocational";
  draft.grading = { name: "Ours", bands: [{ gradeLabel: "Good", minMarks: 50, gradePoint: null, descriptor: "" }, { gradeLabel: "Low", minMarks: 0, gradePoint: null, descriptor: "Try again" }] };
  draft.passRule = { percent: 40, minSubjects: null, overallPercent: null, grace: { perSubject: 3, total: 5 } };
  draft.classes[0]!.electives = ["Art"];
  await setupTemplateService.applyTemplate(w.a, w.admin, draft);

  const one = await db.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, w.a.schoolId!), eq(classes.numericOrder, 1)));
  const tuition = await feesService.createFeeHead(w.a, { name: "Tuition", category: "regular" } as never, w.admin);
  const annual = await feesService.createFeeHead(w.a, { name: "Annual", category: "regular" } as never, w.admin);
  await feesBillingService.setSessionSettings(w.a, w.aYear, { chargedMonths: ["2025-04", "2025-07", "2026-01"], dueDay: 10 });
  const plan = await feesService.createFeeStructure(w.a, { academicYearId: w.aYear, classId: one[0]!.id, name: "Class 1 fees" } as never, w.admin);
  const line = await feesService.createFeeStructureLine(w.a, plan.id, { feeHeadId: tuition.id, frequency: "monthly", amount: "900.00" } as never);
  await feesService.createFeeStructureLine(w.a, plan.id, { feeHeadId: annual.id, frequency: "term_wise", amount: "2000.00" } as never);
  // One month costs more, set by hand.
  await db.update(feeLinePeriods).set({ amount: "1100.00", amountEdited: true }).where(and(eq(feeLinePeriods.feeStructureLineId, line.id), eq(feeLinePeriods.periodKey, "2026-01")));
}, 120_000);

describe("copying another branch", () => {
  it("lists the branch with what it has", async () => {
    const list = await setupCopyService.listSources(w.a.organizationId, [w.a.schoolId!, w.b.schoolId!]);
    expect(list).toHaveLength(1); // the empty one has nothing to copy
    expect(list[0]).toMatchObject({ id: w.a.schoolId, classes: 2, feePlans: 1 });
  });

  it("reads it as a draft moved into this session, and creates it", async () => {
    const draft = await setupCopyService.draftFrom(w.b, w.a.schoolId!);
    expect(templateDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.subjects).toContain("Urdu");
    expect(draft.typeOf["Computer"]).toBe("Vocational");
    expect(draft.classes[0]!.electives).toEqual(["Art"]);
    expect(draft.terms.map((t) => [t.startDate, t.endDate, t.weightage])).toEqual([
      ["2026-04-01", "2026-09-30", 40],
      ["2026-10-01", "2027-03-31", 60],
    ]);
    expect(draft.grading.bands.map((b) => [b.gradeLabel, b.minMarks])).toEqual([["Good", 50], ["Low", 0]]);
    expect(draft.passRule).toMatchObject({ percent: 40, grace: { perSubject: 3, total: 5 } });

    const out = await setupTemplateService.applyTemplate(w.b, w.admin, draft);
    expect(out).toMatchObject({ classes: 2, sections: 4, terms: 2, gradingScale: true, passRule: true });
    const maps = await db
      .select({ subject: subjects.name, type: subjectTypes.name, elective: classSubjectMappings.isElective })
      .from(classSubjectMappings)
      .innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId))
      .innerJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
      .where(eq(classSubjectMappings.academicYearId, w.bYear));
    expect(maps.filter((m) => m.subject === "Computer").every((m) => m.type === "Vocational")).toBe(true);
    expect(maps.filter((m) => m.elective).map((m) => m.subject)).toEqual(["Art"]);
    const bands = await db.select().from(gradingScaleBands).where(eq(gradingScaleBands.schoolId, w.b.schoolId!));
    expect(bands.map((b) => [b.gradeLabel, Number(b.maxMarks)]).sort()).toEqual([["Good", 100], ["Low", 50]]);
  }, 120_000);

  it("copies fee plans with their months and amounts, once, and starts no billing", async () => {
    const out = await setupCopyService.copyFees(w.b, w.admin, w.a.schoolId!);
    expect(out).toEqual({ feeTypes: 2, plans: 1, skipped: [] });
    const [plan] = await db.select().from(feeStructures).where(eq(feeStructures.schoolId, w.b.schoolId!));
    expect(plan!.academicYearId).toBe(w.bYear);
    expect(plan!.billingStartedAt).toBeNull();
    const periods = await db
      .select({ head: feeHeads.name, key: feeLinePeriods.periodKey, amount: feeLinePeriods.amount, due: feeLinePeriods.dueDate, school: feeHeads.schoolId })
      .from(feeLinePeriods)
      .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
      .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
      .where(eq(feeLinePeriods.schoolId, w.b.schoolId!))
      .orderBy(asc(feeLinePeriods.startDate));
    expect(periods.every((p) => p.school === w.b.schoolId)).toBe(true);
    expect(periods.filter((p) => p.head === "Tuition").map((p) => [p.key, p.amount, p.due])).toEqual([
      ["2026-04", "900.00", "2026-04-10"],
      ["2026-07", "900.00", "2026-07-10"],
      ["2027-01", "1100.00", "2027-01-10"],
    ]);
    const ours = await db.select({ id: terms.id }).from(terms).where(eq(terms.academicYearId, w.bYear)).orderBy(asc(terms.sequenceNumber));
    expect(periods.filter((p) => p.head === "Annual").map((p) => p.key)).toEqual(ours.map((t) => `term:${t.id}`));
    expect((await feesBillingService.getSessionSettings(w.b, w.bYear)).chargedMonths).toEqual(["2026-04", "2026-07", "2027-01"]);

    const again = await setupCopyService.copyFees(w.b, w.admin, w.a.schoolId!);
    expect(again).toEqual({ feeTypes: 0, plans: 0, skipped: [{ name: "Class 1", why: "has_plan" }] });
  }, 120_000);

  it("someone who runs every branch shows in the other branch's staff, with no second record", async () => {
    const organizationId = w.a.organizationId;
    await db.insert(staff).values({ organizationId, schoolId: w.a.schoolId!, userId: w.admin, employeeCode: "ADMIN-001", firstName: "Asha", lastName: "Rao" });
    expect(await staffService.listAcrossBranches(organizationId, w.b.schoolId!)).toEqual([]);
    const [grant] = await db
      .insert(roleAssignments)
      .values({ userId: w.admin, organizationId, roleType: "org_admin", scopeType: "org", scopeId: organizationId, grantedBy: null })
      .returning({ id: roleAssignments.id });
    expect(await staffService.listAcrossBranches(organizationId, w.b.schoolId!)).toMatchObject([{ firstName: "Asha", homeBranch: "Main" }]);
    // At home they're an ordinary row, so not repeated.
    expect(await staffService.listAcrossBranches(organizationId, w.a.schoolId!)).toEqual([]);
    await db.update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.id, grant!.id));
    expect(await staffService.listAcrossBranches(organizationId, w.b.schoolId!)).toEqual([]);
  });

  it("never reads another organisation's branch", async () => {
    const other = await organizationService.createOrganization({ name: `${RUN}-x`, legalName: "X", slug: `${RUN}-x` });
    const x = await branch(other.id, "Other trust", "OT", "2026-04-01", "2027-03-31");
    await expect(setupCopyService.draftFrom(x.scope, w.a.schoolId!)).rejects.toThrow("not found");
    expect(await setupCopyService.listSources(other.id, [w.a.schoolId!])).toEqual([]);
    expect((await setupCopyService.copyFees(x.scope, w.admin, w.a.schoolId!)).plans).toBe(0);
  });
});
