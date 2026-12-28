import { useEffect, useRef, useState } from "react";
import { useLocalSearchParams } from "expo-router";

import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import type { QuizQuestion } from "../../lib/quiz";
import { FBox, FSkeleton, FSkyError, FSkyHero, FSkyScreen } from "../../ui";
import { backToHomework } from "./detail";
import { QuizResultView, QuizTakingView } from "./quiz-view";
import { PageHead } from "./shared";

/**
 * The quiz, one try. Opening it starts (or resumes) the attempt. After
 * handing in, the score and every answer.
 */
export function FamilyHomeworkQuiz() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { child } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const ref = { studentId, studentAssignmentId: id ?? "" };
  const utils = trpc.useUtils();
  const detail = trpc.portalHomework.get.useQuery(ref, { enabled: studentId.length > 0 && !!id });
  const start = trpc.portalHomework.attempts.start.useMutation();
  const [handedIn, setHandedIn] = useState(false);
  const quiz = detail.data?.quiz ?? null;
  const title = detail.data?.title ?? "";
  const finished = handedIn || quiz?.attemptStatus === "submitted" || quiz?.attemptStatus === "graded";
  const attemptId = quiz?.attemptId ?? start.data?.attemptId ?? null;
  const asked = useRef(false);

  useEffect(() => {
    if (detail.data && !finished && !asked.current) {
      asked.current = true;
      start.mutate({ studentAssignmentId: detail.data.studentAssignmentId });
    }
    // Start once when the homework has loaded; `start` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.data, finished]);

  // Read afresh on every opening: a copy from before the last answers (left with
  // the phone's back button, say) would show them as never given.
  const attempt = trpc.portalHomework.attempts.get.useQuery({ attemptId: attemptId ?? "" }, { enabled: !!attemptId, staleTime: 0, refetchOnMount: "always" });
  const result = trpc.portalHomework.attempts.result.useQuery({ attemptId: attemptId ?? "" }, { enabled: !!attemptId && finished });

  const failed = (detail.isError && !detail.data) || start.isError || (attempt.isError && !attempt.data) || (finished && result.isError && !result.data);
  if (failed || !attempt.data || !attempt.isFetchedAfterMount || (finished && result.isPending)) {
    return (
      <FSkyScreen
        testID="family-homework-quiz-loading"
        hue="blue"
        top={
          <>
            <PageHead title={title} icon="close" onBack={backToHomework} />
            <FSkyHero compact>{null}</FSkyHero>
          </>
        }
      >
        {failed ? (
          <FSkyError
            cause={detail.error ?? start.error ?? attempt.error ?? result.error}
            onRetry={() => {
              asked.current = false;
              start.reset();
              void detail.refetch();
              if (attemptId) void attempt.refetch();
              if (attemptId && finished) void result.refetch();
              if (detail.data && !finished) {
                asked.current = true;
                start.mutate({ studentAssignmentId: detail.data.studentAssignmentId });
              }
            }}
          />
        ) : (
          <FBox>
            <FSkeleton onSky height={300} radius="xl" />
          </FBox>
        )}
      </FSkyScreen>
    );
  }

  const questions = attempt.data.questions as QuizQuestion[];
  if (finished) {
    return <QuizResultView title={title} subject={detail.data?.subjectName ?? ""} questions={questions} result={result.data ?? null} onClose={backToHomework} />;
  }
  return (
    <Taking
      attemptId={attemptId ?? ""}
      questions={questions}
      onHandedIn={async () => {
        // The results read the saved answers back; the cached copy is from before answering.
        await utils.portalHomework.attempts.get.invalidate();
        setHandedIn(true);
        void utils.portalHomework.get.invalidate(ref);
        void utils.portalHomework.list.invalidate();
      }}
    />
  );
}

function Taking({ attemptId, questions, onHandedIn }: { attemptId: string; questions: QuizQuestion[]; onHandedIn: () => Promise<void> }) {
  const utils = trpc.useUtils();
  const saveAnswer = trpc.portalHomework.attempts.saveAnswer.useMutation();
  const submit = trpc.portalHomework.attempts.submit.useMutation();
  const [given, setGiven] = useState<Record<string, unknown>>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [handing, setHanding] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  /** Answers the server has not confirmed yet; handing in sends these first. */
  const unsaved = useRef(new Map<string, unknown>());
  /** Saves run one after another, so an older answer never lands on a newer one. */
  const line = useRef<Promise<void>>(Promise.resolve());

  const save = (questionId: string): Promise<void> => {
    line.current = line.current.then(async () => {
      if (!unsaved.current.has(questionId)) return;
      const answer = unsaved.current.get(questionId);
      try {
        await saveAnswer.mutateAsync({ attemptId, assignmentQuestionId: questionId, answer });
        if (unsaved.current.get(questionId) === answer) unsaved.current.delete(questionId);
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
    });
    return line.current;
  };

  const handIn = async () => {
    setHanding(true);
    setSubmitFailed(false);
    try {
      for (const id of [...unsaved.current.keys()]) void save(id);
      await line.current;
      if (unsaved.current.size > 0) throw new Error("unsaved answers");
      await submit.mutateAsync({ attemptId });
      await onHandedIn();
    } catch {
      setSubmitFailed(true);
      setHanding(false);
    }
  };

  return (
    <QuizTakingView
      questions={questions}
      answerOf={(q) => (q.id in given ? given[q.id] : q.savedAnswer)}
      onAnswer={(q, value, keep) => {
        setGiven((all) => ({ ...all, [q.id]: value }));
        unsaved.current.set(q.id, value);
        if (keep) void save(q.id);
      }}
      onLeave={(q) => void save(q.id)}
      saveFailed={saveFailed}
      submitting={handing}
      submitFailed={submitFailed}
      onSubmit={() => void handIn()}
      onClose={() => {
        // Coming back must show what was just answered.
        void line.current.then(() => utils.portalHomework.attempts.get.invalidate({ attemptId }));
        void utils.portalHomework.get.invalidate();
        backToHomework();
      }}
    />
  );
}
