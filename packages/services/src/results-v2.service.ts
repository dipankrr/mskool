import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { requireSchoolId } from "./academic.service";
import { attendanceToDate } from "./attendance-to-date";
import type { DbLike } from "./exam-shared";
import { fromHundredths, toHundredths } from "./exams-maths";
import { computeResult, type StudentOutcome } from "./result-engine";
import { loadClassResults, type ResultTarget } from "./result-loader";

/**
 * RESULTS v2 (ADR-079): one class's exam, term or final result, worked out
 * when opened. Reads only; nothing computed is stored. Numbers leave as
 * decimal strings ("72.50"): the app has no BigInt transport.
 */

const s = (v: bigint | null) => (v === null ? null : fromHundredths(v));

export interface ClassResultView {
  result: { id: string; label: string; isDefault: boolean; choice: string; confirmed: boolean };
  subjects: { subjectId: string; name: string; counts: boolean; marks: "number" | "grade"; combinedOf: string[]; partOf: string | null }[];
  students: {
    studentId: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
    rollNumber: string | null;
    sectionId: string | null;
    sectionName: string | null;
    total: string | null;
    fullMarks: string | null;
    percent: string | null;
    grade: string | null;
    passed: boolean | null;
    outcome: StudentOutcome["outcome"];
    reasons: string[];
    failedSubjects: string[];
    ranks: StudentOutcome["ranks"];
    incomplete: boolean;
    attendancePercent: string | null;
    subjects: {
      subjectId: string;
      marks: string | null;
      fullMarks: string | null;
      percent: string | null;
      passPercent: string | null;
      grade: string | null;
      passed: boolean | null;
      graceMarks: string;
      adjustmentMarks: string;
      failedParts: string[];
      counts: boolean;
      incomplete: boolean;
    }[];
  }[];
}

export class ResultsV2Service {
  async classResult(
    scope: DataScope,
    input: { academicYearId: string; classId: string; target: ResultTarget },
    exec: DbLike = db,
  ): Promise<ClassResultView> {
    const schoolId = requireSchoolId(scope);
    const loaded = await loadClassResults(exec, { schoolId, academicYearId: input.academicYearId, classId: input.classId, target: input.target });

    // The final needs the year's attendance: one statement for the whole class.
    const attendance = new Map<string, string>();
    if (input.target.kind === "final" && loaded.input.students.length > 0) {
      const figures = await attendanceToDate(exec, { schoolId, academicYearId: input.academicYearId, studentIds: loaded.input.students.map((x) => x.studentId) });
      for (const [studentId, f] of figures) attendance.set(studentId, f.percentage);
      for (const st of loaded.input.students) {
        const pct = attendance.get(st.studentId);
        if (pct) st.attendancePercent = toHundredths(Number(pct).toFixed(2));
      }
    }

    const outcomes = new Map(computeResult(loaded.input, loaded.targetId).map((o) => [o.studentId, o]));
    const meta = loaded.meta.setups.get(loaded.targetId)!;
    return {
      result: { id: loaded.targetId, ...meta },
      subjects: loaded.meta.subjects.map(({ sequence: _sequence, ...rest }) => rest),
      students: loaded.meta.roster.map((r) => {
        const o = outcomes.get(r.studentId)!;
        return {
          ...r,
          total: s(o.total),
          fullMarks: s(o.fullMarks),
          percent: s(o.percent),
          grade: o.grade,
          passed: o.passed,
          outcome: o.outcome,
          reasons: o.reasons,
          failedSubjects: o.failedSubjects,
          ranks: o.ranks,
          incomplete: o.incomplete,
          attendancePercent: attendance.get(r.studentId) ?? null,
          subjects: o.subjects.map((x) => ({
            subjectId: x.subjectId,
            marks: s(x.marks),
            fullMarks: s(x.fullMarks),
            percent: s(x.percent),
            passPercent: s(x.passPercent),
            grade: x.grade,
            passed: x.passed,
            graceMarks: fromHundredths(x.graceMarks),
            adjustmentMarks: fromHundredths(x.adjustmentMarks),
            failedParts: x.failedParts,
            counts: x.counts,
            incomplete: x.incomplete,
          })),
        };
      }),
    };
  }
}

export const resultsV2Service = new ResultsV2Service();
