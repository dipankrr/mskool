"use client";

import { CheckIcon, PencilIcon, Undo2Icon } from "lucide-react";
import Link from "@/components/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { WhatsAppIcon } from "@/components/whatsapp";
import { DeskDialog, NoAccess, PageHead } from "@/features/academics/desk/ui";
import { CardHead, Tabs } from "@/features/fees/desk/ui";
import { errorMessage, isConflict, toFriendlyError } from "@/lib/errors";
import { useLeaveGuard } from "@/lib/leave-guard";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { noticesCopy as t } from "./copy";
import { fmtWhen, useNoticeScope, whoParts, type Detail } from "./data";
import { shareLink, shareText } from "./lib";
import { Replies } from "./replies";
import { Messages, ReplyBox } from "./reply-box";
import { BackLink, Blank, Card, Files, OpenFailed, PageSkeleton, ReachLines, StateTag, TAG_ICON, Tag, btn } from "./ui";

const d = t.detail;

export function NoticePage() {
  const { noticeId } = useParams<{ noticeId: string }>();
  const { scope, enabled, can } = useNoticeScope();
  const notice = trpc.notice.get.useQuery({ ...scope, noticeId }, { enabled });
  if (!can.read) return <NoAccess />;
  if (notice.isPending) return <PageSkeleton />;
  if (!notice.data) {
    return (
      <div className="max-w-[1140px]">
        <BackLink />
        <Card className="mt-3">
          {toFriendlyError(notice.error).retryable ? <OpenFailed title={errorMessage(notice.error)} onRetry={() => void notice.refetch()} /> : <Blank title={t.gone} sub={t.goneSub} />}
        </Card>
      </div>
    );
  }
  return <Opened key={notice.data.id} notice={notice.data} />;
}

function Opened({ notice: n }: { notice: Detail }) {
  const { can } = useNoticeScope();
  const router = useRouter();
  const params = useSearchParams();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [mine, setMine] = useState("");
  const guard = useLeaveGuard(Boolean(mine.trim()) || Object.values(drafts).some((x) => x.trim()));

  // Off with nothing written back: there is no conversation to open.
  const total = n.replies?.total ?? 0;
  const hasReplies = n.may.answer && (total > 0 || (n.repliesOn && n.state === "sent"));
  const tab = hasReplies && params.get("tab") === "replies" ? "replies" : "notice";
  const TagIcon = TAG_ICON[n.tag];
  const sent = n.state === "sent" || n.state === "taken_back";

  return (
    <div className="max-w-[1140px]">
      <BackLink />
      <PageHead
        title={<span className="break-words">{n.title}</span>}
        sub={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="tabular-nums">{n.state === "scheduled" ? n.authorName : `${n.authorName} · ${fmtWhen(sent && n.publishAt ? n.publishAt : n.createdAt)}`}</span>
            {n.edited ? <span className="-ml-1">· {d.edited}</span> : null}
            {n.state === "scheduled" ? <Tag tone="neu">{d.goesOut(fmtWhen(n.publishAt!))}</Tag> : <StateTag state={n.state} />}
          </span>
        }
        right={<Actions notice={n} mayWrite={can.write} />}
      />

      <Returned notice={n} mayWrite={can.write} />
      <div className="grid items-start gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid min-w-0 gap-4">
          <Card className="overflow-hidden">
            {hasReplies ? (
              <Tabs
                value={tab}
                onChange={(v) => router.replace(v === "replies" ? `/notices/${n.id}?tab=replies` : `/notices/${n.id}`, { scroll: false })}
                tabs={[
                  { value: "notice", label: d.tabs.notice },
                  { value: "replies", label: d.tabs.replies, count: total },
                ]}
              />
            ) : null}
            {tab === "replies" ? (
              <Replies notice={n} drafts={drafts} onDraft={(id, text) => setDrafts((now) => ({ ...now, [id]: text }))} />
            ) : (
              <article className="grid gap-5 p-6">
                <p className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
                  <TagIcon className="size-4" strokeWidth={1.8} aria-hidden />
                  {t.tag[n.tag]}
                </p>
                <p className="max-w-[68ch] text-[15.5px] leading-[1.7] break-words whitespace-pre-wrap">{n.body}</p>
                {n.files.length ? <Files files={n.files} /> : null}
              </article>
            )}
          </Card>
          {tab === "notice" && (n.may.reply || n.myMessages.length > 0) ? <MyReply notice={n} value={mine} onChange={setMine} /> : null}
        </div>

        <Card className="grid gap-4 p-5">
          <div className="grid gap-1.5">
            <h2 className="text-[13px] text-muted-foreground">{sent ? d.whoGot : d.whoGets}</h2>
            <p className="text-[14.5px] leading-snug font-semibold">{whoParts(n.audience, n.audience.labels, 99).join(", ")}</p>
            <ReachLines reach={n.reach} toFamilies={n.audience.toFamilies} toStaff={n.audience.toStaff} />
          </div>
          {n.state === "waiting" ? <p className="text-[13.5px] text-muted-foreground">{n.publishAt && new Date(n.publishAt) > new Date() ? d.goesOut(fmtWhen(n.publishAt)) : d.asSoon}</p> : null}
          {n.decidedByName && (n.state === "sent" || n.state === "scheduled") ? <p className="text-[13.5px] text-muted-foreground">{d.approvedBy(n.decidedByName)}</p> : null}
          {!n.repliesOn ? <p className="text-[13.5px] text-muted-foreground">{d.repliesOff}</p> : null}
        </Card>
      </div>
      {guard.asking ? <DeskDialog title={t.leave.title} body={t.leave.body} confirm={t.leave.go} dismiss={t.leave.stay} danger pending={false} onClose={guard.stay} onSubmit={() => void guard.leave()} /> : null}
    </div>
  );
}

function Returned({ notice: n, mayWrite }: { notice: Detail; mayWrite: boolean }) {
  if (n.state !== "returned" || !n.returnNote) return null;
  return (
    <Card className="mb-4 flex items-start gap-4 p-5">
      <Undo2Icon className="mt-0.5 size-[18px] shrink-0 text-danger" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold">{n.decidedByName ? d.returnedBy(n.decidedByName) : d.returned}</p>
        <p className="mt-1 max-w-[68ch] text-[14.5px] leading-relaxed break-words whitespace-pre-wrap">{n.returnNote}</p>
      </div>
      {n.may.edit && n.mine && mayWrite ? (
        <Link href={`/notices/${n.id}/edit`} className={btn.pri}>
          {d.fixIt}
        </Link>
      ) : null}
    </Card>
  );
}

function Actions({ notice: n, mayWrite }: { notice: Detail; mayWrite: boolean }) {
  const { scope } = useNoticeScope();
  const utils = trpc.useUtils();
  const [open, setOpen] = useState<"back" | "take" | null>(null);
  const [note, setNote] = useState("");
  const done = async (said: string) => {
    toast.success(said);
    setOpen(null);
    await utils.notice.invalidate();
  };
  const failed = (e: unknown) => {
    toast.error(errorMessage(e));
    // Someone else got there first: show what they did.
    if (isConflict(e)) {
      setOpen(null);
      void utils.notice.invalidate();
    }
  };
  const approve = trpc.notice.approve.useMutation({ onSuccess: () => done(d.approved), onError: failed });
  const sendBack = trpc.notice.sendBack.useMutation({ onSuccess: () => done(d.sentBack), onError: failed });
  const takeBack = trpc.notice.takeBack.useMutation({ onSuccess: () => done(d.takenBack), onError: failed });
  const later = n.publishAt !== null && new Date(n.publishAt) > new Date();
  const fixingIsOffered = n.state === "returned" && n.mine;

  const share = () => {
    const text = shareText(n.title, n.body);
    const { href, cut } = shareLink(text);
    window.open(href, "_blank", "noopener,noreferrer");
    if (cut) void navigator.clipboard.writeText(text).then(() => toast.info(d.shareCut, { duration: 10_000 }));
  };

  return (
    <>
      {n.state === "sent" ? (
        <button type="button" className={cn(btn.sec, "[&_svg]:text-[#128C4A]")} onClick={share}>
          <WhatsAppIcon />
          {d.share}
        </button>
      ) : null}
      {n.may.takeBack && mayWrite ? (
        <button type="button" className={btn.ghost} onClick={() => setOpen("take")}>
          {d.takeBack}
        </button>
      ) : null}
      {n.may.edit && mayWrite && !fixingIsOffered ? (
        <Link href={`/notices/${n.id}/edit`} className={btn.sec}>
          <PencilIcon />
          {d.edit}
        </Link>
      ) : null}
      {n.may.approve ? (
        <>
          <button type="button" className={btn.sec} onClick={() => setOpen("back")}>
            {d.sendBack}
          </button>
          <button type="button" className={btn.pri} disabled={approve.isPending} onClick={() => approve.mutate({ ...scope, noticeId: n.id })}>
            {approve.isPending ? <Spinner /> : <CheckIcon />}
            {later ? d.approveLater : d.approve}
          </button>
        </>
      ) : null}

      {open === "take" ? (
        <DeskDialog
          title={d.takeBackTitle}
          body={n.state === "sent" ? d.takeBackSent : d.takeBackBefore}
          confirm={d.takeBack}
          dismiss={d.keep}
          danger
          pending={takeBack.isPending}
          onClose={() => setOpen(null)}
          onSubmit={() => takeBack.mutate({ ...scope, noticeId: n.id })}
        />
      ) : null}
      {open === "back" ? (
        <DeskDialog
          title={d.sendBackTitle}
          body={d.sendBackBody(n.authorName)}
          confirm={d.sendBack}
          pending={sendBack.isPending}
          disabled={!note.trim()}
          onClose={() => setOpen(null)}
          onSubmit={() => sendBack.mutate({ ...scope, noticeId: n.id, note: note.trim() })}
        >
          <label className="grid gap-1.5">
            <span className="text-[13px] font-semibold">{d.note}</span>
            <Textarea autoFocus value={note} maxLength={500} placeholder={d.notePh} onChange={(e) => setNote(e.target.value)} className="min-h-[96px]" />
          </label>
        </DeskDialog>
      ) : null}
    </>
  );
}

/** For staff who got the notice: their own conversation with its writer. */
function MyReply({ notice: n, value, onChange }: { notice: Detail; value: string; onChange: (v: string) => void }) {
  const { scope } = useNoticeScope();
  const utils = trpc.useUtils();
  const reply = trpc.notice.reply.useMutation();
  return (
    <Card>
      <CardHead title={d.yourReply} meta={n.may.reply ? d.yourReplySub : undefined} />
      <div className="grid gap-4 p-[18px]">
        {n.myMessages.length ? <Messages messages={n.myMessages} side="other" /> : null}
        {n.may.reply ? (
          <ReplyBox
            value={value}
            onChange={onChange}
            placeholder={d.replyPh}
            sendLabel={d.sendReply}
            onSend={async (input) => {
              await reply.mutateAsync({ ...scope, noticeId: n.id, ...input });
              toast.success(d.replySent);
              await Promise.all([utils.notice.get.invalidate(), utils.notice.threads.invalidate()]);
            }}
          />
        ) : null}
      </div>
    </Card>
  );
}
