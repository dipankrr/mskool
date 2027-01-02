"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { NOTIFICATION_BODY_MAX, NOTIFICATION_TITLE_MAX, type NotificationTextKind } from "@repo/contracts";
import { ChevronRightIcon, CopyIcon, InfoIcon, RotateCcwIcon } from "lucide-react";
import { useRef, useState, type FocusEvent } from "react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Card, DeskDialog, Field, NoAccess, PageHead, Skeleton, Switch, Tag, btn, inputClass } from "@/features/academics/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { settingsCopy } from "./copy";

const c = settingsCopy.notifications;

type Case = NotificationTextKind["cases"][number];
type Text = { title: string; body: string };
type FieldName = keyof Text;

const GROUPS = ["attendance", "homework", "fees", "results", "school", "account", "staff"] as const;

/** What a case says right now: the school's own text, or the built-in one. */
const current = (k: Case): Text => ({ title: k.title ?? k.defaultTitle, body: k.body ?? k.defaultBody });
const isCustom = (k: Case) => k.title !== null || k.body !== null;
const isDefault = (k: Case, t: Text) => t.title.trim() === k.defaultTitle && t.body.trim() === k.defaultBody;
const same = (a: Text, b: Text) => a.title.trim() === b.title.trim() && a.body.trim() === b.body.trim();

const FILL = /\{([a-z_]+)\}/g;

/** The server's own checks, so Save is off before it would be refused. */
function problemOf(text: string, field: FieldName, fills: readonly string[]): string | null {
  if (field === "title" && !text.trim()) return c.errors.title;
  const max = field === "title" ? NOTIFICATION_TITLE_MAX : NOTIFICATION_BODY_MAX;
  if (text.trim().length > max) return c.errors.long(max);
  for (const m of text.matchAll(FILL)) if (!fills.includes(m[1]!)) return c.errors.unknown(m[1]!);
  if (/[{}]/.test(text.replace(FILL, ""))) return c.errors.braces;
  return null;
}

const fillIn = (text: string, values: Record<string, string>) => text.replace(FILL, (whole, name: string) => values[name] ?? whole);

/**
 * NOTIFICATIONS — each notification this branch sends, on or off, and in the
 * branch's own words when it wants them. Bangla dates apply to its own text only.
 */
export function NotificationsPage() {
  const { organizationId, schoolId, schools, has } = useActiveContext();
  const allowed = has("school_settings:update");
  const args = { organizationId, schoolId: schoolId ?? "" };
  const utils = trpc.useUtils();
  const q = trpc.notificationText.get.useQuery(args, { enabled: Boolean(schoolId) && allowed });
  const sources = trpc.notificationText.copySources.useQuery(args, { enabled: Boolean(schoolId) && allowed });
  const setOn = trpc.notificationText.setOn.useMutation();
  const setBangla = trpc.notificationText.setBanglaDates.useMutation();
  const [open, setOpen] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);

  if (!allowed) return <NoAccess />;
  const branch = branchTitle(schools, schoolId);

  if (!q.data) {
    return (
      <div className="pb-16">
        <PageHead title={c.title} sub={c.sub(branch)} />
        <div className="grid max-w-[980px] gap-4">
          <Skeleton className="h-24 w-full rounded-[14px]" />
          <Skeleton className="h-96 w-full rounded-[14px]" />
        </div>
      </div>
    );
  }

  const data = q.data;
  const refresh = () => utils.notificationText.get.invalidate(args);

  const toggle = async (k: NotificationTextKind, on: boolean) => {
    if (!schoolId) return;
    utils.notificationText.get.setData(args, (old) => (old ? { ...old, kinds: old.kinds.map((x) => (x.kind === k.kind ? { ...x, on } : x)) } : old));
    try {
      await setOn.mutateAsync({ ...args, schoolId, kind: k.kind, on });
      toast.success(on ? c.turnedOn(k.name) : c.turnedOff(k.name));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      void refresh();
    }
  };

  const toggleBangla = async (on: boolean) => {
    if (!schoolId) return;
    utils.notificationText.get.setData(args, (old) => (old ? { ...old, banglaDates: on } : old));
    try {
      await setBangla.mutateAsync({ ...args, schoolId, on });
      toast.success(on ? c.banglaOn : c.banglaOff);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      void refresh();
    }
  };

  const editing = data.kinds.find((k) => k.kind === open) ?? null;

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={c.sub(branch)}
        right={
          sources.data && sources.data.length > 0 ? (
            <button type="button" className={btn.sec} onClick={() => setCopying(true)}>
              <CopyIcon />
              {c.copy}
            </button>
          ) : null
        }
      />

      <div className="grid max-w-[980px] gap-4">
        <Card className="flex items-start gap-3 px-6 py-5">
          <Switch on={data.banglaDates} label={c.banglaDates} onChange={(v) => void toggleBangla(v)} disabled={setBangla.isPending} />
          <div className="-mt-0.5">
            <b className="block text-[14px] font-semibold">{c.banglaDates}</b>
            <span className="text-[13px] text-muted-foreground">{c.banglaDatesHint}</span>
          </div>
        </Card>

        <NightHours key={`${data.night.from}-${data.night.to}`} night={data.night} onSaved={refresh} />

        {data.kinds.length === 0 ? <Card className="px-6 py-10 text-center text-muted-foreground">{c.empty}</Card> : null}

        {GROUPS.map((g) => {
          const kinds = data.kinds.filter((k) => k.category === g);
          if (kinds.length === 0) return null;
          return (
            <Card key={g} className="overflow-hidden">
              <h2 className="border-b px-6 pt-4 pb-3 text-sm font-semibold">{c.groups[g]}</h2>
              <ul>
                {kinds.map((k) => (
                  <KindRow key={k.kind} k={k} onOpen={() => setOpen(k.kind)} onToggle={(on) => void toggle(k, on)} />
                ))}
              </ul>
            </Card>
          );
        })}
      </div>

      <Sheet open={editing !== null} onOpenChange={(o) => (o ? undefined : setOpen(null))}>
        <SheetContent className="w-full overflow-y-auto data-[side=right]:sm:max-w-[600px]">
          {editing ? <Editor key={editing.kind} k={editing} banglaDates={data.banglaDates} onSaved={refresh} onClose={() => setOpen(null)} /> : null}
        </SheetContent>
      </Sheet>

      {copying && sources.data ? <CopyDialog sources={sources.data} onClose={() => setCopying(false)} onDone={refresh} /> : null}
    </div>
  );
}

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isInteger(h) && Number.isInteger(m) ? h! * 60 + m! : null;
};

/** When this branch's phones stay quiet (ADR-129). The same time twice means off. */
function NightHours({ night, onSaved }: { night: { from: number; to: number }; onSaved: () => Promise<void> }) {
  const { organizationId, schoolId } = useActiveContext();
  const save = trpc.notificationText.setNight.useMutation();
  const on = night.from !== night.to;
  const [from, setFrom] = useState(clock(night.from));
  const [to, setTo] = useState(clock(night.to));

  const put = async (next: { from: number; to: number }, said: string) => {
    if (!schoolId) return;
    try {
      await save.mutateAsync({ organizationId, schoolId, ...next });
      toast.success(said);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      await onSaved();
    }
  };
  // Saved on leaving a field: a time input changes with every key.
  const leave = () => {
    const next = { from: minutes(from), to: minutes(to) };
    if (next.from === null || next.to === null) {
      setFrom(clock(night.from));
      setTo(clock(night.to));
      return;
    }
    if (next.from === night.from && next.to === night.to) return;
    if (next.from === next.to) {
      toast.error(c.nightSame);
      setFrom(clock(night.from));
      setTo(clock(night.to));
      return;
    }
    void put({ from: next.from, to: next.to }, c.nightSaved);
  };

  return (
    <Card className="flex flex-wrap items-start gap-3 px-6 py-5">
      <Switch
        on={on}
        label={c.night}
        onChange={(v) => void put(v ? { from: 22 * 60, to: 7 * 60 } : { from: 0, to: 0 }, v ? c.nightOn : c.nightOff)}
        disabled={save.isPending}
      />
      <div className="-mt-0.5 min-w-[240px] flex-1">
        <b className="block text-[14px] font-semibold">{c.night}</b>
        <span className="text-[13px] text-muted-foreground">{on ? c.nightHint : c.nightOffHint}</span>
      </div>
      {on ? (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <label className="flex items-center gap-2">
            {c.nightFrom}
            <input type="time" className={cn(inputClass, "w-[130px]")} value={from} disabled={save.isPending} onChange={(e) => setFrom(e.target.value)} onBlur={leave} />
          </label>
          <label className="flex items-center gap-2">
            {c.nightTo}
            <input type="time" className={cn(inputClass, "w-[130px]")} value={to} disabled={save.isPending} onChange={(e) => setTo(e.target.value)} onBlur={leave} />
          </label>
        </div>
      ) : null}
    </Card>
  );
}

function KindRow({ k, onOpen, onToggle }: { k: NotificationTextKind; onOpen: () => void; onToggle: (on: boolean) => void }) {
  const first = k.cases[0];
  const custom = k.cases.some(isCustom);
  return (
    <li className="flex items-center gap-4 border-b px-6 py-3 last:border-b-0 hover:bg-sunk/60">
      <span className="flex">
        <Switch on={k.on} label={k.name} onChange={onToggle} />
      </span>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-4 text-left" title={c.edit}>
        <div className={cn("min-w-0 flex-1", !k.on && "opacity-60")}>
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-[14px] font-semibold">{k.name}</b>
            <span className="rounded-md bg-neutral-tint px-1.5 text-[11.5px] leading-5 font-semibold text-neutral">{k.audience === "family" ? c.toFamilies : c.toStaff}</span>
            {custom ? <Tag tone="pos">{c.custom}</Tag> : null}
            {!k.on ? <Tag tone="neu">{c.off}</Tag> : null}
          </div>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">{k.about}</span>
          {first ? <span className="mt-1 block truncate text-[12.5px] text-faint">“{current(first).title}”</span> : null}
        </div>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

function Editor({ k, banglaDates, onSaved, onClose }: { k: NotificationTextKind; banglaDates: boolean; onSaved: () => Promise<void>; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const save = trpc.notificationText.save.useMutation();
  const reset = trpc.notificationText.reset.useMutation();
  const [drafts, setDrafts] = useState<Record<string, Text>>(() => Object.fromEntries(k.cases.map((x) => [x.key, current(x)])));
  const [busy, setBusy] = useState(false);
  // The field the fill-in chips type into: the last one that had the cursor.
  const last = useRef<{ key: string; field: FieldName; el: HTMLInputElement | HTMLTextAreaElement } | null>(null);
  const fills = k.fills.map((f) => f.name);

  const changed = k.cases.filter((x) => !same(drafts[x.key]!, current(x)));
  const problems = Object.fromEntries(
    k.cases.map((x) => [x.key, { title: problemOf(drafts[x.key]!.title, "title", fills), body: problemOf(drafts[x.key]!.body, "body", fills) }]),
  );
  const blocked = changed.some((x) => problems[x.key]!.title || problems[x.key]!.body);

  const set = (key: string, field: FieldName, value: string) => setDrafts((p) => ({ ...p, [key]: { ...p[key]!, [field]: value } }));

  const insert = (name: string) => {
    const at = last.current ?? (k.cases[0] ? { key: k.cases[0].key, field: "body" as const, el: null } : null);
    if (!at) return;
    const text = drafts[at.key]![at.field];
    const token = `{${name}}`;
    const start = at.el?.selectionStart ?? text.length;
    const end = at.el?.selectionEnd ?? text.length;
    set(at.key, at.field, text.slice(0, start) + token + text.slice(end));
    const el = at.el;
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
    }
  };

  const onSave = async () => {
    if (!schoolId || blocked) return;
    setBusy(true);
    try {
      for (const x of changed) {
        const d = drafts[x.key]!;
        await save.mutateAsync({ organizationId, schoolId, kind: k.kind, textCase: x.key, title: d.title.trim(), body: d.body.trim() });
      }
      setDrafts((p) => Object.fromEntries(Object.entries(p).map(([key, d]) => [key, { title: d.title.trim(), body: d.body.trim() }])));
      await onSaved();
      toast.success(c.saved);
    } catch (e) {
      toast.error(errorMessage(e));
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const onReset = async (x: Case) => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await reset.mutateAsync({ organizationId, schoolId, kind: k.kind, textCase: x.key });
      set(x.key, "title", x.defaultTitle);
      set(x.key, "body", x.defaultBody);
      await onSaved();
      toast.success(c.resetDone);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <div className="border-b p-6 pr-14">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="font-heading text-xl leading-tight font-semibold">{k.name}</SheetTitle>
          <span className="rounded-md bg-neutral-tint px-1.5 text-[11.5px] leading-5 font-semibold text-neutral">{k.audience === "family" ? c.toFamilies : c.toStaff}</span>
        </div>
        <SheetDescription className="mt-1 text-[13px] text-muted-foreground">{k.about}</SheetDescription>
      </div>

      <div className="grid flex-1 content-start gap-6 p-6">
        {k.fills.length > 0 ? (
          <div className="grid gap-2">
            <div className="flex items-baseline gap-2">
              <b className="text-[13px] font-semibold">{c.fills}</b>
              <span className="text-xs text-muted-foreground">{c.fillsHint}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {k.fills.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  title={f.about}
                  // Keep the cursor where it is in the field being written.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insert(f.name)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-2 text-[12.5px] hover:bg-sunk"
                >
                  <code className="font-mono text-[12px] font-semibold text-primary-strong">{`{${f.name}}`}</code>
                  <span className="text-muted-foreground">{f.about}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {k.cases.map((x) => {
          const d = drafts[x.key]!;
          const p = problems[x.key]!;
          const own = !isDefault(x, d);
          const sample = own && banglaDates ? k.sample.bn : k.sample.en;
          const focus = (field: FieldName) => (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            last.current = { key: x.key, field, el: e.currentTarget };
          };
          return (
            <section key={x.key} className={cn("grid gap-3", k.cases.length > 1 && "rounded-[12px] border border-line-strong p-4")}>
              {k.cases.length > 1 || isCustom(x) ? (
                <div className="flex items-center gap-2">
                  {k.cases.length > 1 ? <b className="text-[13.5px] font-semibold">{x.when}</b> : null}
                  {isCustom(x) ? (
                    <button type="button" className={cn(btn.ghostSm, "ml-auto")} disabled={busy} onClick={() => void onReset(x)}>
                      <RotateCcwIcon />
                      {c.resetCase}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <Field label={c.title_} error={p.title} hint={<Count n={d.title.trim().length} max={NOTIFICATION_TITLE_MAX} />}>
                <input className={inputClass} value={d.title} onChange={(e) => set(x.key, "title", e.target.value)} onFocus={focus("title")} spellCheck={false} />
              </Field>
              <Field label={c.message} error={p.body} hint={<Count n={d.body.trim().length} max={NOTIFICATION_BODY_MAX} />}>
                <textarea
                  className={cn(inputClass, "h-auto min-h-[88px] resize-y py-2 leading-relaxed")}
                  value={d.body}
                  onChange={(e) => set(x.key, "body", e.target.value)}
                  onFocus={focus("body")}
                  spellCheck={false}
                  rows={3}
                />
              </Field>
              <div className="grid gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground">
                  {c.preview} · {own ? c.usingOwn : c.usingDefault}
                </span>
                <div className="rounded-[18px] bg-[#EEF0F4] p-3">
                  <div className="rounded-[14px] bg-card px-3.5 py-3 shadow-[0_1px_3px_rgb(16_24_40/0.12)]">
                    <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                      <span className="grid size-4 place-items-center rounded-[4px] bg-primary text-[9px] font-bold text-white">m</span>
                      <span>{c.app}</span>
                      <span>·</span>
                      <span>{c.now}</span>
                    </div>
                    <b className="mt-1 block text-[13.5px] leading-snug font-semibold break-words">{fillIn(d.title, sample) || "—"}</b>
                    {d.body.trim() ? <p className="mt-0.5 text-[13px] leading-snug break-words whitespace-pre-line text-ink-2">{fillIn(d.body, sample)}</p> : null}
                  </div>
                </div>
              </div>
            </section>
          );
        })}

        <p className="flex items-start gap-2 text-[12.5px] text-muted-foreground">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {c.note}
            {!k.on ? ` ${c.offNote}` : null}
          </span>
        </p>
      </div>

      <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t bg-card px-6 py-4">
        {changed.length > 0 ? (
          <button type="button" className={btn.ghost} disabled={busy} onClick={() => setDrafts(Object.fromEntries(k.cases.map((x) => [x.key, current(x)])))}>
            {c.discard}
          </button>
        ) : (
          <button type="button" className={btn.ghost} onClick={onClose}>
            {settingsCopy.cancel}
          </button>
        )}
        <button type="button" className={btn.pri} disabled={changed.length === 0 || blocked || busy} onClick={() => void onSave()}>
          {busy ? <Spinner /> : null}
          {settingsCopy.save}
        </button>
      </div>
    </div>
  );
}

function Count({ n, max }: { n: number; max: number }) {
  return <span className={cn("tabular-nums", n > max && "text-danger")}>{`${n} / ${max}`}</span>;
}

function CopyDialog({ sources, onClose, onDone }: { sources: readonly { id: string; name: string }[]; onClose: () => void; onDone: () => Promise<void> }) {
  const { organizationId, schoolId } = useActiveContext();
  const copy = trpc.notificationText.copyFrom.useMutation();
  const [from, setFrom] = useState(sources[0]?.id ?? "");
  const name = sources.find((s) => s.id === from)?.name ?? "";
  return (
    <DeskDialog
      title={c.copyTitle}
      body={c.copyBody(name)}
      confirm={c.copyConfirm}
      danger
      pending={copy.isPending}
      disabled={!from}
      onClose={onClose}
      onSubmit={async () => {
        if (!schoolId) return;
        try {
          await copy.mutateAsync({ organizationId, schoolId, fromSchoolId: from });
          await onDone();
          toast.success(c.copied(name));
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }}
    >
      <Field label={c.copyFrom}>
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
