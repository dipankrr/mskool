"use client";

import { Check, Pick } from "@/features/students/profile/fields";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { longDate, monthLong, paise, rupees, rupeesOf } from "../format";
import { Skeleton, btn } from "../ui";
import { correctionsCopy } from "./copy";
import { changeGroups, changeName, type ChangeKind } from "./logic";
import type { MovePlan } from "./use-move-plan";

const t = correctionsCopy.move;
const WHOLE = "whole";

type Preview = NonNullable<MovePlan["data"]>;

/** From which month the new plan counts, and what that does to the student's fees. */
export function MovePlanFields({ move }: { move: MovePlan }) {
  const { data } = move;
  if (move.error) {
    return (
      <div role="alert" className="rounded-[10px] bg-danger-tint px-3.5 py-2.5 text-[13px] text-danger">
        <p>{errorMessage(move.error)}</p>
        <button type="button" className={cn(btn.secSm, "mt-2")} onClick={move.refetch}>
          {feesCopy.common.retry}
        </button>
      </div>
    );
  }
  if (!data) return move.loading ? <Skeleton className="h-40 w-full" /> : null;

  return (
    <>
      <Pick
        id="move-start"
        label={t.start}
        value={data.startsOn ?? WHOLE}
        placeholder=""
        disabled={move.loading}
        options={data.starts.map((s) => ({ value: s.startsOn ?? WHOLE, label: startLabel(s.startsOn) }))}
        onChange={(v) => v && move.setStart(v === WHOLE ? null : v)}
      />
      <div className={cn("grid gap-4", move.loading && "opacity-50")} aria-busy={move.loading}>
        <div className="grid gap-1.5 rounded-[10px] bg-sunk px-3.5 py-3 text-[13.5px]">
          <Total label={t.left} was={data.dueBefore} now={data.dueAfter} />
          <Total label={t.session} was={data.sessionBefore} now={data.sessionAfter} />
        </div>
        <Changes changes={data.changes} />
        {data.oneTime.length ? (
          <div className="grid gap-2">
            <p className="text-[13px] font-medium">{t.oneTime}</p>
            {data.oneTime.map((fee) => (
              <Check
                key={fee.feeHeadId}
                id={`once-${fee.feeHeadId}`}
                label={`${fee.name} · ${rupees(fee.amount)}`}
                checked={!move.skip.includes(fee.feeHeadId)}
                onChange={(on) => move.toggleSkip(fee.feeHeadId, on)}
              />
            ))}
          </div>
        ) : null}
        {data.concessionsLost.length ? (
          <div className="rounded-[10px] bg-caution-tint px-3.5 py-2.5 text-[13px]">
            <p className="text-caution">{t.lost}</p>
            <ul className="mt-1 text-ink-2">
              {data.concessionsLost.map((row, i) => (
                <li key={i}>
                  {row.name || t.allFees}
                  {row.amount ? ` · −${rupees(row.amount)}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-[12.5px] text-muted-foreground">{t.note}</p>
      </div>
    </>
  );
}

function startLabel(startsOn: string | null): string {
  if (!startsOn) return t.whole;
  return t.fromMonth(startsOn.endsWith("-01") ? monthLong(startsOn.slice(0, 7)) : longDate(startsOn));
}

function Total({ label, was, now }: { label: string; was: string; now: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right whitespace-nowrap tabular-nums">
        {rupees(was)} → <b className="font-semibold">{rupees(now)}</b>
      </span>
    </div>
  );
}

function Changes({ changes }: { changes: Preview["changes"] }) {
  const groups = changeGroups(changes);
  if (groups.length === 0) return <p className="text-[13px] text-muted-foreground">{t.noChange}</p>;
  return (
    <div className="grid gap-1.5">
      {groups.map((group) => (
        <details key={group.kind} open={group.kind === "kept"} className="text-[13px]">
          <summary className="cursor-pointer font-medium">
            {t.groups[group.kind](group.rows.length)}
            {group.kind === "kept" ? null : (
              <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">{amounts(group.kind, group.was, group.now)}</span>
            )}
          </summary>
          {group.kind === "kept" ? <p className="mt-1 text-[12.5px] text-muted-foreground">{t.keptWhy}</p> : null}
          <ul className="mt-1">
            {group.rows.map((row, i) => (
              <li key={i} className="flex justify-between gap-3 border-t py-1.5">
                <span className="min-w-0 truncate">{changeName(row.name)}</span>
                <span className="text-right text-muted-foreground tabular-nums">
                  {group.kind === "kept" ? <Kept was={row.was} now={row.now} /> : amounts(group.kind, paise(row.was), paise(row.now))}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

function amounts(kind: ChangeKind, was: bigint, now: bigint): string {
  if (kind === "new") return rupeesOf(now);
  if (kind === "cancelled") return rupeesOf(was);
  return `${rupeesOf(was)} → ${rupeesOf(now)}`;
}

/** A due with money on it, beside what the new plan would have asked. */
function Kept({ was, now }: { was: string | null; now: string | null }) {
  if (now === null) return <>{t.keptGone(rupees(was))}</>;
  const diff = paise(now) - paise(was);
  return (
    <>
      {t.keptRow(rupees(was), rupees(now))}
      {diff !== 0n ? ` (${diff > 0n ? t.keptMore(rupeesOf(diff)) : t.keptLess(rupeesOf(-diff))})` : ""}
    </>
  );
}
