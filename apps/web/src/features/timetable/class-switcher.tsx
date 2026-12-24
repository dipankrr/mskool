"use client";

import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, LinkIcon } from "lucide-react";
import { useMemo, useRef } from "react";

import { cn } from "@/lib/utils";

import { clashCells, daySpan } from "./class-logic";
import { TwoLines, optClass, type Words } from "./class-shared";
import { classCopy as c } from "./copy/class";
import { clockAp, useDesk } from "./desk";
import { btn } from "./page-parts";
import { useTimetable } from "./use-timetable";

/** Which class is open, in the biggest letters on the page, with the ones before and after a click away. */
export function ClassSwitcher({ words, open, onOpen }: { words: Words; open: boolean; onOpen: () => void }) {
  const { board, date, bundle } = useTimetable();
  const { ownerId, openClass } = useDesk();
  const owners = board.owners(date);
  const i = owners.indexOf(ownerId);
  const plain = bundle.sections.find((s) => s.id === board.sections(ownerId)[0])?.className.match(/^(class|ক্লাস)\s/i);
  return (
    <>
      <button type="button" className={btn.iconSm} title={c.prev} aria-label={c.prev} disabled={i <= 0} onClick={() => openClass(owners[i - 1]!)}><ChevronLeftIcon /></button>
      <button
        type="button"
        data-pop="picker"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={c.openPicker}
        onClick={onOpen}
        className="flex h-[42px] items-center gap-2 rounded-[11px] bg-primary-tint pr-3 pl-3.5 text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)] outline-none hover:bg-[#D8EEE2] focus-visible:ring-[3px] focus-visible:ring-primary/25 aria-expanded:bg-[#D8EEE2]"
      >
        {plain ? <small className="text-[13px] font-medium">{c.class}</small> : null}
        <b className="font-heading text-[21px] leading-none font-semibold whitespace-nowrap">{words.klass(ownerId)}</b>
        <ChevronDownIcon className="size-4" />
      </button>
      <button type="button" className={btn.iconSm} title={c.next} aria-label={c.next} disabled={i >= owners.length - 1} onClick={() => openClass(owners[i + 1]!)}><ChevronRightIcon /></button>
    </>
  );
}

export function Meter({ n, of, className, bar }: { n: number; of: number; className?: string; bar?: string }) {
  return (
    <span aria-hidden className={cn("block h-1 overflow-hidden rounded-full bg-foreground/10", className)}>
      <i className={cn("block h-full rounded-full bg-primary", bar)} style={{ width: `${of ? (n / of) * 100 : 0}%` }} />
    </span>
  );
}

/** Every class on one panel, under its school timings: how full it is, and where the clashes are. */
export function ClassPicker({ words, onPick, onTogether }: { words: Words; onPick: (ownerId: string) => void; onTogether: () => void }) {
  const { board, date, canEdit } = useTimetable();
  const { ownerId } = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const owners = board.owners(date);
  const clashing = useMemo(() => new Set(canEdit ? [...clashCells(board).keys()].map((k) => k.split("|")[0]!) : []), [board, canEdit]);
  const groups = useMemo(() => {
    const byTiming = new Map<string, string[]>();
    for (const o of owners) {
      const id = board.setup.sectionTimings[board.sections(o)[0]!] ?? "";
      byTiming.set(id, [...(byTiming.get(id) ?? []), o]);
    }
    return [...byTiming].map(([id, list]) => {
      const span = daySpan(board.day(list[0]!, board.mainDay(list[0]!)));
      return { id, list, name: board.setup.timings.find((t) => t.id === id)?.name ?? null, from: span?.from, to: span?.to };
    });
  }, [board, owners]);
  const many = owners.length > 16;

  /** Arrows walk the tiles by where they are on screen, so rows of any width work. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const tiles = [...(box.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? [])];
    const i = tiles.indexOf(document.activeElement as HTMLElement);
    if (!step || i < 0) return;
    e.preventDefault();
    if (step[0]) return tiles[i + step[0]]?.focus();
    const me = tiles[i]!.getBoundingClientRect();
    const rows = tiles.map((t) => ({ t, r: t.getBoundingClientRect() })).filter(({ r }) => (step[1]! > 0 ? r.top > me.top + 4 : r.top < me.top - 4));
    rows.sort((a, b) => Math.abs(a.r.top - me.top) * 10 + Math.abs(a.r.left - me.left) - (Math.abs(b.r.top - me.top) * 10 + Math.abs(b.r.left - me.left)));
    rows[0]?.t.focus();
  };

  return (
    <div ref={box} role="group" aria-label={c.openPicker} onKeyDown={onKeyDown} className={many ? "w-[660px] max-w-full" : "w-[430px] max-w-full"}>
      {groups.map((g) => (
        <section key={g.id || "none"}>
          <h3 className="px-1.5 pt-1.5 pb-1.5 text-[12.5px] font-medium text-muted-foreground tabular-nums">
            {g.name && g.from !== undefined && g.to !== undefined ? c.breakLine(g.name, c.timeRange(clockAp(g.from), clockAp(g.to))) : (g.name ?? c.noTimingsGroup)}
          </h3>
          <div className={cn("grid gap-1.5 pb-2", many ? "grid-cols-6" : "grid-cols-4")}>
            {g.list.map((o) => {
              const filled = board.filled(o);
              const total = board.total(o);
              const on = o === ownerId;
              const mark = clashing.has(o) ? <AlertTriangleIcon aria-label={c.hasClash} className={cn("size-4 shrink-0", on ? "text-white" : "text-danger")} /> : on ? <CheckIcon className="size-4 shrink-0" /> : null;
              return (
                <button
                  key={o}
                  type="button"
                  data-tile
                  aria-pressed={on}
                  ref={on ? focusOnce : undefined}
                  onClick={() => onPick(o)}
                  className={cn(
                    "min-w-0 rounded-[11px] bg-sunk px-[11px] text-left shadow-[inset_0_0_0_1px_var(--border)] outline-none hover:bg-card hover:shadow-[inset_0_0_0_1.5px_var(--faint)] focus-visible:ring-[3px] focus-visible:ring-primary/30",
                    many ? "py-[7px]" : "pt-[9px] pb-2.5",
                    board.sections(o).length > 1 && "col-span-2",
                    on && "bg-primary text-white shadow-none hover:bg-primary-strong hover:shadow-none",
                  )}
                >
                  <b className={cn("flex items-center justify-between gap-1 font-heading leading-[1.2] font-semibold whitespace-nowrap", many ? "text-[15.5px]" : "text-[17px]")}>
                    <span className="truncate">{words.klass(o)}</span>
                    {many ? null : mark}
                  </b>
                  <small className={cn("mt-0.5 flex h-4 items-center justify-between text-xs text-muted-foreground tabular-nums", many ? "mb-1" : "mb-[7px]", on && "text-white/85")}>
                    {total && filled === total ? c.done : filled ? `${filled}/${total}` : c.notStarted}
                    {many ? mark : null}
                  </small>
                  <Meter n={filled} of={total} className={cn(on && "bg-white/30")} bar={cn(on && "bg-white")} />
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {canEdit ? (
        <button type="button" className={cn(optClass, "sticky -bottom-2 mt-0.5 rounded-none border-t bg-popover pt-2 hover:bg-popover")} onClick={onTogether}>
          <LinkIcon className="mx-1.5 size-4 shrink-0 text-primary" />
          <TwoLines title={c.together} sub={c.togetherHint} />
        </button>
      ) : null}
    </div>
  );
}

const focusOnce = (el: HTMLButtonElement | null) => el?.focus({ preventScroll: true });
