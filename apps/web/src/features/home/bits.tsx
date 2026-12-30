"use client";

import Link from "@/components/link";
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react";

import { btn } from "@/features/fees/desk/ui";
import { pickCopy } from "@/lib/i18n";
import { rupeesOf } from "@/features/fees/desk/format";
import { cn } from "@/lib/utils";

import { homeCopy } from "./copy";
import { tip } from "./tip";

export type Hue = "attendance" | "fees" | "exams" | "students" | "classes" | "staff" | "danger" | "neutral";
export const HUE: Record<Hue, string> = {
  attendance: "bg-primary-tint text-primary-strong",
  fees: "bg-area-fees-tint text-area-fees",
  exams: "bg-area-exams-tint text-area-exams",
  students: "bg-area-students-tint text-area-students",
  classes: "bg-area-classes-tint text-area-classes",
  staff: "bg-area-staff-tint text-area-staff",
  danger: "bg-danger-tint text-danger",
  neutral: "bg-neutral-tint text-neutral",
};
export type Icon = ComponentType<{ className?: string }>;

export function AreaIcon({ icon: I, hue, size = 26, className }: { icon: Icon; hue: Hue; size?: number; className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-[7px]", size >= 30 && "rounded-[9px]", HUE[hue], className)} style={{ width: size, height: size }} aria-hidden>
      <I className={size >= 30 ? "size-[17px]" : "size-[15px]"} />
    </span>
  );
}

/** A card's title line. Everything wraps under the title on a narrow card. */
export function Head({ icon, hue, title, meta, right }: { icon?: Icon; hue?: Hue; title: ReactNode; meta?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex min-h-[42px] flex-wrap items-center gap-x-2 gap-y-1.5 px-[18px] pt-4">
      {icon && hue ? <AreaIcon icon={icon} hue={hue} /> : null}
      <h2 className="text-sm font-semibold">{title}</h2>
      {meta ? <span className="text-[12.5px] text-muted-foreground">{meta}</span> : null}
      {right ? <div className="ml-auto flex items-center gap-2.5">{right}</div> : null}
    </div>
  );
}

export function TextLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn(btn.link, "text-[13px] whitespace-nowrap", className)}>
      {children}
    </Link>
  );
}

export function SubLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-[18px] pt-[18px] pb-2 text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
      {children}
      {right ? <div className="ml-auto flex flex-wrap items-center gap-3 font-medium tracking-normal text-muted-foreground normal-case">{right}</div> : null}
    </div>
  );
}

export function Swatch({ color, look = "box" }: { color: string; look?: "box" | "line" | "dot" | "bar" }) {
  const shape = { box: "size-[9px] rounded-[3px]", line: "h-0.5 w-3.5 rounded-sm", dot: "size-[7px] rounded-full", bar: "h-[3px] w-3 rounded-sm" }[look];
  return <i className={cn("inline-block shrink-0", shape)} style={{ background: color }} aria-hidden />;
}

export function Legend({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5", className)}>{children}</div>;
}

export function Blank({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-9 text-center">
      <b className="font-semibold">{title}</b>
      {body ? <p className="text-[13px] text-muted-foreground">{body}</p> : null}
      {action ? <div className="mt-2.5">{action}</div> : null}
    </div>
  );
}

export function Failed({ retry }: { retry: () => void }) {
  return (
    <Blank
      title={homeCopy.failed}
      action={
        <button type="button" className={btn.secSm} onClick={retry}>
          {homeCopy.retry}
        </button>
      }
    />
  );
}

// ── Figures ────────────────────────────────────────────────────────────────

export const pct1 = (n: number) => `${n.toFixed(1)}%`;

const UNIT = pickCopy({ lakh: "L", crore: "Cr", k: "K" }, { lakh: "লাখ", crore: "কোটি", k: "হাজার" });
const trim = (n: number, places: number) => n.toFixed(places).replace(/\.?0+$/, "");

/** ₹3.88 + "L" apart, so the big figure can print the unit small. Under a lakh, the whole rupees. */
export function bigMoney(paise: bigint): { value: string; unit: string } {
  const r = Number(paise / 100n);
  if (Math.abs(r) >= 1e7) return { value: `₹${(r / 1e7).toFixed(2)}`, unit: UNIT.crore };
  if (Math.abs(r) >= 1e5) return { value: `₹${(r / 1e5).toFixed(2)}`, unit: UNIT.lakh };
  return { value: rupeesOf((paise / 100n) * 100n), unit: "" };
}

/** A tile's figure, short enough to keep its change beside it: ₹10.7K, not ₹10,700. */
export function tileMoney(paise: bigint): { value: string; unit: string } {
  const r = Number(paise / 100n);
  return Math.abs(r) >= 1e4 && Math.abs(r) < 1e5 ? { value: `₹${trim(r / 1e3, 1)}`, unit: UNIT.k } : bigMoney(paise);
}

/** ₹3.88L, ₹45K, ₹900. For a chart's labels and side figures. */
export function shortMoney(paise: bigint): string {
  const r = Number(paise / 100n);
  if (Math.abs(r) >= 1e5) {
    const b = bigMoney(paise);
    return `${b.value}${b.unit.length > 2 ? " " : ""}${b.unit}`;
  }
  if (Math.abs(r) >= 1e4) return `₹${trim(r / 1e3, 1)}${UNIT.k.length > 1 ? " " : ""}${UNIT.k}`;
  return rupeesOf((paise / 100n) * 100n);
}
/** A round axis mark: ₹6L, not ₹6.00L. */
export const axisRupees = (r: number) => shortRupees(r).replace(/\.00(?=\D|$)/, "").replace(/(\.\d)0(?=\D|$)/, "$1");

const pen = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
/** How wide a chart's 11px label is, so it can be given room before it is drawn. */
export function textWidth(text: string, weight = 400): number {
  if (!pen) return text.length * 6.5;
  pen.font = `${weight} 11px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

export const shortRupees = (r: number) => shortMoney(BigInt(Math.round(r)) * 100n);

// ── Small charts ───────────────────────────────────────────────────────────

/** The element's own width, so charts draw at real pixels. */
export function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const seen = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, [el]);
  return [useCallback((node: T | null) => setEl(node), []), width];
}

export type Point = { label: string; value: number; text: string; note: string };
const H = 40;

export function SparkLine({ points, color, lo, hi }: { points: readonly Point[]; color: string; lo?: number; hi?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const n = points.length;
  const values = points.map((p) => p.value);
  const low = Math.min(lo ?? Infinity, ...values);
  const high = Math.max(hi ?? -Infinity, ...values);
  const x = (i: number) => (n === 1 ? w / 2 : 5 + (i * (w - 10)) / (n - 1));
  const y = (v: number) => (high === low ? H / 2 : 6 + (H - 12) * (1 - (v - low) / (high - low)));
  const path = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const step = n > 1 ? (w - 10) / (n - 1) : w;
  return (
    <div ref={ref} className="h-10">
      {w > 0 && n > 0 ? (
        <svg width={w} height={H} aria-hidden>
          {n > 1 ? (
            <>
              <path d={`${path} L${x(n - 1)} ${H} L${x(0)} ${H}Z`} fill={color} opacity={0.07} />
              <path d={path} fill="none" stroke="#B8C0CC" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <path d={`M${x(n - 2)} ${y(values[n - 2]!)} L${x(n - 1)} ${y(values[n - 1]!)}`} stroke={color} strokeWidth={2} strokeLinecap="round" />
            </>
          ) : null}
          <circle cx={x(n - 1)} cy={y(values[n - 1]!)} r={4} fill={color} stroke="#fff" strokeWidth={2} />
          {points.map((p, i) => (
            <rect key={p.label} x={x(i) - step / 2} width={step} height={H} fill="transparent" {...tip({ title: p.label, rows: [[p.text, p.note]] })} />
          ))}
        </svg>
      ) : null}
    </div>
  );
}

export function SparkBars({ points, color }: { points: readonly Point[]; color: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const n = points.length;
  const gap = 3;
  const bar = Math.min(24, (w - gap * (n - 1)) / n);
  const max = Math.max(1, ...points.map((p) => p.value));
  return (
    <div ref={ref} className="h-10">
      {w > 0 ? (
        <svg width={w} height={H} aria-hidden>
          {points.map((p, i) => {
            const h = Math.max(2, (Math.max(0, p.value) / max) * (H - 4));
            const x = i * (bar + gap);
            return (
              <g key={p.label} {...tip({ title: p.label, rows: [[p.text, p.note]] })}>
                <rect x={x - 1} width={bar + 2} height={H} fill="transparent" />
                <rect x={x} y={H - h} width={bar} height={h} rx={Math.min(2, h / 2)} fill={i === n - 1 ? color : "#D3DAE4"} />
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}

/** A thin split bar with a readout on each part. */
export function SplitBar({ parts, label }: { parts: readonly { label: string; value: number; text: string; note: string; color: string }[]; label: string }) {
  return (
    <div className="flex h-2 gap-0.5" role="img" aria-label={label}>
      {parts
        .filter((p) => p.value > 0)
        .map((p) => (
          <i key={p.label} className="block h-full min-w-1 rounded-full" style={{ flex: `${p.value} 0 0`, background: p.color }} {...tip({ title: p.label, rows: [[p.text, p.note, p.color]] })} />
        ))}
    </div>
  );
}
