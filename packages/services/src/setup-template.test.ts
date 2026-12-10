import { describe, expect, it } from "vitest";

import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft, termsFor } from "@repo/contracts/setup-template";

const session = { startDate: "2026-04-01", endDate: "2027-03-31" };

describe("school templates", () => {
  it("the default draws Nursery to Class 10 with two sections each", () => {
    const d = buildTemplateDraft(DEFAULT_TEMPLATE_ANSWERS, session);
    expect(d.classes.map((c) => c.name)).toEqual([
      "Nursery", "LKG", "UKG", "Class 1", "Class 2", "Class 3", "Class 4", "Class 5", "Class 6", "Class 7", "Class 8", "Class 9", "Class 10",
    ]);
    expect(d.classes.every((c) => c.sections.join() === "A,B")).toBe(true);
  });

  it("the third language goes only into Classes 6 to 8", () => {
    const d = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, thirdLanguage: "bengali" }, session);
    const by = Object.fromEntries(d.classes.map((c) => [c.name, c.subjects]));
    expect(by["Class 7"]).toContain("Bengali");
    expect(by["Class 5"]).not.toContain("Bengali");
    expect(by["Class 9"]).not.toContain("Bengali");
    const none = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, thirdLanguage: "none" }, session);
    expect(none.subjects).not.toContain("Sanskrit");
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

  it("from and to can be given either way round", () => {
    const d = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 12, to: 9 }, session);
    expect(d.classes.map((c) => c.order)).toEqual([9, 10, 11, 12]);
  });
});
