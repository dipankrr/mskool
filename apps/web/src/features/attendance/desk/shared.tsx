"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";

import { useRef } from "react";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { intlLocale, monthStyle } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "./copy";

type Out = inferRouterOutputs<AppRouter>;
export type SectionDay = Out["home"]["attendanceToday"]["sections"][number];
export type DayListRow = Out["attendance"]["dayList"][number];
export type MarkStatus = DayListRow["status"];

const s = attendanceCopy.status;

/** The five marks, in the order every screen shows them. */
export const STATUSES: readonly { key: MarkStatus; label: string; short: string; color: string }[] = [
  { key: "present", label: s.present, short: "P", color: "var(--present)" },
  { key: "late", label: s.late, short: "L", color: "var(--late)" },
  { key: "absent", label: s.absent, short: "A", color: "var(--absent)" },
  { key: "on_leave", label: s.onLeave, short: "Lv", color: "#C8CDD5" },
  { key: "half_day", label: s.halfDay, short: "½", color: "var(--ink-2)" },
];

export const statusLabel = (key: MarkStatus) => STATUSES.find((x) => x.key === key)?.label ?? key;

/** Counts in STATUSES order. */
export function countsList(c: SectionDay["counts"]): number[] {
  return [c.present, c.late, c.absent, c.onLeave, c.halfDay];
}

/** Present (and late, which counts by default) out of those marked. */
export function attendedPct(c: SectionDay["counts"], lateCounts = true): number | null {
  const marked = c.present + c.late + c.absent + c.onLeave + c.halfDay;
  if (marked === 0) return null;
  return ((c.present + (lateCounts ? c.late : 0)) / marked) * 100;
}

export function sumCounts(list: readonly SectionDay["counts"][]): SectionDay["counts"] {
  return list.reduce(
    (a, c) => ({
      present: a.present + c.present,
      late: a.late + c.late,
      absent: a.absent + c.absent,
      onLeave: a.onLeave + c.onLeave,
      halfDay: a.halfDay + c.halfDay,
    }),
    { present: 0, late: 0, absent: 0, onLeave: 0, halfDay: 0 },
  );
}

export const sectionLabel = (className: string, sectionName: string) => `${className} ${sectionName}`;

/** Green at 92 and up, ink at 85 and up, amber below. */
export function pctTone(pct: number): string {
  return pct >= 92 ? "text-primary-strong" : pct >= 85 ? "text-foreground" : "text-caution";
}

/**
 * A ring split by status (present, late, absent, leave, half day). With no
 * counts it draws an empty dashed amber ring: not marked yet.
 */
export function StatusRing({
  counts,
  size,
  stroke = 3.5,
  children,
  className,
}: {
  counts: SectionDay["counts"] | null;
  size: number;
  stroke?: number;
  children?: React.ReactNode;
  className?: string;
}) {
  const r = 18 - stroke / 2 - 0.25;
  const c = 2 * Math.PI * r;
  const values = counts ? countsList(counts) : [];
  const total = values.reduce((a, v) => a + v, 0);
  let offset = 0;
  return (
    <span className={cn("relative inline-grid shrink-0 place-items-center", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" style={{ width: size, height: size }} aria-hidden>
        {total === 0 ? (
          <circle cx="18" cy="18" r={r} fill="none" stroke="#F0C77A" strokeWidth={stroke} strokeDasharray="3 3" />
        ) : (
          <>
            <circle cx="18" cy="18" r={r} fill="none" stroke="#EEF0F3" strokeWidth={stroke} />
            {values.map((v, i) => {
              if (!v) return null;
              const len = (c * v) / total;
              const seg = (
                <circle
                  key={STATUSES[i]!.key}
                  cx="18"
                  cy="18"
                  r={r}
                  fill="none"
                  stroke={STATUSES[i]!.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${Math.max(len - (values.filter(Boolean).length > 1 ? 0.8 : 0), 0.4)} ${c}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return seg;
            })}
          </>
        )}
      </svg>
      <span className="relative text-center leading-none">{children}</span>
    </span>
  );
}

/** "94%" with a small percent sign, for inside a ring. */
export function RingPct({ pct, className }: { pct: number | null; className?: string }) {
  if (pct === null) return <span className={cn("font-semibold text-caution", className)}>–</span>;
  return (
    <span className={cn("font-semibold tracking-tight", pctTone(pct), className)}>
      {Math.round(pct)}
      <small className="ml-px text-[0.7em]">%</small>
    </span>
  );
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

const AVATAR = [
  "bg-area-students-tint text-area-students",
  "bg-[#F1ECFD] text-[#6941C6]",
  "bg-area-exams-tint text-area-exams",
  "bg-area-fees-tint text-area-fees",
  "bg-primary-tint text-primary-strong",
];

export function Avatar({ name, seed, size = 30 }: { name: string; seed: string; size?: number }) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full text-[11px] font-semibold", AVATAR[Math.abs(h) % AVATAR.length])}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

const TIME = new Intl.DateTimeFormat(intlLocale, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
export const timeOf = (iso: string) => TIME.format(new Date(iso)).toLowerCase().replace(" ", " ");

const DAY_LONG = new Intl.DateTimeFormat(intlLocale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const DAY_SHORT = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });
const WEEKDAY_SHORT = new Intl.DateTimeFormat(intlLocale, { weekday: "short", day: "numeric", month: monthStyle, timeZone: "UTC" });
export const dayLong = (iso: string) => DAY_LONG.format(new Date(`${iso}T00:00:00Z`));
export const dayShort = (iso: string) => DAY_SHORT.format(new Date(`${iso}T00:00:00Z`));
export const dayWeekShort = (iso: string) => WEEKDAY_SHORT.format(new Date(`${iso}T00:00:00Z`));

/** Why there is no school: the calendar's own words, or the day is outside the session. */
export function offWords(day: { reason: string | null; outside?: { when: "before" | "after"; day: string } }): string | null {
  if (!day.outside) return day.reason;
  const t = attendanceCopy.today;
  return day.outside.when === "before" ? t.startsOn(dayShort(day.outside.day)) : t.endedOn(dayShort(day.outside.day));
}

export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Back, the day (click to pick any date), forward. Never past `max`. */
export function DayNav({ date, max, today = max, onChange }: { date: string; max: string; /** When days after today can be picked too. */ today?: string; onChange: (iso: string) => void }) {
  const t = attendanceCopy.today;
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
    <div className="inline-flex h-[38px] items-center rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--line-strong)]">
      <button type="button" className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground" aria-label={t.prevDay} onClick={() => onChange(addDaysIso(date, -1))}>
        <ChevronLeftIcon className="size-4" />
      </button>
      <button type="button" onClick={open} aria-label={t.pickDay} className="relative flex h-[38px] min-w-[120px] items-center justify-center gap-1.5 px-1.5 font-semibold hover:text-primary-strong">
        <CalendarIcon className="size-4 text-muted-foreground" />
        {date === today ? `${t.today}, ${dayShort(date)}` : max === today ? dayShort(date) : dayWeekShort(date)}
        <input ref={input} type="date" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-0 opacity-0" value={date} max={max} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </button>
      <button type="button" className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground disabled:opacity-35" aria-label={t.nextDay} disabled={date >= max} onClick={() => onChange(addDaysIso(date, 1))}>
        <ChevronRightIcon className="size-4" />
      </button>
    </div>
  );
}
