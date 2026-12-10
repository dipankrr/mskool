"use client";

import { readDate, showDate, type DraftFieldKey } from "@repo/contracts/student-draft";
import { ArrowDownAZIcon, CheckIcon, ChevronDownIcon, PlusIcon } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Tick } from "@/features/academics/desk/ui";
import { cn } from "@/lib/utils";

import { showCell, type ColKey, type Column } from "./cells";
import { addManyCopy as c } from "./copy";

/**
 * THE SHEET — a real spreadsheet for typing a register in (ADR-084).
 *
 * Works the way Excel does, because that is what office staff already know:
 * click a cell and type; Enter goes down, Tab goes right, arrows move; F2 or a
 * double-click edits in place; Delete empties; Ctrl V pastes a block copied
 * from Excel or Sheets (new rows are made for it); Ctrl Z undoes; Ctrl D
 * copies the cell above. Picker columns (gender, relation, section…) open a
 * short list that filters as you type. Name stays pinned on the left, the
 * header on top. A cell with a problem is tinted red (wrong or missing) or
 * amber (the chatbot wasn't sure); its reason shows in the bar above.
 *
 * One input always sits over the selected cell and holds the keyboard: hidden
 * while moving around, shown while editing. Typing of any kind (a keyboard, an
 * input method for Bengali or Hindi, a pasted word) lands in it, so the first
 * letter is never lost.
 */

export type Mark = "red" | "amber";
export type Sel = { rowId: string; key: ColKey };

export type GridRow = {
  id: string;
  lead: string;
  leadTitle?: string;
  values: Record<string, string>;
  sectionId?: string;
  marks: Partial<Record<string, Mark>>;
  /** Cells changed and not saved yet (the saved-students sheet). */
  changed?: ReadonlySet<string>;
  tone?: "new" | "failed" | "missing" | null;
  blank: boolean;
};

export type GridHandlers = {
  onSel: (sel: Sel | null) => void;
  onSet: (rowId: string, key: ColKey, value: string) => void;
  onPaste: (rowId: string, key: ColKey, cells: string[][]) => void;
  onAddRow: () => string;
  onUndo: () => void;
  onNextProblem?: () => void;
  onCheck?: (rowId: string, on: boolean, range: boolean) => void;
  onCheckAll?: (on: boolean) => void;
};

type Editing = { rowId: string; key: ColKey; text: string; mode: "replace" | "edit" };
type Box = { left: number; top: number; width: number; height: number; screenLeft: number; screenBottom: number };

const LEAD_W = 64;
const ROW_H = 38;

export function Grid({
  columns,
  rows,
  sel,
  handlers,
  checked,
  sortKey,
  columnMenu,
  rowMenu,
  footer,
  className,
  sectionName,
}: {
  columns: Column[];
  rows: GridRow[];
  sel: Sel | null;
  handlers: GridHandlers;
  checked?: ReadonlySet<string>;
  sortKey?: ColKey | null;
  columnMenu?: (col: Column) => ReactNode;
  rowMenu?: (rowId: string) => ReactNode;
  footer?: ReactNode;
  className?: string;
  sectionName: (id: string | undefined) => string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [box, setBoxState] = useState<Box | null>(null);
  // Where the input sits. Moving the selection only restyles the input; the grid
  // redraws for a new box only while editing (the picker needs it), so a
  // 200-row sheet doesn't render twice per arrow key.
  const boxRef = useRef<Box | null>(null);
  const setBox = useCallback((b: Box | null) => {
    boxRef.current = b;
    const el = input.current;
    if (el) {
      const p = b ?? { left: -9999, top: 0, width: 10, height: 10 };
      el.style.left = `${p.left}px`;
      el.style.top = `${p.top}px`;
      el.style.width = `${p.width}px`;
      el.style.height = `${p.height}px`;
    }
    setBoxState((was) => (state.current.editing || (was === null) !== (b === null) ? b : was));
  }, []);
  const [hi, setHi] = useState(0);
  const h = useRef(handlers);
  const state = useRef({ rows, columns, sel, editing });
  // Before the placement below reads them: layout effects run in order.
  useLayoutEffect(() => {
    h.current = handlers;
    state.current = { rows, columns, sel, editing };
  });

  const raw = useCallback((row: GridRow | undefined, key: ColKey) => (!row ? "" : key === "section" ? (row.sectionId ?? "") : (row.values[key] ?? "")), []);
  const col = sel ? columns.find((x) => x.key === sel.key) : undefined;
  const selRow = sel ? rows.find((r) => r.id === sel.rowId) : undefined;

  // The input sits over the selected cell (in the sheet's own scrolled space).
  const place = useCallback(() => {
    const s = state.current.sel;
    const w = wrap.current;
    if (!s || !w) return setBox(null);
    const td = w.querySelector<HTMLElement>(`[data-cell="${s.rowId}|${s.key}"]`);
    if (!td) return setBox(null);
    const a = td.getBoundingClientRect();
    const b = w.getBoundingClientRect();
    setBox({ left: a.left - b.left + w.scrollLeft, top: a.top - b.top + w.scrollTop, width: a.width, height: a.height, screenLeft: a.left, screenBottom: a.bottom });
  }, [setBox]);

  useLayoutEffect(() => {
    if (!sel) {
      setBox(null);
      return;
    }
    const td = wrap.current?.querySelector<HTMLElement>(`[data-cell="${sel.rowId}|${sel.key}"]`);
    td?.scrollIntoView({ block: "nearest", inline: "nearest" });
    place();
    // The keyboard follows the selection unless someone is typing elsewhere.
    const active = document.activeElement;
    if (!active || active === document.body || wrap.current?.contains(active)) input.current?.focus({ preventScroll: true });
  }, [sel, place, setBox, columns, rows.length]);

  useEffect(() => {
    const w = wrap.current;
    if (!w) return;
    w.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      w.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [place]);

  const move = useCallback((dr: number, dc: number, wrapRow = false) => {
    const { rows: rs, columns: cs, sel: s } = state.current;
    if (!s) {
      if (rs[0] && cs[0]) h.current.onSel({ rowId: rs[0].id, key: cs[0].key });
      return;
    }
    let ri = rs.findIndex((r) => r.id === s.rowId);
    let ci = cs.findIndex((x) => x.key === s.key);
    if (ri < 0 || ci < 0) return;
    ci += dc;
    if (wrapRow && ci >= cs.length) {
      ci = 0;
      ri += 1;
    } else if (wrapRow && ci < 0) {
      ci = cs.length - 1;
      ri -= 1;
    }
    ci = Math.max(0, Math.min(cs.length - 1, ci));
    ri += dr;
    if (ri >= rs.length) {
      // Past the last row: a new one, unless the last is still empty.
      if (rs[rs.length - 1]?.blank) ri = rs.length - 1;
      else {
        const id = h.current.onAddRow();
        h.current.onSel({ rowId: id, key: cs[wrapRow ? 0 : ci]!.key });
        return;
      }
    }
    ri = Math.max(0, ri);
    h.current.onSel({ rowId: rs[ri]!.id, key: cs[ci]!.key });
  }, []);

  // ── The pick list for picker columns ─────────────────────────────────
  const choices = col?.kind === "choice" ? col.choices : null;
  const current = editing && choices ? choices.findIndex((x) => x.value === editing.text || x.label === editing.text) : -1;
  // Opening a picker shows the whole list; typing filters it.
  const query = editing && choices && editing.mode === "edit" && current >= 0 ? "" : (editing?.text ?? "");
  const list = useMemo(() => {
    if (!choices) return [];
    const q = query.trim().toLowerCase();
    if (!q) return choices;
    // What the sheet would read it as comes first: "m" is Boy, "s/o" is Father.
    const reads = col && col.key !== "section" ? showCell(col.key, query) : "";
    const exact = choices.filter((x) => x.label === reads);
    const starts = choices.filter((x) => !exact.includes(x) && x.label.toLowerCase().startsWith(q));
    return [...exact, ...starts, ...choices.filter((x) => !exact.includes(x) && !starts.includes(x) && x.label.toLowerCase().includes(q))];
  }, [choices, query, col]);

  const finalText = (e: Editing) => {
    if (!choices) return e.text;
    const q = e.text.trim();
    if (!q) return "";
    const exact = choices.find((x) => x.value === q || x.label.toLowerCase() === q.toLowerCase());
    if (exact) return exact.value;
    return list[hi]?.value ?? q;
  };

  const commit = (then?: () => void, text?: string) => {
    const e = state.current.editing;
    if (e) {
      const value = text ?? finalText(e);
      const row = state.current.rows.find((r) => r.id === e.rowId);
      if (row && raw(row, e.key) !== value) h.current.onSet(e.rowId, e.key, value);
      state.current = { ...state.current, editing: null };
      setEditing(null);
    }
    then?.();
  };

  const startEdit = (mode: Editing["mode"], text?: string) => {
    const { sel: s, rows: rs } = state.current;
    if (!s) return;
    const row = rs.find((r) => r.id === s.rowId);
    let value = text ?? raw(row, s.key);
    // A picker opens on the choice the cell reads as ("M" opens on Boy).
    const cs = state.current.columns.find((x) => x.key === s.key)?.choices;
    if (text === undefined && cs && value) {
      const shown = s.key === "section" ? value : showCell(s.key, value);
      value = cs.find((x) => x.value === value || x.label === shown)?.value ?? value;
    }
    const next = { rowId: s.rowId, key: s.key, mode, text: value };
    state.current = { ...state.current, editing: next };
    setEditing(next);
    setBoxState(boxRef.current);
    const at = cs?.findIndex((x) => x.value === next.text || x.label === next.text) ?? -1;
    setHi(mode === "edit" && at >= 0 ? at : 0);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    const { sel: s, rows: rs } = state.current;
    const ed = state.current.editing;

    if (ed) {
      const done = (dr: number, dc: number, wrapRow = false) => {
        e.preventDefault();
        commit(() => move(dr, dc, wrapRow));
      };
      if (e.key === "Escape") {
        e.preventDefault();
        state.current = { ...state.current, editing: null };
        setEditing(null);
        return;
      }
      if (e.key === "Enter") return done(e.shiftKey ? -1 : 1, 0);
      if (e.key === "Tab") return done(0, e.shiftKey ? -1 : 1, true);
      if (choices && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        setHi((x) => Math.max(0, Math.min(list.length - 1, x + (e.key === "ArrowDown" ? 1 : -1))));
        return;
      }
      if (ed.mode === "replace") {
        if (e.key === "ArrowDown") return done(1, 0);
        if (e.key === "ArrowUp") return done(-1, 0);
        if (e.key === "ArrowLeft" && !choices) return done(0, -1);
        if (e.key === "ArrowRight" && !choices) return done(0, 1);
      }
      return;
    }

    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      h.current.onUndo();
      return;
    }
    if (e.key === "F8") {
      e.preventDefault();
      h.current.onNextProblem?.();
      return;
    }
    if (!s) return;
    if (mod && e.key.toLowerCase() === "c") {
      e.preventDefault();
      const row = rs.find((r) => r.id === s.rowId);
      void navigator.clipboard?.writeText(s.key === "section" ? sectionName(row?.sectionId) : raw(row, s.key));
      return;
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      const at = rs.findIndex((r) => r.id === s.rowId);
      const above = rs[at - 1];
      if (above) h.current.onSet(s.rowId, s.key, raw(above, s.key));
      return;
    }
    switch (e.key) {
      case "ArrowUp":
        e.preventDefault();
        return move(-1, 0);
      case "ArrowDown":
        e.preventDefault();
        return move(1, 0);
      case "ArrowLeft":
        e.preventDefault();
        return move(0, -1);
      case "ArrowRight":
        e.preventDefault();
        return move(0, 1);
      case "Tab":
        e.preventDefault();
        return move(0, e.shiftKey ? -1 : 1, true);
      case "Enter":
      case "F2":
        e.preventDefault();
        return startEdit("edit");
      case "Delete":
      case "Backspace":
        e.preventDefault();
        if (raw(rs.find((r) => r.id === s.rowId), s.key)) h.current.onSet(s.rowId, s.key, "");
        return;
      case "Escape":
        h.current.onSel(null);
        return;
      // Home and End move along the row; with Ctrl, to the sheet's first or last row.
      case "Home": {
        e.preventDefault();
        const rowId = mod ? (state.current.rows[0]?.id ?? s.rowId) : s.rowId;
        // The first column is pinned, so it never scrolls itself into view.
        if (wrap.current) wrap.current.scrollLeft = 0;
        return h.current.onSel({ rowId, key: state.current.columns[0]!.key });
      }
      case "End": {
        e.preventDefault();
        const all = state.current.rows;
        const rowId = mod ? (all[all.length - 1]?.id ?? s.rowId) : s.rowId;
        return h.current.onSel({ rowId, key: state.current.columns[state.current.columns.length - 1]!.key });
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (state.current.editing) return; // a paste while editing goes into the cell
    const s = state.current.sel;
    const text = e.clipboardData.getData("text/plain");
    if (!s || !text) return;
    e.preventDefault();
    const cells = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    h.current.onPaste(s.rowId, s.key, cells);
  };

  // Cell clicks reach the newest commit and startEdit (rows are memoised).
  const fns = useRef({ commit, startEdit });
  useEffect(() => {
    fns.current = { commit, startEdit };
  });
  const onCellDown = useCallback((rowId: string, key: ColKey) => {
    if (state.current.editing) fns.current.commit();
    h.current.onSel({ rowId, key });
    input.current?.focus({ preventScroll: true });
  }, []);
  const onCellDouble = useCallback(() => {
    fns.current.startEdit("edit");
    input.current?.focus({ preventScroll: true });
  }, []);

  const pinnedW = LEAD_W + (columns[0]?.width ?? 200);
  const tableW = LEAD_W + columns.reduce((n, x) => n + x.width, 0) + 44;
  const showing = Boolean(editing && box);
  const dateHint = editing && col?.kind === "date" && editing.text.trim() ? readDate(editing.text) : undefined;
  const rect = showing && box ? { bottom: box.screenBottom, left: box.screenLeft, width: box.width } : null;

  return (
    <div
      ref={wrap}
      role="grid"
      aria-rowcount={rows.length}
      aria-colcount={columns.length}
      className={cn("relative overflow-auto [scrollbar-gutter:stable]", className)}
    >
      <table className="border-separate border-spacing-0 text-[13.5px]" style={{ width: tableW, tableLayout: "fixed" }}>
        <colgroup>
          <col style={{ width: LEAD_W }} />
          {columns.map((x) => (
            <col key={x.key} style={{ width: x.width }} />
          ))}
          <col style={{ width: 44 }} />
        </colgroup>
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-30 h-9 border-r border-b bg-sunk px-1.5 text-left text-[11.5px] font-semibold text-faint">
              {handlers.onCheckAll ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Select every row"
                  onClick={() => handlers.onCheckAll?.(!(checked && rows.length > 0 && rows.every((r) => r.blank || checked.has(r.id))))}
                  className="grid place-items-center"
                >
                  <Tick
                    on={Boolean(checked && rows.some((r) => !r.blank) && rows.every((r) => r.blank || checked.has(r.id)))}
                    partial={Boolean(checked && checked.size > 0)}
                    className="size-4"
                  />
                </button>
              ) : (
                c.sheet.rowNo
              )}
            </th>
            {columns.map((x, i) => (
              <th
                key={x.key}
                className={cn(
                  "sticky top-0 z-20 h-9 border-b bg-sunk p-0 text-left",
                  i === 0 && "left-[64px] z-30 border-r border-r-line-strong",
                  i > 0 && "border-r border-r-border/70",
                  sel?.key === x.key && "bg-[#E9ECF2]",
                )}
              >
                {columnMenu ? columnMenu(x) : <span className="flex h-9 items-center px-2.5 text-xs font-semibold text-muted-foreground">{x.label}</span>}
                {sortKey === x.key ? <ArrowDownAZIcon className="pointer-events-none absolute top-2.5 right-7 size-3.5 text-primary" /> : null}
              </th>
            ))}
            <th className="sticky top-0 z-20 border-b bg-sunk" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              columns={columns}
              selKey={sel?.rowId === row.id ? sel.key : null}
              checked={checked?.has(row.id) ?? false}
              checkable={Boolean(handlers.onCheck)}
              pinnedW={pinnedW}
              sectionName={sectionName}
              h={h}
              onCellDown={onCellDown}
              onCellDouble={onCellDouble}
              rowMenu={rowMenu}
            />
          ))}
        </tbody>
      </table>
      {footer}

      {/* The one input: over the selected cell, hidden until editing. */}
      <input
        ref={input}
        aria-label={col && selRow ? `${col.label}, row ${selRow.lead}` : "Sheet"}
        value={editing ? (editing.mode === "edit" && choices && current >= 0 && editing.text === choices[current]!.value ? "" : editing.text) : ""}
        placeholder={editing && choices && current >= 0 ? choices[current]!.label : editing && col?.kind === "date" ? "dd-mm-yyyy" : editing && col?.kind === "phone" ? "10 digits" : ""}
        onChange={(e) => {
          const v = e.target.value;
          if (!state.current.editing) {
            if (!state.current.sel) return;
            startEdit("replace", v);
            return;
          }
          const next = { ...state.current.editing, text: v };
          state.current = { ...state.current, editing: next };
          setEditing(next);
          setHi(0);
        }}
        onCompositionStart={() => {
          if (!state.current.editing && state.current.sel) startEdit("replace", "");
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={(e) => {
          // Clicking a list option keeps focus here (mousedown is prevented); anything else commits.
          if (state.current.editing && !wrap.current?.contains(e.relatedTarget as Node | null)) commit();
        }}
        spellCheck={false}
        autoComplete="off"
        inputMode={col?.kind === "phone" ? "tel" : undefined}
        className={cn(
          "absolute z-[25] bg-card px-2.5 text-[13.5px] outline-2 -outline-offset-2 outline-primary placeholder:text-faint",
          !showing && "pointer-events-none caret-transparent opacity-0",
        )}
      />

      {rect && typeof document !== "undefined"
        ? createPortal(
            choices ? (
              <div
                role="listbox"
                className="fixed z-[60] overflow-hidden rounded-[12px] bg-popover p-1 shadow-pop"
                style={{ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 170) }}
                onMouseDown={(e) => e.preventDefault()}
              >
                {list.length === 0 ? (
                  <div className="px-2.5 py-2 text-[12.5px] text-muted-foreground">No match: Enter keeps what you typed</div>
                ) : (
                  list.map((x, i) => (
                    <button
                      key={x.value}
                      type="button"
                      role="option"
                      aria-selected={i === hi}
                      onMouseEnter={() => setHi(i)}
                      onClick={() => commit(() => move(1, 0), x.value)}
                      className={cn("flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px]", i === hi && "bg-sunk")}
                    >
                      <span className="flex-1 truncate">{x.label}</span>
                      {i === current ? <CheckIcon className="size-3.5 text-primary" /> : null}
                    </button>
                  ))
                )}
              </div>
            ) : dateHint !== undefined ? (
              <div
                className={cn("fixed z-[60] rounded-lg bg-popover px-2.5 py-1.5 text-[12px] font-medium shadow-pop", dateHint ? "text-primary-strong" : "text-danger")}
                style={{ top: rect.bottom + 4, left: rect.left }}
              >
                {dateHint ? c.sheet.reads(showDate(dateHint)) : "Not a date yet: try 12-04-2016"}
              </div>
            ) : null,
            document.body,
          )
        : null}
    </div>
  );
}

const Row = memo(function Row({
  row,
  columns,
  selKey,
  checked,
  checkable,
  pinnedW,
  sectionName,
  h,
  onCellDown,
  onCellDouble,
  rowMenu,
}: {
  row: GridRow;
  columns: Column[];
  selKey: ColKey | null;
  checked: boolean;
  checkable: boolean;
  pinnedW: number;
  sectionName: (id: string | undefined) => string;
  h: React.RefObject<GridHandlers>;
  onCellDown: (rowId: string, key: ColKey) => void;
  onCellDouble: () => void;
  rowMenu?: (rowId: string) => ReactNode;
}) {
  const rowOn = selKey !== null;
  return (
    <tr className={cn("group/row", checked && "[&>td]:bg-primary-tint/60")} style={{ height: ROW_H }}>
      <td
        className={cn(
          "sticky left-0 z-10 border-r border-b bg-card px-1.5 text-[12px] tabular-nums text-faint",
          rowOn && "bg-[#F4F6FA] text-foreground",
          row.tone === "new" && "font-semibold text-primary-strong",
          row.tone === "failed" && "text-danger",
        )}
        title={row.leadTitle}
      >
        <div className="flex items-center gap-0.5">
          {checkable ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Select row ${row.lead}`}
              onClick={(e) => h.current.onCheck?.(row.id, !checked, e.shiftKey)}
              className={cn("hidden group-hover/row:block", checked && "block")}
            >
              <Tick on={checked} className="size-4" />
            </button>
          ) : null}
          <span className={cn("truncate px-0.5", (checkable || rowMenu) && "group-hover/row:hidden", checkable && checked && "hidden")}>{row.lead}</span>
          {rowMenu ? <div className="hidden group-hover/row:block has-[[data-popup-open]]:block">{rowMenu(row.id)}</div> : null}
        </div>
      </td>
      {columns.map((col, i) => {
        const on = selKey === col.key;
        const v = col.key === "section" ? sectionName(row.sectionId) : showCell(col.key as DraftFieldKey, row.values[col.key]);
        const mark = row.marks[col.key];
        const changed = row.changed?.has(col.key);
        return (
          <td
            key={col.key}
            data-cell={`${row.id}|${col.key}`}
            role="gridcell"
            aria-selected={on}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              onCellDown(row.id, col.key);
            }}
            onDoubleClick={onCellDouble}
            style={{ scrollMarginLeft: i === 0 ? 0 : pinnedW, scrollMarginTop: 40, scrollMarginBottom: 48 }}
            className={cn(
              "relative cursor-cell border-r border-b border-r-border/70 bg-card px-2.5 whitespace-nowrap select-none",
              i === 0 && "sticky left-[64px] z-10 border-r-line-strong font-medium",
              rowOn && "bg-[#FAFBFD]",
              mark === "red" && "bg-danger-tint/70",
              mark === "amber" && "bg-caution-tint/80",
              changed && "bg-area-fees-tint/70",
              row.tone === "missing" && !v && "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,#F5F0E6_6px,#F5F0E6_12px)]",
              on && "z-[15] outline-2 -outline-offset-2 outline-primary",
            )}
          >
            <div className="flex items-center gap-1.5 overflow-hidden">
              <span className={cn("truncate", mark === "red" && "text-[#912018]", mark === "amber" && "text-[#7A4A03]")}>{v}</span>
              {mark ? <span className={cn("ml-auto size-1.5 shrink-0 rounded-full", mark === "red" ? "bg-danger" : "bg-caution")} /> : null}
              {changed && !mark ? <span className="ml-auto size-1.5 shrink-0 rounded-full bg-area-fees" /> : null}
              {on && col.kind === "choice" && !mark ? <ChevronDownIcon className="ml-auto size-3.5 shrink-0 text-faint" /> : null}
            </div>
          </td>
        );
      })}
      <td className="border-b bg-card" />
    </tr>
  );
});

/** "+ Add a row" under the sheet. */
export function AddRowButton({ onAdd, label = c.sheet.addRow }: { onAdd: () => void; label?: string }) {
  return (
    <button type="button" onClick={onAdd} className="sticky left-0 flex h-10 items-center gap-2 px-3 text-[13px] font-semibold text-primary-strong hover:underline">
      <PlusIcon className="size-4" />
      {label}
    </button>
  );
}
