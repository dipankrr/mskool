"use client";

import { AlertTriangleIcon, CheckIcon, MoreHorizontalIcon } from "lucide-react";
import Link from "@/components/link";
import type { FormEvent, ReactNode } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { btn } from "@/features/fees/desk/ui";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { academicsCopy as c } from "./copy";

export { Card, CardHead, Seg, Skeleton, Tag, btn, td, th } from "@/features/fees/desk/ui";

/** The page title row every desk page opens with. */
export function PageHead({ title, sub, right, chip }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; chip?: ReactNode }) {
  return (
    <div className="mt-2.5 mb-[18px] flex flex-wrap items-end gap-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-3 font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">
          {title}
          {chip}
        </h1>
        {sub ? <p className="mt-1.5 text-[14.5px] text-muted-foreground">{sub}</p> : null}
      </div>
      {right ? <div className="ml-auto flex items-center gap-2">{right}</div> : null}
    </div>
  );
}

export function NoAccess() {
  return <p className="p-8 text-muted-foreground">{c.noAccess}</p>;
}

export function NoSession() {
  return <div className="rounded-[14px] bg-card px-6 py-10 text-center text-muted-foreground shadow-card">{c.noSession}</div>;
}

/** A desk dialog: title, a line of what happens, fields, and Cancel + confirm. */
export function DeskDialog({
  title,
  body,
  children,
  confirm,
  dismiss,
  aside,
  pending,
  danger,
  disabled,
  wide,
  xwide,
  onClose,
  onSubmit,
}: {
  title: string;
  body?: ReactNode;
  children?: ReactNode;
  confirm: string;
  /** The way out, when "Cancel" would read as the action itself. */
  dismiss?: string;
  /** A second, quieter action on the left of the buttons. */
  aside?: ReactNode;
  pending: boolean;
  danger?: boolean;
  disabled?: boolean;
  wide?: boolean;
  /** For a table. */
  xwide?: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (!open && !pending ? onClose() : undefined)}>
      <DialogContent className={cn(wide && "sm:max-w-[560px]", xwide && "sm:max-w-[780px]")}>
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{title}</DialogTitle>
          {body ? <DialogDescription>{body}</DialogDescription> : null}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!pending && !disabled) onSubmit();
          }}
        >
          {children}
          <div className="mt-1 flex justify-end gap-2">
            {aside ? <span className="mr-auto -ml-3.5">{aside}</span> : null}
            <button type="button" className={btn.ghost} onClick={onClose} disabled={pending}>
              {dismiss ?? c.cancel}
            </button>
            <button
              type="submit"
              className={cn(btn.pri, danger && "bg-danger hover:bg-[#912018]")}
              disabled={pending || disabled}
            >
              {pending ? <Spinner /> : null}
              {confirm}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const inputClass =
  "h-9 w-full rounded-[10px] border border-line-strong bg-card px-3 text-[13.5px] outline-none placeholder:text-faint focus:border-primary focus:ring-[3px] focus:ring-primary/15 disabled:opacity-60";

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid gap-1.5", className)}>
      <span className="text-[13px] font-semibold">{label}</span>
      {children}
      {error ? <span className="text-xs text-danger">{error}</span> : hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn("relative h-[18px] w-8 shrink-0 rounded-full bg-[#D0D5DD] transition-colors disabled:opacity-50", on && "bg-primary")}
    >
      <span className={cn("absolute top-0.5 left-0.5 size-3.5 rounded-full bg-white transition-[left]", on && "left-4")} />
    </button>
  );
}

/** A tick box drawn like the rest of the desk. */
export function Tick({ on, partial, className }: { on: boolean; partial?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-[18px] shrink-0 place-items-center rounded-[5px] shadow-[inset_0_0_0_1.5px_#C3C9D3] transition-colors",
        (on || partial) && "bg-primary shadow-none",
        className,
      )}
    >
      {on ? <CheckIcon className="size-3 text-white" strokeWidth={3} /> : partial ? <span className="h-0.5 w-2 rounded bg-white" /> : null}
    </span>
  );
}

export type MenuItem = { label: string; onClick: () => void; danger?: boolean; icon?: ReactNode } | "sep";

/** The ⋯ menu at a row's end. Renders nothing with no items. */
export function RowMenu({ items, label = c.more, className }: { items: readonly (MenuItem | null | false)[]; label?: string; className?: string }) {
  const list = items.filter((i): i is MenuItem => Boolean(i));
  if (list.every((i) => i === "sep")) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(btn.iconSm, "data-[popup-open]:bg-foreground/5", className)} aria-label={label}>
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {list.map((item, i) =>
          item === "sep" ? (
            <DropdownMenuSeparator key={`sep-${i}`} />
          ) : (
            <DropdownMenuItem key={item.label} onClick={item.onClick} className={cn(item.danger && "text-danger focus:text-danger")}>
              {item.icon}
              {item.label}
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

const FACES = [
  "bg-area-students-tint text-area-students",
  "bg-[#F1ECFD] text-[#6941C6]",
  "bg-area-exams-tint text-area-exams",
  "bg-area-fees-tint text-area-fees",
  "bg-primary-tint text-primary-strong",
  "bg-area-classes-tint text-area-classes",
];

/** Initials in a tinted circle, the same colour for the same person everywhere. */
export function Face({ name, seed, size = 24, className }: { name: string; seed: string; size?: number; className?: string }) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold", FACES[Math.abs(h) % FACES.length], className)}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) }}
    >
      {initials(name)}
    </span>
  );
}

/** "Priya Sharma" → "Priya S." where a cell is narrow. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  return `${parts[0]} ${parts.at(-1)![0]}.`;
}

/** Filled against seats: green bar, amber near full, red when over. */
export function StrengthBar({ n, max, className }: { n: number; max: number | null; className?: string }) {
  const pct = max ? Math.min(100, (n / max) * 100) : 0;
  const tone = !max ? "bg-area-classes/70" : n > max ? "bg-danger" : n / max >= 0.95 ? "bg-caution" : "bg-primary";
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="min-w-[52px] font-semibold tabular-nums">{c.sections.seats(n, max)}</span>
      {max ? (
        <span className="h-1.5 w-[72px] overflow-hidden rounded-full bg-neutral-tint">
          <i className={cn("block h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
        </span>
      ) : null}
      {max && n > max ? <span className="text-xs font-semibold text-danger">{c.sections.over(n - max)}</span> : null}
    </div>
  );
}

export type HealthItem = { key: string; text: string; href?: string; onClick?: () => void };

/**
 * The setup line: amber chips for what is missing, each one a door to the
 * fix. With nothing missing it says so once, quietly.
 */
export function HealthStrip({ items, loading }: { items: readonly HealthItem[]; loading?: boolean }) {
  if (loading) return null;
  if (items.length === 0) {
    return (
      <div className="mb-4 flex items-center gap-2 text-[13px] font-medium text-primary-strong">
        <CheckIcon className="size-4" strokeWidth={2.4} />
        {c.health.allSet}
      </div>
    );
  }
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <span className="mr-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-caution">
        <AlertTriangleIcon className="size-3.5" />
        {c.health.title}
      </span>
      {items.map((item) => {
        const body = (
          <>
            {item.text}
            <span className="font-semibold text-caution/80 underline-offset-2 group-hover:underline">{c.health.fix} →</span>
          </>
        );
        const cls =
          "group inline-flex h-7 items-center gap-2 rounded-full bg-caution-tint px-3 text-[12.5px] font-medium text-[#7A4A03] shadow-[inset_0_0_0_1px_#F3D49A] hover:shadow-[inset_0_0_0_1px_#E2B355]";
        return item.href ? (
          <Link key={item.key} href={item.href} className={cls}>
            {body}
          </Link>
        ) : (
          <button key={item.key} type="button" onClick={item.onClick} className={cls}>
            {body}
          </button>
        );
      })}
    </div>
  );
}

/** A small amber dot, for a list row that needs attention. */
export function Dot({ title, className }: { title?: string; className?: string }) {
  return <span title={title} className={cn("inline-block size-[7px] shrink-0 rounded-full bg-caution", className)} />;
}

const DATE = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", timeZone: "UTC" });
const DATE_SHORT = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });
export const fmtDate = (iso: string) => DATE.format(new Date(`${iso}T00:00:00Z`));
export const fmtDay = (iso: string) => DATE_SHORT.format(new Date(`${iso}T00:00:00Z`));
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
