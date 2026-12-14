"use client";

import { CheckCircle2Icon, PlusIcon, UserMinusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, dueTarget, longDate, monthLong, monthLongYear, paise, rupees, rupeesOf, shortDate, usePayrollScope, type PayDue } from "./data";
import { CloseOldDueDialog, OldDueDialog, PayDialog, useReleaseHold } from "./dialogs";
import { sum } from "./logic";
import { SettlementDialog } from "./paper";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Card, Failed, Figure, Figures, Notice, PageHead, PersonCell, RowMenu, TableSkeleton, Tag, btn, orDash, td, th } from "./ui";

type Open = { kind: "pay"; dues: PayDue[] } | { kind: "slip" | "change" | "close"; due: PayDue } | { kind: "add" } | { kind: "settle"; staffId: string };

export function SalaryDuePage() {
  return <PayrollReady>{(info) => <DueBody info={info} />}</PayrollReady>;
}

/** Rows stay together by person, in the order the oldest debt puts them. */
function grouped(dues: readonly PayDue[]): PayDue[][] {
  const groups = new Map<string, PayDue[]>();
  for (const d of dues) groups.set(d.staffId, [...(groups.get(d.staffId) ?? []), d]);
  return [...groups.values()];
}

function DueBody({ info }: { info: ReadyInfo }) {
  const { scope, can, isLocked } = usePayrollScope();
  const page = trpc.payroll.dues.useQuery(scope);
  const { pending, release } = useReleaseHold();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;

  const data = page.data;
  const people = byId(data?.people ?? []);
  const dues = data?.dues ?? [];
  const held = dues.filter((d) => d.held);
  const name = (d: PayDue) => people.get(d.staffId)?.name ?? "";
  const leavers = [...new Set(dues.map((d) => d.staffId))].map((id) => people.get(id)).filter((p) => p?.leftOn);

  return (
    <div className="pb-12">
      <PageHead
        title={c.due.title}
        sub={c.due.sub}
        right={
          can.manage && data ? (
            <button type="button" className={btn.sec} onClick={() => setOpen({ kind: "add" })}>
              <PlusIcon />
              {c.due.add}
            </button>
          ) : null
        }
      />
      <Figures className="[&>div]:lg:grid-cols-[1.35fr_1fr_1fr]">
        <Figure lead label={c.due.stats.due} value={data ? rupeesOf(sum(dues.map((d) => d.left))) : null} sub={c.people(people.size && dues.length ? new Set(dues.map((d) => d.staffId)).size : 0)} />
        <Figure label={c.due.stats.now} value={data ? rupeesOf(sum(dues.filter((d) => !d.held).map((d) => d.left))) : null} sub={held.length ? c.due.stats.nowHeld : c.due.stats.nowAll} />
        <Figure
          label={c.due.stats.owe}
          value={data ? rupees(data.advancesOwed) : null}
          sub={
            <>
              {c.due.stats.oweIn}{" "}
              <Link href="/payroll/advances" className={btn.link}>
                {c.due.stats.oweLink}
              </Link>
              {c.due.stats.oweSep}
            </>
          }
        />
      </Figures>

      {leavers.map((p) => (
        <Notice
          key={p!.staffId}
          icon={<UserMinusIcon />}
          action={
            <button type="button" className={btn.secSm} onClick={() => setOpen({ kind: "settle", staffId: p!.staffId })}>
              {c.home.settle}
            </button>
          }
        >
          <b className="font-semibold">{c.home.leaver(p!.name, shortDate(p!.leftOn))}</b>
        </Notice>
      ))}

      {data && dues.length === 0 ? (
        <Card className="px-6 py-14 text-center">
          <CheckCircle2Icon className="mx-auto size-8 text-primary" strokeWidth={1.6} aria-hidden />
          <b className="mt-3 block text-[15px] font-semibold">{c.due.emptyTitle}</b>
          <p className="mx-auto mt-1 max-w-[52ch] text-[13.5px] text-muted-foreground">{c.due.emptySub}</p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "pl-[18px]")}>{c.due.cols.person}</th>
                  <th className={th}>{c.due.cols.for}</th>
                  <th className={cn(th, "text-right")}>{c.due.cols.pay}</th>
                  <th className={cn(th, "text-right")}>{c.due.cols.paid}</th>
                  <th className={cn(th, "text-right")}>{c.due.cols.left}</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <TableSkeleton cols={6} rows={4} />
                ) : (
                  grouped(dues).map((group) =>
                    group.map((d, i) => {
                      const person = people.get(d.staffId);
                      const ready = group.filter((x) => !x.held);
                      const last = i === group.length - 1;
                      return (
                        <tr key={d.id} className={cn(!last && "[&>td]:border-b-transparent")}>
                          <td className={cn(td, "pl-[18px]")}>{i === 0 && person ? <PersonCell person={person} /> : null}</td>
                          <td className={td}>
                            <span className="flex items-center gap-2">
                              <b className="font-semibold">{d.month ? monthLongYear(d.month) : c.due.old}</b>
                              {d.held ? <Tag tone="neu">{c.status.held}</Tag> : null}
                            </span>
                            <span className="block max-w-[260px] truncate text-xs text-muted-foreground">{d.note ?? (paise(d.paid) > 0n ? c.due.parts : c.due.notPaid)}</span>
                          </td>
                          <td className={cn(td, "text-right tabular-nums")}>{rupees(d.amount)}</td>
                          <td className={cn(td, "text-right tabular-nums", paise(d.paid) === 0n && "text-faint")}>{orDash(d.paid)}</td>
                          <td className={cn(td, "text-right font-semibold tabular-nums")}>{rupees(d.left)}</td>
                          <td className={cn(td, "pr-[18px] text-right")}>
                            <span className="inline-flex items-center gap-1">
                              {d.kind === "month" ? (
                                <button type="button" className={btn.ghostSm} onClick={() => setOpen({ kind: "slip", due: d })}>
                                  {c.due.seeSlip}
                                </button>
                              ) : can.manage && !isLocked(person) ? (
                                <RowMenu items={[paise(d.paid) === 0n && { label: c.due.change, onClick: () => setOpen({ kind: "change", due: d }) }, { label: c.due.close, onClick: () => setOpen({ kind: "close", due: d }), danger: true }]} />
                              ) : null}
                              {d.held ? (
                                can.manage && !isLocked(person) ? (
                                  <button type="button" className={btn.secSm} disabled={pending} onClick={() => release(d.id)}>
                                    {c.due.release}
                                  </button>
                                ) : null
                              ) : can.pay ? (
                                <button type="button" className={btn.secSm} onClick={() => setOpen({ kind: "pay", dues: [d] })}>
                                  {c.due.record}
                                </button>
                              ) : null}
                              {last && can.pay && ready.length > 1 ? (
                                <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]")} onClick={() => setOpen({ kind: "pay", dues: ready })}>
                                  {c.due.recordAll(rupeesOf(sum(ready.map((x) => x.left))))}
                                </button>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      );
                    }),
                  )
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {open?.kind === "settle" ? <SettlementDialog staffId={open.staffId} today={info.today} onClose={close} /> : null}
      {info.latestMonth ? <p className="mt-3 text-[12.5px] text-muted-foreground">{info.nextMonth.way === "full" ? c.due.footFull(monthLong(info.latestMonth), longDate(info.nextMonth.dueOn), monthLong(info.nextMonth.month)) : c.due.foot(monthLong(info.latestMonth), monthLong(info.nextMonth.month))}</p> : null}

      {open?.kind === "pay" ? <PayDialog targets={open.dues.map((d) => dueTarget(d, name(d)))} today={info.today} onClose={close} /> : null}
      {open?.kind === "slip" ? <SlipSheet staffId={open.due.staffId} slipId={open.due.id} today={info.today} onClose={close} /> : null}
      {open?.kind === "add" ? <OldDueDialog people={(data?.people ?? []).filter((p) => !isLocked(p))} onClose={close} /> : null}
      {open?.kind === "change" ? <OldDueDialog people={[]} due={{ ...open.due, name: name(open.due) }} onClose={close} /> : null}
      {open?.kind === "close" ? <CloseOldDueDialog due={open.due} name={name(open.due)} onClose={close} /> : null}
    </div>
  );
}
