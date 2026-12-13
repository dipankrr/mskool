import type { DataScope } from "@repo/authz";
import {
  GRADED_ONLY_SUBJECTS,
  gradingPreset,
  moveTerms,
  termsFor,
  type Board,
  type CopyFeesOutput,
  type CopySource,
  type SubjectKind,
  type TemplateDraft,
} from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  classResultDefaults,
  classSubjectMappings,
  feeHeads,
  feeLinePeriods,
  feeSessionSettings,
  feeStructureLines,
  feeStructures,
  feeStructureSections,
  gradingScaleBands,
  gradingScales,
  lateFeeRules,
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
import { monthKey, monthsBetween, periodOptions } from "./fees-maths";
import { refuse } from "./service-error";

/**
 * COPY FROM ANOTHER BRANCH (ADR-087, D9). A trust's second school usually runs
 * like its first, so its setup is read into the same editable draft a template
 * makes: nothing is written until "Create all of it", and creating merges.
 * Fee plans are the one thing copied straight across, because their amounts
 * are the trust's own; billing is never started by a copy.
 *
 * The router checks the caller's rights at BOTH branches.
 */

type Session = { id: string; startDate: string; endDate: string };
const norm = (s: string) => s.trim().toLowerCase();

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

function kindOf(t: { countsTowardResult: boolean; isGradedOnly: boolean; assessmentMode: string }): SubjectKind {
  if (t.assessmentMode === "term_grade") return "term_grade";
  if (t.isGradedOnly) return "graded";
  return t.countsTowardResult ? "marks" : "extra";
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
  async draftFrom(scope: DataScope, fromSchoolId: string): Promise<TemplateDraft> {
    const schoolId = requireSchoolId(scope);
    const [to, from] = await Promise.all([sessionOf(schoolId), sessionOf(fromSchoolId)]);
    if (!to) throw refuse("BAD_REQUEST", "Create the session first: classes and subjects belong to a session.");
    const [source] = await db
      .select({ board: schools.board, classTeachers: schools.classTeachersEnabled })
      .from(schools)
      .where(and(eq(schools.id, fromSchoolId), eq(schools.organizationId, scope.organizationId)));
    if (!source) throw refuse("NOT_FOUND", "That branch was not found.");

    const yearId = from?.id;
    const [classRows, sectionRows, mapRows, typeRows, termRows, weights, scaleRows, defaults] = await Promise.all([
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
        .where(and(eq(subjectTypes.schoolId, fromSchoolId), eq(subjectTypes.isActive, true)))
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
        .orderBy(desc(gradingScales.isDefault))
        .limit(1),
      yearId
        ? db
            .select({ rule: passRules })
            .from(classResultDefaults)
            .innerJoin(passRules, eq(passRules.id, classResultDefaults.passRuleId))
            .where(
              and(
                eq(classResultDefaults.schoolId, fromSchoolId),
                eq(classResultDefaults.academicYearId, yearId),
                isNull(classResultDefaults.classId),
              ),
            )
        : [],
    ]);
    if (classRows.length === 0) throw refuse("BAD_REQUEST", "That branch has no classes to copy.");

    // A subject's type is set per class; the draft keeps one per subject, so take the commonest.
    const typeName = new Map(typeRows.map((t) => [t.id, t.name]));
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
      ? typeRows.map((t) => ({ name: t.name, kind: kindOf(t) }))
      : [
          { name: "Main Subjects", kind: "marks" },
          { name: "Co-curricular", kind: "graded" },
        ];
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

    const [scale] = scaleRows;
    const bands = scale
      ? await db.select().from(gradingScaleBands).where(eq(gradingScaleBands.gradingScaleId, scale.id)).orderBy(desc(gradingScaleBands.minMarks))
      : [];
    const rule = defaults[0]?.rule;

    return {
      board: source.board as Board,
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
            percent: rule.subjectPassPercent === null ? null : Number(rule.subjectPassPercent),
            minSubjects: rule.minSubjects,
            overallPercent: rule.overallPercentMin === null ? null : Number(rule.overallPercentMin),
            grace:
              rule.graceAllowed && rule.gracePerSubject && rule.graceTotal
                ? { perSubject: Number(rule.gracePerSubject), total: Number(rule.graceTotal) }
                : null,
          }
        : { percent: 33, minSubjects: null, overallPercent: null, grace: null },
    };
  },

  /**
   * Fee types, months and due day, late fee, and each class's fee plan with its
   * amounts. Merges: a fee type is matched by name, and a class that already
   * has a plan this session keeps it. Billing is left for the school to start.
   */
  async copyFees(scope: DataScope, userId: string, fromSchoolId: string): Promise<CopyFeesOutput> {
    const schoolId = requireSchoolId(scope);
    const tenant = { organizationId: scope.organizationId, schoolId };
    const [to, from] = await Promise.all([sessionOf(schoolId), sessionOf(fromSchoolId)]);
    if (!to) throw refuse("BAD_REQUEST", "Create the session first: fee plans belong to a session.");
    if (!from) return { feeTypes: 0, plans: 0, skipped: [] };

    const plansOf = (id: string, yearId: string) =>
      and(eq(feeStructures.schoolId, id), eq(feeStructures.academicYearId, yearId), eq(feeStructures.isActive, true));
    const settingsOf = (id: string, yearId: string) => and(eq(feeSessionSettings.schoolId, id), eq(feeSessionSettings.academicYearId, yearId));
    const classCols = { id: classes.id, name: classes.name, order: classes.numericOrder };
    const sectionCols = { id: sections.id, classId: sections.classId, name: sections.name };

    const [theirHeads, ourHeads, theirPlans, ourPlans, theirClasses, ourClasses, theirTerms, ourTerms] = await Promise.all([
      db
        .select()
        .from(feeHeads)
        .where(
          and(
            eq(feeHeads.schoolId, fromSchoolId),
            eq(feeHeads.organizationId, scope.organizationId),
            eq(feeHeads.isActive, true),
            eq(feeHeads.isSystem, false),
          ),
        ),
      db.select({ id: feeHeads.id, name: feeHeads.name, isActive: feeHeads.isActive }).from(feeHeads).where(eq(feeHeads.schoolId, schoolId)),
      db.select().from(feeStructures).where(plansOf(fromSchoolId, from.id)),
      db.select({ classId: feeStructures.classId }).from(feeStructures).where(plansOf(schoolId, to.id)),
      db.select(classCols).from(classes).where(eq(classes.schoolId, fromSchoolId)),
      db.select(classCols).from(classes).where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true))),
      db.select().from(terms).where(eq(terms.academicYearId, from.id)).orderBy(asc(terms.sequenceNumber)),
      db.select().from(terms).where(eq(terms.academicYearId, to.id)).orderBy(asc(terms.sequenceNumber)),
    ]);
    const planIds = theirPlans.map((p) => p.id);
    const [theirSettings, ourSettings, theirSections, ourSections, theirLate, ourLate, theirLines, theirLinks] = await Promise.all([
      db.select().from(feeSessionSettings).where(settingsOf(fromSchoolId, from.id)),
      db.select().from(feeSessionSettings).where(settingsOf(schoolId, to.id)),
      db.select(sectionCols).from(sections).where(eq(sections.academicYearId, from.id)),
      db.select(sectionCols).from(sections).where(and(eq(sections.academicYearId, to.id), eq(sections.status, "active"))),
      db
        .select()
        .from(lateFeeRules)
        .where(and(eq(lateFeeRules.schoolId, fromSchoolId), eq(lateFeeRules.isActive, true), isNull(lateFeeRules.feeStructureId))),
      db
        .select({ id: lateFeeRules.id })
        .from(lateFeeRules)
        .where(and(eq(lateFeeRules.schoolId, schoolId), eq(lateFeeRules.isActive, true)))
        .limit(1),
      planIds.length ? db.select().from(feeStructureLines).where(inArray(feeStructureLines.feeStructureId, planIds)) : [],
      planIds.length ? db.select().from(feeStructureSections).where(inArray(feeStructureSections.feeStructureId, planIds)) : [],
    ]);
    const lineIds = theirLines.map((l) => l.id);
    const theirPeriods = lineIds.length ? await db.select().from(feeLinePeriods).where(inArray(feeLinePeriods.feeStructureLineId, lineIds)) : [];

    // Months by place in the session, so October is October whichever year it is.
    const monthKeys = (s: Session) => monthsBetween(s.startDate, s.endDate).map((m) => monthKey(m.year, m.month));
    const theirMonths = monthKeys(from);
    const ourMonths = monthKeys(to);
    const dueDay = ourSettings[0]?.dueDay ?? theirSettings[0]?.dueDay ?? 1;
    const theirShape = { startDate: from.startDate, endDate: from.endDate, terms: theirTerms };
    const ourShape = { startDate: to.startDate, endDate: to.endDate, terms: ourTerms };

    // Which plans come across, and to which class here.
    const skipped: CopyFeesOutput["skipped"] = [];
    const planned = new Set(ourPlans.map((p) => p.classId));
    const coming: { plan: (typeof theirPlans)[number]; classId: string; sectionIds: string[] }[] = [];
    for (const plan of theirPlans) {
      const theirs = theirClasses.find((c) => c.id === plan.classId);
      const ours = theirs && (ourClasses.find((c) => c.order === theirs.order) ?? ourClasses.find((c) => norm(c.name) === norm(theirs.name)));
      if (!ours) {
        skipped.push({ name: theirs?.name ?? plan.name, why: "no_class" });
        continue;
      }
      if (planned.has(ours.id)) {
        skipped.push({ name: ours.name, why: "has_plan" });
        continue;
      }
      // A plan for some sections needs the same sections here, or it would bill the whole class.
      const wanted = theirLinks
        .filter((l) => l.feeStructureId === plan.id)
        .map((l) => norm(theirSections.find((x) => x.id === l.sectionId)?.name ?? ""));
      const sectionIds = ourSections.filter((x) => x.classId === ours.id && wanted.includes(norm(x.name))).map((x) => x.id);
      if (wanted.length > 0 && sectionIds.length === 0) {
        skipped.push({ name: plan.name, why: "sections" });
        continue;
      }
      coming.push({ plan, classId: ours.id, sectionIds });
    }

    return db.transaction(async (tx) => {
      const headId = new Map(ourHeads.map((h) => [norm(h.name), h.id]));
      const retired = ourHeads.filter((h) => !h.isActive && theirHeads.some((x) => norm(x.name) === norm(h.name))).map((h) => h.id);
      if (retired.length) await tx.update(feeHeads).set({ isActive: true }).where(inArray(feeHeads.id, retired));
      const newHeads = theirHeads.filter((h) => !headId.has(norm(h.name)));
      if (newHeads.length) {
        const rows = await tx
          .insert(feeHeads)
          .values(
            newHeads.map((h) => ({
              ...tenant,
              name: h.name,
              shortCode: h.shortCode,
              description: h.description,
              category: h.category,
              isTaxable: h.isTaxable,
              taxPercentage: h.taxPercentage,
              createdBy: userId,
            })),
          )
          .returning({ id: feeHeads.id, name: feeHeads.name });
        for (const r of rows) headId.set(norm(r.name), r.id);
      }
      const headOf = new Map(theirHeads.map((h) => [h.id, headId.get(norm(h.name))!]));

      if (theirSettings[0] && !ourSettings[0]) {
        await tx.insert(feeSessionSettings).values({
          ...tenant,
          academicYearId: to.id,
          dueDay,
          chargedMonths: theirSettings[0].chargedMonths.flatMap((k) => ourMonths[theirMonths.indexOf(k)] ?? []),
        });
      }
      if (theirLate.length && !ourLate.length) {
        await tx.insert(lateFeeRules).values(
          theirLate.map((r) => ({
            ...tenant,
            gracePeriodDays: r.gracePeriodDays,
            calculationType: r.calculationType,
            value: r.value,
            maxLateFee: r.maxLateFee,
            applyPer: r.applyPer,
            effectiveFrom: to.startDate,
            createdBy: userId,
          })),
        );
      }
      if (coming.length === 0) return { feeTypes: newHeads.length, plans: 0, skipped };

      const made = await tx
        .insert(feeStructures)
        .values(coming.map((c) => ({ ...tenant, academicYearId: to.id, classId: c.classId, name: c.plan.name, createdBy: userId })))
        .returning({ id: feeStructures.id, classId: feeStructures.classId, name: feeStructures.name });
      const idOf = (c: (typeof coming)[number]) => made.find((m) => m.classId === c.classId && m.name === c.plan.name)!.id;
      const links = coming.flatMap((c) => c.sectionIds.map((sectionId) => ({ feeStructureId: idOf(c), sectionId })));
      if (links.length) await tx.insert(feeStructureSections).values(links);

      const lines = coming.flatMap((c) =>
        theirLines
          .filter((l) => l.feeStructureId === c.plan.id && headOf.has(l.feeHeadId) && (l.frequency !== "term_wise" || ourTerms.length > 0))
          .map((from) => ({ from, feeStructureId: idOf(c), feeHeadId: headOf.get(from.feeHeadId)! })),
      );
      if (lines.length === 0) return { feeTypes: newHeads.length, plans: coming.length, skipped };
      const rows = await tx
        .insert(feeStructureLines)
        .values(
          lines.map((l) => ({
            ...tenant,
            feeStructureId: l.feeStructureId,
            feeHeadId: l.feeHeadId,
            frequency: l.from.frequency,
            amount: l.from.amount,
            whoPays: l.from.whoPays,
          })),
        )
        .returning({ id: feeStructureLines.id, feeStructureId: feeStructureLines.feeStructureId, feeHeadId: feeStructureLines.feeHeadId });

      const periods = lines.flatMap((l) => {
        const lineId = rows.find((r) => r.feeStructureId === l.feeStructureId && r.feeHeadId === l.feeHeadId)!.id;
        const theirs = periodOptions(l.from.frequency, theirShape, dueDay);
        const ours = periodOptions(l.from.frequency, ourShape, dueDay);
        const own = theirPeriods.filter((p) => p.feeStructureLineId === l.from.id);
        // Sessions cut differently (two terms there, three here): charge every period at the plan's amount.
        const matched = theirs.length === ours.length && own.length > 0;
        return ours.flatMap((o, i) => {
          const p = matched ? own.find((x) => x.periodKey === theirs[i]!.key) : undefined;
          if (matched && !p) return [];
          return [
            {
              ...tenant,
              feeStructureLineId: lineId,
              periodKey: o.key,
              label: o.label,
              startDate: o.startDate,
              endDate: o.endDate,
              dueDate: o.dueDate,
              termId: o.termId,
              amount: p?.amount ?? l.from.amount,
              amountEdited: p?.amountEdited ?? false,
            },
          ];
        });
      });
      if (periods.length) await tx.insert(feeLinePeriods).values(periods);
      return { feeTypes: newHeads.length, plans: coming.length, skipped };
    });
  },
};
