"use client";

import { CheckIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { longDate, monthLongYear, shortDate } from "../format";
import { Card, Skeleton, Tag, btn, td, th, type Tone } from "../ui";
import { oldFeesCopy as t } from "./copy";
import { rs, useOldFeesBase, type Board } from "./use-old-fees";

const TONE: Record<string, Tone> = { no_plan: "neu", empty: "neu", filling: "info", started: "cau", finished: "pos", billing: "pos" };

/** FEES ALREADY PAID: every class, how far its sheet is, and the one question asked first. */
export function OldFeesBoardPage() {
  const { base, ready, allowed } = useOldFeesBase();
  const board = trpc.oldFees.board.useQuery(base, { enabled: ready && allowed });
  const data = board.data;

  return (
    <div className="pb-16">
      <h1 className="font-heading text-[28px] leading-[1.15] font-semibold">{t.title}</h1>
      <p className="mt-1 mb-5 max-w-[78ch] text-muted-foreground">{t.lead}</p>
      {!allowed ? (
        <Card className="p-6 text-muted-foreground">{t.noAccess}</Card>
      ) : board.isError && !data ? (
        <Card className="flex items-center gap-3 p-6">
          {t.loadFailed}
          <button type="button" className={btn.secSm} onClick={() => void board.refetch()}>
            {t.retry}
          </button>
        </Card>
      ) : !data ? (
        <Card className="grid gap-4 p-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-6" />
          ))}
        </Card>
      ) : (
        <Loaded data={data} />
      )}
    </div>
  );
}

function Loaded({ data }: { data: Board }) {
  const router = useRouter();
  const mustAsk = data.session.joinedOn !== null && data.billFromStart === null;
  const classes = data.classes.filter((c) => c.students > 0 || c.state !== "no_plan");
  // An empty class has nothing to fill in, so it isn't left to do.
  const real = classes.filter((c) => c.students > 0);
  const done = real.filter((c) => c.state === "finished" || c.state === "billing").length;
  const received = classes.reduce((n, c) => n + c.received, 0);

  return (
    <>
      <FromWhen data={data} />
      {classes.length === 0 ? (
        <Card className="flex items-center gap-3 p-6">
          {t.board.none}
          <Link href="/fees/setup?step=plans" className={btn.secSm}>
            {t.board.setup}
          </Link>
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-x-11 gap-y-3">
            <Figure value={t.board.totalClasses(done, real.length)} label={t.board.classesDone} />
            {received > 0 ? <Figure value={rs(received)} label={t.board.totalReceived} /> : null}
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className={th}>{t.board.cls}</th>
                  <th className={th}>{t.board.progress}</th>
                  <th className={cn(th, "text-right")}>{t.board.received}</th>
                  <th className={th}>{t.board.state}</th>
                  <th className={cn(th, "max-lg:hidden")}>{t.board.last}</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {classes.map((c) => {
                  const state = c.state === "filling" && c.looked === 0 ? "empty" : c.state;
                  const nobody = c.students === 0 && (state === "empty" || state === "filling");
                  const href = c.state === "no_plan" ? `/fees/setup?step=plans&class=${c.classId}` : `/fees/old/${c.classId}`;
                  const blocked = nobody || (mustAsk && c.state !== "no_plan");
                  return (
                    <tr
                      key={c.classId}
                      className={cn("[&:last-child>td]:border-0", !blocked && "cursor-pointer hover:bg-sunk")}
                      onClick={() => (blocked ? undefined : router.push(href))}
                    >
                      <td className={cn(td, "h-14 font-semibold")}>{c.name}</td>
                      <td className={td}>
                        {c.students === 0 ? (
                          <span className="text-muted-foreground">{t.board.noStudents}</span>
                        ) : (
                          <span className="flex items-center gap-2.5 tabular-nums">
                            <span className="h-1.5 w-[110px] overflow-hidden rounded-full bg-neutral-tint max-sm:hidden" aria-hidden>
                              <i
                                className="block h-full bg-primary"
                                style={{ width: `${c.state === "finished" || c.state === "billing" ? 100 : (100 * c.looked) / c.students}%` }}
                              />
                            </span>
                            {t.board.of(c.state === "finished" || c.state === "billing" ? c.students : c.looked, c.students)}
                          </span>
                        )}
                      </td>
                      <td className={cn(td, "text-right tabular-nums")}>{c.received > 0 ? rs(c.received) : <span className="text-faint">–</span>}</td>
                      <td className={td}>
                        {nobody ? null : <Tag tone={TONE[state] ?? "neu"}>{t.state[state]}</Tag>}
                        {c.failed > 0 ? (
                          <span className="ml-2 text-[12.5px] text-danger">{t.board.failed(c.failed)}</span>
                        ) : c.state === "started" && c.waiting > 0 ? (
                          <span className="ml-2 text-[12.5px] text-caution">{t.board.unsaved(c.waiting)}</span>
                        ) : null}
                      </td>
                      <td className={cn(td, "text-[13px] text-muted-foreground max-lg:hidden")}>
                        {c.lastEdit ? t.board.by(c.lastEdit.by ?? t.someone, shortDate(c.lastEdit.at.slice(0, 10))) : ""}
                      </td>
                      <td className={cn(td, "text-right")}>
                        {nobody ? null : blocked ? (
                          <span className="text-[12.5px] text-muted-foreground">{t.from.pick}</span>
                        ) : (
                          <Link href={href} className={state === "empty" || state === "filling" || state === "started" ? btn.secSm : btn.ghostSm} onClick={(e) => e.stopPropagation()}>
                            {state === "no_plan"
                              ? t.open.plan
                              : state === "empty"
                                ? t.open.fill
                                : state === "filling" || state === "started"
                                  ? t.open.carry
                                  : state === "billing"
                                    ? t.open.again
                                    : t.open.see}
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </>
  );
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <b className="block font-heading text-[26px] leading-[1.15] font-semibold tabular-nums">{value}</b>
      <span className="text-[13px] text-muted-foreground">{label}</span>
    </div>
  );
}

/** It decides which months are owed at all, so it comes before any class and locks once anyone is billed. */
function FromWhen({ data }: { data: Board }) {
  const { base } = useOldFeesBase();
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const save = trpc.oldFees.setFrom.useMutation({
    onSuccess: async (out) => {
      setOpen(false);
      setSure(false);
      if (out.students > 0) toast.success(t.from.moved(out.students));
      await Promise.all([utils.oldFees.invalidate(), utils.fees.invalidate(), utils.setup.invalidate()]);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const joined = data.session.joinedOn;
  if (!joined) return null;
  const asking = data.billFromStart === null || (data.canChangeFrom && open);
  const start = longDate(data.session.startDate);
  // Classes already billed from the day the school joined: going back to the start adds to what they owe.
  const billing = data.canChangeFrom ? [] : data.classes.filter((c) => c.students > 0 && ["billing", "started", "finished"].includes(c.state));
  const confirm = (
    <Dialog open={sure} onOpenChange={(o) => (save.isPending ? undefined : setSure(o))}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.from.sureTitle(start)}</DialogTitle>
          <DialogDescription>{t.from.sureBody(billing.map((c) => c.name).join(", "), longDate(joined))}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <button type="button" className={btn.sec} disabled={save.isPending} onClick={() => setSure(false)}>
            {t.from.cancel}
          </button>
          <button type="button" className={btn.pri} disabled={save.isPending} onClick={() => save.mutate({ ...base, billFromStart: true })}>
            {save.isPending ? t.from.moving : t.from.sureYes(start)}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  if (!asking) {
    return (
      <p className="mb-5 flex items-center gap-2 text-[13.5px]">
        <CheckIcon className="size-4 text-primary" aria-hidden />
        {t.from.chosen(longDate(data.billFromStart ? data.session.startDate : joined))}
        {data.canChangeFrom ? (
          <button type="button" className={btn.link} onClick={() => setOpen(true)}>
            {t.from.change}
          </button>
        ) : data.billFromStart || data.session.closed ? null : (
          <button type="button" className={btn.link} onClick={() => setSure(true)}>
            {t.from.earlier(start)}
          </button>
        )}
        {confirm}
      </p>
    );
  }
  const options = [
    { value: true, title: t.from.start(longDate(data.session.startDate)), body: t.from.startBody, example: t.from.startExample },
    { value: false, title: t.from.joined(longDate(joined)), body: t.from.joinedBody(monthLongYear(joined)), example: t.from.joinedExample },
  ];
  return (
    <Card className="mb-6 p-5">
      <h2 className="font-heading text-[19px] font-semibold">{t.from.title}</h2>
      <p className="mb-4 text-[13.5px] text-muted-foreground">{t.from.body(longDate(joined))}</p>
      <div className="grid gap-3 md:grid-cols-2">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            disabled={save.isPending}
            onClick={() => (data.billFromStart === o.value ? setOpen(false) : o.value && billing.length > 0 ? setSure(true) : save.mutate({ ...base, billFromStart: o.value }))}
            className={cn(
              "flex flex-col rounded-xl border border-line-strong p-4 text-left hover:border-primary hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60",
              data.billFromStart === o.value && "border-primary bg-primary-tint/50",
            )}
          >
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b className="text-[14.5px] font-semibold">{o.title}</b>
              {o.value ? <Tag tone="pos">{t.from.best}</Tag> : null}
            </span>
            <span className="mt-1 text-[13px] text-ink-2">{o.body}</span>
            <span className="mt-2.5 text-[12.5px] text-muted-foreground">{o.example}</span>
          </button>
        ))}
      </div>
      {confirm}
    </Card>
  );
}
