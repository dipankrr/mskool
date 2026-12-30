import { createHash } from "node:crypto";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { publishedReportCards, publishedResultSheets } from "@repo/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { attendanceToDate, loadMskoolCoverage, type MskoolPeriodCoverage } from "./attendance-to-date";
import type { DbLike } from "./exam-shared";
import { fromHundredths, mulDivHalfUp, toHundredths } from "./exams-maths";
import { columnKey, computeResult, sourceKey, type FailReason, type ResultDef, type SourceCell, type StudentOutcome } from "./result-engine";
import { loadClassResults, type LoadedClass, type ResultTarget } from "./result-loader";
import { resultNotesService } from "./result-notes.service";

/**
 * RESULTS v2 (ADR-079): one class's exam, term or final result, worked out
 * when opened. Reads only; nothing computed is stored. Numbers leave as
 * decimal strings ("72.50"): the app has no BigInt transport.
 *
 * ADR-080 splits what publish freezes in two:
 * - each student's CARD (`card`): their own result only, with its own
 *   fingerprint (`cardDigest`), so a correction re-issues one card;
 * - the class SHEET (`sheet`): columns, subjects, grade key, class figures
 *   and every student's ranks, with its own fingerprint (`sheetDigest`).
 * The view's `digest` covers both and guards publish against marks that
 * changed after the preview was opened.
 */

const s = (v: bigint | null) => (v === null ? null : fromHundredths(v));

export type StudentResultRow = ClassResultView["students"][number];

export type CellView = {
  column: string;
  marks: string | null;
  fullMarks: string | null;
  percent: string | null;
  grade: string | null;
  absent: boolean;
  used: boolean;
  cells?: CellView[];
};

/** Everything a student's card freezes: their own result, never a name, a rank or a class figure. */
export type CardData = {
  total: string | null;
  fullMarks: string | null;
  percent: string | null;
  grade: string | null;
  gradePoint: string | null;
  passed: boolean | null;
  outcome: StudentOutcome["outcome"];
  reasons: ReasonView[];
  failedSubjects: string[];
  attendance: { attended: number; working: number; percent: string } | null;
  /**
   * ADR-087: set only when the school's first day on mskool falls after the
   * period's start. "none": the period ended before it (print "—", not 0 / 0);
   * "partly": the figure counts from `since`. Absent when mskool saw the whole
   * period, so cards published before the field existed keep their digest.
   */
  attendanceCoverage?: { coverage: "none" | "partly"; since: string };
  remark: string | null;
  subjects: {
    subjectId: string;
    marks: string | null;
    fullMarks: string | null;
    percent: string | null;
    passPercent: string | null;
    grade: string | null;
    gradePoint: string | null;
    passed: boolean | null;
    graceMarks: string;
    adjustmentMarks: string;
    failedParts: string[];
    counts: boolean;
    absent: boolean;
    parts: { partId: string; marks: string; fullMarks: string }[];
    cells: CellView[];
  }[];
};

/** A column of a card: one source of one line of the result. A term's own columns nest under it. */
export type SheetColumn = {
  key: string;
  line: number;
  source: string;
  label: string;
  weight: string | null;
  best: number | null;
  parts: string[] | null;
  subjects: string[] | null;
  columns?: SheetColumn[];
};

type Figure = { sat: number; highest: string | null; average: string | null; highestPercent: string | null; averagePercent: string | null };

/** The class-wide half of a published result (ADR-080). */
export type SheetData = {
  v: 3;
  result: { id: string; kind: ResultDef["kind"]; label: string };
  columns: SheetColumn[];
  subjects: { subjectId: string; name: string; counts: boolean; marks: "number" | "grade"; combinedOf: string[]; partOf: string | null; parts: { partId: string; name: string }[] }[];
  gradeKey: {
    defaultScaleId: string | null;
    subjectScaleIds: Record<string, string>;
    scales: Record<string, { name: string; bands: { label: string; min: string; max: string; gradePoint: string | null }[] }>;
  };
  stats: {
    subjects: { subjectId: string; class: Figure; sections: (Figure & { sectionId: string })[]; grades: Record<string, number> }[];
    overall: { class: Figure; sections: (Figure & { sectionId: string })[]; passed: number; failed: number; outcomes: Record<string, number> };
  };
  ranks: Record<string, StudentOutcome["ranks"]>;
};

export interface ClassResultView {
  result: { id: string; label: string; isDefault: boolean; choice: string; confirmed: boolean };
  subjects: { subjectId: string; name: string; counts: boolean; marks: "number" | "grade"; combinedOf: string[]; partOf: string | null }[];
  /** Fingerprint of every card and the sheet; publish refuses when it moved. */
  digest: string;
  publication: { published: boolean; cardsDiffer: number; sheetDiffers: boolean; lastPublishedAt: Date | null };
  sheet: SheetData;
  sheetDigest: string;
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
    /** ADR-087: how much of the period mskool saw (term and final only). */
    attendanceCoverage?: MskoolPeriodCoverage["coverage"];
    /** The first day on mskool when coverage is "none" or "partly". */
    attendanceSince?: string | null;
    /** The class teacher's remark; part of the card. */
    remark: string | null;
    /** Set while the result is withheld from the family; not part of the card. */
    heldReason: string | null;
    /** Fingerprint of the card plus the student's ranks. */
    digest: string;
    /** What publish freezes for this student, and its fingerprint. */
    card: CardData;
    cardDigest: string;
    /** Published, and this student's live result no longer matches their card. */
    /** Families have a card for this result; false for one who joined after publishing. */
    hasCard: boolean;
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

/** Key order aside: a card read back from the database has its keys in another order. */
const canonical = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canonical) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)])) : v;

/**
 * What makes a card a different card. Attendance is left out: it grows every
 * school day, and must not mark every published card as changed. When it
 * decides the outcome, the outcome itself is here.
 */
const sameCard = (card: CardData) => {
  const { attendance: _days, attendanceCoverage: _since, ...rest } = card;
  return hash(canonical(rest));
};

const cellView = (c: SourceCell): CellView => ({
  column: c.column,
  marks: s(c.marks),
  fullMarks: s(c.fullMarks),
  percent: s(c.percent),
  grade: c.grade,
  absent: c.absent,
  used: c.used,
  ...(c.cells ? { cells: c.cells.map(cellView) } : {}),
});

/** Which card a result freezes into. */
export function cardKeyWhere(target: ResultTarget) {
  if (target.kind === "exam") return eq(publishedReportCards.examId, target.examId);
  if (target.kind === "term") return eq(publishedReportCards.termId, target.termId);
  return and(isNull(publishedReportCards.termId), isNull(publishedReportCards.examId));
}

/** Which class sheet a result freezes into. */
export function sheetKeyWhere(target: ResultTarget) {
  return and(
    eq(publishedResultSheets.resultKind, target.kind),
    target.kind === "exam" ? eq(publishedResultSheets.examId, target.examId) : isNull(publishedResultSheets.examId),
    target.kind === "term" ? eq(publishedResultSheets.termId, target.termId) : isNull(publishedResultSheets.termId),
  );
}

/** A result's columns, a term's own nested under it (a final → its terms → their exams). */
function columnsOf(loaded: LoadedClass, resultId: string, seen: string[] = []): SheetColumn[] {
  const def = loaded.input.results.get(resultId);
  if (!def || seen.includes(resultId)) return [];
  return def.lines.flatMap((line, i) =>
    line.sources.map((source) => {
      const key = sourceKey(source);
      const nested = "result" in source ? columnsOf(loaded, source.result, [...seen, resultId]) : [];
      return {
        key: columnKey(i, source),
        line: i,
        source: key,
        label: loaded.meta.sourceLabels.get(key) ?? key,
        weight: def.method === "weighted" && line.weight !== null ? fromHundredths(line.weight) : null,
        best: line.best,
        parts: line.parts,
        subjects: line.subjects ?? null,
        ...(nested.length ? { columns: nested } : {}),
      };
    }),
  );
}

/** Highest and average over the students who have a number (half-up, in hundredths). */
function figure(rows: { marks: bigint | null; percent: bigint | null }[]): Figure {
  const had = rows.filter((r) => r.percent !== null);
  if (had.length === 0) return { sat: 0, highest: null, average: null, highestPercent: null, averagePercent: null };
  const n = BigInt(had.length);
  const marks = had.map((r) => r.marks ?? 0n);
  const pcts = had.map((r) => r.percent!);
  const max = (xs: bigint[]) => xs.reduce((a, b) => (b > a ? b : a));
  const avg = (xs: bigint[]) => mulDivHalfUp(xs.reduce((a, b) => a + b, 0n), 1n, n);
  return { sat: had.length, highest: fromHundredths(max(marks)), average: fromHundredths(avg(marks)), highestPercent: fromHundredths(max(pcts)), averagePercent: fromHundredths(avg(pcts)) };
}

export class ResultsV2Service {
  /** The view plus what publish needs (the loaded input, the current cards and sheet). */
  async build(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }, exec: DbLike = db) {
    const schoolId = requireSchoolId(scope);
    const loaded: LoadedClass = await loadClassResults(exec, { schoolId, academicYearId: input.academicYearId, classId: input.classId, target: input.target });
    const studentIds = loaded.input.students.map((x) => x.studentId);
    // A final's attendance is the year's; a term's runs over the term; an exam card has none.
    const term = input.target.kind === "term" ? loaded.meta.terms.find((t) => input.target.kind === "term" && t.id === input.target.termId) : null;

    const [figures, cards, sheets, notes, coverage] = await Promise.all([
      input.target.kind !== "exam" && studentIds.length
        ? attendanceToDate(exec, { schoolId, academicYearId: input.academicYearId, studentIds, ...(term ? { from: term.startDate, to: term.endDate } : {}) })
        : Promise.resolve(new Map<string, { percentage: string; daysAttended: number; workingDays: number }>()),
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
      exec
        .select({ version: publishedResultSheets.version, digest: publishedResultSheets.digest })
        .from(publishedResultSheets)
        .where(
          and(
            eq(publishedResultSheets.schoolId, schoolId),
            eq(publishedResultSheets.classId, input.classId),
            eq(publishedResultSheets.academicYearId, input.academicYearId),
            eq(publishedResultSheets.isCurrent, true),
            sheetKeyWhere(input.target),
          ),
        ),
      resultNotesService.forResult(exec, schoolId, input.academicYearId, input.target, studentIds),
      input.target.kind !== "exam"
        ? loadMskoolCoverage(exec, { schoolId, academicYearId: input.academicYearId, ...(term ? { from: term.startDate, to: term.endDate } : {}) })
        : Promise.resolve(null),
    ]);
    // ADR-087: a period wholly before the first day on mskool has no attendance figure.
    if (coverage?.coverage === "none") figures.clear();
    const cardCoverage =
      coverage && coverage.coverage !== "fully" && coverage.since
        ? { attendanceCoverage: { coverage: coverage.coverage, since: coverage.since } }
        : {};

    // The final's pass rule reads the year's attendance.
    for (const st of loaded.input.students) {
      const f = figures.get(st.studentId);
      if (f && input.target.kind === "final") st.attendancePercent = toHundredths(Number(f.percentage).toFixed(2));
    }

    const computed = computeResult(loaded.input, loaded.targetId);
    const outcomes = new Map(computed.map((o) => [o.studentId, o]));
    const meta = loaded.meta.setups.get(loaded.targetId)!;
    const cardOf = new Map(cards.map((c) => [c.studentId, c]));

    const students = loaded.meta.roster.map((r) => {
      const o = outcomes.get(r.studentId)!;
      const att = figures.get(r.studentId);
      const card: CardData = {
        total: s(o.total),
        fullMarks: s(o.fullMarks),
        percent: s(o.percent),
        grade: o.grade,
        gradePoint: s(o.gradePoint),
        passed: o.passed,
        outcome: o.outcome,
        reasons: o.reasons.map(reasonView),
        failedSubjects: o.failedSubjects,
        attendance: att ? { attended: att.daysAttended, working: att.workingDays, percent: att.percentage } : null,
        ...cardCoverage,
        remark: notes.remarks.get(r.studentId) ?? null,
        subjects: o.subjects.map((x) => ({
          subjectId: x.subjectId,
          marks: s(x.marks),
          fullMarks: s(x.fullMarks),
          percent: s(x.percent),
          passPercent: s(x.passPercent),
          grade: x.grade,
          gradePoint: s(x.gradePoint),
          passed: x.passed,
          graceMarks: fromHundredths(x.graceMarks),
          adjustmentMarks: fromHundredths(x.adjustmentMarks),
          failedParts: x.failedParts,
          counts: x.counts,
          absent: x.absent,
          parts: x.parts.map((p) => ({ partId: p.partId, marks: fromHundredths(p.marks), fullMarks: fromHundredths(p.fullMarks) })),
          cells: x.cells.map(cellView),
        })),
      };
      const cardDigest = sameCard(card);
      const snap = cardOf.get(r.studentId)?.snapshotData as { card?: CardData } | undefined;
      return {
        ...r,
        total: card.total,
        fullMarks: card.fullMarks,
        percent: card.percent,
        grade: card.grade,
        passed: card.passed,
        outcome: card.outcome,
        reasons: card.reasons,
        failedSubjects: card.failedSubjects,
        ranks: o.ranks,
        incomplete: o.incomplete,
        attendancePercent: att?.percentage ?? null,
        ...(coverage ? { attendanceCoverage: coverage.coverage, attendanceSince: coverage.since } : {}),
        remark: card.remark,
        heldReason: notes.holds.get(r.studentId) ?? null,
        digest: hash({ cardDigest, ranks: o.ranks, incomplete: o.incomplete }),
        card,
        cardDigest,
        hasCard: !!snap,
        cardDiffers: !!snap && (!snap.card || sameCard(snap.card) !== cardDigest),
        subjects: o.subjects.map((x, i) => ({
          subjectId: x.subjectId,
          marks: card.subjects[i]!.marks,
          fullMarks: card.subjects[i]!.fullMarks,
          percent: card.subjects[i]!.percent,
          passPercent: card.subjects[i]!.passPercent,
          grade: x.grade,
          passed: x.passed,
          graceMarks: card.subjects[i]!.graceMarks,
          adjustmentMarks: card.subjects[i]!.adjustmentMarks,
          failedParts: x.failedParts,
          counts: x.counts,
          incomplete: x.incomplete,
          absent: x.absent,
        })),
      };
    });

    const sheet = this.sheetOf(loaded, computed);
    const sheetDigest = hash(sheet);
    const current = sheets[0];

    const view: ClassResultView = {
      result: { id: loaded.targetId, ...meta },
      subjects: loaded.meta.subjects.map(({ sequence: _sequence, ...rest }) => rest),
      digest: hash({ students: students.map((x) => x.digest), sheetDigest }),
      publication: {
        published: cards.length > 0,
        cardsDiffer: students.filter((x) => x.cardDiffers || (cards.length > 0 && !cardOf.has(x.studentId) && x.subjects.length > 0)).length,
        sheetDiffers: !!current && current.digest !== sheetDigest,
        lastPublishedAt: cards.reduce<Date | null>((a, c) => (!a || c.publishedAt > a ? c.publishedAt : a), null),
      },
      sheet,
      sheetDigest,
      students,
    };
    return { view, loaded, cards, sheet: current ?? null };
  }

  /** The class-wide half: columns, subjects and their parts, the grade key, figures and ranks. */
  private sheetOf(loaded: LoadedClass, computed: StudentOutcome[]): SheetData {
    const def = loaded.input.results.get(loaded.targetId)!;
    const sectionOf = new Map(loaded.meta.roster.map((r) => [r.studentId, r.sectionId]));
    const sectionIds = [...new Set(loaded.meta.roster.map((r) => r.sectionId).filter((x): x is string => x !== null))];
    const bySection = <T extends { studentId: string }>(rows: T[], f: (rows: T[]) => Figure) =>
      sectionIds.map((sectionId) => ({ sectionId, ...f(rows.filter((r) => sectionOf.get(r.studentId) === sectionId)) }));

    const subjectRows = (subjectId: string) =>
      computed.flatMap((o) => o.subjects.filter((x) => x.subjectId === subjectId).map((x) => ({ studentId: o.studentId, marks: x.marks, percent: x.percent, grade: x.grade })));
    const partsUsed = new Map<string, Set<string>>();
    for (const o of computed) for (const x of o.subjects) for (const p of x.parts) partsUsed.set(x.subjectId, (partsUsed.get(x.subjectId) ?? new Set()).add(p.partId));

    const count = (keys: (string | null)[]) => keys.reduce<Record<string, number>>((a, k) => (k === null ? a : { ...a, [k]: (a[k] ?? 0) + 1 }), {});
    const overallRows = computed.map((o) => ({ studentId: o.studentId, marks: o.total, percent: o.percent }));
    const g = loaded.meta.gradeKey;
    return {
      v: 3,
      result: { id: loaded.targetId, kind: def.kind, label: loaded.meta.setups.get(loaded.targetId)!.label },
      columns: columnsOf(loaded, loaded.targetId),
      subjects: loaded.meta.subjects.map(({ sequence: _sequence, ...rest }) => ({
        ...rest,
        parts: [...(partsUsed.get(rest.subjectId) ?? [])].map((partId) => ({ partId, name: loaded.meta.partNames.get(partId) ?? partId })),
      })),
      gradeKey: { defaultScaleId: g.defaultScaleId, subjectScaleIds: Object.fromEntries(g.subjectScaleIds), scales: Object.fromEntries(g.scales) },
      stats: {
        subjects: loaded.meta.subjects.map((sub) => {
          const rows = subjectRows(sub.subjectId);
          return { subjectId: sub.subjectId, class: figure(rows), sections: bySection(rows, figure), grades: count(rows.map((r) => r.grade)) };
        }),
        overall: {
          class: figure(overallRows),
          sections: bySection(overallRows, figure),
          passed: computed.filter((o) => o.passed === true).length,
          failed: computed.filter((o) => o.passed === false).length,
          outcomes: count(computed.map((o) => o.outcome)),
        },
      },
      ranks: Object.fromEntries(computed.map((o) => [o.studentId, o.ranks])),
    };
  }

  async classResult(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }, exec: DbLike = db): Promise<ClassResultView> {
    return (await this.build(scope, input, exec)).view;
  }
}

export const resultsV2Service = new ResultsV2Service();
