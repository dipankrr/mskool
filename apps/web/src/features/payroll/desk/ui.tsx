"use client";

import { SearchIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Card, Face, Skeleton, Tag, btn, inputClass } from "@/features/academics/desk/ui";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { jobLine, paise, rupees, type PayPerson, type PaySlip } from "./data";
import { readRupees } from "./logic";

export { Card, CardHead, DeskDialog, Face, Field, PageHead, RowMenu, Seg, Skeleton, Switch, Tag, Tick, btn, inputClass, td, th } from "@/features/academics/desk/ui";
export { Tabs } from "@/features/fees/desk/ui";

export function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <Card className="mt-6 flex items-center gap-4 px-5 py-6 text-muted-foreground">
      {c.failed}
      <button type="button" className={btn.secSm} onClick={onRetry}>
        {c.retry}
      </button>
    </Card>
  );
}

export function PageSkeleton() {
  return (
    <div className="pt-4" aria-busy>
      <Skeleton className="h-9 w-64" />
      <Skeleton className="mt-3 h-4 w-96" />
      <Skeleton className="mt-6 h-28 w-full rounded-[14px]" />
      <Skeleton className="mt-4 h-96 w-full rounded-[14px]" />
    </div>
  );
}

export function TableSkeleton({ cols, rows = 8 }: { cols: number; rows?: number }) {
  return Array.from({ length: rows }, (_, i) => (
    <tr key={i}>
      <td colSpan={cols} className="border-b px-3.5 py-3">
        <Skeleton className="h-8 w-full" />
      </td>
    </tr>
  ));
}

/** The strip of figures a page opens with. The first one is the one that matters. */
export function Figures({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Card className={cn("mb-4 overflow-hidden", className)}>
      <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-[1.35fr_1fr_1fr_1fr] [&>*]:bg-card">{children}</div>
    </Card>
  );
}

export function Figure({ label, value, sub, lead, tone }: { label: string; value: string | null; sub?: ReactNode; lead?: boolean; tone?: "due" }) {
  return (
    <div className="px-[18px] py-4">
      <div className="text-[12.5px] font-medium text-muted-foreground">{label}</div>
      {value === null ? (
        <Skeleton className="mt-2 h-8 w-28" />
      ) : (
        <div className={cn("mt-1 font-heading font-medium tracking-[-0.01em] tabular-nums", lead ? "text-[34px] leading-[1.1]" : "text-[26px] leading-[1.2]", tone === "due" && "text-caution")}>{value}</div>
      )}
      {sub ? <div className="mt-1 text-[12.5px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** A face, a name and a job. The row's own click opens them, so this is never a second link. */
export function PersonCell({ person, size = 34 }: { person: PayPerson; size?: number }) {
  return (
    <span className="flex min-w-0 items-center gap-[11px]">
      <Face name={person.name} seed={person.staffId} size={size} />
      <span className="min-w-0">
        <b className="block truncate text-[13.5px] font-semibold">{person.name}</b>
        <span className="block truncate text-xs text-muted-foreground">{jobLine(person)}</span>
      </span>
    </span>
  );
}

export function SlipStatus({ slip }: { slip: Pick<PaySlip, "left" | "paid" | "net" | "held" | "heldReason"> }) {
  if (slip.held) {
    return (
      <span title={slip.heldReason ?? undefined}>
        <Tag tone="neu">{c.status.held}</Tag>
      </span>
    );
  }
  if (paise(slip.net) === 0n) return <Tag tone="neu">{c.status.none}</Tag>;
  if (paise(slip.left) === 0n) return <Tag tone="pos">{c.status.paid}</Tag>;
  if (paise(slip.paid) > 0n) return <Tag tone="cau">{c.status.part(rupees(slip.left))}</Tag>;
  return <Tag tone="info">{c.status.toPay}</Tag>;
}

export function SearchBox({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={cn("relative block", className)}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
      <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onChange("")} placeholder={placeholder} aria-label={placeholder} className={cn(inputClass, "pl-9")} />
    </label>
  );
}

/** Rows that open something on click, and on Enter for someone using the keyboard. */
export function rowOpens(open: () => void) {
  return {
    onClick: (e: React.MouseEvent) => {
      if (!(e.target as HTMLElement).closest("button,a,input,label,[role=menu]")) open();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && e.target === e.currentTarget) open();
    },
    tabIndex: 0,
    className: "cursor-pointer outline-none hover:[&>td]:bg-sunk focus-visible:[&>td]:bg-sunk",
  };
}

/**
 * Whole rupees. Grouped the Indian way when the person isn't typing in it, and
 * plain digits while they are, so the cursor never jumps.
 */
export function RupeeInput({ value, onChange, label, autoFocus, invalid, className, disabled, placeholder }: { value: string; onChange: (v: string) => void; label?: string; autoFocus?: boolean; invalid?: boolean; className?: string; disabled?: boolean; placeholder?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <span className={cn("relative block", className)}>
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13.5px] text-muted-foreground">₹</span>
      <input
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        placeholder={placeholder}
        value={focused || !value ? value : rupees(`${value}.00`).slice(1)}
        onFocus={(e) => {
          setFocused(true);
          const field = e.currentTarget;
          requestAnimationFrame(() => field.select());
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const next = readRupees(e.target.value);
          if (next !== null) onChange(next);
        }}
        className={cn(inputClass, "pl-7 font-semibold tabular-nums", invalid && "border-danger focus:border-danger focus:ring-danger/15")}
      />
    </span>
  );
}

/** One of a few ways to do something, each with a line saying what it means. */
export function Choice({ on, title, sub, disabled, onPick, children }: { on: boolean; title: string; sub: string; disabled?: boolean; onPick: () => void; children?: ReactNode }) {
  return (
    <div className={cn("rounded-xl shadow-[inset_0_0_0_1px_var(--line-strong)]", on ? "bg-primary-tint/60 shadow-[inset_0_0_0_1.5px_var(--primary)]" : !disabled && "hover:bg-sunk")}>
      <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={on ? undefined : onPick} className="flex w-full gap-3 rounded-xl px-4 py-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60">
        <span className={cn("mt-[3px] size-4 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", on && "shadow-[inset_0_0_0_5px_var(--primary)]")} aria-hidden />
        <span>
          <b className="block text-[13.5px] font-semibold">{title}</b>
          <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{sub}</span>
        </span>
      </button>
      {children}
    </div>
  );
}

/** A quiet coloured line with one thing to do. */
export function Notice({ icon, children, action }: { icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3 rounded-[14px] bg-area-classes-tint px-4 py-2.5 text-[13.5px] shadow-[inset_0_0_0_1px_rgb(79_70_229/0.18)]">
      {icon ? <span className="text-area-classes [&_svg]:size-[18px]">{icon}</span> : null}
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}

/** "₹1,200" for a table, or a dash when there is nothing. */
export const orDash = (amount: string | null) => (amount && paise(amount.replace("-", "")) !== 0n ? rupees(amount) : c.nothing);
