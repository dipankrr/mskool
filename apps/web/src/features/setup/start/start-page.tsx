"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowRightIcon, CalendarIcon, InfoIcon, MessageSquareIcon, MinusIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Card, Skeleton, Tag, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { copy } from "@/lib/copy";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { startCopy as t } from "./copy";
import {
  answersToSave,
  clampIso,
  dayLabel,
  liveList,
  viewOf,
  type AttendanceBefore,
  type Owe,
  type StartAnswers,
  type TermOneMarks,
  type YesNo,
} from "./logic";

/**
 * FIRST LOGIN of the school setup hub (ADR-087). Mockup:
 * docs/design/web/prototype/setup-v4.html, frame "start".
 *
 * One job and nothing else to click, so the screen covers the desk shell, as
 * in the mockup. Facts, not "start or partway": the session, the first day on
 * mskool, money from before, and (only when the first day is after the session
 * start) attendance and exams before it. The list on the right shows what each
 * answer adds. Saving goes to the hub.
 */
export function StartPage() {
  const { scopeArgs, has } = useActiveContext();
  const status = trpc.setup.status.useQuery(scopeArgs(), { enabled: has("academic_year:create"), staleTime: 60_000 });

  let body: ReactNode;
  if (status.isPending) body = <Loading />;
  else if (status.isError || !status.data) body = <LoadError onRetry={() => void status.refetch()} message={status.error ? errorMessage(status.error) : null} />;
  else if (!status.data.session) body = <NoSession />;
  else body = <Questions key={status.data.session.id} status={status.data} session={status.data.session} />;

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-background">
      <div className="flex min-h-full flex-col items-center px-6 pt-9 pb-10">
        <Brand />
        {body}
      </div>
    </div>
  );
}

type Status = inferRouterOutputs<AppRouter>["setup"]["status"];
type Session = NonNullable<Status["session"]>;

function Brand() {
  const { schools, schoolId, me, membership } = useActiveContext();
  const school = schools.find((s) => s.id === schoolId)?.name ?? "";
  const roleKey = membership.roleTypes[0];
  const roleNames = copy.staff.roles as Record<string, string>;
  const role = roleKey ? (roleNames[roleKey] ?? roleKey.replaceAll("_", " ")) : "";
  return (
    <div className="mb-7 flex w-full max-w-[1280px] items-center gap-2.5">
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-primary font-heading text-[15px] font-semibold tracking-[.02em] text-white">
        {initials(school)}
      </span>
      <b className="font-semibold">{school}</b>
      <span className="ml-auto flex items-center gap-3.5">
        <a className={btn.ghostSm} href={t.messageUsHref}>
          <MessageSquareIcon aria-hidden />
          {t.messageUs}
        </a>
        <span className="text-[13px] text-muted-foreground">
          {me.user.name}
          {role ? ` · ${role}` : ""}
        </span>
      </span>
    </div>
  );
}

function Questions({ status, session }: { status: Status; session: Session }) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const { scopeArgs, has } = useActiveContext();
  const canWrite = has("school_settings:update");

  const stored = status.answers;
  const [a, setA] = useState<StartAnswers>(() => ({
    oldDues: stored.oldDues,
    feesCollected: stored.feesCollected,
    paidAhead: stored.paidAhead,
    attendanceBefore: stored.attendanceBefore,
    examHeld: stored.examHeld,
    termOneMarks: stored.termOneMarks,
  }));
  const [firstDay, setFirstDay] = useState(() =>
    clampIso(session.onMskoolFrom ?? (status.answered ? session.startDate : todayIso()), session.startDate, session.endDate),
  );
  const set = <K extends keyof StartAnswers>(key: K) => (value: NonNullable<StartAnswers[K]>) => setA((prev) => ({ ...prev, [key]: value }));

  const v = useMemo(() => viewOf(a, session.startDate, firstDay), [a, session.startDate, firstDay]);
  const live = useMemo(() => liveList(a, v, session.startDate, firstDay), [a, v, session.startDate, firstDay]);
  const day = dayLabel(firstDay);

  const save = trpc.setup.saveAnswers.useMutation({
    onSuccess: async () => {
      await utils.setup.invalidate();
      router.push("/setup");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const onSave = () =>
    save.mutate({
      ...scopeArgs(),
      answers: { ...answersToSave(a, v), template: stored.template },
      onMskoolFrom: v.savedFirstDay,
    });

  return (
    <div className="grid w-full max-w-[1280px] grid-cols-[220px_minmax(0,1fr)_290px] items-start gap-7">
      <StepsAside />

      <Card className="px-[30px] py-7">
        <h1 className="mb-1.5 font-heading text-[28px] leading-[1.15] font-semibold tracking-[-.01em]">{t.title}</h1>
        <p className="mb-[22px] text-[14.5px] text-muted-foreground">{t.lead}</p>

        <fieldset disabled={!canWrite || save.isPending} className="contents">
          <Sec n={1} title={t.session.heading} first>
            <div className="grid grid-cols-3 gap-3.5 pl-8">
              <Field label={t.session.name}>
                <Box>{session.name}</Box>
              </Field>
              <Field label={t.session.runs}>
                <Box>
                  {dayLabel(session.startDate, true)} – {dayLabel(session.endDate, true)}
                  <CalendarIcon className="ml-auto size-[15px] text-muted-foreground" aria-hidden />
                </Box>
              </Field>
              <Field label={t.session.firstDay} hint={t.session.firstDayHint}>
                <DayPicker value={firstDay} min={session.startDate} max={session.endDate} onChange={setFirstDay} />
              </Field>
            </div>
          </Sec>

          <Sec n={2} title={t.money.heading}>
            <Q title={t.money.owe} hint={t.money.oweHint(day)}>
              <Seg<Owe>
                label={t.money.owe}
                value={a.oldDues}
                onChange={set("oldDues")}
                options={[
                  { value: "yes", label: t.money.oweOptions.yes },
                  { value: "no", label: t.money.oweOptions.no },
                  { value: "unsure", label: t.money.oweOptions.unsure },
                ]}
              />
            </Q>
            <Q title={t.money.collected(session.name)} hint={t.money.collectedHint}>
              <Seg<YesNo> label={t.money.collected(session.name)} value={a.feesCollected} onChange={set("feesCollected")} options={yesNo} />
            </Q>
            {a.feesCollected === "yes" ? (
              <Q sub title={t.money.ahead(day)} hint={t.money.aheadHint}>
                <Seg<YesNo> label={t.money.ahead(day)} value={a.paidAhead} onChange={set("paidAhead")} options={yesNo} />
              </Q>
            ) : null}
          </Sec>

          {v.gap ? (
            <Sec n={3} title={t.gap.heading(day)} meta={t.gap.days(v.gapDays)}>
              <Q title={t.gap.attendance} hint={t.gap.attendanceHint}>
                <Seg<AttendanceBefore>
                  label={t.gap.attendance}
                  value={v.attendance}
                  onChange={set("attendanceBefore")}
                  options={[
                    { value: "mark", label: t.gap.attendanceOptions.mark },
                    { value: "totals", label: t.gap.attendanceOptions.totals },
                    { value: "leave", label: t.gap.attendanceOptions.leave },
                  ]}
                />
              </Q>
              {v.attendance === "mark" ? <Note>{t.gap.markNote(dayLabel(session.startDate))}</Note> : null}
              {v.attendance === "totals" ? (
                <Note tag={<Tag tone="cau">{t.gap.nextRelease}</Tag>}>{t.gap.totalsNote}</Note>
              ) : null}
              <Q title={t.gap.exams}>
                <Seg<YesNo>
                  label={t.gap.exams}
                  value={a.examHeld}
                  onChange={set("examHeld")}
                  options={[
                    { value: "yes", label: t.gap.examOptions.yes },
                    { value: "no", label: t.gap.examOptions.no },
                  ]}
                />
              </Q>
              {a.examHeld === "yes" ? (
                <Q sub title={t.gap.marks} hint={t.gap.marksHint}>
                  <Seg<TermOneMarks>
                    label={t.gap.marks}
                    value={a.termOneMarks}
                    onChange={set("termOneMarks")}
                    options={[
                      { value: "now", label: t.gap.marksOptions.now },
                      { value: "later", label: t.gap.marksOptions.later },
                      { value: "never", label: t.gap.marksOptions.never },
                    ]}
                  />
                </Q>
              ) : null}
            </Sec>
          ) : null}
        </fieldset>

        <div className="mt-2 flex items-center gap-2.5 border-t pt-[18px]">
          <span className="text-[13px] text-muted-foreground">
            {!canWrite ? t.readOnly : v.left > 0 ? t.left(v.left) : t.foot}
          </span>
          <span className="flex-1" />
          {canWrite ? (
            <button type="button" className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")} disabled={v.left > 0 || save.isPending} onClick={onSave}>
              {save.isPending ? t.saving : t.save}
              <ArrowRightIcon aria-hidden />
            </button>
          ) : null}
        </div>
      </Card>

      <Card className="sticky top-6 px-[18px] pt-[18px] pb-3.5">
        <h4 className="mb-3 text-xs font-semibold tracking-[.05em] text-muted-foreground uppercase">{t.live.heading}</h4>
        <ul className="flex flex-col gap-[11px]" aria-live="polite">
          {live.map((item) => (
            <li key={item.key} className="flex animate-in items-start gap-2.5 text-[13px] fade-in slide-in-from-bottom-1 duration-250">
              <span
                className={cn(
                  "mt-px grid size-5 shrink-0 place-items-center rounded-full",
                  item.adds ? "bg-primary-tint text-primary-strong" : "bg-neutral-tint text-muted-foreground",
                )}
                aria-hidden
              >
                {item.adds ? <PlusIcon className="size-[13px]" strokeWidth={2.4} /> : <MinusIcon className="size-[13px]" strokeWidth={2.4} />}
              </span>
              <span>
                <b className={cn("block", item.adds ? "font-semibold" : "font-medium text-ink-2")}>{item.title}</b>
                <small className="block text-xs text-muted-foreground">{item.hint}</small>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3.5 border-t pt-3 text-xs text-faint">{t.live.foot}</div>
      </Card>
    </div>
  );
}

const yesNo = [
  { value: "yes", label: t.yes },
  { value: "no", label: t.no },
] as const;

function StepsAside() {
  return (
    <aside className="sticky top-6">
      <h2 className="mb-1.5 font-heading text-[22px] leading-[1.2] font-semibold">{t.steps.title}</h2>
      <p className="mb-5 text-[13.5px] text-muted-foreground">{t.steps.lead}</p>
      <ol className="flex flex-col gap-1 text-sm">
        <li className="flex items-center gap-2.5 rounded-[10px] bg-card px-2.5 py-2 font-medium shadow-card">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-white">1</span>
          {t.steps.now}
        </li>
        {[t.steps.school, t.steps.draft].map((label, i) => (
          <li key={label} className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 font-medium text-faint">
            <span className="grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold shadow-[inset_0_0_0_1.5px_var(--border)]">
              {i + 2}
            </span>
            <span className="min-w-0">
              {label}
              <small className="block text-[11.5px] font-medium">{t.steps.comingNext}</small>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-[18px] rounded-xl bg-sunk p-3 text-[12.5px] text-muted-foreground">
        {t.steps.after} <b className="font-semibold text-ink-2">{t.steps.afterButton}</b>.
      </div>
    </aside>
  );
}

function Sec({ n, title, meta, first, children }: { n: number; title: string; meta?: string; first?: boolean; children: ReactNode }) {
  return (
    <section className={cn(first ? "pt-1 pb-2" : "border-t pt-[22px] pb-2")}>
      <div className="mb-2.5 flex items-center gap-2.5">
        <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-foreground text-[11.5px] font-semibold text-white">{n}</span>
        <h4 className="text-[14.5px] font-semibold">{title}</h4>
        {meta ? <span className="text-[12.5px] text-faint">{meta}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Q({ title, hint, sub, children }: { title: string; hint?: string; sub?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 py-3",
        sub ? "ml-8 border-l-2 pl-4" : "pl-8",
      )}
    >
      <div>
        <b className="block text-sm font-semibold">{title}</b>
        {hint ? <small className="mt-0.5 block text-[12.5px] text-muted-foreground">{hint}</small> : null}
      </div>
      {children}
    </div>
  );
}

function Note({ tag, children }: { tag?: ReactNode; children: ReactNode }) {
  return (
    <p className="-mt-1 mb-1 ml-8 flex items-center gap-2 text-[12.5px] text-ink-2">
      <InfoIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span>{children}</span>
      {tag}
    </p>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-[12.5px] font-semibold text-ink-2">{label}</span>
      {children}
      {hint ? <small className="mt-[5px] block text-xs text-muted-foreground">{hint}</small> : null}
    </div>
  );
}

const boxClass =
  "flex h-[38px] w-full items-center gap-2 rounded-[10px] bg-card px-3 text-[13.5px] font-medium whitespace-nowrap shadow-[inset_0_0_0_1px_var(--line-strong)]";

function Box({ children }: { children: ReactNode }) {
  return <div className={boxClass}>{children}</div>;
}

function DayPicker({ value, min, max, onChange }: { value: string; min: string; max: string; onChange: (iso: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const open = () => {
    const el = input.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  };
  return (
    <button type="button" onClick={open} aria-label={t.session.pickDay} className={cn(boxClass, "relative text-left hover:bg-sunk disabled:hover:bg-card")}>
      {dayLabel(value, true)}
      <CalendarIcon className="ml-auto size-[15px] text-muted-foreground" aria-hidden />
      <input
        ref={input}
        type="date"
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-0 opacity-0"
        value={value}
        min={min}
        max={max}
        onChange={(e) => e.target.value && onChange(clampIso(e.target.value, min, max))}
      />
    </button>
  );
}

/** The mockup's segmented switch (`.seg`): a little larger than the Fees desk's. */
function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | undefined;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-[11px] bg-[#ECEEF3] p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-8 rounded-lg px-[13px] text-[13.5px] font-medium whitespace-nowrap text-ink-2",
            o.value === value && "bg-card font-semibold text-foreground shadow-[0_1px_2px_rgb(16_24_40/0.1)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function NoSession() {
  return (
    <Card className="w-full max-w-[520px] px-[30px] py-7">
      <h1 className="mb-1.5 font-heading text-[24px] leading-[1.15] font-semibold">{t.noSession.title}</h1>
      <p className="mb-5 text-[14px] text-muted-foreground">{t.noSession.body}</p>
      <Link href="/sessions" className={btn.pri}>
        {t.noSession.action}
        <ArrowRightIcon aria-hidden />
      </Link>
    </Card>
  );
}

function LoadError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <Card className="w-full max-w-[520px] px-[30px] py-7">
      <h1 className="mb-1.5 font-heading text-[22px] font-semibold">{t.loadError}</h1>
      {message ? <p className="mb-5 text-[14px] text-muted-foreground">{message}</p> : null}
      <button type="button" className={btn.sec} onClick={onRetry}>
        {t.retry}
      </button>
    </Card>
  );
}

function Loading() {
  return (
    <div className="grid w-full max-w-[1280px] grid-cols-[220px_minmax(0,1fr)_290px] items-start gap-7">
      <div className="space-y-3">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <Card className="space-y-4 px-[30px] py-7">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </Card>
      <Card className="space-y-3 p-[18px]">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </Card>
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}
