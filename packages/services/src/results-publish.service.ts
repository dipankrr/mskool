import { scopeWhere, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  authzAuditLog,
  classes,
  examClassPublication,
  examLockEvents,
  examSubjectSchedules,
  gradingScales,
  exams,
  publishedReportCards,
  resultSetupLineSources,
  resultSetupLines,
  resultSetups,
  schools,
  studentComponentResultRevisions,
  studentComponentResults,
  studentEnrollments,
} from "@repo/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import type { Tx } from "./exam-shared";
import type { ResultTarget } from "./result-loader";
import { resultsV2Service, type ClassResultView } from "./results-v2.service";
import { refuse } from "./service-error";

/**
 * PUBLISH, RE-ISSUE, CORRECT, LOCK (ADR-079, rules page §6).
 *
 * Publish freezes one card per student into `published_report_cards` (the
 * only thing families read, hard rule 8). A card gets a new version only when
 * that student's result changed, so re-publishing after a correction or a
 * rule change is the re-issue. Publish refuses when the view's digest moved
 * since the preview, and checks again inside its transaction after freezing
 * the marks, so a mark saved mid-publish can't slip in unseen.
 */

export interface PublishInput {
  academicYearId: string;
  classId: string;
  target: ResultTarget;
  /** The digest of the view the publisher looked at. */
  digest: string;
  /** The one-tap confirm when the result still uses an unconfirmed default. */
  confirmDefault?: boolean;
  /** Set on a re-issue: why the cards changed. */
  reason?: string | null;
}

export interface CorrectMarkInput {
  componentResultId: string;
  marks: string | null;
  grade: string | null;
  isAbsent: boolean;
  isMedical: boolean;
  isExempted: boolean;
  exemptionType: "medical" | "disability" | "board_approved" | "other" | null;
  reason: string;
  revisionType: "marks_correction" | "re_evaluation" | "data_entry_error" | "other";
}

const keyColumns = (t: ResultTarget) => ({
  examId: t.kind === "exam" ? t.examId : null,
  termId: t.kind === "term" ? t.termId : null,
});

export class ResultsPublishService {
  /**
   * The class's current v2 cards for one result, for printing: the frozen
   * snapshots families see (hard rule 8), never the live result. Three queries.
   */
  async currentCards(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }) {
    const schoolId = requireSchoolId(scope);
    const t = input.target;
    const [names] = await db
      .select({ schoolName: schools.name, className: classes.name })
      .from(classes)
      .innerJoin(schools, eq(schools.id, classes.schoolId))
      .where(and(eq(classes.id, input.classId), eq(classes.schoolId, schoolId)));
    if (!names) throw refuse("NOT_FOUND", "That class isn't in this school.");
    const inClass = db
      .select({ id: studentEnrollments.studentId })
      .from(studentEnrollments)
      .where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.academicYearId, input.academicYearId), eq(studentEnrollments.classId, input.classId)));
    const rows = await db
      .select()
      .from(publishedReportCards)
      .where(
        and(
          eq(publishedReportCards.schoolId, schoolId),
          eq(publishedReportCards.academicYearId, input.academicYearId),
          eq(publishedReportCards.isCurrent, true),
          eq(publishedReportCards.snapshotVersion, 2),
          inArray(publishedReportCards.studentId, inClass),
          t.kind === "exam"
            ? eq(publishedReportCards.examId, t.examId)
            : t.kind === "term"
              ? eq(publishedReportCards.termId, t.termId)
              : sql`${publishedReportCards.termId} IS NULL AND ${publishedReportCards.examId} IS NULL`,
        ),
      );
    return {
      schoolName: names.schoolName,
      className: names.className,
      cards: rows.map((r) => ({ studentId: r.studentId, version: r.version, publishedAt: r.publishedAt.toISOString(), revisionReason: r.revisionReason, snapshot: r.snapshotData })),
    };
  }

  /**
   * The student's newest published v2 card this year, for the profile tile:
   * read from the frozen cards (hard rule 8), compared with the card before it.
   * Null when nothing is published yet or the student is outside the caller's scope. Two queries.
   */
  async studentLatest(scopes: DataScope[], input: { academicYearId: string; studentId: string }) {
    // The enrolment carries the scope: a section teacher reads only her own children; anything else is null.
    const [enrolment] = await db
      .select({ classId: studentEnrollments.classId, schoolId: studentEnrollments.schoolId })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.studentId, input.studentId),
          eq(studentEnrollments.academicYearId, input.academicYearId),
          scopeWhere(scopes, { organizationId: studentEnrollments.organizationId, schoolId: studentEnrollments.schoolId, classId: studentEnrollments.classId, sectionId: studentEnrollments.sectionId }),
        ),
      )
      .limit(1);
    if (!enrolment) return null;
    const schoolId = enrolment.schoolId;
    const rows = await db
      .select()
      .from(publishedReportCards)
      .where(
        and(
          eq(publishedReportCards.schoolId, schoolId),
          eq(publishedReportCards.academicYearId, input.academicYearId),
          eq(publishedReportCards.studentId, input.studentId),
          eq(publishedReportCards.isCurrent, true),
          eq(publishedReportCards.snapshotVersion, 2),
        ),
      )
      .orderBy(sql`${publishedReportCards.publishedAt} DESC`)
      .limit(2);
    const [latest, previous] = rows;
    if (!latest) return null;
    type Snap = {
      result: { label: string };
      subjects: { subjectId: string; name: string; counts: boolean }[];
      student: { percent: string | null; grade: string | null; passed: boolean | null; subjects: { subjectId: string; percent: string | null; passed: boolean | null; counts: boolean }[] };
    };
    const snap = latest.snapshotData as Snap;
    const prev = previous ? (previous.snapshotData as Snap) : null;
    const nameOf = new Map(snap.subjects.map((s) => [s.subjectId, s.name]));
    const counted = snap.student.subjects.filter((s) => s.counts && s.percent !== null);
    const glance = (s: (typeof counted)[number] | undefined) => (s ? { subjectId: s.subjectId, name: nameOf.get(s.subjectId) ?? "", percent: s.percent!, isPassed: s.passed !== false } : null);
    const sorted = [...counted].sort((a, b) => Number(b.percent) - Number(a.percent));
    const failed = snap.student.subjects.filter((s) => s.counts && s.passed === false);
    return {
      resultKind: latest.examId ? ("exam" as const) : latest.termId ? ("term" as const) : ("final" as const),
      termId: latest.termId,
      termName: snap.result.label,
      percentage: snap.student.percent,
      grade: snap.student.grade,
      isPassed: snap.student.passed !== false,
      subjectsFailedCount: failed.length,
      previousPercentage: prev?.student.percent ?? null,
      best: glance(sorted[0]),
      weakest: sorted.length > 1 ? glance(sorted[sorted.length - 1]) : null,
      failedSubjects: failed.map((s) => nameOf.get(s.subjectId) ?? ""),
      examId: latest.examId,
      classId: enrolment.classId,
    };
  }

  async publish(scope: DataScope, userId: string, input: PublishInput) {
    const schoolId = requireSchoolId(scope);
    const first = await resultsV2Service.build(scope, input);
    if (first.view.digest !== input.digest) {
      throw refuse("CONFLICT", "Marks or the rules changed after you opened this. Look again, then publish.");
    }
    const missing = first.view.students.filter((s) => s.incomplete).length;
    if (missing) throw refuse("BAD_REQUEST", `${missing} ${missing === 1 ? "student still has" : "students still have"} marks missing.`);

    const def = first.loaded.input.results.get(first.loaded.targetId)!;
    const meta = first.view.result;
    const ambiguous = first.loaded.meta.defaultCandidates.get(first.loaded.targetId) ?? 0;
    const needsConfirm = meta.isDefault && ambiguous > 1;
    if (needsConfirm && !input.confirmDefault) {
      throw refuse("CONFLICT", `This result uses the default (${meta.label}: the last ${input.target.kind === "final" ? "term" : "exam"} only). Confirm or change it first.`);
    }

    // Sources must be published first: a term's exams, a final's terms.
    const sourceExams = def.lines.flatMap((l) => l.sources.flatMap((s) => ("exam" in s ? [s.exam] : [])));
    const sourceTerms = def.lines.flatMap((l) => l.sources.flatMap((s) => ("result" in s ? [s.result.replace(/^term:/, "")] : [])));

    return db.transaction(async (tx) => {
      if (input.target.kind === "exam") {
        const [exam] = await tx.select().from(exams).where(and(eq(exams.id, input.target.examId), eq(exams.schoolId, schoolId)));
        if (!exam) throw refuse("NOT_FOUND", "That exam was not found.");
        if (exam.status === "locked") throw refuse("CONFLICT", "This exam is locked. Unlock it to change its results.");
        const papers = await tx.select({ id: examSubjectSchedules.id }).from(examSubjectSchedules).where(and(eq(examSubjectSchedules.examId, exam.id), eq(examSubjectSchedules.classId, input.classId)));
        const paperIds = papers.map((p) => p.id);
        if (exam.checkMarks && paperIds.length) {
          const [unchecked] = await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(studentComponentResults)
            .where(and(inArray(studentComponentResults.scheduleId, paperIds), eq(studentComponentResults.resultStatus, "entered")));
          if (unchecked && unchecked.n > 0) throw refuse("BAD_REQUEST", `${unchecked.n} ${unchecked.n === 1 ? "mark is" : "marks are"} not checked yet.`);
        }
        // Freeze the marks (hard rule 7 from here on: corrections go through the ledger).
        if (paperIds.length) {
          await tx
            .update(studentComponentResults)
            .set({ resultStatus: "published" })
            .where(and(inArray(studentComponentResults.scheduleId, paperIds), inArray(studentComponentResults.resultStatus, ["entered", "verified"])));
        }
        await tx
          .insert(examClassPublication)
          .values({ organizationId: scope.organizationId, schoolId, examId: exam.id, classId: input.classId, state: "published", publishedBy: userId })
          .onConflictDoUpdate({ target: [examClassPublication.examId, examClassPublication.classId], set: { state: "published", reIssuedBy: userId, reIssuedAt: new Date() } });
        // The last class published moves the exam to Published (then it can be locked).
        if (exam.status !== "published") {
          const [left] = await tx
            .select({ n: sql<number>`count(distinct ${examSubjectSchedules.classId})::int` })
            .from(examSubjectSchedules)
            .where(
              and(
                eq(examSubjectSchedules.examId, exam.id),
                eq(examSubjectSchedules.isTermGrade, false),
                sql`${examSubjectSchedules.classId} NOT IN (SELECT ${examClassPublication.classId} FROM ${examClassPublication} WHERE ${examClassPublication.examId} = ${exam.id})`,
              ),
            );
          if (left && left.n === 0) await tx.update(exams).set({ status: "published" }).where(eq(exams.id, exam.id));
        }
      } else {
        if (sourceExams.length) {
          const done = await tx
            .select({ examId: examClassPublication.examId })
            .from(examClassPublication)
            .where(and(eq(examClassPublication.schoolId, schoolId), eq(examClassPublication.classId, input.classId), inArray(examClassPublication.examId, sourceExams)));
          if (new Set(done.map((d) => d.examId)).size !== new Set(sourceExams).size) throw refuse("BAD_REQUEST", "Publish every exam this result uses first.");
        }
        if (sourceTerms.length) {
          const ids = first.view.students.map((s) => s.studentId);
          const done = ids.length
            ? await tx
                .select({ termId: publishedReportCards.termId })
                .from(publishedReportCards)
                .where(and(eq(publishedReportCards.schoolId, schoolId), eq(publishedReportCards.isCurrent, true), inArray(publishedReportCards.termId, sourceTerms), inArray(publishedReportCards.studentId, ids)))
            : [];
          if (new Set(done.map((d) => d.termId)).size !== new Set(sourceTerms).size) throw refuse("BAD_REQUEST", "Publish every term this result uses first.");
        }
      }

      if (needsConfirm) await this.confirmDefault(tx, scope, schoolId, userId, input, def.lines.map((l) => l.sources), def.method);

      // Marks are frozen now; work it out again inside the transaction.
      const again = await resultsV2Service.build(scope, input, tx);
      if (again.view.digest !== input.digest) throw refuse("CONFLICT", "Marks changed while publishing. Look again, then publish.");
      const written = await this.writeCards(tx, scope, schoolId, userId, input, again.view, again.cards, input.reason ?? null);
      // A scale that published results read keeps its bands (a new scale is made instead).
      const scaleIds = again.loaded.meta.scaleIds;
      if (written.issued > 0 && scaleIds.length) await tx.update(gradingScales).set({ isLocked: true }).where(and(inArray(gradingScales.id, scaleIds), eq(gradingScales.isLocked, false)));

      // An exam that IS its term (the term's only counting exam) publishes the term card too.
      if (input.target.kind === "exam") {
        const termId = (await tx.select({ termId: exams.termId }).from(exams).where(eq(exams.id, input.target.examId)))[0]!.termId;
        const term = again.loaded.input.results.get(`term:${termId}`);
        // Only when the term has no choice to make: its only counting exam, or a saved setup naming this exam alone.
        const termMeta = again.loaded.meta.setups.get(`term:${termId}`);
        const onlyChoice = (again.loaded.meta.defaultCandidates.get(`term:${termId}`) ?? 0) <= 1 || termMeta?.isDefault === false;
        const isTheTerm = onlyChoice && term && term.lines.length === 1 && term.lines[0]!.sources.length === 1 && "exam" in term.lines[0]!.sources[0]! && term.lines[0]!.sources[0]!.exam === input.target.examId;
        if (isTheTerm) {
          const termTarget: ResultTarget = { kind: "term", termId };
          const t = await resultsV2Service.build(scope, { ...input, target: termTarget }, tx);
          await this.writeCards(tx, scope, schoolId, userId, { ...input, target: termTarget }, t.view, t.cards, input.reason ?? null);
        }
      }

      await tx.insert(authzAuditLog).values({
        organizationId: scope.organizationId,
        action: "result_published",
        actorUserId: userId,
        scopeId: input.classId,
        permission: "exam:publish",
        details: { result: again.view.result.id, cards: written.issued, reason: input.reason ?? null },
      });
      return written;
    });
  }

  /** Saves the default the publisher just confirmed as the result's own setup. */
  private async confirmDefault(tx: Tx, scope: DataScope, schoolId: string, userId: string, input: PublishInput, sources: ({ exam: string } | { result: string })[][], method: "weighted" | "add_up") {
    const [setup] = await tx
      .insert(resultSetups)
      .values({
        organizationId: scope.organizationId,
        schoolId,
        academicYearId: input.academicYearId,
        classId: input.classId,
        kind: input.target.kind,
        ...keyColumns(input.target),
        choice: "one_only",
        method,
        confirmedAt: new Date(),
        confirmedBy: userId,
        createdBy: userId,
        ...(input.target.kind === "final" ? { whenFailed: "not_promoted" as const } : {}),
      })
      .returning({ id: resultSetups.id });
    const tenant = { organizationId: scope.organizationId, schoolId };
    const lines = await tx
      .insert(resultSetupLines)
      .values(sources.map((_, i) => ({ ...tenant, setupId: setup!.id, sequence: i })))
      .returning({ id: resultSetupLines.id, sequence: resultSetupLines.sequence });
    const idOf = new Map(lines.map((l) => [l.sequence, l.id]));
    await tx.insert(resultSetupLineSources).values(
      sources.flatMap((list, i) =>
        list.map((s, j) => ({ ...tenant, lineId: idOf.get(i)!, sequence: j, examId: "exam" in s ? s.exam : null, termId: "result" in s ? s.result.replace(/^term:/, "") : null })),
      ),
    );
  }

  /** New versions only for students whose result changed (or who have no card). Three queries. */
  private async writeCards(
    tx: Tx,
    scope: DataScope,
    schoolId: string,
    userId: string,
    input: PublishInput,
    view: ClassResultView,
    cards: { studentId: string; version: number; snapshotData: unknown }[],
    reason: string | null,
  ) {
    const cardOf = new Map(cards.map((c) => [c.studentId, c]));
    const changed = view.students.filter((s) => s.cardDiffers || !cardOf.has(s.studentId));
    if (changed.length === 0) return { issued: 0, unchanged: view.students.length };
    const replaced = changed.filter((s) => cardOf.has(s.studentId)).map((s) => s.studentId);
    if (replaced.length) {
      await tx
        .update(publishedReportCards)
        .set({ isCurrent: false })
        .where(
          and(
            eq(publishedReportCards.schoolId, schoolId),
            eq(publishedReportCards.academicYearId, input.academicYearId),
            eq(publishedReportCards.isCurrent, true),
            inArray(publishedReportCards.studentId, replaced),
            input.target.kind === "exam"
              ? eq(publishedReportCards.examId, input.target.examId)
              : input.target.kind === "term"
                ? eq(publishedReportCards.termId, input.target.termId)
                : sql`${publishedReportCards.termId} IS NULL AND ${publishedReportCards.examId} IS NULL`,
          ),
        );
    }
    await tx.insert(publishedReportCards).values(
      changed.map((s) => {
        const before = cardOf.get(s.studentId);
        return {
          organizationId: scope.organizationId,
          schoolId,
          studentId: s.studentId,
          academicYearId: input.academicYearId,
          ...keyColumns(input.target),
          version: (before?.version ?? 0) + 1,
          isCurrent: true,
          replacesVersion: before?.version ?? null,
          snapshotVersion: 2,
          snapshotData: { v: 2, result: view.result, subjects: view.subjects, student: s, digest: s.digest },
          revisionReason: before ? reason ?? "Re-issued" : null,
          publishedBy: userId,
        };
      }),
    );
    return { issued: changed.length, unchanged: view.students.length - changed.length };
  }

  /**
   * A correction to a published mark: the ledger row first, then the mark
   * (hard rule 7). Nothing is recalculated here; Results then shows the
   * cards that differ and Re-issue sends them.
   */
  async correctMark(scope: DataScope, userId: string, input: CorrectMarkInput) {
    const schoolId = requireSchoolId(scope);
    if (input.reason.trim().length < 3) throw refuse("BAD_REQUEST", "Say why the mark changed.");
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({ result: studentComponentResults, examStatus: exams.status })
        .from(studentComponentResults)
        .innerJoin(exams, eq(exams.id, studentComponentResults.examId))
        .where(and(eq(studentComponentResults.id, input.componentResultId), eq(studentComponentResults.schoolId, schoolId)))
        .for("update");
      if (!row) throw refuse("NOT_FOUND", "That mark was not found.");
      const r = row.result;
      if (row.examStatus === "locked") throw refuse("CONFLICT", "This exam is locked. Unlock it to correct a mark.");
      if (r.resultStatus !== "published") throw refuse("BAD_REQUEST", "This mark isn't published yet. Change it in marks entry.");
      const absent = input.isAbsent || input.isMedical;
      const marks = absent || input.isExempted ? null : input.marks;
      const grade = absent || input.isExempted ? null : input.grade?.trim() || null;
      if (marks === null && grade === null && !absent && !input.isExempted) throw refuse("BAD_REQUEST", "Give a mark, a grade, Absent or Exempt.");

      await tx.insert(studentComponentResultRevisions).values({
        organizationId: r.organizationId,
        schoolId: r.schoolId,
        originalResultId: r.id,
        previousMarks: r.marksObtained,
        revisedMarks: marks,
        previousGrade: r.gradeObtained,
        revisedGrade: grade,
        previousStatus: r.resultStatus,
        revisedStatus: "published",
        reason: input.reason.trim(),
        revisionType: input.revisionType,
        requestedBy: userId,
        approvedBy: userId,
      });
      await tx
        .update(studentComponentResults)
        .set({
          marksObtained: marks,
          gradeObtained: grade,
          isAbsent: absent,
          isMedical: input.isMedical,
          isExempted: input.isExempted,
          exemptionType: input.isExempted ? input.exemptionType : null,
        })
        .where(eq(studentComponentResults.id, r.id));
      await tx.insert(authzAuditLog).values({
        organizationId: r.organizationId,
        action: "result_corrected",
        actorUserId: userId,
        scopeId: r.id,
        permission: "marks:publish",
        details: { studentId: r.studentId, previousMarks: r.marksObtained, revisedMarks: marks, previousGrade: r.gradeObtained, revisedGrade: grade, reason: input.reason.trim() },
      });
      return { componentResultId: r.id };
    });
  }

  async lock(scope: DataScope, userId: string, examId: string) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [exam] = await tx.select({ status: exams.status }).from(exams).where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId))).for("update");
      if (!exam) throw refuse("NOT_FOUND", "That exam was not found.");
      if (exam.status === "locked") return { status: "locked" as const };
      if (exam.status !== "published") throw refuse("BAD_REQUEST", "Only a published exam can be locked.");
      await tx.update(exams).set({ status: "locked" }).where(eq(exams.id, examId));
      await tx.insert(examLockEvents).values({ organizationId: scope.organizationId, schoolId, examId, action: "lock", actedBy: userId });
      return { status: "locked" as const };
    });
  }

  /** Allowed with a reason (ADR-079 §8); logged. The exam goes back to Published. */
  async unlock(scope: DataScope, userId: string, examId: string, reason: string) {
    const schoolId = requireSchoolId(scope);
    if (reason.trim().length < 3) throw refuse("BAD_REQUEST", "Say why the exam is being unlocked.");
    return db.transaction(async (tx) => {
      const [exam] = await tx.select({ status: exams.status }).from(exams).where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId))).for("update");
      if (!exam) throw refuse("NOT_FOUND", "That exam was not found.");
      if (exam.status !== "locked") throw refuse("BAD_REQUEST", "This exam isn't locked.");
      await tx.update(exams).set({ status: "published" }).where(eq(exams.id, examId));
      await tx.insert(examLockEvents).values({ organizationId: scope.organizationId, schoolId, examId, action: "unlock", reason: reason.trim(), actedBy: userId });
      return { status: "published" as const };
    });
  }
}

export const resultsPublishService = new ResultsPublishService();
