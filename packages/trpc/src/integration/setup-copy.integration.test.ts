import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft, templateDraftSchema } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import { academicCalendar, academicYears, attendanceWeekPatterns, classes, classSubjectMappings, feeHeads, feeLinePeriods, feeStructureLines, feeStructures, gradingScaleBands, gradingScales, lateFeeRules, roleAssignments, schools, staff, subjects, subjectTypes, terms, user } from "@repo/db/schema";
import { examConfigService, feesBillingService, feesService, organizationService, resultSetupService, setupCopyService, setupFeesService, setupTemplateService, staffService } from "@repo/services";
import { and, asc, eq, inArray } from "drizzle-orm";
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

async function branch(orgId: string, name: string, code: string, startDate: string, endDate: string, board: "cbse" | "state" = "cbse") {
  const school = await organizationService.createSchool(orgId, { name, legalName: name, code, board });
  const [year] = await db
    .insert(academicYears)
    .values({ organizationId: orgId, schoolId: school.id, name: startDate.slice(0, 4), startDate, endDate, originalEndDate: endDate, isCurrent: true, status: "active" })
    .returning();
  return { scope: { organizationId: orgId, schoolId: school.id, classId: null, sectionId: null } as Scope, yearId: year!.id };
}

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const a = await branch(org.id, "Main", "MN", "2025-04-01", "2026-03-31");
  const b = await branch(org.id, "Second", "SC", "2026-04-01", "2027-03-31", "state");
  Object.assign(w, { a: a.scope, b: b.scope, aYear: a.yearId, bYear: b.yearId });
  const [admin] = await db
    .insert(user)
    .values({ id: `admin-${RUN}`, name: "Admin", email: `${RUN}@setup-copy.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  w.admin = admin!.id;

  const draft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 2, secondLanguage: "Urdu" }, { startDate: "2025-04-01", endDate: "2026-03-31" });
  draft.subjectTypes = [...draft.subjectTypes, { name: "Vocational", entered: "term_grade", marks: "number", counts: true }];
  draft.typeOf["Computer"] = "Vocational";
  draft.grading = { name: "Ours", bands: [{ gradeLabel: "Good", minMarks: 50, gradePoint: null, descriptor: "" }, { gradeLabel: "Low", minMarks: 0, gradePoint: null, descriptor: "Try again" }] };
  draft.passRule = { name: "Our rule", percent: 40, minSubjects: 5, overallPercent: 35, mustPass: ["English", "Urdu"], failingGrades: ["Low"], grace: { perSubject: 3, total: 5 }, absentFailsPaper: false, exemptLeavesFullMarks: false };
  draft.classes[0]!.electives = ["Art"];
  draft.calendar = {
    week: ["weekend", "working", "working", "working", "working", "working", "weekend"],
    weekChanges: [{ from: "2025-11-16", to: "2026-03-31", week: ["weekend", "working", "half_day", "working", "working", "working", "weekend"] }],
    days: [
      { from: "2025-08-15", to: "2025-08-15", dayType: "holiday", name: "Independence Day" },
      // Monday to the next Tuesday: one break, with a weekend inside it.
      { from: "2025-10-20", to: "2025-10-28", dayType: "holiday", name: "Diwali break" },
      { from: "2025-12-24", to: "2025-12-24", dayType: "half_day", name: "Christmas Eve" },
    ],
  };
  await setupTemplateService.applyTemplate(w.a, w.admin, draft);

  const one = await db.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, w.a.schoolId!), eq(classes.numericOrder, 1)));
  const tuition = await feesService.createFeeHead(w.a, { name: "Tuition", category: "regular" } as never, w.admin);
  const annual = await feesService.createFeeHead(w.a, { name: "Annual", category: "regular" } as never, w.admin);
  await feesBillingService.setSessionSettings(w.a, w.aYear, { chargedMonths: ["2025-04", "2025-07", "2026-01"], dueDay: 10 });
  const plan = await feesService.createFeeStructure(w.a, { academicYearId: w.aYear, classId: one[0]!.id, name: "Class 1 fees" } as never, w.admin);
  const line = await feesService.createFeeStructureLine(w.a, plan.id, { feeHeadId: tuition.id, frequency: "monthly", amount: "900.00" } as never);
  await feesService.createFeeStructureLine(w.a, plan.id, { feeHeadId: annual.id, frequency: "term_wise", amount: "2000.00" } as never);
  await db.update(feeLinePeriods).set({ dueDate: "2025-07-20", dueDateEdited: true }).where(and(eq(feeLinePeriods.feeStructureLineId, line.id), eq(feeLinePeriods.periodKey, "2025-07")));
  await db.insert(lateFeeRules).values({ organizationId: w.a.organizationId, schoolId: w.a.schoolId!, calculationType: "flat", value: "50", gracePeriodDays: 5, effectiveFrom: "2025-04-01", effectiveTo: "2025-12-31", isActive: true });
  // The scale every class uses isn't the one marked as usual.
  const [ours] = await db.select({ id: gradingScales.id }).from(gradingScales).where(eq(gradingScales.schoolId, w.a.schoolId!));
  const [everywhere] = (await resultSetupService.listClassDefaults(w.a, w.aYear)).filter((d) => d.classId === null);
  await resultSetupService.saveClassDefaults(w.a, w.admin, { academicYearId: w.aYear, forClassId: null, passRuleId: everywhere!.passRuleId, gradingScaleId: ours!.id });
  await resultSetupService.saveClassDefaults(w.a, w.admin, { academicYearId: w.aYear, forClassId: one[0]!.id, passRuleId: null, noPassFail: true, gradingScaleId: null });
  await examConfigService.createGradingScale(w.a, { name: "Old", isDefault: true, bands: [{ gradeLabel: "X", minMarks: "0", maxMarks: "100" }] } as never);
  // A type switched off while a class still uses it: Computer must not start counting as a plain subject.
  await db.update(subjectTypes).set({ isActive: false }).where(and(eq(subjectTypes.schoolId, w.a.schoolId!), eq(subjectTypes.name, "Vocational")));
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
    // An older scale is marked as usual, but Exam setup says every class uses "Ours".
    const { draft, left } = await setupCopyService.draftFrom(w.b, w.a.schoolId!, true);
    expect(left).toEqual([]);
    expect(templateDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.subjectTypes.find((t) => t.name === "Vocational")).toEqual({ name: "Vocational", entered: "term_grade", marks: "number", counts: true });
    expect(draft.calendar.week[6]).toBe("weekend");
    expect(draft.calendar.weekChanges).toEqual([{ from: "2026-11-16", to: "2027-03-31", week: ["weekend", "working", "half_day", "working", "working", "working", "weekend"] }]);
    expect(draft.calendar.days).toEqual([
      { from: "2026-08-15", to: "2026-08-15", dayType: "holiday", name: "Independence Day" },
      { from: "2026-10-20", to: "2026-10-28", dayType: "holiday", name: "Diwali break", check: true },
      { from: "2026-12-24", to: "2026-12-24", dayType: "half_day", name: "Christmas Eve", check: true },
    ]);
    expect(draft.subjects).toContain("Urdu");
    expect(draft.typeOf["Computer"]).toBe("Vocational");
    expect(draft.classes[0]!.electives).toEqual(["Art"]);
    expect(draft.classes.map((c) => [c.order, c.noPassFail ?? false])).toEqual([[1, true], [2, false]]);
    expect(draft.terms.map((t) => [t.startDate, t.endDate, t.weightage])).toEqual([
      ["2026-04-01", "2026-09-30", 40],
      ["2026-10-01", "2027-03-31", 60],
    ]);
    expect(draft.grading.bands.map((b) => [b.gradeLabel, b.minMarks])).toEqual([["Good", 50], ["Low", 0]]);
    expect({ ...draft.passRule, mustPass: [...draft.passRule.mustPass].sort() }).toEqual({ name: "Our rule", percent: 40, minSubjects: 5, overallPercent: 35, mustPass: ["English", "Urdu"], failingGrades: ["Low"], grace: { perSubject: 3, total: 5 }, absentFailsPaper: false, exemptLeavesFullMarks: false });
    expect(draft.board).toBe("state_wb"); // its own, not the other branch's

    const out = await setupTemplateService.applyTemplate(w.b, w.admin, draft);
    expect(out).toMatchObject({ classes: 2, sections: 4, terms: 2, gradingScale: true, passRule: true, calendar: true });
    const [rule] = (await resultSetupService.listPassRules(w.b)).filter((x) => x.isActive);
    const must = await db.select({ name: subjects.name }).from(subjects).where(and(eq(subjects.schoolId, w.b.schoolId!), inArray(subjects.id, rule!.mustPassSubjectIds)));
    expect(must.map((x) => x.name).sort()).toEqual(["English", "Urdu"]);
    const [first] = await db.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, w.b.schoolId!), eq(classes.numericOrder, 1)));
    expect((await resultSetupService.listClassDefaults(w.b, w.bYear)).filter((d) => d.noPassFail).map((d) => d.classId)).toEqual([first!.id]);
    expect(rule).toMatchObject({ name: "Our rule", minSubjects: 5, failingGrades: ["Low"], absentFailsPaper: false, exemptLeavesFullMarks: false });
    expect((await db.select({ board: schools.board }).from(schools).where(eq(schools.id, w.b.schoolId!)))[0]!.board).toBe("state");
    const [week] = await db.select().from(attendanceWeekPatterns).where(eq(attendanceWeekPatterns.schoolId, w.b.schoolId!));
    expect(week!.weekdays[6]).toBe("weekend");
    const days = await db.select({ date: academicCalendar.date, type: academicCalendar.dayType }).from(academicCalendar).where(eq(academicCalendar.schoolId, w.b.schoolId!));
    expect(days).toHaveLength(365);
    expect(days.find((d) => d.date === "2026-10-22")?.type).toBe("holiday");
    // Tuesdays: a full day before the change, a half day after it.
    expect(["2026-11-10", "2026-11-17"].map((x) => days.find((d) => d.date === x)?.type)).toEqual(["working", "half_day"]);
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
    const { draft } = await setupCopyService.draftFrom(w.b, w.a.schoolId!, true);
    expect(draft.fees).toMatchObject({ dueDay: 10, months: [0, 3, 9] });
    const [theirs] = draft.fees.plans;
    expect(theirs).toMatchObject({ className: "Class 1", sections: [] });
    expect(theirs!.lines.find((l) => l.type === "Annual")).toMatchObject({ frequency: "term_wise", amount: 2000, periods: null });
    expect(theirs!.lines.find((l) => l.type === "Tuition")?.periods).toEqual([900, null, null, 900, null, null, null, null, null, 1100, null, null]);
    // The due date somebody set by hand comes too; the late fee that has ended doesn't.
    expect(theirs!.lines.find((l) => l.type === "Tuition")?.dueDates?.[3]).toBe("2026-07-20");
    expect(draft.fees.lateFee).toBeNull();
    // Someone who can't read fees there gets the blank starter instead.
    expect((await setupCopyService.draftFrom(w.b, w.a.schoolId!, false)).draft.fees.plans).toEqual([]);

    // One typed by hand for the class that had none.
    draft.fees.plans.push({ className: "Class 2", name: "Class 2 fees", sections: [], lines: [{ type: "Tuition", frequency: "monthly", whoPays: "everyone", amount: 950.5, periods: null }] });
    expect(await setupFeesService.applyFees(w.b, w.admin, { ...draft, fees: { ...draft.fees, on: false } })).toEqual({ feeTypes: 0, plans: 0, skipped: [] });
    const out = await setupFeesService.applyFees(w.b, w.admin, draft);
    expect(out).toEqual({ feeTypes: 2, plans: 2, skipped: [] });
    const [plan] = await db.select().from(feeStructures).where(eq(feeStructures.schoolId, w.b.schoolId!));
    expect(plan!.academicYearId).toBe(w.bYear);
    expect(plan!.billingStartedAt).toBeNull();
    const periods = await db
      .select({ head: feeHeads.name, key: feeLinePeriods.periodKey, amount: feeLinePeriods.amount, edited: feeLinePeriods.amountEdited, plan: feeStructures.name, due: feeLinePeriods.dueDate, school: feeHeads.schoolId })
      .from(feeLinePeriods)
      .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
      .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
      .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
      .where(eq(feeLinePeriods.schoolId, w.b.schoolId!))
      .orderBy(asc(feeLinePeriods.startDate));
    expect(periods.every((p) => p.school === w.b.schoolId)).toBe(true);
    expect(periods.filter((p) => p.head === "Tuition" && p.plan === "Class 1 fees").map((p) => [p.key, p.amount, p.due])).toEqual([
      ["2026-04", "900.00", "2026-04-10"],
      ["2026-07", "900.00", "2026-07-20"],
      ["2027-01", "1100.00", "2027-01-10"],
    ]);
    expect(periods.filter((p) => p.edited).map((p) => p.key)).toEqual(["2027-01"]);
    // The typed one charges the same months the school does.
    expect(periods.filter((p) => p.plan === "Class 2 fees").map((p) => [p.key, p.amount])).toEqual([["2026-04", "950.50"], ["2026-07", "950.50"], ["2027-01", "950.50"]]);
    const ours = await db.select({ id: terms.id }).from(terms).where(eq(terms.academicYearId, w.bYear)).orderBy(asc(terms.sequenceNumber));
    expect(periods.filter((p) => p.head === "Annual").map((p) => p.key)).toEqual(ours.map((t) => `term:${t.id}`));
    expect((await feesBillingService.getSessionSettings(w.b, w.bYear)).chargedMonths).toEqual(["2026-04", "2026-07", "2027-01"]);

    const again = await setupFeesService.applyFees(w.b, w.admin, draft);
    expect(again).toEqual({ feeTypes: 0, plans: 0, skipped: [{ name: "Class 1", why: "has_plan" }, { name: "Class 2", why: "has_plan" }] });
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

  it("brings over how the other branch makes its final result", async () => {
    const made = await db.select({ id: terms.id }).from(terms).where(eq(terms.academicYearId, w.aYear)).orderBy(terms.sequenceNumber);
    const save = (choice: "average" | "one_only" | "add_up", ids: string[]) =>
      resultSetupService.saveSetup(w.a, w.admin, {
        academicYearId: w.aYear, forClassId: null, kind: "final", termId: null, examId: null, choice,
        lines: ids.map((termId) => ({ sources: [{ termId }], best: null, partNames: null, subjectIds: null, weight: null, mustPass: false })),
        display: "full_marks", rankBy: "percent", rankTies: "competition", showRank: true, passRuleId: null, noPassFail: false,
        final: { whenFailed: "not_promoted", compartmentMaxSubjects: null, minAttendancePercent: null },
      });
    const read = async () => {
      const { draft, left } = await setupCopyService.draftFrom(w.b, w.a.schoolId!, false);
      return { by: draft.finalBy, weights: draft.terms.map((t) => t.weightage), lost: left.includes("How the final result is made.") };
    };
    const [first, last] = made.map((t) => t.id) as [string, string];
    expect(await read()).toEqual({ by: "weighted", weights: [40, 60], lost: false });
    await save("average", [first, last]);
    expect(await read()).toEqual({ by: "average", weights: [50, 50], lost: false });
    await save("one_only", [last]);
    expect(await read()).toEqual({ by: "last", weights: [50, 50], lost: false });
    await save("one_only", [first]);
    expect(await read()).toEqual({ by: "weighted", weights: [100, 0], lost: false });
    // A way the draft has no answer for is left for later, and said.
    await save("add_up", [first, last]);
    expect(await read()).toEqual({ by: "later", weights: [50, 50], lost: true });
  }, 60_000);

  it("never reads another organisation's branch", async () => {
    const other = await organizationService.createOrganization({ name: `${RUN}-x`, legalName: "X", slug: `${RUN}-x` });
    const x = await branch(other.id, "Other trust", "OT", "2026-04-01", "2027-03-31");
    await expect(setupCopyService.draftFrom(x.scope, w.a.schoolId!, true)).rejects.toThrow("not found");
    expect(await setupCopyService.listSources(other.id, [w.a.schoolId!])).toEqual([]);
  });
});
