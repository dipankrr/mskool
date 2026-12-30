"use client";

import { ChartLineIcon, ClockIcon, TableIcon, UserPlusIcon, WalletIcon } from "lucide-react";
import Link from "@/components/link";
import { useRef, useState } from "react";

import { dayShort } from "@/features/attendance/desk/shared";
import { modeLabel, monthLong, monthShort, paise, rupees, rupeesOf } from "@/features/fees/desk/format";
import { Card, Seg, Skeleton } from "@/features/fees/desk/ui";
import { cn } from "@/lib/utils";

import { Failed, Head, Legend, SplitBar, Swatch, TextLink, axisRupees, bigMoney, shortMoney, shortRupees, textWidth, useWidth } from "./bits";
import { homeCopy } from "./copy";
import { useBase, useFees } from "./data";
import { axis, daysIn } from "./logic";
import { hideTip, showTip, type TipRow } from "./tip";

const t = homeCopy.fees;
const BLUE = "var(--area-fees)";
const GREY = "#A7B0BE";
const MODE: Record<string, string> = { upi: "#1D63C7", cash: "#14A38B", neft_rtgs: "#7C5CE0", cheque: "#C9701A", card: "#4F46E5", dd: "#98A2B3", online_portal: "#0E7490" };

type Month = NonNullable<ReturnType<typeof useFees>["month"]>;
const rupeesFrom = (n: number) => rupeesOf(BigInt(Math.round(n * 100)));

/** This month's running total against last month's, day by day. */
function Pace({ m }: { m: Month }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const box = useRef<SVGSVGElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const days = daysIn(m.key);
  const now = m.now;
  const { before } = m;
  const billed = Number(m.billed / 100n);
  const H = 196;
  const { top, ticks } = axis(Math.max(billed, now.at(-1) ?? 0, before.at(-1) ?? 0));
  const billedLabel = t.billed(shortMoney(m.billed));
  const beforeLabel = before.length ? `${monthShort(m.previous!)} ${shortRupees(before.at(-1)!)}` : "";
  const pad = {
    l: Math.max(...ticks.map((v) => textWidth(axisRupees(v)))) + 14,
    r: Math.max(20, textWidth(billedLabel, 500), textWidth(beforeLabel, 500)) + 12,
    t: 20,
    b: 24,
  };
  const iw = Math.max(1, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const x = (day: number) => pad.l + ((day - 1) / (days - 1)) * iw;
  const y = (v: number) => pad.t + ih * (1 - Math.max(0, v) / top);
  const line = (list: readonly number[]) => list.slice(0, days).map((v, i) => `${i ? "L" : "M"}${x(i + 1).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const prev = m.previous ? monthLong(m.previous) : null;
  const month = monthLong(m.key);
  const dateOf = (key: string, day: number) => dayShort(`${key}-${String(day).padStart(2, "0")}`);
  const dueDay = m.due ? Number(m.due.slice(8)) : null;

  const go = (wanted: number) => {
    const day = Math.max(1, Math.min(days, wanted));
    setAt(day);
    const mine = now[day - 1];
    const theirs = before.length ? before[Math.min(day, before.length) - 1]! : null;
    const rows: TipRow[] = [];
    if (mine !== undefined) rows.push([rupeesFrom(mine), t.thatDay(month, rupeesFrom(mine - (now[day - 2] ?? 0))), BLUE]);
    if (theirs !== null && prev) rows.push([rupeesFrom(theirs), prev, GREY]);
    const r = box.current!.getBoundingClientRect();
    const gap = mine !== undefined && theirs !== null ? mine - theirs : null;
    showTip(
      { title: mine === undefined ? t.notYet(dateOf(m.key, day)) : t.by(dateOf(m.key, day)), rows, note: gap !== null && prev && gap !== 0 ? (gap > 0 ? t.ahead(prev, rupeesFrom(gap)) : t.behind(prev, rupeesFrom(-gap))) : undefined },
      r.left + x(day),
      r.top + Math.min(y(mine ?? 0), y(theirs ?? 0)),
    );
  };
  const leave = () => {
    setAt(null);
    hideTip();
  };
  const last = now.at(-1) ?? 0;
  // The two end labels sit apart even when the lines end close together.
  const endPrev = before.length ? y(before[Math.min(days, before.length) - 1]!) : 0;
  const billedY = y(billed);
  const prevLabel = billed > 0 && Math.abs(endPrev - billedY) < 14 ? billedY + 16 : endPrev + 4;

  return (
    <div ref={ref} className="mx-2 mt-1.5 h-[196px]">
      {width > 0 ? (
        <svg
          ref={box}
          width={width}
          height={H}
          role="img"
          aria-label={t.chartLabel(month, rupeesOf(m.collected))}
          data-own-tip
          tabIndex={0}
          className="block touch-pan-y rounded outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 [&_text]:text-[11px]"
          onPointerMove={(e) => go(Math.round(((e.clientX - box.current!.getBoundingClientRect().left - pad.l) / iw) * (days - 1)) + 1)}
          onPointerLeave={leave}
          onBlur={leave}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) go(now.length || 1); }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            go((at ?? now.length) + (e.key === "ArrowRight" ? 1 : -1));
          }}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={x(days)} y1={y(v)} y2={y(v)} stroke={v ? "#EDEFF3" : "#D9DDE4"} />
              <text x={pad.l - 8} y={y(v) + 3.5} textAnchor="end" fill="#667085">{v ? axisRupees(v) : "0"}</text>
            </g>
          ))}
          {[1, 10, 20, days].map((d) => <text key={d} x={x(d)} y={H - 6} textAnchor="middle" fill="#667085">{dateOf(m.key, d)}</text>)}
          {dueDay ? (
            <>
              <line x1={x(dueDay)} x2={x(dueDay)} y1={pad.t - 6} y2={pad.t + ih} stroke="#D9DDE4" />
              <text x={x(dueDay) + 5} y={pad.t - 6} fill="var(--muted-foreground)">{t.dueDate}</text>
            </>
          ) : null}
          {billed > 0 ? (
            <>
              <line x1={pad.l} x2={x(days)} y1={billedY} y2={billedY} stroke="#98A2B3" strokeDasharray="4 3" />
              <text x={x(days) + 6} y={billedY + 4} fill="var(--muted-foreground)" fontWeight={500}>{billedLabel}</text>
            </>
          ) : null}
          {before.length ? (
            <>
              <path d={line(before)} fill="none" stroke={GREY} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <text x={x(Math.min(days, before.length)) + 6} y={prevLabel} fill="var(--muted-foreground)" fontWeight={500}>{beforeLabel}</text>
            </>
          ) : null}
          {now.length > 1 ? <path d={`${line(now)} L${x(now.length)} ${y(0)} L${x(1)} ${y(0)}Z`} fill={BLUE} fillOpacity={0.1} /> : null}
          <path d={line(now)} fill="none" stroke={BLUE} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(now.length)} cy={y(last)} r={4.5} fill={BLUE} stroke="#fff" strokeWidth={2} />
          {at !== null ? (
            <g pointerEvents="none">
              <line x1={x(at)} x2={x(at)} y1={pad.t} y2={pad.t + ih} stroke="#667085" />
              {before.length ? <circle cx={x(at)} cy={y(before[Math.min(at, before.length) - 1]!)} r={4} fill={GREY} stroke="#fff" strokeWidth={2} /> : null}
              {now[at - 1] !== undefined ? <circle cx={x(at)} cy={y(now[at - 1]!)} r={4} fill={BLUE} stroke="#fff" strokeWidth={2} /> : null}
            </g>
          ) : null}
        </svg>
      ) : null}
    </div>
  );
}

function PaceTable({ m }: { m: Month }) {
  const cell = "border-b px-2 py-[5px] text-right tabular-nums first:text-left";
  return (
    <div className="mx-[18px] mt-2 h-[190px] overflow-auto text-[12.5px]" tabIndex={0}>
      <table className="w-full border-separate border-spacing-0">
        <thead className="sticky top-0 bg-card [&_th]:font-semibold [&_th]:text-muted-foreground">
          <tr>
            <th className={cell}>{t.day}</th>
            <th className={cell}>{monthLong(m.key)}</th>
            {m.previous ? <th className={cell}>{monthLong(m.previous)}</th> : null}
            {m.previous ? <th className={cell}>{t.difference}</th> : null}
          </tr>
        </thead>
        <tbody>
          {m.now.map((v, i) => {
            const b = m.before.length ? m.before[Math.min(i, m.before.length - 1)]! : 0;
            return (
              <tr key={i}>
                <td className={cell}>{i + 1}</td>
                <td className={cell}>{rupeesFrom(v)}</td>
                {m.previous ? <td className={cell}>{rupeesFrom(b)}</td> : null}
                {m.previous ? <td className={cn(cell, v >= b ? "text-primary-strong" : "text-danger")}>{`${v >= b ? "+" : "−"}${rupeesFrom(Math.abs(v - b))}`}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function FeesCard() {
  const f = useFees();
  const { has } = useBase();
  const [view, setView] = useState<"chart" | "table">("chart");
  if (!f.enabled || f.none) return null;
  const m = f.month;
  const head = (
    <Head
      icon={WalletIcon}
      hue="fees"
      title={m ? t.title(monthLong(m.key)) : t.collected}
      right={
        <>
          <Seg
            label={t.showAs}
            value={view}
            onChange={setView}
            options={[
              { value: "chart", label: <><ChartLineIcon className="size-3.5" aria-hidden /><span className="sr-only">{t.chart}</span></> },
              { value: "table", label: <><TableIcon className="size-3.5" aria-hidden /><span className="sr-only">{t.table}</span></> },
            ]}
          />
          <TextLink href="/fees">{t.open}</TextLink>
        </>
      }
    />
  );
  if (f.failed) return <Card className="h-full">{head}<Failed retry={f.retry} /></Card>;
  if (!m || !f.overview || !f.desk) {
    return (
      <Card className="h-full">
        {head}
        <div className="flex flex-col gap-4 p-[18px]">
          <Skeleton className="h-11 w-40" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </Card>
    );
  }
  const o = f.overview;
  const big = bigMoney(m.collected);
  const share = m.billed > 0n ? Number((m.collected * 100n) / m.billed) : null;
  const words = share === null ? null : t.collectedOf(share === 0 && m.collected > 0n ? "<1%" : `${share}%`, shortMoney(m.billed));
  const modes = f.desk.today.byMode.filter((x) => paise(x.amount) > 0n);
  const today = modes.reduce((n, x) => n + paise(x.amount), 0n);
  const stat = "block px-[18px] py-3 transition-colors hover:bg-sunk";
  return (
    <Card className="flex h-full flex-col">
      {head}
      <div className="flex flex-wrap items-end gap-4 px-[18px] pt-3">
        <div className="font-heading text-5xl leading-[0.95] font-medium tracking-[-0.02em]">
          {big.value}
          <small className="ml-0.5 text-[22px] tracking-normal text-muted-foreground">{big.unit}</small>
        </div>
        <div className="pb-1 text-[13px] text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
          {words ? words.map((w, i) => (i % 2 ? <b key={i}>{w}</b> : w)) : t.collected}
          {m.previous && m.sameDay !== null ? <><br />{t.hadBy(monthLong(m.previous), shortMoney(m.sameDay), dayShort(`${m.previous}-${String(Math.min(m.day, daysIn(m.previous))).padStart(2, "0")}`))}</> : null}
        </div>
      </div>
      {view === "chart" ? <Pace m={m} /> : <PaceTable m={m} />}
      <Legend className="px-[18px] pt-1.5">
        <span><Swatch color={BLUE} look="line" />{t.soFar(monthLong(m.key))}</span>
        {m.previous ? <span><Swatch color={GREY} look="line" />{t.sameDays(monthLong(m.previous))}</span> : null}
      </Legend>
      <div className="mx-[18px] mt-3.5 border-t pt-3.5">
        <div className="flex flex-wrap items-baseline gap-2 text-[13px] text-muted-foreground">
          {t.today}
          <b className="font-heading text-xl font-medium text-foreground">{rupeesOf(today)}</b>
          {o.receiptsToday ? t.receipts(o.receiptsToday) : t.noneToday}
          <TextLink href="/fees/ledger" className="ml-auto">{t.dayBook}</TextLink>
        </div>
        {modes.length ? (
          <>
            <div className="mt-2.5">
              <SplitBar label={modes.map((x) => `${modeLabel(x.mode)} ${rupees(x.amount)}`).join(", ")} parts={modes.map((x) => ({ label: modeLabel(x.mode), value: Number(x.amount), text: rupees(x.amount), note: `${Number((paise(x.amount) * 100n) / today)}%`, color: MODE[x.mode] ?? "#98A2B3" }))} />
            </div>
            <Legend className="pt-2">
              {modes.map((x) => <span key={x.mode}><Swatch color={MODE[x.mode] ?? "#98A2B3"} />{modeLabel(x.mode)} <b className="tabular-nums">{rupees(x.amount)}</b></span>)}
            </Legend>
          </>
        ) : null}
      </div>
      <div className="mt-auto pt-3.5">
        <div className="grid grid-cols-2 border-t">
          <Link href={has("fee_payment:read") ? "/fees/receipts?status=pending" : "/fees"} className={cn(stat, "rounded-bl-[14px]")}>
            <span className="flex items-center gap-[5px] text-[12.5px] text-muted-foreground"><ClockIcon className="size-[13px] text-caution" aria-hidden />{t.waiting}</span>
            <span className="mt-0.5 block font-heading text-[19px] font-medium tabular-nums">{rupees(o.pending.amount)}</span>
            <span className="block text-xs text-muted-foreground">{o.pending.count ? t.waitingSub(o.pending.count, f.desk.pendingOldest ? dayShort(f.desk.pendingOldest.slice(0, 10)) : null) : t.waitingNone}</span>
          </Link>
          <Link href={has("fee_structure:read") ? "/fees/check" : "/fees"} className={cn(stat, "rounded-br-[14px] border-l")}>
            <span className="flex items-center gap-[5px] text-[12.5px] text-muted-foreground"><UserPlusIcon className="size-[13px] text-area-staff" aria-hidden />{t.notBilled}</span>
            <span className="mt-0.5 block font-heading text-[19px] font-medium">{t.notBilledN(o.studentsNotBilled)}</span>
            <span className="block text-xs text-muted-foreground">{o.studentsNotBilled ? t.notBilledSub : t.notBilledNone}</span>
          </Link>
        </div>
      </div>
    </Card>
  );
}
