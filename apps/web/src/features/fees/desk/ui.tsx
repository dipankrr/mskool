"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The Fees desk's small pieces, drawn from docs/design/web/prototype/fees-desk.html:
 * card, card header, status tag, segmented switch, underline tabs, table cells.
 */

export function Card({ children, className }: { children?: ReactNode; className?: string }) {
  return <section className={cn("rounded-[14px] bg-card shadow-card", className)}>{children}</section>;
}

export function CardHead({ title, meta, right, className }: { title: ReactNode; meta?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 px-[18px] pt-4", className)}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {meta ? <span className="text-[12.5px] text-muted-foreground">{meta}</span> : null}
      {right ? <div className="ml-auto flex items-center gap-1.5">{right}</div> : null}
    </div>
  );
}

export type Tone = "pos" | "cau" | "cri" | "neu" | "info";

const TONE: Record<Tone, string> = {
  pos: "bg-primary-tint text-primary-strong",
  cau: "bg-caution-tint text-caution",
  cri: "bg-danger-tint text-danger",
  neu: "bg-neutral-tint text-neutral",
  info: "bg-area-fees-tint text-area-fees",
};

export function Tag({ tone, dot, children, className }: { tone: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[5px] rounded-full px-2 text-xs leading-[22px] font-semibold whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {dot ? <span className="size-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-[9px] bg-[#ECEEF3] p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-semibold text-muted-foreground",
            o.value === value && "bg-card text-foreground shadow-[0_1px_2px_rgb(16_24_40/0.1)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  tabs,
  onChange,
  right,
  className,
}: {
  value: T;
  tabs: readonly { value: T; label: ReactNode; count?: number }[];
  onChange: (value: T) => void;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end gap-0.5 border-b px-3.5 pt-1.5", className)}>
      <div role="tablist" className="flex gap-0.5">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={tab.value === value}
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative h-[34px] px-2.5 text-[13px] font-semibold whitespace-nowrap text-muted-foreground",
              tab.value === value &&
                "text-foreground after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-sm after:bg-foreground",
            )}
          >
            {tab.label}
            {tab.count ? (
              <span className="ml-1.5 rounded-full bg-neutral-tint px-1.5 text-[11.5px] leading-[18px] text-neutral">{tab.count}</span>
            ) : null}
          </button>
        ))}
      </div>
      {right ? <div className="ml-auto flex items-center gap-1.5 pb-1.5">{right}</div> : null}
    </div>
  );
}

/** The mockup's buttons: `btn pri`, `btn sec`, `btn ghost`, `btn sm`, `btn link`. */
const btnBase =
  "inline-flex items-center justify-center gap-[7px] whitespace-nowrap font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25";
export const btn = {
  pri: cn(btnBase, "h-9 rounded-[10px] bg-primary px-3.5 text-[13.5px] text-white shadow-[inset_0_-1px_0_rgb(0_0_0/0.12)] hover:bg-primary-strong [&_svg]:size-4"),
  ink: cn(btnBase, "h-9 rounded-[10px] bg-foreground px-3.5 text-[13.5px] text-white hover:bg-[#1d2939] [&_svg]:size-4"),
  sec: cn(btnBase, "h-9 rounded-[10px] border border-line-strong bg-card px-3.5 text-[13.5px] text-foreground hover:bg-sunk [&_svg]:size-4"),
  ghost: cn(btnBase, "h-9 rounded-[10px] px-3.5 text-[13.5px] text-ink-2 hover:bg-foreground/5 [&_svg]:size-4"),
  secSm: cn(btnBase, "h-[30px] rounded-lg border border-line-strong bg-card px-2.5 text-[12.5px] text-foreground hover:bg-sunk [&_svg]:size-3.5"),
  ghostSm: cn(btnBase, "h-[30px] rounded-lg px-2.5 text-[12.5px] text-ink-2 hover:bg-foreground/5 [&_svg]:size-3.5"),
  iconSm: cn(btnBase, "size-[30px] rounded-lg text-ink-2 hover:bg-foreground/5 [&_svg]:size-4"),
  link: "inline font-semibold text-primary-strong hover:underline",
};

/** Table header and cell classes (the mockup's `th` / `td`). */
export const th = "border-b bg-card px-3.5 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
export const td = "border-b px-3.5 py-2.5 align-middle whitespace-nowrap";

export function Mode({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("rounded-md bg-neutral-tint px-1.5 text-[11.5px] leading-5 font-semibold text-neutral", className)}>{children}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cn("block animate-pulse rounded bg-neutral-tint", className)} aria-hidden />;
}
