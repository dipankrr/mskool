import type { DataScope } from "@repo/authz";
import type {
  PassRuleOutput,
  ResultSetupKey,
  SaveClassResultDefaultsInput,
  SavePassRuleInput,
  SaveResultSetupInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  classResultDefaults,
  classes,
  exams,
  passRules,
  resultSetupLineSources,
  resultSetupLines,
  resultSetups,
  subjects,
  terms,
} from "@repo/db/schema";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { toHundredths } from "./exams-maths";
import { refuse } from "./service-error";
import { checkSetup, methodOf, PASS_RULE_PRESETS } from "./result-setup-rules";

export { checkSetup, methodOf, PASS_RULE_PRESETS } from "./result-setup-rules";

/**
 * RESULTS v2 SETUP (ADR-079): named pass rules, the class defaults, and how
 * each term or final result is made. Results are worked out when opened, so
 * a change here shows on the next open; after publish the Results screen
 * shows which cards differ.
 *
 * Every write is a fixed number of queries, whatever the number of lines or
 * sources (rules page §13).
 */

// ---------------------------------------------------------------------------

const ruleOut = (r: typeof passRules.$inferSelect): PassRuleOutput => ({
  id: r.id,
  name: r.name,
  subjectPassPercent: r.subjectPassPercent,
  minSubjects: r.minSubjects,
  mustPassSubjectIds: r.mustPassSubjectIds,
  failingGrades: r.failingGrades,
  overallPercentMin: r.overallPercentMin,
  grace: r.graceAllowed && r.gracePerSubject && r.graceTotal ? { perSubject: r.gracePerSubject, total: r.graceTotal } : null,
  absentFailsPaper: r.absentFailsPaper,
  exemptLeavesFullMarks: r.exemptLeavesFullMarks,
  isActive: r.isActive,
});

const ruleValues = (input: Omit<SavePassRuleInput, "id">) => ({
  name: input.name,
  subjectPassPercent: input.subjectPassPercent,
  minSubjects: input.minSubjects,
  mustPassSubjectIds: input.mustPassSubjectIds,
  failingGrades: [...new Set(input.failingGrades.map((g) => g.trim()))],
  overallPercentMin: input.overallPercentMin,
  graceAllowed: input.grace !== null,
  gracePerSubject: input.grace?.perSubject ?? null,
  graceTotal: input.grace?.total ?? null,
  absentFailsPaper: input.absentFailsPaper,
  exemptLeavesFullMarks: input.exemptLeavesFullMarks,
});

export class ResultSetupService {
  // ---- Pass rules ---------------------------------------------------------

  async listPassRules(scope: DataScope): Promise<PassRuleOutput[]> {
    const schoolId = requireSchoolId(scope);
    const rows = await db.select().from(passRules).where(and(eq(passRules.schoolId, schoolId), eq(passRules.isActive, true))).orderBy(asc(passRules.name));
    return rows.map(ruleOut);
  }

  async savePassRule(scope: DataScope, userId: string, input: SavePassRuleInput): Promise<PassRuleOutput> {
    const schoolId = requireSchoolId(scope);
    if (input.grace && (toHundredths(input.grace.perSubject) <= 0n || toHundredths(input.grace.total) < toHundredths(input.grace.perSubject))) {
      throw refuse("BAD_REQUEST", "Grace needs a per-subject cap above 0, and a total cap at least as large.");
    }
    return db.transaction(async (tx) => {
      if (input.mustPassSubjectIds.length) {
        const found = await tx.select({ id: subjects.id }).from(subjects).where(and(eq(subjects.schoolId, schoolId), inArray(subjects.id, input.mustPassSubjectIds)));
        if (found.length !== new Set(input.mustPassSubjectIds).size) throw refuse("BAD_REQUEST", "A must-pass subject isn't one of this school's subjects.");
      }
      const clash = await tx
        .select({ id: passRules.id })
        .from(passRules)
        .where(and(eq(passRules.schoolId, schoolId), eq(passRules.name, input.name), eq(passRules.isActive, true)));
      if (clash.some((c) => c.id !== input.id)) throw refuse("CONFLICT", `A pass rule called "${input.name}" already exists.`);
      if (input.id) {
        const [row] = await tx
          .update(passRules)
          .set(ruleValues(input))
          .where(and(eq(passRules.id, input.id), eq(passRules.schoolId, schoolId), eq(passRules.isActive, true)))
          .returning();
        if (!row) throw refuse("NOT_FOUND", "That pass rule was not found.");
        return ruleOut(row);
      }
      const [row] = await tx
        .insert(passRules)
        .values({ organizationId: scope.organizationId, schoolId, createdBy: userId, ...ruleValues(input) })
        .returning();
      return ruleOut(row!);
    });
  }

  /** Deactivates; results using it fall back to the class default on their next open. */
  async deactivatePassRule(scope: DataScope, id: string): Promise<{ id: string }> {
    const schoolId = requireSchoolId(scope);
    const [row] = await db.update(passRules).set({ isActive: false }).where(and(eq(passRules.id, id), eq(passRules.schoolId, schoolId))).returning({ id: passRules.id });
    if (!row) throw refuse("NOT_FOUND", "That pass rule was not found.");
    return row;
  }

  /** Adds a ready-made rule unless one with that name exists. */
  async applyPassRulePreset(scope: DataScope, userId: string, preset: keyof typeof PASS_RULE_PRESETS): Promise<PassRuleOutput> {
    const schoolId = requireSchoolId(scope);
    const p = PASS_RULE_PRESETS[preset];
    const [existing] = await db.select().from(passRules).where(and(eq(passRules.schoolId, schoolId), eq(passRules.name, p.name), eq(passRules.isActive, true)));
    if (existing) return ruleOut(existing);
    return this.savePassRule(scope, userId, { ...p, mustPassSubjectIds: [] });
  }

  // ---- Class defaults -----------------------------------------------------

  /** The year's defaults: the school's (classId null) and each class's. One query. */
  async listClassDefaults(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);
    return db
      .select({ classId: classResultDefaults.classId, passRuleId: classResultDefaults.passRuleId, noPassFail: classResultDefaults.noPassFail, gradingScaleId: classResultDefaults.gradingScaleId })
      .from(classResultDefaults)
      .where(and(eq(classResultDefaults.schoolId, schoolId), eq(classResultDefaults.academicYearId, academicYearId)));
  }

  async saveClassDefaults(scope: DataScope, userId: string, input: SaveClassResultDefaultsInput) {
    const schoolId = requireSchoolId(scope);
    if (input.noPassFail && input.passRuleId) throw refuse("BAD_REQUEST", "Pick a pass rule or No pass/fail, not both.");
    return db.transaction(async (tx) => {
      if (input.forClassId) {
        const [k] = await tx.select({ id: classes.id }).from(classes).where(and(eq(classes.id, input.forClassId), eq(classes.schoolId, schoolId)));
        if (!k) throw refuse("NOT_FOUND", "That class was not found.");
      }
      if (input.passRuleId) {
        const [r] = await tx.select({ id: passRules.id }).from(passRules).where(and(eq(passRules.id, input.passRuleId), eq(passRules.schoolId, schoolId), eq(passRules.isActive, true)));
        if (!r) throw refuse("NOT_FOUND", "That pass rule was not found.");
      }
      const key = and(
        eq(classResultDefaults.schoolId, schoolId),
        eq(classResultDefaults.academicYearId, input.academicYearId),
        input.forClassId ? eq(classResultDefaults.classId, input.forClassId) : isNull(classResultDefaults.classId),
      );
      const [existing] = await tx.select({ id: classResultDefaults.id }).from(classResultDefaults).where(key);
      const values = { passRuleId: input.passRuleId, noPassFail: input.noPassFail ?? false, gradingScaleId: input.gradingScaleId };
      if (existing) {
        const [row] = await tx.update(classResultDefaults).set(values).where(eq(classResultDefaults.id, existing.id)).returning();
        return row!;
      }
      const [row] = await tx
        .insert(classResultDefaults)
        .values({ organizationId: scope.organizationId, schoolId, academicYearId: input.academicYearId, classId: input.forClassId, createdBy: userId, ...values })
        .returning();
      return row!;
    });
  }

  // ---- Result setups ------------------------------------------------------

  private keyWhere(schoolId: string, key: ResultSetupKey) {
    return and(
      eq(resultSetups.schoolId, schoolId),
      eq(resultSetups.academicYearId, key.academicYearId),
      eq(resultSetups.kind, key.kind),
      key.forClassId ? eq(resultSetups.classId, key.forClassId) : isNull(resultSetups.classId),
      key.termId ? eq(resultSetups.termId, key.termId) : isNull(resultSetups.termId),
      key.examId ? eq(resultSetups.examId, key.examId) : isNull(resultSetups.examId),
    );
  }

  /** The saved setup with its lines, or null when the result uses the default. */
  async getSetup(scope: DataScope, key: ResultSetupKey) {
    const schoolId = requireSchoolId(scope);
    const [setup] = await db.select().from(resultSetups).where(this.keyWhere(schoolId, key));
    if (!setup) return null;
    const [lines, sources] = await Promise.all([
      db.select().from(resultSetupLines).where(eq(resultSetupLines.setupId, setup.id)).orderBy(asc(resultSetupLines.sequence)),
      db
        .select({ source: resultSetupLineSources })
        .from(resultSetupLineSources)
        .innerJoin(resultSetupLines, eq(resultSetupLines.id, resultSetupLineSources.lineId))
        .where(eq(resultSetupLines.setupId, setup.id))
        .orderBy(asc(resultSetupLineSources.sequence)),
    ]);
    return {
      id: setup.id,
      choice: setup.choice,
      method: setup.method,
      display: setup.display,
      rankBy: setup.rankBy,
      rankTies: setup.rankTies,
      showRank: setup.showRank,
      passRuleId: setup.passRuleId,
      noPassFail: setup.noPassFail,
      whenFailed: setup.whenFailed,
      compartmentMaxSubjects: setup.compartmentMaxSubjects,
      minAttendancePercent: setup.minAttendancePercent,
      confirmed: setup.confirmedAt !== null,
      lines: lines.map((l) => ({
        best: l.best,
        partNames: l.partNames,
        subjectIds: l.subjectIds ?? null,
        weight: l.weight,
        mustPass: l.mustPass,
        sources: sources.filter((s) => s.source.lineId === l.id).map((s) => (s.source.examId ? { examId: s.source.examId } : { termId: s.source.termId! })),
      })),
    };
  }

  async saveSetup(scope: DataScope, userId: string, input: SaveResultSetupInput) {
    const schoolId = requireSchoolId(scope);
    const problems = checkSetup(input);
    if (problems.length) throw refuse("BAD_REQUEST", problems.join(" "));

    const examIds = [...new Set(input.lines.flatMap((l) => l.sources.flatMap((s) => ("examId" in s ? [s.examId] : []))).concat(input.examId ? [input.examId] : []))];
    const termIds = [...new Set(input.lines.flatMap((l) => l.sources.flatMap((s) => ("termId" in s ? [s.termId] : []))).concat(input.termId ? [input.termId] : []))];

    return db.transaction(async (tx) => {
      const [foundExams, foundTerms, rule, klass] = await Promise.all([
        examIds.length
          ? tx.select({ id: exams.id, termId: exams.termId }).from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.academicYearId, input.academicYearId), inArray(exams.id, examIds)))
          : Promise.resolve([] as { id: string; termId: string }[]),
        termIds.length
          ? tx.select({ id: terms.id }).from(terms).where(and(eq(terms.schoolId, schoolId), eq(terms.academicYearId, input.academicYearId), inArray(terms.id, termIds)))
          : Promise.resolve([] as { id: string }[]),
        input.passRuleId
          ? tx.select({ id: passRules.id }).from(passRules).where(and(eq(passRules.id, input.passRuleId), eq(passRules.schoolId, schoolId), eq(passRules.isActive, true)))
          : Promise.resolve([{ id: "" }]),
        input.forClassId
          ? tx.select({ id: classes.id }).from(classes).where(and(eq(classes.id, input.forClassId), eq(classes.schoolId, schoolId)))
          : Promise.resolve([{ id: "" }]),
      ]);
      if (foundExams.length !== examIds.length) throw refuse("BAD_REQUEST", "Every exam must belong to this academic year.");
      if (foundTerms.length !== termIds.length) throw refuse("BAD_REQUEST", "Every term must belong to this academic year.");
      if (rule.length === 0) throw refuse("NOT_FOUND", "That pass rule was not found.");
      if (klass.length === 0) throw refuse("NOT_FOUND", "That class was not found.");
      if (input.kind === "term" && foundExams.some((e) => e.termId !== input.termId)) {
        throw refuse("BAD_REQUEST", "A term result uses only that term's exams.");
      }

      const values = {
        choice: input.choice,
        method: methodOf(input),
        display: input.display,
        rankBy: input.rankBy,
        rankTies: input.rankTies,
        showRank: input.showRank,
        passRuleId: input.passRuleId,
        noPassFail: input.noPassFail,
        whenFailed: input.final?.whenFailed ?? null,
        compartmentMaxSubjects: input.final?.whenFailed === "compartment" ? input.final.compartmentMaxSubjects : null,
        minAttendancePercent: input.final?.minAttendancePercent ?? null,
        ...(input.confirm ? { confirmedAt: new Date(), confirmedBy: userId } : {}),
      };
      const [existing] = await tx.select({ id: resultSetups.id }).from(resultSetups).where(this.keyWhere(schoolId, input));
      let setupId: string;
      if (existing) {
        await tx.update(resultSetups).set(values).where(eq(resultSetups.id, existing.id));
        setupId = existing.id;
        // Lines are configuration, replaced whole: sources first (they point at lines).
        const old = await tx.select({ id: resultSetupLines.id }).from(resultSetupLines).where(eq(resultSetupLines.setupId, setupId));
        if (old.length) {
          await tx.delete(resultSetupLineSources).where(inArray(resultSetupLineSources.lineId, old.map((o) => o.id)));
          await tx.delete(resultSetupLines).where(eq(resultSetupLines.setupId, setupId));
        }
      } else {
        const [row] = await tx
          .insert(resultSetups)
          .values({
            organizationId: scope.organizationId,
            schoolId,
            academicYearId: input.academicYearId,
            classId: input.forClassId,
            kind: input.kind,
            termId: input.termId,
            examId: input.examId,
            createdBy: userId,
            ...values,
          })
          .returning({ id: resultSetups.id });
        setupId = row!.id;
      }
      const tenant = { organizationId: scope.organizationId, schoolId };
      const lineRows = await tx
        .insert(resultSetupLines)
        .values(input.lines.map((l, i) => ({ ...tenant, setupId, sequence: i, weight: l.weight, best: l.best, partNames: l.partNames, subjectIds: l.subjectIds ?? null, mustPass: l.mustPass })))
        .returning({ id: resultSetupLines.id, sequence: resultSetupLines.sequence });
      const idOf = new Map(lineRows.map((r) => [r.sequence, r.id]));
      await tx.insert(resultSetupLineSources).values(
        input.lines.flatMap((l, i) =>
          l.sources.map((s, j) => ({ ...tenant, lineId: idOf.get(i)!, sequence: j, examId: "examId" in s ? s.examId : null, termId: "termId" in s ? s.termId : null })),
        ),
      );
      return { id: setupId };
    });
  }
}

export const resultSetupService = new ResultSetupService();
