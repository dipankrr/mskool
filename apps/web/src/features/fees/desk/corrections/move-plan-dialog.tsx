"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { Shell } from "../student/dialogs";
import { Skeleton } from "../ui";
import { correctionsCopy } from "./copy";
import { MovePlanFields } from "./move-plan-fields";
import { useRefreshFees } from "./refresh";
import { useMovePlan } from "./use-move-plan";

const t = correctionsCopy.move;

/** CHANGE PLAN on the student's fee page: another plan of their class, from a month. */
export function MovePlanDialog({ studentId, yearId, planName, onClose }: { studentId: string; yearId: string; planName: string; onClose: () => void }) {
  const { scopeArgs } = useActiveContext();
  const refreshFees = useRefreshFees();
  const scope = scopeArgs();
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState<string | null>(null);

  const choices = trpc.fees.correct.planChoices.useQuery({ ...scope, studentId, academicYearId: yearId }, { staleTime: 0, retry: false });
  const others = (choices.data?.plans ?? []).filter((p) => p.id !== choices.data?.current?.id);
  const started = others.filter((p) => p.started);
  // The one their section points to, or the only one there is.
  const usual = started.find((p) => p.id === choices.data?.suggestedId) ?? (started.length === 1 ? started[0] : undefined);
  // Once they've picked (or pressed save) it stays: after a save whose reply was
  // lost, the "usual" plan is the one they just left, and saving again would undo it.
  const planId = chosen || (usual?.id ?? "");
  const move = useMovePlan({ scope, studentId, yearId, planId, later: true });
  const save = trpc.fees.correct.movePlan.useMutation();

  const finish = (plan: string) => {
    toast.success(t.done(plan));
    onClose();
    refreshFees();
  };

  const submit = async () => {
    if (!move.plan) return;
    setChosen(planId);
    setError(null);
    try {
      const out = await save.mutateAsync({ ...scope, studentId, academicYearId: yearId, data: move.plan });
      finish(out.to.name);
    } catch (cause) {
      // The reply (or an earlier one) may have been lost after the save, so look
      // before saying it failed.
      const now = (await choices.refetch()).data?.current;
      if (now?.id === planId) return finish(now.name);
      setError(errorMessage(cause));
      move.refetch();
    }
  };

  return (
    <Shell
      wide
      title={t.title}
      body={t.body(choices.data?.current?.name ?? planName)}
      confirm={t.confirm}
      pending={save.isPending}
      disabled={!move.plan}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="-mx-1 grid max-h-[60vh] gap-4 overflow-y-auto px-1">
        {choices.isError ? (
          <p role="alert" className="text-[13px] text-danger">
            {errorMessage(choices.error)}
          </p>
        ) : !choices.data ? (
          <Skeleton className="h-16 w-full" />
        ) : others.length === 0 ? (
          <p className="text-[13.5px] text-muted-foreground">{t.onlyOne}</p>
        ) : (
          <>
            <PlanPick value={planId} plans={others} onChange={setChosen} />
            <MovePlanFields move={move} />
          </>
        )}
        {error ? (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Shell>
  );
}

/** Which plan; one that hasn't started billing is listed but can't be chosen. */
export function PlanPick({ value, plans, onChange }: { value: string; plans: { id: string; name: string; started: boolean }[]; onChange: (id: string) => void }) {
  return (
    <Field>
      <FieldLabel htmlFor="move-plan">{t.plan}</FieldLabel>
      <Select value={value || null} onValueChange={(v) => onChange((v as string | null) ?? "")}>
        <SelectTrigger id="move-plan" className="w-full">
          <SelectValue>{(v: string | null) => plans.find((p) => p.id === v)?.name ?? t.choose}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {plans.map((p) => (
              <SelectItem key={p.id} value={p.id} disabled={!p.started}>
                {p.started ? p.name : t.notStarted(p.name)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}
