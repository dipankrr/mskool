"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { timingsCopy as c } from "./copy/timings";
import { clock } from "./desk";
import { MAX_MINUTES, MIN_MINUTES, parseMinutes, parseTime } from "./timings-math";

/**
 * Fields that never pass on a bad value: what is typed stays on screen with
 * its error, the last good value stays in the draft, and the dialog can ask
 * whether anything on screen is still wrong before it saves.
 */
const BadFields = createContext<(id: string, bad: boolean) => void>(() => {});

export function useBadFields() {
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const report = useCallback((id: string, on: boolean) => {
    setBad((was) => {
      if (was.has(id) === on) return was;
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  return useMemo(() => ({ count: bad.size, report }), [bad, report]);
}
export const BadFieldsProvider = BadFields.Provider;

function useTyped<T>(value: T, parse: (text: string) => T | null, onChange: (v: T) => void, live = true) {
  const id = useId();
  const report = useContext(BadFields);
  const [text, setText] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const bad = text !== null && parse(text) === null;
  useEffect(() => {
    report(id, bad);
    return () => report(id, false);
  }, [report, id, bad]);
  return {
    id,
    text,
    /** Half-typed isn't wrong yet: the error waits until the field is left. */
    error: bad && left,
    clear: () => setText(null),
    input: {
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        setText(e.target.value);
        const v = parse(e.target.value);
        if (live && v !== null && v !== value) onChange(v);
      },
      onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
        setLeft(false);
        e.target.select();
      },
      onBlur: () => {
        setLeft(true);
        if (bad || text === null) return;
        const v = parse(text);
        if (v !== null && v !== value) onChange(v);
        setText(null);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") e.currentTarget.blur();
      },
    },
  };
}

const shell = "flex h-9 items-center rounded-[10px] border border-line-strong bg-card focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15";
const wrong = "border-danger focus-within:border-danger focus-within:ring-danger/15";
const stepBtn = "grid h-full w-8 shrink-0 place-items-center rounded-[9px] text-ink-2 hover:bg-foreground/5 disabled:opacity-30 [&_svg]:size-3.5";

export function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return <span id={id} role="alert" className="block text-xs font-medium text-danger">{children}</span>;
}

/** − 40 +, typed or stepped. `value` null shows the placeholder (periods of mixed length). */
export function NumberField({ value, onChange, label, min = MIN_MINUTES, max = MAX_MINUTES, step = 5, placeholder, unit, less = c.less, more = c.more, bad, small, className }: {
  value: number | null;
  onChange: (n: number) => void;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  unit?: string;
  less?: string;
  more?: string;
  bad?: string;
  small?: boolean;
  className?: string;
}) {
  const f = useTyped<number | null>(value, (t) => parseMinutes(t, min, max), (n) => n !== null && onChange(n));
  const go = (by: number) => {
    f.clear();
    if (value !== null) onChange(Math.max(min, Math.min(max, value + by)));
  };
  const errorId = `${f.id}-e`;
  return (
    <span className={cn("grid gap-1", className)}>
      <span className={cn(shell, small && "h-[30px] rounded-lg", f.error && wrong)}>
        <button type="button" className={cn(stepBtn, small && "w-7")} aria-label={less} title={less} disabled={value === null || value <= min} onClick={() => go(-step)}><MinusIcon /></button>
        <input
          {...f.input}
          inputMode="numeric"
          aria-label={label}
          aria-invalid={f.error}
          aria-describedby={f.error ? errorId : undefined}
          value={f.text ?? value ?? ""}
          placeholder={placeholder}
          className={cn("h-full min-w-0 bg-transparent text-center text-[13.5px] font-semibold tabular-nums outline-none placeholder:font-normal placeholder:text-faint", small ? "w-9" : "w-full min-w-10 flex-1")}
        />
        {unit ? <span className="pr-1 text-[12.5px] text-muted-foreground">{unit}</span> : null}
        <button type="button" className={cn(stepBtn, small && "w-7")} aria-label={more} title={more} disabled={value === null || value >= max} onClick={() => go(step)}><PlusIcon /></button>
      </span>
      {f.error ? <FieldError id={errorId}>{bad ?? c.minBad(min, max)}</FieldError> : null}
    </span>
  );
}

/** A clock time typed any usual way, with am and pm always in sight. */
export function TimeField({ value, onChange, label, className }: { value: number; onChange: (minutes: number) => void; label: string; className?: string }) {
  const f = useTyped<number>(value, (t) => parseTime(t, value), onChange, false);
  const pm = value >= 720;
  const errorId = `${f.id}-e`;
  return (
    <span className={cn("grid gap-1", className)}>
      <span className={cn(shell, "pr-[3px]", f.error && wrong)}>
        <input
          {...f.input}
          aria-label={label}
          aria-invalid={f.error}
          aria-describedby={f.error ? errorId : undefined}
          value={f.text ?? clock(value)}
          className="h-full w-full min-w-12 flex-1 bg-transparent pl-3 text-[13.5px] font-semibold tabular-nums outline-none"
        />
        <span role="radiogroup" aria-label={`${c.am} / ${c.pm}`} className="flex rounded-[7px] bg-[#ECEEF3] p-0.5">
          {[false, true].map((half) => (
            <button
              key={String(half)}
              type="button"
              role="radio"
              aria-checked={pm === half}
              onClick={() => {
                f.clear();
                if (pm !== half) onChange(value + (half ? 720 : -720));
              }}
              className={cn("h-6 rounded-[5px] px-1.5 text-xs font-semibold text-muted-foreground", pm === half && "bg-card text-foreground shadow-[0_1px_2px_rgb(16_24_40/0.1)]")}
            >
              {half ? c.pm : c.am}
            </button>
          ))}
        </span>
      </span>
      {f.error ? <FieldError id={errorId}>{c.startBad}</FieldError> : null}
    </span>
  );
}
