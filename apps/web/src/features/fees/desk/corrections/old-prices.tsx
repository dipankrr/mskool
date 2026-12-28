"use client";

import Link from "@/components/link";
import { useState } from "react";
import { toast } from "sonner";

import { Check } from "@/features/students/profile/fields";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import type { StaffScopeArgs } from "@/lib/trpc/types";

import { rupees, rupeesOf } from "../format";
import { Shell } from "../student/dialogs";
import { btn } from "../ui";
import { correctionsCopy } from "./copy";
import { periodId, periodName, tickedPrices } from "./logic";
import { useRefreshFees } from "./refresh";

const t = correctionsCopy.prices;

/**
 * DUES AT AN OLD PRICE: a quiet line above a plan's fees when dues were made
 * before a price was changed, and the dialog that puts them right. Dues nobody
 * can change (already paid) don't bring the line up on their own.
 */
export function OldPricesNotice({ planId, scope }: { planId: string; scope: StaffScopeArgs }) {
  const refreshFees = useRefreshFees();
  // Always fresh: a payment since the last look changes what can be corrected.
  const query = trpc.fees.correct.oldPrices.useQuery({ ...scope, feeStructureId: planId }, { staleTime: 0 });
  const save = trpc.fees.correct.prices.useMutation();
  const [open, setOpen] = useState(false);
  const [unticked, setUnticked] = useState<string[]>([]);
  const [raiseOk, setRaiseOk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const data = query.data;
  if (!data) return null;
  const count = data.fees.reduce((n, fee) => n + fee.periods.reduce((m, p) => m + p.dues, 0), 0);
  if (count === 0 && !open) return null;

  const picked = tickedPrices(data.fees, unticked);

  const show = () => {
    setUnticked([]);
    setRaiseOk(false);
    setError(null);
    setOpen(true);
  };

  const submit = async () => {
    setError(null);
    try {
      const out = await save.mutateAsync({ ...scope, feeStructureId: planId, data: { periods: picked.periods, expected: picked.expected } });
      setOpen(false);
      toast.success(t.done(out.corrected));
      refreshFees();
    } catch (cause) {
      // The reply may have been lost after the save: the fresh list says what is really left.
      setError(errorMessage(cause));
      setRaiseOk(false);
      refreshFees();
    }
  };

  return (
    <>
      {count > 0 ? (
        <div className="mx-5 mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-caution-tint px-[18px] py-3">
          <div className="min-w-0 flex-1">
            <b className="block font-semibold text-caution">{t.notice(count)}</b>
            <span className="text-[12.5px] text-ink-2">{t.noticeSub}</span>
          </div>
          <button type="button" className={btn.secSm} onClick={show}>
            {t.open}
          </button>
        </div>
      ) : null}

      {open ? (
        <Shell
          wide
          title={t.title}
          body={t.body}
          confirm={t.confirm}
          pending={save.isPending}
          disabled={query.isFetching || picked.dues === 0 || (picked.raises && !raiseOk)}
          onClose={() => setOpen(false)}
          onSubmit={() => void submit()}
        >
          <div className="-mx-1 grid max-h-[46vh] gap-4 overflow-y-auto px-1">
            {count === 0 ? <p className="text-[13.5px] text-muted-foreground">{t.none}</p> : null}
            {data.fees.map((fee) => (
              <div key={fee.feeHeadId}>
                <h4 className="mb-1 text-[13px] font-semibold">{fee.name}</h4>
                <ul>
                  {fee.periods.map((p) => {
                    const id = periodId(fee.feeHeadId, p.periodKey);
                    return (
                      <li key={id} className="flex items-center justify-between gap-3 border-t py-2 text-[13.5px]">
                        <Check
                          id={`old-${id}`}
                          label={periodName(p.label)}
                          checked={!unticked.includes(id)}
                          onChange={(on) => {
                            setRaiseOk(false);
                            setUnticked((x) => (on ? x.filter((y) => y !== id) : [...x, id]));
                          }}
                        />
                        <span className="text-right tabular-nums">
                          <span className="mr-3 text-[12.5px] text-muted-foreground">{t.dues(p.dues)}</span>
                          {rupees(p.before)} → <b className="font-semibold">{rupees(p.after)}</b>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {data.leftCount > 0 ? (
              <details>
                <summary className="cursor-pointer text-[13px] font-semibold text-ink-2">{t.left(data.leftCount)}</summary>
                <ul className="mt-1.5">
                  {data.left.map((row, i) => (
                    <li key={`${row.studentId}-${i}`} className="border-t py-2 text-[13px]">
                      <Link href={`/fees/students/${row.studentId}`} className={btn.link}>
                        {row.name}
                      </Link>
                      <span className="text-muted-foreground"> · {[row.place, row.fee, periodName(row.period)].filter(Boolean).join(" · ")}</span>
                      <span className="block text-[12.5px] text-muted-foreground">{t.why[row.why](rupees(row.paid), rupees(row.now))}</span>
                    </li>
                  ))}
                </ul>
                {data.leftCount > data.left.length ? (
                  <p className="border-t pt-2 text-[12.5px] text-muted-foreground">{t.more(data.leftCount - data.left.length)}</p>
                ) : null}
              </details>
            ) : null}
          </div>

          {picked.dues > 0 ? (
            <p className="rounded-[10px] bg-sunk px-3.5 py-2.5 text-[13.5px] tabular-nums">
              {t.dues(picked.dues)} · {rupeesOf(picked.before)} → <b className="font-semibold">{rupeesOf(picked.after)}</b>
            </p>
          ) : null}
          {picked.raises ? (
            <div className="grid gap-2 rounded-[10px] bg-caution-tint px-3.5 py-2.5 text-[13px]">
              <p className="text-caution">{t.raise}</p>
              <Check id="old-raise" label={t.raiseOk} checked={raiseOk} onChange={setRaiseOk} />
            </div>
          ) : null}
          {error && count > 0 ? (
            <p role="alert" className="text-[13px] text-danger">
              {error}
            </p>
          ) : null}
        </Shell>
      ) : null}
    </>
  );
}
