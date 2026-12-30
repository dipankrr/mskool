import { scopeWhere, type DataScope } from "@repo/authz";
import type {
  CreateBankItemInput,
  GradeAttemptAnswerInput,
  ImageRef,
  SaveAnswerInput,
  SetAssignmentQuestionsInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  assignmentQuestionSettings,
  assignmentQuestions,
  assignments,
  questionAttemptAnswerFiles,
  questionAttemptAnswers,
  questionAttempts,
  questionBankItems,
  questionOptions,
  sections,
  studentAssignments,
  studentEnrollments,
  storageObjects,
  students,
  subjects,
  assignmentTargets,
} from "@repo/db/schema";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { OPTION_TYPES, gradeAutoAnswer, revealed, type QuestionType, type SnapshotOption } from "./homework-marking";
import { homeworkLabel, teacherNotices } from "./homework-teachers";
import { notificationService, type EmitInput } from "./notify/notification.service";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

/**
 * HOMEWORK QUESTIONS (ADR-039 slice B) — the bank, the per-assignment
 * snapshot, the attempt lifecycle, and the auto-grading engine.
 *
 * The two integrity rules that shape everything here:
 *  1. THE SNAPSHOT. `assignment_questions` is a frozen copy taken when the
 *     set is attached — editing the bank never changes a live assignment.
 *     The set locks (`assignments.is_locked`) on the FIRST attempt.
 *  2. THE ANSWER KEY NEVER REACHES A STUDENT SESSION. Every student-facing
 *     read goes through an explicit stripping step; correctness reaches the
 *     family only through the attempt-result view, gated by the assignment's
 *     showScore / showAnswers / showExplanations policies.
 *
 * Auto-grading covers mcq_single, mcq_multi, true_false, numeric (tolerance),
 * fill_blank (accepted-answer list) and match (pair equality); short/long
 * answers and file uploads always flag needs_manual_review for the teacher.
 * No timer: the only bound is student_assignments.effective_close_at.
 * Question scores never feed exams or report cards.
 */

const SCHOOL_LEVEL = (scope: DataScope): DataScope => ({
  ...scope,
  classId: null,
  sectionId: null,
});

const BANK_COLS = {
  organizationId: questionBankItems.organizationId,
  schoolId: questionBankItems.schoolId,
} as const;

const ASSIGNMENT_COLS = {
  organizationId: assignments.organizationId,
  schoolId: assignments.schoolId,
} as const;

const STUDENT_ASSIGNMENT_COLS = {
  organizationId: studentAssignments.organizationId,
  schoolId: studentAssignments.schoolId,
} as const;

function requireSchoolId(scope: DataScope): string {
  const schoolId = SCHOOL_LEVEL(scope).schoolId;
  if (!schoolId) {
    throw new Error(
      "Homework needs a school. The caller's scope must resolve to a school node.",
    );
  }
  return schoolId;
}

const round2 = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Helpers that read rows written in the current transaction accept either. */
type DbLike = typeof db | Tx;

/** Normalizes input options into the stored snapshot shape with 1-based ids. */
function toSnapshotOptions(
  input: { optionText: string; imageObjectId?: string; isCorrect?: boolean }[] | undefined,
): SnapshotOption[] | null {
  if (!input?.length) return null;
  return input.map((o, i) => ({
    id: i + 1,
    text: o.optionText,
    image_object_id: o.imageObjectId ?? null,
    is_correct: o.isCorrect ?? false,
  }));
}

export class HomeworkQuestionsService {
  // -------------------------------------------------------------------------
  // Question bank
  // -------------------------------------------------------------------------

  async createBankItem(scope: DataScope, userId: string, input: CreateBankItemInput) {
    const schoolId = requireSchoolId(scope);
    const organizationId = scope.organizationId;

    if (OPTION_TYPES.includes(input.questionType)) {
      const correctCount = (input.options ?? []).filter((o) => o.isCorrect).length;
      if (correctCount === 0) {
        throw refuse("BAD_REQUEST", "Mark at least one option correct.");
      }
      if (input.questionType === "mcq_single" && correctCount > 1) {
        throw refuse("BAD_REQUEST", "A single-choice question has exactly one correct option.");
      }
    }

    return db.transaction(async (tx) => {
      const [item] = await tx
        .insert(questionBankItems)
        .values({
          organizationId,
          schoolId,
          subjectId: input.subjectId,
          classId: input.classId ?? null,
          topic: input.topic ?? null,
          questionType: input.questionType,
          body: input.body,
          imageObjectId: input.imageObjectId ?? null,
          correctAnswer: input.correctAnswer ?? null,
          explanation: input.explanation ?? null,
          difficulty: input.difficulty,
          defaultMarks: input.defaultMarks,
          visibility: input.visibility,
          createdBy: userId,
        })
        .returning();
      if (!item) throw new Error("Failed to create the question.");
      // An edit: quizzes already given keep their copy, the bank keeps one.
      if (input.replaces) {
        const [old] = await tx
          .update(questionBankItems)
          .set({ isActive: false })
          .where(
            and(
              eq(questionBankItems.id, input.replaces),
              eq(questionBankItems.createdBy, userId),
              eq(questionBankItems.subjectId, input.subjectId),
              eq(questionBankItems.isActive, true),
              scopeWhere(SCHOOL_LEVEL(scope), BANK_COLS),
            ),
          )
          .returning({ id: questionBankItems.id });
        if (!old) throw refuse("NOT_FOUND", "The question you were editing is no longer in the bank.");
      }

      if (input.options?.length) {
        await tx.insert(questionOptions).values(
          input.options.map((o) => ({
            organizationId,
            schoolId,
            questionId: item.id,
            optionText: o.optionText,
            imageObjectId: o.imageObjectId ?? null,
            isCorrect: o.isCorrect ?? false,
            sortOrder: o.sortOrder ?? 0,
          })),
        );
      }
      return item;
    });
  }

  /**
   * A bank question is visible to its author, and to everyone in the school
   * once shared (`visibility = school`). Private questions and their answer
   * keys never reach another teacher (ADR-064 fix).
   */
  private visibleTo(viewerId: string) {
    return or(eq(questionBankItems.visibility, "school"), eq(questionBankItems.createdBy, viewerId))!;
  }

  async listBankItems(scopes: DataScope[], viewerId: string, filters: {
    subjectId?: string;
    classId?: string;
    difficulty?: "easy" | "medium" | "hard";
    questionType?: QuestionType;
  } = {}) {
    const items = await db
      .select({ item: questionBankItems, subjectName: subjects.name })
      .from(questionBankItems)
      .innerJoin(subjects, eq(subjects.id, questionBankItems.subjectId))
      .where(
        and(
          scopeWhere(scopes.map(SCHOOL_LEVEL), BANK_COLS),
          this.visibleTo(viewerId),
          eq(questionBankItems.isActive, true),
          filters.subjectId ? eq(questionBankItems.subjectId, filters.subjectId) : undefined,
          filters.classId ? eq(questionBankItems.classId, filters.classId) : undefined,
          filters.difficulty ? eq(questionBankItems.difficulty, filters.difficulty) : undefined,
          filters.questionType ? eq(questionBankItems.questionType, filters.questionType) : undefined,
        ),
      )
      .orderBy(desc(questionBankItems.createdAt))
      .limit(200);
    if (items.length === 0) return [];

    const options = await db
      .select()
      .from(questionOptions)
      .where(inArray(questionOptions.questionId, items.map((i) => i.item.id)))
      .orderBy(asc(questionOptions.sortOrder));
    return items.map(({ item, subjectName }) => ({
      ...item,
      subjectName,
      mine: item.createdBy === viewerId,
      options: options.filter((o) => o.questionId === item.id),
    }));
  }

  async getBankItem(scope: DataScope, viewerId: string, itemId: string) {
    const [row] = await db
      .select({ item: questionBankItems, subjectName: subjects.name })
      .from(questionBankItems)
      .innerJoin(subjects, eq(subjects.id, questionBankItems.subjectId))
      .where(
        and(
          eq(questionBankItems.id, itemId),
          scopeWhere(SCHOOL_LEVEL(scope), BANK_COLS),
          this.visibleTo(viewerId),
        ),
      );
    if (!row) return null;
    const options = await db
      .select()
      .from(questionOptions)
      .where(eq(questionOptions.questionId, itemId))
      .orderBy(asc(questionOptions.sortOrder));
    return { ...row.item, subjectName: row.subjectName, mine: row.item.createdBy === viewerId, options };
  }

  /**
   * Retire (or bring back) a bank question: its author may, and so may anyone
   * who manages the school's bank (`canManageAll`).
   */
  async setBankItemActive(
    scope: DataScope,
    userId: string,
    itemId: string,
    isActive: boolean,
    canManageAll: boolean,
  ) {
    const [row] = await db
      .update(questionBankItems)
      .set({ isActive })
      .where(
        and(
          eq(questionBankItems.id, itemId),
          scopeWhere(SCHOOL_LEVEL(scope), BANK_COLS),
          canManageAll ? undefined : eq(questionBankItems.createdBy, userId),
        ),
      )
      .returning();
    return row ?? null;
  }

  // -------------------------------------------------------------------------
  // The snapshot — attach / replace an assignment's question set
  // -------------------------------------------------------------------------

  async setAssignmentQuestions(scope: DataScope, userId: string, input: SetAssignmentQuestionsInput) {
    const schoolId = requireSchoolId(scope);

    return db.transaction(async (tx) => {
      const [assignment] = await tx
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.id, input.id),
            eq(assignments.schoolId, schoolId),
            scopeWhere(SCHOOL_LEVEL(scope), ASSIGNMENT_COLS),
          ),
        );
      if (!assignment) throw new Error("Assignment not found in this school.");
      if (assignment.subjectId !== input.subjectId) {
        throw new Error("The named subject does not match this assignment.");
      }
      if (assignment.kind !== "quiz") {
        throw refuse("CONFLICT", "Only a quiz takes questions.");
      }
      if (["closed", "cancelled"].includes(assignment.status)) {
        throw new Error(`A ${assignment.status} assignment cannot take a question set.`);
      }
      if (assignment.isLocked) {
        throw new Error(
          "A student has already started this assignment — its question set is locked.",
        );
      }

      // The gate pair's section half: the named section must be a target of
      // this assignment.
      const [targetRow] = await tx
        .select({ id: assignmentTargets.id })
        .from(assignmentTargets)
        .where(
          and(
            eq(assignmentTargets.assignmentId, assignment.id),
            eq(assignmentTargets.targetType, "section"),
            eq(assignmentTargets.sectionId, input.sectionId),
          ),
        )
        .limit(1);
      if (!targetRow) {
        throw new Error("The named section is not a target of this assignment.");
      }

      // Validate the set: unique positions, MCQs have correct options.
      const positions = new Set<number>();
      for (const q of input.questions) {
        if (positions.has(q.position)) {
          throw new Error(`Two questions share position ${q.position}.`);
        }
        positions.add(q.position);
        if (OPTION_TYPES.includes(q.questionType as QuestionType)) {
          const correct = (q.options ?? []).filter((o) => o.isCorrect).length;
          if (correct === 0) {
            throw new Error(`Question at position ${q.position} has no correct option.`);
          }
          if (q.questionType === "mcq_single" && correct > 1) {
            throw new Error(
              `Question at position ${q.position} is single-choice but has several correct options.`,
            );
          }
        }
      }

      // Replace the set.
      await tx
        .delete(assignmentQuestions)
        .where(eq(assignmentQuestions.assignmentId, assignment.id));
      const rows = input.questions.length
        ? await tx
            .insert(assignmentQuestions)
            .values(
              input.questions.map((q) => ({
                organizationId: assignment.organizationId,
                schoolId: assignment.schoolId,
                assignmentId: assignment.id,
                sourceQuestionId: q.sourceQuestionId ?? null,
                position: q.position,
                questionType: q.questionType,
                body: q.body,
                imageObjectId: q.imageObjectId ?? null,
                options: toSnapshotOptions(q.options),
                correctAnswer: q.correctAnswer ?? null,
                explanation: q.explanation ?? null,
                marks: q.marks,
              })),
            )
            .returning()
        : [];

      // A quiz is marked out of the total of its questions (ADR-064).
      const total = input.questions.reduce((sum, q) => sum + Number(q.marks), 0);
      await Promise.all([
        tx
          .update(assignments)
          .set({ maxMarks: round2(total) })
          .where(eq(assignments.id, assignment.id)),
        input.settings
          ? tx
              .insert(assignmentQuestionSettings)
              .values({
                organizationId: assignment.organizationId,
                schoolId: assignment.schoolId,
                assignmentId: assignment.id,
                ...input.settings,
              })
              .onConflictDoUpdate({ target: assignmentQuestionSettings.assignmentId, set: input.settings })
          : null,
      ]);

      return this.staffQuestions(rows.sort((x, y) => x.position - y.position));
    });
  }

  private async getStaffQuestionSet(tx: DbLike, assignmentId: string) {
    const rows = await tx
      .select()
      .from(assignmentQuestions)
      .where(eq(assignmentQuestions.assignmentId, assignmentId))
      .orderBy(asc(assignmentQuestions.position));
    return this.staffQuestions(rows);
  }

  private staffQuestions(rows: (typeof assignmentQuestions.$inferSelect)[]) {
    return rows.map((q) => ({
      id: q.id,
      position: q.position,
      sourceQuestionId: q.sourceQuestionId,
      questionType: q.questionType,
      body: q.body,
      imageFileId: q.imageObjectId,
      options: (q.options as SnapshotOption[] | null)?.map((o) => ({
        id: o.id,
        text: o.text,
        imageFileId: o.image_object_id,
        isCorrect: o.is_correct,
      })) ?? null,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      marks: q.marks,
    }));
  }

  async getAssignmentQuestions(scope: DataScope, assignmentId: string) {
    const [owned] = await db
      .select({ id: assignments.id })
      .from(assignments)
      .where(
        and(
          eq(assignments.id, assignmentId),
          scopeWhere(SCHOOL_LEVEL(scope), ASSIGNMENT_COLS),
        ),
      );
    if (!owned) return null;
    return this.getStaffQuestionSet(db, assignmentId);
  }

  /** The stripped student view — the ONLY shape that may reach a family. */
  private async studentQuestions(
    rows: (typeof assignmentQuestions.$inferSelect)[],
    savedAnswers: Map<string, { answer: unknown; fileObjectIds: string[] }>,
  ) {
    // Pictures go out as links (ADR-063); the bare ids alone show nothing.
    const imageIds = rows.flatMap((q) => [
      q.imageObjectId,
      ...((q.options as SnapshotOption[] | null) ?? []).map((o) => o.image_object_id),
    ]).filter((id): id is string => Boolean(id));
    const refs = rows[0] && imageIds.length > 0
      ? await storageService.imageRefs(rows[0].organizationId, imageIds)
      : new Map<string, ImageRef>();
    return rows.map((q) => ({
      id: q.id,
      position: q.position,
      questionType: q.questionType,
      body: q.body,
      imageFileId: q.imageObjectId,
      image: q.imageObjectId ? (refs.get(q.imageObjectId) ?? null) : null,
      // THE STRIP: id/text/image only — is_correct never leaves the server.
      options: (q.options as SnapshotOption[] | null)?.map((o) => ({
        id: o.id,
        text: o.text,
        imageFileId: o.image_object_id,
        image: o.image_object_id ? (refs.get(o.image_object_id) ?? null) : null,
      })) ?? null,
      marks: q.marks,
      savedAnswer: savedAnswers.get(q.id)?.answer ?? null,
      savedFileObjectIds: savedAnswers.get(q.id)?.fileObjectIds ?? [],
    }));
  }

  // -------------------------------------------------------------------------
  // Attempts (portal)
  // -------------------------------------------------------------------------

  /** Resume-or-open. Locks the question set on the first attempt. */
  async startAttempt(userId: string, studentIds: string[], studentAssignmentId: string) {
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({ sa: studentAssignments, assignment: assignments })
        .from(studentAssignments)
        .innerJoin(assignments, eq(studentAssignments.assignmentId, assignments.id))
        .innerJoin(
          studentEnrollments,
          eq(studentAssignments.studentEnrollmentId, studentEnrollments.id),
        )
        .where(
          and(
            eq(studentAssignments.id, studentAssignmentId),
            inArray(studentEnrollments.studentId, studentIds),
          ),
        );
      if (!row) throw new Error("Student assignment not found.");
      const { sa, assignment } = row;
      if (assignment.status !== "published") {
        throw new Error("This assignment is not open.");
      }
      if (new Date().getTime() > sa.effectiveCloseAt.getTime()) {
        throw refuse("CONFLICT", "The time for this quiz is over.");
      }

      const [settingRows, questionRows, attemptRows] = await Promise.all([
        tx.select().from(assignmentQuestionSettings).where(eq(assignmentQuestionSettings.assignmentId, assignment.id)),
        tx
          .select({ id: assignmentQuestions.id, marks: assignmentQuestions.marks })
          .from(assignmentQuestions)
          .where(eq(assignmentQuestions.assignmentId, assignment.id))
          .orderBy(asc(assignmentQuestions.position)),
        tx.select().from(questionAttempts).where(eq(questionAttempts.studentAssignmentId, sa.id)),
      ]);
      const settings = settingRows[0];
      if (questionRows.length === 0) throw refuse("CONFLICT", "This quiz has no questions yet.");

      // One attempt per student (ADR-064): resume it, or refuse a second.
      const existing = attemptRows[0];
      if (existing?.status === "in_progress") return existing;
      if (existing) throw refuse("CONFLICT", "This quiz has already been handed in.");

      const order = questionRows.map((q) => q.id);
      if (settings?.shuffleQuestions) {
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j]!, order[i]!];
        }
      }

      const [inserted] = await Promise.all([
        tx
          .insert(questionAttempts)
          .values({
            organizationId: sa.organizationId,
            schoolId: sa.schoolId,
            studentAssignmentId: sa.id,
            questionOrder: order,
            maxScore: round2(questionRows.reduce((sum, q) => sum + Number(q.marks), 0)),
          })
          // Opened on two phones at once: both get the one attempt.
          .onConflictDoUpdate({ target: questionAttempts.studentAssignmentId, set: { studentAssignmentId: sa.id } })
          .returning(),
        // Lock the set forever once a student starts.
        assignment.isLocked ? null : tx.update(assignments).set({ isLocked: true }).where(eq(assignments.id, assignment.id)),
        sa.status === "assigned"
          ? tx
              .update(studentAssignments)
              .set({ status: "in_progress", statusChangedAt: new Date() })
              .where(and(eq(studentAssignments.id, sa.id), eq(studentAssignments.status, "assigned")))
          : null,
      ]);
      const attempt = inserted[0];
      if (!attempt) throw new Error("Failed to start the attempt.");
      return attempt;
    });
  }

  /** The working view for an in-flight attempt — stripped, with saved answers. */
  async getAttemptForStudent(studentIds: string[], attemptId: string) {
    const [row] = await db
      .select({ attempt: questionAttempts, assignmentId: assignments.id })
      .from(questionAttempts)
      .innerJoin(
        studentAssignments,
        eq(questionAttempts.studentAssignmentId, studentAssignments.id),
      )
      .innerJoin(assignments, eq(studentAssignments.assignmentId, assignments.id))
      .innerJoin(
        studentEnrollments,
        eq(studentAssignments.studentEnrollmentId, studentEnrollments.id),
      )
      .where(
        and(
          eq(questionAttempts.id, attemptId),
          inArray(studentEnrollments.studentId, studentIds),
        ),
      );
    if (!row) return null;

    const [answerRows, fileRows, questions] = await Promise.all([
      db.select().from(questionAttemptAnswers).where(eq(questionAttemptAnswers.attemptId, attemptId)),
      db
        .select({
          answerId: questionAttemptAnswerFiles.answerId,
          objectId: questionAttemptAnswerFiles.objectId,
        })
        .from(questionAttemptAnswerFiles)
        .innerJoin(questionAttemptAnswers, eq(questionAttemptAnswers.id, questionAttemptAnswerFiles.answerId))
        .where(eq(questionAttemptAnswers.attemptId, attemptId))
        .orderBy(asc(questionAttemptAnswerFiles.sortOrder)),
      db
        .select()
        .from(assignmentQuestions)
        .where(eq(assignmentQuestions.assignmentId, row.assignmentId))
        .orderBy(asc(assignmentQuestions.position)),
    ]);
    const savedAnswers = new Map(
      answerRows.map((a) => [
        a.assignmentQuestionId,
        { answer: a.answer as unknown, fileObjectIds: fileRows.filter((f) => f.answerId === a.id).map((f) => f.objectId) },
      ]),
    );

    return {
      attemptId: row.attempt.id,
      status: row.attempt.status,
      questionOrder: (row.attempt.questionOrder as string[] | null) ?? null,
      maxScore: row.attempt.maxScore,
      questions: await this.studentQuestions(questions, savedAnswers),
    };
  }

  async saveAnswer(userId: string, studentIds: string[], input: SaveAnswerInput) {
    void userId;
    return db.transaction(async (tx) => {
      const [[found], [question]] = await Promise.all([
        tx
          .select({
            attempt: questionAttempts,
            assignmentId: studentAssignments.assignmentId,
            closeAt: studentAssignments.effectiveCloseAt,
          })
          .from(questionAttempts)
          .innerJoin(studentAssignments, eq(questionAttempts.studentAssignmentId, studentAssignments.id))
          .innerJoin(studentEnrollments, eq(studentAssignments.studentEnrollmentId, studentEnrollments.id))
          .where(and(eq(questionAttempts.id, input.attemptId), inArray(studentEnrollments.studentId, studentIds)))
          // Handing in waits for this save, and a save after it is refused.
          .for("update", { of: questionAttempts }),
        tx
          .select({ id: assignmentQuestions.id, assignmentId: assignmentQuestions.assignmentId, questionType: assignmentQuestions.questionType })
          .from(assignmentQuestions)
          .where(eq(assignmentQuestions.id, input.assignmentQuestionId)),
      ]);
      if (!found) throw refuse("NOT_FOUND", "That quiz could not be found.");
      const a = found.attempt;
      if (a.status !== "in_progress") throw refuse("CONFLICT", "This quiz has already been handed in.");
      if (Date.now() > found.closeAt.getTime()) throw refuse("CONFLICT", "The time for this quiz is over.");
      if (!question || question.assignmentId !== found.assignmentId) {
        throw refuse("NOT_FOUND", "That question is not part of this quiz.");
      }

      const answer = input.answer ?? null;
      const [answerRow] = await tx
        .insert(questionAttemptAnswers)
        .values({
          organizationId: a.organizationId,
          schoolId: a.schoolId,
          attemptId: a.id,
          assignmentQuestionId: question.id,
          answer,
          needsManualReview: ["short_answer", "long_answer", "file_upload"].includes(question.questionType),
        })
        .onConflictDoUpdate({
          target: [questionAttemptAnswers.attemptId, questionAttemptAnswers.assignmentQuestionId],
          set: { answer: sql`excluded.answer`, answeredAt: sql`now()` },
        })
        .returning({ id: questionAttemptAnswers.id });
      if (!answerRow) throw new Error("Failed to save the answer.");

      if (input.fileObjectIds) {
        await tx
          .delete(questionAttemptAnswerFiles)
          .where(eq(questionAttemptAnswerFiles.answerId, answerRow.id));
        if (input.fileObjectIds.length) {
          const objects = await tx
            .select({ id: storageObjects.id })
            .from(storageObjects)
            .where(
              and(
                inArray(storageObjects.id, input.fileObjectIds),
                eq(storageObjects.organizationId, a.organizationId),
              ),
            );
          if (objects.length !== input.fileObjectIds.length) {
            throw new Error("One or more attached files could not be found.");
          }
          await tx.insert(questionAttemptAnswerFiles).values(
            input.fileObjectIds.map((objectId, i) => ({
              organizationId: a.organizationId,
              schoolId: a.schoolId,
              answerId: answerRow.id,
              objectId,
              sortOrder: i,
            })),
          );
        }
      }

      return { answerId: answerRow.id };
    });
  }

  /**
   * Hands in an attempt: marks everything the app can, flags the rest, and
   * with nothing left for a person, that is the child's result at once. `studentIds` null is the worker handing in an
   * attempt left open at the close time (ADR-064), which skips the window
   * check the student's own hand-in obeys.
   */
  async submitAttempt(userId: string | null, studentIds: string[] | null, attemptId: string) {
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          attempt: questionAttempts,
          sa: studentAssignments,
          a: assignments,
          showScore: assignmentQuestionSettings.showScore,
          child: { studentId: students.id, firstName: students.firstName, middleName: students.middleName, lastName: students.lastName },
        })
        .from(questionAttempts)
        .innerJoin(studentAssignments, eq(questionAttempts.studentAssignmentId, studentAssignments.id))
        .innerJoin(assignments, eq(studentAssignments.assignmentId, assignments.id))
        .innerJoin(studentEnrollments, eq(studentAssignments.studentEnrollmentId, studentEnrollments.id))
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .leftJoin(assignmentQuestionSettings, eq(assignmentQuestionSettings.assignmentId, assignments.id))
        .where(
          and(
            eq(questionAttempts.id, attemptId),
            studentIds ? inArray(studentEnrollments.studentId, studentIds) : undefined,
          ),
        )
        // Pressed twice, or the clock at the same moment: one of them hands in.
        .for("update", { of: questionAttempts });
      if (!row) throw refuse("NOT_FOUND", "That quiz could not be found.");
      const { attempt, sa, a, child } = row;
      if (attempt.status !== "in_progress") throw refuse("CONFLICT", "This quiz has already been handed in.");

      const now = new Date();
      if (studentIds && now.getTime() > sa.effectiveCloseAt.getTime()) {
        throw refuse("CONFLICT", "The time for this quiz is over.");
      }
      const [questions, answers] = await Promise.all([
        tx.select().from(assignmentQuestions).where(eq(assignmentQuestions.assignmentId, sa.assignmentId)),
        tx.select().from(questionAttemptAnswers).where(eq(questionAttemptAnswers.attemptId, attempt.id)),
      ]);
      const answerByQuestion = new Map(answers.map((x) => [x.assignmentQuestionId, x]));
      // The clock hands in what was answered in time as it was: at the close,
      // and late only if the last answer came after the due time.
      const lastAnswer = Math.max(attempt.startedAt.getTime(), ...answers.map((x) => x.answeredAt.getTime()));
      const submittedAt = studentIds ? now : new Date(Math.min(now.getTime(), sa.effectiveCloseAt.getTime()));
      const isLate = (studentIds ? now.getTime() : lastAnswer) > sa.effectiveDueAt.getTime();

      let scoreAuto = 0;
      let maxScore = 0;
      let needsManual = false;
      const marked: (typeof questionAttemptAnswers.$inferInsert)[] = [];
      for (const q of questions) {
        maxScore += Number(q.marks);
        const verdict = gradeAutoAnswer(
          q.questionType as QuestionType,
          q.correctAnswer,
          q.options as SnapshotOption[] | null,
          answerByQuestion.get(q.id)?.answer ?? null,
        );
        if (verdict.isCorrect === true) scoreAuto += Number(q.marks);
        if (verdict.needsManualReview) needsManual = true;
        marked.push({
          organizationId: sa.organizationId,
          schoolId: sa.schoolId,
          attemptId: attempt.id,
          assignmentQuestionId: q.id,
          answer: null,
          isCorrect: verdict.isCorrect,
          marksAwarded: verdict.isCorrect === true ? q.marks : verdict.isCorrect === false ? "0" : null,
          needsManualReview: verdict.needsManualReview,
        });
      }

      const total = round2(scoreAuto);
      // Every question is answered or blank in one statement; what the child
      // wrote is never touched. The three writes do not depend on each other.
      const [, submittedRows, , teacherNews, familyNews] = await Promise.all([
        marked.length
          ? tx
              .insert(questionAttemptAnswers)
              .values(marked)
              .onConflictDoUpdate({
                target: [questionAttemptAnswers.attemptId, questionAttemptAnswers.assignmentQuestionId],
                set: {
                  isCorrect: sql`excluded.is_correct`,
                  marksAwarded: sql`excluded.marks_awarded`,
                  needsManualReview: sql`excluded.needs_manual_review`,
                },
              })
          : null,
        tx
          .update(questionAttempts)
          .set({
            status: needsManual ? "submitted" : "graded",
            submittedAt,
            isLate,
            scoreAuto: total,
            maxScore: round2(maxScore),
            totalScore: total,
          })
          .where(eq(questionAttempts.id, attempt.id))
          .returning(),
        tx
          .update(studentAssignments)
          .set({
            status: needsManual ? "submitted" : "checked",
            submittedAt,
            isLate,
            statusChangedAt: now,
            ...(needsManual ? {} : { checkStatus: "done" as const, marks: total, checkedBy: null, checkedAt: now }),
          })
          .where(eq(studentAssignments.id, sa.id)),
        teacherNotices(tx, "homework.handed_in", userId, a, sa, child),
        needsManual ? null : this.checkedNotice(tx, a, sa.id, child.studentId),
      ]);
      const submitted = submittedRows[0];
      if (!submitted) throw new Error("Failed to submit the attempt.");
      await notificationService.emitMany(tx, [...teacherNews, ...(familyNews ? [familyNews] : [])]);

      const scoreVisible = revealed(row.showScore ?? "after_submit", now.getTime() > sa.effectiveCloseAt.getTime());
      return { submitted, needsManualReview: needsManual, scoreVisible };
    });
  }

  /** The day's results message (ADR-129). It never carries marks. */
  private async checkedNotice(ex: DbLike, a: typeof assignments.$inferSelect, saId: string, studentId: string): Promise<EmitInput> {
    return {
      kind: "homework.checked",
      organizationId: a.organizationId,
      schoolId: a.schoolId,
      sourceId: a.id,
      params: { label: await homeworkLabel(ex, a), entries: [{ studentId, saId }] },
    };
  }

  // -------------------------------------------------------------------------
  // The result view — reveal-policy gated
  // -------------------------------------------------------------------------

  async getAttemptResult(studentIds: string[], attemptId: string) {
    const [row] = await db
      .select({ attempt: questionAttempts, sa: studentAssignments })
      .from(questionAttempts)
      .innerJoin(
        studentAssignments,
        eq(questionAttempts.studentAssignmentId, studentAssignments.id),
      )
      .innerJoin(
        studentEnrollments,
        eq(studentAssignments.studentEnrollmentId, studentEnrollments.id),
      )
      .where(
        and(
          eq(questionAttempts.id, attemptId),
          inArray(studentEnrollments.studentId, studentIds),
        ),
      );
    if (!row) return null;
    const { attempt, sa } = row;
    if (attempt.status === "in_progress") {
      throw new Error("Submit the attempt first.");
    }

    const [settingRows, questions, answers] = await Promise.all([
      db.select().from(assignmentQuestionSettings).where(eq(assignmentQuestionSettings.assignmentId, sa.assignmentId)),
      db
        .select()
        .from(assignmentQuestions)
        .where(eq(assignmentQuestions.assignmentId, sa.assignmentId))
        .orderBy(asc(assignmentQuestions.position)),
      db.select().from(questionAttemptAnswers).where(eq(questionAttemptAnswers.attemptId, attempt.id)),
    ]);
    const settings = settingRows[0];
    const closed = Date.now() > sa.effectiveCloseAt.getTime();
    // Column defaults are the policy when the school never saved a row.
    const scoreVisible = revealed(settings?.showScore ?? "after_submit", closed);
    // The answers would give the score away, so they wait for it.
    const answersVisible = scoreVisible && revealed(settings?.showAnswers ?? "after_close", closed);
    const explanationsVisible = answersVisible && (settings?.showExplanations ?? true);
    const questionById = new Map(questions.map((q) => [q.id, q]));
    // Deterministic order: the question's position, never table order.
    const positionOf = new Map(
      questions.map((q) => [q.id, q.position] as const),
    );
    answers.sort(
      (x, y) => (positionOf.get(x.assignmentQuestionId) ?? 0) - (positionOf.get(y.assignmentQuestionId) ?? 0),
    );

    return {
      attemptId: attempt.id,
      status: attempt.status,
      submittedAt: attempt.submittedAt,
      isLate: attempt.isLate,
      // Never sent while hidden: a hidden number is still a number on the wire.
      scoreAuto: scoreVisible ? attempt.scoreAuto : null,
      scoreManual: scoreVisible ? attempt.scoreManual : null,
      totalScore: scoreVisible ? attempt.totalScore : null,
      maxScore: attempt.maxScore,
      scoreVisible,
      answersVisible,
      explanationsVisible,
      answers: answers.map((a) => {
        const q = questionById.get(a.assignmentQuestionId);
        const options = (q?.options as SnapshotOption[] | null) ?? null;
        return {
          assignmentQuestionId: a.assignmentQuestionId,
          isCorrect: scoreVisible ? a.isCorrect : null,
          marksAwarded: scoreVisible ? a.marksAwarded : null,
          feedback: scoreVisible ? a.feedback : null,
          correctAnswer: answersVisible ? (q?.correctAnswer ?? null) : undefined,
          correctOptionIds: answersVisible
            ? (options ?? []).filter((o) => o.is_correct).map((o) => o.id)
            : undefined,
          explanation: explanationsVisible ? (q?.explanation ?? undefined) : undefined,
        };
      }),
    };
  }

  // -------------------------------------------------------------------------
  // Teacher side — the manual-grading pass
  // -------------------------------------------------------------------------

  /** The pair is the gate's: it must be the child's section and the quiz's subject. */
  async listAttempts(scope: DataScope, pair: { sectionId: string; subjectId: string }, studentAssignmentId: string) {
    const [owned] = await db
      .select({ id: studentAssignments.id })
      .from(studentAssignments)
      .innerJoin(assignments, eq(studentAssignments.assignmentId, assignments.id))
      .where(
        and(
          eq(studentAssignments.id, studentAssignmentId),
          eq(studentAssignments.sectionId, pair.sectionId),
          eq(assignments.subjectId, pair.subjectId),
          scopeWhere(SCHOOL_LEVEL(scope), STUDENT_ASSIGNMENT_COLS),
        ),
      );
    if (!owned) return null;

    const attemptRows = await db
      .select()
      .from(questionAttempts)
      .where(eq(questionAttempts.studentAssignmentId, studentAssignmentId))
      .orderBy(asc(questionAttempts.startedAt));
    if (attemptRows.length === 0) return [];

    const answerRows = await db
      .select({
        id: questionAttemptAnswers.id,
        attemptId: questionAttemptAnswers.attemptId,
        assignmentQuestionId: questionAttemptAnswers.assignmentQuestionId,
        answer: questionAttemptAnswers.answer,
        isCorrect: questionAttemptAnswers.isCorrect,
        marksAwarded: questionAttemptAnswers.marksAwarded,
        needsManualReview: questionAttemptAnswers.needsManualReview,
        feedback: questionAttemptAnswers.feedback,
        position: assignmentQuestions.position,
        questionType: assignmentQuestions.questionType,
        body: assignmentQuestions.body,
      })
      .from(questionAttemptAnswers)
      .innerJoin(
        assignmentQuestions,
        eq(questionAttemptAnswers.assignmentQuestionId, assignmentQuestions.id),
      )
      .where(inArray(questionAttemptAnswers.attemptId, attemptRows.map((a) => a.id)))
      .orderBy(asc(assignmentQuestions.position));
    const fileRows = answerRows.length
      ? await db
          .select({
            answerId: questionAttemptAnswerFiles.answerId,
            objectId: questionAttemptAnswerFiles.objectId,
            sortOrder: questionAttemptAnswerFiles.sortOrder,
          })
          .from(questionAttemptAnswerFiles)
          .where(
            inArray(questionAttemptAnswerFiles.answerId, answerRows.map((a) => a.id)),
          )
      : [];

    return attemptRows.map((a) => ({
      id: a.id,
      status: a.status,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      isLate: a.isLate,
      scoreAuto: a.scoreAuto,
      scoreManual: a.scoreManual,
      totalScore: a.totalScore,
      maxScore: a.maxScore,
      answers: answerRows
        .filter((ans) => ans.attemptId === a.id)
        .map((ans) => ({
          id: ans.id,
          assignmentQuestionId: ans.assignmentQuestionId,
          position: ans.position,
          questionType: ans.questionType,
          body: ans.body,
          answer: ans.answer,
          isCorrect: ans.isCorrect,
          marksAwarded: ans.marksAwarded,
          needsManualReview: ans.needsManualReview,
          feedback: ans.feedback,
          fileObjectIds: fileRows
            .filter((f) => f.answerId === ans.id)
            .sort((x, y) => x.sortOrder - y.sortOrder)
            .map((f) => f.objectId),
        })),
    }));
  }

  /**
   * Marks one answer: a written one, or one the app marked wrongly. The
   * attempt's scores are worked out again; once every answer is settled the
   * total is the child's result (ADR-064).
   */
  async gradeAttemptAnswer(scope: DataScope, userId: string, input: GradeAttemptAnswerInput) {
    const schoolId = requireSchoolId(scope);

    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({ attempt: questionAttempts, sa: studentAssignments, a: assignments, studentId: studentEnrollments.studentId })
        .from(questionAttempts)
        .innerJoin(
          studentAssignments,
          eq(questionAttempts.studentAssignmentId, studentAssignments.id),
        )
        .innerJoin(assignments, eq(studentAssignments.assignmentId, assignments.id))
        .innerJoin(studentEnrollments, eq(studentAssignments.studentEnrollmentId, studentEnrollments.id))
        .where(
          and(
            eq(questionAttempts.id, input.id),
            eq(studentAssignments.schoolId, schoolId),
            scopeWhere(SCHOOL_LEVEL(scope), STUDENT_ASSIGNMENT_COLS),
          ),
        )
        .for("update", { of: questionAttempts });
      if (!row) throw refuse("NOT_FOUND", "That quiz could not be found.");
      const { attempt, sa } = row;
      if (attempt.status === "in_progress") {
        throw refuse("CONFLICT", "The student hasn't handed this in yet.");
      }
      if (sa.sectionId !== input.sectionId || row.a.subjectId !== input.subjectId) {
        throw refuse("NOT_FOUND", "That quiz could not be found.");
      }

      const [answers, questions] = await Promise.all([
        tx.select().from(questionAttemptAnswers).where(eq(questionAttemptAnswers.attemptId, attempt.id)),
        tx
          .select({ id: assignmentQuestions.id, marks: assignmentQuestions.marks })
          .from(assignmentQuestions)
          .where(eq(assignmentQuestions.assignmentId, sa.assignmentId)),
      ]);
      const answer = answers.find((x) => x.id === input.answerId);
      if (!answer) throw refuse("NOT_FOUND", "That answer is not part of this quiz.");
      const marksByQuestion = new Map(questions.map((q) => [q.id, q.marks]));
      const max = Number(marksByQuestion.get(answer.assignmentQuestionId) ?? 0);
      const given = Number(input.marksAwarded);
      if (given > max) throw refuse("BAD_REQUEST", `The score cannot exceed the question's maximum (${max}).`);

      // Full marks is right and none is wrong; part marks is neither.
      const settled = {
        marksAwarded: input.marksAwarded,
        isCorrect: input.isCorrect ?? (given >= max ? true : given === 0 ? false : null),
        feedback: input.feedback ?? null,
        needsManualReview: false,
        gradedBy: userId,
        gradedAt: new Date(),
      };
      const allAnswers = answers.map((x) => (x.id === answer.id ? { ...x, ...settled } : x));
      let scoreAuto = 0;
      let scoreManual = 0;
      let maxScore = 0;
      let remaining = 0;
      for (const a of allAnswers) {
        maxScore += Number(marksByQuestion.get(a.assignmentQuestionId) ?? 0);
        if (a.needsManualReview) {
          remaining++;
        } else if (a.gradedBy === null || a.gradedBy === undefined) {
          scoreAuto += Number(a.marksAwarded ?? 0);
        } else {
          scoreManual += Number(a.marksAwarded ?? 0);
        }
      }

      const done = remaining === 0;
      const total = round2(scoreAuto + scoreManual);
      const now = new Date();
      const [updatedRows, , , news] = await Promise.all([
        tx
          .update(questionAttempts)
          .set({
            scoreAuto: round2(scoreAuto),
            scoreManual: round2(scoreManual),
            totalScore: total,
            maxScore: round2(maxScore),
            ...(done ? { status: "graded" as const } : {}),
          })
          .where(eq(questionAttempts.id, attempt.id))
          .returning(),
        tx.update(questionAttemptAnswers).set(settled).where(eq(questionAttemptAnswers.id, answer.id)),
        done
          ? tx
              .update(studentAssignments)
              .set({ status: "checked", checkStatus: "done", marks: total, checkedBy: userId, checkedAt: now, statusChangedAt: now })
              .where(eq(studentAssignments.id, sa.id))
          : null,
        // Told once: a mark changed afterwards is not a new result.
        done && sa.status !== "checked" ? this.checkedNotice(tx, row.a, sa.id, row.studentId) : null,
      ]);
      if (news) await notificationService.emit(tx, news);
      const updated = updatedRows[0];
      return { attempt: updated ?? attempt, fullyGraded: done };
    });
  }

  // -------------------------------------------------------------------------
  // B6 owner resolver
  // -------------------------------------------------------------------------

  /**
   * The worker: attempts still open after their close time are handed in as
   * they stand. Children who never started are homeworkService.sweepMissing's.
   */
  async sweepQuizzes(limit: number): Promise<{ handedIn: number }> {
    const open = await db
      .select({ id: questionAttempts.id })
      .from(questionAttempts)
      .innerJoin(studentAssignments, eq(questionAttempts.studentAssignmentId, studentAssignments.id))
      .where(
        and(
          eq(questionAttempts.status, "in_progress"),
          sql`${studentAssignments.effectiveCloseAt} <= now()`,
        ),
      )
      .limit(limit);
    let handedIn = 0;
    for (const a of open) {
      try {
        await this.submitAttempt(null, null, a.id);
        handedIn++;
      } catch (err) {
        // Handed in by the student in the same moment, or worth a look.
        console.warn(`[homework] quiz attempt ${a.id} not handed in:`, err instanceof Error ? err.message : err);
      }
    }
    return { handedIn };
  }

  async getAttemptOwnerId(organizationId: string, attemptId: string): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: questionAttempts.schoolId })
      .from(questionAttempts)
      .where(
        and(
          eq(questionAttempts.id, attemptId),
          eq(questionAttempts.organizationId, organizationId),
        ),
      );
    return row?.schoolId ?? null;
  }

}

export const homeworkQuestionsService = new HomeworkQuestionsService();
