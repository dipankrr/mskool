import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { lineMoney, rupees, rupeesOf, type SlipLike } from "./data";
import { signed, sum } from "./logic";

export type SlipDetail = NonNullable<SlipLike["detail"]>;
type Line = SlipDetail["earnings"][number];

export const grossOf = (detail: SlipDetail) => sum(detail.earnings.map((l) => l.amount));
export const takenOf = (detail: SlipDetail) => sum(detail.deductions.map((l) => l.amount));

function Row({ label, note, value, tone, after }: { label: string; note?: string | null; value: string; tone?: "cut" | "total" | "net"; after?: ReactNode }) {
  const total = tone === "total" || tone === "net";
  return (
    <div className={cn("flex items-baseline justify-between gap-4 border-b py-2", total && "border-b-0 border-t border-t-line-strong", tone === "net" && "text-[16px]")}>
      <span className="min-w-0">
        <span className={cn(total && "font-semibold")}>{label}</span>
        {after}
        {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
      </span>
      <b className={cn("shrink-0 font-semibold tabular-nums", tone === "cut" && "text-danger")}>{value}</b>
    </div>
  );
}

/**
 * Every line of a full month's slip, from the salary down to what is paid.
 * `after` puts a small button beside a line that can still be changed.
 */
export function SlipLines({ slip, net, after }: { slip: SlipLike & { detail: SlipDetail }; net: string; after?: (line: Line, side: "earn" | "cut") => ReactNode }) {
  const { earnings, deductions } = slip.detail;
  return (
    <div className="text-[13.5px]">
      {earnings.map((l, i) => (
        <Row key={`e${i}`} label={l.label} note={l.note} value={lineMoney(l.amount)} tone={signed(l.amount) < 0n ? "cut" : undefined} after={after?.(l, "earn")} />
      ))}
      <Row label={c.slip.earned} value={rupeesOf(grossOf(slip.detail))} tone="total" />
      {deductions.map((l, i) => (
        <Row key={`d${i}`} label={l.label} note={l.note} value={rupeesOf(-signed(l.amount))} after={after?.(l, "cut")} />
      ))}
      <Row label={net} value={rupees(slip.net)} tone="net" />
    </div>
  );
}

const LOOK: Record<string, string> = {
  P: "bg-primary-tint text-primary-strong",
  D: "bg-primary-tint text-primary-strong",
  T: "bg-caution-tint text-caution",
  X: "bg-area-classes-tint text-area-classes",
  A: "bg-danger-tint text-danger",
  V: "bg-area-classes-tint text-area-classes",
  v: "bg-danger-tint text-danger",
  H: "bg-area-classes-tint text-area-classes",
  h: "bg-danger-tint text-danger",
  U: "bg-card text-caution shadow-[inset_0_0_0_1.5px_var(--caution)]",
};

/** The month's days in one line of small squares, so an absent day can be seen at a glance. */
export function DayStrip({ strip }: { strip: string }) {
  return (
    <div className="flex flex-wrap gap-[3px]" role="img" aria-label={stripSays(strip)}>
      {[...strip].map((code, i) => (
        <i key={i} title={`${i + 1}: ${c.run.strip[code] ?? ""}`} className={cn("grid h-[22px] w-[22px] place-items-center rounded-[5px] text-[10.5px] font-semibold not-italic tabular-nums", LOOK[code] ?? "bg-sunk text-faint")}>
          {i + 1}
        </i>
      ))}
    </div>
  );
}

function stripSays(strip: string): string {
  const days = new Map<string, number[]>();
  [...strip].forEach((code, i) => {
    if (!"PO-FN".includes(code)) days.set(code, [...(days.get(code) ?? []), i + 1]);
  });
  return [...days].map(([code, list]) => `${c.run.strip[code]}: ${list.join(", ")}`).join(". ");
}

/** "19 days worked, 1 day of paid leave, 2 days unpaid, late twice." */
export function daysLine(detail: SlipDetail): string | null {
  const p = c.run.panel;
  if (detail.worked === null) return detail.unpaid ? p.unpaid(detail.unpaid) : null;
  return [p.worked(detail.worked), detail.paidLeave ? p.paidLeave(detail.paidLeave) : null, detail.unpaid ? p.unpaid(detail.unpaid) : null, detail.late ? p.late(detail.late) : null].filter(Boolean).join(", ");
}
