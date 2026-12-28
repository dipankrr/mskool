"use client";

import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import Link from "@/components/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { examsCopy as c } from "./copy";
import { STEPS, stepOf, type StepKey } from "./lib";

export {
  Card,
  CardHead,
  DeskDialog,
  Dot,
  Face,
  Field,
  NoAccess,
  NoSession,
  PageHead,
  RowMenu,
  Seg,
  Skeleton,
  Switch,
  Tag,
  Tick,
  btn,
  inputClass,
  td,
  th,
  type MenuItem,
} from "@/features/academics/desk/ui";
export { Tabs } from "@/features/fees/desk/ui";

export type StatusTone = "neu" | "info" | "cau" | "plum" | "pos" | "dark";

/** A status word in its tone: Draft grey, Exam days blue, Marks amber, Results violet, Published green. */
export function statusTone(status: string): StatusTone {
  switch (status) {
    case "draft":
      return "neu";
    case "scheduled":
    case "ongoing":
      return "info";
    case "marks_entry":
      return "cau";
    case "under_verification":
      return "plum";
    case "locked":
      return "dark";
    default:
      return "pos";
  }
}

const PILL: Record<StatusTone, string> = {
  neu: "bg-neutral-tint text-neutral",
  info: "bg-area-fees-tint text-area-fees",
  plum: "bg-[#F1ECFD] text-[#6941C6]",
  cau: "bg-caution-tint text-caution",
  pos: "bg-primary-tint text-primary-strong",
  dark: "bg-foreground text-white",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const label = c.status[status as keyof typeof c.status] ?? status;
  return (
    <span className={cn("inline-flex items-center gap-[5px] rounded-full px-2 text-xs leading-[22px] font-semibold whitespace-nowrap", PILL[statusTone(status)], className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {label}
    </span>
  );
}

/**
 * The exam's five steps, with the current one lit and a share where it has
 * one. Compact for list rows, full for the exam page.
 */
export function StepTrack({ status, pct, compact }: { status: string; pct?: Partial<Record<StepKey, number>>; compact?: boolean }) {
  const now = stepOf(status);
  const at = STEPS.indexOf(now);
  const allDone = status === "published" || status === "locked";
  if (compact) {
    return (
      <span className="inline-flex items-center gap-1" aria-label={c.steps[now]}>
        {STEPS.map((key, i) => {
          const done = allDone || i < at;
          const current = !allDone && i === at;
          return (
            <i
              key={key}
              title={c.steps[key]}
              className={cn("block h-1.5 w-5 rounded-full bg-[#E4E7EC]", done && "bg-primary", current && "bg-foreground")}
            />
          );
        })}
      </span>
    );
  }
  return (
    <ol className="grid grid-cols-5 gap-2">
      {STEPS.map((key, i) => {
        const done = allDone || i < at;
        const current = !allDone && i === at;
        const share = current ? pct?.[key] : undefined;
        return (
          <li key={key} className="min-w-0">
            <div className="h-1.5 overflow-hidden rounded-full bg-[#E4E7EC]">
              <i
                className={cn("block h-full rounded-full", done ? "bg-primary" : current ? "bg-foreground" : "")}
                style={{ width: done ? "100%" : current ? `${Math.max(8, Math.min(100, share ?? 40))}%` : "0%" }}
              />
            </div>
            <div className={cn("mt-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-faint", (done || current) && "text-foreground")}>
              {done ? <CheckIcon className="size-3.5 text-primary" strokeWidth={3} /> : <span className={cn("size-1.5 rounded-full bg-current", current && "text-foreground")} />}
              <span className="truncate">{c.steps[key]}</span>
              {current && share !== undefined ? <span className="ml-auto tabular-nums text-muted-foreground">{Math.round(share)}%</span> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** A figure with its label, for the summary rows. */
export function Stat({ value, label, tone, sub }: { value: ReactNode; label: ReactNode; tone?: "pos" | "cri" | "cau" | "plum"; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div
        className={cn(
          "font-heading text-[26px] leading-none font-semibold tabular-nums",
          tone === "pos" && "text-primary-strong",
          tone === "cri" && "text-danger",
          tone === "cau" && "text-caution",
          tone === "plum" && "text-[#7A3E9D]",
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 text-[12.5px] font-medium text-muted-foreground">{label}</div>
      {sub ? <div className="mt-0.5 text-xs text-faint">{sub}</div> : null}
    </div>
  );
}

/** A thin share bar. */
export function Meter({ value, of, tone = "pos", className }: { value: number; of: number; tone?: "pos" | "cau" | "info"; className?: string }) {
  const pct = of > 0 ? Math.min(100, (value / of) * 100) : 0;
  return (
    <span className={cn("block h-1.5 overflow-hidden rounded-full bg-neutral-tint", className)}>
      <i className={cn("block h-full rounded-full", tone === "pos" ? "bg-primary" : tone === "cau" ? "bg-caution" : "bg-area-fees")} style={{ width: `${pct}%` }} />
    </span>
  );
}

/** A note band inside a page: amber for "look at this", blue for information, red for a block. */
export function Note({ tone = "cau", title, children, action, className }: { tone?: "cau" | "info" | "cri" | "pos"; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-[12px] px-4 py-3 text-[13.5px]",
        tone === "cau" && "bg-caution-tint text-[#7A4A03] shadow-[inset_0_0_0_1px_#F3D49A]",
        tone === "info" && "bg-area-fees-tint text-[#173E7A] shadow-[inset_0_0_0_1px_#C9DCF8]",
        tone === "cri" && "bg-danger-tint text-[#7A1F14] shadow-[inset_0_0_0_1px_#F7C4BE]",
        tone === "pos" && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1px_#BFE7D3]",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children ? <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

/** Underline tabs that are links, so a tab is a URL people can share. */
export function LinkTabs({ tabs, value, className }: { tabs: readonly { value: string; label: ReactNode; href: string; count?: number | null }[]; value: string; className?: string }) {
  return (
    <div role="tablist" className={cn("flex gap-1 border-b", className)}>
      {tabs.map((tab) => (
        <Link
          key={tab.value}
          href={tab.href}
          role="tab"
          aria-selected={tab.value === value}
          scroll={false}
          className={cn(
            "relative flex h-10 items-center px-3 text-[13.5px] font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground",
            tab.value === value && "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-sm after:bg-foreground",
          )}
        >
          {tab.label}
          {tab.count ? <span className="ml-1.5 rounded-full bg-caution-tint px-1.5 text-[11.5px] leading-[18px] text-caution">{tab.count}</span> : null}
        </Link>
      ))}
    </div>
  );
}

export const selectClass =
  "h-9 rounded-[10px] border border-line-strong bg-card px-3 pr-8 text-[13.5px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15 disabled:opacity-60";

export function Empty({ title, body, action, className }: { title: ReactNode; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-[14px] bg-card px-6 py-12 text-center shadow-card", className)}>
      <div className="font-heading text-lg font-semibold">{title}</div>
      {body ? <p className="mx-auto mt-1.5 max-w-[460px] text-[13.5px] text-muted-foreground">{body}</p> : null}
      {action ? <div className="mt-4 flex justify-center gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * "← Half-yearly" above a page title: the way back to the page this one sits
 * under (the last item with a link). The top bar already names the area.
 */
export function Crumbs({ items }: { items: readonly { label: ReactNode; href?: string }[] }) {
  const parent = [...items].reverse().find((i) => i.href);
  if (!parent?.href) return null;
  return (
    <nav aria-label="Back" className="mt-1">
      <Link href={parent.href} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-3.5" />
        {parent.label}
      </Link>
    </nav>
  );
}
