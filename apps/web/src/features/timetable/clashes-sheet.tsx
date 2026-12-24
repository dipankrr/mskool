"use client";

import type { Clash, PlacedLesson } from "@repo/contracts/timetable";
import { ArrowLeftRightIcon, ArrowRightIcon, CheckIcon, LinkIcon, Undo2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

import type { Fix } from "@repo/contracts/timetable-board";
import { viewsCopy } from "./copy/views";
import { DAYS, DAYS_LONG, clockAp, useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { Face, btn } from "./page-parts";
import { useTimetable } from "./use-timetable";
import { useWords } from "./views-parts";

const c = viewsCopy.clashes;
const STEP = 12;

/** Every clash, each with the smallest changes that end it. */
export function ClashesSheet({ onClose }: { onClose: () => void }) {
  const { board, undo, save } = useTimetable();
  const { view, staffId, ownerId, setDialog } = useDesk();
  const [shown, setShown] = useState(STEP);
  const [fixed, setFixed] = useState(0);
  const all = board.clashes();
  // What the person was looking at comes first; the order must not jump as fixes go in.
  const [first] = useState(() => ({ staffId: view === "teacher" ? staffId : null, ownerId: view === "class" ? ownerId : null }));
  const list = useMemo(() => {
    const mine = (x: Clash) => (first.staffId ? x.staffId === first.staffId : first.ownerId ? x.first.ownerId === first.ownerId || x.second.ownerId === first.ownerId : false);
    return [...all.filter(mine), ...all.filter((x) => !mine(x))];
  }, [all, first]);
  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent className="data-[side=right]:w-[460px] data-[side=right]:max-w-full data-[side=right]:sm:max-w-[460px]">
        <header className="flex items-center gap-2 px-5 pt-[18px] pr-14 pb-3">
          <SheetTitle className="font-heading text-lg font-semibold">{all.length ? c.title(all.length) : c.doneTitle}</SheetTitle>
          {fixed ? <button type="button" className={`${btn.ghostSm} ml-auto`} onClick={() => { undo(); setFixed(fixed - 1); }}><Undo2Icon />{c.undo}</button> : null}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          {list.slice(0, shown).map((x) => <ClashRow key={`${x.staffId}|${x.first.key}|${x.second.key}`} clash={x} onFixed={() => setFixed(fixed + 1)} />)}
          {list.length > shown ? <button type="button" className={`${btn.sec} mt-1 w-full`} onClick={() => setShown(shown + STEP)}>{c.more(Math.min(STEP, list.length - shown))}</button> : null}
          {list.length === 0 ? (
            <div className="grid justify-items-center gap-4 pt-24 text-center">
              <span className="grid size-16 place-items-center rounded-full bg-primary-tint text-primary-strong"><CheckIcon className="size-8" strokeWidth={2.6} /></span>
              <p className="text-[15px] text-muted-foreground">{c.doneBody}</p>
              <div className="flex gap-2">
                <button type="button" className={btn.sec} onClick={onClose}>{c.done}</button>
                {save.dirty ? <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "publish" })}>{c.publish}</button> : null}
              </div>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ClashRow({ clash, onFixed }: { clash: Clash; onFixed: () => void }) {
  const { board, date, setDate, apply } = useTimetable();
  const { openClass } = useDesk();
  const w = useWords();
  const { first, second } = clash;
  const fixes = useMemo(() => board.fixes(clash), [board, clash]);
  const since = w.since(clash);
  const name = w.person(clash.staffId);
  const lo = Math.min(first.a, second.a);
  const hi = Math.max(first.b, second.b);
  const from = Math.max(first.a, second.a);
  const to = Math.min(first.b, second.b);
  const x = (m: number) => `${((m - lo) / (hi - lo)) * 100}%`;
  const bar = (l: PlacedLesson) => ({ left: x(l.a), width: `${((l.b - l.a) / (hi - lo)) * 100}%` });

  const open = (l: PlacedLesson) => {
    const here = new Set(board.placed(date).map((p) => p.key));
    // One that only begins later is red on that date, not on this one.
    if (!here.has(first.key) || !here.has(second.key)) setDate(clash.from);
    openClass(l.ownerId, l.key);
  };
  const call = (l: PlacedLesson) => `${w.lessonOwners(l.key)} ${w.what(l)}`;
  const say = (fix: Fix) => {
    if (fix.kind === "join") return { icon: <LinkIcon />, text: c.join(w.what(fix.lesson), w.names([...new Set(fix.keys.flatMap((k) => board.members(k)).flatMap((k) => board.sections(k.split("|")[0]!)))], viewsCopy.and)) };
    const where = c.where(DAYS[fix.to.weekday]!, fix.to.period + 1);
    return fix.withLesson
      ? { icon: <ArrowLeftRightIcon />, text: c.swap(call(fix.lesson), w.what(fix.withLesson), where) }
      : { icon: <ArrowRightIcon />, text: c.move(call(fix.lesson), where) };
  };
  const run = (fix: Fix) => {
    apply(edits.applyFix(board, fix));
    onFixed();
    toast.success(
      fix.kind === "join"
        ? c.joined(w.names([...new Set([...first.sectionIds, ...second.sectionIds])], viewsCopy.and), w.what(fix.lesson))
        : c.moved(call(fix.lesson), c.where(DAYS[fix.to.weekday]!, fix.to.period + 1)),
    );
  };

  return (
    <article className="border-t py-4 first:border-t-0 first:pt-1">
      <div className="flex items-center gap-3">
        <Face name={name} seed={clash.staffId} size={34} />
        <div className="min-w-0 leading-snug">
          <b className="block text-[15px] font-semibold">{name}</b>
          <span className="block text-[13px] text-muted-foreground">{c.atOnce(DAYS_LONG[clash.weekday]!, to - from)}</span>
          {since ? <span className="block text-[13px] font-semibold text-area-fees">{since}</span> : null}
        </div>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {[first, second].map((l) => (
          <button key={l.key} type="button" onClick={() => open(l)} title={viewsCopy.teacher.openClass(w.names(l.sectionIds))} style={w.tone(l)} className="min-w-0 rounded-[10px] bg-[var(--tint)] px-3 py-2 text-left text-[var(--ink)] outline-none hover:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ink)_45%,transparent)] focus-visible:ring-2 focus-visible:ring-primary">
            <b className="block truncate text-[13.5px] font-semibold">{call(l)}</b>
            <span className="block text-[12.5px] tabular-nums">{c.period(l.period + 1, viewsCopy.timeRange(clockAp(l.a), clockAp(l.b)))}</span>
          </button>
        ))}
      </div>
      {first.a === second.a && first.b === second.b ? null : (
        <div aria-hidden className="relative mt-2 h-5">
          <i className="absolute top-0 h-2 rounded bg-[#CBD3DE]" style={bar(first)} />
          <i className="absolute top-3 h-2 rounded bg-[#CBD3DE]" style={bar(second)} />
          <i className="absolute -inset-y-0.5 border-x-[1.5px] border-danger bg-danger/15" style={{ left: x(from), width: `${((to - from) / (hi - lo)) * 100}%` }} />
        </div>
      )}
      {fixes.map((fix) => {
        const { icon, text } = say(fix);
        return (
          <button key={`${fix.kind}${fix.lesson.key}`} type="button" onClick={() => run(fix)} className="mt-1.5 flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] leading-snug font-medium shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none hover:bg-primary-tint/50 hover:shadow-[inset_0_0_0_1.5px_var(--primary)] focus-visible:ring-2 focus-visible:ring-primary [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-primary">
            {icon}<span className="min-w-0">{text}</span>
          </button>
        );
      })}
      {fixes.length === 0 ? <p className="mt-2 text-[13px] text-muted-foreground">{c.noFix}</p> : null}
    </article>
  );
}
