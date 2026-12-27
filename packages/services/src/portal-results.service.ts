import type { DataScope } from "@repo/authz";
import type { PortalResult, PortalResults } from "@repo/contracts";
import { db } from "@repo/db";
import {
  publishedReportCards,
  publishedResultSheets,
  resultHolds,
  resultSetups,
  students,
} from "@repo/db/schema";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";

import { fullName, resolvePortalChild, type PortalChild } from "./portal-child";
import { ReportCardDesignsService } from "./report-card-designs.service";
import type { ResultTarget } from "./result-loader";
import type { CardSnapshot } from "./results-publish.service";
import type { CardData, CellView, SheetColumn, SheetData } from "./results-v2.service";
import { refuse } from "./service-error";

/**
 * A CHILD'S RESULTS (ADR-062, hard rule 8): `portalExam.results.*`.
 *
 * - Marks come from the child's current `published_report_cards` and the
 *   class's current `published_result_sheets`, never from live marks.
 * - Of the sheet, a family gets the class highest and average and its own
 *   child's place. Never the sheet itself, nor another student's id.
 * - A held result says only that it is held. Holds sit on one result, but the
 *   same numbers can come out through another: a term that is just the held
 *   exam is held too, and a held exam is left out of the parts of a term that
 *   uses more than it.
 * - The place shows only where the result's setup shows ranks. The setup is
 *   read live, not frozen, so turning ranks off hides them at once.
 */

type Row = typeof publishedReportCards.$inferSelect;

/** "exam:<id>", "term:<id>" or "final", as the result engine names a source. */
type ResultKey = string;

const keyOf = (r: { examId: string | null; termId: string | null }): ResultKey =>
  r.examId ? `exam:${r.examId}` : r.termId ? `term:${r.termId}` : "final";
const kindOf = (r: { examId: string | null; termId: string | null }) =>
  r.examId ? ("exam" as const) : r.termId ? ("term" as const) : ("final" as const);
const sheetKey = (classId: string, key: ResultKey) => `${classId}|${key}`;
/** A column is "<line>:<source>". */
const sourceOf = (column: string): ResultKey => column.replace(/^\d+:/, "");

const cardOf = (row: Row): CardData => (row.snapshotData as CardSnapshot).card;

/** This cell's number is a held result's number, directly or through a term made only of held ones. */
function cellHeld(cell: CellView, holds: ReadonlySet<ResultKey>): boolean {
  if (holds.has(sourceOf(cell.column))) return true;
  const used = (cell.cells ?? []).filter((c) => c.used);
  return used.length > 0 && used.every((c) => cellHeld(c, holds));
}

function touchesHeld(cell: CellView, holds: ReadonlySet<ResultKey>): boolean {
  return cellHeld(cell, holds) || (cell.cells ?? []).some((c) => touchesHeld(c, holds));
}

/** Held itself, or some subject's number on it is exactly a held number. */
function withheld(key: ResultKey, card: CardData, holds: ReadonlySet<ResultKey>): boolean {
  if (holds.has(key)) return true;
  if (holds.size === 0 || key.startsWith("exam:")) return false;
  return card.subjects.some((subject) => {
    const used = subject.cells.filter((c) => c.used);
    return used.length > 0 && used.every((c) => cellHeld(c, holds));
  });
}

class PortalResultsService {
  /** Everything both reads need, in a fixed number of queries. */
  private async load(child: PortalChild) {
    const rows = await db
      .select()
      .from(publishedReportCards)
      .where(
        and(
          eq(publishedReportCards.schoolId, child.schoolId),
          eq(publishedReportCards.academicYearId, child.academicYearId),
          eq(publishedReportCards.studentId, child.studentId),
          eq(publishedReportCards.isCurrent, true),
        ),
      )
      .orderBy(desc(publishedReportCards.publishedAt));
    const classIds = [...new Set(rows.map((r) => r.classId))];
    const inClasses = classIds.length > 0 ? classIds : [child.classId];

    const [sheetRows, holdRows, setups, [student]] = await Promise.all([
      db
        .select({
          classId: publishedResultSheets.classId,
          examId: publishedResultSheets.examId,
          termId: publishedResultSheets.termId,
          sheet: publishedResultSheets.sheetData,
        })
        .from(publishedResultSheets)
        .where(
          and(
            eq(publishedResultSheets.schoolId, child.schoolId),
            eq(publishedResultSheets.academicYearId, child.academicYearId),
            inArray(publishedResultSheets.classId, inClasses),
            eq(publishedResultSheets.isCurrent, true),
          ),
        ),
      db
        .select({ examId: resultHolds.examId, termId: resultHolds.termId })
        .from(resultHolds)
        .where(
          and(
            eq(resultHolds.schoolId, child.schoolId),
            eq(resultHolds.academicYearId, child.academicYearId),
            eq(resultHolds.studentId, child.studentId),
            isNull(resultHolds.releasedAt),
          ),
        ),
      db
        .select({
          classId: resultSetups.classId,
          examId: resultSetups.examId,
          termId: resultSetups.termId,
          showRank: resultSetups.showRank,
        })
        .from(resultSetups)
        .where(
          and(
            eq(resultSetups.schoolId, child.schoolId),
            eq(resultSetups.academicYearId, child.academicYearId),
            or(isNull(resultSetups.classId), inArray(resultSetups.classId, inClasses)),
          ),
        ),
      db
        .select({ admissionNumber: students.admissionNumber })
        .from(students)
        .where(and(eq(students.id, child.studentId), eq(students.schoolId, child.schoolId))),
    ]);

    const sheets = new Map(
      sheetRows.map((s) => [sheetKey(s.classId, keyOf(s)), s.sheet as SheetData]),
    );
    const holds = new Set<ResultKey>(holdRows.map(keyOf));
    // As the engine picks a setup: the class's own, else the school's, else the default (ranks on).
    const showsRank = (classId: string, key: ResultKey) => {
      const own = setups.filter((s) => keyOf(s) === key);
      return (own.find((s) => s.classId === classId) ?? own.find((s) => s.classId === null))?.showRank ?? true;
    };
    return { rows, sheets, holds, showsRank, admissionNumber: student?.admissionNumber ?? "" };
  }

  /** The session's published results for one child, latest first. */
  async session(
    ownedStudentIds: readonly string[],
    input: { studentId: string; academicYearId?: string },
  ): Promise<PortalResults> {
    const child = await resolvePortalChild(ownedStudentIds, input.studentId, input.academicYearId);
    const { rows, sheets, holds, showsRank, admissionNumber } = await this.load(child);
    return {
      academicYear: { id: child.academicYearId, name: child.year.name },
      student: {
        name: fullName(child),
        className: child.className,
        sectionName: child.sectionName,
        rollNumber: child.rollNumber,
        admissionNumber,
      },
      results: rows.map((row) => {
        const key = keyOf(row);
        const sheet = sheets.get(sheetKey(row.classId, key)) ?? null;
        return familyResult(row, sheet, holds, child.studentId, showsRank(row.classId, key));
      }),
    };
  }

  /**
   * One report card in the school's own design, ready to print (ADR-080).
   * The design may print other results beside this one; a held one is blank.
   */
  async document(
    ownedStudentIds: readonly string[],
    input: { studentId: string; academicYearId?: string; cardId: string },
  ) {
    const child = await resolvePortalChild(ownedStudentIds, input.studentId, input.academicYearId);
    const loaded = await this.load(child);
    const row = loaded.rows.find((r) => r.id === input.cardId);
    if (!row) throw refuse("NOT_FOUND", "Report card not found.");
    if (withheld(keyOf(row), cardOf(row), loaded.holds)) {
      throw refuse("CONFLICT", "Your school is holding this result. Ask the school office.");
    }
    const target: ResultTarget = row.examId
      ? { kind: "exam", examId: row.examId }
      : row.termId
        ? { kind: "term", termId: row.termId }
        : { kind: "final" };
    const scope: DataScope = {
      organizationId: child.organizationId,
      schoolId: child.schoolId,
      classId: null,
      sectionId: null,
    };
    const document = await new OneChildCards(child.studentId, loaded.holds, (key) =>
      loaded.showsRank(row.classId, key),
    ).document(scope, {
      academicYearId: child.academicYearId,
      classId: row.classId,
      target,
      studentIds: [child.studentId],
    });
    return {
      html: document.html,
      fileName: `${document.fileName}.pdf`,
      width: document.widthPt,
      height: document.heightPt,
    };
  }
}

/**
 * The school's card printing, narrowed to one child before anything is drawn:
 * no other student's data or place, no held number, and no rank where the
 * school does not show ranks.
 */
class OneChildCards extends ReportCardDesignsService {
  constructor(
    private readonly studentId: string,
    private readonly holds: ReadonlySet<ResultKey>,
    private readonly showsRank: (key: ResultKey) => boolean,
  ) {
    super();
  }

  override async renderInputs(...args: Parameters<ReportCardDesignsService["renderInputs"]>) {
    const data = await super.renderInputs(...args);
    type Drawn = (typeof data.inputs)[number]["main"];
    const narrow = (drawn: Drawn): Drawn => {
      const key = (drawn.sheet as SheetData).result.id;
      const own = drawn.sheet.ranks[this.studentId];
      return {
        card: {
          ...drawn.card,
          subjects: drawn.card.subjects.map((s) => ({
            ...s,
            cells: (s.cells as CellView[]).filter((c) => !touchesHeld(c, this.holds)),
          })),
        },
        sheet: { ...drawn.sheet, ranks: own && this.showsRank(key) ? { [this.studentId]: own } : {} },
      };
    };
    const beside = (drawn: Drawn | null): Drawn | null =>
      drawn && !withheld((drawn.sheet as SheetData).result.id, drawn.card as CardData, this.holds)
        ? narrow(drawn)
        : null;
    const inputs = data.inputs
      .filter((i) => i.student.studentId === this.studentId)
      .map((i) => ({ ...i, main: narrow(i.main), terms: i.terms.map(beside), final: beside(i.final) }));
    const photo = data.photoIds[this.studentId];
    return { ...data, inputs, photoIds: photo ? { [this.studentId]: photo } : {} };
  }
}

function familyResult(
  row: Row,
  sheet: SheetData | null,
  holds: ReadonlySet<ResultKey>,
  studentId: string,
  showRank: boolean,
): PortalResult {
  const snapshot = row.snapshotData as CardSnapshot;
  const card = snapshot.card;
  const key = keyOf(row);
  const kind = kindOf(row);
  const base = { id: row.id, kind, examId: row.examId, termId: row.termId, label: snapshot.result.label };
  if (withheld(key, card, holds)) return { state: "withheld", ...base };

  const subjectOf = new Map((sheet?.subjects ?? []).map((s) => [s.subjectId, s]));
  const statOf = new Map((sheet?.stats.subjects ?? []).map((s) => [s.subjectId, s.class]));
  const columnOf = new Map((sheet?.columns ?? []).map((c: SheetColumn) => [c.key, c.label]));
  const nameOf = (id: string) => subjectOf.get(id)?.name ?? "";
  // One student's average is their own mark: nothing to compare with.
  const compared = (f: { sat: number; highest: string | null; average: string | null } | undefined) => ({
    classHighest: f && f.sat > 1 ? f.highest : null,
    classAverage: f && f.sat > 1 ? f.average : null,
  });

  const partsOf = (s: CardData["subjects"][number]) => {
    const named = (name: string, p: { marks: string | null; fullMarks: string | null; grade?: string | null; absent?: boolean }) => ({
      name,
      marks: p.marks,
      fullMarks: p.fullMarks,
      grade: p.grade ?? null,
      absent: p.absent ?? false,
    });
    // Science out of Physics, Chemistry and Biology.
    const members = subjectOf.get(s.subjectId)?.combinedOf ?? [];
    if (members.length > 0) {
      return card.subjects.filter((m) => members.includes(m.subjectId)).map((m) => named(nameOf(m.subjectId), m));
    }
    // A term or final: the exams or terms behind the number. All or none, so
    // a held one cannot be worked out from the rest.
    if (kind !== "exam" && s.cells.length > 1) {
      if (s.cells.some((c) => touchesHeld(c, holds))) return [];
      return s.cells.filter((c) => c.used).map((c) => named(columnOf.get(c.column) ?? "", c)).filter((p) => p.name !== "");
    }
    if (s.parts.length < 2) return [];
    const partName = new Map((subjectOf.get(s.subjectId)?.parts ?? []).map((p) => [p.partId, p.name]));
    return s.parts.map((p) => named(partName.get(p.partId) ?? p.partId, p));
  };

  const place = showRank ? (sheet?.ranks[studentId]?.class ?? null) : null;
  const ranked = Object.values(sheet?.ranks ?? {}).filter((r) => r.class !== null).length;
  const scales = sheet?.gradeKey;
  const scale = scales?.defaultScaleId ? scales.scales[scales.defaultScaleId] : undefined;
  // The print order is the sheet's.
  const order = new Map((sheet?.subjects ?? []).map((s, i) => [s.subjectId, i]));

  return {
    state: "published",
    ...base,
    publishedAt: row.publishedAt.toISOString(),
    version: row.version,
    total: card.total,
    fullMarks: card.fullMarks,
    percent: card.percent,
    grade: card.grade,
    passed: card.passed,
    outcome: kind === "final" ? card.outcome : null,
    remark: card.remark,
    attendance: card.attendance
      ? {
          attended: card.attendance.attended,
          working: card.attendance.working,
          since: card.attendanceCoverage?.since ?? null,
        }
      : null,
    rank: place !== null && ranked > 1 ? { place, of: ranked } : null,
    ...compared(sheet?.stats.overall.class),
    subjects: card.subjects
      // Physics is inside Science already.
      .filter((s) => !subjectOf.get(s.subjectId)?.partOf)
      .sort((a, b) => (order.get(a.subjectId) ?? 999) - (order.get(b.subjectId) ?? 999))
      .map((s) => ({
        subjectId: s.subjectId,
        name: nameOf(s.subjectId),
        marks: s.marks,
        fullMarks: s.fullMarks,
        percent: s.percent,
        grade: s.grade,
        absent: s.absent,
        passed: s.passed,
        counts: s.counts,
        ...compared(statOf.get(s.subjectId)),
        parts: partsOf(s),
      })),
    madeOf: kind === "exam" ? [] : (sheet?.columns ?? []).map((c) => c.label).filter((label, i, all) => all.indexOf(label) === i),
    gradeKey: (scale?.bands ?? []).map((b) => ({ label: b.label, min: b.min, max: b.max })),
  };
}

export const portalResultsService = new PortalResultsService();
