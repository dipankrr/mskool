"use client";

import { timingOf, type TimetableDay } from "@repo/contracts/timetable";
import { useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { timingsCopy as c } from "./copy/timings";
import { DAYS_LONG, clockAp, useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { DeskDialog, Seg, btn } from "./page-parts";
import { changedCells } from "@repo/contracts/timetable-save";
import { DayEditor } from "./timings-day-editor";
import { BadFieldsProvider, FieldError, useBadFields } from "./timings-fields";
import * as m from "./timings-math";
import { DayBar, ImpactNotes, rangeOf, toneOf } from "./timings-parts";
import { useTimetable } from "./use-timetable";

type Scope = "only" | "class" | "timing";

/** One class's own version of a weekday, or the same change for its whole class or everyone on its timings. */
export function OwnDayDialog({ ownerId, weekday, onClose }: { ownerId: string; weekday: number; onClose: () => void }) {
  const { board: live, bundle, apply, ownerName } = useTimetable();
  const desk = useDesk();
  const [board] = useState(live);
  const bad = useBadFields();
  const timing = timingOf(board.setup, ownerId);
  const lead = board.sections(ownerId)[0]!;
  const usual = timing?.days[weekday] ?? null;
  const now = board.day(ownerId, weekday);
  const whole = m.wholeDay(board, lead, weekday);
  const total = m.periodsIn(whole);
  const cut = m.cutOf(now, whole);

  const [kind, setKind] = useState<m.OwnDayChoice["kind"]>(() => (!board.hasOwnDay(ownerId, weekday) ? "usual" : !now ? "off" : cut !== null && cut < total ? "end" : "custom"));
  const [after, setAfter] = useState(cut ?? total);
  const [custom, setCustom] = useState(() => ({ base: now ?? whole, day: now ?? whole, steps: [] as m.DayStep[] }));
  const [scope, setScope] = useState<Scope>("only");
  const [tried, setTried] = useState(false);

  const targets = useMemo(() => {
    const mine = m.withGroups(board.setup, board.sections(ownerId));
    const classIds = new Set(bundle.sections.filter((s) => mine.includes(s.id)).map((s) => s.classId));
    const mates = m.withGroups(board.setup, bundle.sections.filter((s) => classIds.has(s.classId) && timingOf(board.setup, s.id)).map((s) => s.id));
    const everyone = bundle.sections.filter((s) => timing && board.setup.sectionTimings[s.id] === timing.id).map((s) => s.id);
    return { mine, mates, everyone, classes: m.classNames(bundle.sections, bundle.sections.filter((s) => classIds.has(s.classId)).map((s) => s.id)) };
  }, [board, bundle, ownerId, timing]);

  const choice: m.OwnDayChoice | null =
    kind === "end" ? { kind, after } : kind === "custom" ? (custom.base ? { kind, base: custom.base, steps: custom.steps } : null) : { kind };
  const target: m.OwnDayTarget = scope === "timing" && timing && kind !== "usual" ? { timingId: timing.id } : { sectionIds: scope === "only" ? targets.mine : targets.mates };
  const input = useDeferredValue(JSON.stringify({ choice, target }));
  const next = useMemo(() => {
    const at = JSON.parse(input) as { choice: m.OwnDayChoice | null; target: m.OwnDayTarget };
    if (!at.choice) return board;
    const doc = m.applyOwnDay(board, at.target, weekday, at.choice);
    return board.with(edits.splitUneven(doc, board.with(doc)));
  }, [input, board, weekday]);
  const impact = useMemo(() => m.impactOf(board, next), [board, next]);
  const changed = useMemo(() => JSON.stringify(next.setup) !== JSON.stringify(board.setup) || changedCells(board.doc, next.doc).length > 0, [board, next]);

  const name = ownerName(ownerId);
  const dayName = DAYS_LONG[weekday]!;
  if (!timing) {
    return (
      <DeskDialog title={c.own.title(dayName, name)} body={c.own.noTiming} confirm={c.own.openTimings} pending={false} onClose={onClose} onSubmit={() => desk.setDialog({ kind: "timings" })} />
    );
  }

  const shown: TimetableDay | null = kind === "usual" ? usual : kind === "off" ? null : kind === "end" ? whole && edits.endAfter(whole, after) : custom.day;
  const trouble = kind === "custom" && (bad.count > 0 || m.dayProblem(custom.day) !== null);
  const range = rangeOf([usual, whole, shown]);
  const tone = toneOf(board.setup.timings.indexOf(timing));

  const save = () => {
    setTried(true);
    if (trouble || !choice) return;
    // Worked out again: the drawn one may be a keystroke behind.
    const doc = m.applyOwnDay(board, target, weekday, choice);
    apply(m.tidy(edits.splitUneven(doc, board.with(doc))));
    toast.success(c.own.saved(dayName, scope === "only" ? name : scope === "class" ? c.list(targets.classes) : timing.name));
    onClose();
  };

  const options: { kind: m.OwnDayChoice["kind"]; label: string; hint?: string }[] = [
    { kind: "usual", label: board.hasOwnDay(ownerId, weekday) ? c.own.usualAgain(timing.name) : c.own.usual(timing.name), hint: usual ? c.own.till(clockAp(m.endOf(usual))) : c.noSchool },
    ...(whole && total > 1 ? [{ kind: "end" as const, label: c.own.end }] : []),
    ...(custom.base ? [{ kind: "custom" as const, label: c.own.custom }] : []),
    ...(usual || now ? [{ kind: "off" as const, label: c.own.off }] : []),
  ];
  const scopes: { value: Scope; label: string }[] = [
    { value: "only", label: c.own.only(name) },
    ...(targets.mates.length > targets.mine.length ? [{ value: "class" as const, label: c.own.wholeClass(c.list(targets.classes)) }] : []),
    ...(kind !== "usual" && targets.everyone.length > targets.mine.length ? [{ value: "timing" as const, label: c.own.everyone(timing.name) }] : []),
  ];

  return (
    <Dialog open onOpenChange={(on) => (on ? undefined : onClose())}>
      <DialogContent aria-label={c.own.title(dayName, name)} style={tone} className="max-h-[calc(100vh-40px)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-[600px]">
        <div className="px-6 pt-5 pb-3">
          <DialogTitle className="pr-8 text-xl">{c.own.title(dayName, name)}</DialogTitle>
          <div className="mt-3 h-7">
            {shown ? <DayBar day={shown} range={range} className="h-7" /> : <span className="flex h-7 items-center text-[13px] text-muted-foreground">{c.noSchool}</span>}
          </div>
          <div className="mt-1 flex h-4 justify-between text-xs text-muted-foreground tabular-nums">
            {shown ? <><span>{clockAp(shown.start)}</span><b className="font-semibold text-foreground">{c.ends(clockAp(m.endOf(shown)))}</b></> : null}
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto px-6 pb-4">
          <div role="radiogroup" aria-label={c.own.title(dayName, name)} className="grid">
            {options.map((o) => (
              <div key={o.kind}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={kind === o.kind}
                  onClick={() => {
                    setKind(o.kind);
                    if (o.kind === "usual" && scope === "timing") setScope("only");
                    if (o.kind === "end" && after >= total) setAfter(Math.ceil(total / 2));
                  }}
                  className="flex h-10 w-full items-center gap-2.5 rounded-lg text-left text-sm font-semibold outline-none hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span aria-hidden className={cn("grid size-[18px] shrink-0 place-items-center rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", kind === o.kind && "bg-primary shadow-none")}>
                    {kind === o.kind ? <span className="size-1.5 rounded-full bg-white" /> : null}
                  </span>
                  {o.label}
                  {o.hint ? <span className="font-normal text-muted-foreground tabular-nums">{o.hint}</span> : null}
                </button>
                {kind === "end" && o.kind === "end" && whole ? (
                  <div role="radiogroup" aria-label={c.own.endAfter} className="mb-2 ml-7 flex flex-wrap gap-1.5">
                    {Array.from({ length: total - 1 }, (_, i) => i + 1).map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={after === n}
                        onClick={() => setAfter(n)}
                        className={cn(
                          "grid min-w-[58px] justify-items-center rounded-[10px] bg-neutral-tint px-2 py-1 outline-none hover:bg-[#E4E7EC] focus-visible:ring-2 focus-visible:ring-primary",
                          after === n && "bg-[var(--bar)] text-[var(--ink)] hover:bg-[var(--bar)]",
                        )}
                      >
                        <b className="text-[13.5px] font-semibold">{c.period(n)}</b>
                        <span className={cn("text-[11.5px] tabular-nums", after === n ? "" : "text-muted-foreground")}>{clockAp(m.endOf(edits.endAfter(whole, n)))}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                {kind === "custom" && o.kind === "custom" && custom.day ? (
                  <div className="mb-2 ml-7">
                    <BadFieldsProvider value={bad.report}>
                      <DayEditor
                        day={custom.day}
                        onChange={(day) => setCustom((was) => ({ ...was, day, steps: [...("day" in (was.steps.at(-1) ?? {}) ? was.steps.slice(0, -1) : was.steps), { day }] }))}
                        onTakeOut={(out) => setCustom((was) => ({ ...was, day: was.day && { ...was.day, rows: was.day.rows.filter((_, i) => i !== out) }, steps: [...was.steps, { out }] }))}
                      />
                    </BadFieldsProvider>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-3 grid justify-items-start gap-1.5 border-t border-border pt-3.5">
            {scopes.length > 1 ? (
              <>
                <span className="text-[13px] font-semibold">{c.own.applyTo}</span>
                <Seg<Scope> label={c.own.applyTo} value={scope} onChange={setScope} options={scopes} />
              </>
            ) : null}
            {scope === "only" && targets.mine.length > 1 ? <p className="text-[12.5px] text-muted-foreground">{c.own.together(c.list(targets.mine.map((id) => ownerName(id))))}</p> : null}
          </div>
        </div>

        <div className="flex items-end gap-4 border-t border-border px-6 py-3.5">
          <div className="min-w-0 flex-1 self-center">
            {tried && trouble ? <FieldError>{c.fixRed}</FieldError> : null}
            {changed ? <ImpactNotes impact={impact} /> : null}
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" className={btn.ghost} onClick={onClose}>{c.cancel}</button>
            <button type="button" className={btn.pri} disabled={!changed && bad.count === 0} onClick={save}>{c.own.save}</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
