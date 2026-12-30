"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Dot, Face } from "@/features/academics/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { noticesCopy as t } from "./copy";
import { fmtWhen, useNoticeScope, type Detail, type Thread } from "./data";
import { Messages, ReplyBox } from "./reply-box";
import { Blank, OpenFailed, Skeleton, btn } from "./ui";

/**
 * Everyone who wrote back. The list keeps the order it opened in, so an
 * answered person doesn't jump away under the cursor.
 */
export function Replies({ notice, drafts, onDraft }: { notice: Detail; drafts: Readonly<Record<string, string>>; onDraft: (threadId: string, text: string) => void }) {
  const { scope } = useNoticeScope();
  const threads = trpc.notice.threads.useQuery({ ...scope, noticeId: notice.id }, { refetchInterval: 60_000 });
  const [openId, setOpenId] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);

  if (threads.data && threads.data.some((x) => !order.includes(x.id))) {
    setOrder([...order, ...threads.data.filter((x) => !order.includes(x.id)).map((x) => x.id)]);
  }
  if (threads.isPending) {
    return (
      <div className="grid gap-4 p-5" aria-busy>
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  }
  if (!threads.data) return <OpenFailed title={t.replies.failed} onRetry={() => void threads.refetch()} />;
  if (threads.data.length === 0) return <Blank title={t.replies.empty} sub={t.replies.emptySub} />;

  const list = [...threads.data].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const open = list.find((x) => x.id === openId) ?? list[0]!;
  return (
    <div className="grid min-h-[420px] md:grid-cols-[minmax(200px,300px)_minmax(0,1fr)]">
      <ul className="max-h-[70svh] overflow-y-auto border-b md:border-r md:border-b-0">
        {list.map((x) => (
          <li key={x.id} className="border-b last:border-b-0">
            <button
              type="button"
              aria-current={x.id === open.id}
              onClick={() => setOpenId(x.id)}
              className={cn("flex w-full items-start gap-3 px-4 py-3 text-left outline-none hover:bg-sunk focus-visible:bg-sunk", x.id === open.id && "bg-neutral-tint hover:bg-neutral-tint")}
            >
              <Face name={x.name} seed={x.id} size={32} className="mt-0.5" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <b className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{x.name}</b>
                  {x.needsAnswer ? <Dot title={t.replies.waiting} /> : null}
                </span>
                <span className="block truncate text-[13px] text-muted-foreground">{x.lastBody}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Conversation key={open.id} thread={open} notice={notice} draft={drafts[open.id] ?? ""} onDraft={(text) => onDraft(open.id, text)} />
    </div>
  );
}

function Conversation({ thread, notice, draft, onDraft }: { thread: Thread; notice: Detail; draft: string; onDraft: (text: string) => void }) {
  const { scope } = useNoticeScope();
  const utils = trpc.useUtils();
  const fresh = () => Promise.all([utils.notice.threads.invalidate(), utils.notice.counts.invalidate(), utils.notice.list.invalidate(), utils.notice.get.invalidate()]);
  const answer = trpc.notice.answer.useMutation();
  const mark = trpc.notice.markAnswered.useMutation({
    onSuccess: () => fresh(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const own = thread.messages.some((m) => m.mine && !m.fromSchool);
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-baseline gap-2 border-b px-5 py-3.5">
        <b className="truncate text-[14.5px] font-semibold">{thread.name}</b>
        <span className="shrink-0 text-[13px] text-muted-foreground">{thread.detail ?? t.replies.staff}</span>
        <span className="sr-only">{fmtWhen(thread.lastAt)}</span>
      </div>
      <div className="max-h-[52svh] flex-1 overflow-y-auto p-5">
        <Messages messages={thread.messages} side="school" />
      </div>
      <div className="border-t p-5">
        {own ? (
          <p className="text-[13.5px] text-muted-foreground">{t.replies.own}</p>
        ) : notice.state === "taken_back" ? (
          <p className="text-[13.5px] text-muted-foreground">{t.replies.takenBack}</p>
        ) : (
          <ReplyBox
            value={draft}
            onChange={onDraft}
            placeholder={t.replies.answerPh(thread.name)}
            sendLabel={t.replies.send}
            onSend={async (input) => {
              await answer.mutateAsync({ ...scope, threadId: thread.id, ...input });
              toast.success(t.replies.sent);
              await fresh();
            }}
            aside={
              thread.needsAnswer ? (
                <button type="button" className={btn.ghost} disabled={mark.isPending} onClick={() => mark.mutate({ ...scope, threadId: thread.id })}>
                  {t.replies.noNeed}
                </button>
              ) : null
            }
          />
        )}
      </div>
    </div>
  );
}
