import type { DataScope } from "@repo/authz";
import { mainSubjectType, passRuleName, placeClasses, schoolBoardOf, type ApplyTemplateOutput, type FinalBy, type TemplateDraft } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  classes,
  classSubjectMappings,
  gradingScales,
  passRules,
  resultSetups,
  schools,
  schoolSetup,
  scopeNodes,
  sections,
  subjects,
  subjectTypes,
  terms,
} from "@repo/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { attendanceService } from "./attendance.service";
import { examConfigService } from "./exam-config.service";
import { resultSetupService } from "./result-setup.service";
import { refuse } from "./service-error";
import { teachingOverviewService } from "./teaching-overview.service";
import { termService } from "./term.service";

/**
 * CREATE ALL OF IT (ADR-087): the school's checked template draft becomes real
 * classes, sections, subjects, class subjects, terms, a calendar, a grading
 * scale and a pass rule. Its fees follow in their own call, `applyFees`.
 *
 * MERGE, NEVER OVERWRITE. Each thing is matched to what the school already has
 * (a class by its name however it's written, a subject or section by name) and only the
 * missing ones are created; nothing existing is changed or removed. So running
 * it twice creates nothing the second time, and a failure halfway is mended by
 * running it again. Every create goes through the same service the matching
 * screen uses, so the rules (scope nodes for classes and sections, hard rule 12)
 * are the same.
 *
 * Terms are created only when the session has none, or only some of these very
 * ones (a run that stopped halfway): adding a template's terms beside the
 * school's own would overlap them.
 */

const norm = (s: string) => s.trim().toLowerCase();

/**
 * The draft's subject types, by lower-case name. One the school already has is
 * used as it is; a retired one comes back; only missing ones are made. The
 * first type that counts becomes the default when the school has none (ADR-055).
 */
async function ensureSubjectTypes(scope: DataScope, schoolId: string, draft: TemplateDraft): Promise<Map<string, string>> {
  const have = await db
    .select({ id: subjectTypes.id, name: subjectTypes.name, isActive: subjectTypes.isActive, isDefault: subjectTypes.isDefault })
    .from(subjectTypes)
    .where(eq(subjectTypes.schoolId, schoolId));
  const ids = new Map<string, string>();
  for (const [i, t] of draft.subjectTypes.entries()) {
    const old = have.find((x) => norm(x.name) === norm(t.name));
    if (old && !old.isActive) await examConfigService.updateSubjectType(scope, old.id, { isActive: true });
    const row = old ?? (await examConfigService.createSubjectType(scope, {
        name: t.name,
        assessmentMode: t.entered,
        isGradedOnly: t.marks === "grade",
        countsTowardResult: t.counts,
        sequence: i,
      }));
    if (!row) throw new Error("Failed to create a subject type.");
    ids.set(norm(t.name), row.id);
  }
  if (!have.some((x) => x.isDefault)) {
    await examConfigService.makeDefaultSubjectType(scope, ids.get(norm(mainSubjectType(draft.subjectTypes).name))!);
  }
  return ids;
}

/** Hundredths that add up to exactly 100: 3 terms → 33.33, 33.33, 33.34. */
function evenShare(index: number, n: number): string {
  const each = Math.floor(10000 / n);
  return ((index === n - 1 ? 10000 - each * (n - 1) : each) / 100).toFixed(2);
}

/**
 * The final result as the draft shows it: by each term's weight or all the same,
 * without the ones left out (0%), or the last term alone. One term left counting
 * is the result alone. Nothing to save for a school with a single term, or one
 * that decides later.
 */
async function saveFinal(scope: DataScope, userId: string, yearId: string, by: FinalBy, made: { id: string; weight: number; startDate: string }[]) {
  if (by === "later") return;
  const [chosen] = await db
    .select({ id: resultSetups.id })
    .from(resultSetups)
    .where(and(eq(resultSetups.schoolId, requireSchoolId(scope)), eq(resultSetups.academicYearId, yearId), eq(resultSetups.kind, "final"), isNull(resultSetups.classId)))
    .limit(1);
  if (chosen) return;
  const used = by === "last" ? [...made].sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(-1) : made.filter((t) => t.weight > 0);
  if (made.length < 2 || used.length === 0) return;
  if (by === "weighted" && used.reduce((a, t) => a + t.weight, 0) !== 100) return;
  const alone = used.length === 1;
  await resultSetupService.saveSetup(scope, userId, {
    academicYearId: yearId,
    forClassId: null,
    kind: "final",
    termId: null,
    examId: null,
    choice: alone ? "one_only" : by === "average" ? "average" : "weighted",
    lines: used.map((t) => ({ sources: [{ termId: t.id }], best: null, partNames: null, subjectIds: null, weight: alone || by === "average" ? null : String(t.weight), mustPass: false })),
    display: "full_marks",
    rankBy: "percent",
    rankTies: "competition",
    showRank: true,
    passRuleId: null,
    noPassFail: false,
    final: { whenFailed: "not_promoted", compartmentMaxSubjects: null, minAttendancePercent: null },
  });
}

export const setupTemplateService = {
  async applyTemplate(scope: DataScope, userId: string, draft: TemplateDraft): Promise<ApplyTemplateOutput> {
    const schoolId = requireSchoolId(scope);
    const [year] = await db
      .select({ id: academicYears.id, startDate: academicYears.startDate, endDate: academicYears.endDate })
      .from(academicYears)
      .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));
    if (!year) throw refuse("BAD_REQUEST", "Create the session first: classes and subjects belong to a session.");

    // What the school already has wins, so only a part that will be written is checked.
    const [ourTerms, [ourDay]] = await Promise.all([
      db.select({ id: terms.id, name: terms.name, startDate: terms.startDate, endDate: terms.endDate }).from(terms).where(eq(terms.academicYearId, year.id)),
      db
        .select({ id: academicCalendar.id })
        .from(academicCalendar)
        .where(and(eq(academicCalendar.schoolId, schoolId), eq(academicCalendar.academicYearId, year.id)))
        .limit(1),
    ]);
    const ourTerm = (t: TemplateDraft["terms"][number]) =>
      ourTerms.find((x) => norm(x.name) === norm(t.name) && x.startDate === t.startDate && x.endDate === t.endDate);
    const writesTerms = ourTerms.length === 0 || draft.terms.filter(ourTerm).length === ourTerms.length;
    const writesCalendar = !ourDay;
    const draftTerms = writesTerms ? draft.terms : [];
    const draftCalendar = writesCalendar ? draft.calendar : { days: [], weekChanges: [] };

    for (const t of draftTerms) {
      if (t.startDate < year.startDate || t.endDate > year.endDate || t.endDate < t.startDate) {
        throw refuse("BAD_REQUEST", `${t.name} must fall inside the session (${year.startDate} to ${year.endDate}).`);
      }
    }
    const sorted = [...draftTerms].sort((x, y) => x.startDate.localeCompare(y.startDate));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.startDate <= sorted[i - 1]!.endDate) throw refuse("BAD_REQUEST", `${sorted[i - 1]!.name} and ${sorted[i]!.name} overlap.`);
    }
    for (const d of draftCalendar.days) {
      if (d.from < year.startDate || d.to > year.endDate) throw refuse("BAD_REQUEST", `${d.name} must fall inside the session (${year.startDate} to ${year.endDate}).`);
    }
    if (draftCalendar.weekChanges.some((c) => c.from < year.startDate || c.to > year.endDate)) {
      throw refuse("BAD_REQUEST", "A change of week falls outside the session.");
    }
    const names = draft.classes.map((c) => norm(c.name));
    if (new Set(names).size !== names.length) throw refuse("BAD_REQUEST", "Two classes in the draft have the same name.");
    const orders = draft.classes.map((c) => c.order);
    if (new Set(orders).size !== orders.length) throw refuse("BAD_REQUEST", "Two classes in the draft sit at the same position.");

    const out: ApplyTemplateOutput = { classes: 0, sections: 0, subjects: 0, classSubjects: 0, terms: 0, gradingScale: false, passRule: false, calendar: false };

    const typeIds = await ensureSubjectTypes(scope, schoolId, draft);
    const mainType = typeIds.get(norm(mainSubjectType(draft.subjectTypes).name))!;
    const typeBySubject = new Map(Object.entries(draft.typeOf).map(([subject, type]) => [norm(subject), typeIds.get(norm(type))]));

    // Everything below that has no rules of its own beyond uniqueness goes in as
    // bulk inserts in ONE transaction: a round trip per row took over 30 s for
    // eight classes. Classes and sections get their scope nodes in the same
    // transaction (hard rule 12), exactly as createClass / createSection do.
    const [existingSubjects, existingClasses, existingSections, existingMappings] = await Promise.all([
      db.select({ id: subjects.id, name: subjects.name, isActive: subjects.isActive }).from(subjects).where(eq(subjects.schoolId, schoolId)),
      db
        .select({ id: classes.id, name: classes.name, order: classes.numericOrder })
        .from(classes)
        .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true))),
      db
        .select({ classId: sections.classId, name: sections.name })
        .from(sections)
        .where(and(eq(sections.academicYearId, year.id), eq(sections.status, "active"))),
      db
        .select({ classId: classSubjectMappings.classId, subjectId: classSubjectMappings.subjectId })
        .from(classSubjectMappings)
        .where(eq(classSubjectMappings.academicYearId, year.id)),
    ]);

    // Each of the draft's classes, by the name it has there.
    let classOf = new Map<string, string>();
    await db.transaction(async (tx) => {
      const org = scope.organizationId;

      // Subjects, by name. A retired subject with the same name comes back.
      const subjectId = new Map(existingSubjects.map((x) => [norm(x.name), x.id]));
      const retired = existingSubjects.filter((x) => !x.isActive);
      const every = [...draft.subjects, ...draft.classes.flatMap((c) => c.subjects)].map((x) => x.trim());
      const wanted = every.filter((x, i) => every.findIndex((y) => norm(y) === norm(x)) === i);
      const revive = retired.filter((x) => wanted.some((w) => norm(w) === norm(x.name))).map((x) => x.id);
      if (revive.length) await tx.update(subjects).set({ isActive: true }).where(inArray(subjects.id, revive));
      const newSubjects = wanted.filter((name) => !subjectId.has(norm(name)));
      if (newSubjects.length) {
        const rows = await tx
          .insert(subjects)
          .values(newSubjects.map((name) => ({ organizationId: org, schoolId, name })))
          .returning({ id: subjects.id, name: subjects.name });
        for (const r of rows) subjectId.set(norm(r.name), r.id);
        out.subjects = rows.length;
      }

      // Classes, by name. New ones find their place among the school's own.
      const placed = placeClasses(existingClasses, draft.classes);
      classOf = new Map(placed.match);
      const newClasses = placed.fresh;
      // Upwards only, so the highest goes first and no two ever share a place.
      for (const m of [...placed.moves].sort((a, b) => b.order - a.order)) {
        await tx.update(classes).set({ numericOrder: m.order }).where(eq(classes.id, m.id));
      }
      if (newClasses.length) {
        const rows = await tx
          .insert(classes)
          .values(newClasses.map((c) => ({ organizationId: org, schoolId, name: c.name, numericOrder: c.order })))
          .returning({ id: classes.id, name: classes.name });
        await tx.insert(scopeNodes).values(rows.map((r) => ({ id: r.id, type: "class" as const, organizationId: org, schoolId, classId: null })));
        for (const r of rows) classOf.set(r.name, r.id);
        out.classes = rows.length;
      }

      // Sections, by name within the class.
      const haveSection = new Set(existingSections.map((x) => `${x.classId}|${norm(x.name)}`));
      const newSections = draft.classes.flatMap((c) => {
        const classId = classOf.get(c.name)!;
        return [...new Map(c.sections.map((x) => [norm(x), x.trim()])).values()]
          .filter((name) => !haveSection.has(`${classId}|${norm(name)}`))
          .map((name) => ({ organizationId: org, schoolId, academicYearId: year.id, classId, name }));
      });
      if (newSections.length) {
        const rows = await tx.insert(sections).values(newSections).returning({ id: sections.id, classId: sections.classId });
        await tx
          .insert(scopeNodes)
          .values(rows.map((r) => ({ id: r.id, type: "section" as const, organizationId: org, schoolId, classId: r.classId })));
        out.sections = rows.length;
      }

      // Class subjects.
      const haveMap = new Set(existingMappings.map((m) => `${m.classId}|${m.subjectId}`));
      const newMaps = draft.classes.flatMap((c) => {
        const classId = classOf.get(c.name)!;
        const electives = new Set((c.electives ?? []).map(norm));
        return c.subjects.flatMap((name, seq) => {
          const sid = subjectId.get(norm(name));
          const key = `${classId}|${sid}`;
          if (!sid || haveMap.has(key)) return [];
          haveMap.add(key);
          return [
            {
              organizationId: org,
              schoolId,
              academicYearId: year.id,
              classId,
              subjectId: sid,
              subjectTypeId: typeBySubject.get(norm(name)) ?? mainType,
              isElective: electives.has(norm(name)),
              sequenceNumber: seq + 1,
              createdBy: userId,
            },
          ];
        });
      });
      if (newMaps.length) {
        await tx.insert(classSubjectMappings).values(newMaps);
        out.classSubjects = newMaps.length;
      }
    });

    // What's left doesn't depend on each other, so it runs side by side: one
    // after the other took 18 s against a database far away. All of it settles
    // before an error is passed on, so a retry never meets writes in flight.
    const addTerms = async () => {
      if (draftTerms.length > 0) {
        const made: { id: string; weight: number; startDate: string }[] = [];
        for (const [i, t] of draftTerms.entries()) {
          const row = ourTerm(t) ?? await termService.createTerm(scope, {
            academicYearId: year.id,
            name: t.name,
            sequenceNumber: i + 1,
            startDate: t.startDate,
            endDate: t.endDate,
            // `terms.weightage` is unused (see the schema): an even split.
            // The draft's weights belong to the final result, below.
            weightage: evenShare(i, draft.terms.length),
          });
          made.push({ id: row.id, weight: t.weightage, startDate: t.startDate });
          if (!ourTerm(t)) out.terms++;
        }
        await saveFinal(scope, userId, year.id, draft.finalBy ?? "weighted", made);
      }
    };

    const addCalendar = async () => {
      // The calendar, only if this session has none.
      if (writesCalendar) {
        await attendanceService.setupCalendar(
          scope,
          {
            academicYearId: year.id,
            weekdays: draft.calendar.week,
            weekChanges: draft.calendar.weekChanges.map((c) => ({ from: c.from, to: c.to, weekdays: c.week })),
            entries: draft.calendar.days.map((d) => ({ from: d.from, to: d.to, dayType: d.dayType, reason: d.name })),
          },
          userId,
        );
        out.calendar = true;
      }
    };

    // A grading scale and a pass rule, only if the school has none.
    const addScale = async () => {
      const [anyScale] = await db
        .select({ id: gradingScales.id })
        .from(gradingScales)
        .where(and(eq(gradingScales.schoolId, schoolId), eq(gradingScales.isActive, true)))
        .limit(1);
      if (!anyScale) {
        await examConfigService.createGradingScale(scope, {
          name: draft.grading.name,
          isDefault: true,
          // Each grade runs up to where the one above it starts.
          bands: draft.grading.bands.map((b, i) => ({
            gradeLabel: b.gradeLabel,
            minMarks: String(b.minMarks),
            maxMarks: String(i === 0 ? 100 : draft.grading.bands[i - 1]!.minMarks),
            gradePoint: b.gradePoint === null ? undefined : String(b.gradePoint),
            descriptor: b.descriptor || undefined,
            sequenceNumber: i,
          })),
        });
        out.gradingScale = true;
      }
    };

    const addRule = async () => {
      const ourRules = await db
        .select({ id: passRules.id, name: passRules.name })
        .from(passRules)
        .where(and(eq(passRules.schoolId, schoolId), eq(passRules.isActive, true)));
      const p = draft.passRule;
      // Every class uses it, unless the school already chose its defaults.
      const useEverywhere = async (passRuleId: string) => {
        const defaults = await resultSetupService.listClassDefaults(scope, year.id);
        // The classes first: the school's row is what says this step is done.
        for (const c of draft.classes) {
          const forClassId = classOf.get(c.name);
          if (!c.noPassFail || !forClassId || defaults.some((d) => d.classId === forClassId)) continue;
          await resultSetupService.saveClassDefaults(scope, userId, { academicYearId: year.id, forClassId, passRuleId: null, noPassFail: true, gradingScaleId: null });
        }
        if (defaults.some((d) => d.classId === null)) return;
        await resultSetupService.saveClassDefaults(scope, userId, { academicYearId: year.id, forClassId: null, passRuleId, gradingScaleId: null });
      };
      // This very rule with no class using it: an earlier run stopped halfway.
      const [only] = ourRules;
      if (only && ourRules.length === 1 && norm(only.name) === norm(passRuleName(p))) await useEverywhere(only.id);
      if (!only) {
        const must = new Set(p.mustPass.map(norm));
        const ours = must.size ? await db.select({ id: subjects.id, name: subjects.name }).from(subjects).where(and(eq(subjects.schoolId, schoolId), eq(subjects.isActive, true))) : [];
        const rule = await resultSetupService.savePassRule(scope, userId, {
          name: passRuleName(p),
          subjectPassPercent: p.percent === null ? null : String(p.percent),
          minSubjects: p.minSubjects,
          mustPassSubjectIds: ours.filter((x) => must.has(norm(x.name))).map((x) => x.id),
          failingGrades: p.failingGrades,
          overallPercentMin: p.overallPercent === null ? null : String(p.overallPercent),
          grace: p.grace ? { perSubject: String(p.grace.perSubject), total: String(p.grace.total) } : null,
          absentFailsPaper: p.absentFailsPaper,
          exemptLeavesFullMarks: p.exemptLeavesFullMarks,
        });
        await useEverywhere(rule.id);
        out.passRule = true;
      }
    };

    const board = schoolBoardOf(draft.board);
    const done = await Promise.allSettled([
      addTerms(),
      addCalendar(),
      addScale(),
      addRule(),
      draft.classTeachers ? teachingOverviewService.setClassTeachersEnabled(scope, true) : null,
      // The board they picked is the school's board: it shows on the branch and its papers.
      board ? db.update(schools).set({ board }).where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId))) : null,
    ]);
    const failed = done.find((d) => d.status === "rejected");
    if (failed) throw failed.reason;

    // Remember which template was used (for our own view later; nothing links to it).
    await db
      .insert(schoolSetup)
      .values({ organizationId: scope.organizationId, schoolId, academicYearId: year.id, answers: { template: draft.board } })
      .onConflictDoNothing();
    const [row] = await db.select({ answers: schoolSetup.answers }).from(schoolSetup).where(eq(schoolSetup.schoolId, schoolId));
    if (row && row.answers.template !== draft.board) {
      await db.update(schoolSetup).set({ answers: { ...row.answers, template: draft.board } }).where(eq(schoolSetup.schoolId, schoolId));
    }

    return out;
  },
};
