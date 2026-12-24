"use client";

import { ArrowRightIcon, PlusIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { timingsCopy as c } from "./copy/timings";
import { clockAp, useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { Seg, btn, inputClass } from "./page-parts";
import { BadFieldsProvider, FieldError, NumberField, TimeField, useBadFields } from "./timings-fields";
import * as m from "./timings-math";
import { ClassPicker, DayBar, ToneDot, WeekBars, rangeOf, toneOf } from "./timings-parts";
import { PRESETS } from "./timings-presets";
import { useTimetable } from "./use-timetable";

type Shift = { key: number; preset: string; name: string; numbers: m.DayNumbers };
const MAX_SHIFTS = 4;
const f = c.first;

/** The first visit: a school day from a few numbers, drawn as it changes, then on to the lessons. */
export function FirstVisit() {
  const { board, bundle, apply } = useTimetable();
  const desk = useDesk();
  const bad = useBadFields();
  const root = useRef<HTMLDivElement>(null);
  const [shifts, setShifts] = useState<Shift[]>(() => [{ key: 0, preset: "full", name: PRESETS[2]!.name, numbers: PRESETS[2]!.numbers }]);
  const [at, setAt] = useState(0);
  const [who, setWho] = useState<Record<string, number>>(() => Object.fromEntries(bundle.sections.map((s) => [s.id, 0])));
  const [asking, setAsking] = useState(false);
  const [tried, setTried] = useState(false);

  const index = Math.max(0, shifts.findIndex((s) => s.key === at));
  const shift = shifts[index]!;
  const n = shift.numbers;
  const weeks = shifts.map((s) => m.makeWeek(s.numbers, c.tiffin));
  const week = weeks[index]!;
  const day = week[0]!;
  const range = rangeOf(weeks.flat());
  const presetDays = PRESETS.map((p) => m.makeDay(p.numbers, c.tiffin));
  const presetRange = rangeOf(presetDays);
  const on = (key: number) => bundle.sections.filter((s) => who[s.id] === key).map((s) => s.id);
  const left = bundle.sections.filter((s) => who[s.id] === undefined).map((s) => s.id);
  const names = (ids: readonly string[], max = 6) => c.list(m.classNames(bundle.sections, ids), max);
  const nameBad = (s: Shift) => m.nameProblem(s.name, shifts.filter((o) => o !== s).map((o) => o.name));
  const nameError = nameBad(shift);
  const dayBad = (i: number) => m.dayProblem(weeks[i]![0]!);
  const nobody = shifts.find((s) => on(s.key).length === 0);

  const patch = (change: Partial<Shift>) => setShifts((all) => all.map((s) => (s.key === shift.key ? { ...s, ...change } : s)));
  const set = (change: Partial<m.DayNumbers>) => {
    const next = { ...n, ...change };
    // Fewer periods can leave the tiffin, or Saturday's end, past the end of the day.
    if (next.breakAfter >= next.periods) next.breakAfter = Math.max(0, next.periods - 1);
    next.satPeriods = change.periods !== undefined ? Math.ceil(next.periods / 2) : Math.min(next.satPeriods, next.periods);
    patch({ numbers: next });
  };
  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    const typed = !PRESETS.some((x) => shift.name === x.name || shift.name.startsWith(`${x.name} `));
    patch({ preset: id, numbers: p.numbers, ...(typed ? {} : { name: m.freeName(p.name, shifts.filter((s) => s !== shift).map((s) => s.name)) }) });
  };
  const toggle = (ids: string[]) => {
    setAsking(false);
    const take = ids.every((id) => who[id] === shift.key);
    setWho((was) => {
      const next = { ...was };
      for (const id of ids) {
        if (take) delete next[id];
        else next[id] = shift.key;
      }
      return next;
    });
  };
  const addShift = () => {
    const p = PRESETS.find((x) => !shifts.some((s) => s.preset === x.id)) ?? PRESETS[0]!;
    const key = Math.max(...shifts.map((s) => s.key)) + 1;
    setShifts([...shifts, { key, preset: p.id, name: m.freeName(p.name, shifts.map((s) => s.name)), numbers: p.numbers }]);
    setWho((was) => ({ ...was, ...Object.fromEntries(left.map((id) => [id, key])) }));
    setAt(key);
    setAsking(false);
    setTried(false);
  };
  const removeShift = (key: number) => {
    const rest = shifts.filter((s) => s.key !== key);
    setShifts(rest);
    setAt(rest[0]!.key);
    // Its classes go back to the first shift rather than to none.
    setWho((was) => Object.fromEntries(Object.entries(was).map(([id, k]) => [id, k === key ? rest[0]!.key : k])));
  };

  const create = (without: boolean) => {
    setTried(true);
    const wrong = shifts.find((s, i) => nameBad(s) || dayBad(i));
    if (wrong) return setAt(wrong.key);
    if (nobody) return setAt(nobody.key);
    if (bad.count > 0) return;
    if (left.length && !without) return setAsking(true);
    let next = board;
    for (const [i, s] of shifts.entries()) {
      next = board.with(edits.addTiming(next, s.name.trim(), weeks[i]!, on(s.key)).doc);
    }
    apply(next.doc);
    root.current?.scrollIntoView({ block: "start" });
    const first = bundle.sections.find((s) => who[s.id] !== undefined);
    if (first) desk.openClass(next.ownerOf(first.id, next.dates[0]!));
  };

  const label = "text-[13px] font-semibold";
  return (
    <div ref={root} className="grid scroll-mt-40 gap-4" style={toneOf(index)}>
      <Steps />
      <section className="rounded-[14px] bg-card shadow-card">
        <div className="flex flex-wrap items-end justify-between gap-3 px-7 pt-6">
          <div>
            <h2 className="font-heading text-[24px] leading-tight font-semibold tracking-[-0.01em]">{f.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{f.sub}</p>
          </div>
          {shifts.length > 1 ? (
            <div role="group" aria-label={f.shifts} className="flex flex-wrap gap-1.5">
              {shifts.map((s, i) => (
                <span key={s.key} style={toneOf(i)} className={cn("flex h-9 items-center rounded-full", s === shift ? "bg-[var(--tint)]" : "hover:bg-sunk")}>
                  <button type="button" aria-pressed={s === shift} onClick={() => setAt(s.key)} className={cn("flex h-full items-center gap-2 rounded-full pr-1.5 pl-3.5 text-[13.5px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary", s === shift && "text-[var(--ink)]")}>
                    <ToneDot tone={toneOf(i)} />{s.name || "…"}<span className="font-normal tabular-nums opacity-80">{f.count(on(s.key).length)}</span>
                  </button>
                  <button type="button" aria-label={f.removeShift(s.name)} title={f.removeShift(s.name)} onClick={() => removeShift(s.key)} className="mr-1.5 grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><XIcon className="size-3.5" /></button>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div role="radiogroup" aria-label={f.ready} className="mt-5 grid grid-cols-3 gap-3 px-7">
          {PRESETS.map((p, i) => {
            const picked = shift.preset === p.id;
            const d = presetDays[i]!;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={picked}
                onClick={() => pick(p.id)}
                className={cn(
                  "rounded-[12px] px-4 pt-3 pb-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                  picked ? "bg-[var(--tint)] shadow-[inset_0_0_0_2px_var(--ink)]" : "shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk",
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <b className="font-heading text-base font-semibold">{p.name}</b>
                  <span className="text-[12.5px] text-muted-foreground tabular-nums">{c.range(clockAp(d.start), clockAp(m.endOf(d)))}</span>
                </span>
                <DayBar day={d} range={presetRange} numbers={false} className="mt-2.5 h-4" />
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid grid-cols-[326px_minmax(0,1fr)] gap-8 border-t border-border px-7 py-5">
          <BadFieldsProvider value={bad.report}>
            <div key={shift.key} className="grid content-start gap-4">
              {shifts.length > 1 ? (
                <label className="grid gap-1.5">
                  <span className={label}>{c.name}</span>
                  <input className={cn(inputClass, "font-semibold", nameError && "border-danger")} maxLength={m.MAX_NAME} aria-invalid={nameError !== null} value={shift.name} onChange={(e) => patch({ name: e.target.value })} />
                  {nameError ? <FieldError>{nameError === "empty" ? c.nameEmpty : nameError === "long" ? c.nameLong : c.nameTaken}</FieldError> : null}
                </label>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <div className="grid content-start gap-1.5"><span className={label}>{c.start}</span><TimeField label={c.start} value={n.start} onChange={(start) => set({ start })} /></div>
                <div className="grid content-start gap-1.5"><span className={label}>{f.periods}</span><NumberField label={f.periods} value={n.periods} min={1} max={14} step={1} less={f.fewer} more={f.more} bad={f.periodsBad(1, 14)} onChange={(periods) => set({ periods })} /></div>
                <div className="grid content-start gap-1.5"><span className={label}>{f.each}</span><NumberField label={f.each} value={n.min} unit={c.min} onChange={(min) => set({ min })} /></div>
                {n.breakAfter ? <div className="grid content-start gap-1.5"><span className={label}>{f.breakMin}</span><NumberField label={f.breakMin} value={n.breakMin} unit={c.min} onChange={(breakMin) => set({ breakMin })} /></div> : null}
              </div>
              <div className="grid gap-1.5">
                <span className={label}>{f.breakAfter}</span>
                <div role="radiogroup" aria-label={f.breakAfter} className="flex flex-wrap gap-1">
                  {Array.from({ length: n.periods }, (_, i) => i).map((p) => (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={n.breakAfter === p}
                      onClick={() => set({ breakAfter: p })}
                      className={cn("h-8 min-w-8 rounded-lg bg-neutral-tint px-2 text-[13px] font-semibold text-ink-2 outline-none hover:bg-[#E4E7EC] focus-visible:ring-2 focus-visible:ring-primary", n.breakAfter === p && "bg-[var(--bar)] text-[var(--ink)] hover:bg-[var(--bar)]")}
                    >
                      {p === 0 ? f.noBreak : c.period(p)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="grid justify-items-start gap-1.5">
                  <span className={label}>{f.saturday}</span>
                  <Seg label={f.saturday} value={n.saturday} onChange={(saturday) => set({ saturday })} options={[{ value: "full", label: f.satFull }, { value: "half", label: f.satHalf }, { value: "off", label: f.satOff }]} />
                </div>
                {n.saturday === "half" ? (
                  <div><NumberField small label={f.satPeriods} value={n.satPeriods} min={1} max={n.periods} step={1} less={f.fewer} more={f.more} bad={f.periodsBad(1, n.periods)} onChange={(satPeriods) => set({ satPeriods })} /></div>
                ) : null}
              </div>
            </div>
          </BadFieldsProvider>
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 px-2.5">
              <p className="font-heading text-[22px] font-semibold text-[var(--ink)] tabular-nums">{c.range(clockAp(day.start), clockAp(m.endOf(day)))}</p>
              <p className="text-[13px] text-muted-foreground">{f.aWeek(week.reduce((sum, d) => sum + m.periodsIn(d), 0))}</p>
            </div>
            <WeekBars tall days={week} range={range} />
            {dayBad(index) === "midnight" ? <div className="mt-2 px-2.5"><FieldError>{c.midnight}</FieldError></div> : null}
            <p className="mt-3 px-2.5 text-[12.5px] text-muted-foreground">{f.moreLater}</p>
          </div>
        </div>

        <div className="border-t border-border px-7 py-5">
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="font-heading text-lg font-semibold">{f.who}</h3>
            <span className="text-[13px] text-muted-foreground">{on(shift.key).length === bundle.sections.length ? f.allClasses : f.count(on(shift.key).length)}</span>
            {shifts.length < MAX_SHIFTS ? <button type="button" onClick={addShift} className={cn(btn.secSm, "ml-auto")}><PlusIcon />{left.length ? f.secondFor(left.length) : f.second}</button> : null}
          </div>
          <ClassPicker
            sections={bundle.sections}
            onToggle={toggle}
            place={(id) => {
              const i = shifts.findIndex((s) => s.key === who[id]);
              return i === index ? { here: true } : { here: false, name: shifts[i]?.name ?? null, tone: i < 0 ? null : toneOf(i) };
            }}
          />
        </div>

        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-b-[14px] border-t border-border bg-card px-7 py-3.5">
          <div className="min-w-0 flex-1 text-[13.5px]" role="status">
            {tried && nobody ? <FieldError>{f.nobody(nobody.name)}</FieldError>
              : tried && bad.count > 0 ? <FieldError>{c.fixRed}</FieldError>
              : left.length ? (
                <>
                  <b className="font-semibold text-danger">{f.left(names(left))}</b>{" "}
                  {asking ? <span className="text-ink-2">{f.leftWhy}</span> : <button type="button" className={btn.link} onClick={() => setWho((was) => ({ ...was, ...Object.fromEntries(left.map((id) => [id, shift.key])) }))}>{c.addHere}</button>}
                </>
              ) : null}
          </div>
          {asking && left.length ? (
            <>
              <button type="button" className={btn.ghost} onClick={() => create(true)}>{f.goWithout}</button>
              <button type="button" className={btn.pri} onClick={() => { setWho((was) => ({ ...was, ...Object.fromEntries(left.map((id) => [id, shift.key])) })); setAsking(false); }}>{c.addHere}</button>
            </>
          ) : (
            <button type="button" className={cn(btn.pri, "h-10 px-5")} onClick={() => create(false)}>{f.go}<ArrowRightIcon /></button>
          )}
        </div>
      </section>
    </div>
  );
}

/** Where this is going: three steps, the first one now. */
function Steps() {
  return (
    <ol className="grid grid-cols-3 gap-6 px-1">
      {f.steps.map((name, i) => (
        <li key={name} aria-current={i === 0 ? "step" : undefined} className={cn("border-t-[3px] pt-2.5", i === 0 ? "border-primary" : "border-foreground/10")}>
          <span className={cn("flex items-center gap-2 font-heading text-[15px] font-semibold", i > 0 && "text-ink-2")}>
            <span className={cn("grid size-5 place-items-center rounded-full font-sans text-xs", i === 0 ? "bg-primary text-white" : "bg-foreground/10 text-ink-2")}>{i + 1}</span>
            {name}
          </span>
          <span className="mt-0.5 block pl-7 text-[12.5px] text-muted-foreground">{f.stepNotes[i]}</span>
        </li>
      ))}
    </ol>
  );
}
