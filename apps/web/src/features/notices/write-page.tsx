"use client";

import { FileTextIcon, ImageIcon, MoonIcon, PaperclipIcon, XIcon } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { keepPreviousData } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { DeskDialog, NoAccess, PageHead, Seg, Switch, inputClass } from "@/features/academics/desk/ui";
import { errorMessage, isConflict, toFriendlyError } from "@/lib/errors";
import { useLeaveGuard } from "@/lib/leave-guard";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { AudienceField } from "./audience-field";
import { noticesCopy as t } from "./copy";
import { fmtWhen, useNoticeScope, whoParts, type Detail, type Options } from "./data";
import {
  BODY_MAX,
  FILES_MAX,
  NO_PICKS,
  TAGS,
  TITLE_MAX,
  audienceOf,
  firstGuess,
  istInstant,
  istParts,
  keepAllowed,
  onlySection,
  pickedLabels,
  quietNote,
  saveAct,
  timeProblem,
  type Who,
} from "./lib";
import { BackLink, Blank, Card, OpenFailed, PageSkeleton, ReachLines, Skeleton, TAG_ICON, btn } from "./ui";
import { useNoticeFiles } from "./use-files";

const f = t.form;

export function NewNoticePage() {
  const { can } = useNoticeScope();
  if (!can.write) return <Shut title={f.newTitle} text={t.noWrite} />;
  return <Opened notice={null} />;
}

export function EditNoticePage() {
  const { noticeId } = useParams<{ noticeId: string }>();
  const { scope, enabled, can } = useNoticeScope();
  const notice = trpc.notice.get.useQuery({ ...scope, noticeId }, { enabled });
  if (!can.read) return <NoAccess />;
  if (notice.isPending) return <PageSkeleton />;
  if (notice.isError && !notice.data) {
    return toFriendlyError(notice.error).retryable ? <Shell><OpenFailed title={errorMessage(notice.error)} onRetry={() => void notice.refetch()} /></Shell> : <Shell><Blank title={t.gone} sub={t.goneSub} /></Shell>;
  }
  const data = notice.data!;
  if (!data.may.edit || !can.write) return <Shut title={f.editTitle} text={t.noWrite} />;
  return <Opened notice={data} onStale={() => void notice.refetch()} />;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-[1140px]">
      <BackLink />
      <Card className="mt-3">{children}</Card>
    </div>
  );
}

function Shut({ title, text }: { title: string; text: string }) {
  return (
    <Shell>
      <Blank title={title} sub={text} />
    </Shell>
  );
}

function Opened({ notice, onStale }: { notice: Detail | null; onStale?: () => void }) {
  const { scope } = useNoticeScope();
  const options = trpc.notice.options.useQuery(scope);
  if (options.isPending) return <PageSkeleton />;
  if (!options.data) return <Shell><OpenFailed title={errorMessage(options.error)} onRetry={() => void options.refetch()} /></Shell>;
  return <Composer key={notice?.id ?? "new"} notice={notice} options={options.data} onStale={onStale} />;
}

function firstWho(notice: Detail | null, options: Options): Who {
  if (!notice) {
    const only = onlySection(options);
    // A set of one is picked already; anyone else chooses, so nothing goes to a whole school by accident.
    return { families: options.classes.length > 0 || options.mayWholeSchool, staff: false, whole: false, picks: only ?? NO_PICKS };
  }
  return { families: notice.audience.toFamilies, staff: notice.audience.toStaff, whole: notice.audience.wholeSchool, picks: notice.picked };
}

type Problems = Partial<Record<"title" | "body" | "who" | "time" | "files", string>>;

function Composer({ notice, options, onStale }: { notice: Detail | null; options: Options; onStale?: () => void }) {
  const { scope } = useNoticeScope();
  const router = useRouter();
  const utils = trpc.useUtils();
  const now = useNow();

  const [title, setTitle] = useState(notice?.title ?? "");
  const [body, setBody] = useState(notice?.body ?? "");
  const [tag, setTag] = useState(notice?.tag ?? "general");
  const [repliesOn, setRepliesOn] = useState(notice?.repliesOn ?? true);
  const [chosen, setChosen] = useState<Who>(() => firstWho(notice, options));
  const [when, setWhen] = useState(() => {
    const at = notice?.publishAt ? new Date(notice.publishAt) : null;
    const ahead = at !== null && at > new Date();
    return { later: ahead, ...(ahead ? istParts(at) : firstGuess(new Date())) };
  });
  const files = useNoticeFiles(notice);

  // Another branch, or a class closed meanwhile, can take a pick away.
  const who = useMemo<Who>(
    () => ({ families: chosen.families, staff: chosen.staff && options.mayStaff, whole: chosen.whole && options.mayWholeSchool, picks: keepAllowed(options.classes, chosen.picks) }),
    [chosen, options],
  );
  const locked = notice !== null && !notice.may.editAudience;
  const audience = useMemo(() => audienceOf(who), [who]);
  const publishAt = when.later ? istInstant(when.date, when.time) : null;
  const act = saveAct({ needsApproval: options.needsApproval, before: notice, hasTime: when.later });

  const form = JSON.stringify([title.trim(), body.trim(), tag, repliesOn, who, when, files.files.map((x) => x.key)]);
  const [first] = useState(form);
  const dirty = form !== first;
  const guard = useLeaveGuard(dirty);

  const [tried, setTried] = useState(false);
  const problems: Problems = {};
  if (!title.trim()) problems.title = f.missing.title;
  if (!body.trim()) problems.body = f.missing.body;
  if (!locked && !audience) problems.who = who.families ? f.missing.classes : f.missing.who;
  const wrongTime = !locked && when.later ? timeProblem(publishAt, now) : null;
  if (wrongTime) problems.time = { missing: f.missing.time, past: f.missing.past, far: f.missing.far }[wrongTime];
  if (files.files.some((x) => x.status === "failed")) problems.files = f.fileErr.blocked;
  const shown: Problems = tried ? problems : { time: problems.time };
  const uploading = files.files.some((x) => x.status === "uploading");

  const clientKey = useRef(crypto.randomUUID());
  /** A Send whose answer never came may still have gone through. */
  const unsure = useRef(false);
  const create = trpc.notice.create.useMutation();
  const update = trpc.notice.update.useMutation();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const busy = useRef(false);

  async function save() {
    if (busy.current || uploading) return;
    setTried(true);
    setFailure(null);
    const firstProblem = (["title", "body", "files", "who", "time"] as const).find((k) => problems[k]);
    if (firstProblem) {
      const at = document.getElementById(`notice-${firstProblem}`);
      at?.scrollIntoView({ block: "center", behavior: "smooth" });
      at?.focus({ preventScroll: true });
      return;
    }
    busy.current = true;
    setSaving(true);
    const words = {
      title: title.trim(),
      body: body.trim(),
      tag,
      repliesOn,
      files: files.files.flatMap((x) => (x.objectId ? [{ objectId: x.objectId, name: x.name }] : [])),
    };
    try {
      const saved = notice
        ? await update.mutateAsync({ ...scope, noticeId: notice.id, ...words, ...(locked ? {} : { audience: audience!, publishAt }) })
        : await create.mutateAsync({ ...scope, clientKey: clientKey.current, ...words, audience: audience!, publishAt });
      let older = false;
      if (unsure.current && !notice) {
        const kept = await utils.notice.get.fetch({ ...scope, noticeId: saved.id }).catch(() => null);
        older = kept !== null && (kept.title !== words.title || kept.body !== words.body || kept.tag !== words.tag || kept.files.length !== words.files.length);
      }
      if (older) toast.warning(f.earlier, { duration: 10_000 });
      else toast.success(act === "save" ? f.done.saved : f.done[saved.state]);
      await guard.release();
      router.replace(`/notices/${saved.id}`);
      void utils.notice.invalidate();
    } catch (e) {
      if (toFriendlyError(e).retryable) unsure.current = true;
      // It went out, or was decided on, while it was being changed: read it again, keep the words.
      if (isConflict(e)) onStale?.();
      setFailure(errorMessage(e));
      busy.current = false;
      setSaving(false);
    }
  }

  const [over, setOver] = useState(0);
  const holdsFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const drop = {
    onDragEnter: (e: DragEvent) => holdsFiles(e) && setOver((n) => n + 1),
    onDragLeave: (e: DragEvent) => holdsFiles(e) && setOver((n) => Math.max(0, n - 1)),
    onDragOver: (e: DragEvent) => holdsFiles(e) && e.preventDefault(),
    onDrop: (e: DragEvent) => {
      if (!holdsFiles(e)) return;
      e.preventDefault();
      setOver(0);
      files.add([...e.dataTransfer.files]);
    },
  };

  const quiet = locked ? null : when.later && publishAt ? quietNote(publishAt, now) : !when.later && act === "send" ? quietNote(null, now) : null;

  return (
    <div className="max-w-[1140px]" {...drop}>
      <BackLink />
      <PageHead title={notice ? f.editTitle : f.newTitle} />
      <div className="grid items-start gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          <Card className="grid gap-5 p-5">
            <Labelled label={f.title} id="notice-title" error={shown.title} left={TITLE_MAX - title.length} near={20}>
              <input
                id="notice-title"
                autoFocus={!notice}
                value={title}
                maxLength={TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={f.titlePh}
                aria-invalid={Boolean(shown.title)}
                className={cn(inputClass, "h-11 px-3.5 text-[16px] font-semibold placeholder:font-normal", shown.title && "border-danger focus:border-danger focus:ring-danger/15")}
              />
            </Labelled>
            <Labelled label={f.message} id="notice-body" error={shown.body} left={BODY_MAX - body.length} near={300}>
              <Textarea
                id="notice-body"
                value={body}
                maxLength={BODY_MAX}
                onChange={(e) => setBody(e.target.value)}
                placeholder={f.messagePh}
                aria-invalid={Boolean(shown.body)}
                className="max-h-[60svh] min-h-[180px] rounded-[10px] border-line-strong px-3.5 py-3 text-[15px] leading-relaxed md:text-[15px]"
              />
            </Labelled>
            <div className="grid gap-2">
              <span className="text-[13px] font-semibold">{f.topic}</span>
              <div role="radiogroup" aria-label={f.topic} className="flex flex-wrap gap-1.5">
                {TAGS.map((x) => {
                  const Icon = TAG_ICON[x];
                  const on = x === tag;
                  return (
                    <button
                      key={x}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setTag(x)}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25",
                        on && "bg-foreground text-white shadow-none hover:bg-foreground",
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden />
                      {t.tag[x]}
                    </button>
                  );
                })}
              </div>
            </div>
            <FilesField files={files} over={over > 0} error={(tried ? problems.files : undefined) ?? files.refused ?? undefined} />
          </Card>

          {!locked ? (
            <Card className="p-5">
              <h2 className="mb-3 text-[14.5px] font-semibold">{f.who}</h2>
              <AudienceField options={options} who={who} onChange={setChosen} />
              <Err id="notice-who" text={shown.who} className="mt-3" />
            </Card>
          ) : null}

          <Card className="divide-y">
            {!locked ? (
              <div className="p-5">
                <h2 className="mb-3 text-[14.5px] font-semibold">{f.when}</h2>
                <div className="flex flex-wrap items-center gap-3">
                  <Seg
                    label={f.when}
                    value={when.later ? "later" : "now"}
                    onChange={(v) => setWhen((w) => ({ ...w, later: v === "later" }))}
                    options={[
                      { value: "now", label: act === "approval" || notice?.state === "waiting" ? f.onApproval : f.now },
                      { value: "later", label: f.later },
                    ]}
                  />
                  {when.later ? (
                    <span className="flex items-center gap-2">
                      <input type="date" aria-label={f.date} value={when.date} min={istParts(now).date} onChange={(e) => setWhen((w) => ({ ...w, date: e.target.value }))} className={cn(inputClass, "w-[160px]")} />
                      <input type="time" aria-label={f.time} value={when.time} onChange={(e) => setWhen((w) => ({ ...w, time: e.target.value }))} className={cn(inputClass, "w-[130px]")} />
                    </span>
                  ) : null}
                </div>
                <Err id="notice-time" text={shown.time} className="mt-3" />
              </div>
            ) : null}
            <div className="flex items-center gap-4 p-5">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-semibold">{f.replies}</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">{f.repliesSub}</p>
              </div>
              <Switch on={repliesOn} onChange={setRepliesOn} label={f.replies} />
            </div>
          </Card>
        </div>

        <Card className="grid grid-cols-[minmax(0,1fr)] gap-4 p-5 min-[1180px]:sticky min-[1180px]:top-[76px]">
          <h2 className="text-[14.5px] font-semibold">{locked ? f.summarySent : f.summary}</h2>
          {locked ? (
            <p className="text-[13.5px] leading-relaxed text-muted-foreground">{f.sentLocked}</p>
          ) : (
            <>
              <Fact label={f.who}>
                {audience ? <p className="text-[14px] font-medium">{whoParts(audience, pickedLabels(options.classes, who.picks), 6).join(", ")}</p> : <p className="text-[13.5px] text-muted-foreground">{f.nobodyYet}</p>}
                {audience ? <Reach audience={audience} /> : null}
              </Fact>
              <Fact label={f.when}>
                <p className="text-[14px] font-medium">{when.later ? (publishAt ? fmtWhen(publishAt, now) : "") : act === "approval" || notice?.state === "waiting" ? f.onApproval : f.now}</p>
                {act === "approval" ? <p className="text-[13px] text-muted-foreground">{f.approvalNote}</p> : null}
              </Fact>
            </>
          )}
          <Fact label={f.onPhone}>
            <div className="mt-1 rounded-xl bg-sunk p-3 shadow-[inset_0_0_0_1px_var(--color-border)]">
              <p className={cn("truncate text-[13.5px] font-semibold", !title.trim() && "text-faint")}>{title.trim() || f.phoneTitle}</p>
              <p className={cn("mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-2", !body.trim() && "text-faint")}>{body.replace(/\s+/g, " ").trim() || f.phoneBody}</p>
            </div>
          </Fact>
          {quiet ? (
            <p className="flex gap-2 text-[13px] leading-snug text-muted-foreground">
              <MoonIcon className="mt-px size-4 shrink-0" aria-hidden />
              {quiet === "now" ? f.quietNow : f.quietLater}
            </p>
          ) : null}
          <div className="grid gap-2">
            <button type="button" className={cn(btn.pri, "h-10 w-full text-[14px]")} disabled={saving || uploading || (notice !== null && !dirty && act === "save")} onClick={() => void save()}>
              {saving || uploading ? <Spinner /> : null}
              {saving ? f.saving : uploading ? f.waitUpload : f.act[act]}
            </button>
            {failure ? (
              <p role="alert" className="text-[13px] leading-snug text-danger">
                {failure}
              </p>
            ) : null}
          </div>
        </Card>
      </div>

      {guard.asking ? <DeskDialog title={t.leave.title} body={t.leave.body} confirm={t.leave.go} dismiss={t.leave.stay} danger pending={false} onClose={guard.stay} onSubmit={() => void guard.leave()} /> : null}
    </div>
  );
}

/** The time, kept fresh enough for "that time has passed" and quiet hours. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Reach({ audience }: { audience: NonNullable<ReturnType<typeof audienceOf>> }) {
  const { scope } = useNoticeScope();
  // Ticking down a column of sections asks once, after the last one.
  const [asked, setAsked] = useState(audience);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(audience), 250);
    return () => clearTimeout(timer);
  }, [audience]);
  const reach = trpc.notice.reach.useQuery({ ...scope, audience: asked }, { placeholderData: keepPreviousData, staleTime: 60_000 });
  if (reach.data) {
    return (
      <div className={cn("transition-opacity", (reach.isPlaceholderData || asked !== audience) && "opacity-50")}>
        <ReachLines reach={reach.data} toFamilies={asked.toFamilies} toStaff={asked.toStaff} />
      </div>
    );
  }
  if (reach.isError) {
    return (
      <p className="text-[13px] text-muted-foreground">
        {f.reachFailed}{" "}
        <button type="button" className={btn.link} onClick={() => void reach.refetch()}>
          {t.retry}
        </button>
      </p>
    );
  }
  return <Skeleton className="mt-1 h-4 w-44" />;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function Err({ id, text, className }: { id?: string; text: string | undefined; className?: string }) {
  return (
    <p id={id} role={text ? "alert" : undefined} className={cn("text-[13px] text-danger", className, !text && "m-0 h-0")}>
      {text}
    </p>
  );
}

function Labelled({ label, id, error, left, near, children }: { label: string; id: string; error?: string; left: number; near: number; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-[13px] font-semibold">
          {label}
        </label>
        {left <= near ? <span className="text-xs text-muted-foreground tabular-nums">{f.left(left)}</span> : null}
      </div>
      {children}
      {error ? <Err text={error} /> : null}
    </div>
  );
}

function FilesField({ files, over, error }: { files: ReturnType<typeof useNoticeFiles>; over: boolean; error?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div id="notice-files" tabIndex={-1} className="grid gap-2 outline-none">
      <span className="text-[13px] font-semibold">{f.files}</span>
      {files.files.length ? (
        <ul className="grid gap-1.5">
          {files.files.map((x) => (
            <li key={x.key} className="flex items-center gap-3 rounded-[10px] px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--color-border)]">
              <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunk text-muted-foreground">
                {x.preview ? <img src={x.preview} alt="" className="size-full object-cover" /> : x.kind === "pdf" ? <FileTextIcon className="size-5" aria-hidden /> : <ImageIcon className="size-5" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{x.name}</span>
                {x.status === "uploading" ? <span className="block text-xs text-muted-foreground">{f.uploading}</span> : x.error ? <span className="block text-xs text-danger">{x.error}</span> : null}
              </span>
              {x.status === "uploading" ? <Spinner className="size-4 text-muted-foreground" /> : null}
              {x.canRetry && x.status === "failed" ? (
                <button type="button" className={btn.secSm} onClick={() => files.retry(x.key)}>
                  {t.retry}
                </button>
              ) : null}
              <button type="button" className={btn.iconSm} aria-label={f.remove(x.name)} title={f.remove(x.name)} onClick={() => files.remove(x.key)}>
                <XIcon />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {files.files.length < FILES_MAX ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={cn(
            "flex min-h-14 w-full items-center gap-3 rounded-[10px] border border-dashed border-[rgb(16_24_40/0.22)] px-4 py-2.5 text-left outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25",
            over && "border-primary bg-primary-tint hover:bg-primary-tint",
          )}
        >
          <PaperclipIcon className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
          {over ? (
            <span className="text-[13.5px] font-semibold text-primary-strong">{f.dropHere}</span>
          ) : (
            <span>
              <span className="block text-[13.5px] font-semibold">{f.addFiles}</span>
              <span className="block text-[12.5px] text-muted-foreground">{f.filesHint}</span>
            </span>
          )}
        </button>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          files.add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {error ? <Err text={error} /> : null}
    </div>
  );
}
