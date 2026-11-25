"use client";

import { ChevronDownIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** Small form pieces for the editor's panels: one label, one control, one line. */

export function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex items-center justify-between gap-3 text-sm", className)}>
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="flex min-w-0 items-center justify-end gap-1">{children}</span>
    </label>
  );
}

export function NumberField({ label, value, onChange, step = 0.5, min = 0, max, suffix }: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  return (
    <Row label={label}>
      <Input
        type="number"
        className="h-8 w-20 text-right"
        value={Number.isFinite(value) ? value : 0}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(max !== undefined ? Math.min(max, Math.max(min, n)) : Math.max(min, n));
        }}
      />
      {suffix ? <span className="text-muted-foreground w-6 text-xs">{suffix}</span> : null}
    </Row>
  );
}

export function TextField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <Label className="text-muted-foreground font-normal">{label}</Label>
      <Input className="h-8" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <Row label={label}>
      <select
        className="border-input bg-background h-8 max-w-44 rounded-md border px-2 text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label}>
      <Switch checked={value} onCheckedChange={(v) => onChange(Boolean(v))} />
    </Row>
  );
}

export function ColorField({ label, value, onChange, allowNone }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void; allowNone?: boolean }) {
  return (
    <Row label={label}>
      {allowNone && value ? (
        <button type="button" className="text-muted-foreground text-xs underline" onClick={() => onChange(null)}>
          None
        </button>
      ) : null}
      <input
        type="color"
        aria-label={label}
        className="border-input h-8 w-10 cursor-pointer rounded border bg-transparent p-0.5"
        value={value ?? "#ffffff"}
        onChange={(e) => onChange(e.target.value)}
      />
    </Row>
  );
}

/** A titled group that folds; `folded` starts it closed. */
export function Section({ title, children, folded = false }: { title: string; children: ReactNode; folded?: boolean }) {
  const [open, setOpen] = useState(!folded);
  return (
    <div className="flex flex-col gap-2 border-b pb-3 last:border-b-0">
      <button type="button" className="flex items-center justify-between text-left" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <h3 className="text-xs font-semibold tracking-wide uppercase">{title}</h3>
        <ChevronDownIcon className={cn("text-muted-foreground size-4 transition-transform", open ? "" : "-rotate-90")} />
      </button>
      {open ? children : null}
    </div>
  );
}
