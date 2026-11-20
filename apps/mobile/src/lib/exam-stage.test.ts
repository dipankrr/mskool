import {
  byDay,
  paperReady,
  paperState,
  ruleProblem,
  stageBeads,
  studentOutcome,
  tally,
} from "./exam-stage";

const subj = (subjectId: string, over: Partial<Parameters<typeof studentOutcome>[1][number]> = {}) => ({
  subjectId,
  finalMarks: "50.00",
  maxMarks: "80.00",
  graceMarksApplied: "0.00",
  isPassed: true,
  isAbsent: false,
  isExempted: false,
  countsTowardResult: true,
  ...over,
});

describe("paper readiness", () => {
  const row = { scheduleId: "p", sectionId: "a", students: 30, entered: 30, verified: 12 };
  it("needs checking only when the exam asks", () => {
    expect(paperReady(row, false)).toBe(true);
    expect(paperReady(row, true)).toBe(false);
  });
  it("names the state, including unwritten papers", () => {
    expect(paperState(row, { checkMarks: true, written: true })).toBe("entered");
    expect(paperState(row, { checkMarks: false, written: true })).toBe("checked");
    expect(paperState({ ...row, entered: 3 }, { checkMarks: true, written: true })).toBe("partial");
    expect(paperState({ ...row, entered: 0 }, { checkMarks: true, written: true })).toBe("notStarted");
    expect(paperState(row, { checkMarks: true, written: false })).toBe("notWritten");
  });
});

describe("stage beads", () => {
  it("lights Exam days and Marks together when marks open early", () => {
    const beads = stageBeads({ status: "marks_entry", unwritten: true, examDaysPct: 86, marksPct: 34, resultsPct: 0, publishedPct: 0, anyPublished: false });
    expect(beads.map((b) => b.kind)).toEqual(["done", "nowIndigo", "now", "todo", "todo"]);
  });
  it("moves to Published once a class is out", () => {
    const beads = stageBeads({ status: "under_verification", unwritten: false, examDaysPct: 100, marksPct: 100, resultsPct: 67, publishedPct: 66, anyPublished: true });
    expect(beads.map((b) => b.kind)).toEqual(["done", "done", "done", "done", "now"]);
  });
});

describe("why a result is what it is", () => {
  it("names a rule the exam cannot meet (SECT-TEST: 5 subjects, 2 papers)", () => {
    const out = studentOutcome(
      { isPassed: false, subjectsFailed: [], passPolicySnapshot: { minSubjectsToPass: 5, mandatoryPassSubjectIds: [] } },
      [subj("m"), subj("p")],
    );
    expect(out).toEqual({ kind: "fail", reason: { kind: "rule", needed: 5, counted: 2 } });
  });
  it("fails on a must-pass paper missed", () => {
    const out = studentOutcome(
      { isPassed: false, subjectsFailed: ["m"], passPolicySnapshot: { mandatoryPassSubjectIds: ["m"] } },
      [subj("m", { isAbsent: true, isPassed: false, finalMarks: null }), subj("p")],
    );
    expect(out).toEqual({ kind: "fail", reason: { kind: "mustPassAbsent", subjectId: "m" } });
  });
  it("is compartment when allowed and within the cap", () => {
    const policy = { compartmentAllowed: true, maxSubjectsForCompartment: 2, mandatoryPassSubjectIds: [] };
    expect(studentOutcome({ isPassed: false, subjectsFailed: ["h", "s"], passPolicySnapshot: policy }, [subj("h"), subj("s")]))
      .toEqual({ kind: "compartment", subjectIds: ["h", "s"] });
    expect(studentOutcome({ isPassed: false, subjectsFailed: ["a", "b", "c"], passPolicySnapshot: policy }, []))
      .toEqual({ kind: "fail", reason: { kind: "tooMany", failed: 3, cap: 2 } });
  });
  it("says how much grace", () => {
    const out = studentOutcome(
      { isPassed: true, subjectsFailed: [], passPolicySnapshot: null },
      [subj("sci", { finalMarks: "27.00", graceMarksApplied: "3.00" })],
    );
    expect(out).toEqual({ kind: "grace", subjectId: "sci", grace: 3, before: 24 });
  });
  it("counts outcomes", () => {
    expect(tally([{ kind: "pass" }, { kind: "compartment", subjectIds: [] }, { kind: "absent", subjectIds: [] }, { kind: "none" }]))
      .toEqual({ pass: 1, compartment: 1, fail: 0, absent: 1, total: 3 });
  });
});

describe("rule problems", () => {
  it("warns when the rule needs more subjects than count", () => {
    expect(ruleProblem([{ minSubjectsToPass: 5 }], ["a", "b"])).toEqual({ kind: "needsMore", needed: 5, counted: 2 });
    expect(ruleProblem([{ minSubjectsToPass: 2 }], ["a", "b"])).toBeNull();
  });
});

describe("byDay", () => {
  it("groups and orders by date", () => {
    const days = byDay([{ examDate: "2026-11-07" }, { examDate: "2026-11-06T00:00:00Z" }, { examDate: "2026-11-07" }]);
    expect(days.map((d) => [d.date, d.papers.length])).toEqual([["2026-11-06", 1], ["2026-11-07", 2]]);
  });
});
