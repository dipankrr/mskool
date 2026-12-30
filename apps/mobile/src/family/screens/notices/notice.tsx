import { useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import type { Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useUnsavedChanges } from "../../../hooks/use-unsaved-changes";
import { toFriendlyError } from "../../../lib/errors";
import { newId } from "../../../lib/new-id";
import { trpc } from "../../../lib/trpc";
import { useNoticeVisits } from "../../lib/notice-visits";
import type { NoticePage, NoticeRow } from "../../lib/notices";
import { useNow } from "../../lib/use-now";
import { backTo, NOTICES_KEY } from "./index";
import { NoticeView } from "./notice-view";
import { useChildNotice } from "./use-child-notice";

/** One notice. Opened from the board (`lift`), from the inbox, or by a tapped notification with the app closed. */
export function FamilyNotice() {
  const { id = "", lift } = useLocalSearchParams<{ id: string; lift?: string }>();
  // A second notification opens over the first: a new notice, a new page.
  return <OneNotice key={id} id={id} lifted={lift === "1"} />;
}

function OneNotice({ id, lifted }: { id: string; lifted: boolean }) {
  const { t } = useTranslation("notices");
  const navigation = useNavigation();
  const now = useNow();
  const utils = trpc.useUtils();
  const client = useQueryClient();
  const { studentId, child, several, notice, gone, failed, stale, refreshing, refetch } = useChildNotice(id);
  const { visits, markOpened } = useNoticeVisits(studentId);
  const [pulled, setPulled] = useState(false);

  // It arrived without a slide, over its own paper; it goes back with a fade.
  useEffect(() => {
    if (lifted) navigation.setOptions({ animation: "fade" });
  }, [lifted, navigation]);

  const opened = notice !== null && visits !== null;
  useEffect(() => {
    if (opened) markOpened(id);
  }, [opened, id, markOpened]);

  // Taken back since the lists were read.
  useEffect(() => {
    if (!gone) return;
    void client.invalidateQueries({ queryKey: NOTICES_KEY });
    void utils.portalNotice.list.invalidate();
  }, [gone, client, utils]);

  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  // The same id for the same reply, however often Send is pressed, so a lost answer never sends it twice.
  const key = useRef(newId());
  const reply = trpc.portalNotice.reply.useMutation({
    onSuccess: (messages, asked) => {
      key.current = newId();
      utils.portalNotice.get.setData({ studentId: asked.studentId, noticeId: asked.noticeId }, (old) => (old ? { ...old, messages, answered: false } : old));
      void client.invalidateQueries({ queryKey: NOTICES_KEY });
      // An earlier try had got through and the words were changed since: they are still to send.
      if (messages.some((m) => m.mine && m.body === asked.body)) setBody("");
      setSent(true);
    },
    onError: (error) => {
      // Refused, not lost: the replies were closed or the notice taken back.
      if (toFriendlyError(error).kind !== "network") refetch();
    },
  });
  const friendly = reply.error ? toFriendlyError(reply.error) : null;
  const problem = !friendly ? null : friendly.kind === "conflict" || friendly.kind === "invalid" ? friendly.message : t("sendFailed");

  const words = body.trim();
  useUnsavedChanges(words.length > 0 && notice?.mayReply === true, {
    title: t("leave.title"),
    body: t("leave.body"),
    keepEditing: t("leave.stay"),
    discard: t("leave.go"),
  });

  // The list already has its title and its first line: they show while the rest loads.
  const row = notice ?? listed(client.getQueriesData<InfiniteData<NoticePage>>({ queryKey: [...NOTICES_KEY, studentId] }), id);

  return (
    <NoticeView
      notice={notice}
      row={gone ? null : row}
      now={now}
      who={child && several ? { name: child.name, firstName: child.firstName, photo: child.photo?.thumbUrl ?? child.photo?.url ?? null } : null}
      gone={gone}
      failed={failed ? { cause: failed } : null}
      stale={stale}
      onRetry={refetch}
      onRefresh={() => {
        setPulled(true);
        refetch();
      }}
      refreshing={pulled && refreshing}
      reply={{
        body,
        onBody: (next) => {
          setBody(next);
          if (reply.isError) reply.reset();
        },
        onSend: () => {
          if (words && !reply.isPending) reply.mutate({ studentId, noticeId: id, clientKey: key.current, body: words });
        },
        sending: reply.isPending,
        problem,
      }}
      sent={sent}
      onAll={() => router.replace("/family/notices" as Href)}
      onBack={() => backTo("/family/notices")}
    />
  );
}

function listed(lists: [unknown, InfiniteData<NoticePage> | undefined][], id: string): NoticeRow | null {
  for (const [, data] of lists) {
    const row = data?.pages.flatMap((p) => p.rows).find((r) => r.id === id);
    if (row) return row;
  }
  return null;
}
