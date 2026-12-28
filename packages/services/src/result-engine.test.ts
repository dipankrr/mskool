import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  computeResult,
  linesForChoice,
  type EngineInput,
  type JoinChoice,
  type LineDef,
  type MarkCell,
  type PassRule,
  type ResultDef,
  type Sitting,
  type StudentInput,
  type SubjectDef,
} from "./result-engine";

/**
 * The result engine against the rules page (docs/design/exam-result-rules.md):
 * its three worked examples, the board cases read from KVS 2025-26, ICSE 2027
 * and ISC 2027, and every edge rule the page names. Pure — no database.
 */

const h = (n: number) => BigInt(Math.round(n * 100));
const M = (n: number): MarkCell => ({ kind: "marks", value: h(n) });
const G = (grade: string): MarkCell => ({ kind: "grade", grade });
const ABSENT: MarkCell = { kind: "absent" };
const EXEMPT: MarkCell = { kind: "exempt" };
const MEDICAL: MarkCell = { kind: "medical" };

/** A paper: parts as [partId, max, pass?, mustPass?]; one cell per part. */
function sit(parts: [string, number, number?, boolean?][], cells: Record<string, MarkCell>, overlays?: Sitting["overlays"]): Sitting {
  return {
    parts: parts.map(([partId, max, pass, mustPass]) => ({ partId, maxMarks: h(max), passMarks: pass === undefined ? h(max * 0.33) : h(pass), mustPass: !!mustPass })),
    cells: new Map(Object.entries(cells)),
    ...(overlays ? { overlays } : {}),
  };
}
/** The usual single-part written paper out of `max`, pass 33%. */
const paper = (got: number | MarkCell, max = 100) => sit([["w", max]], { w: typeof got === "number" ? M(got) : got });

function subj(subjectId: string, o: Partial<SubjectDef> = {}): SubjectDef {
  return { subjectId, counts: true, marks: "number", parts: [{ partId: "w", mustPassOnOwn: false }], ...o };
}
function rule(o: Partial<PassRule> = {}): PassRule {
  return {
    subjectPassPercent: null,
    minSubjects: null,
    mustPassSubjectIds: [],
    failingGrades: [],
    overallPercentMin: null,
    grace: null,
    absentFailsPaper: true,
    exemptLeavesFullMarks: true,
    ...o,
  };
}
function result(resultId: string, kind: ResultDef["kind"], join: JoinChoice | { method: ResultDef["method"]; lines: LineDef[] }, o: Partial<ResultDef> = {}): ResultDef {
  const shape = "kind" in join ? linesForChoice(join) : join;
  return { resultId, kind, ...shape, passRule: rule(), display: "full_marks", rank: { by: "percent", ties: "competition" }, final: null, ...o };
}
const examResult = (examId: string, o: Partial<ResultDef> = {}) => result(`exam:${examId}`, "exam", { kind: "one_only", source: { exam: examId } }, o);
function student(studentId: string, subjects: string[], sittings: Record<string, Record<string, Sitting>>, o: Partial<StudentInput> = {}): StudentInput {
  return {
    studentId,
    sectionId: "A",
    stream: null,
    subjects: new Set(subjects),
    sittings: new Map(Object.entries(sittings).map(([e, s]) => [e, new Map(Object.entries(s))])),
    ...o,
  };
}
function run(results: ResultDef[], subjects: SubjectDef[], students: StudentInput[], target: string) {
  const input: EngineInput = { results: new Map(results.map((r) => [r.resultId, r])), subjects, students, defaultScale: null };
  return computeResult(input, target);
}
const sub = (row: ReturnType<typeof run>[number], id: string) => row.subjects.find((s) => s.subjectId === id)!;

// ---------------------------------------------------------------------------

describe("worked example A: Class 6 Maths, Term 1", () => {
  const sittings = { ut1: { maths: paper(32, 40) }, hy: { maths: sit([["w", 80], ["int", 20]], { w: M(52), int: M(18) }) } };
  const s = [student("a", ["maths"], sittings)];
  const subjects = [subj("maths", { parts: [{ partId: "w", mustPassOnOwn: false }, { partId: "int", mustPassOnOwn: false }] })];

  it("weighted 20/80 gives 72 out of 100", () => {
    const t1 = result("t1", "term", { kind: "weighted", weights: [{ source: { exam: "ut1" }, weight: h(20) }, { source: { exam: "hy" }, weight: h(80) }] });
    const m = sub(run([t1], subjects, s, "t1")[0]!, "maths");
    expect(m.percent).toBe(h(72));
    expect([m.marks, m.fullMarks]).toEqual([h(72), h(100)]);
    expect(m.passed).toBe(true);
  });

  it("add up gives 102 / 140 = 72.86%", () => {
    const t1 = result("t1", "term", { kind: "add_up", sources: [{ exam: "ut1" }, { exam: "hy" }] });
    const m = sub(run([t1], subjects, s, "t1")[0]!, "maths");
    expect([m.marks, m.fullMarks, m.percent]).toEqual([h(102), h(140), h(72.86)]);
  });

  it("the default (last exam only) gives 70 / 100", () => {
    const t1 = result("t1", "term", { kind: "one_only", source: { exam: "hy" } });
    expect(sub(run([t1], subjects, s, "t1")[0]!, "maths").marks).toBe(h(70));
  });
});

describe("worked example B: ICSE Class 9 final", () => {
  const subjects: SubjectDef[] = [
    subj("eng", { combine: { members: ["lang", "lit"], method: "average" } }),
    subj("lang", { partOf: "eng" }),
    subj("lit", { partOf: "eng" }),
    subj("hin"),
    subj("hcg"),
    subj("mat"),
    subj("sci", { combine: { members: ["phy", "che", "bio"], method: "average" } }),
    subj("phy", { partOf: "sci" }),
    subj("che", { partOf: "sci" }),
    subj("bio", { partOf: "sci" }),
    subj("cta"),
    subj("supw", { counts: false, marks: "grade" }),
  ];
  const takes = ["lang", "lit", "hin", "hcg", "mat", "phy", "che", "bio", "cta", "supw"];
  const icse = rule({ minSubjects: 5, mustPassSubjectIds: ["eng", "supw"], failingGrades: ["E"] });
  const t1 = result("t1", "term", { kind: "one_only", source: { exam: "e1" } }, { passRule: icse });
  const t2 = result("t2", "term", { kind: "one_only", source: { exam: "e2" } }, { passRule: icse });
  const final = (o: Partial<NonNullable<ResultDef["final"]>> = {}) =>
    result("final", "final", { kind: "weighted", weights: [{ source: { result: "t1" }, weight: h(40) }, { source: { result: "t2" }, weight: h(60) }] }, {
      passRule: icse,
      final: { whenFailed: { kind: "not_promoted" }, minAttendance: h(75), lastClass: false, ...o },
    });
  const riya = (supw = "B", attendance = 82) =>
    student("riya", takes, {
      e1: { lang: paper(20), lit: paper(30), hin: paper(58), hcg: paper(50), mat: paper(35), phy: paper(45), che: paper(28), bio: paper(50), cta: paper(70) },
      e2: { lang: paper(40), lit: paper(50), hin: paper(61), hcg: paper(58), mat: paper(26), phy: paper(45), che: paper(28), bio: paper(50), cta: paper(70), supw: sit([["g", 0, 0]], { g: G(supw) }) },
    }, { attendancePercent: h(attendance) });

  it("matches the table and promotes", () => {
    const r = run([t1, t2, final()], subjects, [riya()], "final")[0]!;
    expect(sub(r, "eng").percent).toBe(h(37));
    expect(sub(r, "hin").percent).toBe(h(59.8));
    expect(sub(r, "hcg").percent).toBe(h(54.8));
    expect(sub(r, "mat").percent).toBe(h(29.6));
    expect(sub(r, "mat").passed).toBe(false);
    expect(sub(r, "sci").percent).toBe(h(41));
    expect(sub(r, "sci").passed).toBe(true);
    expect(sub(r, "che").counts).toBe(false);
    expect(sub(r, "supw").grade).toBe("B");
    expect(r.outcome).toBe("promoted");
  });

  it("English passes cumulatively although Term 1 failed", () => {
    const term1 = run([t1, t2, final()], subjects, [riya()], "t1")[0]!;
    expect(sub(term1, "eng").passed).toBe(false);
    expect(sub(run([t1, t2, final()], subjects, [riya()], "final")[0]!, "eng").passed).toBe(true);
  });

  it("SUPW E is not promoted", () => {
    expect(run([t1, t2, final()], subjects, [riya("E")], "final")[0]!.outcome).toBe("not_promoted");
  });

  it("attendance 70% is not promoted, unless the principal overrides", () => {
    expect(run([t1, t2, final()], subjects, [riya("B", 70)], "final")[0]!.outcome).toBe("not_promoted_attendance");
    const over = { ...riya("B", 70), attendanceOverride: true };
    expect(run([t1, t2, final()], subjects, [over], "final")[0]!.outcome).toBe("promoted");
  });

  it("only the combined subject counts toward the total", () => {
    const r = run([t1, t2, final()], subjects, [riya()], "final")[0]!;
    // eng 37 + hin 59.8 + hcg 54.8 + mat 29.6 + sci 41 + cta 70 = 292.2 of 600
    expect([r.total, r.fullMarks]).toEqual([h(292.2), h(600)]);
  });
});

describe("worked example C: Class 11 Physics, theory and practical pass on their own", () => {
  const physics = subj("phy", { parts: [{ partId: "th", mustPassOnOwn: true }, { partId: "pr", mustPassOnOwn: true }] });
  const line = (exam: string, part: string, weight: number): LineDef => ({ sources: [{ exam }], best: null, parts: [part], weight: h(weight), mustPass: false });

  it("a weak PT doesn't fail the year: 50.95, theory 38.5%", () => {
    const final = result("final", "final", { method: "weighted", lines: [line("pt", "th", 14), line("hy", "th", 21), line("an", "th", 35), line("an", "pr", 30)] }, {
      final: { whenFailed: { kind: "compartment", maxSubjects: 1 }, minAttendance: null, lastClass: false },
    });
    const s = student("a", ["phy"], {
      pt: { phy: sit([["th", 40]], { th: M(8) }) },
      hy: { phy: sit([["th", 70]], { th: M(28) }) },
      an: { phy: sit([["th", 70], ["pr", 30]], { th: M(31.5), pr: M(24) }) },
    });
    const r = run([final], [physics], [s], "final")[0]!;
    expect(sub(r, "phy").percent).toBe(h(50.95));
    // Shown as 50.95 / 100, not on the Theory paper's 70.
    expect([sub(r, "phy").marks, sub(r, "phy").fullMarks]).toEqual([h(50.95), h(100)]);
    expect(sub(r, "phy").passed).toBe(true);
    expect(r.outcome).toBe("promoted");
  });

  it("theory 15% over the year fails Physics despite 40.5 overall", () => {
    const final = result("final", "final", { kind: "average", sources: [{ exam: "t1" }, { exam: "t2" }] }, {
      final: { whenFailed: { kind: "compartment", maxSubjects: 1 }, minAttendance: null, lastClass: false },
    });
    const s = student("a", ["phy"], {
      t1: { phy: sit([["th", 70], ["pr", 30]], { th: M(7), pr: M(30) }) },
      t2: { phy: sit([["th", 70], ["pr", 30]], { th: M(14), pr: M(30) }) },
    });
    const r = run([final], [physics], [s], "final")[0]!;
    expect(sub(r, "phy").percent).toBe(h(40.5));
    expect(sub(r, "phy").failedParts).toEqual(["th"]);
    expect(sub(r, "phy").passed).toBe(false);
    expect(r.outcome).toBe("compartment");
  });
});

describe("board cases", () => {
  it("KVS 6-8 term with the periodic test on its own day: 75 pass", () => {
    const parts = [{ partId: "sea", mustPassOnOwn: false }, { partId: "nb", mustPassOnOwn: false }, { partId: "w", mustPassOnOwn: false }];
    const t = result("t", "term", { kind: "weighted", weights: [{ source: { exam: "pt" }, weight: h(10) }, { source: { exam: "te" }, weight: h(90) }] });
    const s = student("a", ["m"], {
      pt: { m: paper(12, 40) },
      te: { m: sit([["sea", 5], ["nb", 5], ["div", 10], ["mdp", 10], ["w", 60]], { sea: M(4), nb: M(5), div: M(9), mdp: M(9), w: M(45) }) },
    });
    expect(sub(run([t], [subj("m", { parts })], [s], "t")[0]!, "m").percent).toBe(h(75));
  });

  it("CBSE 9: best 2 of 3 periodic tests → 5, internal 15, annual 80 = 33", () => {
    const final = result("f", "final", {
      method: "weighted",
      lines: [
        { sources: [{ exam: "pt1" }, { exam: "pt2" }, { exam: "pt3" }], best: 2, parts: null, weight: h(5), mustPass: false },
        { sources: [{ exam: "int" }], best: null, parts: null, weight: h(15), mustPass: false },
        { sources: [{ exam: "an" }], best: null, parts: null, weight: h(80), mustPass: false },
      ],
    });
    const s = student("a", ["m"], { pt1: { m: paper(0, 40) }, pt2: { m: paper(32, 40) }, pt3: { m: paper(32, 40) }, int: { m: paper(6, 15) }, an: { m: paper(23, 80) } });
    const m = sub(run([final], [subj("m")], [s], "f")[0]!, "m");
    expect(m.percent).toBe(h(33));
    expect(m.passed).toBe(true);
  });

  it("CBSE 9: failing two is compartment, three is not promoted", () => {
    const final = (n: number[]) => {
      const f = result("f", "final", { kind: "one_only", source: { exam: "an" } }, { final: { whenFailed: { kind: "compartment", maxSubjects: 2 }, minAttendance: null, lastClass: false } });
      const s = student("a", n.map((_, i) => `s${i}`), { an: Object.fromEntries(n.map((v, i) => [`s${i}`, paper(v)])) });
      return run([f], n.map((_, i) => subj(`s${i}`)), [s], "f")[0]!.outcome;
    };
    expect(final([20, 20, 70, 70, 70])).toBe("compartment");
    expect(final([20, 20, 20, 70, 70])).toBe("not_promoted");
  });

  it("ICSE 9: five of six including English promotes", () => {
    const ids = ["eng", "s1", "s2", "s3", "s4", "s5"];
    const f = result("f", "final", { kind: "one_only", source: { exam: "an" } }, { passRule: rule({ minSubjects: 5, mustPassSubjectIds: ["eng"] }), final: { whenFailed: { kind: "not_promoted" }, minAttendance: null, lastClass: false } });
    const marks = [60, 60, 60, 60, 60, 20];
    const s = student("a", ids, { an: Object.fromEntries(ids.map((id, i) => [id, paper(marks[i]!)])) });
    expect(run([f], ids.map((id) => subj(id)), [s], "f")[0]!.outcome).toBe("promoted");
    const engFails = student("a", ids, { an: Object.fromEntries(ids.map((id, i) => [id, paper(i === 0 ? 20 : 60)])) });
    expect(run([f], ids.map((id) => subj(id)), [engFails], "f")[0]!.outcome).toBe("not_promoted");
  });

  it("ISC 11: 34% fails at a 35% bar", () => {
    const f = result("f", "final", { kind: "one_only", source: { exam: "an" } }, { passRule: rule({ subjectPassPercent: h(35) }), final: { whenFailed: { kind: "not_promoted" }, minAttendance: null, lastClass: false } });
    expect(run([f], [subj("eng")], [student("a", ["eng"], { an: { eng: paper(34) } })], "f")[0]!.outcome).toBe("not_promoted");
  });

  it("Class 6 fails two and is promoted (no detention); Class 8 goes to re-exam", () => {
    const go = (whenFailed: NonNullable<ResultDef["final"]>["whenFailed"]) => {
      const f = result("f", "final", { kind: "one_only", source: { exam: "an" } }, { final: { whenFailed, minAttendance: null, lastClass: false } });
      const s = student("a", ["a", "b", "c"], { an: { a: paper(20), b: paper(20), c: paper(70) } });
      return run([f], [subj("a"), subj("b"), subj("c")], [s], "f")[0]!.outcome;
    };
    expect(go({ kind: "promote_anyway" })).toBe("promoted_needs_support");
    expect(go({ kind: "re_exam" })).toBe("re_exam");
  });
});

describe("pass ladder", () => {
  it("a failed unit test doesn't fail the term: 30 then 90 at 20/80 is 78, a pass", () => {
    const t = result("t", "term", { kind: "weighted", weights: [{ source: { exam: "ut" }, weight: h(20) }, { source: { exam: "fe" }, weight: h(80) }] });
    const m = sub(run([t], [subj("m")], [student("a", ["m"], { ut: { m: paper(30) }, fe: { m: paper(90) } })], "t")[0]!, "m");
    expect(m.percent).toBe(h(78));
    expect(m.passed).toBe(true);
  });

  it("inside an exam's own result, a failed must-pass part fails the subject", () => {
    const s = student("a", ["p"], { an: { p: sit([["th", 70, 23, true], ["pr", 30, 10, true]], { th: M(20), pr: M(30) }) } });
    const physics = subj("p", { parts: [{ partId: "th", mustPassOnOwn: false }, { partId: "pr", mustPassOnOwn: false }] });
    const p = sub(run([examResult("an")], [physics], [s], "exam:an")[0]!, "p");
    expect(p.percent).toBe(h(50));
    expect(p.passed).toBe(false);
    expect(p.failedParts).toEqual(["th"]);
  });

  it("school 1: every term must pass; school 2: only the last term", () => {
    const t1 = result("t1", "term", { kind: "one_only", source: { exam: "e1" } });
    const t2 = result("t2", "term", { kind: "one_only", source: { exam: "e2" } });
    const s = student("a", ["m"], { e1: { m: paper(20) }, e2: { m: paper(80) } });
    const final = (must: [boolean, boolean]) =>
      result("f", "final", { kind: "weighted", weights: [{ source: { result: "t1" }, weight: h(50), mustPass: must[0] }, { source: { result: "t2" }, weight: h(50), mustPass: must[1] }] }, {
        final: { whenFailed: { kind: "not_promoted" }, minAttendance: null, lastClass: false },
      });
    expect(run([t1, t2, final([true, true])], [subj("m")], [s], "f")[0]!.outcome).toBe("not_promoted");
    expect(run([t1, t2, final([false, true])], [subj("m")], [s], "f")[0]!.outcome).toBe("promoted");
  });

  it("a grade subject fails only on a failing grade, and only matters when must-pass", () => {
    const r = (g: string, must: boolean) => {
      const e = examResult("e", { passRule: rule({ failingGrades: ["E"], mustPassSubjectIds: must ? ["supw"] : [] }) });
      const s = student("a", ["m", "supw"], { e: { m: paper(80), supw: sit([["g", 0, 0]], { g: G(g) }) } });
      return run([e], [subj("m"), subj("supw", { counts: false, marks: "grade" })], [s], "exam:e")[0]!;
    };
    expect(r("E", true).passed).toBe(false);
    expect(r("E", false).passed).toBe(true);
    expect(sub(r("E", false), "supw").passed).toBe(false);
  });

  it("a grade subject typed in marks takes its grade from the scale, not a fail", () => {
    const e = examResult("e", { passRule: rule({ failingGrades: ["E"] }) });
    const s = student("a", ["m", "supw"], { e: { m: paper(80), supw: paper(90) } });
    const scale = [
      { minMarks: h(0), maxMarks: h(32.99), gradeLabel: "E", gradePoint: null },
      { minMarks: h(33), maxMarks: h(100), gradeLabel: "A", gradePoint: null },
    ];
    const r = run([e], [subj("m"), subj("supw", { counts: false, marks: "grade", scale })], [s], "exam:e")[0]!;
    expect(sub(r, "supw").grade).toBe("A");
    expect(sub(r, "supw").passed).toBe(true);
    expect(r.passed).toBe(true);
    // No scale to read the marks by: no verdict, never a fail.
    const bare = run([e], [subj("m"), subj("supw", { counts: false, marks: "grade" })], [s], "exam:e")[0]!;
    expect(sub(bare, "supw").passed).toBeNull();
  });

  it("overall percentage minimum", () => {
    const e = examResult("e", { passRule: rule({ overallPercentMin: h(40) }) });
    const s = student("a", ["a", "b"], { e: { a: paper(35), b: paper(40) } });
    const r = run([e], [subj("a"), subj("b")], [s], "exam:e")[0]!;
    expect(r.percent).toBe(h(37.5));
    expect(r.passed).toBe(false);
  });

  it("no pass rule: no pass or fail at all", () => {
    const e = examResult("e", { passRule: null });
    const r = run([e], [subj("a")], [student("a", ["a"], { e: { a: paper(10) } })], "exam:e")[0]!;
    expect([r.passed, sub(r, "a").passed]).toEqual([null, null]);
  });
});

describe("missing sources: late admission, section-limited papers, switched subjects", () => {
  const t = result("t", "term", { kind: "weighted", weights: [{ source: { exam: "ut" }, weight: h(20) }, { source: { exam: "hy" }, weight: h(80) }] });

  it("a student with no unit test sitting is scaled over the half-yearly alone", () => {
    const m = sub(run([t], [subj("m")], [student("late", ["m"], { hy: { m: paper(60) } })], "t")[0]!, "m");
    expect(m.percent).toBe(h(60));
  });

  it("absent is zero, not missing", () => {
    const m = sub(run([t], [subj("m")], [student("a", ["m"], { ut: { m: paper(ABSENT) }, hy: { m: paper(60) } })], "t")[0]!, "m");
    expect(m.percent).toBe(h(48));
  });

  it("a subject the student doesn't take shows nothing", () => {
    const r = run([t], [subj("m"), subj("hin")], [student("a", ["m"], { hy: { m: paper(60), hin: paper(90) } })], "t")[0]!;
    expect(r.subjects.map((s) => s.subjectId)).toEqual(["m"]);
  });

  it("a mid-year switch: Hindi counts on Term 2 only, Computer is dropped", () => {
    const t1 = result("t1", "term", { kind: "one_only", source: { exam: "e1" } });
    const t2 = result("t2", "term", { kind: "one_only", source: { exam: "e2" } });
    const f = result("f", "final", { kind: "weighted", weights: [{ source: { result: "t1" }, weight: h(40) }, { source: { result: "t2" }, weight: h(60) }] });
    const s = student("a", ["m", "hin"], { e1: { m: paper(50), comp: paper(70) }, e2: { m: paper(50), hin: paper(80) } });
    const r = run([t1, t2, f], [subj("m"), subj("comp"), subj("hin")], [s], "f")[0]!;
    expect(sub(r, "hin").percent).toBe(h(80));
    expect(r.subjects.some((x) => x.subjectId === "comp")).toBe(false);
  });

  it("an unentered cell scores zero and flags the result incomplete", () => {
    const r = run([examResult("e")], [subj("m")], [student("a", ["m"], { e: { m: paper({ kind: "missing" }) } })], "exam:e")[0]!;
    expect(r.incomplete).toBe(true);
  });
});

describe("full marks shown", () => {
  it("a 50-mark subject joined by weight stays out of 50", () => {
    const t = result("t", "term", { kind: "average", sources: [{ exam: "a" }, { exam: "b" }] });
    const c = sub(run([t], [subj("comp")], [student("x", ["comp"], { a: { comp: paper(40, 50) }, b: { comp: paper(40, 50) } })], "t")[0]!, "comp");
    expect([c.marks, c.fullMarks, c.percent]).toEqual([h(40), h(50), h(80)]);
  });

  it("different full marks take the largest: Maths 60/100 and 40/50 at 50-50 is 70 / 100", () => {
    const t = result("t", "term", { kind: "average", sources: [{ exam: "a" }, { exam: "b" }] });
    const m = sub(run([t], [subj("m")], [student("x", ["m"], { a: { m: paper(60) }, b: { m: paper(40, 50) } })], "t")[0]!, "m");
    expect([m.marks, m.fullMarks]).toEqual([h(70), h(100)]);
  });

  it("percent display shows every subject out of 100", () => {
    const t = result("t", "term", { kind: "average", sources: [{ exam: "a" }] }, { display: "percent" });
    const c = sub(run([t], [subj("comp")], [student("x", ["comp"], { a: { comp: paper(40, 50) } })], "t")[0]!, "comp");
    expect([c.marks, c.fullMarks]).toEqual([h(80), h(100)]);
  });
});

describe("exempt, medical, second chances", () => {
  it("exempt leaves full marks when the rule says so", () => {
    const s = student("a", ["m"], { e: { m: sit([["w", 80], ["pr", 20]], { w: M(60), pr: EXEMPT }) } });
    const parts = [{ partId: "w", mustPassOnOwn: false }, { partId: "pr", mustPassOnOwn: false }];
    expect(sub(run([examResult("e")], [subj("m", { parts })], [s], "exam:e")[0]!, "m").percent).toBe(h(75));
    const zero = examResult("e", { passRule: rule({ exemptLeavesFullMarks: false }) });
    expect(sub(run([zero], [subj("m", { parts })], [s], "exam:e")[0]!, "m").percent).toBe(h(60));
  });

  it("medical is zero until the retest replaces it", () => {
    const before = student("a", ["m"], { e: { m: paper(MEDICAL) } });
    expect(sub(run([examResult("e")], [subj("m")], [before], "exam:e")[0]!, "m").percent).toBe(0n);
    const after = student("a", ["m"], { e: { m: sit([["w", 100]], { w: MEDICAL }, [{ kind: "medical", cells: new Map([["w", M(64)]]) }]) } });
    expect(sub(run([examResult("e")], [subj("m")], [after], "exam:e")[0]!, "m").percent).toBe(h(64));
  });

  it("supplementary replaces, capped at the pass line when set", () => {
    const supp = (cap: boolean) => student("a", ["m"], { e: { m: sit([["w", 100]], { w: M(20) }, [{ kind: "supplementary", cells: new Map([["w", M(70)]]), capAtPass: cap }]) } });
    expect(sub(run([examResult("e")], [subj("m")], [supp(false)], "exam:e")[0]!, "m").percent).toBe(h(70));
    expect(sub(run([examResult("e")], [subj("m")], [supp(true)], "exam:e")[0]!, "m").percent).toBe(h(33));
  });

  it("improvement keeps the better total", () => {
    const imp = (n: number) => student("a", ["m"], { e: { m: sit([["w", 100]], { w: M(60) }, [{ kind: "improvement", cells: new Map([["w", M(n)]]) }]) } });
    expect(sub(run([examResult("e")], [subj("m")], [imp(72)], "exam:e")[0]!, "m").percent).toBe(h(72));
    expect(sub(run([examResult("e")], [subj("m")], [imp(50)], "exam:e")[0]!, "m").percent).toBe(h(60));
  });
});

describe("grace and manual adjustment", () => {
  it("grace rescues up to the pass line, within the caps", () => {
    const e = examResult("e", { passRule: rule({ grace: { perSubject: h(3), total: h(4) } }) });
    const r = run([e], [subj("a"), subj("b")], [student("x", ["a", "b"], { e: { a: paper(31), b: paper(31) } })], "exam:e")[0]!;
    expect([sub(r, "a").passed, sub(r, "b").passed]).toEqual([true, true]); // 2 + 2 needed, 4 total
    const tight = examResult("e", { passRule: rule({ grace: { perSubject: h(3), total: h(3) } }) });
    const t = run([tight], [subj("a"), subj("b")], [student("x", ["a", "b"], { e: { a: paper(31), b: paper(31) } })], "exam:e")[0]!;
    expect([sub(t, "a").passed, sub(t, "b").passed].filter(Boolean)).toHaveLength(1);
  });

  it("grace never pushes past the pass line", () => {
    const e = examResult("e", { passRule: rule({ grace: { perSubject: h(5), total: h(10) } }) });
    const a = sub(run([e], [subj("a")], [student("x", ["a"], { e: { a: paper(31) } })], "exam:e")[0]!, "a");
    expect(a.percent).toBe(h(33));
    expect(a.graceMarks).toBe(h(2));
  });

  it("a manual adjustment adds marks on the subject's full marks", () => {
    const s = student("x", ["a"], { e: { a: paper(40, 50) } }, { adjustments: new Map([["exam:e", new Map([["a", h(2)]])]]) });
    const a = sub(run([examResult("e")], [subj("a")], [s], "exam:e")[0]!, "a");
    expect([a.marks, a.percent]).toEqual([h(42), h(84)]);
  });
});

describe("ranks", () => {
  const people = [
    student("a", ["m"], { e: { m: paper(90) } }, { sectionId: "A", stream: "sci" }),
    student("b", ["m"], { e: { m: paper(80) } }, { sectionId: "B", stream: "com" }),
    student("c", ["m"], { e: { m: paper(80) } }, { sectionId: "A", stream: "sci" }),
    student("d", ["m"], { e: { m: paper(70) } }, { sectionId: "B", stream: "sci" }),
  ];

  it("competition ties 1, 2, 2, 4; by section and stream", () => {
    const rows = run([examResult("e")], [subj("m")], people, "exam:e");
    const r = Object.fromEntries(rows.map((x) => [x.studentId, x.ranks]));
    expect([r.a!.class, r.b!.class, r.c!.class, r.d!.class]).toEqual([1, 2, 2, 4]);
    expect([r.c!.section, r.d!.section]).toEqual([2, 2]);
    expect([r.a!.stream, r.c!.stream, r.d!.stream, r.b!.stream]).toEqual([1, 2, 3, 1]);
  });

  it("dense ties 1, 2, 2, 3", () => {
    const rows = run([examResult("e", { rank: { by: "percent", ties: "dense" } })], [subj("m")], people, "exam:e");
    expect(rows.map((x) => x.ranks.class)).toEqual([1, 2, 2, 3]);
  });
});

describe("more board cases", () => {
  it("KVS 6-8 term as one exam with six parts: 75 pass", () => {
    const ids = ["pt", "sea", "nb", "div", "mdp", "te"];
    const s = student("a", ["m"], {
      e: { m: sit([["pt", 40], ["sea", 5], ["nb", 5], ["div", 10], ["mdp", 10], ["te", 60]], { pt: M(12), sea: M(4), nb: M(5), div: M(9), mdp: M(9), te: M(45) }) },
    });
    // PT 40 marks count as 10: one part line per piece, weighted by its share.
    const line = (part: string, weight: number): LineDef => ({ sources: [{ exam: "e" }], best: null, parts: [part], weight: h(weight), mustPass: false });
    const t = result("t", "term", { method: "weighted", lines: [line("pt", 10), line("sea", 5), line("nb", 5), line("div", 10), line("mdp", 10), line("te", 60)] });
    const m = sub(run([t], [subj("m", { parts: ids.map((partId) => ({ partId, mustPassOnOwn: false })) })], [s], "t")[0]!, "m");
    expect(m.percent).toBe(h(75));
    expect(m.passed).toBe(true);
  });

  it("ICSE Science from three members 80 / 60 / 40 averages to 60", () => {
    const subjects = [subj("sci", { combine: { members: ["p", "c", "b"], method: "average" } }), subj("p", { partOf: "sci" }), subj("c", { partOf: "sci" }), subj("b", { partOf: "sci" })];
    const s = student("a", ["p", "c", "b"], { e: { p: paper(80), c: paper(60), b: paper(40) } });
    const r = run([examResult("e")], subjects, [s], "exam:e")[0]!;
    expect(sub(r, "sci").percent).toBe(h(60));
    expect([r.total, r.fullMarks]).toEqual([h(60), h(100)]);
  });

  it("combined by add up: 80 + 60 + 40 of 300 is 60%", () => {
    const subjects = [subj("sci", { combine: { members: ["p", "c", "b"], method: "add_up" } }), subj("p", { partOf: "sci" }), subj("c", { partOf: "sci" }), subj("b", { partOf: "sci" })];
    const s = student("a", ["p", "c", "b"], { e: { p: paper(80), c: paper(60), b: paper(40) } });
    const sci = sub(run([examResult("e")], subjects, [s], "exam:e")[0]!, "sci");
    expect([sci.marks, sci.fullMarks, sci.percent]).toEqual([h(180), h(300), h(60)]);
  });
});

describe("properties", () => {
  const t = result("t", "term", { kind: "weighted", weights: [{ source: { exam: "a" }, weight: h(30) }, { source: { exam: "b" }, weight: h(70) }] });
  const pct = (a: number, b: number) => sub(run([t], [subj("m")], [student("x", ["m"], { a: { m: paper(a) }, b: { m: paper(b) } })], "t")[0]!, "m").percent!;

  it("a higher mark never lowers the result, and it stays within 0-100", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 99 }), (a, b) => {
        const lo = pct(a, b);
        const hi = pct(a, b + 1);
        return hi >= lo && lo >= 0n && hi <= h(100);
      }),
      { numRuns: 200 },
    );
  });

  it("the same input always gives the same output", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), (a, b) => pct(a, b) === pct(a, b)), { numRuns: 50 });
  });
});

describe("a line for some subjects only", () => {
  it("brings a term grade from the exam that carries it without pulling that exam's marks into the term", () => {
    const t = result("t", "term", {
      method: "add_up",
      lines: [
        { sources: [{ exam: "hy" }], best: null, parts: null, weight: null, mustPass: false },
        { sources: [{ exam: "ut" }], best: null, parts: null, weight: null, mustPass: false, subjects: ["disc"] },
      ],
    });
    const s = student("a", ["m", "disc"], { ut: { m: paper(10), disc: sit([["g", 0, 0]], { g: G("A") }) }, hy: { m: paper(80) } });
    const r = run([t], [subj("m"), subj("disc", { counts: false, marks: "grade" })], [s], "t")[0]!;
    expect(sub(r, "m").percent).toBe(h(80));
    expect(sub(r, "disc").grade).toBe("A");
  });
});

describe("card columns (ADR-080)", () => {
  // Term 1 = PT1 (out of 20) 40% + Half-yearly (out of 80, Theory 60 + Practical 20) 60%; the final is best 1 of Term 1 and Term 2.
  const results = [
    result("term:t1", "term", { kind: "weighted", weights: [{ source: { exam: "pt1" }, weight: h(40) }, { source: { exam: "hy" }, weight: h(60) }] }),
    result("term:t2", "term", { kind: "one_only", source: { exam: "an" } }),
    result("final", "final", { kind: "best_n", sources: [{ result: "term:t1" }, { result: "term:t2" }], n: 1 }),
  ];
  const s1 = student("s1", ["m"], {
    pt1: { m: paper(15, 20) },
    hy: { m: sit([["th", 60], ["pr", 20]], { th: M(45), pr: M(18) }) },
    an: { m: paper(50) },
  });

  it("a term shows each exam on its own marks, and its parts", () => {
    const [row] = run(results, [subj("m")], [s1], "term:t1");
    const m = sub(row!, "m");
    expect(m.cells.map((c) => [c.column, c.marks, c.fullMarks, c.used])).toEqual([
      ["0:exam:pt1", h(15), h(20), true],
      ["1:exam:hy", h(63), h(80), true],
    ]);
    // Weighted parts are on the 100 scale: Theory 75%, Practical 90%.
    expect(m.parts).toEqual([
      { partId: "w", marks: h(75), fullMarks: h(100) },
      { partId: "th", marks: h(75), fullMarks: h(100) },
      { partId: "pr", marks: h(90), fullMarks: h(100) },
    ]);
  });

  it("a final shows each term with its own exams under it, and marks the one best N left out", () => {
    const [row] = run(results, [subj("m")], [s1], "final");
    const m = sub(row!, "m");
    // Term 1: 75% × 0.4 + 78.75% × 0.6 = 77.25%; Term 2: 50%. Best 1 keeps Term 1.
    expect(m.cells.map((c) => [c.column, c.percent, c.used])).toEqual([
      ["0:term:t1", h(77.25), true],
      ["0:term:t2", h(50), false],
    ]);
    expect(m.cells[0]!.cells?.map((c) => c.column)).toEqual(["0:exam:pt1", "1:exam:hy"]);
    expect(m.cells[1]!.cells?.map((c) => [c.column, c.marks])).toEqual([["0:exam:an", h(50)]]);
  });
});

describe("averages inside averages", () => {
  it("only the printed number is rounded, and pass follows the printed number", () => {
    let seed = 5;
    const int = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const avg = (id: string, xs: string[]) => result(id, "term", { kind: "average", sources: xs.map((exam) => ({ exam })) });
    const names = ["a", "b", "c", "d", "e", "g", "i", "j", "k"];
    const terms = [0, 1, 2].map((t) => avg(`t${t}`, names.slice(t * 3, t * 3 + 3)));
    const f = result("f", "final", { kind: "average", sources: terms.map((t) => ({ result: t.resultId })) }, { passRule: rule({ subjectPassPercent: h(33) }) });
    let onTheLine = 0;
    for (let n = 0; n < 3000; n++) {
      const fulls = names.map(() => [15, 30, 35, 60, 70, 90][int(6)]!);
      const got = fulls.map((m) => Math.round(m * 0.33 * 4 + int(5) - 2) / 4);
      // By exact fractions over 1260 x 4, a multiple of every full mark.
      const exact = got.reduce((a, g, i) => a + BigInt(g * 4) * BigInt(1260 / fulls[i]!), 0n) * 10000n; // of 4 x 1260 x 9
      const whole = 4n * 1260n * 9n;
      const want = (exact * 2n + whole) / (2n * whole);
      const m = sub(run([...terms, f], [subj("m")], [student("a", ["m"], Object.fromEntries(names.map((id, i) => [id, { m: paper(got[i]!, fulls[i]!) }])))], "f")[0]!, "m");
      expect([m.percent, m.passed]).toEqual([want, want >= h(33)]);
      if (want === h(33)) onTheLine++;
    }
    expect(onTheLine).toBeGreaterThan(5);
  });
});

describe("grade points", () => {
  const bands = [{ minMarks: h(60), maxMarks: h(100), gradeLabel: "A", gradePoint: h(9) }, { minMarks: h(0), maxMarks: h(60), gradeLabel: "B", gradePoint: h(8) }];
  const see = (points: boolean) => computeResult({
    results: new Map([["e", examResult("e", { resultId: "e", rank: { by: "grade_point", ties: "competition" } })]]),
    subjects: ["m", "n", "o"].map((id) => subj(id)),
    students: [student("low", ["m", "n", "o"], { e: { m: paper(10), n: paper(20), o: paper(30) } }), student("high", ["m", "n", "o"], { e: { m: paper(90), n: paper(80), o: paper(30) } })],
    defaultScale: bands.map((b) => ({ ...b, gradePoint: points ? b.gradePoint : null })),
  } as EngineInput, "e");
  it("average is rounded, not cut off: 9, 9, 8 is 8.67", () => expect(see(true).find((r) => r.studentId === "high")!.gradePoint).toBe(h(8.67)));
  it("ranking by points on a scale without points goes by percentage", () => expect(see(false).map((r) => [r.studentId, r.ranks.class])).toEqual([["low", 2], ["high", 1]]));
});
