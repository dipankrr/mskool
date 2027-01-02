"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import {
  PARENT_LANGUAGES,
  PARENT_MESSAGE_KINDS,
  PARENT_MESSAGE_MAX,
  fillParentTemplate,
  parentMessageDef,
  parentSample,
  parentTemplate,
  parentTemplateProblem,
  type ParentLanguage,
  type ParentMessageKind,
  type ParentMessageSettings,
} from "@repo/contracts/parent-messages";
import { ChevronRightIcon, CopyIcon, InfoIcon, RotateCcwIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Card, DeskDialog, Field, NoAccess, PageHead, Skeleton, Tag, btn, inputClass } from "@/features/academics/desk/ui";
import { Seg } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { locale } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { settingsCopy } from "./copy";

const c = settingsCopy.whatsapp;
/** The words this page shares with the notification editor. */
const n = settingsCopy.notifications;

const isOwn = (s: ParentMessageSettings, kind: ParentMessageKind) => s.own.some((o) => o.kind === kind && o.language === s.language);

/**
 * WHATSAPP MESSAGES (ADR-102): the language this branch writes to parents in,
 * and what each message says. The list shows the messages in that language;
 * the other language's own words are kept for when the branch switches back.
 */
export function WhatsappMessagesPage() {
  const { organizationId, schoolId, schools, has } = useActiveContext();
  const allowed = has("school_settings:update");
  const args = { organizationId, schoolId: schoolId ?? "" };
  const utils = trpc.useUtils();
  const enabled = Boolean(schoolId) && allowed;
  const q = trpc.parentMessage.get.useQuery(args, { enabled });
  const sources = trpc.parentMessage.copySources.useQuery(args, { enabled });
  const setLanguage = trpc.parentMessage.setLanguage.useMutation();
  const [open, setOpen] = useState<ParentMessageKind | null>(null);
  const [copying, setCopying] = useState(false);

  if (!allowed) return <NoAccess />;
  const branch = schools.find((s) => s.id === schoolId)?.name ?? "";
  const refresh = () => utils.parentMessage.get.invalidate(args);

  const pickLanguage = async (language: ParentLanguage) => {
    if (!schoolId || language === q.data?.language) return;
    try {
      await setLanguage.mutateAsync({ ...args, language });
      await refresh();
      toast.success(c.languageSaved(c.languages[language]));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={c.sub(branchTitle(schools, schoolId))}
        right={
          sources.data?.length ? (
            <button type="button" className={btn.sec} onClick={() => setCopying(true)}>
              <CopyIcon />
              {n.copy}
            </button>
          ) : null
        }
      />
      <div className="grid max-w-[980px] gap-4">
        {q.isError ? (
          <Card className="px-6 py-10 text-center text-muted-foreground">{errorMessage(q.error)}</Card>
        ) : !q.data ? (
          <>
            <Skeleton className="h-24 w-full rounded-[14px]" />
            <Skeleton className="h-96 w-full rounded-[14px]" />
          </>
        ) : (
          <>
            <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-5">
              <div className="min-w-0 flex-1 basis-[320px]">
                <b className="block text-[14px] font-semibold">{c.language}</b>
                <span className="text-[13px] text-muted-foreground">{c.languageHint}</span>
              </div>
              <Seg<ParentLanguage>
                label={c.language}
                value={q.data.language}
                onChange={(v) => void pickLanguage(v)}
                options={PARENT_LANGUAGES.map((l) => ({ value: l, label: c.languages[l] }))}
              />
            </Card>
            <Card className="overflow-hidden">
              <ul>
                {PARENT_MESSAGE_KINDS.map((kind) => (
                  <li key={kind} className="border-b last:border-b-0">
                    <button type="button" onClick={() => setOpen(kind)} title={n.edit} className="flex w-full items-center gap-4 px-6 py-3 text-left hover:bg-sunk/60">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="text-[14px] font-semibold">{parentMessageDef(kind).name[locale]}</b>
                          {isOwn(q.data, kind) ? <Tag tone="pos">{c.custom}</Tag> : null}
                        </div>
                        <span className="mt-0.5 block text-[13px] text-muted-foreground">{parentMessageDef(kind).about[locale]}</span>
                      </div>
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            <p className="flex items-start gap-2 text-[12.5px] text-muted-foreground">
              <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
              {c.note}
            </p>
          </>
        )}
      </div>

      <Sheet open={open !== null} onOpenChange={(o) => (o ? undefined : setOpen(null))}>
        <SheetContent className="w-full overflow-y-auto data-[side=right]:sm:max-w-[600px]">
          {open && q.data ? <Editor key={open} kind={open} settings={q.data} branch={branch} onSaved={refresh} onClose={() => setOpen(null)} /> : null}
        </SheetContent>
      </Sheet>
      {copying && sources.data ? <CopyDialog sources={sources.data} onClose={() => setCopying(false)} onDone={refresh} /> : null}
    </div>
  );
}

function Editor({
  kind,
  settings,
  branch,
  onSaved,
  onClose,
}: {
  kind: ParentMessageKind;
  settings: ParentMessageSettings;
  branch: string;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { organizationId, schoolId } = useActiveContext();
  const save = trpc.parentMessage.save.useMutation();
  const reset = trpc.parentMessage.reset.useMutation();
  const { language } = settings;
  const def = parentMessageDef(kind);
  const now = parentTemplate(settings, kind);
  const [draft, setDraft] = useState(now);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const changed = draft.trim() !== now;
  const p = parentTemplateProblem(kind, draft);
  const problem = !p
    ? null
    : p.kind === "empty"
      ? c.errors.empty
      : p.kind === "long"
        ? n.errors.long(p.max)
        : p.kind === "unknown"
          ? n.errors.unknown(p.name)
          : p.kind === "missing"
            ? c.errors.missing(p.name)
            : n.errors.braces;

  const insert = (name: string) => {
    const el = area.current;
    const token = `{${name}}`;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    setDraft(draft.slice(0, start) + token + draft.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const run = async (work: () => Promise<unknown>, next: string, done: string) => {
    setBusy(true);
    try {
      await work();
      setDraft(next);
      await onSaved();
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const at = { organizationId, schoolId: schoolId ?? "", kind, language };

  return (
    <div className="flex min-h-full flex-col">
      <div className="border-b p-6 pr-14">
        <SheetTitle className="font-heading text-xl leading-tight font-semibold">{def.name[locale]}</SheetTitle>
        <SheetDescription className="mt-1 text-[13px] text-muted-foreground">
          {def.about[locale]} · {c.editIn(c.languages[language])}
        </SheetDescription>
      </div>

      <div className="grid flex-1 content-start gap-6 p-6">
        <div className="grid gap-2">
          <div className="flex items-baseline gap-2">
            <b className="text-[13px] font-semibold">{n.fills}</b>
            <span className="text-xs text-muted-foreground">{n.fillsHint}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {def.fills.map((f) => (
              <button
                key={f.name}
                type="button"
                title={f.optional ? c.optional : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(f.name)}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-2 text-[12.5px] hover:bg-sunk"
              >
                <code className="font-mono text-[12px] font-semibold text-primary-strong">{`{${f.name}}`}</code>
                <span className="text-muted-foreground">{f.about[locale]}</span>
              </button>
            ))}
          </div>
          {def.fills
            .filter((f) => f.optional)
            .map((f) => (
              <p key={f.name} className="text-xs text-muted-foreground">
                <code className="font-mono">{`{${f.name}}`}</code>: {c.optional}
              </p>
            ))}
        </div>

        <Field
          label={n.message}
          error={problem}
          hint={<span className={cn("tabular-nums", draft.trim().length > PARENT_MESSAGE_MAX && "text-danger")}>{`${draft.trim().length} / ${PARENT_MESSAGE_MAX}`}</span>}
        >
          <textarea
            ref={area}
            className={cn(inputClass, "h-auto min-h-[190px] resize-y py-2 leading-relaxed")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            rows={8}
          />
        </Field>

        <div className="grid gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground">{n.preview}</span>
          <div className="rounded-[14px] bg-[#EFEAE2] p-4">
            <p className="ml-auto w-fit max-w-[92%] rounded-[10px] rounded-tr-[2px] bg-[#D9FDD3] px-3 py-2 text-[13.5px] leading-snug break-words whitespace-pre-line text-[#111B21] shadow-[0_1px_1px_rgb(11_20_26/0.13)]">
              {fillParentTemplate(kind, draft, parentSample(kind, language, branch)) || "—"}
            </p>
          </div>
        </div>
      </div>

      <div className="sticky bottom-0 flex items-center gap-2 border-t bg-card px-6 py-4">
        {isOwn(settings, kind) ? (
          <button type="button" className={btn.ghostSm} disabled={busy} onClick={() => void run(() => reset.mutateAsync(at), def.text[language], n.resetDone)}>
            <RotateCcwIcon />
            {n.resetCase}
          </button>
        ) : null}
        <button type="button" className={cn(btn.ghost, "ml-auto")} disabled={busy} onClick={changed ? () => setDraft(now) : onClose}>
          {changed ? n.discard : settingsCopy.cancel}
        </button>
        <button
          type="button"
          className={btn.pri}
          disabled={!changed || problem !== null || busy}
          onClick={() => void run(() => save.mutateAsync({ ...at, body: draft.trim() }), draft.trim(), n.saved)}
        >
          {busy ? <Spinner /> : null}
          {settingsCopy.save}
        </button>
      </div>
    </div>
  );
}

function CopyDialog({ sources, onClose, onDone }: { sources: readonly { id: string; name: string }[]; onClose: () => void; onDone: () => Promise<void> }) {
  const { organizationId, schoolId } = useActiveContext();
  const copy = trpc.parentMessage.copyFrom.useMutation();
  const [from, setFrom] = useState(sources[0]?.id ?? "");
  const name = sources.find((s) => s.id === from)?.name ?? "";
  return (
    <DeskDialog
      title={n.copyTitle}
      body={c.copyBody(name)}
      confirm={n.copyConfirm}
      danger
      pending={copy.isPending}
      disabled={!from}
      onClose={onClose}
      onSubmit={async () => {
        try {
          await copy.mutateAsync({ organizationId, schoolId: schoolId ?? "", fromSchoolId: from });
          await onDone();
          toast.success(n.copied(name));
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }}
    >
      <Field label={n.copyFrom}>
        <select className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)}>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
    </DeskDialog>
  );
}
