"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { localMonthLabel } from "../format";
import { Card, Skeleton, btn } from "../ui";
import { checkCopy as t } from "./copy";

type Check = inferRouterOutputs<AppRouter>["fees"]["check"]["list"];
type Kind = Check["groups"][number]["kind"];
type Item = Check["groups"][number]["items"][number];

const SHOWN = 5;

/** Problems that lose money now; the last two only make it harder to collect. */
export const isMoney = (kind: Kind) => kind !== "same_child" && kind !== "no_phone";

function hrefOf(kind: Kind, item: Item): string {
  switch (kind) {
    case "class_no_plan":
    case "not_started":
    case "periods_missing":
    case "retired_type":
      return `/fees/setup?step=plans${item.classId ? `&class=${item.classId}` : ""}`;
    case "dues_missing":
      return "/fees/setup?step=dues";
    case "no_class":
    case "same_child":
    case "no_phone":
      return `/students/${item.studentId}`;
    default:
      return `/fees/students/${item.studentId}`;
  }
}

/** "June 2026" → the page's language, keeping the year; a term's name passes through. */
const period = (label: string) => {
  const [month = "", year] = label.split(" ");
  return year && /^\d{4}$/.test(year) ? `${localMonthLabel(month)} ${year}` : label;
};

function subOf(kind: Kind, item: Item): string {
  const parts = [item.place];
  if (kind === "wrong_plan") parts.push(t.place.plansTo(item.details[0] ?? "", item.details[1] ?? ""));
  else if (kind === "plan_unclear") parts.push(t.place.choose(item.details.join(", ")));
  else if (kind === "not_billed") parts.push(t.place.plan(item.details[0] ?? ""));
  else if (kind === "periods_missing") parts.push(item.details.map(period).join(", "));
  else if (kind === "same_child" || kind === "no_class") parts.push(t.place.admission(item.details.join(", ")));
  else if (item.count !== null) parts.push(t.students(item.count));
  return parts.filter(Boolean).join(" · ");
}

/** FEES CHECK — what quietly loses money: who, why, and one way to put it right. */
export function CheckPage() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const args = { ...scopeArgs(), academicYearId: yearId };
  const check = trpc.fees.check.list.useQuery(args, { enabled: Boolean(yearId) && has("fee_structure:read") });
  const [open, setOpen] = useState<Kind[]>([]);
  const refresh = () => utils.fees.check.list.invalidate();
  const onError = (error: unknown) => {
    toast.error(errorMessage(error));
    void refresh();
  };
  const intend = trpc.fees.check.intend.useMutation({ onError });
  const undo = trpc.fees.check.undo.useMutation({ onError });
  const busy = intend.isPending || undo.isPending;
  const canMark = has("fee_structure:update");
  const data = check.data;

  const mark = async (kind: Kind, item: Item) => {
    if (kind === "dues_missing") return;
    await intend.mutateAsync({ ...args, data: { kind, id: item.id, fingerprint: item.fingerprint } });
    await refresh();
    toast.success(t.marked);
  };
  const putBack = async (kind: Kind, id: string) => {
    await undo.mutateAsync({ ...args, kind, id });
    await refresh();
    toast.success(t.back);
  };

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px]">
        <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
        <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.sub}</p>
      </div>

      {check.isError ? (
        <Card className="px-[18px] py-6 text-[13.5px]">
          <p>{errorMessage(check.error)}</p>
          <button type="button" className={cn(btn.secSm, "mt-3")} onClick={() => void check.refetch()}>
            {feesCopy.common.retry}
          </button>
        </Card>
      ) : !data ? (
        <div className="grid gap-3.5">
          <Skeleton className="h-28 rounded-[14px]" />
          <Skeleton className="h-28 rounded-[14px]" />
        </div>
      ) : (
        <div className="grid gap-3.5">
          {data.groups.length === 0 ? (
            <Card className="flex items-center gap-3 px-[18px] py-6">
              <CircleCheckIcon className="size-6 flex-none text-primary" aria-hidden />
              <span>
                <b className="block text-[14.5px] font-semibold">{t.allGoodTitle}</b>
                <span className="text-[13.5px] text-muted-foreground">{t.allGood}</span>
              </span>
            </Card>
          ) : null}
          {data.groups.map((group) => {
            const w = t.kinds[group.kind];
            const all = open.includes(group.kind);
            const rows = all ? group.items : group.items.slice(0, SHOWN);
            const title = group.kind === "dues_missing" ? w.title(group.items[0]?.count ?? 0) : w.title(group.count);
            return (
              <Card key={group.kind} className="overflow-hidden">
                <div className="flex gap-3 px-[18px] pt-4 pb-3">
                  <span className={cn("mt-[7px] size-2 flex-none rounded-full", isMoney(group.kind) ? "bg-danger" : "bg-caution")} aria-hidden />
                  <div>
                    <h2 className="text-[15px] font-semibold">{title}</h2>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{w.why}</p>
                  </div>
                </div>
                <ul>
                  {rows.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-[18px] py-2.5 pl-[38px]">
                      {group.kind === "dues_missing" ? null : (
                        <span className="min-w-0 flex-1">
                          <b className="block truncate text-[13.5px] font-semibold">{item.name}</b>
                          <span className="block text-[12.5px] text-muted-foreground">{subOf(group.kind, item)}</span>
                        </span>
                      )}
                      {canMark && group.kind !== "dues_missing" ? (
                        <button type="button" className={btn.ghostSm} title={t.intendHint} disabled={busy} onClick={() => void mark(group.kind, item).catch(() => undefined)}>
                          {t.intend}
                        </button>
                      ) : null}
                      <Link href={hrefOf(group.kind, item)} className={btn.secSm}>
                        {w.fix}
                      </Link>
                    </li>
                  ))}
                </ul>
                {!all && group.items.length > SHOWN ? (
                  <button type="button" className={cn(btn.ghostSm, "mx-3 mb-2.5 mt-1")} onClick={() => setOpen((x) => [...x, group.kind])}>
                    {t.showAll(group.count)}
                  </button>
                ) : null}
                {all && group.count > group.items.length ? (
                  <p className="border-t px-[38px] py-2.5 text-[12.5px] text-muted-foreground">{t.more(group.count - group.items.length)}</p>
                ) : null}
              </Card>
            );
          })}
          {data.intended.length > 0 ? (
            <details className="rounded-[14px] bg-card shadow-card">
              <summary className="cursor-pointer px-[18px] py-3.5 text-[13.5px] font-semibold text-ink-2">{t.intended(data.intended.length)}</summary>
              <ul>
                {data.intended.map((item) => (
                  <li key={`${item.kind}:${item.id}`} className="flex items-center gap-3 border-t px-[18px] py-2.5">
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[13.5px] font-semibold">{item.name}</b>
                      <span className="block text-[12.5px] text-muted-foreground">
                        {t.kinds[item.kind].title(1)} · {subOf(item.kind, item)}
                      </span>
                    </span>
                    {canMark ? (
                      <button type="button" className={btn.ghostSm} disabled={busy} onClick={() => void putBack(item.kind, item.id).catch(() => undefined)}>
                        {t.putBack}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </div>
  );
}
