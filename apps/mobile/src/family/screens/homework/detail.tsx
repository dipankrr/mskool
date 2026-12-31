import { useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";

import { useConnection } from "../../../lib/connection";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { nextOpen, sendsNothing, withReady } from "../../lib/homework";
import type { PortalDetail } from "../../lib/homework";
import { useLocalTicks } from "../../lib/use-local-ticks";
import { FBox, FSkeleton, FSkyError, FSkyHero, FSkyScreen, FSkyWord } from "../../ui";
import { HomeworkDetailView } from "./detail-view";
import { useNow } from "../../lib/use-now";
import { Offline, PageHead } from "./shared";
import { pagesFrom, useSendPhotos } from "./use-send-photos";

export const backToHomework = () => (router.canGoBack() ? router.back() : router.replace("/family/homework"));

/**
 * One homework for the child. What the teacher wants back decides what the
 * page asks for: photos or a typed answer, a tick, a quiz, or work brought
 * to class.
 */
export function FamilyHomeworkDetail() {
  const { t } = useTranslation("homework");
  const { id } = useLocalSearchParams<{ id: string }>();
  const { child } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const input = { studentId, studentAssignmentId: id ?? "" };
  const detail = trpc.portalHomework.get.useQuery(input, { enabled: studentId.length > 0 && !!id });
  const utils = trpc.useUtils();
  // Opening it clears its "new" mark on the list.
  const viewed = trpc.portalHomework.markViewed.useMutation({ onSuccess: () => void utils.portalHomework.list.invalidate() });
  const seen = useRef<string | null>(null);
  const connected = useConnection() === "ok";
  const { data } = detail;

  useEffect(() => {
    const now = data ? `${data.studentAssignmentId} ${data.word}` : null;
    if (now && seen.current !== now) {
      seen.current = now;
      viewed.mutate(input);
    }
    // Once per homework, and again when its result arrives here (a quiz just handed in); `input` is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!data) {
    // The list already knows the title: show it while the rest loads.
    const cached = utils.portalHomework.list.getData({ studentId, filter: "all" })?.find((i) => i.studentAssignmentId === id);
    return (
      <FSkyScreen
        testID="family-homework-detail"
        hue="blue"
        top={
          <>
            <PageHead title={cached ? t(`kind.${cached.kind}`) : ""} onBack={backToHomework} />
            <FSkyHero compact>{cached ? <FSkyWord title>{cached.title}</FSkyWord> : detail.isError ? null : <FSkeleton onSky width="60%" height={36} />}</FSkyHero>
          </>
        }
      >
        {detail.isError ? (
          <FSkyError cause={detail.error} onRetry={() => void detail.refetch()} />
        ) : (
          <FBox>
            <FSkeleton onSky height={190} radius="xl" />
          </FBox>
        )}
      </FSkyScreen>
    );
  }
  return (
    <Loaded
      key={data.studentAssignmentId}
      data={data}
      input={input}
      stale={detail.isError || !connected}
      onRefresh={() => void detail.refetch()}
      refreshing={detail.isRefetching}
    />
  );
}

function Loaded({
  data,
  input,
  stale,
  onRefresh,
  refreshing,
}: {
  data: PortalDetail;
  input: { studentId: string; studentAssignmentId: string };
  stale: boolean;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const { t } = useTranslation("homework");
  const now = useNow();
  const utils = trpc.useUtils();
  const id = data.studentAssignmentId;
  const { ticks, toggle } = useLocalTicks(input.studentId);
  const ready = ticks.has(id) && sendsNothing(data);
  const photos = useSendPhotos(input);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const saved = (next: PortalDetail) => {
    utils.portalHomework.get.setData(input, next);
    void utils.portalHomework.list.invalidate();
  };
  const tick = trpc.portalHomework.tick.useMutation({
    onSuccess: (next, sent) => {
      saved(next);
      setFinished(sent.ticked);
    },
  });
  const send = trpc.portalHomework.send.useMutation({
    onSuccess: (next) => {
      saved(next);
      setChanging(false);
      setFinished(true);
      photos.setPages([]);
      setText("");
      setTyping(false);
    },
  });

  const editing = data.canSend && !finished && (data.word === "to_do" || data.word === "redo" || changing);
  const failedAt = photos.failed;
  const draftProblem = send.isError ? t("send.failed") : failedAt >= 0 ? t("send.failedPage", { n: failedAt + 1 }) : problem;

  const list = utils.portalHomework.list.getData({ studentId: input.studentId, filter: "all" }) ?? [];
  const next = nextOpen(withReady(list, ticks).filter((item) => !item.ready), id);

  return (
    <HomeworkDetailView
      data={data}
      now={now}
      ready={ready}
      finished={finished}
      next={next}
      busy={tick.isPending}
      problem={tick.isError ? t("detail.failedTick") : null}
      draft={
        editing
          ? {
              pages: photos.pages,
              text,
              typing,
              onAdd: (source) => {
                setProblem(null);
                void photos.add(source).then((key) => setProblem(key ? t(key) : null));
              },
              onType: () => setTyping(true),
              onText: setText,
              onRemove: photos.remove,
              onRetry: photos.retry,
              onSend: () => send.mutate({ ...input, bodyText: text.trim() || undefined, fileObjectIds: photos.objectIds }),
              sending: send.isPending,
              problem: draftProblem,
            }
          : null
      }
      onDone={() => tick.mutate({ ...input, ticked: true })}
      onUndo={() => tick.mutate({ ...input, ticked: false })}
      onReady={() => {
        toggle(id);
        setFinished(!ready);
      }}
      onQuiz={() => router.push({ pathname: "/family/homework/quiz", params: { id } })}
      onChange={() => {
        // Start from what was sent, so one page can be added or swapped.
        photos.setPages(pagesFrom(data.submission?.files ?? []));
        setText(data.submission?.bodyText ?? "");
        setTyping(Boolean(data.submission?.bodyText));
        setFinished(false);
        setChanging(true);
      }}
      onQuestions={() => router.push({ pathname: "/family/homework/questions", params: { id } })}
      onNext={() => (next ? router.replace({ pathname: "/family/homework/[id]", params: { id: next.studentAssignmentId } }) : backToHomework())}
      onBack={() => (changing ? setChanging(false) : backToHomework())}
      notice={stale ? <Offline /> : null}
      onRefresh={onRefresh}
      refreshing={refreshing}
    />
  );
}
