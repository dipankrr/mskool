"use client";

import { useState } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { Skeleton, btn } from "../ui";
import { correctionsCopy } from "./copy";
import { canBillIn, placeStep } from "./logic";
import { PlanPick } from "./move-plan-dialog";
import { MovePlanFields } from "./move-plan-fields";
import { useMovePlan } from "./use-move-plan";

const t = correctionsCopy.place;

/**
 * What a new class or section does to a student's fees. `ready` is false while
 * something is loading or still has to be chosen; `feePlan` goes with the move
 * when their fees move too. Without the permission, or in a session that can't
 * be billed, nothing is asked and the server decides as before.
 */
export function usePlaceFees({
  studentId,
  yearId,
  from,
  classId,
  sectionId,
  enabled,
}: {
  studentId: string;
  yearId: string;
  from: { classId: string; sectionId: string | null } | null;
  classId: string;
  sectionId: string;
  enabled: boolean;
}) {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const scope = scopeArgs();
  const classChanged = Boolean(from) && classId !== from?.classId;
  const changed = classChanged || (Boolean(from) && (sectionId || null) !== from?.sectionId);
  const on = enabled && changed && Boolean(classId && yearId) && has("student_fee_assignment:update") && canBillIn(activeSession);

  const choices = trpc.fees.correct.planChoices.useQuery(
    { ...scope, studentId, academicYearId: yearId, toClassId: classId, toSectionId: sectionId || null },
    { enabled: on, staleTime: 0, retry: false, refetchOnWindowFocus: false },
  );
  const step = on && choices.data ? placeStep(choices.data, classChanged) : null;

  // Each place asks afresh: a choice made for one section isn't an answer for another.
  const place = `${classId}|${sectionId}`;
  const [answer, setAnswer] = useState({ place, keep: false, planId: "" });
  const own = answer.place === place ? answer : { place, keep: false, planId: "" };

  const planId =
    step?.kind === "ask" ? (own.keep ? "" : step.to.id) : step?.kind === "must" ? step.planId || own.planId : "";
  const move = useMovePlan({ scope, studentId, yearId, planId, toClassId: classChanged ? classId : undefined, later: !classChanged });

  const settled = !on || (Boolean(step) && !choices.isFetching);
  const noMove = !step || step.kind === "none" || step.kind === "stays" || (step.kind === "ask" && own.keep);
  return {
    step,
    move,
    planId,
    keep: own.keep,
    setKeep: (keep: boolean) => setAnswer({ ...own, keep }),
    choosePlan: (id: string) => setAnswer({ ...own, planId: id }),
    loading: on && choices.isFetching && !step,
    error: on && choices.isError && !choices.isFetching ? choices.error : null,
    refetch: () => void choices.refetch(),
    ready: settled && step?.kind !== "blocked" && (noMove || Boolean(move.plan)),
    feePlan: noMove ? undefined : (move.plan ?? undefined),
    shown: on && step?.kind !== "none",
    wide: step?.kind === "ask" || step?.kind === "must",
  };
}

export type PlaceFees = ReturnType<typeof usePlaceFees>;

export function PlaceFeeStep({ fees, className, sectionName }: { fees: PlaceFees; className: string; sectionName: string | null }) {
  const { step } = fees;
  if (fees.error) {
    return (
      <div role="alert" className="text-[13px] text-danger">
        <p>{errorMessage(fees.error)}</p>
        <button type="button" className={cn(btn.secSm, "mt-2")} onClick={fees.refetch}>
          {feesCopy.common.retry}
        </button>
      </div>
    );
  }
  if (fees.loading) return <Skeleton className="h-10 w-full" />;
  if (!step || step.kind === "none") return null;
  if (step.kind === "blocked") {
    return (
      <p role="alert" className="rounded-[10px] bg-caution-tint px-3.5 py-2.5 text-[13px] text-caution">
        {t.blocked(className)}
      </p>
    );
  }
  if (step.kind === "stays") return <p className="text-[13px] text-muted-foreground">{t.stays(step.to, step.from)}</p>;

  return (
    <section className="grid gap-4 border-t pt-4">
      <div>
        <h3 className="text-sm font-semibold">{t.title}</h3>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {step.kind === "must" ? t.must : t.ask(sectionName ? `${className} ${sectionName}` : t.noSection)}
        </p>
      </div>
      {step.kind === "ask" ? (
        <div role="radiogroup" aria-label={t.title} className="grid gap-2">
          {[
            { keep: false, label: t.move(step.to.name) },
            { keep: true, label: t.keep(step.from) },
          ].map((o) => (
            <label key={String(o.keep)} className="flex items-center gap-2 text-[13.5px]">
              <input
                type="radio"
                name="place-fees"
                checked={fees.keep === o.keep}
                onChange={() => fees.setKeep(o.keep)}
                className="size-4 accent-[var(--primary)]"
              />
              {o.label}
            </label>
          ))}
        </div>
      ) : step.plans.length > 1 ? (
        <PlanPick value={fees.planId} plans={step.plans.map((p) => ({ ...p, started: true }))} onChange={fees.choosePlan} />
      ) : null}
      {fees.planId ? <MovePlanFields move={fees.move} /> : null}
    </section>
  );
}
