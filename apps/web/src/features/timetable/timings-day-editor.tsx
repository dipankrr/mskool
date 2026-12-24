"use client";

import { MAX_ROWS, timedRows, type TimetableDay } from "@repo/contracts/timetable";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, XIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { timingsCopy as c } from "./copy/timings";
import { clockAp, clockRange } from "./desk";
import { btn } from "./page-parts";
import { FieldError, NumberField, TimeField } from "./timings-fields";
import { MAX_BREAK_NAME, addBreak, addPeriod, dayProblem, evenMinutes, isMiddlePeriod, moveRow, periodsIn } from "./timings-math";

const icon = "grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-25 [&_svg]:size-3.5";

/** One day's periods and breaks, with the clock running down the side. */
export function DayEditor({ day, onChange, onTakeOut }: {
  day: TimetableDay;
  onChange: (day: TimetableDay) => void;
  /** A period with others after it: their lessons have to move up with it. */
  onTakeOut: (rowIndex: number) => void;
}) {
  const rows = timedRows(day);
  const even = evenMinutes(day);
  const only = periodsIn(day) === 1;
  const problem = dayProblem(day);
  const full = day.rows.length >= MAX_ROWS;
  const patch = (i: number, row: Partial<TimetableDay["rows"][number]>) =>
    onChange({ ...day, rows: day.rows.map((r, j) => (j === i ? ({ ...r, ...row } as TimetableDay["rows"][number]) : r)) });
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid content-start gap-1.5">
          <span className="text-[13px] font-semibold">{c.start}</span>
          <TimeField label={c.start} value={day.start} onChange={(start) => onChange({ ...day, start })} />
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-[13px] font-semibold">{c.every}</span>
          <NumberField
            label={c.every}
            value={even}
            placeholder={c.mixed}
            unit={c.min}
            onChange={(min) => onChange({ ...day, rows: day.rows.map((r) => (r.k === "P" ? { ...r, min } : r)) })}
          />
        </div>
      </div>
      <ol className="mt-3 border-t border-border">
        {rows.map((r, i) => {
          const isBreak = r.k === "B";
          const name = isBreak ? r.name || c.newBreak : c.period(r.period! + 1);
          const noName = isBreak && !r.name.trim();
          return (
            <li key={i} className={cn("border-b border-border py-[3px]", isBreak && "bg-sunk")}>
              <div className="grid grid-cols-[84px_minmax(80px,1fr)_auto_48px_24px] items-center gap-x-1.5">
                {isBreak ? (
                  <input
                    value={r.name}
                    aria-label={c.breakName}
                    aria-invalid={noName}
                    maxLength={MAX_BREAK_NAME}
                    title={r.name}
                    onChange={(e) => patch(i, { name: e.target.value })}
                    className={cn("h-7 w-full min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 text-[13px] font-medium text-ink-2 outline-none hover:border-line-strong focus:border-primary focus:bg-card", noName && "border-danger")}
                  />
                ) : (
                  <b className="px-1.5 text-[13.5px] font-semibold">{name}</b>
                )}
                <span className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">{clockRange(r.a, r.b)}</span>
                <NumberField small label={c.minutesOf(name)} value={r.min} onChange={(min) => patch(i, { min })} />
                {isBreak ? (
                  <span className="flex">
                    <button type="button" className={icon} disabled={i === 0} aria-label={c.earlier(name)} title={c.earlier(name)} onClick={() => onChange(moveRow(day, i, -1))}><ChevronUpIcon /></button>
                    <button type="button" className={icon} disabled={i === rows.length - 1} aria-label={c.later(name)} title={c.later(name)} onClick={() => onChange(moveRow(day, i, 1))}><ChevronDownIcon /></button>
                  </span>
                ) : <span />}
                <button
                  type="button"
                  className={cn(icon, "hover:text-danger")}
                  disabled={!isBreak && only}
                  aria-label={c.removeRow(name)}
                  title={!isBreak && only ? c.onePeriod : c.removeRow(name)}
                  onClick={() => (isMiddlePeriod(day, i) ? onTakeOut(i) : onChange({ ...day, rows: day.rows.filter((_, j) => j !== i) }))}
                >
                  <XIcon />
                </button>
              </div>
              {noName ? <span className="block px-1.5 pb-1"><FieldError>{c.breakEmpty}</FieldError></span> : null}
            </li>
          );
        })}
      </ol>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="button" className={btn.secSm} disabled={full} title={full ? c.full : undefined} onClick={() => onChange(addPeriod(day))}><PlusIcon />{c.addPeriod}</button>
        <button type="button" className={btn.secSm} disabled={full} title={full ? c.full : undefined} onClick={() => onChange(addBreak(day, c.newBreak))}><PlusIcon />{c.addBreak}</button>
        <b className={cn("ml-auto text-[13.5px] font-semibold tabular-nums", problem === "midnight" && "text-danger")}>{c.ends(clockAp(rows.at(-1)?.b ?? day.start))}</b>
      </div>
      {problem === "midnight" ? <div className="mt-1 text-right"><FieldError>{c.midnight}</FieldError></div> : null}
      {full ? <p className="mt-1 text-xs text-muted-foreground">{c.full}</p> : null}
    </div>
  );
}
