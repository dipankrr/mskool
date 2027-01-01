"use client";

import { PrinterIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { toast } from "sonner";

import { Card, Skeleton, Tick, inputClass, td, th } from "@/features/academics/desk/ui";
import { printHtml } from "@/features/fees/desk/format";
import { Spinner } from "@/components/ui/spinner";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { printCopy as c } from "./copy";

export { Card, CardHead, DeskDialog, Field, NoAccess, PageHead, RowMenu, Skeleton, Switch, Tag, Tick, btn, inputClass, td, th } from "@/features/academics/desk/ui";

/** Opens the server's finished pages in a print window. */
export function openPrint(html: string) {
  printHtml(html, () => toast.error(c.blocked));
}

/** The desk's print layout: what to print on the left, the print panel on the right. */
export function PrintLayout({ bar, list, panel }: { bar: ReactNode; list: ReactNode; panel: ReactNode }) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1fr_330px]">
      <div className="grid min-w-0 gap-3">
        <Card className="flex flex-wrap items-end gap-3 px-4 py-3">{bar}</Card>
        {list}
      </div>
      <div className="xl:sticky xl:top-4">{panel}</div>
    </div>
  );
}

/** A labelled native select, desk-styled. */
export function Pick<T extends string>({
  label,
  value,
  onChange,
  children,
  className,
  disabled,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <label className={cn("grid gap-1", className)}>
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <select className={cn(inputClass, "min-w-[140px]")} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {children}
      </select>
    </label>
  );
}

/** A row of chips, one on. */
export function Chips<T extends string>({ value, options, onChange }: { value: T; options: readonly { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full border border-line-strong bg-card px-2.5 text-[12.5px] font-semibold text-muted-foreground hover:bg-sunk",
            value === o.value && "border-foreground bg-foreground text-white hover:bg-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Radio cards for the print panel's choices. */
export function Options<T extends string>({
  value,
  options,
  onChange,
  cols = 1,
}: {
  value: T;
  /** `extra` shows under the option while it is picked. */
  options: readonly { value: T; label: string; meta?: string; disabled?: boolean; extra?: ReactNode }[];
  onChange: (v: T) => void;
  cols?: 1 | 2;
}) {
  return (
    <div role="radiogroup" className={cn("grid gap-1.5", cols === 2 && "grid-cols-2")}>
      {options.map((o) => (
        <Fragment key={o.value}>
        <button
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-[10px] border border-line-strong px-3 py-2 text-left hover:bg-sunk disabled:opacity-45 disabled:hover:bg-transparent",
            value === o.value && "border-primary bg-primary-tint/60 hover:bg-primary-tint/60",
          )}
        >
          <b className="block text-[13px] font-semibold">{o.label}</b>
          {o.meta ? <span className="block text-[11.5px] leading-snug text-muted-foreground">{o.meta}</span> : null}
        </button>
        {value === o.value ? o.extra : null}
        </Fragment>
      ))}
    </div>
  );
}

/** The print panel: title, choices, a summary line and the button. */
export function PrintPanel({
  title,
  children,
  summary,
  warn,
  busy,
  disabled,
  label = c.print,
  onPrint,
}: {
  title: string;
  children?: ReactNode;
  summary: ReactNode;
  warn?: ReactNode;
  busy: boolean;
  disabled?: boolean;
  label?: string;
  onPrint: () => void;
}) {
  return (
    // Wide screens: the choices scroll, the print button always stays in view.
    <Card className="flex flex-col gap-4 px-4 py-4 xl:max-h-[calc(100dvh-12rem)]">
      <h3 className="flex items-center gap-2 font-heading text-[17px] font-semibold">
        <PrinterIcon className="size-4 text-muted-foreground" />
        {title}
      </h3>
      {children ? <div className="-mx-1 grid min-h-0 gap-4 px-1 xl:overflow-y-auto">{children}</div> : null}
      <div className="grid shrink-0 gap-2 border-t pt-3">
        <span className="text-[13px] font-medium">{summary}</span>
        {warn ? <span className="text-xs text-caution">{warn}</span> : null}
        <button
          type="button"
          onClick={onPrint}
          disabled={busy || disabled}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-white hover:bg-primary-strong disabled:opacity-50"
        >
          {busy ? <Spinner className="size-4" /> : <PrinterIcon className="size-4" />}
          {busy ? c.printing : label}
        </button>
      </div>
    </Card>
  );
}

export function PanelGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export type TickRow = { id: string; cells: ReactNode[]; dim?: boolean };

/** A list of students with ticks, a select-all header and a count. */
export function TickTable({
  head,
  rows,
  selected,
  onToggle,
  onAll,
  loading,
  empty,
  toolbar,
  selectable,
  countLabel,
}: {
  head: ReactNode[];
  rows: readonly TickRow[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onAll: (on: boolean) => void;
  loading?: boolean;
  empty: string;
  toolbar?: ReactNode;
  /** Ids that can be ticked, when not every row can. */
  selectable?: readonly string[];
  /** Said when nothing is ticked, for lists that aren't of students. */
  countLabel?: ReactNode;
}) {
  const open = selectable ? new Set(selectable) : null;
  const able = open ? rows.filter((r) => open.has(r.id)) : rows;
  const all = able.length > 0 && able.every((r) => selected.has(r.id));
  const some = rows.some((r) => selected.has(r.id));
  const count = rows.filter((r) => selected.has(r.id)).length;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5">
        {toolbar}
        <span className="ml-auto text-[12.5px] text-muted-foreground">
          {count ? (
            <>
              {c.selected(count)} ·{" "}
              <button type="button" className="font-semibold text-foreground hover:underline" onClick={() => onAll(false)}>
                {c.clear}
              </button>
            </>
          ) : (
            (countLabel ?? c.students(rows.length))
          )}
        </span>
      </div>
      <div className="max-h-[calc(100vh-290px)] overflow-y-auto">
        <table className="w-full border-separate border-spacing-0 text-[13.5px]">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className={cn(th, "w-10 pl-4")}>
                <button type="button" aria-label={c.selectAll} onClick={() => onAll(!all)} className="grid place-items-center">
                  <Tick on={all} partial={!all && some} />
                </button>
              </th>
              {head.map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    <td className={cn(td, "pl-4")} colSpan={head.length + 1}>
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              : rows.map((r) => (
                  <tr key={r.id} onClick={!open || open.has(r.id) ? () => onToggle(r.id) : undefined} className={cn((!open || open.has(r.id)) && "cursor-pointer hover:bg-sunk/70", selected.has(r.id) && "bg-primary-tint/40", r.dim && "text-muted-foreground")}>
                    <td className={cn(td, "pl-4")}>
                      {!open || open.has(r.id) ? <Tick on={selected.has(r.id)} /> : null}
                    </td>
                    {r.cells.map((cell, i) => (
                      <td key={i} className={td}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 ? <p className="px-6 py-10 text-center text-[13.5px] text-muted-foreground">{empty}</p> : null}
      </div>
    </Card>
  );
}

/** Ticks kept in a set, with toggle and select-all. */
export function toggleIn(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** A small photo or initials. */
export function Thumb({ url, name }: { url: string | null | undefined; name: string }) {
  if (url) return <img src={url} alt="" width={28} height={28} loading="lazy" className="size-7 rounded-full bg-neutral-tint object-cover" />;
  return (
    <span className="grid size-7 place-items-center rounded-full bg-neutral-tint text-[10.5px] font-semibold text-neutral">
      {name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]!.toUpperCase())
        .join("")}
    </span>
  );
}

/** Classes and their sections for this session, for the class and section pickers. */
export { useClassList, useSectionList } from "@/features/academics/desk/data";

const DATE = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });
export const fmtDate = (iso: string) => DATE.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const fmtDay = (iso: string) => DAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
