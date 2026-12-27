import { useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";

import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { FBox, FSkeleton, FSkyError } from "../../ui";
import { backToHomework } from "./detail";
import { useNow } from "../../lib/use-now";
import { firstBoard, QuestionsView } from "./questions-view";
import type { Board } from "./questions-view";

/** Questions on one homework: a thread with just the teacher, and the class board. */
export function FamilyHomeworkQuestions() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { child } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const input = { studentId, studentAssignmentId: id ?? "" };
  const enabled = studentId.length > 0 && !!id;
  const utils = trpc.useUtils();
  const now = useNow();
  const [picked, setPicked] = useState<Board | null>(null);
  const [body, setBody] = useState("");
  // Opened from a notification, the homework's own page was never read.
  const detail = trpc.portalHomework.get.useQuery(input, { enabled });
  const list = trpc.portalHomework.comments.list.useQuery(input, { enabled });
  // Reading the board marks the teacher's messages read on the list and the homework page.
  const read = list.dataUpdatedAt;
  useEffect(() => {
    if (read > 0) {
      void utils.portalHomework.list.invalidate();
      void utils.portalHomework.get.invalidate(input);
    }
    // Once per fresh read; `input` is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read]);
  const post = trpc.portalHomework.comments.post.useMutation({
    onSuccess: (rows) => {
      setBody("");
      utils.portalHomework.comments.list.setData(input, rows);
    },
  });
  const board = picked ?? firstBoard(list.data ?? []);

  return (
    <QuestionsView
      title={detail.data?.title ?? ""}
      teacher={detail.data?.teacherName ?? ""}
      comments={list.data ?? []}
      board={board}
      onBoard={setPicked}
      slot={
        list.data ? undefined : list.isError ? (
          <FSkyError cause={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <FBox>
            <FSkeleton onSky height={150} radius="xl" />
          </FBox>
        )
      }
      now={now}
      body={body}
      onBody={setBody}
      onSend={() => {
        // Stay on this board: the reply must not move it.
        setPicked(board);
        post.mutate({ ...input, toClass: board === "class", body: body.trim() });
      }}
      sending={post.isPending}
      failed={post.isError}
      onBack={backToHomework}
      onRefresh={() => void list.refetch()}
      refreshing={list.isRefetching}
    />
  );
}
