"use client";

import { sameDay, teachersOf, timedRows } from "@repo/contracts/timetable";
import { MoreHorizontalIcon, PlusIcon, UserRoundXIcon } from "lucide-react";
import { memo, useMemo } from "react";

import { cn } from "@/lib/utils";

import { keyOf, type Fit, type Held } from "@repo/contracts/timetable-board";
import { clashCells, daySpan, sameContent, weekOf } from "./class-logic";
import type { Pop, Words } from "./class-shared";
import { classCopy as c } from "./copy/class";
import { DAYS, DAYS_LONG, clock, clockAp, clockRange } from "./desk";
import { useTimetable } from "./use-timetable";

/** Why a held lesson can't go somewhere, in a few words for the cell and in full. */
export function whyNot(fit: Fit, words: Words): { short: string; full: string } | null {
  if (fit.ok) return null;
  switch (fit.why) {
    case "self": return null;
    case "no_period": return { short: "", full: c.noPeriod };
    case "shared": return { short: c.shared, full: c.sharedWhy };
    default: {
      const teacher = words.teacher(fit.busy.staffId);
      const where = words.klass(fit.busy.lesson.ownerId);
      return fit.why === "busy" ? { short: c.in(where), full: c.busyThen(teacher, where) } : { short: c.isIn(words.firstName(fit.busy.staffId), where), full: c.cantSwap(teacher, where) };
    }
  }
}

/**
 * THE WEEK: periods down, days across. Rows follow the longest day; a day with
 * other times shows its own under its name and in its cells, and simply ends
 * where it ends.
 */
export function ClassGrid({ ownerId, words, held, selected, pop, fresh, above, paper = false, onRow, onDay }: {
  ownerId: string;
  words: Words;
  held: Held | null;
  selected: string | null;
  pop: Pop | null;
  fresh: ReadonlySet<string>;
  /** Pixels taken by notes above the grid, so the whole week still fits the screen. */
  above: number;
  /** The printed copy: no controls, no marks, sized for one A4 page on its side. */
  paper?: boolean;
  onRow: (period: number) => void;
  onDay: (weekday: number) => void;
}) {
  const { board, canEdit: mayEdit } = useTimetable();
  const canEdit = mayEdit && !paper;
  const week = weekOf(board, ownerId);
  const main = board.mainDay(ownerId);
  const mainDay = board.day(ownerId, main);
  const rows = timedRows(mainDay);
  const periods = rows.filter((r) => r.k === "P").length;
  const breaks = rows.length - periods;
  const clashes = useMemo(() => (canEdit ? clashCells(board) : new Map<string, never>()), [board, canEdit]);
  const tabStop = selected ?? keyOf(ownerId, main, 0);

  const cell = (weekday: number, period: number, rowStart: number) => {
    const slot = board.slots(ownerId, weekday)[period];
    const key = keyOf(ownerId, weekday, period);
    if (!slot) return <span key={key} />;
    const l = board.lesson(key);
    const fit = held ? board.fit(held, ownerId, weekday, period) : null;
    const no = fit ? whyNot(fit, words) : null;
    const clash = l ? clashes.get(key) : undefined;
    const time = slot.a === rowStart ? "" : clock(slot.a);
    let who = "";
    if (l) {
      const staff = teachersOf(l);
      const others = l.jointId ? words.others(key) : [];
      const short = staff.length > 1 || others.length > 0 || time !== "";
      who = staff.map(short ? words.firstName : words.teacher).join(" + ");
      if (others.length) who = c.withOthers(who, others.join(", "));
    }
    return (
      <Cell
        key={key}
        k={key}
        name={l ? words.what(l) : ""}
        short={l ? words.short(l) : ""}
        who={who}
        time={time}
        clash={clash ? c.isIn(words.firstName(clash.staffId), words.klass(clash.other.ownerId)) : ""}
        noTeacher={!paper && Boolean(l?.subjectId && !l.staffId)}
        tone={l ? words.tone(l) : undefined}
        holding={!fit ? "" : fit.ok ? "ok" : no ? "no" : "self"}
        same={Boolean(held && l && !held.fromKey && sameContent(held, l))}
        why={no?.short ?? ""}
        title={no?.full}
        label={c.cellName(DAYS_LONG[weekday]!, period + 1)}
        selected={selected === key && !held}
        open={pop?.type === "cell" && pop.key === key}
        fresh={fresh.has(key)}
        tab={tabStop === key}
        canEdit={canEdit}
      />
    );
  };

  return (
    <div className={paper ? undefined : "overflow-x-auto"}>
      <div
        role="group"
        aria-label={c.weekOf(words.klass(ownerId))}
        className={cn("grid gap-1", !paper && "min-w-[640px] px-2.5 pt-1.5 pb-2.5 select-none")}
        style={{
          gridTemplateColumns: `minmax(46px,58px) repeat(${week.length}, minmax(0, 1fr))`,
          "--cell": paper ? `min(17mm, calc((158mm - ${breaks * 7}mm) / ${Math.max(periods, 1)} - 1.1mm))` : `clamp(46px, calc((100vh - ${322 + above + breaks * 24 + periods * 4}px) / ${Math.max(periods, 1)}), 68px)`,
        } as React.CSSProperties}
      >
        <span />
        {week.map((d) => {
          const slots = board.slots(ownerId, d);
          const n = slots.filter((s) => board.lesson(keyOf(ownerId, d, s.period))).length;
          const own = board.hasOwnDay(ownerId, d);
          const other = slots.length > 0 && !sameDay(board.day(ownerId, d), mainDay);
          const span = daySpan(board.day(ownerId, d));
          const inside = (
            <span className="min-w-0 leading-tight">
              <span className="flex items-baseline gap-1.5 whitespace-nowrap">
                {DAYS[d]}
                {canEdit && slots.length && n < slots.length ? <small className="font-sans text-xs font-medium text-faint tabular-nums">{c.dayEmpty(slots.length - n)}</small> : null}
                {own ? <small title={c.ownDayTitle(DAYS_LONG[d]!)} className="self-center rounded-[5px] bg-area-fees-tint px-1.5 font-sans text-[11px] leading-[17px] font-semibold text-area-fees">{c.ownDay}</small> : null}
              </span>
              {!slots.length ? <small className="block font-sans text-xs font-medium text-faint">{c.noSchool}</small> : other ? <small className="block font-sans text-xs font-medium text-ink-2 tabular-nums">{clockRange(span!.from, span!.to)}</small> : null}
            </span>
          );
          const box = "group flex h-10 w-full items-center rounded-[9px] pr-1 pl-[9px] text-left font-heading text-[15px] font-semibold";
          return canEdit ? (
            <button key={d} type="button" data-pop={`day-${d}`} aria-haspopup="dialog" aria-expanded={pop?.type === "day" && pop.weekday === d} aria-label={c.dayMenu(DAYS_LONG[d]!)} className={cn(box, "relative outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-primary/25 aria-expanded:bg-sunk")} onClick={() => onDay(d)}>
              {inside}
              <MoreHorizontalIcon aria-hidden className="absolute right-1 size-4 rounded bg-sunk text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-aria-expanded:opacity-100" />
            </button>
          ) : (
            <div key={d} className={box}>{inside}</div>
          );
        })}
        {rows.map((r, i) => {
          if (r.k === "B") {
            return (
              <div key={`b${i}`} className="col-span-full flex h-5 items-center gap-2.5 pl-3 text-[11.5px] whitespace-nowrap text-muted-foreground tabular-nums after:h-px after:flex-1 after:bg-border">
                {c.breakLine(r.name, c.timeRange(clock(r.a), clockAp(r.b)))}
              </div>
            );
          }
          const p = r.period!;
          const head = (
            <>
              <b className="font-heading text-sm font-semibold">{c.period(p + 1)}</b>
              <span className="text-[11.5px] text-muted-foreground tabular-nums">{clock(r.a)}</span>
            </>
          );
          const box = "flex flex-col items-end justify-center rounded-[9px] pr-2 leading-tight";
          return [
            canEdit ? (
              <button key={`p${p}`} type="button" data-pop={`row-${p}`} aria-haspopup="dialog" aria-expanded={pop?.type === "row" && pop.period === p} title={c.rowTitle(p + 1)} className={cn(box, "outline-none hover:bg-primary-tint focus-visible:ring-[3px] focus-visible:ring-primary/25 aria-expanded:bg-primary-tint aria-expanded:text-primary-strong", held && !held.fromKey && "bg-primary-tint text-primary-strong")} onClick={() => onRow(p)}>
                {head}
              </button>
            ) : (
              <div key={`p${p}`} className={box}>{head}</div>
            ),
            ...week.map((d) => cell(d, p, r.a)),
          ];
        })}
      </div>
    </div>
  );
}

type CellProps = {
  k: string;
  name: string;
  /** Shown instead when a long name would be cut off. */
  short: string;
  who: string;
  /** Its own start time, when the row's isn't it. */
  time: string;
  /** Where the teacher also is. */
  clash: string;
  noTeacher: boolean;
  tone: React.CSSProperties | undefined;
  holding: "" | "ok" | "no" | "self";
  /** Already the held subject: a click takes it out. */
  same: boolean;
  why: string;
  title: string | undefined;
  label: string;
  selected: boolean;
  open: boolean;
  fresh: boolean;
  tab: boolean;
  canEdit: boolean;
};

/** Clicks, keys and drags are heard by the class view, so a cell draws again only when its own words change. */
const Cell = memo(function Cell(p: CellProps) {
  const filled = p.name !== "";
  const cls = cn(
    "@container relative flex h-[var(--cell)] w-full min-w-0 flex-col justify-center rounded-[9px] px-[9px] text-left transition-[opacity,box-shadow,background-color] duration-100 outline-none",
    p.canEdit && "touch-pan-x scroll-m-24 focus-visible:z-10 focus-visible:outline-[2.5px] focus-visible:outline-offset-1 focus-visible:outline-primary focus-visible:outline-solid",
    filled ? "bg-[var(--tint)] text-[var(--ink)]" : "items-center text-faint shadow-[inset_0_0_0_1.5px_rgb(16_24_40/0.09)]",
    p.canEdit && !p.holding && (filled ? "cursor-grab hover:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ink)_38%,transparent)]" : "hover:bg-sunk hover:shadow-[inset_0_0_0_1.5px_var(--faint)]"),
    p.clash && "bg-card text-danger shadow-[inset_0_0_0_2px_var(--danger)] hover:shadow-[inset_0_0_0_2px_var(--danger)]",
    p.holding === "ok" && "cursor-copy text-primary-strong shadow-[inset_0_0_0_1.5px_rgb(15_122_68/0.45)] data-[over]:shadow-[inset_0_0_0_2.5px_var(--primary)]",
    p.holding === "ok" && (filled ? "text-[var(--ink)]" : "bg-primary-tint"),
    p.holding === "no" && "cursor-not-allowed data-[over]:shadow-[inset_0_0_0_2.5px_var(--danger)]",
    p.holding === "no" && (filled ? "opacity-40" : "bg-[repeating-linear-gradient(135deg,#F2F4F7_0_5px,#fff_5px_10px)] text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]"),
    p.holding === "self" && "opacity-60 shadow-[inset_0_0_0_2px_var(--ink)]",
    p.same && "opacity-100 shadow-[inset_0_0_0_2px_var(--ink)]",
    (p.selected || p.open) && "z-10 outline-[2.5px] outline-offset-1 outline-primary outline-solid",
    p.fresh && "tt-fresh",
  );
  const body = filled ? (
    <>
      <b className="block w-full truncate text-[13.5px] leading-tight font-semibold max-xl:text-[13px] max-xl:tracking-[-0.01em]">{p.short ? <><span className={p.name.length > 15 ? "@[135px]:hidden" : "@[100px]:hidden"}>{p.short}</span><span className={p.name.length > 15 ? "hidden @[135px]:inline" : "hidden @[100px]:inline"}>{p.name}</span></> : p.name}</b>
      {p.clash ? <span className="block w-full truncate text-xs leading-[1.35] font-medium">{p.clash}</span> : (
        <span className="flex w-full items-center gap-1 text-xs leading-[1.35]">
          {p.time ? <span className="shrink-0 tabular-nums">{p.time}</span> : null}
          {p.noTeacher ? <span className="flex min-w-0 items-center gap-1 opacity-80"><UserRoundXIcon aria-hidden className="size-3 shrink-0" /><span className="truncate">{c.noTeacher}</span></span> : <span className="truncate">{p.who}</span>}
        </span>
      )}
    </>
  ) : p.why ? (
    <span className="max-w-full truncate text-xs">{p.why}</span>
  ) : (
    <>
      {p.time ? <span className="absolute top-[7px] left-[9px] text-[11.5px] tabular-nums">{p.time}</span> : null}
      {p.canEdit ? <PlusIcon aria-hidden className={cn("size-4", p.holding !== "ok" && "opacity-0 [button:hover>&]:opacity-100")} /> : null}
    </>
  );
  if (!p.canEdit) return <div data-k={p.k} style={p.tone} title={p.name || undefined} className={cls}>{body}</div>;
  return (
    <button type="button" data-k={p.k} data-filled={filled || undefined} tabIndex={p.tab ? 0 : -1} style={p.tone} title={p.title} aria-label={`${p.label}, ${filled ? [p.name, p.clash || (p.noTeacher ? c.noTeacher : p.who)].filter(Boolean).join(", ") : c.empty}${p.title ? `. ${p.title}` : ""}`} className={cls}>
      {body}
    </button>
  );
});
