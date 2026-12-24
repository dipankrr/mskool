"use client";

import { WEEKDAYS, sameDay, timingOf, type TimetableDay } from "@repo/contracts/timetable";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import type { Doc } from "@repo/contracts/timetable-board";
import { timingsCopy as c } from "./copy/timings";
import { DAYS, DAYS_LONG, clockAp, dayNames, useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { Seg, btn, inputClass } from "./page-parts";
import { changedCells } from "@repo/contracts/timetable-save";
import { DayEditor } from "./timings-day-editor";
import { BadFieldsProvider, FieldError, useBadFields } from "./timings-fields";
import * as m from "./timings-math";
import { ClassPicker, ImpactNotes, ToneDot, WeekBars, toneOf } from "./timings-parts";
import { PRESETS } from "./timings-presets";
import { useTimetable } from "./use-timetable";

/**
 * SCHOOL TIMINGS: every shift of the school, who follows it and the shape of
 * its week. Works on a copy: the timetable changes once, on Save, after the
 * footer has said what that does to lessons already there.
 */
export function TimingsDialog({ timingId, weekday: openDay, onClose }: { timingId?: string; weekday?: number; onClose: () => void }) {
  const { board, bundle, apply } = useTimetable();
  const desk = useDesk();
  const [start] = useState(board);
  const [draft, setDraft] = useState(board);
  const setup = draft.setup;
  const [wantedId, setId] = useState(timingId ?? timingOf(board.setup, desk.ownerId)?.id ?? "");
  const timing = setup.timings.find((t) => t.id === wantedId) ?? setup.timings[0];
  const [weekday, setWeekday] = useState(() => openDay ?? Math.max(0, timing?.days.findIndex(Boolean) ?? 0));
  const [single, setSingle] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [tried, setTried] = useState(false);
  const bad = useBadFields();
  const nameRef = useRef<HTMLInputElement>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (fresh) nameRef.current?.select();
  }, [fresh]);

  const later = useDeferredValue(draft);
  const final = useMemo(() => edits.splitUneven(later.doc, later), [later]);
  const impact = useMemo(() => m.impactOf(start, start.with(final)), [start, final]);
  const changed = useMemo(() => JSON.stringify(setup) !== JSON.stringify(start.setup) || changedCells(start.doc, draft.doc).length > 0, [draft, setup, start]);
  if (!timing) return null;

  const edit = (doc: Doc) => {
    setNote(null);
    setAsking(false);
    setDraft(draft.with(doc));
  };
  const open = (id: string, d?: number) => {
    const days = setup.timings.find((t) => t.id === id)?.days ?? [];
    setId(id);
    setWeekday(d ?? Math.max(0, days.findIndex(Boolean)));
    setSingle(false);
    setNote(null);
  };
  const add = (name: string, days: m.Week) => {
    const out = edits.addTiming(draft, m.freeName(name, setup.timings.map((t) => t.name)), days);
    edit(out.doc);
    setId(out.id);
    setWeekday(Math.max(0, days.findIndex(Boolean)));
    setSingle(false);
    setFresh(out.id);
  };
  const followers = (id: string) => bundle.sections.filter((s) => setup.sectionTimings[s.id] === id).map((s) => s.id);
  const names = (ids: readonly string[], max?: number) => c.list(m.classNames(bundle.sections, ids), max);
  const index = setup.timings.findIndex((t) => t.id === timing.id);
  const mine = followers(timing.id);
  const without = bundle.sections.filter((s) => !setup.timings.some((t) => t.id === setup.sectionTimings[s.id])).map((s) => s.id);

  const move = (ids: string[]) => {
    const coming = ids.filter((id) => !mine.includes(id));
    if (coming.length === 0) return setNote(c.takeOut);
    const doc = edits.moveSections(draft, coming, timing.id);
    const extra = bundle.sections.filter((s) => doc.setup.sectionTimings[s.id] !== setup.sectionTimings[s.id] && !coming.includes(s.id)).map((s) => s.id);
    edit(doc);
    if (extra.length) setNote(c.sitTogether(c.list(bundle.sections.filter((s) => extra.includes(s.id) || coming.some((id) => id === s.id && setup.groups.some((g) => g.sectionIds.includes(id)))).map((s) => `${s.className} ${s.name}`))));
  };

  const day = timing.days[weekday] ?? null;
  const group = m.alike(timing.days, weekday);
  const scope = single ? [weekday] : group;
  const short = DAYS[weekday]!;
  const setDay = (days: readonly number[], next: TimetableDay | null) => edit(edits.setDays(draft, timing.id, days, next));
  // The other shapes this week already has: what "Same as" can copy.
  const others = WEEKDAYS.filter((d) => timing.days[d] && !sameDay(timing.days[d], day) && m.alike(timing.days, d)[0] === d).map((d) => m.alike(timing.days, d));
  const taken = nameTrouble(timing.name, setup.timings.filter((t) => t.id !== timing.id).map((t) => t.name));
  const own = setup.exceptions.filter((e) => mine.includes(e.sectionId));

  const close = () => (changed ? setAsking(true) : onClose());
  const save = () => {
    const trouble = m.setupTrouble(setup, timing.id);
    setTried(true);
    if (trouble && trouble.timingId === timing.id && !("weekday" in trouble)) return nameRef.current?.focus();
    if (trouble) return open(trouble.timingId, "weekday" in trouble ? trouble.weekday : weekday);
    if (bad.count > 0) return;
    apply(m.tidy(edits.splitUneven(draft.doc, draft)));
    toast.success(c.saved);
    onClose();
  };
  const wrong = tried && (bad.count > 0 || m.setupTrouble(setup) !== null);

  return (
    <Dialog open onOpenChange={(on) => (on ? undefined : close())}>
      <DialogContent
        aria-label={c.title}
        className="h-[min(740px,calc(100vh-40px))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-[1120px]"
        style={toneOf(index)}
      >
        <div className="border-b border-border px-6 py-4"><DialogTitle className="text-xl">{c.title}</DialogTitle></div>
        <div className="grid min-h-0 grid-cols-[208px_minmax(0,1fr)_392px]">
          <nav aria-label={c.title} className="flex min-h-0 flex-col gap-0.5 overflow-y-auto border-r border-border p-3">
            {setup.timings.map((t, i) => {
              const main = m.longest(t.days);
              const on = t.id === timing.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  style={toneOf(i)}
                  onClick={() => open(t.id)}
                  className={cn("rounded-[10px] px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-primary", on ? "bg-[var(--tint)]" : "hover:bg-sunk")}
                >
                  <span className="flex items-center gap-2"><ToneDot tone={toneOf(i)} /><b className={cn("truncate font-heading text-[15px] font-semibold", on && "text-[var(--ink)]")}>{t.name.trim() || "…"}</b></span>
                  <span className="mt-0.5 block text-[12.5px] text-ink-2 tabular-nums">{main ? c.range(clockAp(main.start), clockAp(m.endOf(main))) : c.noDays}</span>
                  <span className="line-clamp-2 text-[12.5px] text-muted-foreground">{names(followers(t.id)) || c.noClasses}</span>
                </button>
              );
            })}
            <DropdownMenu>
              <DropdownMenuTrigger className={cn(btn.ghostSm, "mt-1 justify-start px-3 text-primary-strong")} disabled={setup.timings.length >= m.MAX_TIMINGS} title={setup.timings.length >= m.MAX_TIMINGS ? c.tooMany : undefined}>
                <PlusIcon />{c.addTiming}
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-auto min-w-56">
                {setup.timings.map((t, i) => (
                  <DropdownMenuItem key={t.id} onClick={() => add(t.name, t.days)}><ToneDot tone={toneOf(i)} />{c.copyOf(t.name)}</DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                {PRESETS.map((p) => <DropdownMenuItem key={p.id} onClick={() => add(p.name, m.makeWeek(p.numbers, c.tiffin))}>{p.name}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>

          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-5 py-4">
            <div className="grid gap-1.5">
              <label htmlFor="timing-name" className="text-[13px] font-semibold">{c.name}</label>
              <div className="flex gap-1.5">
                <input
                  id="timing-name"
                  ref={nameRef}
                  value={timing.name}
                  maxLength={m.MAX_NAME}
                  aria-invalid={taken !== null}
                  onChange={(e) => edit(edits.renameTiming(draft, timing.id, e.target.value))}
                  className={cn(inputClass, "max-w-[300px] font-semibold", taken && "border-danger")}
                />
                <button
                  type="button"
                  aria-label={c.remove}
                  title={setup.timings.length === 1 ? c.removeLast : mine.length ? c.removeFirst : c.remove}
                  disabled={mine.length > 0 || setup.timings.length === 1}
                  onClick={() => {
                    edit(edits.removeTiming(draft, timing.id));
                    const next = setup.timings.find((t) => t.id !== timing.id)!;
                    setId(next.id);
                    setWeekday(Math.max(0, next.days.findIndex(Boolean)));
                    setSingle(false);
                  }}
                  className={cn(btn.iconSm, "mt-[3px] hover:text-danger")}
                >
                  <Trash2Icon />
                </button>
              </div>
              {taken ? <FieldError>{taken}</FieldError> : null}
            </div>

            <div className="grid gap-2">
              <span className="text-[13px] font-semibold">{c.classes}</span>
              <ClassPicker
                sections={bundle.sections}
                onToggle={move}
                place={(id) => {
                  const at = setup.timings.findIndex((t) => t.id === setup.sectionTimings[id]);
                  return at === index ? { here: true } : { here: false, name: setup.timings[at]?.name ?? null, tone: at < 0 ? null : toneOf(at) };
                }}
              />
              {note ? <p role="status" className="text-[12.5px] text-muted-foreground">{note}</p> : null}
              {without.length ? (
                <p className="text-[12.5px] font-medium text-danger">
                  {c.without(names(without))}{" "}
                  <button type="button" className={cn(btn.link, "ml-1")} onClick={() => move(without)}>{c.addHere}</button>
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <span className="text-[13px] font-semibold">{c.week}</span>
              <div className="-mx-2.5">
                <WeekBars days={timing.days} picked={scope} onPick={(d) => { setWeekday(d); setSingle(false); }} />
              </div>
              {own.length ? (
                <p className="text-[12.5px] text-muted-foreground">
                  {c.ownDays} {WEEKDAYS.flatMap((d) => {
                    const ids = own.filter((e) => e.weekday === d).map((e) => e.sectionId);
                    return ids.length ? [c.ownDayOf(DAYS[d]!, names(ids, 3))] : [];
                  }).join(" · ")}
                </p>
              ) : null}
            </div>
          </div>

          <div className="min-h-0 overflow-y-auto border-l border-border px-5 py-4">
            <div className="flex min-h-8 items-center justify-between gap-2">
              <h3 className="font-heading text-lg font-semibold">{!day ? c.noSchoolOn(DAYS_LONG[weekday]!) : scope.length > 1 ? dayNames(scope) : DAYS_LONG[weekday]}</h3>
              {group.length > 1 ? (
                <Seg label={c.which} value={single ? "one" : "all"} onChange={(v) => setSingle(v === "one")} options={[{ value: "all", label: dayNames(group) }, { value: "one", label: c.only(short) }]} />
              ) : null}
            </div>
            <div className="mt-2 mb-3.5 flex flex-wrap gap-1.5">
              {scope.length === 1 ? others.slice(0, 3).map((g) => (
                <button key={g[0]} type="button" className={btn.secSm} onClick={() => { setDay([weekday], timing.days[g[0]!]!); setSingle(false); }}>{c.sameAs(dayNames(g))}</button>
              )) : null}
              {day && m.periodsIn(day) > Math.max(1, Math.ceil(m.periodsIn(m.longest(timing.days)) / 2)) ? <button type="button" className={btn.secSm} onClick={() => { setDay([weekday], m.halfDay(day)); setSingle(true); }}>{c.half(short)}</button> : null}
              {day ? <button type="button" className={btn.secSm} onClick={() => { setDay([weekday], null); setSingle(false); }}>{c.off(short)}</button> : null}
              {!day && others.length === 0 ? <button type="button" className={btn.secSm} onClick={() => setDay([weekday], m.makeWeek(PRESETS[1]!.numbers, c.tiffin)[0]!)}><PlusIcon />{c.addPeriod}</button> : null}
            </div>
            {day ? (
              <BadFieldsProvider value={bad.report}>
                <DayEditor
                  key={`${timing.id}|${weekday}`}
                  day={day}
                  onChange={(next) => setDay(scope, next)}
                  onTakeOut={(i) => edit(edits.removePeriod(draft, { timingId: timing.id }, scope, i))}
                />
              </BadFieldsProvider>
            ) : null}
          </div>
        </div>

        <div className="flex items-end gap-4 border-t border-border px-6 py-3.5">
          {asking ? (
            <p role="alert" className="flex h-9 flex-1 items-center font-semibold">{c.leaveAsk}</p>
          ) : (
            <div className="min-w-0 flex-1 self-center">
              {wrong ? <FieldError>{c.fixRed}</FieldError> : null}
              {changed ? <ImpactNotes impact={impact} /> : null}
            </div>
          )}
          <div className="flex shrink-0 gap-2">
            {asking ? (
              <>
                <button type="button" className={btn.sec} onClick={() => setAsking(false)} autoFocus>{c.keepEditing}</button>
                <button type="button" className={cn(btn.pri, "bg-danger hover:bg-[#912018]")} onClick={onClose}>{c.leave}</button>
              </>
            ) : (
              <>
                <button type="button" className={btn.ghost} onClick={onClose}>{c.cancel}</button>
                <button type="button" className={btn.pri} disabled={!changed && bad.count === 0} onClick={save}>{c.save}</button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function nameTrouble(name: string, others: string[]): string | null {
  const problem = m.nameProblem(name, others);
  return problem === "empty" ? c.nameEmpty : problem === "long" ? c.nameLong : problem === "taken" ? c.nameTaken : null;
}
