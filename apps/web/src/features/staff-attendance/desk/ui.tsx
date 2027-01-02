"use client";

import { ChevronLeftIcon, ChevronRightIcon, LockIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { useRef, type ReactNode } from "react";

import { Card, Face, Skeleton, btn, inputClass } from "@/features/academics/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { cn } from "@/lib/utils";

import { staffAttCopy as c } from "./copy";
import type { Person } from "./data";

export { Card, CardHead, DeskDialog, Face, Field, NoAccess, PageHead, RowMenu, Seg, Skeleton, Switch, Tag, Tick, btn, inputClass, td, th } from "@/features/academics/desk/ui";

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
      <Skeleton className="mt-3 h-4 w-72" />
      <Skeleton className="mt-6 h-16 w-full rounded-[14px]" />
      <Skeleton className="mt-4 h-96 w-full rounded-[14px]" />
    </div>
  );
}

const TABS = [
  { key: "day", href: "/staff/attendance" },
  { key: "register", href: "/staff/attendance/register" },
  { key: "settings", href: "/staff/attendance/settings" },
] as const;

/** The three views of staff attendance. Links, so each has its own address. */
export function AttTabs({ on }: { on: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="mb-4 flex gap-1 border-b" aria-label={c.day.title}>
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === on ? "page" : undefined}
          className={cn(
            "relative flex h-10 items-center px-3 text-[13.5px] font-semibold text-muted-foreground hover:text-foreground",
            tab.key === on && "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-sm after:bg-foreground",
          )}
        >
          {c.tabs[tab.key]}
        </Link>
      ))}
    </nav>
  );
}

const STRIP = {
  warn: "bg-caution-tint shadow-[inset_0_0_0_1px_rgb(181_71_8/0.16)] [&>svg]:text-caution",
  info: "bg-area-classes-tint shadow-[inset_0_0_0_1px_rgb(79_70_229/0.15)] [&>svg]:text-area-classes",
  good: "bg-primary-tint shadow-[inset_0_0_0_1px_rgb(15_122_68/0.18)] [&>svg]:text-primary",
} as const;

/** A coloured line at the top of a page: what is so, and one thing to do about it. */
export function Strip({ tone, icon, title, children, action }: { tone: keyof typeof STRIP; icon: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cn("mb-3.5 flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] [&>svg]:size-[18px] [&>svg]:shrink-0", STRIP[tone])}>
      {icon}
      <span className="min-w-0 flex-1 text-ink-2">
        <b className="font-semibold text-foreground">{title}</b> {children}
      </span>
      {action}
    </div>
  );
}

/** A month whose pay is final. Everyone here may see it, but only payroll's own people get the way there. */
export function ClosedStrip({ date }: { date: string }) {
  const { has } = useActiveContext();
  return (
    <Strip
      tone="info"
      icon={<LockIcon />}
      title={c.closed.title}
      action={
        has("payroll:read") ? (
          <Link href={`/payroll/month?month=${date.slice(0, 7)}`} className={btn.secSm}>
            {c.closed.link}
          </Link>
        ) : null
      }
    >
      {c.closed.sub}
    </Strip>
  );
}

/** Back, what is showing, forward. With `date`, the middle opens a date picker. */
export function Stepper({
  label,
  previous,
  next,
  onPrevious,
  onNext,
  date,
}: {
  label: string;
  previous: string;
  next: string;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
  date?: { value: string; min?: string; label: string; onChange: (iso: string) => void };
}) {
  const input = useRef<HTMLInputElement>(null);
  const arrow = "grid h-9 w-9 place-items-center rounded-[10px] text-ink-2 outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-35 [&_svg]:size-4";
  const open = () => {
    try {
      input.current?.showPicker();
    } catch {
      input.current?.focus();
    }
  };
  return (
    <div className="inline-flex h-9 items-center rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--line-strong)]">
      <button type="button" className={arrow} aria-label={previous} title={previous} disabled={!onPrevious} onClick={onPrevious ?? undefined}>
        <ChevronLeftIcon />
      </button>
      {date ? (
        <button type="button" onClick={open} aria-label={`${date.label}: ${label}`} className="relative h-9 min-w-[118px] px-2 text-[13.5px] font-semibold outline-none hover:text-primary-strong focus-visible:ring-[3px] focus-visible:ring-ring/25">
          {label}
          <input
            ref={input}
            type="date"
            tabIndex={-1}
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0 opacity-0"
            value={date.value}
            min={date.min}
            onChange={(e) => e.target.value && date.onChange(e.target.value)}
          />
        </button>
      ) : (
        <span className="min-w-[132px] px-2 text-center text-[13.5px] font-semibold">{label}</span>
      )}
      <button type="button" className={arrow} aria-label={next} title={next} disabled={!onNext} onClick={onNext ?? undefined}>
        <ChevronRightIcon />
      </button>
    </div>
  );
}

export function SearchBox({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <label className={cn("relative block w-[320px] max-w-full", className)}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
      <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onChange("")} placeholder={c.find} aria-label={c.find} className={cn(inputClass, "pl-9")} />
    </label>
  );
}

export function PersonCell({ person, sub, size = 34 }: { person: Pick<Person, "staffId" | "name">; sub: string; size?: number }) {
  return (
    <span className="flex min-w-0 items-center gap-[11px]">
      <Face name={person.name} seed={person.staffId} size={size} />
      <span className="min-w-0">
        <b className="block truncate text-[13.5px] font-semibold">{person.name}</b>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </span>
    </span>
  );
}

/** Nothing here, and what that means. */
export function Nothing({ title, sub, action }: { title: string; sub: string; action?: ReactNode }) {
  return (
    <Card className="px-6 py-12 text-center">
      <h2 className="font-heading text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-[13.5px] text-muted-foreground">{sub}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </Card>
  );
}

/** Seven days to switch on and off, Monday first. `days` runs from Sunday, as the server keeps it. */
export function WeekPicker({ days, onChange, label, disabled }: { days: readonly boolean[]; onChange: (next: boolean[], changed: number) => void; label: string; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {[1, 2, 3, 4, 5, 6, 0].map((i) => (
        <button
          key={i}
          type="button"
          aria-pressed={days[i]}
          disabled={disabled}
          onClick={() => onChange(days.map((on, d) => (d === i ? !on : on)), i)}
          className={cn(
            "h-9 w-11 rounded-[10px] bg-card text-[12.5px] font-semibold text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] transition-colors outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:pointer-events-none",
            days[i] && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1px_rgb(15_122_68/0.35)] hover:bg-primary-tint",
          )}
        >
          {c.weekdays[i]}
        </button>
      ))}
    </div>
  );
}

/** One choice of a few, each with a line of what it means. */
export function ChoiceCards<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; title: string; sub: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-2", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => (on ? undefined : onChange(o.value))}
            className={cn(
              "flex gap-3 rounded-xl px-3.5 py-2.5 text-left shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:pointer-events-none",
              on && "bg-primary-tint/50 shadow-[inset_0_0_0_1.5px_var(--primary)] hover:bg-primary-tint/50",
            )}
          >
            <span className={cn("mt-[3px] size-4 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", on && "shadow-[inset_0_0_0_5px_var(--primary)]")} aria-hidden />
            <span>
              <b className="block text-[13.5px] font-semibold">{o.title}</b>
              <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{o.sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The dark bar that holds an unsaved page's count and its Save. */
export function SaveBar({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div className="sticky bottom-5 z-20 mt-4 flex items-center gap-4 rounded-[14px] bg-foreground py-2.5 pr-2.5 pl-[18px] text-[13.5px] text-white shadow-pop">
      <span className="min-w-0 flex-1 truncate text-white/70">{children}</span>
      <span className="flex shrink-0 items-center gap-1.5">{actions}</span>
    </div>
  );
}
