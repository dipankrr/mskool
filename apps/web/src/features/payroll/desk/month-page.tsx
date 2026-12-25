"use client";

import { BanknoteIcon, CalendarDaysIcon, CheckIcon, PauseIcon, PrinterIcon, TriangleAlertIcon, UserPlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { ChangedList, NextLines } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, jobLine, longDate, monthLong, monthLongYear, paise, payable, rupees, rupeesOf, shortDate, slipTarget, usePayrollPrint, usePayrollScope, useSave, type PayMonth, type PayPerson, type PaySlip, type PayWaiting } from "./data";
import { AddToMonthDialog, ChangeSlipDialog, PayDialog, SalaryDialog } from "./dialogs";
import { sum } from "./logic";
import { MonthArrows, RunBody } from "./run-page";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Card, DeskDialog, Failed, Figure, Figures, PageHead, PageSkeleton, PersonCell, SearchBox, Seg, SlipStatus, TableSkeleton, Tick, btn, orDash, rowOpens, td, th } from "./ui";

type Tab = "all" | "toPay" | "paid";
type Open =
  | { kind: "slip"; slip: PaySlip }
  | { kind: "pay"; slips: PaySlip[] }
  | { kind: "change"; slip: PaySlip }
  | { kind: "salary"; person: PayPerson }
  | { kind: "add"; waiting: PayWaiting }
  | { kind: "addNow" };

export function PayMonthPage() {
  return <PayrollReady>{(info) => <MonthBody info={info} />}</PayrollReady>;
}

/** Why this month differs from the usual pay, in two or three words. */
function noteFor(slip: PaySlip, person: PayPerson, raisedOn: string | null): string | null {
  const n = c.month.notes;
  if (slip.changeReason) return slip.changeReason;
  if (slip.payKind === "daily") return n.days(slip.days);
  if (slip.days < slip.daysInMonth) return person.leftOn?.startsWith(slip.month) ? n.left(shortDate(person.leftOn)) : person.joinedOn ? n.joined(shortDate(person.joinedOn)) : null;
  if (raisedOn) return n.raised(shortDate(raisedOn));
  return paise(slip.advance) > 0n ? n.advance : null;
}

/** A month by its address. Which page it gets depends on how that month is run, not on how the branch runs now. */
function MonthBody({ info }: { info: ReadyInfo }) {
  const { scope } = usePayrollScope();
  const asked = useSearchParams().get("month") ?? undefined;
  const page = trpc.payroll.month.useQuery({ ...scope, month: asked }, { placeholderData: (prev) => prev });
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;
  if (page.data ? page.data.way === "full" : info.settings.way === "full") {
    return page.data ? <RunBody key={page.data.month} info={info} data={page.data} stale={page.isPlaceholderData} /> : <PageSkeleton />;
  }
  return <TrackedMonth info={info} data={page.data} asked={asked} stale={page.isPlaceholderData} />;
}

function TrackedMonth({ info, data, asked, stale }: { info: ReadyInfo; data: PayMonth | undefined; asked: string | undefined; stale: boolean }) {
  const { can, isLocked } = usePayrollScope();
  const { busy, printSlips } = usePayrollPrint();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Open | null>(null);
  const month = data?.month ?? asked ?? info.latestMonth ?? info.nextMonth.month;
  useEffect(() => setPicked(new Set()), [month]);

  const people = useMemo(() => byId(data?.people ?? []), [data]);
  const usual = useMemo(() => byId(data?.usual ?? []), [data]);
  const slips = useMemo(
    () => (data?.slips ?? []).filter((s) => people.has(s.staffId)).sort((a, b) => people.get(a.staffId)!.name.localeCompare(people.get(b.staffId)!.name)),
    [data, people],
  );

  const q = query.trim().toLowerCase();
  const shown = slips.filter((s) => (tab === "all" || (tab === "paid" ? paise(s.left) === 0n : paise(s.left) > 0n)) && (!q || people.get(s.staffId)!.name.toLowerCase().includes(q)));
  const openSlips = slips.filter(payable);
  const chosen = openSlips.filter((s) => picked.has(s.id));
  const name = (staffId: string) => people.get(staffId)?.name ?? "";
  const toggle = (id: string) =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const pickable = shown.filter(payable);
  const allPicked = pickable.length > 0 && pickable.every((s) => picked.has(s.id));

  const sub = !data ? " " : !data.added ? c.month.soon(longDate(data.dueOn)) : data.byItself ? c.month.byItself(longDate(data.addedOn)) : c.month.added(longDate(data.addedOn));

  return (
    <div className={cn("pb-24 transition-opacity", stale && "opacity-60")}>
      <PageHead
        title={
          <>
            {c.month.title(monthLongYear(month))}
            <MonthArrows months={data?.months ?? []} month={month} />
          </>
        }
        sub={sub}
        right={
          data?.added ? (
            <>
              {slips.length ? (
                <button type="button" className={btn.sec} disabled={busy} onClick={() => void printSlips(slips.map((s) => s.id))}>
                  <PrinterIcon />
                  {c.month.printAll}
                </button>
              ) : null}
              {can.pay && openSlips.length ? (
                <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "pay", slips: openSlips })}>
                  <CheckIcon />
                  {c.month.markAll}
                </button>
              ) : null}
            </>
          ) : data && can.manage && `${data.month}-01` <= info.today ? (
            <button type="button" className={btn.sec} onClick={() => setOpen({ kind: "addNow" })}>
              {c.month.addNow}
            </button>
          ) : null
        }
      />

      {data && !data.added ? <SoonFigures data={data} /> : <AddedFigures data={data} slips={slips} month={month} />}

      {data?.waiting.some((w) => data.added || w.reason !== "ready") ? (
        <Waiting data={data} people={people} canManage={can.manage} onOpen={setOpen} />
      ) : null}

      {data?.added ? <ChangedList data={data} /> : null}
      {data?.next?.lines.length ? <NextLines next={data.next} people={people} /> : null}

      {data && !data.added ? (
        <SoonTable data={data} people={people} />
      ) : (
        <>
          <div className="mb-3 flex items-center gap-3">
            <Seg value={tab} label={c.month.cols.status} onChange={setTab} options={(["all", "toPay", "paid"] as const).map((v) => ({ value: v, label: c.month.tabs[v] }))} />
            <SearchBox value={query} onChange={setQuery} placeholder={c.month.search} className="w-72" />
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[13.5px]">
                <thead>
                  <tr>
                    <th className={cn(th, "w-12 pl-[18px]")}>
                      {can.pay && pickable.length ? (
                        <button type="button" role="checkbox" aria-checked={allPicked} aria-label={c.month.tabs.all} onClick={() => setPicked(allPicked ? new Set() : new Set(pickable.map((s) => s.id)))} className="block">
                          <Tick on={allPicked} partial={!allPicked && chosen.length > 0} />
                        </button>
                      ) : null}
                    </th>
                    <th className={cn(th, "pl-0")}>{c.month.cols.person}</th>
                    <th className={cn(th, "text-right")}>{c.month.cols.usual}</th>
                    <th className={cn(th, "text-right")}>{c.month.cols.this}</th>
                    <th className={cn(th, "text-right")}>{c.month.cols.paid}</th>
                    <th className={cn(th, "pl-8")}>{c.month.cols.status}</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {!data ? (
                    <TableSkeleton cols={7} />
                  ) : shown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                        {slips.length ? c.month.empty : c.month.emptyMonth}
                      </td>
                    </tr>
                  ) : (
                    shown.map((slip) => {
                      const person = people.get(slip.staffId)!;
                      const normal = usual.get(slip.staffId);
                      const note = noteFor(slip, person, normal?.raisedOn ?? null);
                      const row = rowOpens(() => setOpen({ kind: "slip", slip }));
                      return (
                        <tr key={slip.id} {...row} aria-label={person.name}>
                          <td className={cn(td, "pl-[18px]")}>
                            {can.pay && payable(slip) ? (
                              <button type="button" role="checkbox" aria-checked={picked.has(slip.id)} aria-label={person.name} onClick={() => toggle(slip.id)} className="-m-2 block p-2">
                                <Tick on={picked.has(slip.id)} />
                              </button>
                            ) : null}
                          </td>
                          <td className={cn(td, "max-w-[280px] pl-0")}>
                            <PersonCell person={person} />
                          </td>
                          <td className={cn(td, "text-right text-muted-foreground tabular-nums")}>{slip.payKind === "daily" ? <span className="text-xs">{c.month.byDay}</span> : orDash(normal?.net ?? null)}</td>
                          <td className={cn(td, "text-right")}>
                            <b className="font-semibold tabular-nums">{rupees(slip.net)}</b>
                            {note ? (
                              <span className="ml-auto block max-w-[180px] truncate text-xs text-muted-foreground" title={note}>
                                {note}
                              </span>
                            ) : null}
                          </td>
                          <td className={cn(td, "text-right tabular-nums", paise(slip.paid) === 0n && "text-faint")}>{orDash(slip.paid)}</td>
                          <td className={cn(td, "pl-8")}>
                            <SlipStatus slip={slip} />
                          </td>
                          <td className={cn(td, "pr-[18px] text-right")}>
                            <span className="inline-flex items-center gap-1">
                              {can.manage && !isLocked(person) && paise(slip.left) > 0n ? (
                                <button type="button" className={btn.ghostSm} onClick={() => setOpen({ kind: "change", slip })}>
                                  {c.month.change}
                                </button>
                              ) : null}
                              {can.pay && payable(slip) ? (
                                <button type="button" className={btn.secSm} onClick={() => setOpen({ kind: "pay", slips: [slip] })}>
                                  {c.month.markPaid}
                                </button>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
          {data ? <p className="mt-3 text-[12.5px] text-muted-foreground">{!data.isLatest ? c.month.footOld : info.nextMonth.way === "full" ? c.run.footFinal(monthLong(info.nextMonth.month), longDate(info.nextMonth.dueOn)) : c.month.foot(monthLong(info.nextMonth.month), longDate(info.nextMonth.dueOn))}</p> : null}
        </>
      )}

      {chosen.length ? (
        <div className="fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-4 rounded-[14px] bg-foreground py-2.5 pr-2.5 pl-5 text-[13.5px] text-white shadow-pop lg:ml-[122px]">
          <b className="font-semibold tabular-nums">{c.month.selected(chosen.length, rupeesOf(sum(chosen.map((s) => s.left))))}</b>
          <button type="button" className="rounded-lg px-2 py-1 font-semibold text-white/70 hover:text-white" onClick={() => setPicked(new Set())}>
            {c.month.clear}
          </button>
          <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "pay", slips: chosen })}>
            {c.month.markSelected}
          </button>
        </div>
      ) : null}

      {open?.kind === "slip" ? <SlipSheet staffId={open.slip.staffId} slipId={open.slip.id} known={{ slip: open.slip, person: people.get(open.slip.staffId) }} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "pay" ? (
        <PayDialog
          targets={open.slips.map((s) => slipTarget(s, name(s.staffId)))}
          today={info.today}
          onClose={() => {
            setOpen(null);
            setPicked(new Set());
          }}
        />
      ) : null}
      {open?.kind === "change" ? <ChangeSlipDialog slip={open.slip} name={name(open.slip.staffId)} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "salary" ? <SalaryDialog person={open.person} current={null} latestMonth={data?.added ? month : null} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "add" ? <AddToMonthDialog waiting={open.waiting} name={name(open.waiting.staffId)} month={month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "addNow" && data ? <AddNowDialog month={month} dueOn={data.dueOn} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function AddedFigures({ data, slips, month }: { data: PayMonth | undefined; slips: PaySlip[]; month: string }) {
  const net = sum(slips.map((s) => s.net));
  const paid = sum(slips.map((s) => s.paid));
  const left = net - paid;
  const open = slips.filter((s) => paise(s.left) > 0n).length;
  return (
    <Figures>
      <Figure lead label={c.month.stats.left} value={data ? rupeesOf(left) : null} sub={c.people(open)} />
      <Figure label={monthLong(month)} value={data ? rupeesOf(net) : null} sub={c.people(slips.length)} />
      <Figure
        label={c.month.stats.paid}
        value={data ? rupeesOf(paid) : null}
        sub={
          <>
            {c.month.stats.paidSub(slips.length - open)}
            <span className="mt-2 block h-1 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
              <i className="block h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${net > 0n ? Number((paid * 100n) / net) : 0}%` }} />
            </span>
          </>
        }
      />
      <Figure
        label={c.month.stats.earlier}
        value={data ? rupees(data.earlierDue) : null}
        sub={
          data && data.earlierPeople > 0 ? (
            <Link href="/payroll/due" className={btn.link}>
              {c.month.stats.seeWho}
            </Link>
          ) : (
            c.month.stats.earlierNone
          )
        }
      />
    </Figures>
  );
}

function SoonFigures({ data }: { data: PayMonth }) {
  const ready = data.waiting.filter((w) => w.reason === "ready");
  return (
    <Figures>
      <Figure lead label={c.month.stats.expected} value={rupeesOf(sum(ready.map((w) => w.net ?? "0")))} sub={c.home.soon(longDate(data.dueOn))} />
      <Figure label={c.month.stats.ready} value={String(ready.length)} sub={c.month.stats.readySub} />
      <Figure label={c.month.stats.notReady} value={String(data.waiting.length - ready.length)} sub={data.waiting.length > ready.length ? c.month.stats.notReadySub : undefined} />
      <Figure
        label={c.month.stats.earlier}
        value={rupees(data.earlierDue)}
        sub={
          data.earlierPeople ? (
            <Link href="/payroll/due" className={btn.link}>
              {c.month.stats.seeWho}
            </Link>
          ) : (
            c.month.stats.earlierNone
          )
        }
      />
    </Figures>
  );
}

/** People the month can't work out yet, each with the one thing that fixes it. */
function Waiting({ data, people, canManage, onOpen }: { data: PayMonth; people: Map<string, PayPerson>; canManage: boolean; onOpen: (o: Open) => void }) {
  const { scope, isLocked } = usePayrollScope();
  const add = trpc.payroll.addToMonth.useMutation();
  const { pending, save } = useSave(() => undefined);
  const w = c.month.waiting;
  const rows = data.waiting.filter((x) => people.has(x.staffId) && (data.added || x.reason !== "ready"));
  const look = {
    no_salary: { icon: <BanknoteIcon />, tint: "bg-danger-tint text-danger" },
    needs_days: { icon: <CalendarDaysIcon />, tint: "bg-caution-tint text-caution" },
    suspended: { icon: <PauseIcon />, tint: "bg-neutral-tint text-neutral" },
    mismatch: { icon: <TriangleAlertIcon />, tint: "bg-danger-tint text-danger" },
    ready: { icon: <UserPlusIcon />, tint: "bg-primary-tint text-primary-strong" },
  };
  const text = (x: PayWaiting, p: PayPerson): [string, string] => {
    if (x.reason === "no_salary") return [w.noSalary(p.name), p.leftOn ? w.noSalaryLeft(jobLine(p)) : jobLine(p) ? w.noSalarySub(jobLine(p)) : w.noSalaryNoJob];
    if (x.reason === "needs_days") return [w.days(p.name), data.added ? w.daysSub(rupees(x.rate), monthLong(data.month)) : w.daysSoon(rupees(x.rate))];
    if (x.reason === "suspended") return [w.suspended(p.name), w.suspendedSub];
    if (x.reason === "mismatch") return [w.mismatch(p.name), w.mismatchSub];
    return [w.ready(p.name), w.readySub(rupees(x.net))];
  };
  return (
    <Card className="mb-4">
      <h2 className="flex items-center gap-2 px-[18px] py-3.5 text-sm font-semibold">
        {data.added ? w.title : w.soonTitle}
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[11.5px] text-white tabular-nums">{rows.length}</span>
      </h2>
      <ul className="max-h-[340px] overflow-y-auto">
        {rows.map((x) => {
          const person = people.get(x.staffId)!;
          const [title, sub] = text(x, person);
          const action =
            !canManage || isLocked(person) || x.reason === "mismatch"
              ? null
              : x.reason === "no_salary"
                ? { label: w.setSalary, run: () => onOpen({ kind: "salary", person }) }
                : !data.added
                  ? null
                  : x.reason === "ready"
                    ? { label: w.add, run: () => void save(() => add.mutateAsync({ ...scope, staffId: x.staffId, month: data.month }), c.addOne.done(person.name, monthLong(data.month))) }
                    : { label: x.reason === "needs_days" ? w.typeDays : w.decide, run: () => onOpen({ kind: "add", waiting: x }) };
          return (
            <li key={x.staffId} className="flex items-center gap-3.5 border-t px-[18px] py-2.5">
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px] [&_svg]:size-[17px]", look[x.reason].tint)}>{look[x.reason].icon}</span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[13.5px] font-semibold">{title}</b>
                <span className="block truncate text-[12.5px] text-muted-foreground">{sub}</span>
              </span>
              {action ? (
                <button type="button" className={btn.secSm} disabled={pending} onClick={action.run}>
                  {action.label}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** The month that hasn't been added: who is ready and what they would get. */
function SoonTable({ data, people }: { data: PayMonth; people: Map<string, PayPerson> }) {
  const router = useRouter();
  const ready = data.waiting.filter((w) => w.reason === "ready" && people.has(w.staffId)).sort((a, b) => people.get(a.staffId)!.name.localeCompare(people.get(b.staffId)!.name));
  if (!ready.length) return null;
  const usual = byId(data.usual);
  return (
    <Card className="overflow-hidden">
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={cn(th, "pl-[18px]")}>{c.month.cols.person}</th>
            <th className={cn(th, "text-right")}>{c.month.cols.usual}</th>
            <th className={cn(th, "pr-[18px] text-right")}>{c.month.cols.expected}</th>
          </tr>
        </thead>
        <tbody>
          {ready.map((w) => {
            const person = people.get(w.staffId)!;
            return (
              <tr key={w.staffId} {...rowOpens(() => router.push(`/payroll/salaries/${w.staffId}`))}>
                <td className={cn(td, "pl-[18px]")}>
                  <PersonCell person={person} />
                </td>
                <td className={cn(td, "text-right text-muted-foreground tabular-nums")}>{orDash(usual.get(w.staffId)?.net ?? null)}</td>
                <td className={cn(td, "pr-[18px] text-right font-semibold tabular-nums")}>{rupees(w.net)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function AddNowDialog({ month, dueOn, onClose }: { month: string; dueOn: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const add = trpc.payroll.addMonth.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <DeskDialog
      title={c.month.addNowTitle(monthLong(month))}
      body={c.month.addNowBody(longDate(dueOn))}
      confirm={c.month.addNow}
      pending={pending}
      onClose={onClose}
      onSubmit={() => void save(() => add.mutateAsync({ ...scope, month }), (r) => c.month.addNowDone(monthLong(month), r.people))}
    />
  );
}
