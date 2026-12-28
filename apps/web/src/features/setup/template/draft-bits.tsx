"use client";

import { ChevronDownIcon, InfoIcon } from "lucide-react";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";

import { btn } from "@/features/fees/desk/ui";
import { cn } from "@/lib/utils";

/** Small pieces the draft's tabs share. */

export const inputCls =
  "h-8 rounded-lg bg-card px-2 text-[13px] font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25";
export const cell = "border-b py-[7px] align-middle pr-2";
export const head = "pb-1.5 pr-2 text-left text-xs font-semibold text-muted-foreground";
export const addBtn =
  "mt-2.5 inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12.5px] font-semibold text-primary-strong hover:bg-primary-tint disabled:opacity-40 [&_svg]:size-[13px]";
export const binBtn = cn(btn.iconSm, "text-muted-foreground hover:bg-danger-tint hover:text-danger");

export function Box({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="rounded-xl px-[18px] py-4 shadow-[inset_0_0_0_1px_var(--border)]">
      <h4 className="text-[13.5px] font-semibold">{title}</h4>
      {note ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </div>
  );
}

export function Info({ calm, children }: { calm?: boolean; children: ReactNode }) {
  return (
    <div className={cn("mt-3.5 flex gap-2.5 rounded-[11px] px-3.5 py-3 text-[13px]", calm ? "bg-sunk text-ink-2" : "bg-caution-tint text-[#7A2E0E]")}>
      <InfoIcon className={cn("mt-px size-[15px] shrink-0", calm ? "text-muted-foreground" : "text-caution")} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** The school has its own already: say where to change it. */
export function Have({ text, href, link }: { text: string; href: string; link: string }) {
  return (
    <Info calm>
      {text}{" "}
      <Link href={href} className={btn.link}>
        {link}
      </Link>
    </Info>
  );
}

export function Pick<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex", className)}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(inputCls, "w-full appearance-none pr-7 hover:bg-sunk")}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
    </span>
  );
}

/** Keeps what's typed until it's left, so a half-typed name never clashes. */
export function KeptName({
  name,
  label,
  maxLength = 100,
  autoFocus,
  onRename,
}: {
  name: string;
  label: string;
  maxLength?: number;
  autoFocus?: boolean;
  onRename: (name: string) => void;
}) {
  const [value, setValue] = useState(name);
  const [left, setLeft] = useState(false);
  // Refused (the name is taken): once it's left, the box shows the name it still has.
  if (left) {
    setLeft(false);
    if (value !== name) setValue(name);
  }
  return (
    <input
      aria-label={label}
      value={value}
      maxLength={maxLength}
      autoFocus={autoFocus}
      onFocus={(e) => autoFocus && e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        onRename(value);
        setLeft(true);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={cn(inputCls, "w-full min-w-28 font-semibold")}
    />
  );
}

/** A number, or empty. Keeps what's being typed ("33."), and takes only what fits. */
export function NumberBox({
  label,
  value,
  max,
  whole,
  placeholder,
  onChange,
  className,
}: {
  label: string;
  value: number | null;
  max: number;
  whole?: boolean;
  placeholder?: string;
  onChange: (n: number | null) => void;
  className?: string;
}) {
  const show = (n: number | null) => (n === null ? "" : String(n));
  const [text, setText] = useState(show(value));
  const [seen, setSeen] = useState(value);
  // Changed from outside: show that, unless it's what is being typed.
  if (seen !== value) {
    setSeen(value);
    if ((Number(text) || 0) !== (value ?? 0)) setText(show(value));
  }
  return (
    <input
      inputMode={whole ? "numeric" : "decimal"}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        if (!(whole ? /^\d*$/ : /^\d*(\.\d{0,2})?$/).test(raw) || Number(raw) > max) return;
        setText(raw);
        onChange(raw === "" || raw === "." ? null : Number(raw));
      }}
      onBlur={() => setText(show(value))}
      className={cn(inputCls, "text-right tabular-nums placeholder:font-normal placeholder:text-faint", className)}
    />
  );
}
