import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  classSubjectMappings,
  gradingScales,
  passRules,
  scopeNodes,
  sections,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import { academicService, organizationService, setupService, setupTemplateService } from "@repo/services";
import { and, count, eq } from "drizzle-orm";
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
  const draft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 8, sectionsPerClass: 2 }, session);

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

  it("a second run creates nothing", async () => {
    const before = { classes: await n(classes), subjects: await n(subjects) };
    const out = await setupTemplateService.applyTemplate(w.scope, w.adminId, draft);
    expect(out).toEqual({ classes: 0, sections: 0, subjects: 0, classSubjects: 0, terms: 0, gradingScale: false, passRule: false });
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
  });

  it("refuses terms outside the session", async () => {
    const bad = { ...draft, terms: [{ name: "Term 1", startDate: "2026-03-01", endDate: "2026-09-30", weightage: 100 }] };
    await expect(setupTemplateService.applyTemplate(w.scope, w.adminId, bad)).rejects.toThrow(/inside the session/);
  });
});
