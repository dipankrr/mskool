"use client";

import { teachersOf } from "@repo/contracts/timetable";
import { ClockIcon, Trash2Icon } from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import type { Held } from "@repo/contracts/timetable-board";
import { evenShare, similarClasses, weekOf } from "./class-logic";
import { Lab, PanelTitle, Swatch, TwoLines, chipClass, chipOn, optClass, type Did, type Words } from "./class-shared";
import { classCopy as c } from "./copy/class";
import { DAYS, DAYS_LONG, dayNames, useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { Tick, btn } from "./page-parts";
import { NumberField } from "./timings-fields";
import { useTimetable } from "./use-timetable";

type Props = { ownerId: string; words: Words; did: Did; onClose: () => void; onFresh: (keys: string[]) => void };

const Replace = ({ on, onChange, hint }: { on: boolean; onChange: (on: boolean) => void; hint?: string }) => (
  <button type="button" role="checkbox" aria-checked={on} className={optClass} onClick={() => onChange(!on)}>
    <Tick on={on} className="mx-[5px]" />
    <TwoLines title={c.replaceThere} sub={hint} />
  </button>
);

export function DayPanel({ ownerId, weekday, did, onClose, onFresh }: Props & { weekday: number }) {
  const { board } = useTimetable();
  const { setDialog } = useDesk();
  const [to, setTo] = useState<number[]>([]);
  const [replace, setReplace] = useState(false);
  const day = DAYS_LONG[weekday]!;
  const lessons = board.slots(ownerId, weekday).filter((s) => board.lesson(`${ownerId}|${weekday}|${s.period}`)).length;
  const timings = (
    <button type="button" className={cn(btn.ghostSm, "-ml-1")} onClick={() => { onClose(); setDialog({ kind: "ownDay", ownerId, weekday }); }}>
      <ClockIcon />
      {c.dayTimings(day)}
    </button>
  );
  if (!lessons) return (<><PanelTitle title={day} /><div className="px-1 pb-1">{timings}</div></>);

  const copy = () => {
    const out = edits.copyDay(board, ownerId, weekday, to, replace);
    onClose();
    if (!out.copied) return did.say(out.left ? c.sCopied(0, out.left) : c.sNothingCopied);
    did.did(out.doc, c.sCopied(out.copied, out.left));
    onFresh([...out.doc.lessons.keys()].filter((k) => out.doc.lessons.get(k) !== board.lesson(k)));
  };
  return (
    <>
      <PanelTitle title={c.copyDayTo(day)} />
      <div className="flex gap-1 px-1 pb-2">
        {weekOf(board, ownerId).filter((d) => d !== weekday).map((d) => {
          const on = to.includes(d);
          return <button key={d} type="button" aria-pressed={on} disabled={!board.slots(ownerId, d).length} className={cn(chipClass, "flex-1 px-0", on && chipOn)} onClick={() => setTo(on ? to.filter((x) => x !== d) : [...to, d].sort())}>{DAYS[d]}</button>;
        })}
      </div>
      <Replace on={replace} onChange={setReplace} hint={c.replaceOff} />
      <div className="flex justify-end px-1 pt-1.5 pb-2">
        <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-3 text-[13px]")} disabled={!to.length} onClick={copy}>{c.copy}</button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t px-1 pt-1.5">
        {timings}
        <button type="button" className={cn(btn.ghostSm, "text-danger")} onClick={() => { did.did(edits.clearGrid(board, ownerId, weekday), c.sDayCleared(day)); onClose(); }}>
          <Trash2Icon />
          {c.clearDay(DAYS[weekday]!)}
        </button>
      </div>
    </>
  );
}

/** Puts a subject in one period on every day it can go, and says which days those were. */
export function fillRowWith(args: { held: Held; ownerId: string; period: number; replace: boolean; board: ReturnType<typeof useTimetable>["board"]; words: Words; did: Did; onFresh: (keys: string[]) => void }) {
  const { held, ownerId, period, replace, board, words, did } = args;
  const days = board.rowDays(held, ownerId, period, replace);
  if (!days.ok.length) return did.say(c.sRowNone(period + 1));
  did.did(edits.fillRow(board, held, ownerId, period, days.ok), c.sRow(words.what(held), period + 1, dayNames(days.ok), days.busy.length ? dayNames(days.busy) : ""));
  args.onFresh(days.ok.map((d) => `${ownerId}|${d}|${period}`));
}

export function RowPanel({ ownerId, period, words, did, onClose, onFresh }: Props & { period: number }) {
  const { board, subjectsOf, teachersFor } = useTimetable();
  const [replace, setReplace] = useState(false);
  const week = weekOf(board, ownerId);
  // A subject with two teachers is a choice of two rows.
  const rows = subjectsOf(ownerId).flatMap((s) => (teachersFor(ownerId, s.subjectId).length ? teachersFor(ownerId, s.subjectId) : [null]).map((staffId): Held => ({ subjectId: s.subjectId, label: null, staffId, staff2Id: null })));
  return (
    <>
      <PanelTitle title={c.rowAll(period + 1)} sub={replace ? c.rowEvery : c.rowEmptyOnly} />
      {rows.map((held) => {
        const days = board.rowDays(held, ownerId, period, replace);
        const none = days.ok.length === 0;
        return (
          <button key={`${held.subjectId}|${held.staffId}`} type="button" disabled={none} className={optClass} onClick={() => { onClose(); fillRowWith({ held, ownerId, period, replace, board, words, did, onFresh }); }}>
            <Swatch name={words.what(held)} tone={words.tone(held)} dim={none} />
            <TwoLines title={words.what(held)} sub={words.teacher(held.staffId) || c.noTeacher} dim={none} />
            <span className="flex gap-0.5" aria-label={dayNames(days.ok)}>
              {week.map((d) => (
                <i key={d} aria-hidden className={cn("h-5 w-[17px] rounded-[5px] text-center text-[11px] leading-5 font-semibold text-[#C3C9D3] not-italic", days.ok.includes(d) && "bg-primary-tint text-primary-strong", days.busy.includes(d) && "text-danger line-through")}>
                  {Array.from(DAYS[d]!)[0]}
                </i>
              ))}
            </span>
          </button>
        );
      })}
      <div className="mt-1 border-t pt-1"><Replace on={replace} onChange={setReplace} /></div>
    </>
  );
}

export function FillPanel({ ownerId, words, did, onClose, onFresh }: Props) {
  const { board, date, section, subjectsOf, teachersFor } = useTimetable();
  const sources = useMemo(() => similarClasses(board, ownerId, date, (o) => section(board.sections(o)[0]!)?.classId).slice(0, 12), [board, ownerId, date, section]);
  const [chosen, setChosen] = useState<string | null>(null);
  const source = chosen ?? sources[0];
  const [own, setOwn] = useState<Record<string, number> | null>(null);
  const empty = board.total(ownerId) - board.filled(ownerId);
  const ids = useMemo(() => subjectsOf(ownerId).map((s) => s.subjectId), [subjectsOf, ownerId]);
  // Starts as much as the class like it has; the first class starts from an even share.
  const need = useMemo(() => own ?? (source ? board.needLike(ownerId, source, ids) : evenShare(ids, empty)), [own, board, ownerId, source, ids, empty]);
  // Worked out before the click, so the number shown is the number that goes in.
  const found = useMemo(() => (ids.some((id) => need[id]) ? board.fillFor(ownerId, need, (s) => teachersFor(ownerId, s)[0] ?? null) : []), [ids, need, board, ownerId, teachersFor]);
  return (
    <>
      <PanelTitle title={c.fillTitle} />
      <Lab className="leading-normal">{c.fillBody(words.klass(ownerId))}</Lab>
      {sources.length ? (
        <div className="flex flex-wrap gap-1 px-1 pb-2">
          {sources.map((o) => <button key={o} type="button" aria-pressed={!own && o === source} className={cn(chipClass, !own && o === source && chipOn)} onClick={() => { setChosen(o); setOwn(null); }}>{c.like(words.klass(o))}</button>)}
        </div>
      ) : null}
      <div className="grid max-h-[330px] gap-1 overflow-y-auto px-1 pt-0.5 pb-1.5">
        {ids.map((id) => {
          const wanted = need[id] ?? 0;
          const n = found.filter((l) => l.subjectId === id).length;
          const has = board.count(ownerId, id);
          const name = words.what({ subjectId: id, label: null });
          return (
            <div key={id} className="flex items-center gap-2 text-[13px]">
              <span style={words.tone({ subjectId: id })} className="min-w-0 truncate rounded-[7px] bg-[var(--tint)] px-[9px] py-[3px] font-medium text-[var(--ink)]">{name}</span>
              <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums">{n < wanted ? <b className="font-semibold text-caution">{c.fillFits(n)}</b> : has ? c.fillHas(has) : null}</span>
              <NumberField small label={name} min={0} max={empty} step={1} value={wanted} onChange={(v) => setOwn({ ...need, [id]: v })} />
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2 px-1 pt-2 pb-1">
        <span className="flex-1 pl-0.5 text-[12.5px] leading-snug text-muted-foreground">
          {found.length ? <b className="block text-[13.5px] font-semibold text-foreground tabular-nums">{c.fillPreview(found.length, empty)}</b> : null}
          {c.fillKeeps}
        </span>
        <button type="button" className={btn.pri} disabled={!found.length} onClick={() => {
          did.did(edits.addLessons(board, found), c.sFilled(found.length, empty - found.length));
          onFresh(found.map((l) => `${l.ownerId}|${l.weekday}|${l.period}`));
          onClose();
        }}>{c.fill}</button>
      </div>
    </>
  );
}

/** A teacher held for a subject may be busy; the bar lets the person hold the other one instead. */
export function HoldBar({ held, ownerId, words, onTeacher, onDone }: { held: Held; ownerId: string; words: Words; onTeacher: (staffId: string) => void; onDone: () => void }) {
  const { board, teachersFor } = useTimetable();
  const moving = Boolean(held.fromKey);
  const choices = held.subjectId && !moving ? teachersFor(ownerId, held.subjectId) : [];
  return (
    <div role="status" className="fixed bottom-[26px] left-1/2 z-40 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-xl bg-foreground py-2 pr-2 pl-3.5 text-[13.5px] whitespace-nowrap text-white shadow-[0_12px_32px_rgb(16_24_40/0.3)]">
      <b className="font-semibold">{words.what(held)}</b>
      {choices.length > 1 ? (
        <span className="flex gap-1">
          {choices.map((t) => <button key={t} type="button" aria-pressed={held.staffId === t} className={cn("h-7 rounded-lg px-2.5 text-[13px] font-medium text-white/80 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60", held.staffId === t && "bg-white font-semibold text-foreground hover:bg-white")} onClick={() => onTeacher(t)}>{words.teacher(t)}</button>)}
        </span>
      ) : teachersOf(held).length ? <span className="text-white/70">{teachersOf(held).map(words.teacher).join(" + ")}</span> : null}
      {held.subjectId && !moving ? <span className="text-white/70 tabular-nums">{c.holdCount(board.count(ownerId, held.subjectId))}</span> : null}
      <span className="truncate text-white/70 max-lg:hidden">{moving ? c.moveHint : c.holdHint}</span>
      <button type="button" className="h-7 rounded-lg bg-white/15 px-2.5 text-[13px] font-semibold outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/60" onClick={onDone}>{moving ? c.cancel : c.holdDone}</button>
    </div>
  );
}
