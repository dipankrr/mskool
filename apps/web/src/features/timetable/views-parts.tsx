"use client";

import type { Clash, TimetableLesson, TimetableSetup } from "@repo/contracts/timetable";
import { AlertTriangleIcon, CheckIcon, SearchIcon } from "lucide-react";
import { useMemo } from "react";

import { cn } from "@/lib/utils";

import { viewsCopy as c } from "./copy/views";
import { DAYS, LABEL_TONE, clockAp, subjectTones } from "./desk";
import { fmtDay } from "./page-parts";
import { useTimetable } from "./use-timetable";
import { clashStarts } from "./views-logic";

/** Names for lessons and sections, and each subject's colour, as these screens say them. */
export function useWords() {
  const { bundle, board, section, subject, teacher } = useTimetable();
  return useMemo(() => {
    const tones = subjectTones(bundle.subjects.map((s) => s.subjectId));
    /** "6 A + 6 B": without the word Class, as the class view writes them. */
    const names = (sectionIds: readonly string[], joiner = " + ") =>
      sectionIds.flatMap((id) => {
        const s = section(id);
        return s ? [`${s.className.replace(/^(class|ক্লাস)\s+/i, "")} ${s.name}`] : [];
      }).join(joiner);
    type Named = Pick<TimetableLesson, "subjectId" | "label">;
    return {
      names,
      owner: (ownerId: string) => names(board.sections(ownerId)),
      /** Every section that sits in the lesson. */
      lessonOwners: (key: string) => names(board.members(key).flatMap((k) => board.sections(k.split("|")[0]!))),
      what: (l: Named) => (l.subjectId ? (subject(l.subjectId)?.name ?? "") : (l.label ?? "")),
      short: (l: Named) => (l.subjectId ? (subject(l.subjectId)?.shortName ?? subject(l.subjectId)?.name ?? "") : (l.label ?? "")),
      tone: (l: Named) => (l.subjectId ? (tones.get(l.subjectId) ?? LABEL_TONE) : LABEL_TONE),
      person: (staffId: string | null) => (staffId ? (teacher(staffId)?.name ?? "") : ""),
      since: (clash: Clash, setup: TimetableSetup = board.setup): string | null => {
        const s = clashStarts(setup, clash, board.from);
        if (s.why === "now") return null;
        if (s.why === "date") return c.clashes.from(fmtDay(s.date));
        return c.clashes[s.why](fmtDay(s.date), names(s.sectionIds, c.and));
      },
    };
  }, [bundle, board, section, subject, teacher]);
}

export const firstName = (name: string) => name.split(/\s+/)[0] ?? name;

export function SearchBox({ value, onChange, label, className, onKeyDown }: { value: string; onChange: (v: string) => void; label: string; className?: string; onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void }) {
  return (
    <span className={cn("relative block", className)}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        className="h-9 w-full rounded-[10px] border border-line-strong bg-card pr-3 pl-9 text-[13.5px] outline-none placeholder:text-faint focus:border-primary focus:ring-[3px] focus:ring-primary/15"
      />
    </span>
  );
}

/** One of several choices, or one of many ticks. */
export function Chip({ on, children, className, ...rest }: { on: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        "inline-flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-[13px] font-semibold whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-primary/30",
        on ? "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)]" : "bg-sunk text-ink-2 shadow-[inset_0_0_0_1px_var(--border)] hover:shadow-[inset_0_0_0_1.5px_var(--primary)]",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/** What an edit would leave to fix, before it is made. `setup` is the one after the edit. */
export function ClashNote({ clashes, setup }: { clashes: readonly Clash[]; setup: TimetableSetup }) {
  const w = useWords();
  if (!clashes.length) {
    return <p role="status" className="flex items-center gap-1.5 text-[13px] font-semibold text-primary-strong"><CheckIcon className="size-4" strokeWidth={2.4} />{c.together.fine}</p>;
  }
  const since = clashes.map((x) => w.since(x, setup));
  // All from the same day: said once, not on every line.
  const same = since.every((s) => s === since[0]) ? since[0] : null;
  return (
    <div role="status" className="flex gap-2.5 rounded-[10px] bg-danger-tint px-3 py-2.5 text-[13px] text-danger">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <b className="font-semibold">{c.together.makes(clashes.length)}</b>
        {same ? <span className="block text-ink-2">{same}</span> : null}
        <ul className="mt-1 grid gap-0.5 text-ink-2">
          {clashes.slice(0, 2).map((x, i) => (
            <li key={`${x.staffId}${x.first.key}${x.second.key}`}>
              {c.together.clash(w.person(x.staffId), w.names(x.first.sectionIds), w.names(x.second.sectionIds), `${DAYS[x.weekday]} ${clockAp(Math.max(x.first.a, x.second.a))}`)}
              {!same && since[i] ? <span className="text-muted-foreground">. {since[i]}</span> : null}
            </li>
          ))}
          {clashes.length > 2 ? <li>{c.together.more(clashes.length - 2)}</li> : null}
        </ul>
      </div>
    </div>
  );
}
