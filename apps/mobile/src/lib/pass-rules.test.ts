import { emptyRuleForm, formOf, gradeChoices, olderRuleLine, parseRuleForm, ruleLines } from "./pass-rules";
import type { PassRule } from "./pass-rules";

const icse: PassRule = {
  id: "r1",
  name: "ICSE Class 9",
  subjectPassPercent: "33.00",
  minSubjects: 5,
  mustPassSubjectIds: ["eng"],
  failingGrades: [],
  overallPercentMin: null,
  grace: { perSubject: "5.00", total: "10.00" },
  absentFailsPaper: true,
  exemptLeavesFullMarks: true,
  isActive: true,
};

describe("pass rules", () => {
  it("reads a rule in plain lines", () => {
    expect(ruleLines(icse, (id) => (id === "eng" ? "English" : null))).toEqual([
      "Pass a subject at 33%",
      "Pass at least 5 subjects",
      "Must pass English",
      "Grace up to 5 a subject, 10 in all",
    ]);
  });

  it("says a school's older rule in words", () => {
    expect(olderRuleLine({ minSubjectsToPass: null, graceMarksAllowed: true, maxGracePerSubject: "5.00", maxGraceTotal: "15.00" })).toBe("pass every subject; grace up to 5 a subject, 15 in all");
    expect(olderRuleLine({ minSubjectsToPass: 5, graceMarksAllowed: false, maxGracePerSubject: null, maxGraceTotal: null })).toBe("pass in 5 subjects");
  });

  it("round-trips a saved rule through the form", () => {
    const parsed = parseRuleForm(formOf(icse));
    expect(parsed).toEqual({ ok: true, value: { ...icse, id: undefined, isActive: undefined, subjectPassPercent: "33", grace: { perSubject: "5", total: "10" } } as never });
  });

  it("refuses a nameless rule, a bad percent, a count of zero and grace above its total", () => {
    const form = { ...emptyRuleForm(), subjectPassPercent: "133", everySubject: false, minSubjects: "0", graceOn: true, gracePerSubject: "5", graceTotal: "3" };
    const parsed = parseRuleForm(form);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors).sort()).toEqual(["grace", "minSubjects", "name", "subjectPassPercent"]);
  });

  it("offers the scales' grades as they're written, and keeps one no scale has now", () => {
    const scales = [
      { isActive: true, bands: [{ gradeLabel: "Good" }, { gradeLabel: "Low" }] },
      { isActive: true, bands: [{ gradeLabel: "A" }, { gradeLabel: "Low" }] },
      { isActive: false, bands: [{ gradeLabel: "Old" }] },
    ];
    expect(gradeChoices(scales, ["Low", "E"])).toEqual(["Good", "Low", "A", "E"]);
    const parsed = parseRuleForm({ ...emptyRuleForm(), name: "Grades", failingGrades: ["Low"] });
    expect(parsed.ok && parsed.value.failingGrades).toEqual(["Low"]);
  });
});
