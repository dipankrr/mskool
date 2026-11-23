import { createHash } from "node:crypto";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { publishedReportCards } from "@repo/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { attendanceToDate } from "./attendance-to-date";
import type { DbLike } from "./exam-shared";
import { fromHundredths, toHundredths } from "./exams-maths";
import { computeResult, type FailReason, type StudentOutcome } from "./result-engine";
import { loadClassResults, type LoadedClass, type ResultTarget } from "./result-loader";
import { resultNotesService } from "./result-notes.service";

/**
 * RESULTS v2 (ADR-079): one class's exam, term or final result, worked out
 * when opened. Reads only; nothing computed is stored. Numbers leave as
 * decimal strings ("72.50"): the app has no BigInt transport.
 *
 * Each student carries a DIGEST of what their card would say. A published
 * card stores the digest it was frozen with, so "cards differ" (after a
 * correction or a rule change) is a comparison, never a recalculation; and
 * the view's digest guards publish against marks that changed after the
 * preview was opened.
 */

const s = (v: bigint | null) => (v === null ? null : fromHundredths(v));

export type StudentResultRow = ClassResultView["students"][number];

export interface ClassResultView {
  result: { id: string; label: string; isDefault: boolean; choice: string; confirmed: boolean };
  subjects: { subjectId: string; name: string; counts: boolean; marks: "number" | "grade"; combinedOf: string[]; partOf: string | null }[];
  /** Fingerprint of everything below; publish refuses when it moved. */
  digest: string;
  publication: { published: boolean; cardsDiffer: number; lastPublishedAt: Date | null };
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
    reasons: ReasonView[];
    failedSubjects: string[];
    ranks: StudentOutcome["ranks"];
    incomplete: boolean;
    attendancePercent: string | null;
    /** The class teacher's remark; part of the card. */
    remark: string | null;
    /** Set while the result is withheld from the family; not part of the card. */
    heldReason: string | null;
    digest: string;
    /** Published, and this student's live result no longer matches their card. */
    cardDiffers: boolean;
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
      absent: boolean;
    }[];
  }[];
}

export type ReasonView =
  | { kind: "subjects"; passed: number; of: number; need: number }
  | { kind: "must_pass"; subjectId: string }
  | { kind: "overall"; min: string }
  | { kind: "must_pass_source"; resultId: string }
  | { kind: "attendance"; min: string };
const reasonView = (r: FailReason): ReasonView =>
  r.kind === "overall" || r.kind === "attendance" ? { kind: r.kind, min: fromHundredths(r.min) } : r;

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);

/** Which card a result freezes into. */
export function cardKeyWhere(target: ResultTarget) {
  if (target.kind === "exam") return eq(publishedReportCards.examId, target.examId);
  if (target.kind === "term") return eq(publishedReportCards.termId, target.termId);
  return and(isNull(publishedReportCards.termId), isNull(publishedReportCards.examId));
}

export class ResultsV2Service {
  /** The view plus what publish needs (the loaded input and the current cards). */
  async build(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }, exec: DbLike = db) {
    const schoolId = requireSchoolId(scope);
    const loaded: LoadedClass = await loadClassResults(exec, { schoolId, academicYearId: input.academicYearId, classId: input.classId, target: input.target });
    const studentIds = loaded.input.students.map((x) => x.studentId);

    const [figures, cards, notes] = await Promise.all([
      input.target.kind === "final" && studentIds.length
        ? attendanceToDate(exec, { schoolId, academicYearId: input.academicYearId, studentIds })
        : Promise.resolve(new Map<string, { percentage: string }>()),
      studentIds.length
        ? exec
            .select({ studentId: publishedReportCards.studentId, version: publishedReportCards.version, snapshotData: publishedReportCards.snapshotData, publishedAt: publishedReportCards.publishedAt })
            .from(publishedReportCards)
            .where(
              and(
                eq(publishedReportCards.schoolId, schoolId),
                eq(publishedReportCards.academicYearId, input.academicYearId),
                eq(publishedReportCards.isCurrent, true),
                inArray(publishedReportCards.studentId, studentIds),
                cardKeyWhere(input.target),
              ),
            )
        : Promise.resolve([] as { studentId: string; version: number; snapshotData: unknown; publishedAt: Date }[]),
      resultNotesService.forResult(exec, schoolId, input.academicYearId, input.target, studentIds),
    ]);

    // The final needs the year's attendance.
    const attendance = new Map<string, string>();
    for (const [studentId, f] of figures) attendance.set(studentId, f.percentage);
    for (const st of loaded.input.students) {
      const pct = attendance.get(st.studentId);
      if (pct) st.attendancePercent = toHundredths(Number(pct).toFixed(2));
    }

    const outcomes = new Map(computeResult(loaded.input, loaded.targetId).map((o) => [o.studentId, o]));
    const meta = loaded.meta.setups.get(loaded.targetId)!;
    const cardOf = new Map(cards.map((c) => [c.studentId, c]));

    const students = loaded.meta.roster.map((r) => {
      const o = outcomes.get(r.studentId)!;
      const row = {
        ...r,
        total: s(o.total),
        fullMarks: s(o.fullMarks),
        percent: s(o.percent),
        grade: o.grade,
        passed: o.passed,
        outcome: o.outcome,
        reasons: o.reasons.map(reasonView),
        failedSubjects: o.failedSubjects,
        ranks: o.ranks,
        incomplete: o.incomplete,
        attendancePercent: attendance.get(r.studentId) ?? null,
        remark: notes.remarks.get(r.studentId) ?? null,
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
          absent: x.absent,
        })),
      };
      const digest = hash(row);
      const card = cardOf.get(r.studentId);
      const cardDigest = (card?.snapshotData as { digest?: string } | undefined)?.digest;
      return { ...row, heldReason: notes.holds.get(r.studentId) ?? null, digest, cardDiffers: !!card && cardDigest !== digest };
    });

    const view: ClassResultView = {
      result: { id: loaded.targetId, ...meta },
      subjects: loaded.meta.subjects.map(({ sequence: _sequence, ...rest }) => rest),
      digest: hash(students.map((x) => x.digest)),
      publication: {
        published: cards.length > 0,
        cardsDiffer: students.filter((x) => x.cardDiffers || (cards.length > 0 && !cardOf.has(x.studentId))).length,
        lastPublishedAt: cards.reduce<Date | null>((a, c) => (!a || c.publishedAt > a ? c.publishedAt : a), null),
      },
      students,
    };
    return { view, loaded, cards };
  }

  async classResult(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }, exec: DbLike = db): Promise<ClassResultView> {
    return (await this.build(scope, input, exec)).view;
  }
}

export const resultsV2Service = new ResultsV2Service();
