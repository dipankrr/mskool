import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft, type FinalBy } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  attendancePolicies,
  classes,
  classResultDefaults,
  classSubjectMappings,
  feeLinePeriods,
  feeStructures,
  gradingScales,
  passRules,
  scopeNodes,
  sections,
  subjects,
  terms,
  timetables,
  user,
} from "@repo/db/schema";
import { academicService, organizationService, resultSetupService, setupFeesService, setupService, setupTemplateService } from "@repo/services";
import { and, count, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * "Create all of it" (ADR-087): a template draft becomes classes, sections,
 * subjects, class subjects, terms, a grading scale and a pass rule. It merges:
 * what the school already has is kept, and a second run creates nothing.
 */
const RUN = `st-${randomUUID().slice(0, 8)}`;
type Scope = Parameters<typeof setupTemplateService.applyTemplate>[0];
const w = {} as { scope: Scope; schoolId: string; yearId: string; adminId: string };
const session = { startDate: "2026-04-01", endDate: "2027-03-31" };

const n = async (table: typeof classes | typeof subjects | typeof terms | typeof gradingScales | typeof passRules) =>
  (await db.select({ c: count() }).from(table).where(eq(table.schoolId, w.schoolId)))[0]!.c;

beforeAll(async () => {
  const org = await organizationService.createOrganization({ name: RUN, legalName: `${RUN} Trust`, slug: RUN });
  const school = await organizationService.createSchool(org.id, { name: "Template School", legalName: "Template School", code: "TPL", board: "cbse" });
  w.schoolId = school.id;
  w.scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as Scope;
  const [year] = await db
    .insert(academicYears)
    .values({
      organizationId: org.id,
      schoolId: school.id,
      name: "2026-27",
      ...session,
      originalEndDate: session.endDate,
      isCurrent: true,
      status: "active",
    })
    .returning();
  w.yearId = year!.id;
  const [admin] = await db
    .insert(user)
    .values({ id: `admin-${RUN}`, name: "Admin", email: `${RUN}@setup-template.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    .returning();
  w.adminId = admin!.id;
  // The school already has one class of its own, named its own way, at Class 6's position.
  await academicService.createClass(w.scope, { name: "VI", numericOrder: 6 });
});

describe("Create all of it", () => {
  const plain = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 8, sectionsPerClass: 2 }, session);
  // A new class and the one the school already had (VI) have no pass or fail.
  const draft = { ...plain, classes: plain.classes.map((c) => (c.order === 1 || c.order === 6 ? { ...c, noPassFail: true } : c)) };

  it("creates the draft, keeping the class the school already had", async () => {
    const out = await setupTemplateService.applyTemplate(w.scope, w.adminId, draft);
    expect(out.classes).toBe(7); // Class 1–8 minus the existing VI
    expect(out.sections).toBe(16);
    expect(out.terms).toBe(2);
    expect(out.gradingScale).toBe(true);
    expect(out.passRule).toBe(true);
    expect(out.classSubjects).toBe(draft.classes.reduce((a, c) => a + c.subjects.length, 0));

    const six = await db.select().from(classes).where(and(eq(classes.schoolId, w.schoolId), eq(classes.numericOrder, 6)));
    expect(six).toHaveLength(1);
    expect(six[0]!.name).toBe("VI");
    // Sections are in the authorization tree (hard rule 12).
    const secs = await db.select({ id: sections.id }).from(sections).where(eq(sections.academicYearId, w.yearId));
    const nodes = await db.select({ c: count() }).from(scopeNodes).where(and(eq(scopeNodes.type, "section"), eq(scopeNodes.schoolId, w.schoolId)));
    expect(nodes[0]!.c).toBe(secs.length);
    expect(await n(terms)).toBe(2);
  });

  it("puts the 40/60 weights on the final result, not on the terms' fee share", async () => {
    const made = await db.select({ id: terms.id, share: terms.weightage }).from(terms).where(eq(terms.academicYearId, w.yearId)).orderBy(terms.sequenceNumber);
    expect(made.map((t) => t.share)).toEqual(["50.00", "50.00"]);
    const final = await resultSetupService.getSetup(w.scope, { academicYearId: w.yearId, forClassId: null, kind: "final", termId: null, examId: null });
    expect(final?.choice).toBe("weighted");
    expect(final?.lines.map((l) => [l.sources[0], Number(l.weight)])).toEqual([
      [{ termId: made[0]!.id }, 40],
      [{ termId: made[1]!.id }, 60],
    ]);
    const defaults = await resultSetupService.listClassDefaults(w.scope, w.yearId);
    expect(defaults.find((d) => d.classId === null)?.passRuleId).toBeTruthy();
    const none = await db.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, w.schoolId), inArray(classes.numericOrder, [1, 6])));
    expect(defaults.filter((d) => d.noPassFail).map((d) => d.classId).sort()).toEqual(none.map((c) => c.id).sort());
  });

  it("a second run creates nothing", async () => {
    const before = { classes: await n(classes), subjects: await n(subjects) };
    const out = await setupTemplateService.applyTemplate(w.scope, w.adminId, draft);
    expect(out).toEqual({ classes: 0, sections: 0, subjects: 0, classSubjects: 0, terms: 0, gradingScale: false, passRule: false, calendar: false });
    expect(await n(classes)).toBe(before.classes);
    expect(await n(subjects)).toBe(before.subjects);
    const maps = await db.select({ c: count() }).from(classSubjectMappings).where(eq(classSubjectMappings.academicYearId, w.yearId));
    expect(maps[0]!.c).toBe(draft.classes.reduce((a, c) => a + c.subjects.length, 0));
    expect(await n(gradingScales)).toBe(1);
    expect(await n(passRules)).toBe(1);
  });

  it("the hub sees the classes, sections, subjects and terms as done", async () => {
    const status = await setupService.getStatus(w.scope);
    const state = Object.fromEntries(status.steps.map((s) => [s.key, s.state]));
    expect(state["session.classes"]).toBe("done");
    expect(state["session.sections"]).toBe("done");
    expect(state["session.classSubjects"]).toBe("done");
    expect(state["session.terms"]).toBe("done");
    expect(state["exams.grading"]).toBe("done");
    expect(state["session.calendar"]).toBe("done");
  });

  it("skipping a step settles it, and starting over clears skips and answers", async () => {
    const state = async (key: string) => (await setupService.getStatus(w.scope)).steps.find((s) => s.key === key)?.state;
    expect(["todo", "next"]).toContain(await state("school.details"));
    await setupService.skip(w.scope, w.adminId, { step: "school.details" });
    expect(await state("school.details")).toBe("skip");
    await setupService.unskip(w.scope, { step: "school.details" });
    expect(["todo", "next"]).toContain(await state("school.details"));
    await expect(setupService.skip(w.scope, w.adminId, { step: "session.create" })).rejects.toThrow();

    await setupService.saveAnswers(w.scope, w.adminId, { answers: { oldDues: "yes", feesCollected: "yes" }, onMskoolFrom: "2026-12-15" });
    const mid = await setupService.getStatus(w.scope);
    expect(mid.midYear).toBe(true);
    expect(mid.session?.onMskoolFrom).toBe("2026-12-15");
    await setupService.setHidden(w.scope, true);
    expect((await setupService.getStatus(w.scope)).hidden).toBe(true);

    await setupService.skip(w.scope, w.adminId, { step: "school.details" });
    await setupService.startOver(w.scope);
    const over = await setupService.getStatus(w.scope);
    expect(over.answered).toBe(false);
    expect(over.steps.find((s) => s.key === "school.details")?.state).not.toBe("skip");
    expect(over.steps.find((s) => s.key === "session.classes")?.state).toBe("done");
  });

  it("reads who marks and the timetable from the records, and remembers what was looked over", async () => {
    const step = async (key: string) => (await setupService.getStatus(w.scope)).steps.find((s) => s.key === key)!;
    expect(await step("golive.whoMarks")).toMatchObject({ counted: true, fact: "Each section's own teachers" });
    await setupService.skip(w.scope, w.adminId, { step: "golive.defaults" });
    expect(await step("golive.defaults")).toMatchObject({ state: "done", fact: "You looked these over" });
    expect(await step("people.timetable")).toMatchObject({ later: true, counted: false });

    const own = { organizationId: w.scope.organizationId, schoolId: w.schoolId };
    await db.insert(attendancePolicies).values({ ...own, whoMarks: "timetable" });
    expect(await step("golive.whoMarks")).toMatchObject({ state: "done", fact: "Whoever the timetable says" });
    expect(await step("people.timetable")).toMatchObject({ later: false, counted: true });
    const table = { ...own, academicYearId: w.yearId, setup: {} as never };
    await db.insert(timetables).values({ ...table, status: "draft" });
    expect((await step("people.timetable")).fact).toBe("Started, not published yet");
    await db.insert(timetables).values({ ...table, status: "published", effectiveFrom: "2026-12-20", publishedAt: new Date() });
    expect((await step("people.timetable")).state).toBe("done");

    await db.delete(timetables).where(eq(timetables.schoolId, w.schoolId));
    await db.delete(attendancePolicies).where(eq(attendancePolicies.schoolId, w.schoolId));
    await setupService.unskip(w.scope, { step: "golive.defaults" });
  });

  it("checks the draft's terms only when it will write them", async () => {
    const bad = { ...draft, terms: [{ name: "Term 1", startDate: "2026-03-01", endDate: "2026-09-30", weightage: 100 }] };
    // This school has its own terms, so the draft's are never written.
    expect((await setupTemplateService.applyTemplate(w.scope, w.adminId, bad)).terms).toBe(0);
    const { scope } = await emptySchool("No terms", "NOT");
    await expect(setupTemplateService.applyTemplate(scope, w.adminId, bad)).rejects.toThrow(/inside the session/);
  });
});

/** Another branch with this session and nothing else in it. */
async function emptySchool(name: string, code: string) {
  const { organizationId } = w.scope;
  const school = await organizationService.createSchool(organizationId, { name, legalName: name, code, board: "cbse" });
  const [year] = await db
    .insert(academicYears)
    .values({ organizationId, schoolId: school.id, name: "2026-27", ...session, originalEndDate: session.endDate, isCurrent: true, status: "active" })
    .returning();
  return { scope: { organizationId, schoolId: school.id, classId: null, sectionId: null } as Scope, yearId: year!.id };
}

describe("a school that started on its own", () => {
  it("numbers its classes its own way: subjects land on the right ones, and fees follow", async () => {
    const { scope, yearId } = await emptySchool("Own numbers", "OWN");
    for (const [i, name] of ["Nursery", "LKG", "UKG", "Class I"].entries()) await academicService.createClass(scope, { name, numericOrder: i + 1 });
    const draft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: -3, to: 2, sectionsPerClass: 1 }, session);
    draft.calendar = { ...draft.calendar, weekChanges: [], days: [{ from: "2026-09-12", to: "2026-09-21", dayType: "exam_day", name: "Exams" }] };
    draft.fees = {
      ...draft.fees,
      on: true,
      types: [{ name: "Tuition", category: "regular", frequency: "monthly", whoPays: "everyone" }, { name: "Never", category: "regular", frequency: "monthly", whoPays: "everyone" }],
      plans: [
        {
          className: "Class 2",
          name: "Class 2 fees",
          sections: [],
          lines: [
            { type: "Tuition", frequency: "monthly", whoPays: "everyone", amount: 700, periods: null },
            // Every month switched off: it charges nothing, not its amount every month.
            { type: "Never", frequency: "monthly", whoPays: "everyone", amount: 50, periods: Array.from({ length: 12 }, () => null) },
          ],
        },
      ],
    };
    const out = await setupTemplateService.applyTemplate(scope, w.adminId, draft);
    expect(out.classes).toBe(1);
    const rows = await db.select({ name: classes.name, order: classes.numericOrder }).from(classes).where(eq(classes.schoolId, scope.schoolId!)).orderBy(classes.numericOrder);
    expect(rows.map((r) => [r.name, r.order])).toEqual([["Nursery", 1], ["LKG", 2], ["UKG", 3], ["Class I", 4], ["Class 2", 5]]);
    const lkg = await db
      .select({ subject: subjects.name })
      .from(classSubjectMappings)
      .innerJoin(classes, eq(classes.id, classSubjectMappings.classId))
      .innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId))
      .where(and(eq(classSubjectMappings.academicYearId, yearId), eq(classes.name, "LKG")));
    expect(lkg.map((x) => x.subject).sort()).toEqual([...draft.classes.find((c) => c.name === "LKG")!.subjects].sort());

    // 13 and 20 September 2026 are Sundays inside the exams.
    const days = await db.select({ date: academicCalendar.date, type: academicCalendar.dayType }).from(academicCalendar).where(eq(academicCalendar.schoolId, scope.schoolId!));
    const type = (d: string) => days.find((x) => x.date === d)?.type;
    expect(["2026-09-12", "2026-09-13", "2026-09-14", "2026-09-20", "2026-09-21"].map(type)).toEqual(["exam_day", "weekend", "exam_day", "weekend", "exam_day"]);

    expect(await setupFeesService.applyFees(scope, w.adminId, draft)).toMatchObject({ plans: 1, skipped: [] });
    const [plan] = await db.select({ name: classes.name }).from(feeStructures).innerJoin(classes, eq(classes.id, feeStructures.classId)).where(eq(feeStructures.schoolId, scope.schoolId!));
    expect(plan!.name).toBe("Class 2");
    const amounts = await db.select({ amount: feeLinePeriods.amount }).from(feeLinePeriods).where(eq(feeLinePeriods.schoolId, scope.schoolId!));
    expect(amounts).toHaveLength(12);
    expect(new Set(amounts.map((a) => a.amount))).toEqual(new Set(["700.00"]));
  });

  it("a finished term left out of the final result: what counts is saved, and its marks aren't asked for", async () => {
    const final = async (weights: number[], code: string, finalBy?: FinalBy) => {
      const { scope, yearId } = await emptySchool(`Left out ${code}`, code);
      await setupService.saveAnswers(scope, w.adminId, { answers: { oldDues: "no", examHeld: "yes" }, onMskoolFrom: "2027-01-10" });
      const answers = { ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 1, sectionsPerClass: 1, ...(weights.length === 3 ? { exams: "three_terms" as const } : {}) };
      const draft = buildTemplateDraft(answers, session);
      await setupTemplateService.applyTemplate(scope, w.adminId, { ...draft, ...(finalBy ? { finalBy } : {}), terms: draft.terms.map((t, i) => ({ ...t, weightage: weights[i]! })) });
      const made = await db.select({ id: terms.id }).from(terms).where(eq(terms.academicYearId, yearId)).orderBy(terms.sequenceNumber);
      const setup = await resultSetupService.getSetup(scope, { academicYearId: yearId, forClassId: null, kind: "final", termId: null, examId: null });
      const step = (await setupService.getStatus(scope)).steps.find((x) => x.key === "before.termOneMarks");
      return {
        choice: setup?.choice,
        lines: setup?.lines.map((l) => [made.findIndex((m) => "termId" in l.sources[0]! && m.id === l.sources[0].termId), l.weight === null ? null : Number(l.weight)]),
        step: [step?.state, step?.fact],
      };
    };
    const [two, last, three, both] = [await final([0, 100], "LO1"), await final([100, 0], "LO2"), await final([0, 40, 60], "LO3"), await final([40, 60], "LO4")];
    expect(two).toEqual({ choice: "one_only", lines: [[1, null]], step: ["def", "Left out of the final result: Term 1"] });
    // The term that counts isn't the last one: it must still be the one that counts.
    expect(last).toMatchObject({ choice: "one_only", lines: [[0, null]], step: ["wait", expect.any(String)] });
    // Terms 1 and 2 are both over by 10 January and only the first is left out: Term 2 still needs its marks.
    expect(three).toMatchObject({ choice: "weighted", lines: [[1, 40], [2, 60]], step: ["wait", expect.any(String)] });
    expect(both).toMatchObject({ choice: "weighted", lines: [[0, 40], [1, 60]], step: ["wait", expect.any(String)] });
    // The other answers. Weights left over from before the switch don't matter.
    const [average, some, lastOnly, later] = [await final([30, 30, 50], "LO5", "average"), await final([0, 50, 50], "LO6", "average"), await final([30, 30, 50], "LO7", "last"), await final([40, 60], "LO8", "later")];
    expect(average).toMatchObject({ choice: "average", lines: [[0, null], [1, null], [2, null]] });
    expect(some).toMatchObject({ choice: "average", lines: [[1, null], [2, null]] });
    expect(lastOnly).toMatchObject({ choice: "one_only", lines: [[2, null]], step: ["def", expect.stringContaining("Term 1")] });
    expect(later.choice).toBeUndefined();
  }, 60_000);

  it("a Create that stopped halfway is finished by creating again", async () => {
    const { scope, yearId } = await emptySchool("Halfway", "HLF");
    const draft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 1, sectionsPerClass: 1 }, session);
    // What a stop after the first term, and after the pass rule itself, leaves behind.
    const [one] = draft.terms;
    await db.insert(terms).values({ organizationId: scope.organizationId, schoolId: scope.schoolId!, academicYearId: yearId, name: one!.name, startDate: one!.startDate, endDate: one!.endDate, sequenceNumber: 1, weightage: "50.00" });
    await setupTemplateService.applyTemplate(scope, w.adminId, draft);
    await db.delete(classResultDefaults).where(eq(classResultDefaults.schoolId, scope.schoolId!));

    const out = await setupTemplateService.applyTemplate(scope, w.adminId, draft);
    expect(out).toMatchObject({ terms: 0, passRule: false });
    const made = await db.select({ name: terms.name }).from(terms).where(eq(terms.academicYearId, yearId)).orderBy(terms.sequenceNumber);
    expect(made.map((t) => t.name)).toEqual(draft.terms.map((t) => t.name));
    const final = await resultSetupService.getSetup(scope, { academicYearId: yearId, forClassId: null, kind: "final", termId: null, examId: null });
    expect(final?.lines.map((l) => Number(l.weight))).toEqual([40, 60]);
    const [rule] = (await resultSetupService.listPassRules(scope)).filter((x) => x.isActive);
    expect((await resultSetupService.listClassDefaults(scope, yearId)).find((d) => d.classId === null)?.passRuleId).toBe(rule!.id);
  });
});
