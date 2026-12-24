"use client";

import { Popover } from "@base-ui/react/popover";
import { WEEKDAYS, clashesIn, teachersOf, weekdayOf, type PlacedLesson } from "@repo/contracts/timetable";
import { AlertTriangleIcon, ArrowRightIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { viewsCopy } from "./copy/views";
import { DAYS, clock, useDesk } from "./desk";
import * as edits from "./edits";
import { Card, Face, Tag, btn } from "./page-parts";
import { todayLocal, useTimetable } from "./use-timetable";
import { freeSlots, loads, oncePerLesson, sum } from "./views-logic";
import { SearchBox, useWords } from "./views-parts";
import { TeacherWeek, type WeekDay } from "./views-week";

const c = viewsCopy.teacher;
const NONE = [0, 0, 0, 0, 0, 0, 0];

/** One teacher's week, in every class and shift they teach. */
export function TeacherView() {
  const { bundle, board, date, canEdit } = useTimetable();
  const { staffId, openTeacher } = useDesk();
  const placed = board.placed(date);
  const load = useMemo(() => loads(placed), [placed]);
  const clashes = useMemo(() => clashesIn(placed, date), [placed, date]);
  const clashing = useMemo(() => new Set(clashes.map((x) => x.staffId)), [clashes]);
  const people = useMemo(() => {
    const list = bundle.teachers.filter((t) => load.has(t.staffId) || (t.teachesClasses && t.active) || t.staffId === staffId);
    return canEdit ? list : [...list.filter((t) => t.isMe), ...list.filter((t) => !t.isMe)];
  }, [bundle.teachers, load, staffId, canEdit]);
  return (
    <div className="grid grid-cols-[256px_minmax(0,1fr)] items-start gap-3.5">
      <TeacherList people={people} load={load} clashing={clashing} staffId={staffId} onPick={openTeacher} />
      <Week key={staffId} load={load} clashes={clashes.filter((x) => x.staffId === staffId)} />
    </div>
  );
}

type Person = { staffId: string; name: string; isMe: boolean };

function TeacherList({ people, load, clashing, staffId, onPick }: { people: Person[]; load: Map<string, number[]>; clashing: ReadonlySet<string>; staffId: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const found = people.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    // Only the list itself scrolls: scrollIntoView would move the page too.
    if (row && list.current) list.current.scrollTop = Math.max(0, row.offsetTop - list.current.clientHeight / 2);
  }, []);
  const step = (e: React.KeyboardEvent, from: number) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    list.current?.querySelectorAll<HTMLElement>("button")[from + by]?.focus();
  };
  return (
    <Card className="sticky top-[72px] flex max-h-[calc(100vh-236px)] min-h-[320px] flex-col p-2">
      <SearchBox
        value={q}
        onChange={setQ}
        label={c.find}
        onKeyDown={(e) => {
          if (e.key === "Enter" && found[0]) onPick(found[0].staffId);
          else if (e.key === "Escape") setQ("");
          else step(e, -1);
        }}
      />
      <div ref={list} role="group" aria-label={c.list} className="relative mt-1.5 min-h-0 flex-1 overflow-y-auto">
        {found.map((t, i) => {
          const days = load.get(t.staffId) ?? NONE;
          return (
            <button
              key={t.staffId}
              type="button"
              aria-pressed={t.staffId === staffId}
              onClick={() => onPick(t.staffId)}
              onKeyDown={(e) => step(e, i)}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[9px] px-2 py-1 text-left -outline-offset-2 hover:bg-sunk focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-primary-tint"
            >
              <Face name={t.name} seed={t.staffId} size={28} />
              <span className="min-w-0 flex-1 leading-[1.3]">
                <b className="block truncate text-[13.5px] font-semibold">{t.name}</b>
                <span className="block text-[12.5px] text-muted-foreground tabular-nums">
                  {t.isMe ? `${c.you} · ` : null}
                  {viewsCopy.aWeek(sum(days))}
                  {clashing.has(t.staffId) ? <b className="font-semibold text-danger"> · {c.clash}</b> : null}
                </span>
              </span>
              <span aria-hidden title={c.load} className="flex h-5 items-end gap-0.5">
                {days.slice(0, 6).map((n, d) => <i key={d} className="min-h-0.5 w-[5px] rounded-[1.5px] bg-[#C3CBD6]" style={{ height: Math.min(20, n * 2.6) }} />)}
              </span>
            </button>
          );
        })}
        {found.length === 0 ? <p className="px-2 py-3 text-[13px] text-muted-foreground">{c.none}</p> : null}
      </div>
    </Card>
  );
}

type Teaching = { key: string; ownerId: string; subjectId: string | null; label: string | null; total: number; first: number };

function Week({ load, clashes }: { load: Map<string, number[]>; clashes: ReturnType<typeof clashesIn> }) {
  const { bundle, board, date, canEdit, teacher } = useTimetable();
  const { staffId, openClass, setDialog } = useDesk();
  const w = useWords();
  const name = teacher(staffId)?.name ?? "";

  const view = useMemo(() => {
    const raw = board.placed(date).filter((l) => teachersOf(l).includes(staffId));
    const mine = oncePerLesson(raw);
    const teaching = new Map<string, Teaching>();
    for (const l of raw) {
      const key = `${l.ownerId}|${l.subjectId ?? l.label}`;
      const t = teaching.get(key) ?? { key, ownerId: l.ownerId, subjectId: l.subjectId, label: l.label, total: 0, first: 0 };
      teaching.set(key, { ...t, total: t.total + 1, first: t.first + (l.staffId === staffId ? 1 : 0) });
    }
    const order = new Map(board.owners(date).map((o, i) => [o, i]));
    const gaps = new Map<string, { ownerId: string; subjectId: string }>();
    for (const a of bundle.assignments) {
      if (a.staffId !== staffId || (a.effectiveTo && String(a.effectiveTo).slice(0, 10) <= date) || !order.has(board.ownerOf(a.sectionId, date))) continue;
      const ownerId = board.ownerOf(a.sectionId, date);
      const key = `${ownerId}|${a.subjectId}`;
      if (!teaching.has(key)) gaps.set(key, { ownerId, subjectId: a.subjectId });
    }
    const count = new Map<string, number>();
    for (const l of raw) count.set(l.ownerId, (count.get(l.ownerId) ?? 0) + 1);
    // Free periods are read off the timings the teacher works in, the one with most of their lessons first.
    const own = [...count].sort((x, y) => y[1] - x[1]).map(([id]) => id);
    const from = own.length ? own : gaps.size ? [...new Set([...gaps.values()].map((g) => g.ownerId))] : board.owners(date);
    const schoolDays = WEEKDAYS.filter((d) => board.setup.timings.some((t) => t.days[d]) || mine.some((l) => l.weekday === d));
    const slots = from.flatMap((o) => schoolDays.flatMap((d) => board.slots(o, d)));
    const days: WeekDay[] = schoolDays.map((weekday) => {
      const lessons = mine.filter((l) => l.weekday === weekday);
      return { weekday, lessons, free: own.length ? freeSlots(board, own, weekday, lessons) : [] };
    });
    return {
      total: mine.length,
      teaching: [...teaching.values()].sort((x, y) => order.get(x.ownerId)! - order.get(y.ownerId)!),
      gaps: [...gaps.values()],
      days,
      lo: slots.length ? Math.floor(Math.min(...slots.map((s) => s.a)) / 30) * 30 : 480,
      hi: slots.length ? Math.ceil(Math.max(...slots.map((s) => s.b)) / 30) * 30 : 840,
    };
  }, [board, date, staffId, bundle.assignments]);

  const bad = useMemo(() => new Set(clashes.flatMap((x) => [x.first, x.second]).flatMap((l) => board.members(l.key))), [clashes, board]);
  const open = (l: PlacedLesson) => openClass(l.ownerId, l.key);
  const week = { days: view.days, lo: view.lo, hi: view.hi, bad };
  const today = date === board.from && todayLocal() === date ? weekdayOf(date) : null;

  return (
    <Card className="min-w-0 px-4 pt-3.5 pb-4">
      <div className="mb-2.5 flex items-baseline gap-2.5">
        <h2 className="font-heading text-xl font-semibold">{name}</h2>
        <span className="text-muted-foreground tabular-nums">{c.total(view.total)}</span>
      </div>
      {view.teaching.length ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {view.teaching.map((t) => <TeachingChip key={t.key} teaching={t} load={load} />)}
        </div>
      ) : null}
      {canEdit && view.gaps.length ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <span className="mr-1">{c.noPeriods}</span>
          {view.gaps.map((g) => (
            <button key={`${g.ownerId}${g.subjectId}`} type="button" onClick={() => openClass(g.ownerId)} className="h-7 rounded-lg border border-dashed border-line-strong px-2.5 font-medium text-ink-2 hover:border-primary hover:text-primary-strong">
              {w.owner(g.ownerId)} {w.what({ subjectId: g.subjectId, label: null })}
            </button>
          ))}
        </div>
      ) : null}
      {clashes.length ? (
        <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-danger">
          <AlertTriangleIcon className="size-4 shrink-0" />
          <b className="font-semibold">{c.twoAtOnce}</b>
          {clashes.map((x) => (
            <span key={`${x.first.key}${x.second.key}`}>{DAYS[x.weekday]} {clock(Math.max(x.first.a, x.second.a))}, {w.names(x.first.sectionIds)}{viewsCopy.and}{w.names(x.second.sectionIds)}</span>
          ))}
          {canEdit ? <button type="button" className={btn.secSm} onClick={() => setDialog({ kind: "clashes" })}>{c.fix}</button> : null}
        </div>
      ) : null}
      {view.total ? (
        <TeacherWeek {...week} today={today} onOpen={open} />
      ) : (
        <p className="py-16 text-center text-muted-foreground">{c.empty(name)}</p>
      )}
      <PrintPage>
        <h1 className="mb-3 flex items-baseline gap-3 font-heading text-[22px] font-semibold">{name}<span className="font-sans text-[13px] font-normal">{c.total(view.total)}</span></h1>
        <TeacherWeek {...week} bad={new Set()} today={null} print />
      </PrintPage>
    </Card>
  );
}

/** One landscape A4 page. It sits outside the app, which print hides whole, so nothing hidden leaves blank pages behind. */
function PrintPage({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) return null;
  return createPortal(
    <div className="tt-teacher-print hidden">
      <style>{`@page { size: A4 landscape; margin: 10mm; }
@media print {
  body > *:not(.tt-teacher-print) { display: none !important; }
  .tt-teacher-print { display: block !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .tt-teacher-print, .tt-teacher-print * { visibility: visible !important; }
}`}</style>
      {children}
    </div>,
    document.body,
  );
}

/** A class and subject the teacher has. In the draft it opens "give these to someone else". */
function TeachingChip({ teaching, load }: { teaching: Teaching; load: Map<string, number[]> }) {
  const { canEdit } = useTimetable();
  const { openClass } = useDesk();
  const w = useWords();
  const [open, setOpen] = useState(false);
  const what = `${w.owner(teaching.ownerId)} ${w.what(teaching)}`;
  const chip = "inline-flex h-7 items-center gap-2 rounded-lg bg-[var(--tint)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)] outline-none hover:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ink)_45%,transparent)] focus-visible:ring-2 focus-visible:ring-primary data-[popup-open]:shadow-[inset_0_0_0_1.5px_var(--ink)]";
  const inside = <>{what}<span className="font-medium tabular-nums opacity-75">{teaching.total}</span></>;
  if (!canEdit || !teaching.subjectId || !teaching.first) {
    return <button type="button" className={chip} style={w.tone(teaching)} title={c.openClass(w.owner(teaching.ownerId))} onClick={() => openClass(teaching.ownerId)}>{inside}</button>;
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={chip} style={w.tone(teaching)} title={c.give}>{inside}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
          <Popover.Popup className="w-[330px] rounded-[14px] bg-popover p-2 text-sm shadow-pop outline-none">
            <GiveTo teaching={teaching} subjectId={teaching.subjectId} what={what} load={load} onDone={() => setOpen(false)} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function GiveTo({ teaching, subjectId, what, load, onDone }: { teaching: Teaching; subjectId: string; what: string; load: Map<string, number[]>; onDone: () => void }) {
  const { bundle, board, apply, teacher } = useTimetable();
  const { staffId, openClass } = useDesk();
  const w = useWords();
  const [q, setQ] = useState("");
  const options = useMemo(() => {
    const lessons = board.lessonsOf(teaching.ownerId).filter((l) => l.subjectId === subjectId && l.staffId === staffId);
    const teaches = new Set(bundle.assignments.filter((a) => a.subjectId === subjectId && !a.effectiveTo).map((a) => a.staffId));
    return bundle.teachers
      .filter((t) => t.staffId !== staffId && t.active && (t.teachesClasses || load.has(t.staffId)))
      .map((t) => ({
        ...t,
        teaches: teaches.has(t.staffId),
        of: lessons.length,
        free: lessons.filter((l) => l.staff2Id !== t.staffId && !board.busy([t.staffId], teaching.ownerId, l.weekday, l.period)).length,
        week: sum(load.get(t.staffId) ?? NONE),
      }))
      .sort((x, y) => Number(y.teaches && y.free > 0) - Number(x.teaches && x.free > 0) || y.free - x.free || x.week - y.week);
  }, [board, bundle, teaching.ownerId, subjectId, staffId, load]);
  const found = options.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  const give = (to: (typeof options)[number]) => {
    if (!to.free) return;
    const { doc, moved, left } = edits.handOver(board, teaching.ownerId, subjectId, staffId, to.staffId);
    apply(doc);
    onDone();
    toast.success(c.given(moved, what, to.name), left ? { description: c.leftAs(left, teacher(staffId)?.name ?? "", to.name) } : undefined);
  };
  return (
    <>
      <div className="px-2 pt-1.5 pb-2.5">
        <b className="block font-semibold">{c.giveTitle(what)}</b>
        <span className="text-[12.5px] text-muted-foreground">{c.total(teaching.first)}</span>
      </div>
      <SearchBox value={q} onChange={setQ} label={c.find} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) give(found[0]); }} />
      <div className="mt-1.5 max-h-[300px] overflow-y-auto">
        {found.map((t) => (
          <button key={t.staffId} type="button" disabled={!t.free} onClick={() => give(t)} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[9px] px-2 py-1 text-left -outline-offset-2 hover:bg-sunk focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 disabled:hover:bg-transparent">
            <Face name={t.name} seed={t.staffId} size={28} />
            <span className="min-w-0 flex-1 leading-[1.3]">
              <b className="block truncate text-[13.5px] font-semibold">{t.name}</b>
              <span className={cn("block text-[12.5px]", t.free === t.of ? "text-primary-strong" : "text-danger")}>{t.free === t.of ? c.freeAll : t.free ? c.freeSome(t.free, t.of) : c.freeNone}</span>
            </span>
            <span className="shrink-0 text-right text-[12px] text-muted-foreground tabular-nums">
              {t.teaches ? <Tag tone="neu" className="mb-0.5 leading-[18px]">{c.teaches(w.short({ subjectId, label: null }))}</Tag> : null}
              <span className="block">{viewsCopy.aWeek(t.week)}</span>
            </span>
          </button>
        ))}
        {found.length === 0 ? <p className="px-2 py-3 text-[13px] text-muted-foreground">{c.none}</p> : null}
      </div>
      <button type="button" onClick={() => openClass(teaching.ownerId)} className="mt-1.5 flex h-9 w-full items-center gap-2 border-t px-2 pt-1.5 text-[13px] font-semibold text-primary-strong hover:underline">
        <ArrowRightIcon className="size-4" />{c.openClass(w.owner(teaching.ownerId))}
      </button>
    </>
  );
}
