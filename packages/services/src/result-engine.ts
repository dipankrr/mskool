/**
 * RESULT ENGINE v2 — the pure calculation behind exam, term and final results
 * (docs/design/exam-result-rules.md). NO DATABASE IMPORTS.
 *
 * Units: BigInt HUNDREDTHS end to end. Marks are hundredths of a mark
 * (62.5 → 6250n); percentages are hundredths of a percent (38.5% → 3850n);
 * weights are hundredths too (14 → 1400n). No float ever touches a value.
 * Rounding is half-up and happens only where a division changes scale
 * (`mulDivHalfUp` from exams-maths).
 *
 * The engine never decides WHO takes a subject or WHICH paper a student sits:
 * the loader resolves that (the student-subject lookup, section-limited
 * papers, late admission) and passes only the sittings that apply. A missing
 * sitting is "not a source for this student", never "absent".
 *
 * Results are computed on demand from marks. A result's sources are exams or
 * other results; children are computed first and memoised per student.
 */

import {
  applyGrace,
  computeRanks,
  gradeFor,
  mulDivHalfUp,
  type GradeBand,
} from "./exams-maths";

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export type MarkCell =
  | { kind: "marks"; value: bigint }
  | { kind: "grade"; grade: string }
  | { kind: "absent" }
  | { kind: "exempt" }
  | { kind: "medical" }
  /** A cell the paper expects but nobody has entered yet. Scores zero, flags incomplete. */
  | { kind: "missing" };

/** One part of a paper as this exam sets it (numbers copied from the subject, editable). */
export interface PaperPart {
  partId: string;
  maxMarks: bigint;
  /** On the part's own scale. Null = no bar for this part. */
  passMarks: bigint | null;
  /** Must pass on its own, for THIS exam's own result. */
  mustPass: boolean;
}

/** A second chance laid over one sitting. */
export interface Overlay {
  kind: "supplementary" | "improvement" | "medical";
  cells: Map<string, MarkCell>;
  /** The second paper's own parts. Missing = the same parts, out of the same marks, as the first. */
  parts?: PaperPart[];
  passPercent?: bigint | null;
  /** Supplementary: the score can't go past the pass line. */
  capAtPass?: boolean;
}

/** One student's paper for one subject in one exam. */
export interface Sitting {
  parts: PaperPart[];
  cells: Map<string, MarkCell>;
  /** The school's own pass mark for the whole paper, in % hundredths. Null = the parts' pass marks added up. */
  passPercent?: bigint | null;
  overlays?: Overlay[];
}

export interface SubjectDef {
  subjectId: string;
  /** In the total, percentage, rank and "minimum subjects". Members of a combined subject never count on their own. */
  counts: boolean;
  marks: "number" | "grade";
  /** The subject's parts and whether each must pass on its own over a term or final. */
  parts: { partId: string; mustPassOnOwn: boolean }[];
  /** Set on a combined subject (ICSE Science). It has no sittings of its own. */
  combine?: { members: string[]; method: "average" | "add_up" } | null;
  /** Set on a member of a combined subject. */
  partOf?: string | null;
  /** The resolved grading scale for this subject (part → subject → class → school). */
  scale?: GradeBand[] | null;
}

export interface PassRule {
  /** For term and final results only. Null = the pass line comes from the papers. */
  subjectPassPercent: bigint | null;
  /** Null = every subject that counts must pass. */
  minSubjects: number | null;
  /** Any subject, counted or not (ICSE SUPW). */
  mustPassSubjectIds: string[];
  /** Grades that fail a grade subject (SUPW "E"). */
  failingGrades: string[];
  overallPercentMin: bigint | null;
  /** Caps in percentage hundredths (on the subject's 100 scale). */
  grace: { perSubject: bigint; total: bigint } | null;
  absentFailsPaper: boolean;
  exemptLeavesFullMarks: boolean;
}

export type SourceRef = { exam: string } | { result: string };

export interface LineDef {
  sources: SourceRef[];
  /** Best N of the sources the student has. Null = all of them. */
  best: number | null;
  /** Only these parts (Class 11 "Theory only"). Null = all parts. */
  parts: string[] | null;
  /** Weighted method only. Null weights mean equal weights. */
  weight: bigint | null;
  /** The student must have passed each source's own result. */
  mustPass: boolean;
  /** Only these subjects take part in this line (term grades from the exam that carries them). Null = all. */
  subjects?: string[] | null;
}

export type WhenFailed =
  | { kind: "not_promoted" }
  | { kind: "compartment"; maxSubjects: number }
  | { kind: "re_exam" }
  | { kind: "promote_anyway" };

export interface ResultDef {
  resultId: string;
  kind: "exam" | "term" | "final";
  method: "weighted" | "add_up";
  lines: LineDef[];
  passRule: PassRule | null;
  display: "full_marks" | "percent";
  rank: { by: "percent" | "total" | "grade_point"; ties: "competition" | "dense" };
  final?: { whenFailed: WhenFailed; minAttendance: bigint | null; lastClass: boolean } | null;
}

export interface StudentInput {
  studentId: string;
  sectionId: string | null;
  stream: string | null;
  /** From the student-subject lookup: class subjects ± this student's exceptions. */
  subjects: Set<string>;
  /** examId → subjectId → sitting. Absent key = not a source for this student. */
  sittings: Map<string, Map<string, Sitting>>;
  /** Hundredths of a percent, for the final's minimum. */
  attendancePercent?: bigint | null;
  attendanceOverride?: boolean;
  /** resultId → subjectId → marks added (hundredths of a mark on the subject's full marks). */
  adjustments?: Map<string, Map<string, bigint>>;
}

export interface EngineInput {
  results: Map<string, ResultDef>;
  subjects: SubjectDef[];
  students: StudentInput[];
  /** The class's default scale, for the overall grade and subjects without one. */
  defaultScale: GradeBand[] | null;
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

export interface SubjectOutcome {
  subjectId: string;
  /** Hundredths of a percent; null for a grade subject. */
  percent: bigint | null;
  /** Shown marks on `fullMarks` (hundredths of a mark). */
  marks: bigint | null;
  fullMarks: bigint | null;
  passPercent: bigint | null;
  grade: string | null;
  gradePoint: bigint | null;
  /** Null when the result has no pass rule. */
  passed: boolean | null;
  graceMarks: bigint;
  adjustmentMarks: bigint;
  failedParts: string[];
  counts: boolean;
  incomplete: boolean;
  /** Absent for every part it sat (shown as Absent, not just Fail). */
  absent: boolean;
  /** The subject in each of the result's sources, for a card's columns (ADR-080). */
  cells: SourceCell[];
  /** Each part's marks in this result (Theory, Practical), on this result's scale. */
  parts: { partId: string; marks: bigint; fullMarks: bigint }[];
}

/**
 * One subject in one source of a result: a card's column. `column` is
 * "<line index>:<exam|term>:<id>" (see `columnKey`). A term used by a final
 * carries its own columns (its exams) in `cells`, so a card can print both
 * levels.
 */
export interface SourceCell {
  column: string;
  marks: bigint | null;
  fullMarks: bigint | null;
  percent: bigint | null;
  grade: string | null;
  absent: boolean;
  /** False when best N left this source out. */
  used: boolean;
  cells?: SourceCell[];
}

export const sourceKey = (source: SourceRef) => ("exam" in source ? `exam:${source.exam}` : source.result);
export const columnKey = (line: number, source: SourceRef) => `${line}:${sourceKey(source)}`;

/** Why a student did not pass, for the screen to put in words. */
export type FailReason =
  | { kind: "subjects"; passed: number; of: number; need: number }
  | { kind: "must_pass"; subjectId: string }
  | { kind: "overall"; min: bigint }
  | { kind: "must_pass_source"; resultId: string }
  | { kind: "attendance"; min: bigint };

export type FinalOutcome =
  | "promoted"
  | "passed"
  | "promoted_needs_support"
  | "re_exam"
  | "compartment"
  | "not_promoted"
  | "not_promoted_attendance";

export interface StudentOutcome {
  studentId: string;
  subjects: SubjectOutcome[];
  total: bigint | null;
  fullMarks: bigint | null;
  percent: bigint | null;
  grade: string | null;
  gradePoint: bigint | null;
  passed: boolean | null;
  failedSubjects: string[];
  /** Why the student failed; empty when they passed. */
  reasons: FailReason[];
  outcome: FinalOutcome | null;
  ranks: { class: number | null; section: number | null; stream: number | null };
  incomplete: boolean;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

const HUNDRED = 10000n; // 100% in hundredths

/**
 * Inside the engine marks are kept 10,000 times finer than a hundredth of a
 * mark, so a percentage of a paper's full marks is always a whole number and
 * nothing is rounded on the way: 1 out of 150 stays 1, not 0.67% of 150.
 */
const FINE = 10000n;

/** A subject's performance in one source. `got`, `max` and `pass` are FINE marks. */
interface Perf {
  got: bigint;
  max: bigint;
  pass: bigint;
  /** partId → performance, FINE too. */
  parts: Map<string, { got: bigint; max: bigint; pass: bigint }>;
  grade: string | null;
  incomplete: boolean;
  /** Exam-level: a must-pass part of the paper failed. */
  paperPartFailed: string[];
  absent: boolean;
  /** Averaged somewhere on the way, so not plain marks that were typed or added. */
  averaged?: boolean;
}

/** FINE marks → hundredths of a mark, for showing. */
const shown = (fine: bigint) => mulDivHalfUp(fine, 1n, FINE);
const fullOf = (p: Perf) => shown(p.max);
const pctOf = (got: bigint, max: bigint) => (max === 0n ? 0n : mulDivHalfUp(got, HUNDRED, max));
/** The same percentage, FINE too: what averaging works in, so its steps don't round one after another. */
const fineOf = (got: bigint, max: bigint) => (max === 0n ? 0n : mulDivHalfUp(got, HUNDRED * FINE, max));
/**
 * On or above the line? Typed and added marks are exact. An average is judged by
 * the percentage printed on the card, so a card never says 33.00 and Fail.
 */
const reaches = (p: { got: bigint; max: bigint; pass: bigint }, averaged: boolean | undefined) => (averaged ? pctOf(p.got, p.max) >= pctOf(p.pass, p.max) : p.got >= p.pass);
const minB = (a: bigint, b: bigint) => (a < b ? a : b);

function cellScore(cell: MarkCell | undefined): { got: bigint; incomplete: boolean; exempt: boolean; absent: boolean } {
  if (!cell || cell.kind === "missing") return { got: 0n, incomplete: true, exempt: false, absent: false };
  if (cell.kind === "marks") return { got: cell.value, incomplete: false, exempt: false, absent: false };
  if (cell.kind === "exempt") return { got: 0n, incomplete: false, exempt: true, absent: false };
  if (cell.kind === "absent") return { got: 0n, incomplete: false, exempt: false, absent: true };
  return { got: 0n, incomplete: false, exempt: false, absent: false }; // medical, grade
}

/** A paper being worked on. Its part marks and cells are FINE, so a second paper on another scale isn't rounded part by part. */
interface Paper {
  parts: PaperPart[];
  cells: Map<string, MarkCell>;
  passPercent: bigint | null;
  cap: boolean;
  /** Its marks were changed to the first paper's scale. */
  scaled: boolean;
}

const fineParts = (parts: PaperPart[]): PaperPart[] => parts.map((p) => ({ ...p, maxMarks: p.maxMarks * FINE, passMarks: p.passMarks === null ? null : p.passMarks * FINE }));
const fineCells = (cells: Map<string, MarkCell>) => new Map([...cells].map(([id, c]): [string, MarkCell] => [id, c.kind === "marks" ? { kind: "marks", value: c.value * FINE } : c]));

function sittingPerf(sitting: Sitting, partFilter: string[] | null, rule: PassRule | null): Perf | null {
  return paperPerf(applySecondChances(sitting, rule), partFilter, rule);
}

function paperPerf(paper: Paper, partFilter: string[] | null, rule: PassRule | null): Perf | null {
  const exemptLeaves = rule?.exemptLeavesFullMarks ?? true;
  const parts = new Map<string, { got: bigint; max: bigint; pass: bigint }>();
  let got = 0n;
  let max = 0n;
  let pass = 0n;
  let grade: string | null = null;
  let incomplete = false;
  const paperPartFailed: string[] = [];
  let any = false;
  let absentAll = true;
  for (const part of paper.parts) {
    if (partFilter && !partFilter.includes(part.partId)) continue;
    const cell = paper.cells.get(part.partId);
    if (cell?.kind === "grade") {
      grade = cell.grade;
      any = true;
      absentAll = false;
      continue;
    }
    const s = cellScore(cell);
    if (s.exempt && exemptLeaves) continue;
    any = true;
    if (!s.absent) absentAll = false;
    incomplete ||= s.incomplete;
    const partPass = part.passMarks ?? 0n;
    parts.set(part.partId, { got: s.got, max: part.maxMarks, pass: partPass });
    got += s.got;
    max += part.maxMarks;
    pass += partPass;
    if (part.mustPass && (s.got < partPass || (s.absent && (rule?.absentFailsPaper ?? true)))) {
      paperPartFailed.push(part.partId);
    }
  }
  if (!any) return null;
  // The school's own pass mark for the paper wins over its parts added up (not for "Theory only").
  if (paper.passPercent !== null && !partFilter) pass = (max * paper.passPercent) / HUNDRED;
  // Supplementary capped at pass: the subject total can't go past its pass line.
  if (paper.cap && got > pass) got = pass;
  return { got, max, pass, parts, grade, incomplete, paperPartFailed, absent: absentAll, averaged: paper.scaled };
}

/**
 * Medical fills medical cells. A supplementary replaces the marks of a subject
 * that was failed. An improvement counts only when it is better.
 */
function applySecondChances(sitting: Sitting, rule: PassRule | null): Paper {
  let paper: Paper = { parts: fineParts(sitting.parts), cells: fineCells(sitting.cells), passPercent: sitting.passPercent ?? null, cap: false, scaled: false };
  for (const o of sitting.overlays ?? []) {
    if (o.kind === "medical") {
      for (const [partId, cell] of fineCells(o.cells)) if (paper.cells.get(partId)?.kind === "medical") paper.cells.set(partId, cell);
      continue;
    }
    const before = paperPerf(paper, null, rule);
    const next = secondPaper(paper, o);
    if (o.kind === "supplementary") {
      const failed = !before || !reaches(before, before.averaged) || before.paperPartFailed.length > 0 || before.absent || [...paper.cells.values()].some((c) => c.kind === "medical");
      if (failed) paper = { ...next, cap: !!o.capAtPass };
    } else {
      const after = paperPerf(next, null, rule);
      if (after && (!before || fineOf(after.got, after.max) > fineOf(before.got, before.max))) paper = next;
    }
  }
  return paper;
}

/**
 * The first paper with the second one laid over it, on the first one's full
 * marks: 20 out of 50 in a second Written counts as 40 out of 100. A second
 * paper with other parts (one Written for Theory + Practical) replaces the lot.
 */
function secondPaper(first: Paper, o: Overlay): Paper {
  const parts = o.parts ? fineParts(o.parts) : first.parts;
  const again = fineCells(o.cells);
  const own = new Map(first.parts.map((p) => [p.partId, p]));
  const scaled = (cell: MarkCell, to: bigint, from: bigint): MarkCell =>
    cell.kind === "marks" && to !== from && from > 0n ? { kind: "marks", value: mulDivHalfUp(cell.value, to, from) } : cell;
  if (parts.every((p) => own.has(p.partId))) {
    const cells = new Map(first.cells);
    for (const p of parts) {
      const cell = again.get(p.partId);
      if (cell && cell.kind !== "missing") cells.set(p.partId, scaled(cell, own.get(p.partId)!.maxMarks, p.maxMarks));
    }
    return { ...first, cells, scaled: first.scaled || parts.some((p) => p.maxMarks !== own.get(p.partId)!.maxMarks) };
  }
  const sum = (list: PaperPart[]) => list.reduce((a, p) => a + p.maxMarks, 0n);
  const to = sum(first.parts);
  const from = sum(parts);
  if (from === 0n) return first;
  return {
    parts: parts.map((p) => ({ ...p, maxMarks: mulDivHalfUp(p.maxMarks, to, from), passMarks: p.passMarks === null ? null : mulDivHalfUp(p.passMarks, to, from) })),
    cells: new Map([...again].map(([id, cell]) => [id, scaled(cell, to, from)])),
    passPercent: o.passPercent ?? null,
    cap: false,
    scaled: to !== from,
  };
}

interface ChildStudent {
  passed: boolean | null;
  perf: Map<string, Perf>;
  /** subjectId → the child result's own columns for that subject. */
  cells: Map<string, SourceCell[]>;
}

class Engine {
  private subjects: Map<string, SubjectDef>;
  private memo = new Map<string, ChildStudent>();
  /** "exam|subject" → the paper's full marks, whatever one child was let off. */
  private paperFull = new Map<string, bigint>();

  constructor(private input: EngineInput) {
    this.subjects = new Map(input.subjects.map((s) => [s.subjectId, s]));
    for (const st of input.students) {
      for (const [examId, bySubject] of st.sittings) {
        for (const [subjectId, sitting] of bySubject) {
          const key = `${examId}|${subjectId}`;
          const full = sitting.parts.reduce((a, p) => a + p.maxMarks, 0n);
          if (full > (this.paperFull.get(key) ?? 0n)) this.paperFull.set(key, full);
        }
      }
    }
  }

  private result(id: string): ResultDef {
    const r = this.input.results.get(id);
    if (!r) throw new Error(`Unknown result "${id}".`);
    return r;
  }

  /** An exam used as a "must pass" source: its own result if defined, else no pass rule. */
  private examResultId(examId: string): string | null {
    for (const r of this.input.results.values()) {
      if (r.kind === "exam" && r.lines.length === 1 && r.lines[0]!.sources.some((s) => "exam" in s && s.exam === examId)) {
        return r.resultId;
      }
    }
    return null;
  }

  /**
   * What a subject is out of in a source, the same for the whole class: a child
   * let off one part, or who missed one exam, must not have the subject weigh
   * more or less in their total than it does for the others (rules page 4.5).
   */
  private sourceFull(source: SourceRef, subjectId: string): bigint {
    if ("result" in source) return this.resultFull(this.result(source.result), subjectId);
    const combine = this.subjects.get(subjectId)?.combine;
    if (!combine) return this.paperFull.get(`${source.exam}|${subjectId}`) ?? 0n;
    const members = combine.members.map((m) => this.paperFull.get(`${source.exam}|${m}`) ?? 0n);
    return combine.method === "add_up" ? members.reduce((a, b) => a + b, 0n) : largest(members);
  }

  private resultFull(def: ResultDef, subjectId: string): bigint {
    const lines = def.lines.filter((l) => !l.subjects || l.subjects.includes(subjectId));
    // Slices of a subject (Class 11: PT Theory 14 … Annual Practical 30) are out of 100, not the biggest slice.
    if (def.method === "weighted" && lines.some((l) => l.parts !== null)) return HUNDRED;
    const perLine = lines.map((l) => {
      const fulls = l.sources.map((s) => this.sourceFull(s, subjectId)).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
      return def.method === "add_up" ? fulls.slice(0, l.best ?? fulls.length).reduce((a, b) => a + b, 0n) : largest(fulls);
    });
    return def.method === "add_up" ? perLine.reduce((a, b) => a + b, 0n) : largest(perLine);
  }

  private sourcePerf(student: StudentInput, source: SourceRef, subjectId: string, parts: string[] | null, rule: PassRule | null, stack: string[]): Perf | null {
    const subject = this.subjects.get(subjectId);
    if ("result" in source) {
      const child = this.studentIn(source.result, student, stack);
      const perf = child.perf.get(subjectId);
      if (!perf) return null;
      if (!parts) return perf;
      return restrictParts(perf, parts);
    }
    if (subject?.combine) return this.combinedInExam(student, source.exam, subject, parts, rule);
    const sitting = student.sittings.get(source.exam)?.get(subjectId);
    if (!sitting) return null;
    return sittingPerf(sitting, parts, rule);
  }

  /** Combine per source: Science in the Half-yearly = its members in the Half-yearly. */
  private combinedInExam(student: StudentInput, examId: string, subject: SubjectDef, parts: string[] | null, rule: PassRule | null): Perf | null {
    const members: Perf[] = [];
    let incomplete = false;
    for (const m of subject.combine!.members) {
      if (!student.subjects.has(m)) continue;
      const sitting = student.sittings.get(examId)?.get(m);
      if (!sitting) continue;
      const p = sittingPerf(sitting, parts, rule);
      if (p) {
        members.push(p);
        incomplete ||= p.incomplete;
      }
    }
    return combine(members, subject.combine!.method, incomplete, this.sourceFull({ exam: examId }, subject.subjectId));
  }

  /** One student's result: every subject's performance and whether they passed. */
  private studentIn(resultId: string, student: StudentInput, stack: string[]): ChildStudent {
    const key = `${resultId}\u0000${student.studentId}`;
    const hit = this.memo.get(key);
    if (hit) return hit;
    if (stack.includes(resultId)) throw new Error(`Result "${resultId}" uses itself.`);
    const outcome = this.computeStudent(this.result(resultId), student, [...stack, resultId]);
    const child: ChildStudent = { passed: outcome.passed, perf: outcome.perf, cells: new Map(outcome.student.subjects.map((o) => [o.subjectId, o.cells])) };
    this.memo.set(key, child);
    return child;
  }

  private subjectPerf(def: ResultDef, student: StudentInput, subjectId: string, stack: string[]): { perf: Perf; cells: SourceCell[] } | null {
    const rule = def.passRule;
    type LineValue = { perf: Perf; weight: bigint };
    const lines: LineValue[] = [];
    const cells: SourceCell[] = [];
    const full = def.method === "weighted" ? this.resultFull(def, subjectId) : 0n;
    for (const [index, line] of def.lines.entries()) {
      if (line.subjects && !line.subjects.includes(subjectId)) continue;
      const avail = line.sources
        .map((source) => ({ source, perf: this.sourcePerf(student, source, subjectId, line.parts, rule, stack) }))
        .filter((x): x is { source: SourceRef; perf: Perf } => x.perf !== null);
      if (avail.length === 0) continue;
      const chosen = line.best && line.best < avail.length
        ? [...avail].sort((a, b) => (fineOf(b.perf.got, b.perf.max) > fineOf(a.perf.got, a.perf.max) ? 1 : fineOf(b.perf.got, b.perf.max) < fineOf(a.perf.got, a.perf.max) ? -1 : 0)).slice(0, line.best)
        : avail;
      for (const x of avail) {
        const children = "result" in x.source ? this.studentIn(x.source.result, student, stack).cells.get(subjectId) : undefined;
        cells.push(cellOf(columnKey(index, x.source), x.source, x.perf, line.parts !== null, chosen.includes(x), children));
      }
      const used = chosen.map((x) => x.perf);
      const joined = def.method === "add_up" ? addUp(used) : averagePerf(used, full);
      lines.push({ perf: joined, weight: line.weight ?? 100n });
    }
    if (lines.length === 0) return null;
    const perf = def.method === "add_up" ? addUp(lines.map((l) => l.perf)) : weighted(lines, full);
    return { perf, cells };
  }

  computeStudent(def: ResultDef, student: StudentInput, stack: string[]) {
    const rule = def.passRule;
    const perf = new Map<string, Perf>();
    const cellsOf = new Map<string, SourceCell[]>();
    const outcomes: SubjectOutcome[] = [];
    let incomplete = false;

    for (const subject of this.input.subjects) {
      if (!student.subjects.has(subject.subjectId) && !subject.combine) continue;
      if (subject.combine && !subject.combine.members.some((m) => student.subjects.has(m))) continue;
      const r = this.subjectPerf(def, student, subject.subjectId, stack);
      if (!r) continue;
      perf.set(subject.subjectId, r.perf);
      cellsOf.set(subject.subjectId, r.cells);
    }

    // Subject pass, before grace.
    const isExam = def.kind === "exam";
    const draft = new Map<string, { percent: bigint | null; passPercent: bigint | null; failedParts: string[]; perf: Perf; got: bigint; pass: bigint }>();
    for (const [subjectId, p] of perf) {
      const subject = this.subjects.get(subjectId)!;
      // A grade typed where marks belong is a mark still to be typed, never 0 out of 0.
      if (subject.marks === "number" && p.grade !== null) p.incomplete = true;
      incomplete ||= p.incomplete;
      if (subject.marks === "grade" || p.max === 0n) {
        draft.set(subjectId, { percent: null, passPercent: null, failedParts: [], perf: p, got: p.got, pass: p.pass });
        continue;
      }
      const percent = pctOf(p.got, p.max);
      const ruled = !isExam && rule?.subjectPassPercent != null ? rule.subjectPassPercent : null;
      const passPercent = ruled ?? pctOf(p.pass, p.max);
      const pass = ruled === null ? p.pass : (p.max * ruled) / HUNDRED;
      const failedParts = isExam
        ? p.paperPartFailed
        : subject.parts
            .filter((part) => part.mustPassOnOwn)
            .filter((part) => {
              const pp = p.parts.get(part.partId);
              return pp ? !reaches(pp, p.averaged) : false;
            })
            .map((part) => part.partId);
      draft.set(subjectId, { percent, passPercent, failedParts, perf: p, got: p.got, pass });
    }

    // Manual adjustment (marks on the subject's full marks → percent).
    const adjustments = student.adjustments?.get(def.resultId);
    const adjusted = new Map<string, bigint>();
    for (const [subjectId, d] of draft) {
      const delta = adjustments?.get(subjectId);
      if (delta && d.percent !== null) {
        d.got += delta * FINE;
        d.percent = pctOf(d.got, d.perf.max);
        adjusted.set(subjectId, delta);
      }
    }

    // Grace: rescues a subject's score up to its pass line, within the caps.
    const grace = new Map<string, bigint>();
    if (rule?.grace) {
      const candidates = [...draft]
        .filter(([id, d]) => d.percent !== null && d.passPercent !== null && this.countsFor(id, student))
        .map(([id, d]) => ({ subjectId: id, finalMarks: d.percent!, passMark: d.passPercent!, isMustPass: rule.mustPassSubjectIds.includes(id) }));
      for (const [id, g] of applyGrace(candidates, rule.grace)) grace.set(id, g);
    }

    const scaleOf = (id: string) => this.subjects.get(id)?.scale ?? this.input.defaultScale;
    for (const [subjectId, d] of draft) {
      const subject = this.subjects.get(subjectId)!;
      const counts = this.countsFor(subjectId, student);
      let passed: boolean | null = null;
      let percent = d.percent;
      const g = grace.get(subjectId) ?? 0n;
      if (percent !== null && g > 0n) {
        percent += g;
        // Grace that reaches the line lands exactly on it.
        d.got = percent >= d.passPercent! ? d.pass : d.got + (d.perf.max * g) / HUNDRED;
      }
      // A grade subject typed in marks (older entries) takes its grade from the scale.
      // With no scale to read them by, those marks give no verdict rather than a fail.
      const typedMarks = d.perf.max > 0n && !d.perf.incomplete && !d.perf.absent && d.perf.grade === null;
      const gradeOnly =
        subject.marks !== "grade"
          ? null
          : d.perf.grade ?? (typedMarks ? gradeFor(pctOf(d.perf.got, d.perf.max), scaleOf(subjectId) ?? [])?.gradeLabel ?? null : null);
      if (rule) {
        // A grade not typed yet is not a fail; an absent one fails like any absent paper.
        if (subject.marks === "grade") passed = gradeOnly === null ? (d.perf.incomplete || typedMarks ? null : false) : !rule.failingGrades.includes(gradeOnly);
        else if (percent !== null) passed = reaches({ got: d.got, max: d.perf.max, pass: d.pass }, d.perf.averaged) && d.failedParts.length === 0;
      }
      const asPercent = def.display === "percent";
      const graded = percent !== null ? gradeFor(within100(percent), scaleOf(subjectId) ?? []) : null;
      outcomes.push({
        subjectId,
        percent,
        marks: percent === null ? null : asPercent ? percent : shown(d.got),
        fullMarks: percent === null ? null : asPercent ? HUNDRED : fullOf(d.perf),
        passPercent: d.passPercent,
        grade: subject.marks === "grade" ? gradeOnly : graded?.gradeLabel ?? d.perf.grade,
        gradePoint: graded?.gradePoint ?? null,
        passed,
        graceMarks: g === 0n ? 0n : mulDivHalfUp(g, fullOf(d.perf), HUNDRED),
        adjustmentMarks: adjusted.get(subjectId) ?? 0n,
        failedParts: d.failedParts,
        counts,
        incomplete: d.perf.incomplete,
        absent: d.perf.absent,
        cells: cellsOf.get(subjectId) ?? [],
        parts: [...d.perf.parts].map(([partId, pp]) => ({ partId, marks: shown(pp.got), fullMarks: shown(pp.max) })),
      });
    }

    // Totals over subjects that count. Shown marks on each subject's own full marks.
    const counted = outcomes.filter((o) => o.counts && o.percent !== null);
    let total: bigint | null = null;
    let full: bigint | null = null;
    let percent: bigint | null = null;
    if (counted.length > 0) {
      // The marks as printed, so the column adds up to the total under it.
      total = counted.reduce((a, o) => a + shown(draft.get(o.subjectId)!.got), 0n);
      full = counted.reduce((a, o) => a + fullOf(draft.get(o.subjectId)!.perf), 0n);
      percent = pctOf(total, full);
    }
    const overall = percent !== null ? gradeFor(within100(percent), this.input.defaultScale ?? []) : null;
    const points = counted.map((o) => o.gradePoint).filter((p): p is bigint => p !== null);
    const gradePoint = points.length ? mulDivHalfUp(points.reduce((a, b) => a + b, 0n), 1n, BigInt(points.length)) : null;

    // Student pass.
    let passed: boolean | null = null;
    const failedSubjects = outcomes.filter((o) => o.passed === false && (o.counts || rule?.mustPassSubjectIds.includes(o.subjectId))).map((o) => o.subjectId);
    const reasons: FailReason[] = [];
    // Nothing to judge: a late joiner, a child let off every paper, one who takes no subject here.
    // Neither a pass nor a fail, and no promotion either.
    const takesCounted = this.input.subjects.some((x) => this.countsFor(x.subjectId, student) && (!x.combine || x.combine.members.some((m) => student.subjects.has(m))));
    const nothing = takesCounted ? counted.length === 0 : !outcomes.some((o) => o.percent !== null || o.grade !== null || o.absent);
    if (rule && !nothing) {
      const countedOutcomes = outcomes.filter((o) => o.counts);
      const passedCount = countedOutcomes.filter((o) => o.passed).length;
      const need = rule.minSubjects ?? countedOutcomes.length;
      if (passedCount < need) reasons.push({ kind: "subjects", passed: passedCount, of: countedOutcomes.length, need });
      for (const id of rule.mustPassSubjectIds) {
        const o = outcomes.find((x) => x.subjectId === id);
        if (o && o.passed === false) reasons.push({ kind: "must_pass", subjectId: id });
      }
      if (rule.overallPercentMin !== null && (percent ?? 0n) < rule.overallPercentMin) reasons.push({ kind: "overall", min: rule.overallPercentMin });
      for (const line of def.lines) {
        if (!line.mustPass) continue;
        for (const src of line.sources) {
          const childId = "result" in src ? src.result : this.examResultId(src.exam);
          if (!childId) continue;
          if (this.studentIn(childId, student, stack).passed === false) reasons.push({ kind: "must_pass_source", resultId: childId });
        }
      }
      passed = reasons.length === 0;
    }

    // Final outcome.
    let outcome: FinalOutcome | null = null;
    if (def.kind === "final" && def.final) {
      const f = def.final;
      const shortAttendance = f.minAttendance !== null && student.attendancePercent != null && student.attendancePercent < f.minAttendance && !student.attendanceOverride;
      if (shortAttendance) {
        outcome = "not_promoted_attendance";
        reasons.push({ kind: "attendance", min: f.minAttendance! });
      } else if (nothing) outcome = null;
      else if (passed !== false) outcome = f.lastClass ? "passed" : "promoted";
      else if (f.whenFailed.kind === "promote_anyway") outcome = "promoted_needs_support";
      else if (f.whenFailed.kind === "re_exam") outcome = "re_exam";
      else if (f.whenFailed.kind === "compartment") {
        // Compartment only when the failure is subjects alone, and few enough of them.
        const onlySubjects = reasons.every((r) => r.kind === "subjects" || r.kind === "must_pass");
        outcome = onlySubjects && failedSubjects.length <= f.whenFailed.maxSubjects ? "compartment" : "not_promoted";
      } else outcome = "not_promoted";
    }

    return {
      perf: exportPerf(draft),
      student: {
        studentId: student.studentId,
        subjects: outcomes,
        total: def.display === "percent" && percent !== null ? percent : total,
        fullMarks: def.display === "percent" && percent !== null ? HUNDRED : full,
        percent,
        grade: overall?.gradeLabel ?? null,
        gradePoint,
        passed,
        failedSubjects,
        reasons,
        outcome,
        ranks: { class: null, section: null, stream: null },
        incomplete,
      } satisfies StudentOutcome,
      passed,
    };
  }

  /** Whether a subject counts for this student: its type says so and it is not a member of a combined subject. */
  private countsFor(subjectId: string, student: StudentInput): boolean {
    const s = this.subjects.get(subjectId);
    if (!s || s.partOf || s.marks === "grade") return false;
    if (s.combine) return s.counts;
    return s.counts && student.subjects.has(subjectId);
  }

  run(resultId: string): StudentOutcome[] {
    const def = this.result(resultId);
    const rows = this.input.students.map((st) => this.computeStudent(def, st, [resultId]).student);
    rank(rows, this.input.students, def);
    return rows;
  }
}

/** Grades are read inside 0 to 100, also for a mark pushed outside it (negative marking). */
const within100 = (percent: bigint) => (percent < 0n ? 0n : percent > HUNDRED ? HUNDRED : percent);

const largest = (values: bigint[]) => values.reduce((a, b) => (b > a ? b : a), 0n);

/** A child result's performance as a source for its parent: its real marks, after adjustment and grace. */
function exportPerf(draft: Map<string, { perf: Perf; got: bigint; pass: bigint }>): Map<string, Perf> {
  return new Map([...draft].map(([id, d]) => [id, { ...d.perf, got: d.got, pass: d.pass, paperPartFailed: [] }]));
}

/** A subject's number in one source, as a card shows it: an exam's own marks, a result's on its full marks. */
function cellOf(column: string, source: SourceRef, p: Perf, restricted: boolean, used: boolean, children: SourceCell[] | undefined): SourceCell {
  const base = { column, grade: p.grade, absent: p.absent, used, ...(children?.length ? { cells: children } : {}) };
  if (p.max === 0n) return { ...base, marks: null, fullMarks: null, percent: null };
  const percent = pctOf(p.got, p.max);
  if ("exam" in source) return { ...base, marks: shown(p.got), fullMarks: fullOf(p), percent };
  // Some parts of a result are shown out of 100.
  if (restricted) return { ...base, marks: percent, fullMarks: HUNDRED, percent };
  return { ...base, marks: shown(p.got), fullMarks: fullOf(p), percent };
}

function restrictParts(perf: Perf, partIds: string[]): Perf | null {
  const parts = new Map([...perf.parts].filter(([id]) => partIds.includes(id)));
  if (parts.size === 0) return null;
  const got = [...parts.values()].reduce((a, p) => a + p.got, 0n);
  const max = [...parts.values()].reduce((a, p) => a + p.max, 0n);
  const pass = [...parts.values()].reduce((a, p) => a + p.pass, 0n);
  return { ...perf, got, max, pass, parts };
}

function addUp(list: Perf[]): Perf {
  const parts = new Map<string, { got: bigint; max: bigint; pass: bigint }>();
  for (const p of list) {
    for (const [id, pp] of p.parts) {
      const c = parts.get(id) ?? { got: 0n, max: 0n, pass: 0n };
      parts.set(id, { got: c.got + pp.got, max: c.max + pp.max, pass: c.pass + pp.pass });
    }
  }
  return {
    got: list.reduce((a, p) => a + p.got, 0n),
    max: list.reduce((a, p) => a + p.max, 0n),
    pass: list.reduce((a, p) => a + p.pass, 0n),
    parts,
    grade: lastGrade(list),
    incomplete: list.some((p) => p.incomplete),
    absent: list.length > 0 && list.every((p) => p.absent),
    averaged: list.some((p) => p.averaged),
    paperPartFailed: list.flatMap((p) => p.paperPartFailed),
  };
}

/** Equal-weight join of sources inside one line (best N, Average). */
function averagePerf(list: Perf[], full: bigint): Perf {
  return weighted(list.map((perf) => ({ perf, weight: 100n })), full);
}

/** Weighted join: each line's percentage × its weight, out of `full`. Lines without a part skip that part. */
function weighted(lines: { perf: Perf; weight: bigint }[], full: bigint): Perf {
  const wsum = lines.reduce((a, l) => a + l.weight, 0n);
  const sumW = (f: (l: { perf: Perf; weight: bigint }) => bigint) => lines.reduce((a, l) => a + f(l) * l.weight, 0n);
  const got = mulDivHalfUp(sumW((l) => fineOf(l.perf.got, l.perf.max)), 1n, wsum);
  const pass = mulDivHalfUp(sumW((l) => fineOf(l.perf.pass, l.perf.max)), 1n, wsum);
  const partIds = new Set(lines.flatMap((l) => [...l.perf.parts.keys()]));
  const parts = new Map<string, { got: bigint; max: bigint; pass: bigint }>();
  for (const id of partIds) {
    const having = lines.filter((l) => l.perf.parts.has(id));
    const w = having.reduce((a, l) => a + l.weight, 0n);
    const g = having.reduce((a, l) => { const pp = l.perf.parts.get(id)!; return a + fineOf(pp.got, pp.max) * l.weight; }, 0n);
    const p = having.reduce((a, l) => { const pp = l.perf.parts.get(id)!; return a + fineOf(pp.pass, pp.max) * l.weight; }, 0n);
    parts.set(id, { got: mulDivHalfUp(g, HUNDRED, w * FINE), max: HUNDRED * HUNDRED, pass: mulDivHalfUp(p, HUNDRED, w * FINE) });
  }
  // A line of grades only has no full marks: it stays out of nothing.
  const out = lines.every((l) => l.perf.max === 0n) ? 0n : full > 0n ? full : HUNDRED;
  return {
    got: mulDivHalfUp(got, out, FINE),
    max: HUNDRED * out,
    pass: mulDivHalfUp(pass, out, FINE),
    averaged: true,
    parts,
    grade: lastGrade(lines.map((l) => l.perf)),
    incomplete: lines.some((l) => l.perf.incomplete),
    absent: lines.length > 0 && lines.every((l) => l.perf.absent),
    paperPartFailed: lines.flatMap((l) => l.perf.paperPartFailed),
  };
}

function combine(members: Perf[], method: "average" | "add_up", incomplete: boolean, full: bigint): Perf | null {
  if (members.length === 0) return null;
  const joined = method === "add_up" ? addUp(members) : averagePerf(members, full);
  // Members' own parts never fail the combined subject.
  return { ...joined, parts: new Map(), paperPartFailed: [], incomplete: incomplete || joined.incomplete };
}

function lastGrade(list: Perf[]): string | null {
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.grade !== null) return list[i]!.grade;
  return null;
}

function rank(rows: StudentOutcome[], students: StudentInput[], def: ResultDef) {
  const info = new Map(students.map((s) => [s.studentId, s]));
  // A scale without points can't rank anybody by them: the percentage does.
  const byPoints = def.rank.by === "grade_point" && rows.some((r) => r.gradePoint !== null);
  const score = (r: StudentOutcome): bigint | null =>
    byPoints ? r.gradePoint : def.rank.by === "total" ? r.total : r.percent;
  const ranked = rows.filter((r) => score(r) !== null);
  const assign = (group: StudentOutcome[], key: "class" | "section" | "stream") => {
    const entries = group.map((r) => ({ id: r.studentId, score: score(r)! }));
    const ranks = def.rank.ties === "dense" ? denseRanks(entries) : computeRanks(entries);
    for (const r of group) r.ranks[key] = ranks.get(r.studentId) ?? null;
  };
  assign(ranked, "class");
  const by = (k: (s: StudentInput) => string | null) => {
    const groups = new Map<string, StudentOutcome[]>();
    for (const r of ranked) {
      const g = k(info.get(r.studentId)!);
      if (g === null) continue;
      groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    return groups;
  };
  for (const g of by((s) => s.sectionId).values()) assign(g, "section");
  for (const g of by((s) => s.stream).values()) assign(g, "stream");
}

/** Dense ranking (1, 1, 2). */
export function denseRanks(entries: { id: string; score: bigint }[]): Map<string, number> {
  const sorted = [...entries].sort((a, b) => (a.score !== b.score ? (a.score > b.score ? -1 : 1) : a.id < b.id ? -1 : 1));
  const out = new Map<string, number>();
  let rankNo = 0;
  let prev: bigint | null = null;
  for (const e of sorted) {
    if (prev === null || e.score !== prev) rankNo += 1;
    out.set(e.id, rankNo);
    prev = e.score;
  }
  return out;
}

/** Works out one result for every student. Pure: same input, same output. */
export function computeResult(input: EngineInput, resultId: string): StudentOutcome[] {
  return new Engine(input).run(resultId);
}

// ---------------------------------------------------------------------------
// The five choices the school sees → lines
// ---------------------------------------------------------------------------

export type JoinChoice =
  | { kind: "weighted"; weights: { source: SourceRef; weight: bigint; mustPass?: boolean }[] }
  | { kind: "average"; sources: SourceRef[] }
  | { kind: "add_up"; sources: SourceRef[] }
  | { kind: "one_only"; source: SourceRef }
  | { kind: "best_n"; sources: SourceRef[]; n: number };

export function linesForChoice(choice: JoinChoice): { method: ResultDef["method"]; lines: LineDef[] } {
  const line = (sources: SourceRef[], weight: bigint | null, extra: Partial<LineDef> = {}): LineDef => ({
    sources, best: null, parts: null, weight, mustPass: false, ...extra,
  });
  switch (choice.kind) {
    case "weighted":
      return { method: "weighted", lines: choice.weights.map((w) => line([w.source], w.weight, { mustPass: !!w.mustPass })) };
    case "average":
      return { method: "weighted", lines: choice.sources.map((s) => line([s], null)) };
    case "add_up":
      return { method: "add_up", lines: choice.sources.map((s) => line([s], null)) };
    case "one_only":
      return { method: "add_up", lines: [line([choice.source], null)] };
    case "best_n":
      return { method: "weighted", lines: [line(choice.sources, null, { best: choice.n })] };
  }
}
