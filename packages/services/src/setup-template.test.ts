import { describe, expect, it } from "vitest";

import { moveFees } from "./setup-copy.service";

import { DEFAULT_TEMPLATE_ANSWERS, GRADING_PRESETS, boardOfSchool, buildTemplateDraft, passRuleName, schoolBoardOf, gradingProblem, classKey, coversDay, fitPeriods, matchClasses, moveTerms, placeClasses, sameDayIn, shiftDate, templateDraftSchema, termsFor } from "@repo/contracts/setup-template";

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
    expect(gradingProblem([b("A", 60), b("A ", 0)])).toBe("duplicate");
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

describe("matching a draft's classes to the school's own", () => {
  const row = (name: string, order: number) => ({ id: name, name, order });
  const want = (name: string, order: number) => ({ name, order });

  it("knows one class written several ways, and never goes by number alone", () => {
    expect(["Class 1", "Grade I", "1st", " STD 1 "].map(classKey)).toEqual(["1", "1", "1", "1"]);
    // Numbered from Nursery = 1: LKG sits at 2, and is not Class 2.
    const own = [row("Nursery", 1), row("LKG", 2), row("UKG", 3), row("Class I", 4)];
    const { match, fresh, moves } = placeClasses(own, [want("LKG", -2), want("Class 1", 1), want("Class 2", 2)]);
    expect([...match]).toEqual([["LKG", "LKG"], ["Class 1", "Class I"]]);
    expect(fresh).toEqual([{ name: "Class 2", order: 5 }]);
    expect(moves).toEqual([]);
  });

  it("takes each of the school's classes once, the exact name first", () => {
    const m = matchClasses([row("I", 1), row("Class 1", 2)], [want("Class 1", 1), want("Grade 1", 2)]);
    expect([...m]).toEqual([["Class 1", "Class 1"], ["Grade 1", "I"]]);
  });

  it("makes room in the middle by moving the later ones up", () => {
    const { fresh, moves } = placeClasses([row("Class 1", 1), row("Class 3", 2)], [want("Class 2", 2)]);
    expect(fresh).toEqual([{ name: "Class 2", order: 2 }]);
    expect(moves).toEqual([{ id: "Class 3", order: 3 }]);
  });

  it("puts Play Group before Nursery", () => {
    expect(placeClasses([row("Nursery", -3), row("Class 10", 10)], [want("Play Group", 11)]).fresh).toEqual([{ name: "Play Group", order: -4 }]);
  });
});

describe("dates and months in another session", () => {
  const april = { startDate: "2026-04-01", endDate: "2027-03-31" };
  const january = { startDate: "2027-01-01", endDate: "2027-12-31" };

  it("keeps a holiday on its own date whenever the session starts", () => {
    expect(sameDayIn("2026-12-25", january)).toBe("2027-12-25");
    expect(sameDayIn("2027-01-26", april)).toBe("2027-01-26");
  });

  it("an exam range leaves the Sundays inside it off; a holiday and a single day don't", () => {
    const exams = { from: "2026-09-12", to: "2026-09-20", dayType: "exam_day" };
    expect(coversDay(exams, "2026-09-13", false)).toBe(false);
    expect(coversDay(exams, "2026-09-14", true)).toBe(true);
    expect(coversDay({ ...exams, dayType: "holiday" }, "2026-09-13", false)).toBe(true);
    expect(coversDay({ ...exams, from: "2026-09-13", to: "2026-09-13" }, "2026-09-13", false)).toBe(true);
  });

  it("a fee taken twice a year never becomes one taken every month", () => {
    const twice = Array.from({ length: 12 }, (_, i) => (i === 5 || i === 11 ? 300 : null));
    expect(fitPeriods(twice, 14, 300)).toEqual([...twice, null, null]);
    expect(fitPeriods([500, 500, null], 5, 500)).toEqual([500, 500, null, 500, 500]);
    expect(fitPeriods([500, 500, 500], 2, 500)).toEqual([500, 500]);
  });

  it("free months and twice-a-year fees keep their calendar month", () => {
    const line = (periods: (number | null)[]) => ({ type: "Fee", frequency: "monthly" as const, whoPays: "everyone" as const, amount: 300, periods });
    const exam = Array.from({ length: 12 }, (_, i) => (i === 5 || i === 11 ? 300 : null)); // September and March
    const fees = {
      on: true, dueDay: 10, lateFee: null, types: [],
      months: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], // all but May
      plans: [{ className: "Class 1", name: "x", sections: [], lines: [line(exam)] }],
    };
    const out = moveFees(fees, april, january);
    expect(out.months).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11]);
    expect(out.plans[0]!.lines[0]!.periods!.flatMap((p, i) => (p === null ? [] : [i]))).toEqual([2, 8]);
  });

  it("a short session gets terms that fit inside it", () => {
    const short = { startDate: "2026-11-15", endDate: "2027-03-31" };
    for (const t of termsFor("two_terms", short)) expect(t.startDate >= short.startDate && t.endDate <= short.endDate && t.startDate < t.endDate).toBe(true);
    expect(termsFor("two_terms", april).map((t) => t.startDate)).toEqual(["2026-04-01", "2026-10-01"]);
  });
});

describe("grades a scale can and can't hold", () => {
  const band = (gradeLabel: string, minMarks: number, gradePoint: number | null = null) => ({ gradeLabel, minMarks, gradePoint, descriptor: "" });
  it("allows a grade for full marks, and A beside a", () => {
    expect(gradingProblem([band("A*", 100), band("A", 50), band("a", 0)])).toBeNull();
  });
  it("catches what the database would refuse", () => {
    expect(gradingProblem([band("A", 33.333), band("B", 0)])).toBe("decimals");
    expect(gradingProblem([band("A", 50, 100), band("B", 0)])).toBe("point");
  });
  it("english typed as the second language is the English already there", () => {
    const d = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, secondLanguage: "english" }, session);
    expect(d.subjects.filter((x) => x.toLowerCase() === "english")).toEqual(["English"]);
  });
});
