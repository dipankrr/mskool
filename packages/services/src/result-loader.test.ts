import { describe, expect, it } from "vitest";
import { computeResult } from "./result-engine";
import { loadClassResults } from "./result-loader";
import type { DbLike } from "./exam-shared";

/**
 * The loader against a fake database: no connection, every query recorded.
 * Pins the speed rule (rules page §13): the number of queries never grows
 * with the number of students; and checks the defaults (a term is its last
 * exam), late admission and section-limited papers end to end.
 */

const nameOf = (t: object) => (t as Record<symbol, string>)[Symbol.for("drizzle:Name")] ?? "?";

function fakeDb(rows: Record<string, unknown[]>) {
  const calls: string[] = [];
  const select = () => ({
    from(table: object) {
      const n = nameOf(table);
      calls.push(n);
      const chain: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(rows[n] ?? []).then(ok, no),
      };
      for (const k of ["where", "innerJoin", "leftJoin", "orderBy", "limit"]) chain[k] = () => chain;
      return chain;
    },
  });
  return { exec: { select, selectDistinct: select } as unknown as DbLike, calls };
}

const ids = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);

function world(students: number) {
  const st = ids(students, "st");
  return {
    class_subject_mappings: [
      { mappingId: "m1", subjectId: "maths", name: "Maths", isElective: false, sequence: 0, countsTowardResult: true, isGradedOnly: false, hasType: "t", combineMethod: null, combinedIntoMappingId: null, gradingScaleId: null },
    ],
    student_enrollments: st.map((id, i) => ({
      studentId: id, rollNumber: String(i + 1), sectionId: i % 2 ? "B" : "A", sectionName: i % 2 ? "B" : "A", ownStream: null, sectionStream: null,
      enrollmentDate: id === "st0" ? "2026-09-01" : "2026-04-01", firstName: "F", lastName: id, admissionNumber: id,
    })),
    result_setups: [],
    terms: [{ id: "t1", name: "Term 1", sequenceNumber: 1 }],
    exams: [
      { id: "ut", termId: "t1", name: "Unit Test", countsTowardTermResult: true, examType: "test", createdAt: new Date("2026-05-01"), linkedExamId: null, supplementaryCappedAtPass: false },
      { id: "hy", termId: "t1", name: "Half-yearly", countsTowardTermResult: true, examType: "regular", createdAt: new Date("2026-08-01"), linkedExamId: null, supplementaryCappedAtPass: false },
    ],
    exam_subject_schedules: [
      { schedule: { id: "p-ut", examId: "ut", subjectId: "maths", sectionId: null, examDate: "2026-05-10" } },
      // Half-yearly Maths only for section A.
      { schedule: { id: "p-hy", examId: "hy", subjectId: "maths", sectionId: "A", examDate: "2026-09-20" } },
    ],
    pass_rules: [],
    class_result_defaults: [],
    pass_criteria: [],
    grading_scales: [],
    grading_scale_bands: [],
    classes: [{ id: "c6", numericOrder: 6, isActive: true }, { id: "c7", numericOrder: 7, isActive: true }],
    subject_parts: [],
    student_subject_exceptions: [],
    result_setup_lines: [],
    result_setup_line_sources: [],
    exam_components: [
      { id: "k-ut", scheduleId: "p-ut", name: "Written", maxMarks: "40.00", passMarks: "13.20", isMandatoryPass: false, partDate: null, sequenceNumber: 0 },
      { id: "k-hy", scheduleId: "p-hy", name: "Written", maxMarks: "100.00", passMarks: "33.00", isMandatoryPass: false, partDate: null, sequenceNumber: 0 },
    ],
    // Section B (the odd ones) never sat the half-yearly.
    student_component_results: st.flatMap((id, i) => [
      ...(id === "st0" ? [] : [{ studentId: id, componentId: "k-ut", marksObtained: "20.00", gradeObtained: null, isAbsent: false, isExempted: false, isMedical: false }]),
      ...(i % 2 ? [] : [{ studentId: id, componentId: "k-hy", marksObtained: "70.00", gradeObtained: null, isAbsent: false, isExempted: false, isMedical: false }]),
    ]),
    result_adjustments: [],
  };
}

const load = (students: number) => {
  const f = fakeDb(world(students));
  return loadClassResults(f.exec, { schoolId: "s", academicYearId: "y", classId: "c6", target: { kind: "term", termId: "t1" } }).then((r) => ({ ...r, calls: f.calls }));
};

describe("result loader", () => {
  it("makes the same number of queries for 2 students as for 300", async () => {
    const small = await load(2);
    const big = await load(300);
    expect(big.calls.length).toBe(small.calls.length);
    expect(small.calls.length).toBeLessThanOrEqual(20);
  });

  it("defaults a term to its last exam, and is marked as the default", async () => {
    const r = await load(4);
    const term = r.input.results.get("term:t1")!;
    expect(term.lines).toHaveLength(1);
    expect(term.lines[0]!.sources).toEqual([{ exam: "hy" }]);
    expect(r.meta.setups.get("term:t1")!.isDefault).toBe(true);
  });

  it("defaults the final to the class's last term with an exam, not the year's last term", async () => {
    const w = world(2);
    // A later term this class sits nothing in (another class's test term).
    w.terms.push({ id: "t9", name: "Other classes' term", sequenceNumber: 9 });
    const f = fakeDb(w);
    const r = await loadClassResults(f.exec, { schoolId: "s", academicYearId: "y", classId: "c6", target: { kind: "final" } });
    expect(r.input.results.get("final")!.lines[0]!.sources).toEqual([{ result: "term:t1" }]);
    expect(r.meta.defaultCandidates.get("final")).toBe(1);
  });

  it("a line for no subject in particular goes to every subject no other line names", async () => {
    const w = world(2);
    w.class_subject_mappings.push({ ...w.class_subject_mappings[0]!, mappingId: "m2", subjectId: "eng", name: "English" });
    const setup = { id: "su", kind: "term", termId: "t1", examId: null, classId: "c6", method: "weighted", choice: "custom", display: "full_marks", rankBy: "percent", rankTies: "competition", showRank: true, passRuleId: null, noPassFail: false, whenFailed: null, compartmentMaxSubjects: null, minAttendancePercent: null, confirmedAt: null };
    (w as Record<string, unknown[]>).result_setups = [setup];
    (w as Record<string, unknown[]>).result_setup_lines = [
      { id: "l1", setupId: "su", sequence: 0, weight: "100.00", best: null, partNames: null, subjectIds: ["maths"], mustPass: false },
      { id: "l2", setupId: "su", sequence: 1, weight: "100.00", best: null, partNames: null, subjectIds: null, mustPass: false },
    ];
    (w as Record<string, unknown[]>).result_setup_line_sources = [
      { source: { lineId: "l1", examId: "hy", termId: null } },
      { source: { lineId: "l2", examId: "ut", termId: null } },
    ];
    const r = await loadClassResults(fakeDb(w).exec, { schoolId: "s", academicYearId: "y", classId: "c6", target: { kind: "term", termId: "t1" } });
    expect(r.input.results.get("term:t1")!.lines.map((l) => l.subjects)).toEqual([["maths"], ["eng"]]);
  });

  it("a section without the paper and a late joiner are not sources, not zeros", async () => {
    const r = await load(4);
    const [st0, st1, st2] = r.input.students;
    // st0 joined in September, after the unit test, and has no unit-test marks.
    expect(st0!.sittings.get("ut")!.has("maths")).toBe(false);
    // st1 is in section B: the half-yearly paper is section A only.
    expect(st1!.sittings.get("hy")!.has("maths")).toBe(false);
    expect(st2!.sittings.get("hy")!.has("maths")).toBe(true);
  });

  it("a child who sat section A's paper and then moved to section B keeps those marks", async () => {
    const w = world(4);
    w.student_component_results.push({ studentId: "st1", componentId: "k-hy", marksObtained: "55.00", gradeObtained: null, isAbsent: false, isExempted: false, isMedical: false });
    const r = await loadClassResults(fakeDb(w).exec, { schoolId: "s", academicYearId: "y", classId: "c6", target: { kind: "term", termId: "t1" } });
    expect(computeResult(r.input, r.targetId).find((o) => o.studentId === "st1")!.subjects[0]!.percent).toBe(5500n);
  });

  it("runs end to end: section A students get the half-yearly, section B has no term score", async () => {
    const r = await load(4);
    const out = computeResult(r.input, r.targetId);
    const a = out.find((o) => o.studentId === "st2")!;
    const b = out.find((o) => o.studentId === "st1")!;
    expect(a.subjects[0]!.percent).toBe(7000n);
    expect(b.subjects).toHaveLength(0);
  });
  it("a once-a-term subject with marks comes from the exam that carries it and counts in the term", async () => {
    const w = world(4) as Record<string, unknown[]>;
    // Project: once per term, marks, counted; typed with the unit test (it carries the term grades).
    w.class_subject_mappings!.push({ mappingId: "m3", subjectId: "proj", name: "Project", isElective: false, sequence: 1, countsTowardResult: true, isGradedOnly: false, assessmentMode: "term_grade", hasType: "t", combineMethod: null, combinedIntoMappingId: null, gradingScaleId: null });
    w.exams = (w.exams as { id: string }[]).map((e) => ({ ...e, carriesTermGrades: e.id === "ut" }));
    w.exam_subject_schedules!.push({ schedule: { id: "p-pr", examId: "ut", subjectId: "proj", sectionId: null, examDate: "2026-09-30", isTermGrade: true } });
    w.exam_components!.push({ id: "k-pr", scheduleId: "p-pr", name: "Written", maxMarks: "20.00", passMarks: "6.60", isMandatoryPass: false, partDate: null, sequenceNumber: 0 });
    w.student_component_results!.push({ studentId: "st2", componentId: "k-pr", marksObtained: "17.00", gradeObtained: null, isAbsent: false, isExempted: false, isMedical: false });
    const r = await loadClassResults(fakeDb(w).exec, { schoolId: "s", academicYearId: "y", classId: "c6", target: { kind: "term", termId: "t1" } });
    const term = r.input.results.get("term:t1")!;
    // The term is still the half-yearly for Maths; Project has a line of its own from the unit test.
    expect(term.lines.map((l) => [l.sources, l.subjects])).toEqual([
      [[{ exam: "hy" }], ["maths"]],
      [[{ exam: "ut" }], ["proj"]],
    ]);
    expect(r.meta.subjects.find((x) => x.subjectId === "proj")).toMatchObject({ counts: true, marks: "number" });
    const a = computeResult(r.input, r.targetId).find((o) => o.studentId === "st2")!;
    const proj = a.subjects.find((x) => x.subjectId === "proj")!;
    expect([proj.marks, proj.fullMarks, proj.counts]).toEqual([1700n, 2000n, true]);
    // Maths 70/100 + Project 17/20 = 87/120.
    expect([a.total, a.fullMarks]).toEqual([8700n, 12000n]);
  });
});
