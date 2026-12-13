import { describe, expect, it } from "vitest";

import { DEFAULT_TEMPLATE_ANSWERS, GRADING_PRESETS, boardOfSchool, buildTemplateDraft, passRuleName, schoolBoardOf, gradingProblem, moveTerms, shiftDate, templateDraftSchema, termsFor } from "@repo/contracts/setup-template";

const session = { startDate: "2026-04-01", endDate: "2027-03-31" };

describe("school templates", () => {
  it("the default draws Nursery to Class 10 with two sections each", () => {
    const d = buildTemplateDraft(DEFAULT_TEMPLATE_ANSWERS, session);
    expect(d.classes.map((c) => c.name)).toEqual([
      "Nursery", "LKG", "UKG", "Class 1", "Class 2", "Class 3", "Class 4", "Class 5", "Class 6", "Class 7", "Class 8", "Class 9", "Class 10",
    ]);
    expect(d.classes.every((c) => c.sections.join() === "A,B")).toBe(true);
  });

  it("a third language goes only into the classes the school names, and is never assumed", () => {
    const d = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, thirdLanguage: { name: "Bengali", from: 6, to: 8 } }, session);
    const by = Object.fromEntries(d.classes.map((c) => [c.name, c.subjects]));
    expect(by["Class 7"]).toContain("Bengali");
    expect(by["Class 5"]).not.toContain("Bengali");
    expect(by["Class 9"]).not.toContain("Bengali");
    expect(buildTemplateDraft(DEFAULT_TEMPLATE_ANSWERS, session).subjects).not.toContain("Sanskrit");
  });

  it("the second language is the school's own, or none", () => {
    const urdu = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, secondLanguage: "Urdu" }, session);
    expect(urdu.subjects).toContain("Urdu");
    expect(urdu.subjects).not.toContain("Hindi");
    const none = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, secondLanguage: " " }, session);
    expect(none.subjects.slice(0, 2)).toEqual(["English", "Mathematics"]);
    expect(none.subjects.every((s) => s.trim() && !s.includes("\u0000"))).toBe(true);
  });

  it("every board's draft is one the server accepts, and every preset scale covers 0 to 100", () => {
    for (const board of ["cbse", "icse", "state_wb", "other"] as const) {
      expect(templateDraftSchema.safeParse(buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, board, to: 12 }, session)).success).toBe(true);
    }
    for (const p of Object.values(GRADING_PRESETS)) expect(gradingProblem(p.bands)).toBeNull();
  });

  it("Classes 11 and 12 get their streams as electives, and only the streams picked", () => {
    const d = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 10, to: 12, streams: ["commerce", "arts"] }, session);
    const eleven = d.classes.find((c) => c.name === "Class 11")!;
    expect(eleven.subjects).toEqual(["English", "Accountancy", "Business Studies", "Economics", "Mathematics", "History", "Political Science", "Geography"]);
    expect(eleven.electives).toEqual(eleven.subjects.slice(1));
    expect(d.classes[0]!.electives).toBeUndefined();
  });

  it("reads every board a school can have, and writes back only what it knows", () => {
    expect(["cbse", "icse", "state", "ib", "unaffiliated", undefined].map(boardOfSchool)).toEqual(["cbse", "icse", "state_wb", "other", "other", "cbse"]);
    expect((["cbse", "icse", "state_wb", "other"] as const).map(schoolBoardOf)).toEqual(["cbse", "icse", "state", null]);
  });

  it("names a pass rule after its mark until the school names it", () => {
    expect(passRuleName({ name: " ", percent: 40 })).toBe("Pass at 40%");
    expect(passRuleName({ name: "", percent: null })).toBe("Pass each paper");
    expect(passRuleName({ name: "Ours", percent: 40 })).toBe("Ours");
  });

  it("names what is wrong with a grading scale", () => {
    const b = (gradeLabel: string, minMarks: number) => ({ gradeLabel, minMarks, gradePoint: null, descriptor: "" });
    expect(gradingProblem([b("A", 60), b("B", 60), b("C", 0)])).toBe("order");
    expect(gradingProblem([b("A", 60), b("a", 0)])).toBe("duplicate");
    expect(gradingProblem([b("A", 60), b("B", 30)])).toBe("zero");
    expect(gradingProblem([])).toBe("empty");
  });

  it("the subject list is every subject any class studies, once", () => {
    const d = buildTemplateDraft(DEFAULT_TEMPLATE_ANSWERS, session);
    expect(new Set(d.subjects).size).toBe(d.subjects.length);
    for (const c of d.classes) for (const s of c.subjects) expect(d.subjects).toContain(s);
  });

  it("terms cover the session with no gaps, and weightages sum to 100", () => {
    for (const p of ["two_terms", "three_terms", "half_annual"] as const) {
      const t = termsFor(p, session);
      expect(t[0]!.startDate).toBe(session.startDate);
      expect(t.at(-1)!.endDate).toBe(session.endDate);
      expect(t.reduce((a, x) => a + x.weightage, 0)).toBe(100);
    }
    expect(termsFor("two_terms", session).map((t) => [t.startDate, t.endDate])).toEqual([
      ["2026-04-01", "2026-09-30"],
      ["2026-10-01", "2027-03-31"],
    ]);
  });

  it("a copied branch's terms move into this branch's session", () => {
    const last = { startDate: "2025-04-01", endDate: "2026-03-31" };
    expect(shiftDate("2025-10-01", last, session)).toBe("2026-10-01");
    expect(shiftDate("2028-02-29", { startDate: "2027-04-01" }, { startDate: "2026-04-01" })).toBe("2027-02-28");
    const terms = [
      { name: "Half-yearly", startDate: "2025-04-01", endDate: "2025-09-20", weightage: 30 },
      { name: "Annual", startDate: "2025-09-21", endDate: "2026-03-31", weightage: 70 },
    ];
    expect(moveTerms(terms, last, session)).toEqual([
      { name: "Half-yearly", startDate: "2026-04-01", endDate: "2026-09-20", weightage: 30 },
      { name: "Annual", startDate: "2026-09-21", endDate: "2027-03-31", weightage: 70 },
    ]);
    // Terms that overlap there still overlap here: shown, not swapped for made-up ones.
    const clash = [terms[0]!, { ...terms[1]!, startDate: "2025-09-01" }];
    expect(moveTerms(clash, last, session).map((x) => x.name)).toEqual(["Half-yearly", "Annual"]);
    // A six-month session can't hold them: two even terms instead.
    expect(moveTerms(terms, last, { startDate: "2026-04-01", endDate: "2026-09-30" })).toHaveLength(2);
  });

  it("from and to can be given either way round", () => {
    const d = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 12, to: 9 }, session);
    expect(d.classes.map((c) => c.order)).toEqual([9, 10, 11, 12]);
  });
});
