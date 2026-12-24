"use client";

import { AlertTriangleIcon, CircleMinusIcon, InfoIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { WEEKDAYS, timedRows, type TimetableDay } from "@repo/contracts/timetable";

import { cn } from "@/lib/utils";

import { timingsCopy as c } from "./copy/timings";
import { DAYS, DAYS_LONG, clock, clockAp } from "./desk";
import { classNames, endOf, type Impact, type Week } from "./timings-math";
import { useTimetable, type TimetableBundle } from "./use-timetable";

// ── One colour per timing, so a shift is known at a glance ─────────────────

const TONES: readonly [bar: string, ink: string, tint: string][] = [
  ["#BFE3CF", "#0B6B3A", "#EAF6EF"], ["#C6DAF9", "#1B4F9C", "#ECF3FE"], ["#DACFF8", "#5B3AA8", "#F3EFFD"], ["#B9E4EE", "#0B586F", "#E6F5F9"],
  ["#F6CBD8", "#95284F", "#FDEFF3"], ["#D3E5AC", "#445D0E", "#F2F8E4"], ["#CDD5E1", "#3E4E67", "#F0F3F7"],
];
export const toneOf = (i: number) => {
  const [bar, ink, tint] = TONES[Math.max(0, i) % TONES.length]!;
  return { "--bar": bar, "--ink": ink, "--tint": tint } as React.CSSProperties;
};

// ── Drawn days ─────────────────────────────────────────────────────────────

export type Range = readonly [number, number];
export function rangeOf(days: readonly (TimetableDay | null)[]): Range {
  const on = days.filter((d): d is TimetableDay => d !== null);
  if (on.length === 0) return [480, 840];
  return [Math.min(...on.map((d) => d.start)), Math.max(...on.map(endOf))];
}

/** A day as blocks on a clock: periods numbered, breaks hatched. */
export function DayBar({ day, range, numbers = true, className }: { day: TimetableDay | null; range: Range; numbers?: boolean; className?: string }) {
  const [lo, hi] = range;
  const x = (m: number) => ((m - lo) / Math.max(1, hi - lo)) * 100;
  return (
    <span className={cn("relative block h-6", className)} aria-hidden>
      {timedRows(day).map((r, i) => (
        <span
          key={i}
          title={`${r.k === "B" ? r.name : c.period(r.period! + 1)}, ${c.range(clock(r.a), clockAp(r.b))}`}
          style={{ left: `${x(r.a)}%`, width: `calc(${x(r.b) - x(r.a)}% - 2px)` }}
          className={cn(
            "absolute inset-y-0 grid place-items-center overflow-hidden rounded-[5px] text-[11.5px] font-semibold tabular-nums transition-[left,width] duration-200 motion-reduce:transition-none",
            r.k === "B"
              ? "bg-[repeating-linear-gradient(135deg,#D5DBE5_0_3px,transparent_3px_7px)]"
              : "bg-[var(--bar)] text-[var(--ink)]",
          )}
        >
          {numbers && r.k === "P" ? r.period! + 1 : null}
        </span>
      ))}
    </span>
  );
}

/** The week on one clock. Picked days are tinted together: that is what an edit changes. */
export function WeekBars({ days, picked = [], onPick, range = rangeOf(days), tall }: { days: Week; picked?: readonly number[]; onPick?: (weekday: number) => void; range?: Range; tall?: boolean }) {
  return (
    <div>
      <div className="grid">
        {WEEKDAYS.map((d) => {
          const day = days[d] ?? null;
          const on = picked.includes(d);
          const body = (
            <>
              <span className={cn("text-left text-[13px] font-semibold", !day && !on && "text-muted-foreground")}>{DAYS[d]}</span>
              {day ? <DayBar day={day} range={range} className={cn(tall && "h-7")} /> : <span className={cn("flex h-6 items-center text-left text-[13px] text-faint", tall && "h-7")}>{c.noSchool}</span>}
              <span className="text-right text-[12.5px] text-muted-foreground tabular-nums">{day ? clock(endOf(day)) : ""}</span>
            </>
          );
          const row = cn("grid w-full grid-cols-[46px_1fr_38px] items-center gap-2.5 px-2.5 py-[7px]", tall && "py-1.5");
          if (!onPick) return <div key={d} className={row}>{body}</div>;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              aria-label={`${DAYS_LONG[d]}, ${day ? c.range(clockAp(day.start), clockAp(endOf(day))) : c.noSchool}`}
              onClick={() => onPick(d)}
              className={cn(
                row,
                "outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
                on ? "bg-[var(--tint)] text-[var(--ink)]" : "rounded-[10px] hover:bg-sunk",
                on && !picked.includes(d - 1) && "rounded-t-[10px]",
                on && !picked.includes(d + 1) && "rounded-b-[10px]",
              )}
            >
              {body}
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between pr-[58px] pl-[66px] text-xs text-muted-foreground tabular-nums">
        <span>{clockAp(range[0])}</span>
        <span>{clockAp(range[1])}</span>
      </div>
    </div>
  );
}

// ── Picking classes ────────────────────────────────────────────────────────

type Section = TimetableBundle["sections"][number];
export type Place = { here: true } | { here: false; name: string | null; tone: React.CSSProperties | null };

/** Every class with its sections as letters: filled when here, underlined in the other shift's colour when there. */
export function ClassPicker({ sections, place, onToggle }: { sections: readonly Section[]; place: (sectionId: string) => Place; onToggle: (sectionIds: string[]) => void }) {
  const classes = useMemo(() => {
    const out = new Map<string, Section[]>();
    for (const s of sections) out.set(s.classId, [...(out.get(s.classId) ?? []), s]);
    return [...out.values()];
  }, [sections]);
  return (
    <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
      {classes.map((list) => (
        <div key={list[0]!.classId} role="group" aria-label={list[0]!.className} className="flex items-center gap-1">
          <button
            type="button"
            title={c.wholeClass(list[0]!.className)}
            onClick={() => onToggle(list.map((s) => s.id))}
            className="mr-0.5 rounded-md text-[13px] font-semibold outline-none hover:text-primary-strong hover:underline focus-visible:ring-2 focus-visible:ring-primary"
          >
            {list[0]!.className}
          </button>
          {list.map((s) => {
            const p = place(s.id);
            const full = `${s.className} ${s.name}`;
            const say = p.here ? c.here(full) : p.name ? c.nowOn(full, p.name) : c.noneYet(full);
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={p.here}
                aria-label={say}
                title={say}
                onClick={() => onToggle([s.id])}
                style={p.here ? undefined : (p.tone ?? undefined)}
                className={cn(
                  "relative h-7 min-w-7 rounded-lg px-1.5 text-[13px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                  p.here ? "bg-[var(--bar)] text-[var(--ink)]" : "bg-neutral-tint text-muted-foreground hover:bg-[#E4E7EC] hover:text-foreground",
                )}
              >
                {s.name}
                {!p.here && p.tone ? <span className="absolute inset-x-1.5 bottom-0.5 h-[3px] rounded-full bg-[var(--ink)] opacity-70" /> : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ── What a change does ─────────────────────────────────────────────────────

/** Said before saving: lessons that lose their period, new clashes, days that stay their own. */
export function ImpactNotes({ impact, className }: { impact: Impact; className?: string }) {
  const { bundle, ownerName, teacher } = useTimetable();
  const [open, setOpen] = useState(false);
  const { lost, kept, lostIn, clashes, own } = impact;
  if (!lost && clashes.length === 0 && own.length === 0) return null;
  const line = "flex items-start gap-2 [&>svg]:mt-[3px] [&>svg]:size-3.5 [&>svg]:shrink-0";
  return (
    <div role="status" className={cn("grid gap-1 text-[13px] leading-5", className)}>
      {lost ? (
        <p className={line}>
          <CircleMinusIcon className="text-danger" />
          <span><b className="font-semibold">{c.lost(lost, c.list(classNames(bundle.sections, lostIn), 3))}</b>{kept ? <span className="text-muted-foreground"> {c.comeBack}</span> : null}</span>
        </p>
      ) : null}
      {clashes.length ? (
        <div className={line}>
          <AlertTriangleIcon className="text-danger" />
          <div className="min-w-0">
            <b className="font-semibold text-danger">{c.clashes(clashes.length)}</b>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-2 font-semibold text-ink-2 underline underline-offset-2 hover:text-foreground">{open ? c.hide : c.show}</button>
            {open ? (
              <ul className="mt-0.5 max-h-24 overflow-y-auto text-ink-2">
                {clashes.map((x, i) => <li key={i}>{c.clash(teacher(x.staffId)?.name ?? "", DAYS[x.weekday]!, ownerName(x.first.ownerId), ownerName(x.second.ownerId))}</li>)}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
      {own.map(({ weekday, sectionIds }) => (
        <p key={weekday} className={cn(line, "text-muted-foreground")}>
          <InfoIcon />
          <span>{c.keepsOwn(DAYS_LONG[weekday]!, c.list(classNames(bundle.sections, sectionIds), 3), sectionIds.length > 1)}</span>
        </p>
      ))}
    </div>
  );
}

/** Text with the matching colour dot in front of it. */
export function ToneDot({ tone }: { tone: React.CSSProperties }) {
  return <span aria-hidden style={tone} className="size-2.5 shrink-0 rounded-full bg-[var(--ink)]" />;
}
