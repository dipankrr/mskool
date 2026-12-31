"use client";

import Link from "@/components/link";
import { createContext, useContext, useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon } from "lucide-react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { isLowAttendance } from "@repo/contracts/parent-messages";

import { WhatsAppButton, useParentMessages } from "@/components/whatsapp";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useActiveContext } from "@/features/session/active-context";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "./copy";
import { Avatar, RingPct, STATUSES, addDaysIso, dayShort, type MarkStatus } from "./shared";

export type SheetStudent = { studentId: string; name: string; sectionId: string; sectionLabel: string };

const t = attendanceCopy.student;
const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });
const MONTH_SHORT = new Intl.DateTimeFormat(intlLocale, { month: monthStyle, timeZone: "UTC" });
const COLOR = Object.fromEntries(STATUSES.map((s) => [s.key, s.color])) as Record<MarkStatus, string>;

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
function monthEnd(start: string): string {
  const d = new Date(`${start}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}
function shiftMonth(start: string, n: number): string {
  const d = new Date(`${start}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 10);
}

/**
 * One student's attendance, opened from any name on the desk: the session's
 * official rate with each status counted, a month map, and month by month.
 * Same reads as the phone's student sheet (`summary`, `statusHistory`).
 */
export function StudentSheet({ student, onClose }: { student: SheetStudent | null; onClose: () => void }) {
  return (
    <Dialog open={student !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto p-0 sm:max-w-[560px]">{student ? <Body key={student.studentId} s={student} /> : null}</DialogContent>
    </Dialog>
  );
}

function Body({ s }: { s: SheetStudent }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const today = todayIso();
  const first = activeSession ? monthStart(activeSession.startDate) : monthStart(today);
  const last = monthStart(activeSession && activeSession.endDate < today ? activeSession.endDate : today);
  const [month, setMonth] = useState(last);

  const summary = trpc.attendance.summary.useQuery({ ...scopeArgs(), academicYearId: yearId, studentId: s.studentId }, { enabled: Boolean(yearId) });
  // The figure every other screen shows (ADR-081): counted from the day marking started.
  const roster = trpc.student.roster.useQuery(
    { ...scopeArgs(), academicYearId: yearId, sectionId: s.sectionId, view: "current", sort: "class", limit: 100 },
    { enabled: Boolean(yearId), staleTime: 60_000 },
  );
  const history = trpc.attendance.statusHistory.useQuery({ ...scopeArgs(), sectionId: s.sectionId, fromDate: month, toDate: monthEnd(month) });

  const rows = summary.data ?? [];
  const session = rows.find((r) => r.periodType === "annual") ?? null;
  const months = rows.filter((r) => r.periodType === "monthly").sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || (a.month ?? 0) - (b.month ?? 0));
  const inRoster = roster.data?.rows.find((r) => r.id === s.studentId);
  const pct = inRoster?.attendancePercent ?? null;
  const guardian = inRoster?.guardian;
  const { m, school } = useParentMessages();
  // Came on under 75% of the days marked: the message is about attendance.
  const text =
    isLowAttendance(inRoster?.attendanceDays)
      ? m?.lowAttendance({ parent: guardian?.name, child: s.name, school, ...inRoster.attendanceDays })
      : m?.hello({ parent: guardian?.name, child: s.name, school });
  const counts: Record<MarkStatus, number> = {
    present: session?.daysPresent ?? 0,
    late: session?.daysLate ?? 0,
    absent: session?.daysAbsent ?? 0,
    on_leave: session?.daysOnLeave ?? 0,
    half_day: session?.daysHalfDay ?? 0,
  };
  const marked = Object.values(counts).reduce((a, b) => a + b, 0);

  const marks = useMemo(() => new Map((history.data ?? []).filter((r) => r.studentId === s.studentId).map((r) => [r.date, r.status as MarkStatus])), [history.data, s.studentId]);
  const filled = useMemo(() => new Set((history.data ?? []).filter((r) => r.studentId === s.studentId && r.source === "totals").map((r) => r.date)), [history.data, s.studentId]);
  // Months before the first day on mskool were brought in, not marked here.
  const firstDay = activeSession?.onMskoolFrom ?? null;
  const cells = useMemo(() => {
    const out: (string | null)[] = [];
    const lead = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7;
    for (let i = 0; i < lead; i++) out.push(null);
    for (let d = month; d <= monthEnd(month); d = addDaysIso(d, 1)) out.push(d);
    return out;
  }, [month]);

  return (
    <div className="p-6">
      <div className="flex items-center gap-3 pr-8">
        <Avatar name={s.name} seed={s.studentId} size={44} />
        <div className="min-w-0">
          <DialogTitle className="truncate text-lg font-semibold">{s.name}</DialogTitle>
          <div className="text-[13px] text-muted-foreground">{s.sectionLabel} · {activeSession?.name}</div>
        </div>
        <WhatsAppButton digits={guardian?.whatsapp} name={guardian?.name} text={text} className="ml-auto" />
        <Link href={`/students/${s.studentId}`} className="first-of-type:ml-auto inline-flex items-center gap-1 text-[13px] font-semibold text-primary-strong hover:underline">
          {t.profile}
          <ExternalLinkIcon className="size-3.5" />
        </Link>
      </div>

      {summary.isLoading || roster.isLoading ? (
        <Skeleton className="mt-5 h-24 w-full" />
      ) : readFailed(summary, roster) ? (
        <LoadFailed of={[summary, roster]} className="mt-5 rounded-xl bg-sunk" />
      ) : (
        <div className="mt-5 grid grid-cols-[auto_1fr] items-center gap-5 rounded-xl bg-sunk p-4">
          <div>
            <RingPct pct={pct} className="font-heading text-[34px]" />
            <div className="text-xs text-muted-foreground">{marked ? t.soFar : t.none}</div>
          </div>
          <div>
            <div className="flex h-2 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
              {marked > 0 ? STATUSES.map((st) => <i key={st.key} className="block h-full" style={{ width: `${(counts[st.key] / marked) * 100}%`, background: COLOR[st.key] }} />) : null}
            </div>
            <div className="mt-2.5 grid grid-cols-5 gap-1 text-center">
              {STATUSES.map((st) => (
                <div key={st.key}>
                  <b className="block font-heading text-lg font-medium tabular-nums">{counts[st.key]}</b>
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                    <i className="size-2 rounded-full" style={{ background: COLOR[st.key] }} />
                    {st.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 flex items-center">
        <h3 className="text-sm font-semibold">{MONTH.format(new Date(`${month}T00:00:00Z`))}</h3>
        <div className="ml-auto flex gap-1">
          <button type="button" aria-label={t.prevMonth} disabled={month <= first} onClick={() => setMonth(shiftMonth(month, -1))} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-sunk disabled:opacity-35">
            <ChevronLeftIcon className="size-4" />
          </button>
          <button type="button" aria-label={t.nextMonth} disabled={month >= last} onClick={() => setMonth(shiftMonth(month, 1))} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-sunk disabled:opacity-35">
            <ChevronRightIcon className="size-4" />
          </button>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px] text-faint">
        {t.weekdays.map((w, i) => <span key={i}>{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`x${i}`} />;
          const st = marks.get(d);
          return (
            <span
              key={d}
              title={`${dayShort(d)}${st ? ` · ${STATUSES.find((x) => x.key === st)?.label}` : ""}${filled.has(d) ? ` · ${attendanceCopy.register.fromTotals}` : ""}`}
              className={cn("grid h-9 place-items-center rounded-md text-[12px] font-medium", st ? "text-white" : "bg-sunk text-faint", d > today && "opacity-40", st === "on_leave" && "text-ink-2", filled.has(d) && "opacity-60 outline-[1.5px] outline-offset-[-1.5px] outline-white/80 outline-dashed")}
              style={st ? { background: COLOR[st] } : undefined}
            >
              {Number(d.slice(8))}
            </span>
          );
        })}
      </div>
      {history.isLoading ? <p className="mt-2 text-xs text-muted-foreground">{t.loading}</p> : null}
      {filled.size ? <p className="mt-2 text-xs text-muted-foreground">{t.filledNote}</p> : null}

      {months.length ? (
        <div className="mt-5 grid gap-1.5">
          <h3 className="mb-1 text-sm font-semibold">{t.byMonth}</h3>
          {[...months].reverse().map((m) => {
            const n = m.daysPresent + m.daysLate + m.daysAbsent + m.daysOnLeave + m.daysHalfDay;
            if (n === 0) return null;
            const p = Math.round((m.daysAttended / n) * 100);
            const key = `${m.year}-${String(m.month).padStart(2, "0")}-01`;
            return (
              <button key={key} type="button" onClick={() => setMonth(key)} className={cn("grid grid-cols-[44px_1fr_190px_40px] items-center gap-3 rounded-lg px-1.5 py-1 text-left text-[13px] tabular-nums hover:bg-sunk", key === month && "bg-sunk")}>
                <span className="font-medium">{MONTH_SHORT.format(new Date(`${key}T00:00:00Z`))}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                  <i className="block h-full rounded-full" style={{ width: `${p}%`, background: p < 75 ? "var(--absent)" : "var(--present)" }} />
                </span>
                <span className="text-muted-foreground">
                  {t.days(m.daysAttended, n)}
                  {firstDay && key < firstDay ? <small className="ml-1.5 rounded bg-neutral-tint px-1 text-[10.5px] font-semibold text-neutral">{t.before}</small> : null}
                </span>
                <b className="text-right font-semibold">{p}%</b>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

const OpenContext = createContext<(s: SheetStudent) => void>(() => {});

/** Lets any name on the attendance desk open the student's sheet. */
export function StudentSheetProvider({ children }: { children: React.ReactNode }) {
  const [student, setStudent] = useState<SheetStudent | null>(null);
  return (
    <OpenContext.Provider value={setStudent}>
      {children}
      <StudentSheet student={student} onClose={() => setStudent(null)} />
    </OpenContext.Provider>
  );
}

export const useOpenStudent = () => useContext(OpenContext);
