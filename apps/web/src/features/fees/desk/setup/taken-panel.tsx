"use client";

import { CheckIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { longDate } from "../format";
import { Card, CardHead, btn } from "../ui";
import { setupCopy } from "./copy";
import type { SetupData, SetupWrites } from "./use-setup";

/**
 * FEES ALREADY COLLECTED (ADR-087): the one-time and per-term fees the school
 * took before mskool. Ticked here, they aren't billed again to students who
 * were already in. Monthly fees need no tick: billing starts at the first day.
 */
export function TakenPanel({ data, writes }: { data: SetupData; writes: SetupWrites }) {
  const w = setupCopy.taken;
  const saved = data.settings?.takenBeforeMskool;
  const [picked, setPicked] = useState<string[]>(saved ?? []);
  useEffect(() => setPicked(saved ?? []), [saved]);

  const heads = (data.heads ?? []).filter((h) => h.isActive && !h.isSystem && h.category !== "fine" && h.category !== "optional");
  const from = data.session?.onMskoolFrom;
  const day = from && from > (data.session?.startDate ?? "") ? longDate(from) : null;
  const dirty = [...picked].sort().join() !== [...(saved ?? [])].sort().join();
  const billed = (data.desk?.months ?? []).some((m) => m.students > 0);
  const plansOf = (id: string) => data.desk?.headUse.find((u) => u.feeHeadId === id)?.structures ?? 0;

  const save = async () => {
    await writes.setSession.mutateAsync({ ...writes.scope(), academicYearId: data.yearId, data: { takenBeforeMskool: picked } });
    await writes.refresh();
    toast.success(picked.length ? w.saved : w.cleared);
  };

  return (
    <Card>
      <CardHead title={w.title} meta={w.meta(day)} />
      <div className="px-[18px] pt-3 pb-5">
        <p className="max-w-[60ch] text-[13.5px] text-ink-2">{w.lead}</p>
        {heads.length === 0 ? (
          <p className="mt-4 rounded-[10px] bg-sunk px-4 py-6 text-center text-[13.5px] text-muted-foreground">{w.empty}</p>
        ) : (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {heads.map((h) => {
              const on = picked.includes(h.id);
              const plans = plansOf(h.id);
              return (
                <button
                  key={h.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={!data.can.structure}
                  onClick={() => setPicked((x) => (on ? x.filter((y) => y !== h.id) : [...x, h.id]))}
                  className={cn(
                    "flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-left shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk",
                    on && "bg-primary-tint shadow-[inset_0_0_0_1px_rgb(15_122_68/0.4)] hover:bg-primary-tint",
                  )}
                >
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-md shadow-[inset_0_0_0_1.5px_var(--line-strong)]", on && "bg-primary text-white shadow-none")}>
                    {on ? <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden /> : null}
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate text-[13.5px] font-semibold">{h.name}</b>
                    <span className="block text-xs text-muted-foreground">{plans ? setupCopy.types.plans(plans) : w.notInPlan}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="mt-4 grid max-w-[68ch] gap-1 text-[12.5px] text-muted-foreground">
          <p>{w.who(day)}</p>
          <p>{day ? w.monthly : w.monthlyStart}</p>
          {billed ? <p className="text-caution">{w.billed}</p> : null}
        </div>
        {data.can.structure ? (
          <button type="button" className={cn(btn.pri, "mt-4")} disabled={!dirty || writes.setSession.isPending} onClick={() => void save().catch(() => undefined)}>
            {writes.setSession.isPending ? <Spinner /> : null}
            {w.save}
          </button>
        ) : null}
      </div>
    </Card>
  );
}
