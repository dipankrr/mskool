import type { DataScope } from "@repo/authz";
import {
  DEFAULT_WEEK,
  GRADED_ONLY_SUBJECTS,
  PLAIN_PASS_RULE,
  STARTER_SUBJECT_TYPES,
  boardOfSchool,
  gradingPreset,
  mostlyCharged,
  moveTerms,
  nationalHolidays,
  sameDayIn,
  shiftDate,
  starterFees,
  termsFor,
  type CopySource,
  type TemplateDraft,
} from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  attendanceWeekPatterns,
  classes,
  classResultDefaults,
  classSubjectMappings,
  feeStructures,
  gradingScaleBands,
  gradingScales,
  passRules,
  resultSetupLines,
  resultSetupLineSources,
  resultSetups,
  schools,
  sections,
  subjects,
  subjectTypes,
  terms,
} from "@repo/db/schema";
import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { datesBetween, isFixedDate } from "./calendar-tools";
import { monthsBetween } from "./fees-maths";
import { refuse } from "./service-error";
import { setupFeesService } from "./setup-fees.service";

/**
 * COPY FROM ANOTHER BRANCH (ADR-087, D9). A trust's second school usually runs
 * like its first, so its setup is read into the same editable draft a template
 * makes: nothing is written until "Create all of it", and creating merges.
 * Fees come with their amounts, because those are the trust's own; billing is
 * never started by a copy.
 *
 * The router checks the caller's rights at BOTH branches.
 */

type Session = { id: string; startDate: string; endDate: string };

/** The branch's running session, else its latest. */
async function sessionOf(schoolId: string): Promise<Session | null> {
  const [row] = await db
    .select({ id: academicYears.id, startDate: academicYears.startDate, endDate: academicYears.endDate })
    .from(academicYears)
    .where(eq(academicYears.schoolId, schoolId))
    .orderBy(desc(academicYears.isCurrent), desc(academicYears.startDate))
    .limit(1);
  return row ?? null;
}

/** Whole-number weights adding up to 100. */
function wholeWeights(n: number): number[] {
  const each = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? 100 - each * (n - 1) : each));
}

/** The branch's normal week and its holidays, moved into the new session. */
async function calendarOf(schoolId: string, from: Session, to: Session): Promise<TemplateDraft["calendar"]> {
  const [patterns, rows] = await Promise.all([
    db
      .select({ from: attendanceWeekPatterns.fromDate, to: attendanceWeekPatterns.toDate, weekdays: attendanceWeekPatterns.weekdays })
      .from(attendanceWeekPatterns)
      .where(and(eq(attendanceWeekPatterns.schoolId, schoolId), eq(attendanceWeekPatterns.academicYearId, from.id))),
    db
      .select({ date: academicCalendar.date, dayType: academicCalendar.dayType, reason: academicCalendar.reason })
      .from(academicCalendar)
      .where(and(eq(academicCalendar.schoolId, schoolId), eq(academicCalendar.academicYearId, from.id)))
      .orderBy(asc(academicCalendar.date)),
  ]);
  if (rows.length === 0) return { week: [...DEFAULT_WEEK], weekChanges: [], days: nationalHolidays(to) };
  // A week changed for part of the year (Saturdays off in December): the one in force longest is the normal one, the rest are changes to it.
  const length = (p: { from: string; to: string }) => Date.parse(p.to) - Date.parse(p.from);
  const main = [...patterns].sort((x, y) => length(y) - length(x))[0];
  const plain = (days: readonly string[]) => days.map((d) => (d === "working" || d === "half_day" ? d : "weekend"));
  const week = main ? plain(main.weekdays) : [...DEFAULT_WEEK];
  const weekChanges = patterns
    .filter((p) => p !== main && p.weekdays.join() !== main?.weekdays.join())
    .map((p) => ({
      from: p.from <= from.startDate ? to.startDate : sameDayIn(p.from, to),
      to: p.to >= from.endDate ? to.endDate : sameDayIn(p.to, to),
      week: plain(p.weekdays),
    }))
    .filter((p) => p.from >= to.startDate && p.to <= to.endDate && p.from <= p.to)
    .sort((a, b) => a.from.localeCompare(b.from));

  const off = new Set(rows.filter((r) => r.dayType === "weekend").map((r) => r.date));
  const days: TemplateDraft["calendar"]["days"] = [];
  let last: { to: string; type: string; name: string } | null = null;
  for (const r of rows) {
    // An unnamed half day is just the normal week's Saturday.
    if (r.dayType === "working" || r.dayType === "weekend" || (r.dayType === "half_day" && !r.reason)) continue;
    const name = r.reason ?? (r.dayType === "exam_day" ? "Exam" : "Holiday");
    // Christmas stays on 25 December, whenever either session starts.
    const date = sameDayIn(r.date, to);
    if (date < to.startDate || date > to.endDate) continue;
    // A break is one entry, weekends inside it included.
    const gap = last ? datesBetween(last.to, r.date).slice(1, -1) : [];
    const open = days[days.length - 1];
    if (open && last && last.type === r.dayType && last.name === name && date > open.to && gap.length <= 3 && gap.every((d) => off.has(d))) {
      open.to = date;
    } else {
      days.push({ from: date, to: date, dayType: r.dayType, name, ...(date === r.date || isFixedDate(r.date) ? {} : { check: true }) });
    }
    last = { to: r.date, type: r.dayType, name };
  }
  return { week, weekChanges, days: days.sort((a, b) => a.from.localeCompare(b.from)).slice(0, 200) };
}

/** Each term's weight in the school-wide weighted final result, if it has one. */
async function finalWeights(schoolId: string, yearId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ termId: resultSetupLineSources.termId, weight: resultSetupLines.weight })
    .from(resultSetups)
    .innerJoin(resultSetupLines, eq(resultSetupLines.setupId, resultSetups.id))
    .innerJoin(resultSetupLineSources, eq(resultSetupLineSources.lineId, resultSetupLines.id))
    .where(
      and(
        eq(resultSetups.schoolId, schoolId),
        eq(resultSetups.academicYearId, yearId),
        eq(resultSetups.kind, "final"),
        eq(resultSetups.choice, "weighted"),
        isNull(resultSetups.classId),
      ),
    );
  return new Map(rows.flatMap((r) => (r.termId && r.weight !== null ? [[r.termId, Number(r.weight)] as const] : [])));
}

/**
 * Fees priced month by month, laid on the new session's months by name: free
 * in May stays free in May, and an exam fee in September and March stays in
 * those two, however long either session is and whenever it starts.
 */
export function moveFees(fees: TemplateDraft["fees"], from: Pick<Session, "startDate" | "endDate">, to: Pick<Session, "startDate" | "endDate">): TemplateDraft["fees"] {
  const months = (s: Pick<Session, "startDate" | "endDate">) => monthsBetween(s.startDate, s.endDate).map((m) => m.month);
  const old = months(from);
  // The place each new month had in the old session; -1 for one it didn't have.
  const was = months(to).map((m) => old.indexOf(m));
  const kept = was.flatMap((j, i) => (j < 0 || fees.months.includes(j) ? [i] : []));
  const inside = (iso: string) => (iso >= to.startDate && iso <= to.endDate ? iso : null);
  return {
    ...fees,
    months: fees.months.length === 0 || kept.length === was.length ? [] : kept,
    plans: fees.plans.map((p) => ({
      ...p,
      lines: p.lines.map((l) => {
        if (l.frequency !== "monthly") return { ...l, ...(l.dueDates ? { dueDates: l.dueDates.map((d) => d && inside(shiftDate(d, from, to))) } : {}) };
        const rest = l.periods && mostlyCharged(l.periods) ? l.amount : null;
        return {
          ...l,
          periods: l.periods ? was.map((j) => (j < 0 ? rest : (l.periods![j] ?? null))) : null,
          ...(l.dueDates ? { dueDates: was.map((j) => (j >= 0 && l.dueDates![j] ? inside(sameDayIn(l.dueDates![j]!, to)) : null)) } : {}),
        };
      }),
    })),
  };
}

export const setupCopyService = {
  /** What each of these branches has to copy. Ones with no classes are left out. */
  async listSources(organizationId: string, schoolIds: string[]): Promise<CopySource[]> {
    if (schoolIds.length === 0) return [];
    const [names, classCounts, subjectCounts, plans] = await Promise.all([
      db
        .select({ id: schools.id, name: schools.name })
        .from(schools)
        .where(and(eq(schools.organizationId, organizationId), inArray(schools.id, schoolIds), eq(schools.isActive, true)))
        .orderBy(asc(schools.name)),
      db
        .select({ id: classes.schoolId, n: count() })
        .from(classes)
        .where(and(inArray(classes.schoolId, schoolIds), eq(classes.isActive, true)))
        .groupBy(classes.schoolId),
      db
        .select({ id: subjects.schoolId, n: count() })
        .from(subjects)
        .where(and(inArray(subjects.schoolId, schoolIds), eq(subjects.isActive, true)))
        .groupBy(subjects.schoolId),
      // Counted over the session the copy reads, so the number matches what comes across.
      Promise.all(
        schoolIds.map(async (id) => {
          const year = await sessionOf(id);
          if (!year) return { id, n: 0 };
          const [row] = await db
            .select({ n: count() })
            .from(feeStructures)
            .where(and(eq(feeStructures.schoolId, id), eq(feeStructures.academicYearId, year.id), eq(feeStructures.isActive, true)));
          return { id, n: row?.n ?? 0 };
        }),
      ),
    ]);
    const at = (rows: { id: string; n: number }[], id: string) => rows.find((r) => r.id === id)?.n ?? 0;
    return names
      .map((s) => ({ ...s, classes: at(classCounts, s.id), subjects: at(subjectCounts, s.id), feePlans: at(plans, s.id) }))
      .filter((s) => s.classes > 0);
  },

  /** The other branch's setup as an editable draft, its dates moved into this branch's session. */
  async draftFrom(scope: DataScope, fromSchoolId: string, withFees: boolean): Promise<{ draft: TemplateDraft; left: string[] }> {
    const schoolId = requireSchoolId(scope);
    const [to, from] = await Promise.all([sessionOf(schoolId), sessionOf(fromSchoolId)]);
    if (!to) throw refuse("BAD_REQUEST", "Create the session first: classes and subjects belong to a session.");
    const both = await db
      .select({ id: schools.id, board: schools.board, classTeachers: schools.classTeachersEnabled })
      .from(schools)
      .where(and(inArray(schools.id, [fromSchoolId, schoolId]), eq(schools.organizationId, scope.organizationId)));
    const source = both.find((s) => s.id === fromSchoolId);
    const own = both.find((s) => s.id === schoolId);
    if (!source || !own) throw refuse("NOT_FOUND", "That branch was not found.");

    const yearId = from?.id;
    const [classRows, sectionRows, mapRows, allTypes, termRows, weights, scaleRows, ruleRows, defaults, calendar, copiedFees] = await Promise.all([
      db
        .select({ id: classes.id, name: classes.name, order: classes.numericOrder })
        .from(classes)
        .where(and(eq(classes.schoolId, fromSchoolId), eq(classes.isActive, true)))
        .orderBy(asc(classes.numericOrder)),
      yearId
        ? db
            .select({ classId: sections.classId, name: sections.name })
            .from(sections)
            .where(and(eq(sections.academicYearId, yearId), eq(sections.status, "active")))
            .orderBy(asc(sections.name))
        : [],
      yearId
        ? db
            .select({
              classId: classSubjectMappings.classId,
              subject: subjects.name,
              typeId: classSubjectMappings.subjectTypeId,
              elective: classSubjectMappings.isElective,
            })
            .from(classSubjectMappings)
            .innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId))
            .where(eq(classSubjectMappings.academicYearId, yearId))
            .orderBy(asc(classSubjectMappings.sequenceNumber), asc(subjects.name))
        : [],
      db
        .select()
        .from(subjectTypes)
        .where(eq(subjectTypes.schoolId, fromSchoolId))
        .orderBy(desc(subjectTypes.isDefault), asc(subjectTypes.sequence)),
      yearId
        ? db
            .select({ id: terms.id, name: terms.name, startDate: terms.startDate, endDate: terms.endDate })
            .from(terms)
            .where(eq(terms.academicYearId, yearId))
            .orderBy(asc(terms.sequenceNumber))
        : [],
      yearId ? finalWeights(fromSchoolId, yearId) : new Map<string, number>(),
      db
        .select()
        .from(gradingScales)
        .where(and(eq(gradingScales.schoolId, fromSchoolId), eq(gradingScales.isActive, true)))
        .orderBy(desc(gradingScales.isDefault)),
      db
        .select()
        .from(passRules)
        .where(and(eq(passRules.schoolId, fromSchoolId), eq(passRules.isActive, true))),
      yearId
        ? db
            .select({ classId: classResultDefaults.classId, passRuleId: classResultDefaults.passRuleId, gradingScaleId: classResultDefaults.gradingScaleId })
            .from(classResultDefaults)
            .where(and(eq(classResultDefaults.schoolId, fromSchoolId), eq(classResultDefaults.academicYearId, yearId)))
        : [],
      from ? calendarOf(fromSchoolId, from, to) : { week: [...DEFAULT_WEEK], weekChanges: [], days: nationalHolidays(to) },
      from && withFees ? setupFeesService.readFees(scope.organizationId, fromSchoolId, from) : null,
    ]);
    if (classRows.length === 0) throw refuse("BAD_REQUEST", "That branch has no classes to copy.");

    const left = [...(copiedFees?.left ?? [])];

    // A retired type still on a class's subject comes too: without it, a subject
    // that is only graded would start counting in results.
    const onSubjects = new Set(mapRows.map((m) => m.typeId));
    const kept: typeof allTypes = [];
    const sameType = new Map<string, string>();
    for (const t of allTypes.filter((x) => x.isActive || onSubjects.has(x.id))) {
      const twin = kept.find((x) => x.name.trim().toLowerCase() === t.name.trim().toLowerCase());
      if (!twin) kept.push(t);
      sameType.set(t.id, (twin ?? t).name);
    }
    const typeRows = kept;
    // A subject's type is set per class; the draft keeps one per subject, so take the commonest.
    const typeName = sameType;
    const votes = new Map<string, Map<string, number>>();
    const names: string[] = [];
    for (const m of mapRows) {
      if (!names.includes(m.subject)) names.push(m.subject);
      const name = m.typeId ? typeName.get(m.typeId) : undefined;
      if (!name) continue;
      const v = votes.get(m.subject) ?? new Map<string, number>();
      v.set(name, (v.get(name) ?? 0) + 1);
      votes.set(m.subject, v);
    }
    const types: TemplateDraft["subjectTypes"] = typeRows.length
      ? typeRows.map((t) => ({
          name: t.name,
          entered: t.assessmentMode === "term_grade" ? "term_grade" : "exam",
          marks: t.isGradedOnly ? "grade" : "number",
          counts: t.countsTowardResult && !t.isGradedOnly,
        }))
      : STARTER_SUBJECT_TYPES.slice(0, 2);
    const typeOf: Record<string, string> = {};
    for (const s of names) {
      const top = [...(votes.get(s) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (top && types.some((t) => t.name === top)) typeOf[s] = top;
      else if (typeRows.length === 0 && GRADED_ONLY_SUBJECTS.has(s)) typeOf[s] = "Co-curricular";
    }

    const known = termRows.map((t) => weights.get(t.id));
    const usable = known.reduce<number>((a, w) => a + (w ?? 0), 0) === 100 && known.every((w) => w === undefined || Number.isInteger(w));
    const even = wholeWeights(Math.max(1, termRows.length));
    const termList = termRows.map((t, i) => ({
      name: t.name,
      startDate: t.startDate,
      endDate: t.endDate,
      weightage: usable ? (known[i] ?? 0) : even[i]!,
    }));

    // What Exam setup says every class uses, as results read it; else the scale marked as usual.
    const everywhere = defaults.find((d) => d.classId === null);
    const scale = scaleRows.find((x) => x.id === everywhere?.gradingScaleId) ?? scaleRows[0];
    if (defaults.some((d) => d.classId !== null)) left.push("A pass rule or grading scale only some classes use.");
    const bands = scale
      ? await db.select().from(gradingScaleBands).where(eq(gradingScaleBands.gradingScaleId, scale.id)).orderBy(desc(gradingScaleBands.minMarks))
      : [];
    const rule = ruleRows.find((r) => r.id === everywhere?.passRuleId);
    const mustPass = rule?.mustPassSubjectIds.length
      ? (await db.select({ name: subjects.name }).from(subjects).where(inArray(subjects.id, rule.mustPassSubjectIds))).map((x) => x.name).filter((x) => names.includes(x))
      : [];

    const draft: TemplateDraft = {
      // This branch's own board, picked when it was made: copying a setup doesn't change it.
      board: boardOfSchool(own.board),
      classTeachers: source.classTeachers,
      subjects: names,
      classes: classRows.map((c) => {
        const own = mapRows.filter((m) => m.classId === c.id);
        const secs = sectionRows.filter((x) => x.classId === c.id).map((x) => x.name);
        return {
          name: c.name,
          order: c.order,
          sections: secs.length ? secs : ["A"],
          subjects: own.map((m) => m.subject),
          electives: own.filter((m) => m.elective).map((m) => m.subject),
        };
      }),
      terms: from ? moveTerms(termList, from, to) : termsFor("two_terms", to),
      calendar,
      subjectTypes: types,
      typeOf,
      grading:
        scale && bands.length
          ? {
              name: scale.name,
              bands: bands.map((b) => ({
                gradeLabel: b.gradeLabel,
                minMarks: Number(b.minMarks),
                gradePoint: b.gradePoint === null ? null : Number(b.gradePoint),
                descriptor: b.descriptor ?? "",
              })),
            }
          : gradingPreset("cbse_9"),
      passRule: rule
        ? {
            name: rule.name,
            mustPass,
            failingGrades: rule.failingGrades,
            absentFailsPaper: rule.absentFailsPaper,
            exemptLeavesFullMarks: rule.exemptLeavesFullMarks,
            percent: rule.subjectPassPercent === null ? null : Number(rule.subjectPassPercent),
            minSubjects: rule.minSubjects,
            overallPercent: rule.overallPercentMin === null ? null : Number(rule.overallPercentMin),
            grace:
              rule.graceAllowed && rule.gracePerSubject && rule.graceTotal
                ? { perSubject: Number(rule.gracePerSubject), total: Number(rule.graceTotal) }
                : null,
          }
        : { ...PLAIN_PASS_RULE },
      fees: copiedFees && from ? moveFees(copiedFees.fees, from, to) : starterFees(),
    };
    return { draft, left };
  },
};
