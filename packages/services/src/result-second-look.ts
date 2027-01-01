import {
  classes,
  classResultDefaults,
  classSubjectMappings,
  classSubjectResultSettings,
  examComponents,
  exams,
  examSubjectSchedules,
  gradingScaleBands,
  gradingScales,
  passCriteria,
  passRules,
  resultAdjustments,
  resultSetupLines,
  resultSetupLineSources,
  resultSetups,
  sections,
  studentComponentResults,
  studentEnrollments,
  studentSubjectExceptions,
  subjectParts,
  subjectTypes,
  terms,
} from "@repo/db/schema";
import { asc, and, eq, inArray } from "drizzle-orm";

import { ENROLLED_STATUSES } from "./enrollment-status";
import type { DbLike } from "./exam-shared";
import type { ResultTarget } from "./result-loader";
import type { ClassResultView } from "./results-v2.service";

/**
 * EVERY RESULT IS WORKED OUT TWICE before it is published. This is the second
 * time, and it exists to disagree. It reads the rows itself and follows
 * docs/design/exam-result-rules.md, not the engine: nothing here comes from
 * result-engine, result-loader or exams-maths. Do not share code between the
 * two to tidy up. A mistake in shared code would be in both, and nobody would
 * see it.
 *
 * Marks here are plain numbers, on purpose: the other one is BigInt. Where marks
 * were averaged the two may differ by a hair of rounding, so there a verdict on
 * the very edge of a pass line is not compared. Plain marks are exact: 33 out of
 * 100 with a pass mark of 33 is always compared.
 *
 * Taken as given: the attendance percentage.
 */

export type Disagreement = { studentId: string; what: string; published: string; second: string };

type Part = { name: string; max: number; pass: number; must: boolean };
type Mark = { kind: "marks"; value: number } | { kind: "grade"; label: string } | { kind: "absent" | "medical" | "exempt" | "none" };
type Piece = { got: number; max: number; pass: number };
type Score = Piece & { parts: Map<string, Piece>; grade: string | null; missing: boolean; absent: boolean; partFailed: boolean; /** Averaged or scaled on the way, so not exact. */ rough: boolean };
type Rule = {
  subjectPercent: number | null;
  need: number | null;
  mustPass: string[];
  failing: string[];
  overall: number | null;
  graceEach: number;
  graceAll: number;
  absentFails: boolean;
  exemptLeaves: boolean;
};
type Line = { from: string[]; best: number | null; parts: string[] | null; weight: number; mustPass: boolean; only: string[] | null };
type Shape = { kind: "exam" | "term" | "final"; add: boolean; lines: Line[]; rule: Rule | null };
type Sub = { score: Score; percent: number | null; line: number | null; passed: boolean | null; close: boolean };

const num = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
const low = (s: string) => s.trim().toLowerCase();
const share = (p: Piece) => (p.max === 0 ? 0 : (100 * p.got) / p.max);
const lineOf = (p: Piece) => (p.max === 0 ? 0 : (100 * p.pass) / p.max);
const add = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** What two printed decimals can hide. */
const HAIR = 0.0055;

async function read(exec: DbLike, at: { schoolId: string; academicYearId: string; classId: string }) {
  const { schoolId, academicYearId, classId } = at;
  const [subjects, children, setups, termRows, examRows, papers, rules, defaults, criteria, scales, bands, allClasses] = await Promise.all([
    exec
      .select({ mapping: classSubjectMappings, type: subjectTypes, setting: classSubjectResultSettings })
      .from(classSubjectMappings)
      .innerJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
      .leftJoin(classSubjectResultSettings, eq(classSubjectResultSettings.mappingId, classSubjectMappings.id))
      .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.classId, classId), eq(classSubjectMappings.academicYearId, academicYearId))),
    exec
      .select({ id: studentEnrollments.studentId, sectionId: studentEnrollments.sectionId, joined: studentEnrollments.enrollmentDate, stream: studentEnrollments.stream, sectionStream: sections.stream })
      .from(studentEnrollments)
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.classId, classId), eq(studentEnrollments.academicYearId, academicYearId), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]))),
    exec.select().from(resultSetups).where(and(eq(resultSetups.schoolId, schoolId), eq(resultSetups.academicYearId, academicYearId))),
    exec.select().from(terms).where(and(eq(terms.schoolId, schoolId), eq(terms.academicYearId, academicYearId))),
    exec.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.academicYearId, academicYearId))),
    exec
      .select({ paper: examSubjectSchedules })
      .from(examSubjectSchedules)
      .innerJoin(exams, eq(exams.id, examSubjectSchedules.examId))
      .where(and(eq(examSubjectSchedules.classId, classId), eq(exams.schoolId, schoolId), eq(exams.academicYearId, academicYearId))),
    exec.select().from(passRules).where(and(eq(passRules.schoolId, schoolId), eq(passRules.isActive, true))),
    exec.select().from(classResultDefaults).where(and(eq(classResultDefaults.schoolId, schoolId), eq(classResultDefaults.academicYearId, academicYearId))),
    exec.select().from(passCriteria).where(and(eq(passCriteria.schoolId, schoolId), eq(passCriteria.academicYearId, academicYearId))),
    exec.select().from(gradingScales).where(eq(gradingScales.schoolId, schoolId)),
    exec.select().from(gradingScaleBands).where(eq(gradingScaleBands.schoolId, schoolId)),
    exec.select().from(classes).where(eq(classes.schoolId, schoolId)),
  ]);
  const paperIds = papers.map((p) => p.paper.id);
  const childIds = children.map((c) => c.id);
  const setupIds = setups.map((s) => s.id);
  const mappingIds = subjects.map((s) => s.mapping.id);
  const [components, marks, exceptions, adjustments, lines, classParts] = await Promise.all([
    paperIds.length ? exec.select().from(examComponents).where(inArray(examComponents.scheduleId, paperIds)).orderBy(asc(examComponents.sequenceNumber)) : [],
    paperIds.length && childIds.length ? exec.select().from(studentComponentResults).where(and(inArray(studentComponentResults.scheduleId, paperIds), inArray(studentComponentResults.studentId, childIds))) : [],
    childIds.length ? exec.select().from(studentSubjectExceptions).where(and(eq(studentSubjectExceptions.academicYearId, academicYearId), eq(studentSubjectExceptions.isActive, true), inArray(studentSubjectExceptions.studentId, childIds))) : [],
    childIds.length ? exec.select().from(resultAdjustments).where(and(eq(resultAdjustments.academicYearId, academicYearId), eq(resultAdjustments.isActive, true), inArray(resultAdjustments.studentId, childIds))) : [],
    setupIds.length
      ? exec.select({ line: resultSetupLines, source: resultSetupLineSources }).from(resultSetupLines).innerJoin(resultSetupLineSources, eq(resultSetupLineSources.lineId, resultSetupLines.id)).where(inArray(resultSetupLines.setupId, setupIds)).orderBy(asc(resultSetupLines.sequence), asc(resultSetupLineSources.sequence)) // the latest grade is the last one here
      : [],
    mappingIds.length ? exec.select().from(subjectParts).where(and(inArray(subjectParts.mappingId, mappingIds), eq(subjectParts.isActive, true))) : [],
  ]);
  return { subjects, children, setups, termRows, examRows, papers: papers.map((p) => p.paper), rules, defaults, criteria, scales, bands, allClasses, components, marks, exceptions, adjustments, lines, classParts, classId };
}

type Facts = Awaited<ReturnType<typeof read>>;

/** The whole second sum, for one child after another. */
function calculator(f: Facts, attendance: Map<string, number | null>) {
  // ----- what the rows mean
  const markOf = new Map<string, Mark>();
  for (const m of f.marks) {
    const mark: Mark = m.isMedical ? { kind: "medical" } : m.isAbsent ? { kind: "absent" } : m.isExempted ? { kind: "exempt" } : m.gradeObtained !== null ? { kind: "grade", label: m.gradeObtained } : m.marksObtained !== null ? { kind: "marks", value: Number(m.marksObtained) } : { kind: "none" };
    if (mark.kind !== "none") markOf.set(`${m.studentId}/${m.componentId}`, mark);
  }
  const partsOfPaper = (paperId: string) => f.components.filter((c) => c.scheduleId === paperId);
  const papersOf = (examId: string) => f.papers.filter((p) => p.examId === examId);
  const firstDay = (examId: string) => papersOf(examId).map((p) => p.examDate).reduce((a, b) => (a < b ? a : b), "9999-12-31");
  const classExams = f.examRows
    .filter((e) => papersOf(e.id).length > 0)
    .sort((a, b) => (firstDay(a.id) < firstDay(b.id) ? -1 : firstDay(a.id) > firstDay(b.id) ? 1 : a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)));
  const isSecondChance = (e: { examType: string }) => e.examType === "supplementary" || e.examType === "improvement";
  const countingIn = (termId: string) => classExams.filter((e) => e.termId === termId && e.countsTowardTermResult && e.examType !== "mock" && !isSecondChance(e));

  const subject = new Map(
    f.subjects.map((s) => {
      const parent = f.subjects.find((x) => x.mapping.id === s.setting?.combinedIntoMappingId);
      return [
        s.mapping.subjectId,
        {
          mappingId: s.mapping.id,
          optional: s.mapping.isElective,
          graded: !!s.type.isGradedOnly,
          oncePerTerm: s.type.assessmentMode === "term_grade",
          counts: !!s.type.countsTowardResult && !s.type.isGradedOnly && !parent,
          join: s.setting?.combineMethod ?? null,
          members: f.subjects.filter((x) => x.setting?.combinedIntoMappingId === s.mapping.id).map((x) => x.mapping.subjectId),
          ownParts: f.classParts.filter((p) => p.mappingId === s.mapping.id && p.mustPassOnOwn).map((p) => low(p.name)),
          scaleId: s.setting?.gradingScaleId ?? null,
        },
      ] as const;
    }),
  );
  const takes = (childId: string, subjectId: string): boolean => {
    const s = subject.get(subjectId)!;
    const said = f.exceptions.find((e) => e.studentId === childId && e.mappingId === s.mappingId);
    return said ? said.takes : !s.optional;
  };
  const has = (childId: string, subjectId: string): boolean => {
    const s = subject.get(subjectId)!;
    return s.join ? s.members.some((m) => takes(childId, m)) : takes(childId, subjectId);
  };

  // ----- settings
  const forClass = <T extends { classId: string | null }>(rows: T[]): T | undefined => rows.find((r) => r.classId === f.classId) ?? rows.find((r) => r.classId === null);
  const old = forClass(f.criteria);
  const named = (id: string | null | undefined): Rule | null => {
    const r = id ? f.rules.find((x) => x.id === id) : undefined;
    if (!r) return null;
    const grace = r.graceAllowed && r.gracePerSubject && r.graceTotal;
    return { subjectPercent: r.subjectPassPercent ? Number(r.subjectPassPercent) : null, need: r.minSubjects, mustPass: r.mustPassSubjectIds, failing: r.failingGrades, overall: r.overallPercentMin ? Number(r.overallPercentMin) : null, graceEach: grace ? Number(r.gracePerSubject) : 0, graceAll: grace ? Number(r.graceTotal) : 0, absentFails: r.absentFailsPaper, exemptLeaves: r.exemptLeavesFullMarks };
  };
  const oldGrace = old?.graceMarksAllowed && old.maxGracePerSubject && old.maxGraceTotal;
  const oldRule: Rule = { subjectPercent: null, need: old?.minSubjectsToPass ?? null, mustPass: old?.mandatoryPassSubjectIds ?? [], failing: [], overall: null, graceEach: oldGrace ? Number(old.maxGracePerSubject) : 0, graceAll: oldGrace ? Number(old.maxGraceTotal) : 0, absentFails: old?.absentMandatoryFails ?? true, exemptLeaves: old?.exemptRenormalizes ?? true };
  const ownDefault = f.defaults.find((d) => d.classId === f.classId);
  const schoolDefault = f.defaults.find((d) => d.classId === null);
  const classSaysNone = ownDefault?.noPassFail === true;
  const schoolSaysNone = schoolDefault?.noPassFail === true && !ownDefault?.passRuleId;
  const classRule = classSaysNone || schoolSaysNone ? null : named(ownDefault?.passRuleId ?? schoolDefault?.passRuleId) ?? oldRule;
  // From the nearest choice outwards: this class's own result, the class, the result for every class.
  const ruleFor = (setup: Facts["setups"][number] | undefined): Rule | null => {
    if (setup?.noPassFail) return null;
    if (setup && setup.classId === null && classSaysNone) return null;
    return named(setup?.passRuleId) ?? classRule;
  };
  const classScale = ownDefault?.gradingScaleId ?? schoolDefault?.gradingScaleId ?? f.scales.find((s) => s.isDefault)?.id ?? null;
  const gradeOf = (percent: number, scaleId: string | null): string | null => {
    const p = Math.min(100, Math.max(0, percent));
    const fits = f.bands.filter((b) => b.gradingScaleId === scaleId && p >= Number(b.minMarks) && p <= Number(b.maxMarks));
    return fits.sort((a, b) => Number(b.minMarks) - Number(a.minMarks))[0]?.gradeLabel ?? null;
  };
  const pointOf = (label: string | null, scaleId: string | null): number | null => num(f.bands.find((b) => b.gradingScaleId === scaleId && b.gradeLabel === label)?.gradePoint);
  const scaleOf = (subjectId: string) => {
    const own = subject.get(subjectId)!.scaleId;
    return own && f.bands.some((b) => b.gradingScaleId === own) ? own : classScale;
  };

  const setupOf = (key: string) => forClass(f.setups.filter((s) => (key === "final" ? s.kind === "final" : s.kind === "term" ? key === `term:${s.termId}` : s.kind === "exam" && key === `exam:${s.examId}`)));
  const plain = (from: string[], only: string[] | null = null): Line => ({ from, best: null, parts: null, weight: 1, mustPass: false, only });
  const shapes = new Map<string, Shape>();
  const shapeOf = (key: string): Shape => {
    const known = shapes.get(key);
    if (known) return known;
    const kind = key === "final" ? "final" : key.startsWith("term:") ? "term" : "exam";
    const setup = setupOf(key);
    let lines: Line[];
    if (setup) {
      const rows = f.lines.filter((l) => l.line.setupId === setup.id);
      lines = [...new Map(rows.map((r) => [r.line.id, r.line])).values()].map((l) => ({
        from: rows.filter((r) => r.line.id === l.id).map((r) => (r.source.examId ? `paper:${r.source.examId}` : `term:${r.source.termId}`)),
        best: l.best,
        parts: l.partNames ? l.partNames.map(low) : null,
        weight: l.weight ? Number(l.weight) : 1,
        mustPass: l.mustPass,
        only: l.subjectIds?.length ? l.subjectIds : null,
      }));
    } else if (kind === "exam") lines = [plain([`paper:${key.slice(5)}`])];
    else if (kind === "term") {
      const last = countingIn(key.slice(5)).at(-1);
      lines = last ? [plain([`paper:${last.id}`])] : [];
    } else {
      const inOrder = [...f.termRows].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
      const last = inOrder.filter((t) => countingIn(t.id).length > 0).at(-1) ?? inOrder.at(-1);
      lines = last ? [plain([`term:${last.id}`])] : [];
    }
    if (kind === "term") {
      // Once-a-term subjects come only from the exams that carry them.
      const carriers = classExams.filter((e) => e.termId === key.slice(5) && e.carriesTermGrades);
      const once = [...subject].filter(([, s]) => s.oncePerTerm);
      const grades = once.filter(([, s]) => s.graded).map(([id]) => id);
      const numbers = once.filter(([, s]) => !s.graded).map(([id]) => id);
      if (carriers.length && grades.length) lines.push(plain(carriers.map((e) => `paper:${e.id}`), grades));
      if (carriers.length && numbers.length) lines.push(plain([`paper:${carriers.at(-1)!.id}`], numbers));
    }
    const claimed = new Set(lines.flatMap((l) => l.only ?? []));
    if (claimed.size) lines = lines.map((l) => (l.only ? l : { ...l, only: [...subject.keys()].filter((id) => !claimed.has(id)) }));
    const shape: Shape = { kind, add: setup ? setup.method === "add_up" : true, lines, rule: ruleFor(setup) };
    shapes.set(key, shape);
    return shape;
  };

  // ----- one paper
  type Sheet = { parts: Part[]; marks: Map<string, Mark>; bar: number | null };
  const paperOf = (child: Facts["children"][number], examId: string, subjectId: string): Sheet | null => {
    const all = papersOf(examId).filter((p) => p.subjectId === subjectId);
    const wrote = (id: string) => partsOfPaper(id).some((c) => markOf.has(`${child.id}/${c.id}`));
    const mine = all.find((p) => p.sectionId !== null && p.sectionId === child.sectionId) ?? all.find((p) => p.sectionId === null);
    const paper = mine && wrote(mine.id) ? mine : all.find((p) => wrote(p.id)) ?? mine;
    if (!paper) return null;
    const comps = partsOfPaper(paper.id);
    if (comps.length === 0) return null;
    const day = comps.map((c) => c.partDate ?? paper.examDate).reduce((a, b) => (a < b ? a : b));
    if (!wrote(paper.id) && child.joined > day) return null;
    // A second chance belongs only to those who sat it.
    if (!wrote(paper.id) && f.examRows.some((e) => e.id === examId && isSecondChance(e))) return null;
    return {
      parts: comps.map((c) => ({ name: low(c.name), max: Number(c.maxMarks), pass: Number(c.passMarks), must: c.isMandatoryPass })),
      marks: new Map(comps.map((c) => [low(c.name), markOf.get(`${child.id}/${c.id}`) ?? { kind: "none" as const }])),
      bar: paper.passMarksOwn ? Number(paper.passMarks) : null,
    };
  };
  const tally = (sheet: Sheet, only: string[] | null, rule: Rule | null): Score | null => {
    const inUse = sheet.parts.filter((p) => !only || only.includes(p.name));
    const kindOf = (p: Part) => sheet.marks.get(p.name)?.kind ?? "none";
    const kept = inUse.filter((p) => !(kindOf(p) === "exempt" && (rule?.exemptLeaves ?? true)));
    if (kept.length === 0) return null;
    const numbers = kept.filter((p) => kindOf(p) !== "grade");
    const gotOn = (p: Part) => { const m = sheet.marks.get(p.name); return m?.kind === "marks" ? m.value : 0; };
    const grade = kept.map((p) => sheet.marks.get(p.name)).filter((m): m is { kind: "grade"; label: string } => m?.kind === "grade").at(-1)?.label ?? null;
    const max = add(numbers.map((p) => p.max));
    return {
      got: add(numbers.map(gotOn)),
      max,
      pass: sheet.bar !== null && !only ? (max * sheet.bar) / 100 : add(numbers.map((p) => p.pass)),
      parts: new Map(numbers.map((p) => [p.name, { got: gotOn(p), max: p.max, pass: p.pass }])),
      grade,
      missing: numbers.some((p) => kindOf(p) === "none"),
      absent: kept.every((p) => kindOf(p) === "absent"),
      rough: false,
      partFailed: numbers.some((p) => p.must && (gotOn(p) < p.pass || (kindOf(p) === "absent" && (rule?.absentFails ?? true)))),
    };
  };
  const written = (child: Facts["children"][number], examId: string, subjectId: string, only: string[] | null, rule: Rule | null): Score | null => {
    let sheet = paperOf(child, examId, subjectId);
    if (!sheet) return null;
    let held = false;
    let rough = false;
    for (const again of classExams.filter((e) => isSecondChance(e) && e.linkedExamId === examId)) {
      const extra = paperOf(child, again.id, subjectId);
      if (!extra || [...extra.marks.values()].every((m) => m.kind === "none")) continue;
      const before = tally(sheet, null, rule);
      const same: boolean = extra.parts.every((p) => sheet!.parts.some((q) => q.name === p.name));
      const whole = add(sheet.parts.map((p) => p.max)) / add(extra.parts.map((p) => p.max));
      const grown = (name: string, m: Mark): Mark => {
        if (m.kind !== "marks") return m;
        const by = same ? sheet!.parts.find((q) => q.name === name)!.max / extra.parts.find((q) => q.name === name)!.max : whole;
        return { kind: "marks", value: m.value * by };
      };
      const fresh = [...extra.marks].filter(([, m]) => !same || m.kind !== "none").map(([n, m]) => [n, grown(n, m)] as const);
      const next: Sheet = same
        ? { ...sheet, marks: new Map([...sheet.marks, ...fresh]) }
        : { parts: extra.parts.map((p) => ({ ...p, max: p.max * whole, pass: p.pass * whole })), marks: new Map(fresh), bar: extra.bar };
      if (again.examType === "supplementary") {
        const failed = !before || before.got < before.pass || before.partFailed || before.absent || [...sheet.marks.values()].some((m) => m.kind === "medical");
        if (failed) { sheet = next; held = again.supplementaryCappedAtPass; rough = true; }
      } else {
        const after = tally(next, null, rule);
        if (after && (!before || share(after) > share(before) + 0.001)) { sheet = next; held = false; rough = true; }
      }
    }
    const score = tally(sheet, only, rule);
    return score && { ...score, rough, got: held ? Math.min(score.got, score.pass) : score.got };
  };

  // ----- what a subject is out of, for the whole class
  const paperFull = new Map<string, number>();
  const outOf = (key: string, subjectId: string): number => {
    if (key.startsWith("paper:")) {
      const examId = key.slice(6);
      const s = subject.get(subjectId)!;
      if (s.join) {
        const each = s.members.map((m) => outOf(key, m));
        return s.join === "add_up" ? add(each) : Math.max(0, ...each);
      }
      const at = `${examId}/${subjectId}`;
      if (!paperFull.has(at)) {
        // Only papers somebody in the class sat or still has to sit.
        const fulls = f.children.map((c) => { const p = paperOf(c, examId, subjectId); return p ? add(p.parts.map((x) => x.max)) : 0; });
        paperFull.set(at, Math.max(0, ...fulls));
      }
      return paperFull.get(at)!;
    }
    const shape = shapeOf(key);
    const lines = shape.lines.filter((l) => !l.only || l.only.includes(subjectId));
    if (!shape.add) return lines.some((l) => l.parts) ? 100 : Math.max(0, ...lines.flatMap((l) => l.from.map((k) => outOf(k, subjectId))));
    return add(lines.map((l) => add(l.from.map((k) => outOf(k, subjectId)).sort((a, b) => b - a).slice(0, l.best ?? undefined))));
  };

  // ----- joining
  const summed = (xs: Score[]): Score => {
    const parts = new Map<string, Piece>();
    for (const x of xs) for (const [n, p] of x.parts) { const c = parts.get(n) ?? { got: 0, max: 0, pass: 0 }; parts.set(n, { got: c.got + p.got, max: c.max + p.max, pass: c.pass + p.pass }); }
    return { got: add(xs.map((x) => x.got)), max: add(xs.map((x) => x.max)), pass: add(xs.map((x) => x.pass)), parts, grade: xs.map((x) => x.grade).filter((g) => g !== null).at(-1) ?? null, missing: xs.some((x) => x.missing), absent: xs.every((x) => x.absent), partFailed: xs.some((x) => x.partFailed), rough: xs.some((x) => x.rough) };
  };
  const blended = (xs: { score: Score; weight: number }[], full: number): Score => {
    const mean = (of: { piece: Piece; weight: number }[], value: (p: Piece) => number) => add(of.map((x) => value(x.piece) * x.weight)) / add(of.map((x) => x.weight));
    const wholes = xs.map((x) => ({ piece: x.score as Piece, weight: x.weight }));
    const parts = new Map<string, Piece>();
    for (const name of new Set(xs.flatMap((x) => [...x.score.parts.keys()]))) {
      const having = xs.filter((x) => x.score.parts.has(name)).map((x) => ({ piece: x.score.parts.get(name)!, weight: x.weight }));
      parts.set(name, { got: mean(having, share), max: 100, pass: mean(having, lineOf) });
    }
    const rest = summed(xs.map((x) => x.score));
    const out = rest.max === 0 ? 0 : full || 100;
    return { ...rest, rough: true, parts, got: (mean(wholes, share) * out) / 100, max: out, pass: (mean(wholes, lineOf) * out) / 100 };
  };
  const sourceScore = (child: Facts["children"][number], key: string, subjectId: string, only: string[] | null, rule: Rule | null): Score | null => {
    if (!key.startsWith("paper:")) {
      const s = resultOf(child, key).subjects.get(subjectId)?.score ?? null;
      if (!s || !only) return s;
      const parts = new Map([...s.parts].filter(([n]) => only.includes(n)));
      return parts.size ? { ...s, ...summed([...parts.values()].map((p) => ({ ...s, ...p, parts: new Map() }))), parts } : null;
    }
    const examId = key.slice(6);
    const s = subject.get(subjectId)!;
    if (!s.join) return written(child, examId, subjectId, only, rule);
    const each = s.members.filter((m) => takes(child.id, m)).map((m) => written(child, examId, m, only, rule)).filter((x): x is Score => x !== null);
    if (each.length === 0) return null;
    const joined = s.join === "add_up" ? summed(each) : blended(each.map((score) => ({ score, weight: 1 })), outOf(key, subjectId));
    return { ...joined, parts: new Map(), partFailed: false };
  };

  // ----- one child's result
  type Outcome = { subjects: Map<string, Sub>; total: number | null; full: number | null; percent: number | null; passed: boolean | null; outcome: string | null; missing: boolean; close: boolean };
  const done = new Map<string, Outcome>();
  const resultOf = (child: Facts["children"][number], key: string): Outcome => {
    const at = `${key}/${child.id}`;
    const known = done.get(at);
    if (known) return known;
    const shape = shapeOf(key);
    const rule = shape.rule;
    const subs = new Map<string, Sub>();
    for (const [subjectId, s] of subject) {
      if (!has(child.id, subjectId)) continue;
      const lines: { score: Score; weight: number }[] = [];
      for (const l of shape.lines) {
        if (l.only && !l.only.includes(subjectId)) continue;
        let xs = l.from.map((k) => sourceScore(child, k, subjectId, l.parts, rule)).filter((x): x is Score => x !== null);
        if (xs.length === 0) continue;
        if (l.best) xs = [...xs].sort((a, b) => share(b) - share(a)).slice(0, l.best);
        lines.push({ score: shape.add ? summed(xs) : blended(xs.map((score) => ({ score, weight: 1 })), outOf(key, subjectId)), weight: l.weight });
      }
      if (lines.length === 0) continue;
      const score = shape.add ? summed(lines.map((l) => l.score)) : blended(lines, outOf(key, subjectId));
      if (shape.kind !== "exam") score.partFailed = s.ownParts.some((n) => { const p = score.parts.get(n); return !!p && (Math.round(share(p) * 100 + 1e-6) < Math.round(lineOf(p) * 100 + 1e-6) || (!score.rough && p.got < p.pass - 1e-7)); });
      if (!s.graded && score.grade !== null) score.missing = true;
      if (s.graded || score.max === 0) {
        const label = score.grade ?? (s.graded && score.max > 0 && !score.missing && !score.absent ? gradeOf(share(score), scaleOf(subjectId)) : null);
        const unread = score.missing || (score.max > 0 && !score.absent && score.grade === null);
        subs.set(subjectId, { score: { ...score, grade: label }, percent: null, line: null, passed: !rule || !s.graded ? null : label === null ? (unread ? null : false) : !rule.failing.includes(label), close: false });
        continue;
      }
      const bump = f.adjustments.find((a) => a.studentId === child.id && a.subjectId === subjectId && (a.resultKind === "exam" ? key === `exam:${a.examId}` : a.resultKind === "term" ? key === `term:${a.termId}` : key === "final"));
      if (bump) score.got += Number(bump.marks);
      if (shape.kind !== "exam" && rule?.subjectPercent != null) score.pass = (score.max * rule.subjectPercent) / 100;
      subs.set(subjectId, { score, percent: share(score), line: lineOf(score), passed: null, close: false });
    }
    // Grace: must-pass subjects first, then the furthest below, until it runs out.
    // It is given in hundredths, as the card prints it.
    const short = (x: { percent: number | null; line: number | null }) => Math.round(x.line! * 100 + 1e-6) - Math.round(x.percent! * 100 + 1e-6);
    let left = rule?.graceAll ?? 0;
    const counts = (id: string) => subject.get(id)!.counts;
    const below = [...subs].filter(([id, x]) => counts(id) && x.percent !== null && short(x) > 0);
    const weight = (id: string) => (rule?.mustPass.includes(id) ? 0 : 1);
    below.sort(([a, x], [b, y]) => weight(a) - weight(b) || short(y) - short(x) || (a < b ? -1 : 1));
    for (const [, x] of below) {
      const printed = Math.min(short(x) / 100, rule?.graceEach ?? 0, left);
      if (printed <= 0) continue;
      left -= printed;
      // Enough to reach the line lands exactly on it.
      const give = Math.round(printed * 100) === short(x) ? x.line! - x.percent! : printed;
      x.percent! += give;
      x.score.got += (give * x.score.max) / 100;
      x.score.rough = true;
    }
    for (const [, x] of subs) {
      if (x.percent === null) continue;
      x.close = x.score.rough && Math.abs(x.percent - x.line!) < HAIR;
      if (rule) x.passed = x.percent >= x.line! - 1e-7 && !x.score.partFailed;
    }
    const counted = [...subs].filter(([id, x]) => counts(id) && x.percent !== null).map(([, x]) => x);
    const total = counted.length ? add(counted.map((x) => x.score.got)) : null;
    const full = counted.length ? add(counted.map((x) => x.score.max)) : null;
    const percent = total === null || !full ? null : (100 * total) / full;

    const expected = [...subject.keys()].some((id) => counts(id) && has(child.id, id));
    const empty = expected ? counted.length === 0 : ![...subs.values()].some((x) => x.percent !== null || x.score.grade !== null || x.score.absent);
    const bad = [...subs].filter(([id, x]) => x.passed === false && (counts(id) || rule?.mustPass.includes(id)));
    let passed: boolean | null = null;
    let close = [...subs].some(([id, x]) => x.close && !x.score.partFailed && (counts(id) || rule?.mustPass.includes(id)));
    let onlySubjects = true;
    if (rule && !empty) {
      const mine = [...subs].filter(([id]) => counts(id)).map(([, x]) => x);
      const enough = mine.filter((x) => x.passed).length >= (rule.need ?? mine.length);
      const musts = rule.mustPass.every((id) => subs.get(id)?.passed !== false);
      const overall = rule.overall === null || (percent ?? 0) >= rule.overall - 1e-9;
      const off = rule.overall === null ? 1 : Math.abs((percent ?? 0) - rule.overall);
      const exact = off < 1e-9 && !counted.some((x) => x.score.rough);
      if (off < HAIR && !exact) close = true;
      const sources = shape.lines.filter((l) => l.mustPass).flatMap((l) => l.from).map((k) => resultOf(child, k.replace("paper:", "exam:")));
      if (sources.some((x) => x.close)) close = true;
      const sourcesOk = sources.every((x) => x.passed !== false);
      passed = enough && musts && overall && sourcesOk;
      onlySubjects = overall && sourcesOk;
    }
    let outcome: string | null = null;
    if (shape.kind === "final") {
      const setup = setupOf("final");
      const days = attendance.get(child.id) ?? null;
      const top = Math.max(...f.allClasses.filter((c) => c.isActive).map((c) => c.numericOrder));
      const whenFailed = setup?.whenFailed ?? (old?.compartmentAllowed && old.maxSubjectsForCompartment ? "compartment" : "not_promoted");
      const allowed = setup?.whenFailed ? setup.compartmentMaxSubjects ?? 1 : old?.maxSubjectsForCompartment ?? 1;
      if (num(setup?.minAttendancePercent) && days !== null && days < Number(setup!.minAttendancePercent)) outcome = "not_promoted_attendance";
      else if (empty) outcome = null;
      else if (passed !== false) outcome = f.allClasses.find((c) => c.id === f.classId)?.numericOrder === top ? "passed" : "promoted";
      else if (whenFailed === "promote_anyway") outcome = "promoted_needs_support";
      else if (whenFailed === "re_exam") outcome = "re_exam";
      else if (whenFailed === "compartment") outcome = onlySubjects && bad.length <= allowed ? "compartment" : "not_promoted";
      else outcome = "not_promoted";
    }
    const out: Outcome = { subjects: subs, total, full, percent, passed, outcome, missing: [...subs.values()].some((x) => x.score.missing), close };
    done.set(at, out);
    return out;
  };
  return { resultOf, children: f.children, setupOf, gradeOf, pointOf, scaleOf, classScale, counts: (id: string) => subject.get(id)?.counts ?? false };
}

/** Works the class's result out again and lists where the two sums differ. Empty = they agree. */
export async function secondLook(
  exec: DbLike,
  at: { schoolId: string; academicYearId: string; classId: string; target: ResultTarget },
  view: ClassResultView,
): Promise<Disagreement[]> {
  const facts = await read(exec, at);
  const calc = calculator(facts, new Map(view.students.map((s) => [s.studentId, num(s.attendancePercent)])));
  const key = at.target.kind === "exam" ? `exam:${at.target.examId}` : at.target.kind === "term" ? `term:${at.target.termId}` : "final";
  const setup = calc.setupOf(key);
  const asPercent = setup?.display === "percent";
  const found: Disagreement[] = [];

  for (const child of calc.children) {
    const first = view.students.find((s) => s.studentId === child.id);
    const mine = calc.resultOf(child, key);
    const differ = (what: string, a: unknown, b: unknown) => found.push({ studentId: child.id, what, published: String(a), second: typeof b === "number" ? b.toFixed(3) : String(b) });
    if (!first) { differ("student", "not listed", "in the class"); continue; }
    const number = (what: string, a: string | null, b: number | null, slack: number) => {
      if (a === null || b === null ? a !== b : Math.abs(Number(a) - b) > slack) differ(what, a, b);
    };
    for (const id of new Set([...first.subjects.map((s) => s.subjectId), ...mine.subjects.keys()])) {
      const a = first.subjects.find((s) => s.subjectId === id);
      const b = mine.subjects.get(id);
      if (!a || !b) { differ(`subject ${id}`, a ? "shown" : "not shown", b ? "shown" : "not shown"); continue; }
      const full = asPercent ? 100 : b.score.max;
      number(`percent of ${id}`, a.percent, b.percent, HAIR);
      number(`marks of ${id}`, a.marks, b.percent === null ? null : asPercent ? b.percent : b.score.got, 0.006 + (HAIR * full) / 100);
      number(`full marks of ${id}`, a.fullMarks, b.percent === null ? null : full, 0.006);
      if (a.passed !== b.passed && !b.close) differ(`pass of ${id}`, a.passed, b.passed);
      if (a.incomplete !== b.score.missing) differ(`missing marks of ${id}`, a.incomplete, b.score.missing);
      const grade = b.percent === null ? b.score.grade : calc.gradeOf(Number(a.percent), calc.scaleOf(id));
      if (a.grade !== grade) differ(`grade of ${id}`, a.grade, grade);
    }
    number("percent", first.percent, mine.percent, HAIR + 0.02);
    number("total", first.total, mine.total === null ? null : asPercent ? mine.percent : mine.total, 0.01 * (first.subjects.length + 1) + (HAIR * (mine.full ?? 0)) / 100);
    number("full marks", first.fullMarks, mine.full === null ? null : asPercent ? 100 : mine.full, 0.01);
    if (first.percent !== null && first.grade !== calc.gradeOf(Number(first.percent), calc.classScale)) differ("grade", first.grade, calc.gradeOf(Number(first.percent), calc.classScale));
    // The grade point: the plain average of the counted subjects' points.
    const points = first.subjects.filter((s) => s.percent !== null && calc.counts(s.subjectId)).map((s) => calc.pointOf(s.grade, calc.scaleOf(s.subjectId))).filter((p): p is number => p !== null);
    number("grade point", first.card.gradePoint, points.length ? add(points) / points.length : null, 0.0051);
    if (!mine.close && first.passed !== mine.passed) differ("pass", first.passed, mine.passed);
    if (!mine.close && first.outcome !== mine.outcome) differ("outcome", first.outcome, mine.outcome);
    if (first.incomplete !== mine.missing) differ("missing marks", first.incomplete, mine.missing);
  }
  for (const s of view.students) if (!calc.children.some((c) => c.id === s.studentId)) found.push({ studentId: s.studentId, what: "student", published: "listed", second: "not in the class" });

  // Ranks, from the numbers as they will be printed.
  const pointed = view.students.some((s) => s.card.gradePoint !== null);
  const scoreOf = (s: ClassResultView["students"][number]) => num(setup?.rankBy === "grade_point" && pointed ? s.card.gradePoint : setup?.rankBy === "total" ? s.total : s.percent);
  const groupOf = { class: () => "all", section: (id: string) => calc.children.find((c) => c.id === id)?.sectionId ?? null, stream: (id: string) => { const c = calc.children.find((x) => x.id === id); return c?.stream ?? c?.sectionStream ?? null; } };
  for (const kind of ["class", "section", "stream"] as const) {
    for (const s of view.students) {
      const group = groupOf[kind](s.studentId);
      const own = scoreOf(s);
      const better = view.students.filter((o) => groupOf[kind](o.studentId) === group).map(scoreOf).filter((x): x is number => x !== null && own !== null && x > own);
      const rank = own === null || group === null ? null : 1 + (setup?.rankTies === "dense" ? new Set(better).size : better.length);
      if (s.ranks[kind] !== rank) found.push({ studentId: s.studentId, what: `${kind} rank`, published: String(s.ranks[kind]), second: String(rank) });
    }
  }
  return found;
}
