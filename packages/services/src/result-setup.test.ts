import { describe, expect, it } from "vitest";
import type { SaveResultSetupInput } from "@repo/contracts";
import { checkSetup, methodOf } from "./result-setup-rules";

const Y = "11111111-1111-4111-8111-111111111111";
const T = "22222222-2222-4222-8222-222222222222";
const E1 = "33333333-3333-4333-8333-333333333331";
const E2 = "33333333-3333-4333-8333-333333333332";
const E3 = "33333333-3333-4333-8333-333333333333";

const base = (o: Partial<SaveResultSetupInput>): SaveResultSetupInput => ({
  academicYearId: Y,
  forClassId: null,
  kind: "term",
  termId: T,
  examId: null,
  choice: "one_only",
  lines: [{ sources: [{ examId: E1 }], best: null, partNames: null, weight: null, mustPass: false }],
  display: "full_marks",
  rankBy: "percent",
  rankTies: "competition",
  showRank: true,
  passRuleId: null,
  noPassFail: false,
  final: null,
  ...o,
});
const line = (examId: string, weight: string | null = null) => ({ sources: [{ examId }], best: null, partNames: null, weight, mustPass: false });

describe("checkSetup", () => {
  it("accepts the defaults' shape", () => {
    expect(checkSetup(base({}))).toEqual([]);
  });

  it("weights must add up to 100", () => {
    expect(checkSetup(base({ choice: "weighted", lines: [line(E1, "20"), line(E2, "80")] }))).toEqual([]);
    expect(checkSetup(base({ choice: "weighted", lines: [line(E1, "20"), line(E2, "70")] }))).toEqual(["The weights add up to 90, not 100."]);
    expect(checkSetup(base({ choice: "weighted", lines: [line(E1, "20"), line(E2)] }))).toContain("Every source needs its weight.");
  });

  it("lines for some subjects add up to 100 on their own (Class 11 sciences vs the rest)", () => {
    const PHY = "44444444-4444-4444-8444-444444444444";
    const part = (examId: string, p: string, weight: string) => ({ ...line(examId, weight), partNames: [p], subjectIds: [PHY] });
    const sci = [part(E1, "Theory", "14"), part(E2, "Theory", "21"), part(E3, "Theory", "35"), part(E3, "Practical", "30")];
    const rest = [line(E1, "14"), line(E2, "21"), line(E3, "65")];
    expect(checkSetup(base({ choice: "custom", lines: [...sci, ...rest] }))).toEqual([]);
    expect(checkSetup(base({ choice: "custom", lines: [...sci, line(E1, "14"), line(E3, "65")] }))).toEqual(["The weights for every other subject add up to 79, not 100."]);
    expect(checkSetup(base({ choice: "weighted", lines: [{ ...line(E1, "20"), subjectIds: [PHY] }, line(E2, "80")] }))).toContain("Only Lines can be limited to some subjects.");
  });

  it("average and add up have no weights", () => {
    expect(checkSetup(base({ choice: "average", lines: [line(E1), line(E2)] }))).toEqual([]);
    expect(checkSetup(base({ choice: "add_up", lines: [line(E1, "50"), line(E2, "50")] }))).toContain("'Add up' has no weights.");
  });

  it("best N needs more sources than N", () => {
    const best = (n: number) => base({ choice: "best_n", lines: [{ sources: [{ examId: E1 }, { examId: E2 }, { examId: E3 }], best: n, partNames: null, weight: null, mustPass: false }] });
    expect(checkSetup(best(2))).toEqual([]);
    expect(checkSetup(best(3))).toContain("'Best N' picks more sources than N.");
  });

  it("a term is made from exams, the final needs its settings", () => {
    expect(checkSetup(base({ lines: [{ sources: [{ termId: T }], best: null, partNames: null, weight: null, mustPass: false }] }))).toContain("A term result is made from exams.");
    const final = base({ kind: "final", termId: null, lines: [{ sources: [{ termId: T }], best: null, partNames: null, weight: null, mustPass: false }] });
    expect(checkSetup(final)).toContain("The final result needs its 'when failed' setting.");
    expect(checkSetup({ ...final, final: { whenFailed: "compartment", compartmentMaxSubjects: null, minAttendancePercent: null } })).toContain("Compartment needs the most subjects allowed.");
    expect(checkSetup({ ...final, final: { whenFailed: "compartment", compartmentMaxSubjects: 2, minAttendancePercent: "75" } })).toEqual([]);
  });

  it("no source twice, and not a rule and No pass/fail together", () => {
    expect(checkSetup(base({ choice: "average", lines: [line(E1), line(E1)] }))).toContain("The same exam or term is picked twice.");
    expect(checkSetup(base({ noPassFail: true, passRuleId: Y }))).toContain("Pick a pass rule or No pass/fail, not both.");
  });

  it("an exam result is that exam alone", () => {
    expect(checkSetup(base({ kind: "exam", termId: null, examId: E1 }))).toEqual([]);
    expect(checkSetup(base({ kind: "exam", termId: null, examId: E2 }))).toContain("An exam result is that exam alone.");
  });

  it("custom lines: all weighted or none", () => {
    const th = { sources: [{ examId: E1 }], best: null, partNames: ["Theory"], weight: "70", mustPass: false };
    const pr = { sources: [{ examId: E1 }], best: null, partNames: ["Practical"], weight: "30", mustPass: false };
    // The same exam on two lines is fine for different parts (Annual Theory, Annual Practical).
    expect(checkSetup(base({ choice: "custom", lines: [th, pr] }))).toEqual([]);
    expect(checkSetup(base({ choice: "custom", lines: [th, { ...th, weight: "30" }] }))).toContain("The same exam or term is picked twice.");
    expect(checkSetup(base({ choice: "custom", lines: [th, { ...pr, weight: null }] }))).toContain("Give every line a weight, or none.");
  });
});

describe("methodOf", () => {
  it("maps the five choices", () => {
    expect(methodOf({ choice: "weighted", lines: [] })).toBe("weighted");
    expect(methodOf({ choice: "average", lines: [] })).toBe("weighted");
    expect(methodOf({ choice: "best_n", lines: [] })).toBe("weighted");
    expect(methodOf({ choice: "add_up", lines: [] })).toBe("add_up");
    expect(methodOf({ choice: "one_only", lines: [] })).toBe("add_up");
  });
});
