"use client";

import { Popover } from "@base-ui/react/popover";
import { WEEKDAYS, teachersOf, timingOf } from "@repo/contracts/timetable";
import { ClockIcon, PlusIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { keyOf } from "@repo/contracts/timetable-board";
import { viewsCopy } from "./copy/views";
import { DAYS, DAYS_LONG, clock, clockAp, clockRange, useDesk } from "./desk";
import { Card, Face, Seg } from "./page-parts";
import { useTimetable } from "./use-timetable";
import { clashCells, freeTeachers, oncePerLesson, shiftsOn, type Shift } from "./views-logic";
import { SearchBox, firstName, useWords } from "./views-parts";

const c = viewsCopy.school;
const NAME_COL = "grid-cols-[92px_minmax(0,1fr)]";

/** Which cells stay bright: their teachers or what they are. `wait` lets a passing mouse go by. */
const dimRule = (keep: string[], wait = 0) => (keep.length ? `.tt-lanes [data-cell]:not(${keep.join(",")}){opacity:.2;transition-delay:${wait}ms}` : "");
const byTeacher = (id: string) => `[data-t~=${JSON.stringify(id)}]`;
const byWhat = (id: string) => `[data-s=${JSON.stringify(id)}]`;

/** One day in every class. Each shift has a clock of its own, so its periods get the full width. */
export function SchoolView() {
  const { bundle, board, date } = useTimetable();
  const { weekday, setWeekday } = useDesk();
  const w = useWords();
  const [q, setQ] = useState("");
  const hover = useRef<HTMLStyleElement>(null);

  const days = WEEKDAYS.filter((d) => board.sectionIds.some((s) => board.slots(s, d).length > 0));
  const shifts = useMemo(() => shiftsOn(board, date, weekday), [board, date, weekday]);
  const bad = useMemo(() => clashCells(board, date), [board, date]);
  const lost = board.owners(date).filter((o) => !timingOf(board.setup, o));
  const dense = shifts.reduce((n, s) => n + s.ownerIds.length, 0) > 14;

  const find = useMemo(() => {
    const text = q.trim().toLowerCase();
    if (!text) return null;
    const people = new Set(bundle.teachers.filter((t) => t.name.toLowerCase().includes(text)).map((t) => t.staffId));
    const what = new Set<string>();
    for (const s of bundle.subjects) if (`${s.name} ${s.shortName ?? ""}`.toLowerCase().includes(text)) what.add(s.subjectId);
    const here = board.placed(date).filter((l) => l.weekday === weekday);
    for (const l of here) if (l.label?.toLowerCase().includes(text)) what.add(l.label);
    const n = oncePerLesson(here.filter((l) => teachersOf(l).some((t) => people.has(t)) || what.has(l.subjectId ?? l.label ?? ""))).length;
    return { n, rule: n ? dimRule([...[...people].map(byTeacher), ...[...what].map(byWhat)]) : "" };
  }, [q, bundle, board, date, weekday]);

  // Written straight to the page: hovering must not draw 300 cells again.
  const light = (e: React.MouseEvent) => {
    if (!hover.current) return;
    const ids = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t;
    hover.current.textContent = ids && !find ? dimRule(ids.split(" ").map(byTeacher), 350) : "";
  };

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-center gap-3 px-3.5 pt-3 pb-2.5">
        <Seg label={c.day} value={String(weekday)} onChange={(d) => setWeekday(Number(d))} options={(days.includes(weekday as 0) ? days : [...days, weekday].sort()).map((d) => ({ value: String(d), label: DAYS[d] }))} />
        <SearchBox value={q} onChange={setQ} label={c.find} className="ml-auto w-[250px]" onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} />
        <span role="status" className={cn("text-[13px] font-semibold tabular-nums empty:hidden", find?.n ? "text-primary-strong" : "text-muted-foreground")}>{find ? c.found(find.n) : null}</span>
      </div>
      <style ref={hover} />
      {find?.rule ? <style>{find.rule}</style> : null}
      <div className="tt-lanes max-h-[calc(100vh-252px)] min-h-[260px] overflow-auto rounded-b-[14px]" onMouseOver={light} onMouseLeave={() => { if (hover.current) hover.current.textContent = ""; }}>
        <div className="min-w-[820px] pb-3">
          {shifts.length && shifts.every((s) => s.hi === 0) ? (
            <p className="py-20 text-center text-muted-foreground">{c.noSchool(DAYS_LONG[weekday]!)}</p>
          ) : (
            shifts.map((s) => <ShiftRows key={s.id} shift={s} bad={bad} dense={dense} />)
          )}
          {lost.length ? <p className="px-3.5 pt-4 text-[13px] text-muted-foreground">{c.noTimings}: {lost.map((o) => w.owner(o)).join(", ")}</p> : null}
        </div>
      </div>
    </Card>
  );
}

function ShiftRows({ shift, bad, dense }: { shift: Shift; bad: ReturnType<typeof clashCells>; dense: boolean }) {
  const { board, canEdit, teacher } = useTimetable();
  const { weekday, openClass } = useDesk();
  const w = useWords();
  const { lo, hi } = shift;
  const at = (a: number, b: number) => ({ left: `${((a - lo) / (hi - lo)) * 100}%`, width: `calc(${((b - a) / (hi - lo)) * 100}% - 3px)` });
  if (hi === 0) {
    return <section className="px-3.5 pt-3 pb-1 text-[13px]"><b className="font-semibold">{shift.name}</b> <span className="ml-1 text-muted-foreground">{c.noSchool(DAYS_LONG[weekday]!)}</span></section>;
  }
  return (
    <section aria-label={shift.name}>
      <header className={cn("sticky top-0 z-20 grid items-end border-b bg-card pt-2 pb-1.5", NAME_COL)}>
        <div className="sticky left-0 z-[1] min-w-0 bg-card pl-3.5 leading-tight">
          <b className="block truncate font-heading text-[15px] font-semibold">{shift.name}</b>
          <span className="block text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">{clockAp(lo)}</span>
          <span className="block text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">{clockAp(hi)}</span>
        </div>
        <div className="relative mr-3.5 h-[44px]">
          {shift.heads.map((h) => (
            <div key={h.a} className="absolute inset-y-0" style={at(h.a, h.b)}>
              {h.period === null ? (
                <span title={`${h.name}, ${clockRange(h.a, h.b)}`} className="absolute inset-x-0 bottom-1 truncate text-center text-[10.5px] text-faint">{h.name}</span>
              ) : (
                <>
                  <span className="flex h-5 items-baseline gap-1.5 overflow-hidden px-1 whitespace-nowrap"><b className="font-heading text-[13px] font-semibold">P{h.period + 1}</b><span className="text-[11.5px] text-muted-foreground tabular-nums">{clock(h.a)}</span></span>
                  <FreeThen a={h.a} b={h.b} />
                </>
              )}
            </div>
          ))}
        </div>
      </header>
      {shift.ownerIds.map((ownerId) => (
        <div key={ownerId} className={cn("grid items-center border-b border-border/60 last:border-b-0", NAME_COL, dense ? "h-[42px]" : "h-[52px]")}>
          <button type="button" onClick={() => openClass(ownerId)} className="sticky left-0 z-10 flex h-full min-w-0 items-center gap-1 bg-card pr-1.5 pl-3.5 text-left outline-none hover:text-primary-strong focus-visible:underline">
            <span className={cn("line-clamp-2 font-heading leading-[1.15] font-semibold", board.sections(ownerId).length > 1 || dense ? "text-[13px]" : "text-[15px]")}>{w.owner(ownerId)}</span>
            {board.hasOwnDay(ownerId, weekday) ? <span title={c.ownDay} className="shrink-0 text-faint"><ClockIcon className="size-3" aria-label={c.ownDay} /></span> : null}
          </button>
          <div className={cn("relative mr-3.5", dense ? "h-[36px]" : "h-[44px]")}>
            {board.slots(ownerId, weekday).map((s) => {
              const key = keyOf(ownerId, weekday, s.period);
              const l = board.lesson(key);
              const style = at(s.a, s.b);
              if (!l) {
                const label = c.empty(w.owner(ownerId), s.period + 1);
                return canEdit ? (
                  <button key={key} type="button" data-cell aria-label={label} title={clockRange(s.a, s.b)} onClick={() => openClass(ownerId, key)} style={style} className="absolute inset-y-0 grid place-items-center rounded-[7px] text-transparent shadow-[inset_0_0_0_1.5px_rgb(16_24_40/0.1)] outline-none hover:bg-sunk hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-primary"><PlusIcon className="size-4" /></button>
                ) : (
                  <span key={key} data-cell role="img" aria-label={label} style={style} className="absolute inset-y-0 rounded-[7px] bg-sunk" />
                );
              }
              const clash = bad.get(key);
              const people = teachersOf(l);
              const full = people.map((t) => teacher(t)?.name ?? "").join(" + ") || viewsCopy.noTeacher;
              const brief = people.map((t) => firstName(teacher(t)?.name ?? "")).join(" + ") || viewsCopy.noTeacher;
              const note = clash ? c.inOther(firstName(teacher(clash.staffId)?.name ?? ""), w.names(clash.other.sectionIds)) : null;
              return (
                <button
                  key={key}
                  type="button"
                  data-cell
                  data-t={people.join(" ")}
                  data-s={l.subjectId ?? l.label ?? ""}
                  onClick={() => openClass(ownerId, key)}
                  title={`${w.what(l)}, ${note ?? full}, ${viewsCopy.timeRange(clockAp(s.a), clockAp(s.b))}`}
                  style={{ ...w.tone(l), ...style }}
                  className={cn(
                    "@container absolute inset-y-0 flex flex-col justify-center overflow-hidden rounded-[7px] px-1.5 text-left leading-[1.25] transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    clash ? "bg-card text-danger shadow-[inset_0_0_0_2px_var(--danger)]" : "bg-[var(--tint)] text-[var(--ink)] hover:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ink)_45%,transparent)]",
                  )}
                >
                  <b className={cn("block w-full truncate font-semibold", dense ? "text-[12.5px]" : "text-[13px]")}>
                    <Name full={w.what(l)} short={w.short(l)} />
                  </b>
                  <span className={cn("block w-full truncate", dense ? "text-[11px]" : "text-[11.5px]")}>
                    {note ?? <><span className="@max-[84px]:hidden">{full}</span><span className="hidden @max-[84px]:inline">{brief}</span></>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

/** The subject's name, or its short form where the period is too narrow for this name. */
function Name({ full, short }: { full: string; short: string }) {
  const [long, brief] =
    full.length <= 8 ? ["@max-[58px]:hidden", "hidden @max-[58px]:inline"]
    : full.length <= 11 ? ["@max-[80px]:hidden", "hidden @max-[80px]:inline"]
    : full.length <= 14 ? ["@max-[98px]:hidden", "hidden @max-[98px]:inline"]
    : ["@max-[126px]:hidden", "hidden @max-[126px]:inline"];
  return <><span className={long}>{full}</span><span className={brief}>{short}</span></>;
}

/** How many teachers have no class at this time, and who: by the clock, so a teacher of another shift counts right. */
function FreeThen({ a, b }: { a: number; b: number }) {
  const { bundle, board, date } = useTimetable();
  const { weekday, openTeacher } = useDesk();
  const w = useWords();
  const day = useMemo(() => board.placed(date).filter((l) => l.weekday === weekday), [board, date, weekday]);
  const free = useMemo(() => freeTeachers(bundle.teachers.filter((t) => t.active && t.teachesClasses).map((t) => t.staffId), day, { a, b }), [bundle.teachers, day, a, b]);
  const teaches = (staffId: string) => [...new Set(board.placed(date).filter((l) => teachersOf(l).includes(staffId)).map((l) => w.what(l)))].join(", ");
  const time = viewsCopy.timeRange(clockAp(a), clockAp(b));
  const parts = [{ title: c.atSchool, list: free.filter((f) => f.between) }, { title: c.others, list: free.filter((f) => !f.between) }].filter((p) => p.list.length);
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={c.freeLabel(free.length, time)} className="absolute inset-x-0 bottom-0 h-[22px] truncate rounded-md bg-primary-tint px-1 text-center text-[12px] font-semibold text-primary-strong tabular-nums outline-none hover:shadow-[inset_0_0_0_1.5px_var(--primary)] focus-visible:ring-2 focus-visible:ring-primary data-[popup-open]:bg-primary data-[popup-open]:text-white">
        {c.free(free.length)}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="center" sideOffset={6} className="z-50">
          <Popover.Popup className="flex max-h-[min(480px,var(--available-height))] w-[340px] flex-col rounded-[14px] bg-popover p-2 text-sm shadow-pop outline-none">
            <b className="px-2 pt-1.5 pb-2 font-heading text-[15px] font-semibold">{c.freeTitle(time)}</b>
            <div className="min-h-0 overflow-y-auto">
              {parts.map((p) => (
                <div key={p.title}>
                  {parts.length > 1 ? <div className="px-2 pt-1.5 pb-0.5 text-[12px] font-semibold text-muted-foreground">{p.title}</div> : null}
                  {p.list.map((f) => (
                    <button key={f.staffId} type="button" onClick={() => openTeacher(f.staffId)} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[9px] px-2 py-1 text-left -outline-offset-2 hover:bg-sunk focus-visible:outline-2 focus-visible:outline-primary">
                      <Face name={w.person(f.staffId)} seed={f.staffId} size={28} />
                      <span className="min-w-0 flex-1 leading-[1.3]">
                        <b className="block truncate text-[13.5px] font-semibold">{w.person(f.staffId)}</b>
                        <span className="block truncate text-[12.5px] text-muted-foreground">{teaches(f.staffId)}</span>
                      </span>
                      <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">{f.first === null || f.last === null ? c.notToday : c.today(f.today, clockRange(f.first, f.last))}</span>
                    </button>
                  ))}
                </div>
              ))}
              {free.length === 0 ? <p className="px-2 pb-2 text-muted-foreground">{c.freeNone}</p> : null}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
