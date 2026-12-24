"use client";

import type { PlacedLesson } from "@repo/contracts/timetable";

import { cn } from "@/lib/utils";

import { viewsCopy as c } from "./copy/views";
import { DAYS, DAYS_LONG, clock, clockAp } from "./desk";
import { lanes } from "./views-logic";
import { useWords } from "./views-parts";

export type WeekDay = { weekday: number; lessons: PlacedLesson[]; free: { a: number; b: number }[] };

/** One teacher's week by the clock, so shifts with different period times sit true to each other. */
export function TeacherWeek({ days, lo, hi, bad, today, print, onOpen }: {
  days: WeekDay[];
  lo: number;
  hi: number;
  bad: ReadonlySet<string>;
  today: number | null;
  print?: boolean;
  onOpen?: (lesson: PlacedLesson) => void;
}) {
  const w = useWords();
  const y = (m: number) => `${((m - lo) / (hi - lo)) * 100}%`;
  const hours: number[] = [];
  for (let m = Math.ceil(lo / 60) * 60; m <= hi; m += 60) hours.push(m);
  const cols = { gridTemplateColumns: `58px repeat(${days.length}, minmax(0, 1fr))` };
  return (
    <div>
      <div className="grid gap-x-1.5" style={cols}>
        <span />
        {days.map((d) => (
          <div key={d.weekday} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 px-1 pb-2">
            <span className={cn("font-heading text-[15px] font-semibold", d.weekday === today && "text-primary-strong underline decoration-2 underline-offset-4")}>{DAYS[d.weekday]}</span>
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {d.lessons.length ? `${d.lessons.length}${d.free.length ? ` · ${c.teacher.dayFree(d.free.length)}` : ""}` : c.teacher.dayOff}
            </span>
          </div>
        ))}
      </div>
      <div
        className={cn("relative grid gap-x-1.5", print ? "h-[158mm]" : "h-[max(calc(100vh-var(--above)),var(--least))]")}
        style={{ ...cols, "--above": "386px", "--least": `${Math.round((hi - lo) * 1.05)}px` } as React.CSSProperties}
      >
        <div className="relative">
          {hours.map((m) => <span key={m} className="absolute right-1.5 -translate-y-1/2 text-[11.5px] whitespace-nowrap text-muted-foreground tabular-nums" style={{ top: y(m) }}>{clockAp(m)}</span>)}
        </div>
        {days.map((d) => (
          <div key={d.weekday} role="group" aria-label={DAYS_LONG[d.weekday]} className="relative rounded-lg bg-sunk">
            {hours.map((m) => (m > lo && m < hi ? <i key={m} aria-hidden className="absolute inset-x-0 border-t border-border/70" style={{ top: y(m) }} /> : null))}
            {d.free.map((f) => (
              <span
                key={f.a}
                title={`${c.teacher.free}, ${clock(f.a)}–${clock(f.b)}`}
                className="absolute inset-x-0.5 grid place-items-center rounded-[7px] bg-card/80 text-[11.5px] text-transparent shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:text-muted-foreground"
                style={{ top: `calc(${y(f.a)} + 1px)`, height: `calc(${((f.b - f.a) / (hi - lo)) * 100}% - 2px)` }}
              >
                {c.teacher.free}
              </span>
            ))}
            {lanes(d.lessons).map((l) => {
              const red = bad.has(l.key);
              const cls = w.names(l.sectionIds);
              const text = c.teacher.lesson(cls, w.what(l), c.timeRange(clockAp(l.a), clockAp(l.b)));
              return (
                <button
                  key={l.key}
                  type="button"
                  disabled={!onOpen}
                  onClick={() => onOpen?.(l)}
                  title={text}
                  aria-label={red ? `${text}, ${c.teacher.clash}` : text}
                  className={cn(
                    "@container absolute z-[1] flex flex-col justify-center overflow-hidden rounded-[7px] px-2 text-left leading-[1.25] outline-none focus-visible:z-[3] focus-visible:ring-2 focus-visible:ring-primary",
                    red ? "z-[2] bg-card text-danger shadow-[inset_0_0_0_2px_var(--danger)]" : "bg-[var(--tint)] text-[var(--ink)] hover:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ink)_45%,transparent)]",
                  )}
                  style={{
                    ...w.tone(l),
                    top: `calc(${y(l.a)} + 1px)`,
                    height: `calc(${((l.b - l.a) / (hi - lo)) * 100}% - 2px)`,
                    left: `calc(${(l.lane / l.of) * 100}% + 2px)`,
                    width: `calc(${100 / l.of}% - 4px)`,
                  }}
                >
                  <b className="block w-full truncate text-[13px] font-semibold">{cls}</b>
                  <span className="flex w-full items-baseline gap-1 text-[11.5px]">
                    <span className="min-w-0 flex-1 truncate">{w.what(l)}</span>
                    <span aria-hidden className="shrink-0 text-[11px] tabular-nums opacity-75 @max-[96px]:hidden">{clock(l.a)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
