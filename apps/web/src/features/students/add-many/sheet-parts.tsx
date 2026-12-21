"use client";

import { DRAFT_FIELDS, readDate, showDate, type DraftFieldKey } from "@repo/contracts/student-draft";
import { Popover } from "@base-ui/react/popover";
import {
  ArrowDownAZIcon,
  ArrowDownToLineIcon,
  CheckIcon,
  ChevronDownIcon,
  CloudAlertIcon,
  CloudCheckIcon,
  Columns3Icon,
  EyeOffIcon,
  KeyboardIcon,
  ListRestartIcon,
  Loader2Icon,
  RowsIcon,
} from "lucide-react";
import { memo, useMemo, useState, type ReactNode } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DeskDialog, Tick, btn, inputClass, selectClass } from "@/features/exams/desk/ui";
import { cn } from "@/lib/utils";

import { filledKeys, sheetColumns, showCell, type ColKey, type Column } from "./cells";
import { addManyCopy as c } from "./copy";
import type { SyncState } from "./data";

/** Which columns show: core ones unless hidden, extras when chosen or already filled. */
export function useColumns(rows: readonly { values: Record<string, string> }[], sections: { id: string; name: string }[] | null) {
  const [extras, setExtras] = useState<Set<DraftFieldKey>>(new Set());
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  const filled = useMemo(() => filledKeys(rows), [rows]);
  const columns = useMemo(() => sheetColumns({ section: sections, extras, hidden, filled }), [sections, extras, hidden, filled]);
  const shown = (key: DraftFieldKey) => columns.some((x) => x.key === key);
  const toggle = (key: DraftFieldKey, on: boolean) => {
    setHidden((h) => {
      const n = new Set(h);
      if (on) n.delete(key);
      else n.add(key);
      return n;
    });
    setExtras((e) => {
      const n = new Set(e);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });
  };
  const hide = (key: ColKey) => {
    setHidden((h) => new Set(h).add(key));
    if (key !== "section") setExtras((e) => {
      const n = new Set(e);
      n.delete(key);
      return n;
    });
  };
  return { columns, shown, toggle, hide, filled };
}

/** A column header that opens Fill down, Set for every row, Sort and Hide. */
export type ColumnAct = "fillDown" | "setAll" | "sort" | "hide";

/** Memoised: a 200-row sheet redraws its header on every cell move otherwise. */
export const ColumnMenu = memo(function ColumnMenu({
  col,
  emptyBelow,
  sorted,
  canHide,
  onAct,
}: {
  col: Column;
  emptyBelow: number;
  sorted: boolean;
  canHide: boolean;
  onAct: (key: Column["key"], act: ColumnAct) => void;
}) {
  const onFillDown = () => onAct(col.key, "fillDown");
  const onSetAll = () => onAct(col.key, "setAll");
  const onSort = () => onAct(col.key, "sort");
  const onHide = canHide ? () => onAct(col.key, "hide") : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group/head flex h-9 w-full items-center gap-1 px-2.5 text-left text-xs font-semibold text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground data-[popup-open]:bg-foreground/5 data-[popup-open]:text-foreground">
        <span className="truncate">{col.label}</span>
        <ChevronDownIcon className="ml-auto size-3.5 shrink-0 opacity-0 transition-opacity group-hover/head:opacity-100 group-data-[popup-open]/head:opacity-100" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuItem onClick={onFillDown} disabled={emptyBelow === 0}>
          <ArrowDownToLineIcon />
          <span className="flex-1">{c.col.fillDown}</span>
          <span className="ml-4 text-xs whitespace-nowrap text-muted-foreground">{c.col.fillDownHint(emptyBelow)}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onSetAll}>
          <RowsIcon />
          {c.col.setAll}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSort}>
          {sorted ? <ListRestartIcon /> : <ArrowDownAZIcon />}
          {sorted ? c.col.unsort : c.col.sortAsc}
        </DropdownMenuItem>
        {onHide ? (
          <DropdownMenuItem onClick={onHide}>
            <EyeOffIcon />
            {c.col.hide}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

/** The Columns button: every field, ticked when it shows. */
export function ColumnsPicker({ shown, onToggle, section }: { shown: (key: DraftFieldKey) => boolean; onToggle: (key: DraftFieldKey, on: boolean) => void; section?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cn(btn.sec, "data-[popup-open]:border-primary")}>
        <Columns3Icon />
        {c.sheet.columns}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
          <Popover.Popup className="w-[300px] rounded-[14px] bg-popover p-2 shadow-pop outline-none">
            <div className="px-2 pt-1 pb-2">
              <div className="text-[13px] font-semibold">{c.sheet.columnsTitle}</div>
              <div className="text-xs text-muted-foreground">{c.sheet.columnsHint}</div>
            </div>
            <div className="grid max-h-[360px] grid-cols-1 overflow-auto">
              {DRAFT_FIELDS.filter((f) => f.key !== "name").map((f) => {
                const on = shown(f.key);
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => onToggle(f.key, !on)}
                    className="flex h-8 items-center gap-2.5 rounded-lg px-2 text-left text-[13px] hover:bg-sunk"
                  >
                    <Tick on={on} className="size-4" />
                    <span className="flex-1">{f.label}</span>
                    {f.core ? null : <span className="text-[11px] text-faint">{c.ui.extra}</span>}
                  </button>
                );
              })}
            </div>
            {section ? <p className="px-2 pt-2 text-xs text-muted-foreground">Section always shows for a whole-class sheet.</p> : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Set one value into every row (or the ticked ones). */
export function SetAllDialog({
  columns,
  initial,
  count,
  onApply,
  onClose,
}: {
  columns: Column[];
  initial: ColKey | null;
  count: number;
  onApply: (key: ColKey, value: string) => void;
  onClose: () => void;
}) {
  const editable = columns.filter((x) => x.key !== "name");
  const [key, setKey] = useState<ColKey>(initial ?? editable[0]?.key ?? "gender");
  const col = columns.find((x) => x.key === key);
  const [value, setValue] = useState("");
  const date = col?.kind === "date" && value.trim() ? readDate(value) : undefined;
  return (
    <DeskDialog
      title={col ? c.col.setAllTitle(col.label, count) : c.col.setAll}
      body={c.col.setAllBody(count)}
      confirm={c.col.apply(count)}
      pending={false}
      disabled={count === 0}
      onClose={onClose}
      onSubmit={() => {
        onApply(key, value);
        onClose();
      }}
    >
      {initial === null ? (
        <label className="grid gap-1.5">
          <span className="text-[13px] font-semibold">{c.ui.column}</span>
          <select className={selectClass} value={key} onChange={(e) => (setKey(e.target.value as ColKey), setValue(""))}>
            {editable.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="grid gap-1.5">
        <span className="text-[13px] font-semibold">{c.col.value}</span>
        {col?.choices ? (
          <div className="flex flex-wrap gap-1.5">
            {col.choices.map((x) => (
              <button
                key={x.value}
                type="button"
                onClick={() => setValue(x.value)}
                className={cn(
                  "h-8 rounded-full px-3 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-foreground/5",
                  value === x.value && "bg-foreground text-white shadow-none hover:bg-foreground",
                )}
              >
                {x.label}
              </button>
            ))}
          </div>
        ) : (
          <input autoFocus className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} placeholder={col?.kind === "date" ? "dd-mm-yyyy" : ""} />
        )}
        {date !== undefined ? <span className={cn("text-xs", date ? "text-primary-strong" : "text-danger")}>{date ? c.sheet.reads(showDate(date)) : c.ui.notDate}</span> : null}
      </label>
    </DeskDialog>
  );
}

export function KeysHelp() {
  return (
    <Popover.Root>
      <Popover.Trigger className={cn(btn.iconSm, "size-9")} aria-label={c.keys.title} title={c.keys.title}>
        <KeyboardIcon />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
          <Popover.Popup className="w-[320px] rounded-[14px] bg-popover p-3 shadow-pop outline-none">
            <div className="mb-2 text-[13px] font-semibold">{c.keys.title}</div>
            <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
              {c.keys.rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>
                    <kbd className="rounded-md bg-sunk px-1.5 py-0.5 font-mono text-[11px] font-semibold shadow-[inset_0_-1px_0_var(--color-line-strong)]">{k}</kbd>
                  </dt>
                  <dd className="text-muted-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** "Draft saved" / "Saving…" / "Couldn't save" beside the title. */
export function SyncBadge({ sync, onRetry }: { sync: SyncState; onRetry: () => void }) {
  if (sync === "failed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-danger">
        <CloudAlertIcon className="size-4" />
        {c.sheet.status.failed}
        <button type="button" onClick={onRetry} className={btn.link}>
          {c.sheet.status.retry}
        </button>
      </span>
    );
  }
  if (sync === "pending" || sync === "saving") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" />
        {c.sheet.status.saving}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
      <CloudCheckIcon className="size-4 text-primary" />
      {c.sheet.status.saved}
    </span>
  );
}

/**
 * The bar above the sheet, like Excel's: which cell, what it reads as, and
 * what is wrong with it. An unsure chatbot value can be confirmed here.
 */
export function CellBar({
  where,
  raw,
  reads,
  problem,
  tone,
  action,
  idle,
}: {
  where: ReactNode;
  raw: string;
  reads: string | null;
  problem: string | null;
  tone: "red" | "amber" | null;
  action?: ReactNode;
  idle: ReactNode;
}) {
  return (
    <div className="flex min-h-[42px] items-center gap-3 border-b bg-card px-3.5 text-[13px]">
      {where ? (
        <>
          <span className="w-[150px] shrink-0 truncate rounded-md bg-sunk px-2 py-1 text-xs font-semibold text-ink-2">{where}</span>
          <span className="min-w-0 truncate font-mono text-[12.5px]">{raw || <span className="text-faint">{c.ui.empty}</span>}</span>
          {reads && reads !== raw ? (
            <span className="shrink-0 text-xs text-primary-strong">
              <CheckIcon className="mr-0.5 inline size-3" />
              {reads}
            </span>
          ) : null}
          {problem ? (
            <span
              className={cn(
                "ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium",
                tone === "amber" ? "bg-caution-tint text-[#7A4A03]" : "bg-danger-tint text-[#912018]",
              )}
            >
              <span className={cn("size-1.5 rounded-full", tone === "amber" ? "bg-caution" : "bg-danger")} />
              {problem}
            </span>
          ) : null}
          {action ? <span className={cn("shrink-0", !problem && "ml-auto")}>{action}</span> : null}
        </>
      ) : (
        <span className="text-muted-foreground">{idle}</span>
      )}
    </div>
  );
}

export function readsAs(key: ColKey, raw: string, sectionName: (id: string) => string): string | null {
  if (key === "section") return sectionName(raw) || null;
  const v = showCell(key, raw);
  return v || null;
}
