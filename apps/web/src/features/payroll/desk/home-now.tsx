"use client";

import { CheckIcon } from "lucide-react";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";

import { monthShort } from "@/features/fees/desk/format";
import { formatMoneyPlain, fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, monthLongYear, paise, rupees, rupeesOf, usePayrollScope, type PayrollHome } from "./data";
import { homeCopy } from "./home-copy";
import { chartMonths, homeMonths, leadMonth, shortAmount, type MonthBar, type Soon } from "./home-logic";
import { sum } from "./logic";
import type { ReadyInfo } from "./ready";
import { Card, PaidRing, Skeleton, Tag, btn } from "./ui";

const t = homeCopy.now;

/** The coming month, for a school with no open draft: what it will come to at today's salaries. */
export function useSoon(info: ReadyInfo, enabled: boolean): Soon | null {
  const { scope } = usePayrollScope();
  const month = trpc.payroll.month.useQuery({ ...scope, month: info.nextMonth.month }, { enabled });
  if (!enabled) return null;
  const ready = (month.data?.waiting ?? []).filter((w) => w.reason === "ready");
  const draft = month.data?.draft;
  return {
    month: info.nextMonth.month,
    dueOn: info.nextMonth.dueOn,
    net: draft ? paise(draft.net) : month.data ? sum(ready.map((w) => w.net ?? "0")) : null,
    ready: draft?.ready ?? ready.length,
    rest: draft ? draft.toFix : (month.data?.waiting.length ?? 0) - ready.length,
  };
}

/** One month in full on the left, every month of the year on the right, and what is owed under both. */
export function NowCard({ data, info, soon }: { data: PayrollHome; info: ReadyInfo; soon: Soon | null }) {
  const [picked, setPicked] = useState<string | null>(null);
  const { bars, now } = homeMonths(data, soon);
  const all = [...bars, ...now];
  const bar = all.find((b) => b.month === picked) ?? all.find((b) => b.month === leadMonth(data, soon));
  if (!bar) return null;
  const other = now.find((b) => b.month !== bar.month);
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="grid xl:grid-cols-[minmax(330px,390px)_minmax(0,1fr)]">
        <div className="flex flex-col border-b px-6 py-[22px] xl:min-h-[290px] xl:border-r xl:border-b-0" aria-live="polite">
          {bar.kind === "final" ? <FinalPane bar={bar} /> : bar.kind === "draft" ? <DraftPane bar={bar} draft={data.draft!} /> : <SoonPane bar={bar} soon={soon!} full={info.settings.way === "full"} />}
        </div>
        <Chart year={data.year} bars={bars} on={bar.month} onPick={setPicked} />
      </div>
      <Facts data={data} bar={bar}>
        {other ? (
          <span>
            {otherSays(other, data, soon, info)}{" "}
            <button type="button" className={btn.link} aria-label={`${t.show}: ${monthLongYear(other.month)}`} onClick={() => setPicked(other.month)}>
              {t.show}
            </button>
          </span>
        ) : null}
      </Facts>
    </Card>
  );
}

// ── The picked month ───────────────────────────────────────────────────────

const bigClass = "font-heading text-[34px] leading-[1.1] font-medium tracking-[-0.02em] tabular-nums";
const wide = "mt-auto h-11 w-full";

function PaneHead({ month, tag }: { month: string; tag: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-sm font-semibold">{t.salaries(monthLongYear(month))}</h2>
      {tag}
    </div>
  );
}

function FinalPane({ bar }: { bar: MonthBar }) {
  const { can } = usePayrollScope();
  const net = bar.net ?? 0n;
  const left = net - bar.paid;
  const done = left <= 0n;
  const people = bar.people - bar.paidPeople;
  const href = `/payroll/month?month=${bar.month}`;
  return (
    <>
      <PaneHead month={bar.month} tag={<Tag tone={done ? "pos" : "info"}>{done ? c.home.allPaid : bar.full ? c.home.finalised : c.home.due}</Tag>} />
      <div className="my-5 flex items-center gap-5">
        {net > 0n ? <PaidRing paid={bar.paid} net={net} size={116} /> : null}
        <div className="min-w-0">
          <div className={bigClass}>{rupeesOf(done ? net : left)}</div>
          <p className="mt-1 text-[13.5px] text-muted-foreground">{done ? t.paidTo(bar.people) : t.left}</p>
          {done ? null : (
            <p className="mt-2 text-[13px]">
              {t.peopleLeft(people, bar.people)}
              <span className="block text-muted-foreground">{c.home.paidBar(rupeesOf(bar.paid), rupeesOf(net))}</span>
            </p>
          )}
          {bar.held ? <p className="mt-1 text-[13px] text-muted-foreground">{t.held(bar.held)}</p> : null}
        </div>
      </div>
      <Link href={href} className={cn(done || !can.pay ? btn.sec : btn.pri, wide)}>
        {done ? c.home.see : can.pay ? t.pay(people) : c.home.openMonth(monthLong(bar.month))}
      </Link>
    </>
  );
}

function Check({ ok, count, children }: { ok?: boolean; count?: number; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5 py-[5px]">
      <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold tabular-nums", ok ? "bg-primary-tint text-primary-strong" : count ? "bg-caution-tint text-caution" : "bg-neutral-tint")} aria-hidden>
        {ok ? <CheckIcon className="size-3" strokeWidth={3} /> : count && count < 100 ? count : null}
      </span>
      {children}
    </li>
  );
}

function DraftPane({ bar, draft }: { bar: MonthBar; draft: NonNullable<PayrollHome["draft"]> }) {
  return (
    <>
      <PaneHead month={bar.month} tag={<Tag tone="cau">{c.home.draft}</Tag>} />
      <div className={cn(bigClass, "mt-4 text-[38px]")}>{rupees(draft.net)}</div>
      <p className="mt-1 text-[13.5px] text-muted-foreground">{t.soFar}</p>
      <ul className="mt-3 mb-5 text-[13.5px]">
        <Check ok={draft.ready > 0}>{t.ready(draft.ready)}</Check>
        {draft.toFix ? <Check count={draft.toFix}>{c.home.fixFirst(draft.toFix)}</Check> : null}
        {bar.held ? <Check>{t.held(bar.held)}</Check> : null}
        {!draft.open ? <Check>{c.home.finaliseFrom(longDate(draft.opensOn))}</Check> : draft.toFix ? null : <Check ok>{c.home.readyToFinalise}</Check>}
      </ul>
      <Link href={`/payroll/month?month=${bar.month}`} className={cn(btn.pri, wide)}>
        {c.home.openMonth(monthLong(bar.month))}
      </Link>
    </>
  );
}

/** A month that is still to come. It is added by itself, or becomes a draft once it begins. */
function SoonPane({ bar, soon, full }: { bar: MonthBar; soon: Soon; full: boolean }) {
  return (
    <>
      <PaneHead month={bar.month} tag={full ? null : <Tag tone="neu">{c.home.soon(longDate(soon.dueOn))}</Tag>} />
      {bar.net === null ? <Skeleton className="mt-4 h-10 w-40" /> : <div className={cn(bigClass, "mt-4 text-[38px]")}>{rupeesOf(bar.net)}</div>}
      <p className="mt-1 text-[13.5px] text-muted-foreground">{bar.net === null ? " " : t.expected(soon.ready)}</p>
      <p className="mt-4 mb-5 text-[13px] text-muted-foreground">
        {full ? c.home.finaliseFrom(longDate(soon.dueOn)) : soon.rest > 0 ? <span className="font-semibold text-caution">{c.home.waiting(soon.rest)}</span> : c.home.soonNote}
      </p>
      <Link href={`/payroll/month?month=${bar.month}`} className={cn(btn.sec, wide)}>
        {c.home.seeSoon}
      </Link>
    </>
  );
}

/** The month that isn't on the left, in one line, so nothing about it waits behind a click. */
function otherSays(bar: MonthBar, data: PayrollHome, soon: Soon | null, info: ReadyInfo): string {
  const month = monthLong(bar.month);
  if (bar.kind === "final") return bar.net !== null && bar.net > bar.paid ? t.others.left(month, rupeesOf(bar.net - bar.paid)) : t.others.done(month);
  if (bar.kind === "draft") {
    const draft = data.draft!;
    return !draft.open ? t.others.from(month, longDate(draft.opensOn)) : draft.toFix ? t.others.fix(month, draft.toFix) : t.others.ready(month);
  }
  return t.others[info.settings.way === "full" ? "soonFull" : "soon"](month, bar.net === null ? "…" : rupeesOf(bar.net), longDate(soon!.dueOn));
}

// ── The year in bars ───────────────────────────────────────────────────────

const TALL = 138;
const [PAID, LEFT] = ["#5DA577", "#E2A54C"];
const dashed = "rounded-[7px] border-[1.5px] border-dashed border-[#AEB7C4]";

function Chart({ year, bars, on, onPick }: { year: number; bars: readonly MonthBar[]; on: string; onPick: (month: string) => void }) {
  const at = new Map(bars.map((b) => [b.month, b]));
  const max = bars.reduce((n, b) => (b.net !== null && b.net > n ? b.net : n), 0n);
  const kinds = new Set(bars.map((b) => b.kind));
  return (
    <div className="flex min-w-0 flex-col px-6 pt-[22px] pb-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
        <h2 className="mr-auto font-heading text-[17px] font-semibold text-foreground">{homeCopy.chart.title(c.year.name(year))}</h2>
        {kinds.has("final") ? <Key style={{ background: PAID }}>{homeCopy.chart.paid}</Key> : null}
        {bars.some((b) => b.kind === "final" && b.net !== null && b.net > b.paid) ? <Key style={{ background: LEFT }}>{homeCopy.chart.left}</Key> : null}
        {kinds.has("draft") ? <Key className={cn(dashed, "rounded-[3px]")}>{homeCopy.chart.draft}</Key> : null}
        {kinds.has("soon") ? <Key className={cn(dashed, "rounded-[3px]")}>{homeCopy.chart.soon}</Key> : null}
      </div>
      <div className="mt-auto overflow-x-auto pt-4">
        <div className="flex items-end gap-1.5" role="group" aria-label={homeCopy.chart.title(c.year.name(year))}>
          {chartMonths(bars.map((b) => b.month), year).map((month) => {
            const bar = at.get(month);
            return bar ? <Bar key={month} bar={bar} max={max} on={month === on} onPick={() => onPick(month)} /> : <Empty key={month} month={month} />;
          })}
        </div>
      </div>
    </div>
  );
}

function Key({ children, ...box }: { children: ReactNode; style?: React.CSSProperties; className?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i {...box} className={cn("size-2.5 rounded-[3px]", box.className)} aria-hidden />
      {children}
    </span>
  );
}

const slot = "flex min-w-[50px] flex-1 flex-col items-center px-1 pt-1.5 pb-1.5 text-xs whitespace-nowrap";

/** A month with nothing in it: only its place in the year. */
function Empty({ month }: { month: string }) {
  return (
    <span className={cn(slot, "text-faint")} aria-hidden>
      <i className="h-[3px] w-full max-w-10 rounded-full bg-neutral-tint" />
      <span className="mt-2">{monthShort(month)}</span>
    </span>
  );
}

function brief(amount: bigint): string {
  const short = shortAmount(amount);
  return short ? homeCopy.short[short.unit](short.value) : formatMoneyPlain(fromPaise(amount)).replace(/\.00$/, "");
}

function Bar({ bar, max, on, onPick }: { bar: MonthBar; max: bigint; on: boolean; onPick: () => void }) {
  const net = bar.net ?? 0n;
  const left = net > bar.paid ? net - bar.paid : 0n;
  // Any amount at all is a sliver you can see.
  const tall = (n: bigint) => (n > 0n && max > 0n ? Math.max(4, Number((n * BigInt(TALL)) / max)) : 0);
  const [month, total] = [monthLongYear(bar.month), bar.net === null ? "…" : rupeesOf(net)];
  const says = homeCopy.chart;
  const label =
    bar.kind === "draft" ? says.barDraft(month, total) : bar.kind === "soon" ? says.barSoon(month, total) : left > 0n ? says.barPart(month, total, rupeesOf(bar.paid), rupeesOf(left)) : says.barPaid(month, total);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onPick}
      className={cn(slot, "rounded-xl text-muted-foreground outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25 focus-visible:ring-inset", on && "bg-neutral-tint font-semibold text-foreground hover:bg-neutral-tint")}
    >
      <span className="mb-1.5 font-semibold text-ink-2 tabular-nums">{bar.net === null ? "…" : brief(net)}</span>
      {bar.kind !== "final" ? (
        <i className={cn(dashed, "w-full max-w-10")} style={{ height: Math.max(8, tall(net)) }} />
      ) : net === 0n ? (
        <i className="h-[3px] w-full max-w-10 rounded-full bg-line-strong" />
      ) : (
        <span className="flex w-full max-w-10 flex-col gap-0.5 overflow-hidden rounded-[7px]">
          {left > 0n ? <i style={{ height: tall(left), background: LEFT }} /> : null}
          {bar.paid > 0n ? <i style={{ height: tall(bar.paid), background: PAID }} /> : null}
        </span>
      )}
      <span className="mt-2">{monthShort(bar.month)}</span>
    </button>
  );
}

// ── Under both ─────────────────────────────────────────────────────────────

/** The picked month's sums, what is owed from before it, and what staff owe. */
function Facts({ data, bar, children }: { data: PayrollHome; bar: MonthBar; children: ReactNode }) {
  const total = sum(data.dues.map((d) => d.left));
  const month = data.latest?.month;
  // Once the draft can be finalised, the newest month's unpaid salaries are salary due too.
  const meta = !month ? c.home.owedMetaNone : data.dues.some((d) => d.month === month) ? c.home.owedMetaWith(monthLong(month)) : c.home.owedMeta(monthLong(month));
  const strong = "font-semibold text-foreground tabular-nums";
  return (
    <div className="flex flex-wrap items-baseline gap-x-7 gap-y-1.5 border-t px-6 py-3.5 text-[13px] text-muted-foreground">
      {bar.earned !== null && bar.cuts !== null ? (
        <>
          <span>
            {t.earned} <b className={strong}>{rupeesOf(bar.earned)}</b>
          </span>
          <span>
            {t.cuts} <b className={strong}>{rupeesOf(bar.cuts)}</b>
          </span>
        </>
      ) : null}
      {total > 0n ? (
        <span>
          {c.home.owed} <b className="font-semibold text-caution tabular-nums">{rupeesOf(total)}</b> {c.home.owedSub(new Set(data.dues.map((d) => d.staffId)).size)}, {meta}{" "}
          <Link href="/payroll/due" className={btn.link}>
            {c.home.seeAll}
          </Link>
        </span>
      ) : (
        <span>{c.home.owedNone}</span>
      )}
      {paise(data.advancesOwed) > 0n ? (
        <span>
          {c.home.advances(rupees(data.advancesOwed))}{" "}
          <Link href="/payroll/advances" className={btn.link}>
            {c.home.advancesLink}
          </Link>
        </span>
      ) : (
        <span>{c.home.noAdvances}</span>
      )}
      {children}
    </div>
  );
}
