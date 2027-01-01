"use client";

import { CheckIcon, LockIcon, MinusIcon } from "lucide-react";
import { memo, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { readRupees, type OldFeeCell } from "@repo/contracts/old-fees";

import { monthShort } from "../format";
import { cn } from "@/lib/utils";

import { oldFeesCopy as t } from "./copy";
import type { Column } from "./columns";
import { rs, type Work } from "./use-old-fees";

export type Fix = { label: string; run: () => void };
export type GridHandlers = {
  toggle: (studentId: string, key: string) => void;
  amount: (studentId: string, key: string, paise: number) => void;
  oldDue: (studentId: string, paise: number) => void;
  open: (studentId: string) => void;
  all: (column: Column) => void;
};

/**
 * One row a student, one column a fee, the months of one fee side by side. A cell is
 * a tick box and what it means in money; the rest is in the student's panel. The last
 * row adds up what is on screen, to hold against the register month by month.
 */
export function Grid({
  list,
  firstMonth,
  columns,
  names,
  selected,
  readOnly,
  on,
  fixesOf,
  spellOut,
}: {
  list: Work[];
  /** The sheet's first month, for the old due's hint. */
  firstMonth: string;
  columns: Column[];
  names: Map<string, string>;
  selected: string | null;
  readOnly: boolean;
  on: GridHandlers;
  fixesOf: (work: Work) => { text: string; blocks: boolean; fixes: Fix[] }[];
  /** Every note under its student; else only what stops billing, and the rest is a word beside the name. */
  spellOut: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const out: { headId: string; head: string; columns: Column[] }[] = [];
    for (const c of columns) {
      const last = out.at(-1);
      if (last?.headId === c.headId) last.columns.push(c);
      else out.push({ headId: c.headId, head: c.head, columns: [c] });
    }
    return out;
  }, [columns]);
  const sums = useMemo(() => {
    const by = new Map<string, number>();
    for (const w of list) for (const c of w.cells) by.set(c.due.key, (by.get(c.due.key) ?? 0) + c.marked + c.due.paid);
    return { by, old: list.reduce((n, w) => n + (w.student.facts.oldDueInApp ?? w.row.oldDue), 0), due: list.reduce((n, w) => n + w.totals.due, 0) };
  }, [list]);
  const last = useMemo(() => new Set(groups.map((g) => g.columns.at(-1)!.key)), [groups]);

  /** Arrow keys over the tick boxes, as in a spreadsheet. */
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = (e.target as HTMLElement).closest<HTMLElement>("[data-r]");
    if (!from || (e.target as HTMLElement).tagName === "INPUT") return;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    let r = Number(from.dataset.r);
    let c = Number(from.dataset.c);
    // Past cells with nothing to tick.
    for (let i = 0; i < 80; i += 1) {
      r += step[0]!;
      c += step[1]!;
      if (r < 0 || c < 0 || r >= list.length || c >= columns.length) return;
      const next = box.current?.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`);
      if (next) return next.focus();
    }
  };

  return (
    <div ref={box} onKeyDown={move} className="overflow-auto lg:max-h-[calc(100vh-338px)] lg:min-h-[220px]">
      <table className="w-full border-separate border-spacing-0">
        <thead>
          <tr>
            <th rowSpan={2} className={cn(head, "-left-px z-30 h-16 min-w-[132px] border-r border-b border-b-line-strong pl-3.5 sm:min-w-[196px]")}>
              {t.grid.student}
            </th>
            <th rowSpan={2} className={cn(head, "h-16 min-w-[88px] border-r border-b border-r-line-strong border-b-line-strong text-right")} title={t.grid.oldDueHint(firstMonth)}>
              {t.grid.oldDue}
            </th>
            {groups.map((g) => (
              <th key={g.headId} colSpan={g.columns.length} className={cn(head, "h-8 border-r border-r-line-strong pt-1.5 text-foreground")}>
                <span className="sticky left-[142px] inline-block max-w-[180px] truncate align-bottom sm:left-[206px]">{g.head}</span>
              </th>
            ))}
            <th rowSpan={2} className={cn(head, "h-16 min-w-[92px] border-b border-b-line-strong pr-3.5 text-right sm:-right-px sm:z-30 sm:border-l sm:border-l-line-strong")}>{t.grid.due}</th>
          </tr>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn(head, "top-8 h-8 min-w-[86px] border-r border-b border-b-line-strong pb-1", last.has(c.key) && "border-r-line-strong")}>
                <span className="flex items-center gap-1">
                  <span className="truncate">{c.month ? monthShort(c.month) : groups.some((g) => g.headId === c.headId && g.columns.length > 1) ? names.get(c.key) : ""}</span>
                  {readOnly ? null : (
                    <button
                      type="button"
                      onClick={() => on.all(c)}
                      title={t.grid.allTitle(names.get(c.key) ?? "")}
                      className="ml-auto rounded px-1 text-xs font-semibold text-primary-strong hover:underline"
                    >
                      {t.grid.all}
                    </button>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((work, r) => (
            <Row
              key={work.student.studentId}
              work={work}
              r={r}
              columns={columns}
              last={last}
              names={names}
              open={selected === work.student.studentId}
              readOnly={readOnly}
              on={on}
              fixesOf={fixesOf}
              spellOut={spellOut}
            />
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold tabular-nums [&>td]:sticky [&>td]:bottom-0 [&>td]:shadow-[0_6px_0_var(--sunk)] [&>td]:z-20 [&>td]:h-10 [&>td]:border-t [&>td]:border-t-line-strong [&>td]:bg-sunk [&>td]:text-[13px]">
            <td className="-left-px !z-30 border-r pl-3.5">{t.grid.total(list.length)}</td>
            <td className="border-r border-r-line-strong px-3 text-right">{sums.old > 0 ? rs(sums.old) : "–"}</td>
            {columns.map((c) => (
              <td key={c.key} className={cn("border-r px-2.5", last.has(c.key) && "border-r-line-strong")}>
                {(sums.by.get(c.key) ?? 0) > 0 ? rs(sums.by.get(c.key)!) : "–"}
              </td>
            ))}
            <td className="pr-3.5 text-right sm:-right-px sm:!z-30 sm:border-l sm:border-l-line-strong">{rs(sums.due)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

const head = "sticky top-0 z-20 bg-sunk px-2.5 text-left text-[12.5px] font-semibold whitespace-nowrap text-muted-foreground";
const cell = "h-[46px] border-b p-0";

const Row = memo(function Row({
  work,
  r,
  columns,
  last,
  names,
  open,
  readOnly,
  on,
  fixesOf,
  spellOut,
}: {
  work: Work;
  r: number;
  columns: Column[];
  /** The last column of each fee, which carries the stronger line. */
  last: Set<string>;
  names: Map<string, string>;
  open: boolean;
  readOnly: boolean;
  on: GridHandlers;
  fixesOf: (work: Work) => { text: string; blocks: boolean; fixes: Fix[] }[];
  spellOut: boolean;
}) {
  const notes = useMemo(() => fixesOf(work), [fixesOf, work]);
  const { student: s, row, totals } = work;
  const cellOf = new Map(work.cells.map((c) => [c.due.key, c]));
  const bg = open ? "bg-[#F1F6FE]" : "bg-card";
  const sub = s.noPlan
    ? t.grid.noPlanFor
    : s.saveError
      ? t.grid.failed
      : work.issues.some((i) => i.code === "new_unknown")
        ? t.grid.isNew
        : row.free
          ? t.grid.free
          : row.nothingPaid
            ? t.grid.nothing
            : notes.length > 0 && !spellOut
              ? t.grid.look
            : [s.rollNumber, s.admissionNumber].filter(Boolean).join(" · ");
  const alarm = s.noPlan || s.saveError !== null || work.issues.some((i) => i.code === "new_unknown") || (sub === t.grid.look && notes.length > 0);
  return (
    <>
      <tr>
        <td className={cn(cell, "sticky -left-px z-10 border-r", bg)}>
          <button type="button" onClick={() => on.open(s.studentId)} aria-pressed={open} className="block h-[45px] w-full px-3.5 text-left hover:bg-sunk">
            <span className="block max-w-[104px] truncate leading-tight font-semibold sm:max-w-[180px]">{s.name}</span>
            <span className={cn("block max-w-[104px] truncate text-xs sm:max-w-[180px]", alarm ? "font-semibold text-caution" : "text-muted-foreground")}>{sub}</span>
          </button>
        </td>
        <td className={cn(cell, "border-r border-r-line-strong", bg)}>
          {s.facts.oldDueInApp !== null ? (
            <span className="block px-3 text-right text-[13px] text-muted-foreground tabular-nums" title={t.grid.inApp}>
              {rs(s.facts.oldDueInApp)}
            </span>
          ) : (
            <AmountBox label={t.grid.oldDue} value={row.oldDue} readOnly={readOnly} onSave={(n) => on.oldDue(s.studentId, n)} />
          )}
        </td>
        {columns.map((c, i) => (
          <Cell key={c.key} c={cellOf.get(c.key)} r={r} i={i} bg={bg} work={work} column={c} edge={last.has(c.key) ? "border-r-line-strong" : ""} name={names.get(c.key) ?? ""} readOnly={readOnly} on={on} />
        ))}
        <td className={cn(cell, "border-r-0 pr-3.5 text-right font-semibold tabular-nums sm:sticky sm:-right-px sm:z-10 sm:border-l sm:border-l-line-strong", bg)}>
          {s.noPlan ? "" : totals.due > 0 ? rs(totals.due) : <span className="font-medium text-primary-strong">₹0</span>}
        </td>
      </tr>
      {notes.filter((n) => spellOut || n.blocks).map((n) => (
        <tr key={n.text}>
          <td colSpan={columns.length + 3} className={cn("border-b", n.blocks ? "bg-danger-tint text-danger" : "bg-caution-tint text-caution")}>
            <span className="sticky left-0 flex w-max max-w-[92vw] flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-1.5 text-[13px]">
              {n.text}
              {readOnly
                ? null
                : n.fixes.map((f) => (
                    <button key={f.label} type="button" onClick={f.run} className="rounded-md border border-current/30 bg-card px-2 text-[12.5px] leading-6 font-semibold hover:bg-sunk">
                      {f.label}
                    </button>
                  ))}
            </span>
          </td>
        </tr>
      ))}
    </>
  );
});

function Cell({
  c,
  r,
  i,
  bg,
  work,
  column,
  edge,
  name,
  readOnly,
  on,
}: {
  c: OldFeeCell | undefined;
  r: number;
  i: number;
  bg: string;
  work: Work;
  column: Column;
  edge: string;
  name: string;
  readOnly: boolean;
  on: GridHandlers;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const id = work.student.studentId;
  if (!c) return <td className={cn(cell, "border-r pl-[30px] text-[12.5px] text-faint", bg, edge)} title={t.grid.na}>–</td>;
  if (c.state === "closed" || c.state === "in_app") {
    return (
      <td className={cn(cell, "border-r px-2.5", bg, edge)}>
        <span className="flex items-center gap-2 text-[13px] text-muted-foreground" title={c.state === "closed" ? t.grid.waived : t.grid.inApp}>
          <LockIcon className="size-3.5" aria-hidden />
          <span className="tabular-nums">{c.state === "closed" ? t.grid.waived : rs(c.due.paid)}</span>
        </span>
      </td>
    );
  }
  if (work.row.free && !c.due.service && c.marked === 0 && c.due.paid === 0) {
    return <td className={cn(cell, "border-r pl-[30px] text-[12.5px] text-muted-foreground", bg, edge)}>{t.grid.freeCell}</td>;
  }
  // Billed and let off in full: nothing was paid, and nothing is due.
  if (c.due.net <= 0 && c.marked === 0 && c.due.paid === 0) {
    return <td className={cn(cell, "border-r pl-[30px] text-[12.5px] text-muted-foreground", bg, edge)}>{t.grid.waived}</td>;
  }
  const bad = work.issues.some((x) => x.key === column.key);
  const got = c.marked + c.due.paid;
  const small = c.off > 0 ? t.grid.off(rs(c.off)) : c.state === "part" ? t.grid.left(rs(c.left)) : null;
  const shown = got > 0 ? got : c.off > 0 ? 0 : c.due.net;
  const label = t.grid.tick(name, work.student.name);

  if (typing !== null) {
    const done = (save: boolean) => {
      const n = typing.trim() === "" ? 0 : readRupees(typing);
      setTyping(null);
      if (save && n !== null) on.amount(id, column.key, n);
    };
    return (
      <td className={cn(cell, "border-r", bg, edge)}>
        <input
          autoFocus
          inputMode="decimal"
          aria-label={label}
          value={typing}
          onChange={(e) => setTyping(e.target.value)}
          onBlur={() => done(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") done(true);
            if (e.key === "Escape") done(false);
          }}
          className="h-[45px] w-full bg-card px-3 text-right font-semibold tabular-nums outline-2 -outline-offset-2 outline-primary"
        />
      </td>
    );
  }
  return (
    <td className={cn(cell, "border-r", c.state === "paid" ? "bg-primary-tint/60" : c.state === "part" ? "bg-caution-tint/70" : bg, edge)}>
      <span className={cn("flex h-[45px] items-center", bad && "shadow-[inset_0_-2px_0_var(--caution)]")}>
        <button
          type="button"
          role="checkbox"
          aria-checked={c.state === "paid" ? true : c.state === "part" ? "mixed" : false}
          aria-label={label}
          disabled={readOnly || Boolean(work.row.free && !c.due.service)}
          data-r={r}
          data-c={i}
          onClick={() => on.toggle(id, column.key)}
          onKeyDown={(e) => {
            if (/^\d$/.test(e.key) && !readOnly) {
              e.preventDefault();
              setTyping(e.key);
            }
          }}
          className="grid h-full w-[30px] shrink-0 place-items-center outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary)]"
        >
          <span
            className={cn(
              "grid size-[18px] place-items-center rounded-[5px] border-[1.6px] border-[#B8C0CC] bg-card text-white",
              c.state === "paid" && "border-primary bg-primary",
              c.state === "part" && "border-caution bg-caution",
            )}
          >
            {c.state === "paid" ? <CheckIcon className="size-3.5" strokeWidth={3} /> : c.state === "part" ? <MinusIcon className="size-3.5" strokeWidth={3} /> : null}
          </span>
        </button>
        <button type="button" tabIndex={-1} onClick={() => on.open(id)} className="h-full min-w-0 flex-1 pr-1 text-left leading-tight tabular-nums">
          <span className={cn("block truncate text-[13px]", got > 0 ? "font-semibold" : "text-muted-foreground")}>{rs(shown)}</span>
          {small ? <span className="block truncate text-[11.5px] text-caution">{small}</span> : null}
        </button>
      </span>
    </td>
  );
}

/** An amount typed straight into the sheet; empty is none. */
export function AmountBox({
  value,
  label,
  readOnly,
  onSave,
  className,
}: {
  value: number;
  label: string;
  readOnly?: boolean;
  onSave: (paise: number) => void;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && text.trim() !== "" && readRupees(text) === null;
  const done = () => {
    if (text === null) return;
    const n = text.trim() === "" ? 0 : readRupees(text);
    if (n !== null && n !== value) onSave(n);
    setText(null);
  };
  return (
    <input
      inputMode="decimal"
      aria-label={label}
      aria-invalid={bad || undefined}
      disabled={readOnly}
      placeholder="–"
      value={text ?? (value > 0 ? rs(value).replace("₹", "") : "")}
      onFocus={(e) => {
        setText(value > 0 ? String(value / 100) : "");
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(null);
      }}
      className={cn(
        "h-[45px] w-full bg-transparent px-3 text-right tabular-nums outline-none placeholder:text-faint focus:bg-card focus:outline-2 focus:-outline-offset-2 focus:outline-primary",
        bad && "text-danger focus:outline-danger",
        className,
      )}
    />
  );
}

