"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { intlLocale, monthStyle } from "@/lib/i18n";
import {
  ArrowRightIcon,
  BanknoteIcon,
  BuildingIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardCheckIcon,
  ClockIcon,
  CopyIcon,
  FlagIcon,
  HistoryIcon,
  LayersIcon,
  LockIcon,
  MinusIcon,
  MoreHorizontalIcon,
  UsersIcon,
  WalletIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { SetupModuleKey } from "@repo/contracts";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, Skeleton, Tag, btn } from "@/features/fees/desk/ui";
import { ConfirmDialog } from "@/features/academics/desk/classes/dialogs";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { LogoDialog } from "@/features/settings/hub/logo-dialog";
import { useCreateParam } from "@/lib/use-create-param";
import { isFinishingLater, startGuide } from "../guide/guide-state";
import { isUntouched } from "../guide/logic";
import { SetupLoadError } from "../shared/ui";

import { CONFIRMED_HERE, FOLLOWS, MODULES, STEPS, setupCopy as t, stepTitle } from "./copy";
import { LooksRight } from "./looks-right";
import { useSetupStatus, type SetupStatus, type SetupStepRow } from "./use-setup-status";

const ICON: Record<SetupModuleKey, LucideIcon> = {
  school: BuildingIcon,
  session: LayersIcon,
  people: UsersIcon,
  before: HistoryIcon,
  fees: WalletIcon,
  exams: ClipboardCheckIcon,
  golive: FlagIcon,
  staffAttendance: CalendarCheckIcon,
  payroll: BanknoteIcon,
};
const HUE: Record<SetupModuleKey, string> = {
  school: "bg-neutral-tint text-neutral",
  session: "bg-area-classes-tint text-area-classes",
  people: "bg-area-students-tint text-area-students",
  before: "bg-caution-tint text-caution",
  fees: "bg-area-fees-tint text-area-fees",
  exams: "bg-area-exams-tint text-area-exams",
  golive: "bg-area-staff-tint text-area-staff",
  staffAttendance: "bg-primary-tint text-primary-strong",
  payroll: "bg-area-fees-tint text-area-fees",
};
/** Skipping one of these leaves a whole module out, so it is a button of its own, not a menu line. */
const NOT_NOW = new Set(["staffAttendance.start", "payroll.start"]);

const SUPPORT = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? "";
const SETTLED = new Set(["done", "def", "skip"]);
const DAY = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });
const day = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
const titleOf = (key: string) => STEPS[key]?.title ?? key;

/**
 * THE SETUP HUB (ADR-087; mockup setup-v4.html frame 4). Modules down the
 * page; only the one holding the next step opens by itself. Inside a module,
 * steps that need the school are full rows; waiting steps fold by what they
 * wait on; done, default and skipped steps fold into one line.
 */
export function SetupHubPage() {
  const router = useRouter();
  const { activeSession, schools, schoolId, has, sessions, sessionsLoading, selectSession } = useActiveContext();
  const { data, isLoading, isError, error, refetch, allowed } = useSetupStatus();
  const school = branchTitle(schools, schoolId);

  // A new branch opens on its first questions, however it was reached.
  const begin =
    Boolean(data) && !sessionsLoading && has("school_settings:update") && isUntouched(data!, sessions.length) && !isFinishingLater(schoolId);
  useEffect(() => {
    if (begin) router.replace("/setup/start");
  }, [begin, router]);

  // Setup is about the running session, so its pages must open on that one too.
  const running = data?.session?.id;
  const elsewhere = Boolean(running && activeSession && activeSession.id !== running);
  useEffect(() => {
    if (elsewhere) selectSession(null);
  }, [elsewhere, selectSession]);

  if (!allowed) return <p className="mt-10 text-sm text-muted-foreground">{t.noAccess}</p>;
  if (isError && !data) return <SetupLoadError onRetry={() => void refetch()} message={errorMessage(error)} />;
  if (isLoading || !data || begin) return <HubSkeleton />;
  return <Hub data={data} school={school} canWrite={has("school_settings:update")} sessionName={activeSession?.name ?? ""} />;
}

function Hub({ data, school, canWrite }: { data: SetupStatus; school: string; canWrite: boolean; sessionName: string }) {
  const nextStep = data.steps.find((s) => s.state === "next") ?? null;
  const counted = data.steps.filter((s) => s.counted);
  const doneN = counted.filter((s) => s.state === "done").length;
  const skipN = counted.filter((s) => s.state === "skip").length;
  const defN = data.steps.filter((s) => s.state === "def").length;
  const mods = MODULES.map((m) => ({ ...m, steps: data.steps.filter((s) => s.module === m.key) })).filter((m) => m.steps.length > 0);
  const milestone = useMilestone(data);
  const { has } = useActiveContext();
  const [logo, setLogo] = useState(false);
  // ?create=logo is the logo step's own link.
  useCreateParam(has("school:update"), (what) => setLogo(what === "logo"));

  return (
    <div className="pb-12">
      {logo ? <LogoDialog onClose={() => setLogo(false)} /> : null}
      <div className="mt-2.5 mb-5 flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title(school)}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.lede}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {data.midYear && data.session?.onMskoolFrom ? (
            <Tag tone="cau">
              <CalendarClockIcon className="size-3.5" aria-hidden />
              {t.joined(day(data.session.onMskoolFrom))}
            </Tag>
          ) : null}
          {canWrite ? (
            <Link href="/setup/template" className={btn.secSm}>
              <CopyIcon aria-hidden />
              {t.template}
            </Link>
          ) : null}
          {canWrite ? <HubMenu data={data} /> : null}
        </div>
      </div>

      {!data.session || !data.answered ? <Gate title={t.firstLogin.title} body={t.firstLogin.body} cta={t.firstLogin.cta} href="/setup/start" /> : null}

      {milestone ? <Milestone text={milestone.text} onClose={milestone.dismiss} /> : null}

      <Card className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 px-[22px] py-[18px]">
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="font-heading text-[40px] leading-none font-semibold tabular-nums">{doneN + skipN}</span>
          <span className="text-[17px] text-muted-foreground">
            {t.of} {data.total}
          </span>
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex gap-[3px]" aria-hidden>
            {counted.map((s, i) => (
              <span
                key={s.key}
                className={cn(
                  "h-2 flex-1 rounded-full",
                  i < doneN ? "bg-primary" : i < doneN + skipN ? "bg-primary/35" : "bg-neutral-tint",
                )}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
            <Legend className="bg-primary" label={t.done} />
            <Legend className="bg-primary/35" label={t.skipped} />
            <Legend className="bg-neutral-tint" label={t.left} />
            {defN ? <span className="sm:ml-auto">{t.defaults(defN)}</span> : null}
          </div>
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-3">
          {mods.map((m) => {
            const left = m.steps.find((s) => NOT_NOW.has(s.key) && s.state === "skip");
            return left ? (
              <LeftOutCard key={m.key} mod={m} step={left} canWrite={canWrite && !left.locked} />
            ) : (
              <ModuleCard key={m.key} mod={m} startOpen={nextStep?.module === m.key} canWrite={canWrite} midYear={data.midYear} />
            );
          })}
        </div>
        <aside className="order-first flex flex-col gap-4 lg:sticky lg:top-[76px] lg:order-none">
          <NextUp step={nextStep} />
          <Works steps={data.steps} collecting={data.collecting} />
        </aside>
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2 rounded-full", className)} aria-hidden />
      {label}
    </span>
  );
}

function Gate({ title, body, cta, href }: { title: string; body: string; cta: string; href: string }) {
  return (
    <Card className="mb-4 flex flex-wrap items-center gap-4 border-l-4 border-primary px-[22px] py-[18px]">
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <p className="mt-0.5 text-[13.5px] text-muted-foreground">{body}</p>
      </div>
      <Link href={href} className={btn.pri}>
        {cta}
        <ArrowRightIcon aria-hidden />
      </Link>
    </Card>
  );
}

/** Shows once when a module finishes, until dismissed. Remembered per browser. */
function useMilestone(data: SetupStatus) {
  const finished = MODULES.filter((m) => {
    const steps = data.steps.filter((s) => s.module === m.key && !s.later);
    return steps.length > 0 && steps.every((s) => s.state === "done" || s.state === "def") && t.milestone[m.key];
  }).map((m) => m.key);
  const last = finished.at(-1);
  // "You can bring in your students now" is old news once they are in.
  const latest = last === "session" && data.steps.some((s) => s.key === "people.students" && s.state === "done") ? undefined : last;
  const storeKey = latest ? `setup-milestone:${data.session?.id ?? ""}:${latest}` : "";
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    setSeen(!storeKey || window.localStorage.getItem(storeKey) === "1");
  }, [storeKey]);
  if (!latest || seen) return null;
  return {
    text: t.milestone[latest]!,
    dismiss: () => {
      window.localStorage.setItem(storeKey, "1");
      setSeen(true);
    },
  };
}

function Milestone({ text, onClose }: { text: string; onClose: () => void }) {
  const [, lead, rest] = /^(.*?[.।])\s*(.*)$/s.exec(text) ?? ["", text, ""];
  return (
    <div className="mb-4 flex items-center gap-3 rounded-[12px] bg-primary-tint px-3.5 py-3 text-[13.5px] text-[#0B4A2A] shadow-[inset_0_0_0_1px_rgb(15_122_68/0.18)]">
      <span className="grid size-[26px] shrink-0 place-items-center rounded-full bg-primary text-white">
        <CheckIcon className="size-3.5" strokeWidth={2.5} aria-hidden />
      </span>
      <span>
        <b className="font-semibold">{lead}</b> {rest}
      </span>
      <button type="button" className={cn(btn.iconSm, "ml-auto text-primary-strong")} onClick={onClose} aria-label="Dismiss">
        <XIcon aria-hidden />
      </button>
    </div>
  );
}

type Mod = (typeof MODULES)[number] & { steps: SetupStepRow[] };

/** A module the school said "not now" to: one line, and the way back. */
function LeftOutCard({ mod, step, canWrite }: { mod: Mod; step: SetupStepRow; canWrite: boolean }) {
  const utils = trpc.useUtils();
  const { scopeArgs } = useActiveContext();
  const unskip = trpc.setup.unskip.useMutation({
    onSuccess: () => void utils.setup.status.invalidate(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const Icon = ICON[mod.key];
  return (
    <Card className="flex items-center gap-3.5 px-[18px] py-4">
      <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-neutral-tint text-neutral">
        <Icon className="size-4" strokeWidth={1.9} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-ink-2">{mod.name}</span>
        <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{t.notUsed}</span>
      </span>
      {canWrite ? (
        <button type="button" className={btn.secSm} disabled={unskip.isPending} onClick={() => unskip.mutate({ ...scopeArgs(), step: step.key })}>
          {t.setItUp}
        </button>
      ) : null}
    </Card>
  );
}

function ModuleCard({ mod, startOpen, canWrite, midYear }: { mod: Mod; startOpen: boolean; canWrite: boolean; midYear: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [showSettled, setShowSettled] = useState(false);
  useEffect(() => setOpen(startOpen), [startOpen]);

  const act = mod.steps.filter((s) => s.state === "next" || (s.state === "todo" && !s.later));
  const later = mod.steps.filter((s) => s.later && !SETTLED.has(s.state));
  const wait = mod.steps.filter((s) => s.state === "wait" && !s.later);
  const settled = mod.steps.filter((s) => SETTLED.has(s.state));
  const n = (st: string) => settled.filter((s) => s.state === st).length;
  const settledBits = [
    n("done") && t.nDone(n("done")),
    n("def") && t.nDefaults(n("def")),
    n("skip") && t.nSkipped(n("skip")),
  ].filter(Boolean) as string[];
  const allDone = act.length === 0 && wait.length === 0;
  const sum = [act.length && t.toDo(act.length), wait.length && t.waiting(wait.length), later.length && t.nLater(later.length), ...settledBits].filter(
    Boolean,
  ) as string[];
  const counted = mod.steps.filter((s) => s.counted);
  const doneShare = counted.length ? counted.filter((s) => s.state === "done" || s.state === "skip").length / counted.length : 1;

  const groups = new Map<string, SetupStepRow[]>();
  for (const s of wait) groups.set(s.waitsOn ?? "", [...(groups.get(s.waitsOn ?? "") ?? []), s]);
  const Icon = ICON[mod.key];

  return (
    <Card className={cn("overflow-hidden", mod.key === "before" && "shadow-[0_0_0_1px_rgb(217_119_6/0.35),var(--shadow-card)]")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3.5 px-[18px] py-4 text-left hover:bg-sunk/60"
      >
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px]", HUE[mod.key])}>
          <Icon className="size-4" strokeWidth={1.9} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-[15px] font-semibold">
            {mod.name}
            {mod.key === "before" && midYear ? <Tag tone="cau">{t.joinedPartway}</Tag> : null}
          </span>
          <span className="mt-0.5 block text-[12.5px] text-muted-foreground">
            {sum.map((part, i) => (
              <span key={part}>
                {i > 0 ? " · " : null}
                {i === 0 && act.length ? <b className="font-semibold text-foreground">{part}</b> : part}
              </span>
            ))}
          </span>
        </span>
        <span className="ml-auto flex items-center gap-3">
          {allDone ? (
            <Tag tone="pos">
              <CheckIcon className="size-3" strokeWidth={2.5} aria-hidden />
              {t.allDone}
            </Tag>
          ) : (
            <span className="hidden h-1.5 w-[70px] sm:block overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
              <span className="block h-full rounded-full bg-primary" style={{ width: `${doneShare * 100}%` }} />
            </span>
          )}
          <ChevronDownIcon className={cn("size-4 text-muted-foreground transition-transform", !open && "-rotate-90")} aria-hidden />
        </span>
      </button>

      {open ? (
        <div className="border-t border-line">
          {act.map((s) => (
            <ActionRow key={s.key} step={s} canWrite={canWrite} />
          ))}
          {later.map((s) => (
            <LaterRow key={s.key} step={s} />
          ))}
          {[...groups.entries()].map(([on, rows]) => {
            const [lead, rest] = t.waitsOn(stepTitle(on), rows.length);
            return (
              <div key={on} className="grid grid-cols-[28px_1fr] items-center gap-3 border-t border-line px-[18px] py-[11px] pl-[22px] text-[13px] text-muted-foreground first:border-t-0">
                <span className="grid size-[22px] place-items-center rounded-full bg-neutral-tint text-faint">
                  <LockIcon className="size-3" aria-hidden />
                </span>
                <span>
                  <b className="font-semibold text-ink-2">{lead}</b>, {rest}
                  <small className="mt-px block text-xs text-faint">{rows.map((r) => titleOf(r.key)).join(" · ")}</small>
                  {rows.map((r) => (
                    <Follows key={r.key} step={r.key} />
                  ))}
                </span>
              </div>
            );
          })}
          {settled.length ? (
            <div className="border-t border-line first:border-t-0">
              <button
                type="button"
                onClick={() => setShowSettled((v) => !v)}
                className="flex w-full items-center gap-3 px-[18px] py-[11px] pl-[22px] text-left text-[13px] text-muted-foreground hover:bg-sunk"
              >
                <span className="mr-1.5 grid size-[22px] place-items-center rounded-full bg-primary-tint text-primary-strong">
                  <CheckIcon className="size-3" strokeWidth={2.5} aria-hidden />
                </span>
                {settledBits.join(" · ")}
                <span className="ml-auto text-[12.5px] font-semibold text-primary-strong">{showSettled ? t.hide : t.show}</span>
              </button>
              {showSettled ? (
                <div className="border-t border-line bg-[#FCFCFD]">
                  {settled.map((s) => (
                    <SettledRow key={s.key} step={s} canWrite={canWrite} />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

/** What comes after this step, for the ones that stay hidden until it is done. */
function Follows({ step }: { step: string }) {
  const next = FOLLOWS[step];
  return next ? <small className="mt-0.5 block text-xs text-muted-foreground">{t.then(next.map(titleOf).join(", "))}</small> : null;
}

function Mark({ state }: { state: SetupStepRow["state"] }) {
  if (state === "next")
    return (
      <span className="grid size-[22px] place-items-center rounded-full border-2 border-primary">
        <span className="size-2.5 rounded-full bg-primary" />
      </span>
    );
  if (state === "todo") return <span className="size-[22px] rounded-full border-2 border-line-strong" />;
  const Icon = state === "skip" ? MinusIcon : CheckIcon;
  return (
    <span className={cn("grid size-[22px] place-items-center rounded-full", state === "done" ? "bg-primary text-white" : "bg-neutral-tint text-muted-foreground")}>
      <Icon className="size-3" strokeWidth={2.5} aria-hidden />
    </span>
  );
}

function StepTags({ step }: { step: SetupStepRow }) {
  return (
    <>
      {step.midYear ? <>{" "}<Tag tone="cau" className="mx-1 leading-[20px]">{t.joinedPartway}</Tag></> : null}
      {step.later ? <>{" "}<Tag tone="neu" className="mr-1 leading-[20px]">{t.later}</Tag></> : null}
    </>
  );
}

function ActionRow({ step, canWrite }: { step: SetupStepRow; canWrite: boolean }) {
  const { schoolId } = useActiveContext();
  const c = STEPS[step.key];
  const isNext = step.state === "next";
  return (
    <div className={cn("grid grid-cols-[28px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-line px-[18px] py-[13px] pl-[22px] first:border-t-0 sm:grid-cols-[28px_minmax(0,1fr)_auto]", isNext && "bg-primary-tint/40 shadow-[inset_3px_0_0_var(--color-primary)]")}>
      <Mark state={step.state} />
      <div className="min-w-0">
        <b className="text-[14px] font-semibold">
          {c?.title ?? step.key}
          {step.later ? <StepTags step={step} /> : null}
        </b>
        <div className={cn("text-[13px]", step.warn ? "text-caution" : "text-muted-foreground")}>{step.fact}</div>
        {isNext && c?.why ? <div className="mt-0.5 text-[12.5px] text-ink-2">{c.why}</div> : null}
        <Follows step={step.key} />
      </div>
      <div className="col-start-2 flex items-center gap-1.5 sm:col-start-auto">
        {step.locked ? <span className="text-[12.5px] text-muted-foreground">{t.locked}</span> : null}
        {c?.time && !step.locked ? (
          <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-muted-foreground">
            <ClockIcon className="size-3.5" aria-hidden />
            {c.time}
          </span>
        ) : null}
        {c && !step.locked ? (
          <Link
            href={c.act(step)}
            onClick={() => startGuide(schoolId, step.key)}
            className={cn(isNext ? btn.pri : btn.secSm, "order-first sm:order-none", isNext && "h-[30px] rounded-lg px-2.5 text-[12.5px]")}
          >
            {c.cta}
          </Link>
        ) : null}
        {canWrite && !step.locked ? CONFIRMED_HERE.has(step.key) ? <LooksRight step={step.key} /> : <SkipMenu step={step} /> : null}
      </div>
    </div>
  );
}

function LaterRow({ step }: { step: SetupStepRow }) {
  const { schoolId } = useActiveContext();
  const c = STEPS[step.key];
  return (
    <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 border-t border-line px-[18px] py-[11px] pl-[22px] first:border-t-0">
      <span className="grid size-[22px] place-items-center rounded-full bg-neutral-tint text-faint">
        <ClockIcon className="size-3" aria-hidden />
      </span>
      <div className="min-w-0">
        <b className="text-[13.5px] font-semibold text-ink-2">
          {c?.title ?? step.key}
          <StepTags step={step} />
        </b>
        <div className="text-[12.5px] text-muted-foreground">{step.fact}</div>
      </div>
      {c && !step.locked ? (
        <Link href={c.act(step)} onClick={() => startGuide(schoolId, step.key)} className={btn.ghostSm}>
          {c.cta}
        </Link>
      ) : null}
    </div>
  );
}

function SettledRow({ step, canWrite }: { step: SetupStepRow; canWrite: boolean }) {
  const c = STEPS[step.key];
  const utils = trpc.useUtils();
  const { scopeArgs, schoolId } = useActiveContext();
  const unskip = trpc.setup.unskip.useMutation({
    onSuccess: () => void utils.setup.status.invalidate(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="grid grid-cols-[28px_1fr_auto] items-center gap-3 border-t border-line px-[18px] py-[11px] pl-[22px] first:border-t-0">
      <Mark state={step.state} />
      <div className="min-w-0">
        <b className={cn("text-[13.5px] font-semibold", step.state === "skip" && "text-muted-foreground line-through decoration-faint")}>
          {c?.title ?? step.key}
          <StepTags step={step} />
        </b>
        <div className="text-[12.5px] text-muted-foreground">{step.fact}</div>
      </div>
      <div className="flex items-center gap-1.5">
        {step.state === "def" ? <span className="text-xs font-medium text-muted-foreground">{t.usingDefault}</span> : null}
        {step.state === "skip" ? (
          canWrite ? (
            <button type="button" className={btn.ghostSm} disabled={unskip.isPending} onClick={() => unskip.mutate({ ...scopeArgs(), step: step.key })}>
              {t.undo}
            </button>
          ) : null
        ) : (
          <Link href={c?.href ?? "/"} onClick={() => startGuide(schoolId, step.key)} className={btn.ghostSm}>
            {step.state === "def" ? t.review : t.open}
          </Link>
        )}
      </div>
    </div>
  );
}

const SKIPPABLE = new Set([
  "school.details",
  "school.logo",
  "session.terms",
  "session.calendar",
  "people.classTeachers",
  "people.subjectTeachers",
  "people.timetable",
  "before.oldDues",
  "before.feesTaken",
  "before.oldPayments",
  "before.attendance",
  "before.termOneMarks",
  "fees.heads",
  "fees.plans",
  "fees.services",
  "fees.billing",
  "exams.subjectTypes",
  "exams.grading",
  "exams.passRules",
  "exams.reportCard",
  "golive.staffLogins",
  "golive.families",
  "staffAttendance.start",
  "staffAttendance.leaveTaken",
  "payroll.start",
]);

function SkipMenu({ step }: { step: SetupStepRow }) {
  const utils = trpc.useUtils();
  const { scopeArgs } = useActiveContext();
  const unskip = trpc.setup.unskip.useMutation({
    onSuccess: () => void utils.setup.status.invalidate(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const skip = trpc.setup.skip.useMutation({
    onSuccess: () => {
      void utils.setup.status.invalidate();
      const module = NOT_NOW.has(step.key) ? MODULES.find((m) => m.key === step.module)?.name : null;
      toast(module ? t.notNowToast(module) : t.skippedToast(titleOf(step.key)), { action: { label: t.undo, onClick: () => unskip.mutate({ ...scopeArgs(), step: step.key }) } });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!SKIPPABLE.has(step.key)) return <span className="size-[30px]" aria-hidden />;
  if (NOT_NOW.has(step.key)) {
    return (
      <button type="button" className={btn.ghostSm} disabled={skip.isPending} onClick={() => skip.mutate({ ...scopeArgs(), step: step.key })}>
        {t.notNow}
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={btn.iconSm} aria-label={`More for ${titleOf(step.key)}`}>
        <MoreHorizontalIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onClick={() => skip.mutate({ ...scopeArgs(), step: step.key })}>{t.skip}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HubMenu({ data }: { data: SetupStatus }) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const { scopeArgs } = useActiveContext();
  const done = { onSuccess: () => void utils.setup.status.invalidate(), onError: (e: unknown) => toast.error(errorMessage(e)) };
  const [asking, setAsking] = useState(false);
  const hide = trpc.setup.setHidden.useMutation({
    ...done,
    onSuccess: (_, { hidden }) => {
      done.onSuccess();
      if (hidden) toast.success(t.hidden);
    },
  });
  const over = trpc.setup.startOver.useMutation({
    ...done,
    onSuccess: () => {
      void utils.setup.status.invalidate();
      router.push("/setup/start");
    },
  });
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger className={btn.secSm} aria-label="Setup options">
        <MoreHorizontalIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onClick={() => router.push("/setup/start")}>{t.menu.answers}</DropdownMenuItem>
        <DropdownMenuItem onClick={() => hide.mutate({ ...scopeArgs(), hidden: !data.hidden })}>{data.hidden ? t.menu.show : t.menu.hide}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={!data.canStartOver || over.isPending}
          onClick={() => setAsking(true)}
        >
          <span className="flex flex-col">
            {t.menu.over}
            <small className="text-[11.5px] text-faint">{t.menu.overNote}</small>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {asking ? (
      <ConfirmDialog title={t.menu.overTitle} body={t.menu.overBody} confirm={t.menu.overDo} danger onClose={() => setAsking(false)} onConfirm={() => over.mutateAsync(scopeArgs())} />
    ) : null}
    </>
  );
}

function NextUp({ step }: { step: SetupStepRow | null }) {
  const { schoolId } = useActiveContext();
  if (!step) {
    return (
      <section className="rounded-[14px] bg-primary px-5 py-5 text-white">
        <h3 className="font-heading text-[21px] font-semibold">{t.allSet}</h3>
        <p className="mt-2 text-[13.5px] text-white/85">{t.allSetBody}</p>
      </section>
    );
  }
  const c = STEPS[step.key];
  // On a phone the row right below already offers it.
  return (
    <section className="hidden rounded-[14px] lg:block bg-[linear-gradient(160deg,#137A47,#0E6339)] px-5 py-5 text-white shadow-card">
      <div className="text-[11.5px] font-semibold tracking-[0.06em] text-white/70 uppercase">
        {t.nextUp}
        {c?.time ? ` · ${c.time}` : ""}
      </div>
      <h3 className="mt-1.5 font-heading text-[22px] leading-tight font-semibold">{c?.title ?? step.key}</h3>
      <p className="mt-2 text-[13.5px] text-white/85">{c?.why ?? step.fact}</p>
      <Link
        href={c?.act(step) ?? "/"}
        onClick={() => startGuide(schoolId, step.key)}
        className="mt-4 flex h-10 items-center justify-center gap-2 rounded-[10px] bg-white text-[14px] font-semibold text-primary-strong hover:bg-white/90"
      >
        {c?.cta ?? t.continue}
        <ArrowRightIcon className="size-4" aria-hidden />
      </Link>
      {SUPPORT ? (
        <p className="mt-3 text-center text-[12.5px] text-white/85">
          {t.stuck}{" "}
          <a className="font-semibold text-white underline" href={`https://wa.me/${SUPPORT}`} target="_blank" rel="noreferrer">
            {t.messageUs}
          </a>{" "}
          {t.onWhatsapp}
        </p>
      ) : null}
    </section>
  );
}

function Works({ steps, collecting }: { steps: SetupStepRow[]; collecting: boolean }) {
  const state = useMemo(() => new Map(steps.map((s) => [s.key, s.state])), [steps]);
  const ok = (keys: readonly string[]) => keys.every((k) => !state.has(k) || state.get(k) === "done" || state.get(k) === "def");
  return (
    <Card className="hidden px-[18px] py-4 lg:block">
      <h3 className="mb-3 text-sm font-semibold">{t.works}</h3>
      <ul className="flex flex-col gap-3">
        {t.worksRows.map((r) => {
          // One class billing is enough to take money, though the step waits for them all.
          const on = r.key === "fees" ? collecting : ok(r.req);
          const skipped = r.req.some((k) => state.get(k) === "skip");
          return (
            <li key={r.key} className="flex gap-2.5 text-[13px]">
              <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full", on ? "bg-primary-tint text-primary-strong" : "text-faint")}>
                {on ? <CheckIcon className="size-3" strokeWidth={2.5} aria-hidden /> : <LockIcon className="size-3" aria-hidden />}
              </span>
              <span>
                <span className={cn("block font-medium", !on && "text-ink-2")}>{r.label}</span>
                <span className="block text-xs text-muted-foreground">{on ? r.ok : skipped ? t.worksSkipped : r.needs}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function HubSkeleton() {
  return (
    <div className="mt-2.5 flex flex-col gap-4">
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-20 w-full rounded-[14px]" />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[72px] w-full rounded-[14px]" />
          ))}
        </div>
        <Skeleton className="h-60 w-full rounded-[14px]" />
      </div>
    </div>
  );
}
