"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowRightIcon, CalendarIcon, InfoIcon, MinusIcon, PlusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { SetupLayer, SetupLoadError, SetupNoSession, SetupSteps, Seg } from "../shared/ui";

import { startCopy as t } from "./copy";
import {
  answersToSave,
  clampIso,
  dayLabel,
  firstSessions,
  liveList,
  sessionName,
  viewOf,
  yearFrom,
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
  const { scopeArgs, has, sessions } = useActiveContext();
  const status = trpc.setup.status.useQuery(scopeArgs(), { enabled: has("academic_year:create"), staleTime: 60_000 });

  let body: ReactNode;
  if (status.isPending) body = <Loading />;
  else if (status.isError || !status.data) body = <SetupLoadError onRetry={() => void status.refetch()} message={status.error ? errorMessage(status.error) : null} />;
  // Sessions exist but none is running: that choice is made on the Sessions page.
  else if (!status.data.session && sessions.length > 0) body = <SetupNoSession />;
  else body = <Questions key={status.data.session?.id ?? "new"} status={status.data} session={status.data.session} />;

  return <SetupLayer width="max-w-[1280px]">{body}</SetupLayer>;
}

type Status = inferRouterOutputs<AppRouter>["setup"]["status"];
type Session = NonNullable<Status["session"]>;

/** A new school's first session, until the admin changes it. */
function firstSession(): Pick<Session, "name" | "startDate" | "endDate" | "onMskoolFrom"> {
  const { now } = firstSessions(todayIso());
  return { ...now, name: sessionName(now.startDate, now.endDate), onMskoolFrom: null };
}

function Questions({ status, session: running }: { status: Status; session: Session | null }) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const { scopeArgs, has } = useActiveContext();
  // A new school has no session yet: it is made here, with the answers.
  const fresh = running === null;
  const [draft, setDraft] = useState(firstSession);
  const session = running ?? draft;
  const either = fresh ? firstSessions(todayIso()) : null;
  // January to March: nothing is assumed until they say which session this is.
  const [picked, setPicked] = useState(!either?.other);
  const badDates = fresh && session.endDate <= session.startDate;
  const canWrite = has("school_settings:update") && (!fresh || has("academic_year:create"));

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
    // A school already marking or billing isn't starting today: `answered` covers it.
    clampIso(session.onMskoolFrom ?? (status.answered ? session.startDate : todayIso()), session.startDate, session.endDate),
  );
  const moveSession = (next: { startDate?: string; endDate?: string }) => {
    const dates = { startDate: draft.startDate, endDate: draft.endDate, ...next };
    setPicked(true);
    if (next.startDate) dates.endDate = yearFrom(next.startDate);
    setDraft((d) => ({ ...d, ...dates, name: sessionName(dates.startDate, dates.endDate) }));
    // Another session: its first day here is today again, or its own start.
    if (dates.endDate > dates.startDate) setFirstDay((x) => clampIso(next.startDate && x > todayIso() ? todayIso() : x, dates.startDate, dates.endDate));
  };
  const set = <K extends keyof StartAnswers>(key: K) => (value: NonNullable<StartAnswers[K]>) => setA((prev) => ({ ...prev, [key]: value }));

  const v = useMemo(() => {
    const view = viewOf(a, session.startDate, firstDay);
    return picked ? view : { ...view, left: view.left + 1 };
  }, [a, session.startDate, firstDay, picked]);
  const live = useMemo(() => liveList(a, v, session.startDate, firstDay), [a, v, session.startDate, firstDay]);
  const day = dayLabel(firstDay);
  // No classes yet: saving goes on to "What your school looks like" (the template).
  const noClasses = status.steps.find((step) => step.key === "session.classes")?.state !== "done";

  const createYear = trpc.academic.year.create.useMutation();
  const made = useRef(false);
  const save = trpc.setup.saveAnswers.useMutation({
    onSuccess: async () => {
      if (made.current) await Promise.all([utils.academic.year.invalidate(), utils.me.invalidate()]);
      await utils.setup.invalidate();
      router.push(noClasses ? "/setup/template" : "/setup");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const busy = save.isPending || createYear.isPending;
  const onSave = async () => {
    try {
      // Remembered, so trying again after a failed save doesn't make a second session.
      if (fresh && !made.current) {
        await createYear.mutateAsync({ ...scopeArgs(), data: { name: session.name.trim(), startDate: session.startDate, endDate: session.endDate } });
        made.current = true;
      }
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    save.mutate({
      ...scopeArgs(),
      answers: { ...answersToSave(a, v), template: stored.template },
      onMskoolFrom: v.savedFirstDay,
    });
  };

  return (
    <div className="grid w-full max-w-[1280px] grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-7 xl:grid-cols-[220px_minmax(0,1fr)_290px]">
      <SetupSteps
        current={1}
        after={
          <>
            {t.steps.after} <b className="font-semibold text-ink-2">{noClasses ? t.saveNext : t.save}</b>
            {t.steps.afterEnd}
          </>
        }
      />

      <Card className="px-5 py-6 sm:px-[30px] sm:py-7">
        <h1 className="mb-1.5 font-heading text-[28px] leading-[1.15] font-semibold tracking-[-.01em]">{t.title}</h1>
        <p className="mb-[22px] text-[14.5px] text-muted-foreground">{t.lead}</p>

        <fieldset disabled={!canWrite || busy} className="contents">
          <Sec n={1} title={t.session.heading} first>
            {either?.other ? (
              <Q title={t.session.which} hint={t.session.whichHint}>
                <Seg<string>
                  label={t.session.which}
                  value={picked ? draft.startDate : undefined}
                  onChange={(startDate) => moveSession({ startDate })}
                  options={[either.now, either.other].map((s) => ({ value: s.startDate, label: sessionName(s.startDate, s.endDate) }))}
                />
              </Q>
            ) : null}
            {fresh ? (
              <div className="grid gap-3.5 sm:grid-cols-2 sm:pl-8">
                <Field label={t.session.starts}>
                  <DayPicker label={t.session.starts} value={session.startDate} onChange={(startDate) => moveSession({ startDate })} />
                </Field>
                <Field label={t.session.ends} error={badDates ? t.session.endsEarly : undefined}>
                  <DayPicker label={t.session.ends} value={session.endDate} min={session.startDate} onChange={(endDate) => moveSession({ endDate })} />
                </Field>
                <Field label={t.session.name} hint={t.session.nameHint}>
                  <input
                    className={cn(boxClass, "outline-none focus:shadow-[inset_0_0_0_1.5px_var(--primary)]")}
                    aria-label={t.session.name}
                    value={session.name}
                    maxLength={20}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                  />
                </Field>
                <Field label={t.session.firstDay} hint={t.session.firstDayHint}>
                  <DayPicker label={t.session.pickDay} value={firstDay} min={session.startDate} max={session.endDate} onChange={setFirstDay} />
                </Field>
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 sm:pl-8">
                <Field label={t.session.running}>
                  <p className="pt-1 text-[14px]">
                    <b className="font-semibold">{session.name}</b>
                    <span className="block text-[13px] text-muted-foreground">
                      {dayLabel(session.startDate, true)} – {dayLabel(session.endDate, true)} ·{" "}
                      <Link href="/sessions" className={btn.link}>
                        {t.session.change}
                      </Link>
                    </span>
                  </p>
                </Field>
                <Field label={t.session.firstDay} hint={t.session.firstDayHint}>
                  <DayPicker label={t.session.pickDay} value={firstDay} min={session.startDate} max={session.endDate} onChange={setFirstDay} />
                </Field>
              </div>
            )}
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
              <Q stack title={t.gap.attendance} hint={t.gap.attendanceHint}>
                <Seg<AttendanceBefore>
                  label={t.gap.attendance}
                  value={v.attendance}
                  onChange={set("attendanceBefore")}
                  options={[
                    { value: "import", label: t.gap.attendanceOptions.import },
                    { value: "totals", label: t.gap.attendanceOptions.totals },
                    { value: "leave", label: t.gap.attendanceOptions.leave },
                    { value: "later", label: t.gap.attendanceOptions.later },
                  ]}
                />
              </Q>
              <Note>
                {v.attendance === "import" ? t.gap.importNote : v.attendance === "totals" ? t.gap.totalsNote : v.attendance === "leave" ? t.gap.leaveNote(day) : t.gap.laterNote}
              </Note>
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

        <div className="sticky bottom-0 z-[6] -mx-5 mt-2 -mb-6 flex flex-wrap items-center gap-2.5 rounded-b-[14px] border-t bg-card/95 px-5 py-4 backdrop-blur-[8px] sm:-mx-[30px] sm:-mb-7 sm:px-[30px]">
          <span className="min-w-0 flex-1 basis-52 text-[13px] text-muted-foreground" aria-live="polite">
            {!canWrite ? t.readOnly : badDates ? t.session.endsEarly : v.left > 0 ? t.left(v.left) : t.foot}
          </span>
          {canWrite ? (
            <button type="button" className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")} disabled={v.left > 0 || busy || badDates || session.name.trim().length < 4} onClick={() => void onSave()}>
              {busy ? t.saving : noClasses ? t.saveNext : t.save}
              <ArrowRightIcon aria-hidden />
            </button>
          ) : null}
        </div>
      </Card>

      <Card className="px-[18px] pt-[18px] pb-3.5 lg:col-start-2 xl:sticky xl:top-6 xl:col-start-auto">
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

function Q({ title, hint, sub, stack, children }: { title: string; hint?: string; sub?: boolean; stack?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid items-center gap-x-6 gap-y-2.5 py-3",
        stack ? "justify-items-start" : "md:grid-cols-[minmax(0,1fr)_auto]",
        sub ? "border-l-2 pl-4 sm:ml-8" : "sm:pl-8",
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
    <p className="-mt-1 mb-1 flex sm:ml-8 items-center gap-2 text-[12.5px] text-ink-2">
      <InfoIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span>{children}</span>
      {tag}
    </p>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-[12.5px] font-semibold text-ink-2">{label}</span>
      {children}
      {error ? <small className="mt-[5px] block text-xs text-danger">{error}</small> : hint ? <small className="mt-[5px] block text-xs text-muted-foreground">{hint}</small> : null}
    </div>
  );
}

const boxClass =
  "flex h-[38px] w-full items-center gap-2 rounded-[10px] bg-card px-3 text-[13.5px] font-medium whitespace-nowrap shadow-[inset_0_0_0_1px_var(--line-strong)]";

function DayPicker({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (iso: string) => void }) {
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
    <button type="button" onClick={open} aria-label={`${label}: ${dayLabel(value, true)}`} className={cn(boxClass, "relative text-left hover:bg-sunk disabled:hover:bg-card")}>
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
        onChange={(e) => e.target.value && onChange(clampIso(e.target.value, min ?? e.target.value, max ?? e.target.value))}
      />
    </button>
  );
}

function Loading() {
  return (
    <div className="grid w-full max-w-[1280px] grid-cols-[minmax(0,1fr)] items-start gap-7 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_290px]">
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
