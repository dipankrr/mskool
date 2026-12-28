"use client";

import { SparklesIcon } from "lucide-react";
import Link from "@/components/link";
import { memo } from "react";

import { cn } from "@/lib/utils";

import type { Held } from "@repo/contracts/timetable-board";
import { usedLabels, sameContent, weekOf } from "./class-logic";
import { Swatch, type Words } from "./class-shared";
import { Kbd } from "./cell-editor";
import { classCopy as c } from "./copy/class";
import { DAYS } from "./desk";
import { btn } from "./page-parts";
import { useTimetable } from "./use-timetable";

/** What a tray row puts in your hand: the subject with its first teacher. */
export function heldFromTray(id: string, assigned: (subjectId: string) => string[]): Held {
  const value = id.slice(2);
  return id.startsWith("s:") ? { subjectId: value, label: null, staffId: assigned(value)[0] ?? null, staff2Id: null } : { subjectId: null, label: value, staffId: null, staff2Id: null };
}

/** The class's subjects: who teaches each, which days it is on, and how many periods it has. Click or drag one to place it. */
export function ClassTray({ ownerId, words, held, fillOpen, onHold, onFill, onStaff }: { onStaff: (subjectId: string) => void; ownerId: string; words: Words; held: Held | null; fillOpen: boolean; onHold: (id: string) => void; onFill: () => void }) {
  const { board, subjectsOf, teachersFor, canEdit } = useTimetable();
  const lessons = board.lessonsOf(ownerId);
  const week = weekOf(board, ownerId);
  const empty = board.total(ownerId) - lessons.length;
  const rows = [
    ...subjectsOf(ownerId).map((s) => ({ id: `s:${s.subjectId}`, subjectId: s.subjectId as string | null, label: null as string | null, staff: teachersFor(ownerId, s.subjectId) })),
    ...usedLabels(lessons).map((label) => ({ id: `l:${label}`, subjectId: null, label, staff: [] as string[] })),
  ];
  return (
    <aside className="rounded-[14px] bg-card px-2.5 pt-3 pb-2.5 shadow-card">
      <div className="flex items-baseline gap-2 px-1.5 pb-2">
        <h2 className="font-heading text-lg leading-tight font-semibold">{c.subjects}</h2>
        <span className="ml-auto text-[12.5px] text-muted-foreground">{c.aWeek}</span>
      </div>
      {rows.length === 0 ? (
        <div className="grid justify-items-start gap-2 px-1.5 pb-2 text-[13px] text-muted-foreground">
          {c.noSubjects}
          {canEdit ? <Link href="/subjects" className={btn.secSm}>{c.addSubjects}</Link> : null}
        </div>
      ) : null}
      {rows.map((r) => {
        const mine = lessons.filter((l) => sameContent(l, r));
        const names = r.staff.map(words.teacher);
        return (
          <TrayRow
            key={r.id}
            id={r.id}
            name={words.what(r)}
            sub={r.subjectId ? (names.length > 1 ? c.plusTeachers(names[0]!, names.length - 1) : (names[0] ?? c.noTeacher)) : ""}
            title={names.length > 1 ? `${words.what(r)}: ${names.join(", ")}` : words.what(r)}
            tone={words.tone(r)}
            days={week.map((d) => mine.filter((l) => l.weekday === d).length).join("")}
            week={week.map((d) => DAYS[d]).join("|")}
            n={mine.length}
            none={mine.length === 0 && lessons.length > 0}
            on={Boolean(held && !held.fromKey && sameContent(held, r))}
            canEdit={canEdit}
            onHold={onHold}
            unstaffed={canEdit && r.subjectId ? mine.filter((l) => !l.staffId).length : 0}
            onStaff={onStaff}
          />
        );
      })}
      {canEdit && empty > 0 && rows.length ? (
        <button type="button" data-pop="fill-tray" aria-haspopup="dialog" aria-expanded={fillOpen} className={cn(lessons.length < board.total(ownerId) / 2 ? btn.pri : btn.sec, "mt-2 w-full")} onClick={onFill}>
          <SparklesIcon />
          {c.fillEmpty(empty)}
        </button>
      ) : null}
      {canEdit ? (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 border-t px-1.5 pt-2.5 pb-0.5 text-[12.5px] text-muted-foreground max-lg:hidden">
          <span><Kbd>{c.keyType}</Kbd> {c.keyTypeDoes}</span>
          <span><Kbd>↑↓←→</Kbd> {c.keyMove}</span>
          <span><Kbd>Del</Kbd> {c.keyClear}</span>
          <span><Kbd>Ctrl C</Kbd> <Kbd>V</Kbd> {c.keyCopy}</span>
        </div>
      ) : null}
    </aside>
  );
}

type RowProps = { id: string; name: string; sub: string; title: string; tone: React.CSSProperties; days: string; week: string; n: number; none: boolean; on: boolean; canEdit: boolean; onHold: (id: string) => void; unstaffed: number; onStaff: (subjectId: string) => void };

const TrayRow = memo(function TrayRow({ id, name, sub, title, tone, days, week, n, none, on, canEdit, onHold, unstaffed, onStaff }: RowProps) {
  const names = week.split("|");
  const body = (
    <>
      <Swatch name={name} tone={tone} size="lg" />
      <span className="min-w-0 flex-1 text-left leading-[1.3]">
        <b className="block truncate text-[13.5px] font-semibold">{name}</b>
        {unstaffed ? <small className="block text-[12.5px]">&nbsp;</small> : sub ? <small className={cn("block truncate text-[12.5px]", on ? "text-white/70" : "text-muted-foreground")}>{sub}</small> : null}
      </span>
      {none && !on ? (
        <span className="text-[12.5px] whitespace-nowrap text-muted-foreground">{c.noneYet}</span>
      ) : (
        <>
          <span className="flex gap-0.5" style={tone} aria-hidden>
            {[...days].map((d, i) => (
              <i key={names[i]} title={names[i]} className={cn("h-3.5 w-[5px] rounded-[2px]", d === "0" ? (on ? "bg-white/20" : "bg-foreground/10") : on ? "bg-[#5FD39A]" : "bg-[var(--ink)]", d > "1" && (on ? "shadow-[0_0_0_1px_#5FD39A]" : "shadow-[0_0_0_1px_var(--ink)]"))} />
            ))}
          </span>
          <span className={cn("min-w-[18px] text-right font-heading text-[17px] font-semibold tabular-nums", n === 0 && !on && "text-faint")}>{n}</span>
        </>
      )}
    </>
  );
  const box = "flex h-[46px] w-full items-center gap-2.5 rounded-[10px] px-2";
  if (!canEdit) return <div className={box} title={title}>{body}</div>;
  const row = (
    <button type="button" data-tray={id} aria-pressed={on} title={title} className={cn(box, "cursor-grab touch-none outline-none select-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-primary/25", on && "bg-foreground text-white hover:bg-foreground")} onClick={() => onHold(id)}>
      {body}
    </button>
  );
  if (!unstaffed) return row;
  // Over the "No teacher" line: one choice covers every period of the subject.
  return (
    <div className="relative">
      {row}
      <button type="button" data-pop={`staff-${id.slice(2)}`} aria-haspopup="dialog" className={cn("absolute bottom-[3px] left-[52px] rounded text-[12.5px] leading-[1.3] font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary", on ? "bg-foreground text-[#5FD39A]" : "bg-card text-primary-strong")} onClick={() => onStaff(id.slice(2))}>
        {unstaffed === n ? c.chooseTeacher : c.needTeacher(unstaffed)}
      </button>
    </div>
  );
});

