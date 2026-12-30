import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import "../../i18n";
import type { HomeworkItem, PortalDetail } from "../../lib/homework";
import type { QuizQuestion } from "../../lib/quiz";
import { FamilyThemeProvider } from "../../theme";
import { FTabBarView, useFamilyTabBarSpace } from "../../ui";
import { HomeworkDetailView } from "./detail-view";
import type { Draft } from "./detail-view";
import { HomeworkListView } from "./list-view";
import { QuestionsView } from "./questions-view";
import type { Board, Comment } from "./questions-view";
import { QuizResultView, QuizTakingView } from "./quiz-view";
import type { QuizResult } from "./quiz-view";
import type { Page } from "./use-send-photos";

/**
 * Dev-only: Homework on the sample data of the design mockup
 * (`student-homework-v5.html`), so a screenshot can be held against it.
 * `?case=` one of LISTS, DETAILS, or quiz, quiz-type, quiz-ask, quiz-result,
 * quiz-low, quiz-hidden, questions. `&day=2026-12-21` opens the list on a day.
 */
export function FamilyHomeworkPreview() {
  const params = useLocalSearchParams<{ case?: string; day?: string }>();
  return (
    <FamilyThemeProvider>
      <Preview key={JSON.stringify(params)} shown={params.case ?? "list"} day={params.day} />
    </FamilyThemeProvider>
  );
}

const NOW = new Date(2026, 11, 17, 18, 42); // Thu 17 Dec 2026
const noop = () => undefined;
const at = (day: number, hour = 8, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

type Over = Partial<HomeworkItem> & { title: string; subjectName: string; teacherName: string; dueAt: string };
const item = (over: Over): HomeworkItem =>
  ({
    studentAssignmentId: over.title,
    kind: "homework",
    comesBack: "sent",
    gradingMode: "none",
    maxMarks: null,
    book: null,
    estimatedMinutes: null,
    givenAt: at(14),
    closeAt: over.dueAt,
    word: "to_do",
    checkStatus: null,
    marks: null,
    grade: null,
    remark: null,
    hasNote: false,
    canUntick: false,
    isNew: false,
    newReplies: 0,
    ...over,
  }) as HomeworkItem;

const revise = item({ title: "Revise chapter 4", subjectName: "Science", teacherName: "Mr Das", dueAt: at(18), comesBack: "tick", kind: "practice", estimatedMinutes: 15 });
const quizItem = item({ title: "Lesson 6 quiz", subjectName: "Bengali", teacherName: "Ms Sen", dueAt: at(18), comesBack: "questions", kind: "quiz", estimatedMinutes: 10, gradingMode: "marks", maxMarks: "8.00" });
const exercise = item({ title: "Exercise 4.2", subjectName: "Mathematics", teacherName: "Ms Roy", dueAt: at(18), word: "sent", newReplies: 1, gradingMode: "marks", maxMarks: "10.00" });
const lines = item({ title: "Lines on “My hero”", subjectName: "English", teacherName: "Mr Paul", dueAt: at(18), word: "sent" });
const leaf = item({ title: "Label a leaf", subjectName: "Science", teacherName: "Mr Das", dueAt: at(17), closeAt: at(17, 20) });
const letter = item({ title: "Letter to a friend", subjectName: "English", teacherName: "Mr Paul", dueAt: at(21), word: "redo", hasNote: true, estimatedMinutes: 10 });
const map = item({ title: "Indus valley map", subjectName: "History", teacherName: "Mr Khan", dueAt: at(19), estimatedMinutes: 30, isNew: true, gradingMode: "marks", maxMarks: "10.00" });
const model = item({ title: "Model of the solar system", subjectName: "Science", teacherName: "Mr Das", dueAt: at(22), kind: "project", comesBack: "brought" });
const PAST = [
  item({ title: "Exercise 4.1", subjectName: "Mathematics", teacherName: "Ms Roy", dueAt: at(16), word: "checked", checkStatus: "done", gradingMode: "marks", marks: "9.00", maxMarks: "10.00" }),
  item({ title: "Spelling list 9", subjectName: "English", teacherName: "Mr Paul", dueAt: at(15), word: "checked", checkStatus: "done", gradingMode: "remark", remark: "excellent" }),
  item({ title: "Rivers of India", subjectName: "Geography", teacherName: "Ms Bose", dueAt: at(14), word: "sent", comesBack: "tick" }),
  item({ title: "Rhyme 5", subjectName: "Bengali", teacherName: "Ms Sen", dueAt: at(17), word: "sent", comesBack: "tick" }),
  item({ title: "Plant parts", subjectName: "Science", teacherName: "Mr Das", dueAt: at(17), word: "checked", checkStatus: "done", gradingMode: "grade", grade: "A" }),
  item({ title: "Exercise 3.4", subjectName: "Mathematics", teacherName: "Ms Roy", dueAt: at(10), word: "missed" }),
  item({ title: "Map reading", subjectName: "Geography", teacherName: "Ms Bose", dueAt: at(9), word: "checked", checkStatus: "incomplete" }),
];
const ALL = [revise, quizItem, exercise, lines, leaf, letter, map, model, ...PAST];
const done = (i: HomeworkItem, over: Partial<HomeworkItem> = {}): HomeworkItem => ({ ...i, word: "sent", ...over });

const LISTS: Record<string, { items: HomeworkItem[]; day?: string }> = {
  list: { items: ALL },
  "all-done": { items: [done(revise), done(quizItem, { word: "checked", checkStatus: "done", marks: "7.00" }), exercise, lines, map, ...PAST] },
  late: { items: ALL, day: "2026-12-17" },
  missed: { items: ALL, day: "2026-12-10" },
  free: { items: ALL, day: "2026-12-23" },
  holiday: { items: ALL, day: "2026-12-25" },
  empty: { items: [] },
  long: {
    items: [
      item({ title: "Read the chapter “The adventures of Toto” and write ten new words", subjectName: "Social and Environmental Studies", teacherName: "Mrs Bandyopadhyay", dueAt: at(18), estimatedMinutes: 75 }),
      item({ title: "নিচের শব্দগুলো দিয়ে বাক্য লেখো", subjectName: "Bengali", teacherName: "Ms Sen", dueAt: at(18), word: "checked", checkStatus: "done", gradingMode: "remark", remark: "bad" }),
      ...ALL,
    ],
  },
};

// eslint-disable-next-line no-restricted-syntax -- a drawn copy page, sample data only
const page = (n: number, tone = "#2B4A9B") =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="390"><rect width="300" height="390" fill="#FFFDF6"/>${Array.from({ length: 11 }, (_, i) => `<path d="M0 ${50 + i * 30}H300" stroke="#C9DDF2" stroke-width="2"/><path d="M58 ${42 + i * 30}h${120 + ((i * n * 37) % 90)}" stroke="${tone}" stroke-width="5" stroke-linecap="round"/>`).join("")}<path d="M42 0V390" stroke="#F2A8A0" stroke-width="2"/></svg>`)}`;
const file = (id: string, n: number) => ({ id, url: page(n), thumbUrl: null, width: 300, height: 390 });

const detail = (base: HomeworkItem, over: Partial<PortalDetail> = {}): PortalDetail => ({ ...base, details: null, files: [], note: null, canSend: false, submission: null, quiz: null, ...over }) as PortalDetail;
const SENT = { bodyText: null, submittedAt: at(17, 17, 20), isLate: false, files: [file("s1", 3)] };
const checked = PAST[0]!;

type DetailCase = { data: PortalDetail; pages?: Page["status"][]; text?: string; ready?: boolean; finished?: boolean; problem?: string };
const DETAILS: Record<string, DetailCase> = {
  tick: { data: detail(revise, { details: "Read chapter 4 again and learn the points on page 61. There is a test tomorrow." }) },
  ticked: { data: detail({ ...revise, word: "sent", canUntick: true }, { details: "Read chapter 4 again and learn the points on page 61. There is a test tomorrow." }), finished: true },
  add: { data: detail(map, { canSend: true, details: "Draw the map on a full page. Mark Harappa, Mohenjo-daro and Lothal.", files: [file("t1", 2)] }) },
  photos: { data: detail(map, { canSend: true, details: "Draw the map on a full page. Mark Harappa, Mohenjo-daro and Lothal.", files: [file("t1", 2)] }), pages: ["ready", "ready"] },
  failed: { data: detail(map, { canSend: true, details: "Draw the map on a full page. Mark Harappa, Mohenjo-daro and Lothal." }), pages: ["ready", "failed", "uploading"], problem: "Page 2 didn't upload. Tap it to try again." },
  typed: { data: detail(leaf, { canSend: true, details: "Name the parts: https://example.com/leaf" }), text: "Midrib, veins, blade, stalk." },
  redo: { data: detail(letter, { canSend: true, note: "Add the date at the top, then send it again.", details: "Write a letter to a friend about the school picnic.", submission: { ...SENT, submittedAt: at(16, 19, 30) } as PortalDetail["submission"] }) },
  sent: { data: detail(exercise, { canSend: true, details: "Do sums 1 to 10 in the homework copy.", submission: SENT as PortalDetail["submission"] }) },
  "just-sent": { data: detail({ ...exercise, newReplies: 0 }, { canSend: true, details: "Do sums 1 to 10 in the homework copy.", submission: SENT as PortalDetail["submission"] }), finished: true },
  checked: { data: detail(checked, { details: "Do sums 1 to 10 in the homework copy.", note: "Neat work. Check sum 7 again.", submission: { ...SENT, submittedAt: at(15, 18, 10), files: [file("c1", 3), file("c2", 5)] } as PortalDetail["submission"] }) },
  remark: { data: detail({ ...PAST[1]!, remark: "excellent" }, { details: "Learn all 20 words." }) },
  incomplete: { data: detail(PAST[6]!, { note: "The last two questions are not done.", details: "Page 40, questions 1 to 6." }) },
  "missed-one": { data: detail(PAST[5]!, { details: "Sums 1 to 8." }) },
  bring: { data: detail(model, { details: "Use clay or paper balls. Label all eight planets." }) },
  brought: { data: detail(model, { details: "Use clay or paper balls. Label all eight planets." }), ready: true },
  "quiz-start": { data: detail(quizItem, { quiz: { questionCount: 8, attemptId: null, attemptStatus: null, showScore: "after_submit" } }) },
};

const QUESTIONS = [
  { id: "q1", questionType: "mcq_single", body: "What is this in Bengali?", image: null, marks: "1.00", options: ["গাছ", "ফুল", "সূর্য", "বই"].map((text, id) => ({ id, text, image: null })), savedAnswer: { option_ids: [3] } },
  { id: "q2", questionType: "mcq_multi", body: "Which of these grow on a plant?", image: null, marks: "2.00", options: ["A leaf that is green all through the year", "A flower", "A stone from the river bed", "A fruit"].map((text, id) => ({ id, text, image: null })), savedAnswer: { option_ids: [0, 1] } },
  { id: "q3", questionType: "true_false", body: "A boat floats on water.", image: null, marks: "1.00", options: null, savedAnswer: null },
  { id: "q4", questionType: "numeric", body: "How many legs do two cows have?", image: null, marks: "1.00", options: null, savedAnswer: null },
  { id: "q5", questionType: "long_answer", body: "Write three lines about your village.", image: null, marks: "3.00", options: null, savedAnswer: null },
] as unknown as QuizQuestion[];
const result = (score: string, marks: (boolean | null)[]): QuizResult =>
  ({
    scoreVisible: true,
    answersVisible: true,
    totalScore: score,
    maxScore: "8.00",
    answers: QUESTIONS.map((q, i) => ({ assignmentQuestionId: q.id, isCorrect: marks[i] ?? null, correctOptionIds: i === 0 ? [0] : undefined, correctAnswer: i === 3 ? { value: 8 } : undefined })),
  }) as unknown as QuizResult;

const say = (id: string, over: Partial<Comment>): Comment => ({ id, studentAssignmentId: "x", authorName: "Ms Roy", fromStaff: true, isMine: false, body: "", createdAt: at(17, 17, 40), ...over }) as Comment;
const COMMENTS = [
  say("a", { isMine: true, fromStaff: false, authorName: "Riya", body: "Do we need to show the working for each sum?", createdAt: at(17, 17, 22) }),
  say("b", { body: "Yes, two steps are enough." }),
  say("c", { studentAssignmentId: null, fromStaff: false, authorName: "Aarav Sharma", body: "Is sum 9 from the book or the sheet?", createdAt: at(16, 19, 5) }),
  say("d", { studentAssignmentId: null, body: "From the book.", createdAt: at(16, 19, 30) }),
];

function Preview({ shown, day }: { shown: string; day?: string }) {
  const space = useFamilyTabBarSpace();
  const [given, setGiven] = useState<Record<string, unknown>>({});
  const [board, setBoard] = useState<Board>("teacher");
  const [body, setBody] = useState("");
  const one = DETAILS[shown];
  if (one) {
    const editing = one.data.canSend && !one.finished && one.data.word !== "sent";
    const draft: Draft | null = editing
      ? {
          pages: (one.pages ?? []).map((status, i) => ({ key: `p${i}`, uri: page(i + 3), width: 300, height: 390, status, objectId: "x" })),
          text: one.text ?? "",
          typing: Boolean(one.text),
          onAdd: noop,
          onType: noop,
          onText: noop,
          onRemove: noop,
          onRetry: noop,
          onSend: noop,
          sending: false,
          problem: one.problem ?? null,
        }
      : null;
    return (
      <HomeworkDetailView
        data={one.data}
        now={NOW}
        ready={one.ready ?? false}
        finished={one.finished ?? false}
        next={{ title: "Lesson 6 quiz" }}
        draft={draft}
        busy={false}
        problem={null}
        onDone={noop}
        onUndo={noop}
        onReady={noop}
        onQuiz={noop}
        onChange={noop}
        onQuestions={noop}
        onNext={noop}
        onBack={noop}
      />
    );
  }
  if (shown === "quiz" || shown === "quiz-many" || shown === "quiz-type" || shown === "quiz-ask") {
    return (
      <QuizTakingView
        questions={QUESTIONS}
        answerOf={(q) => (q.id in given ? given[q.id] : q.savedAnswer)}
        onAnswer={(q, value) => setGiven((all) => ({ ...all, [q.id]: value }))}
        onLeave={noop}
        saveFailed={false}
        submitting={false}
        submitFailed={false}
        onSubmit={noop}
        onClose={noop}
        start={shown === "quiz" ? 0 : shown === "quiz-many" ? 1 : shown === "quiz-type" ? 3 : 4}
        ask={shown === "quiz-ask"}
      />
    );
  }
  if (shown.startsWith("quiz-")) {
    const low = shown === "quiz-low";
    return (
      <QuizResultView
        title="Lesson 6 quiz"
        subject="Bengali"
        questions={QUESTIONS}
        result={shown === "quiz-hidden" ? null : result(low ? "2.50" : "7.00", low ? [false, true, false, false, null] : [false, true, true, true, true])}
        onClose={noop}
      />
    );
  }
  if (shown === "questions") {
    return <QuestionsView title="Exercise 4.2" teacher="Ms Roy" comments={COMMENTS} board={board} onBoard={setBoard} now={NOW} body={body} onBody={setBody} onSend={noop} sending={false} failed={false} onBack={noop} />;
  }
  const list = LISTS[shown] ?? LISTS.list!;
  return (
    <View style={{ flex: 1 }}>
      <HomeworkListView
        items={list.items}
        now={NOW}
        onOpen={noop}
        closed={new Map([["2026-12-24", "Winter holidays"], ["2026-12-25", "Winter holidays"], ["2026-12-26", "Winter holidays"]])}
        label={null}
        bottomSpace={space}
        startDay={day ?? list.day}
      />
      <View style={{ position: "absolute", left: 16, right: 16, bottom: 24 }}>
        <FTabBarView
          activeKey="homework"
          onPress={noop}
          items={[
            { key: "home", label: "Home", icon: "home" },
            { key: "homework", label: "Homework", icon: "homework" },
            { key: "attendance", label: "Attendance", icon: "attendance" },
            { key: "exams", label: "Exams", icon: "exams" },
            { key: "fees", label: "Fees", icon: "fees" },
          ]}
        />
      </View>
    </View>
  );
}
