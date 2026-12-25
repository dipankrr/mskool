"use client";

import { cn } from "@/lib/utils";

import { monthLong, rupeesOf, sameNames } from "./data";
import { homeCopy } from "./home-copy";
import { topRows, type DraftDiff, type Reason } from "./home-logic";
import { Card } from "./ui";

const t = homeCopy.diff;
const plus = (n: bigint) => (n > 0n ? `+${rupeesOf(n)}` : rupeesOf(n));
const row = "grid grid-cols-[minmax(0,1fr)_84px_78px] items-center gap-3 py-[7px] text-[13px]";

/** Why this month comes to more or less than the one before, person by person. */
export function DiffCard({ diff }: { diff: DraftDiff }) {
  const { shown, more, rest } = topRows(diff.rows);
  const [month, before] = [monthLong(diff.month), monthLong(diff.previous)];
  const size = (n: bigint) => (n < 0n ? -n : n);
  const most = shown.reduce((n, r) => (size(r.delta) > n ? size(r.delta) : n), 1n);
  const twins = sameNames(diff.rows.flatMap((r) => r.person ?? []));
  const why = (r: Reason) => (r.key === "extraNow" ? r.text : r.key === "extraBefore" ? t.extraBefore(r.text, before) : t.why[r.key]);
  return (
    <Card className="px-[22px] pt-[18px] pb-4">
      <h2 className="font-heading text-[17px] leading-snug font-semibold">
        {diff.total === 0n ? t.same(month, before) : diff.total < 0n ? t.less(month, rupeesOf(-diff.total), before) : t.more(month, rupeesOf(diff.total), before)}
      </h2>
      <p className="mt-0.5 mb-2 text-[12.5px] text-muted-foreground">
        {t.sub}
        {diff.undecided ? ` · ${t.undecided(diff.undecided)}` : null}
      </p>
      <ul>
        {shown.map((r) => (
          <li key={r.staffId} className={row}>
            <span className="min-w-0">
              {r.person?.name}
              {twins.has(r.staffId) ? ` (${r.person?.employeeCode})` : null}
              {r.reasons.length ? <span className="text-muted-foreground">, {r.reasons.slice(0, 2).map(why).join(", ")}</span> : null}
            </span>
            <span className="relative h-2.5 before:absolute before:-inset-y-1.5 before:left-1/2 before:w-px before:bg-line-strong" aria-hidden>
              <i
                className={cn("absolute inset-y-0 rounded-[3px]", r.delta < 0n ? "right-1/2 bg-[#D98A7F]" : "left-1/2 bg-[#5DA577]")}
                style={{ width: `${Math.max(4, Number((size(r.delta) * 50n) / most))}%` }}
              />
            </span>
            <b className="text-right font-semibold tabular-nums">{plus(r.delta)}</b>
          </li>
        ))}
        {more ? (
          <li className={cn(row, "text-muted-foreground")}>
            <span className="col-span-2">{t.andMore(more)}</span>
            <b className="text-right font-semibold tabular-nums">{plus(rest)}</b>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}
