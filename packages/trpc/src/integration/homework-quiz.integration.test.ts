import { db } from "@repo/db";
import { notifications, notificationEvents, questionAttemptAnswers, questionAttempts, studentAssignments } from "@repo/db/schema";
import { homeworkQuestionsService as quizzes, homeworkService, notificationService } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { buildHomeworkSchool, callerFor, hoursAhead } from "./homework-school";

/**
 * Quizzes after the 2026-12-31 fixes: a hidden score is hidden everywhere,
 * the same quiz given again keeps its rules, the clock's hand-in is fair, and
 * families and teachers hear about it.
 */

const RUN = `hwq-${Date.now().toString(36)}`;
let s: Awaited<ReturnType<typeof buildHomeworkSchool>>;
const at = () => ({ organizationId: s.organizationId, schoolId: s.schoolId });

const QUESTIONS = [
  { position: 1, questionType: "true_false", body: "The sun is a star.", correctAnswer: { value: true }, marks: "1" },
  { position: 2, questionType: "numeric", body: "About one", correctAnswer: { value: 1, tolerance: 0.1 }, marks: "2" },
];
const WRITTEN = { position: 3, questionType: "short_answer", body: "Why?", marks: "3" };

/** Drafts a quiz in 6A, sets its questions and rules, and gives it. */
async function giveQuiz(title: string, settings: Record<string, unknown> = {}, questions: unknown[] = QUESTIONS, dueAt = hoursAhead(30)) {
  const draft = await s.give("maths", title, ["6A"], { kind: "quiz", comesBack: undefined, gradingMode: undefined, dueAt, give: false });
  await s.as.maths("homework.questions.set", { ...at(), ...s.pair("6A"), id: draft.id, questions, settings });
  await s.as.maths("homework.give", { ...at(), ...s.pair("6A"), id: draft.id });
  return draft.id as string;
}
/** Asha (or Ravi) answers and, unless told not to, hands in. */
async function take(quizId: string, who: "asha" | "ravi" = "asha", answers: unknown[] = [{ value: true }, { value: 1.1 }], handIn = true) {
  const saId = (await s.row(quizId, who))!.id;
  const attempt = await quizzes.startAttempt(s.family[who], [s.kid[who]], saId);
  const view = await quizzes.getAttemptForStudent([s.kid[who]], attempt.id);
  for (const [i, answer] of answers.entries()) {
    await quizzes.saveAnswer(s.family[who], [s.kid[who]], { attemptId: attempt.id, assignmentQuestionId: view!.questions[i]!.id, answer });
  }
  const family = callerFor(s.family[who]);
  const done = handIn ? await family("portalHomework.attempts.submit", { attemptId: attempt.id }) : null;
  return { saId, attemptId: attempt.id, done, family };
}
const listed = async (saId: string, who: "asha" | "ravi" = "asha") =>
  (await homeworkService.portalList([s.kid[who]], s.kid[who], "all")).find((h) => h.studentAssignmentId === saId)!;
const fanOut = async (id: string) => {
  const [ev] = await db.select().from(notificationEvents).where(eq(notificationEvents.id, id));
  return db.transaction((tx) => notificationService.fanOut(tx, ev!));
};

beforeAll(async () => {
  s = await buildHomeworkSchool(RUN);
});

describe("the score", () => {
  it("is on every screen when it may be seen, and 1.1 counts within 0.1 of 1", async () => {
    const { saId, attemptId, done, family } = await take(await giveQuiz("Open score"));
    expect(done).toMatchObject({ status: "graded", totalScore: "3.00" });
    expect(await listed(saId)).toMatchObject({ word: "checked", marks: "3.00" });
    expect(await family("portalHomework.attempts.result", { attemptId })).toMatchObject({ scoreVisible: true, totalScore: "3.00" });
  });

  it.each(["never", "after_close"])("is nowhere while the rule is %s", async (showScore) => {
    const { saId, attemptId, done, family } = await take(await giveQuiz(`Hidden ${showScore}`, { showScore, showAnswers: "after_submit" }));
    expect(done.totalScore).toBeNull();
    expect((await listed(saId)).marks).toBeNull();
    expect((await homeworkService.portalGet([s.kid.asha], s.kid.asha, saId)).marks).toBeNull();
    const result = await family("portalHomework.attempts.result", { attemptId });
    expect(result).toMatchObject({ scoreVisible: false, answersVisible: false, scoreAuto: null, scoreManual: null, totalScore: null });
    for (const a of result.answers) expect(a).toMatchObject({ isCorrect: null, marksAwarded: null, feedback: null });

    // Once closed, "after close" opens and "never" stays shut.
    await db.update(studentAssignments).set({ effectiveCloseAt: new Date(Date.now() - 1000) }).where(eq(studentAssignments.id, saId));
    expect((await listed(saId)).marks).toBe(showScore === "after_close" ? "3.00" : null);
    expect((await family("portalHomework.attempts.result", { attemptId })).totalScore).toBe(showScore === "after_close" ? "3.00" : null);
  });
});

describe("give again", () => {
  it("keeps the rules and the questions", async () => {
    const id = await giveQuiz("Again", { showScore: "never", showAnswers: "never", shuffleQuestions: true });
    const copy = await s.as.maths("homework.giveAgain", { ...at(), ...s.pair("6A"), id, toSectionIds: [s.section["6B"]], dueAt: hoursAhead(40) });
    const detail = await s.as.maths("homework.byId", { ...at(), id: copy.id });
    expect(detail.quizSettings).toMatchObject({ showScore: "never", showAnswers: "never" });
    expect(await s.as.maths("homework.questions.get", { ...at(), id: copy.id })).toHaveLength(2);
  });
});

describe("the clock", () => {
  const past = (saId: string, due: number, close: number) =>
    db
      .update(studentAssignments)
      .set({ effectiveDueAt: new Date(Date.now() + due), effectiveCloseAt: new Date(Date.now() + close) })
      .where(eq(studentAssignments.id, saId));

  it("hands in answers given in time as in time, at the close", async () => {
    const { saId, attemptId } = await take(await giveQuiz("Swept"), "asha", [{ value: true }], false);
    const earlier = new Date(Date.now() - 3 * 3600_000);
    await db.update(questionAttempts).set({ startedAt: earlier }).where(eq(questionAttempts.id, attemptId));
    await db.update(questionAttemptAnswers).set({ answeredAt: earlier }).where(eq(questionAttemptAnswers.attemptId, attemptId));
    await past(saId, -2 * 3600_000, -3600_000);
    // Too late to add another answer, even before the clock has run.
    const view = await quizzes.getAttemptForStudent([s.kid.asha], attemptId);
    await expect(
      quizzes.saveAnswer(s.family.asha, [s.kid.asha], { attemptId, assignmentQuestionId: view!.questions[1]!.id, answer: { value: 1 } }),
    ).rejects.toThrow("The time for this quiz is over.");

    await quizzes.submitAttempt(null, null, attemptId);
    const [row] = await db.select().from(studentAssignments).where(eq(studentAssignments.id, saId));
    expect(row).toMatchObject({ status: "checked", isLate: false, marks: "1.00" });
    expect(row!.submittedAt!.getTime()).toBe(row!.effectiveCloseAt.getTime());
    const answers = await db.select().from(questionAttemptAnswers).where(eq(questionAttemptAnswers.attemptId, attemptId));
    expect(answers.map((a) => [a.isCorrect, a.answer])).toEqual(expect.arrayContaining([[true, { value: true }], [false, null]]));
  });

  it("a last answer after the due time is late", async () => {
    const { saId, attemptId } = await take(await giveQuiz("Swept late"), "asha", [{ value: true }], false);
    await past(saId, -3600_000, -1000);
    await quizzes.submitAttempt(null, null, attemptId);
    const [row] = await db.select().from(studentAssignments).where(eq(studentAssignments.id, saId));
    expect(row!.isLate).toBe(true);
  });

  it("a quiz never started is missed, and the family hears once", async () => {
    const id = await giveQuiz("Never started");
    const saId = (await s.row(id, "ravi"))!.id;
    await past(saId, -7200_000, -1000);
    await homeworkService.markMissing(db, id);
    await homeworkService.markMissing(db, id);
    const evs = await s.events("homework.checked", id);
    expect(evs).toHaveLength(1);
    expect(evs[0]!.params.entries).toEqual([{ studentId: s.kid.ravi, saId, notDone: true }]);
  });
});

describe("messages and marking", () => {
  it("handed in is listed for the teacher; marked is told to the family, once", async () => {
    const id = await giveQuiz("Written", {}, [...QUESTIONS, WRITTEN]);
    const { saId, attemptId, done } = await take(id, "ravi", [{ value: false }, { value: 1 }, { text: "Because" }]);
    expect(done).toMatchObject({ status: "submitted", needsManualReview: true });
    const [handedIn] = await s.events("homework.handed_in", id);
    expect(handedIn!.recipientUserId).toBe(s.people.maths);
    expect(String(handedIn!.params.link)).toContain(`/homework/quiz?id=${id}`);
    expect(await s.events("homework.checked", id)).toHaveLength(0);

    const [attempt] = await s.as.maths("homework.students.attempts.list", { organizationId: s.organizationId, id: saId, ...s.pair("6A") });
    const mark = (position: number, marksAwarded: string) =>
      s.as.maths("homework.students.attempts.gradeAnswer", {
        organizationId: s.organizationId,
        id: attemptId,
        ...s.pair("6A"),
        answerId: attempt.answers.find((a: { position: number }) => a.position === position).id,
        marksAwarded,
      });
    await expect(mark(3, "4")).rejects.toThrow("cannot exceed");
    await mark(3, "2");
    expect((await listed(saId, "ravi")).marks).toBe("4.00");
    // The app marked the first one wrong; the teacher may overrule it.
    await mark(1, "1");
    expect((await listed(saId, "ravi")).marks).toBe("5.00");
    const [fixed] = await db
      .select()
      .from(questionAttemptAnswers)
      .where(and(eq(questionAttemptAnswers.attemptId, attemptId), eq(questionAttemptAnswers.marksAwarded, "1")));
    expect(fixed!.isCorrect).toBe(true);

    const told = await s.events("homework.checked", id);
    expect(told).toHaveLength(1);
    await fanOut(told[0]!.id);
    const rows = await db.select().from(notifications).where(and(eq(notifications.studentId, s.kid.ravi), eq(notifications.kind, "homework.checked")));
    expect(rows.at(-1)!.body).toContain("Maths: Written");
  });

  it("two taps on Hand in make one", async () => {
    const { attemptId, family } = await take(await giveQuiz("Twice"), "ravi", [{ value: true }], false);
    const both = await Promise.allSettled([1, 2].map(() => family("portalHomework.attempts.submit", { attemptId })));
    expect(both.filter((b) => b.status === "fulfilled")).toHaveLength(1);
  });

  it("opening it twice at once is one attempt", async () => {
    const id = await giveQuiz("Two phones");
    const saId = (await s.row(id, "asha"))!.id;
    const both = await Promise.all([1, 2].map(() => quizzes.startAttempt(s.family.asha, [s.kid.asha], saId)));
    expect(both[0]!.id).toBe(both[1]!.id);
  });
});

describe("the question bank", () => {
  const add = (who: "maths" | "physics", body: string, visibility: string) =>
    s.as[who]("homework.bank.create", {
      ...at(),
      ...s.pair("6A", who),
      questionType: "true_false",
      body,
      correctAnswer: { value: true },
      defaultMarks: "1",
      visibility,
    });
  const seen = async (who: "maths" | "classT" | "physics") =>
    (await s.as[who]("homework.bank.list", { ...at() })).map((q: { body: string }) => q.body);

  it("a teacher adds one; others see it only when shared; its author retires it", async () => {
    const mine = await add("maths", "Mine only", "private");
    await add("maths", "For everyone", "school");
    expect(await seen("maths")).toEqual(expect.arrayContaining(["Mine only", "For everyone"]));
    expect(await seen("physics")).toEqual(["For everyone"]);
    await expect(s.as.physics("homework.bank.setActive", { ...at(), itemId: mine.id, isActive: false })).rejects.toThrow();
    // An edit takes the old one's place; nobody else can do that to it.
    const edit = (who: "maths" | "physics") =>
      s.as[who]("homework.bank.create", { ...at(), ...s.pair("6A", who), questionType: "short_answer", body: "Mine, better", replaces: mine.id });
    await expect(edit("physics")).rejects.toThrow("no longer in the bank");
    const better = await edit("maths");
    expect((await seen("maths")).sort()).toEqual(["For everyone", "Mine, better"]);
    await s.as.maths("homework.bank.setActive", { ...at(), itemId: better.id, isActive: false });
    expect(await seen("maths")).toEqual(["For everyone"]);
  });
});
