"use client";

import { CheckIcon, LockIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { plusMinus } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { longDate, monthLong, rupees, rupeesOf, shortDate, usePayrollScope, useSave, type PayDraft, type PayMonth } from "./data";
import { firstNames } from "./logic";
import { runCopy as t } from "./run-copy";
import { sumsOf, totalsOf, type RunRow, type SumKey } from "./run-logic";
import { Card, PaidRing, btn } from "./ui";

/**
 * What stands beside the month's list: the sums, what is left to do, and the
 * one button. On a narrow screen it comes above the list, in two columns.
 */
export function Rail({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Card className={cn("max-xl:order-first xl:sticky xl:top-[72px] xl:max-h-[calc(100dvh-88px)] xl:overflow-y-auto", className)}>
      <aside className="grid content-start gap-x-10 gap-y-4 p-[18px] text-[13.5px] md:max-xl:grid-cols-2">{children}</aside>
    </Card>
  );
}
/** A part of the rail, with a line above it when the parts are stacked. */
export const railPart = "min-w-0 border-t pt-4 first:border-t-0 first:pt-0 md:max-xl:[&:nth-child(2)]:border-t-0 md:max-xl:[&:nth-child(2)]:pt-0";

export function RailLine({ label, sub, children }: { label: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="min-w-0 text-muted-foreground">
        {label}
        {sub ? <span className="block text-xs">{sub}</span> : null}
      </span>
      <b className="shrink-0 font-semibold tabular-nums">{children}</b>
    </div>
  );
}

/** What is owed from months before this one, and the way to it. Nothing when nothing is. */
export function EarlierLine({ data }: { data: PayMonth }) {
  if (!data.earlierPeople) return null;
  return (
    <RailLine
      label={t.earlier}
      sub={
        <>
          {c.people(data.earlierPeople)} ·{" "}
          <Link href="/payroll/due" className={btn.link}>
            {c.month.stats.seeWho}
          </Link>
        </>
      }
    >
      {rupees(data.earlierDue)}
    </RailLine>
  );
}

/** Those on hold, who are never in a full month's total (D11). */
export function HeldLine({ rows }: { rows: readonly RunRow[] }) {
  if (!rows.length) return null;
  const { net } = totalsOf(rows);
  return (
    <RailLine label={`${c.status.held}, ${t.notInTotal}`} sub={net > 0n ? c.people(rows.length) : null}>
      {net > 0n ? rupeesOf(net) : c.people(rows.length)}
    </RailLine>
  );
}

const LABEL: Record<SumKey, string> = { ...t.sums, pf: c.slip.pf, esi: c.slip.esi, professionalTax: c.slip.professionalTax, tds: c.slip.tds, advance: c.slip.advance };
const CUT: readonly SumKey[] = ["pf", "esi", "professionalTax", "tds", "advance", "other"];

/** The total taken apart. The lines add up to it exactly. */
export function SumLines({ rows }: { rows: readonly RunRow[] }) {
  const sums = sumsOf(rows);
  const line = ({ key, amount }: (typeof sums)[number]) => (
    <div key={key} className="flex justify-between gap-3 py-1">
      <span className="text-muted-foreground">{LABEL[key]}</span>
      <span className="tabular-nums">{key === "salaries" ? rupeesOf(amount) : plusMinus(amount)}</span>
    </div>
  );
  const cuts = sums.filter((s) => CUT.includes(s.key));
  return (
    <div>
      {sums.filter((s) => !CUT.includes(s.key)).map(line)}
      {cuts.length ? (
        <>
          <RailLine label={c.run.stats.earned}>{rupeesOf(totalsOf(rows).gross)}</RailLine>
          {cuts.map(line)}
        </>
      ) : null}
    </div>
  );
}

function Check({ state, n, children }: { state: "ok" | "todo" | "wait"; n?: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5 py-1">
      <span className={cn("mt-px grid size-5 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold tabular-nums", state === "ok" ? "bg-primary-tint text-primary" : state === "todo" ? "bg-caution-tint text-caution" : "bg-neutral-tint")} aria-hidden>
        {state === "ok" ? <CheckIcon className="size-3" strokeWidth={3} /> : n}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  );
}

/** A draft: what it comes to and why, what is still in the way, and the button that makes it final. */
export function DraftRail({ data, draft, rows, counted, held, changes, name, onFinalise, className }: { data: PayMonth; draft: PayDraft; rows: readonly RunRow[]; /** Those in the total. */ counted: readonly RunRow[]; held: readonly RunRow[]; /** Older months' changes still to settle. */ changes: number; name: (staffId: string) => string; onFinalise: () => void; className?: string }) {
  const { can } = usePayrollScope();
  const totals = totalsOf(counted);
  const month = monthLong(data.month);
  const r = c.run;
  const problems = rows.filter((x) => x.held === null && x.draft?.problem).length;
  const left = [draft.toFix ? r.fixFirst(draft.toFix) : null, draft.open ? null : r.from(longDate(draft.opensOn)), !draft.toFix && draft.open && draft.ready === 0 ? r.nobodyReady : null].filter(Boolean);
  const note = can.pay ? left.join(" · ") : r.someoneElse;
  return (
    <Rail className={className}>
      <div className={railPart}>
        <p className="text-muted-foreground">{t.sums.toPay(month)}</p>
        <p className="mt-0.5 mb-2 font-heading text-[36px] leading-[1.1] font-medium tracking-[-0.02em] tabular-nums">{rupeesOf(totals.net)}</p>
        <SumLines rows={counted} />
      </div>
      <div className={railPart}>
        <ul>
          {draft.ready ? <Check state="ok">{t.check.ready(draft.ready)}</Check> : null}
          {problems ? (
            <Check state="todo" n={problems}>
              {t.check.fix(problems)}
            </Check>
          ) : null}
          {changes ? (
            <Check state="todo" n={changes}>
              {t.check.changed(changes)}
            </Check>
          ) : null}
          {rows.length ? <MarkedDays draft={draft} name={name} clear={!problems && !changes} /> : null}
          <Check state={draft.open ? "ok" : "wait"}>{draft.open ? t.check.open : t.check.from(longDate(draft.opensOn))}</Check>
        </ul>
        {can.pay ? (
          <button type="button" className={cn(btn.pri, "mt-3 h-11 w-full")} disabled={left.length > 0 || draft.ready === 0} aria-describedby={note ? "finalise-note" : undefined} onClick={onFinalise}>
            <LockIcon aria-hidden />
            {r.finalise(month)}
          </button>
        ) : null}
        {note ? (
          <p id="finalise-note" className={cn("mt-2 text-[12.5px] font-medium text-muted-foreground", can.pay && draft.toFix && "text-caution")}>
            {note}
          </p>
        ) : null}
      </div>
      {data.earlierPeople || held.length ? (
        <div className={cn(railPart, "md:max-xl:col-span-2")}>
          <EarlierLine data={data} />
          <HeldLine rows={held} />
        </div>
      ) : null}
    </Rail>
  );
}

const DAYS = 3;

/** Working days nobody marked, the way to mark them, and counting them as worked instead. */
function MarkedDays({ draft, name, clear }: { draft: PayDraft; name: (staffId: string) => string; /** Nothing else needs fixing either. */ clear: boolean }) {
  const { scope, can } = usePayrollScope();
  const count = trpc.payroll.draft.countUnmarked.useMutation();
  const { pending, save } = useSave(() => undefined);
  const f = c.run.fix;
  const countAll = (on: boolean) => void save(() => count.mutateAsync({ ...scope, month: draft.month, on }), on ? f.counted : c.settings.saved);

  if (draft.countUnmarked) {
    return (
      <Check state="ok">
        {clear ? `${f.none} ` : null}
        {f.counted}{" "}
        {can.manage ? (
          <button type="button" className={cn(btn.link, "disabled:opacity-50")} disabled={pending} onClick={() => countAll(false)}>
            {f.undo}
          </button>
        ) : null}
      </Check>
    );
  }
  if (!draft.unmarked.length) return clear ? <Check state="ok">{`${f.none} ${draft.unpaidFrom === "attendance" ? f.allMarked : f.allTyped}`}</Check> : null;

  const day = (d: PayDraft["unmarked"][number]) => {
    const few = firstNames(d.staffIds.map(name), 4);
    return (
      <li key={d.date} className="py-1 text-[12.5px]">
        <Link href={`/staff/attendance?date=${d.date}`} className={cn(btn.link, "float-right ml-2")} aria-label={`${f.mark}: ${shortDate(d.date)}`}>
          {f.mark}
        </Link>
        {f.unmarked(shortDate(d.date), d.staffIds.length)}
        <span className="block text-xs text-muted-foreground">{f.unmarkedSub(few.more ? c.pay.andMore(few.names, few.more) : few.names)}</span>
      </li>
    );
  };
  const rest = draft.unmarked.slice(DAYS);
  return (
    <Check state="todo" n={draft.unmarked.length}>
      {t.check.days(draft.unmarked.length)}
      <ul>{draft.unmarked.slice(0, DAYS).map(day)}</ul>
      {rest.length ? (
        <details className="group">
          <summary className={cn(btn.link, "cursor-pointer text-[12.5px]")}>
            <span className="group-open:hidden">{c.month.attention.all(draft.unmarked.length)}</span>
            <span className="hidden group-open:inline">{c.month.attention.fewer}</span>
          </summary>
          <ul>{rest.map(day)}</ul>
        </details>
      ) : null}
      {can.manage ? (
        <button type="button" className={cn(btn.secSm, "mt-1 h-auto min-h-[30px] py-1 whitespace-normal")} disabled={pending} onClick={() => countAll(true)}>
          {f.countDays}
        </button>
      ) : null}
    </Check>
  );
}

/** How far the paying has got. */
export function PaidHead({ paid, net, open, full, all }: { paid: bigint; net: bigint; /** People still to pay, and those paid in full, of everyone. */ open: number; full: number; all: number }) {
  return (
    <div>
      <div className="flex items-center gap-3.5">
        {net > 0n ? <PaidRing paid={paid} net={net} size={84} /> : null}
        <div className="min-w-0">
          <p className="font-heading text-[27px] leading-[1.1] font-medium tracking-[-0.02em] tabular-nums">{rupeesOf(net - paid)}</p>
          <p className="text-muted-foreground">
            {t.leftToPay}
            {open ? ` · ${c.people(open)}` : null}
          </p>
        </div>
      </div>
      <p className="mt-2.5 text-muted-foreground tabular-nums">{c.month.stats.paidOf(rupeesOf(paid), rupeesOf(net))}</p>
      <RailLine label={c.month.stats.full}>{t.paidOf(full, all)}</RailLine>
    </div>
  );
}
