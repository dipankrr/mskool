"use client";

import { BanknoteIcon, CalendarDaysIcon, CheckIcon, PauseIcon, PrinterIcon, TriangleAlertIcon, UserPlusIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { Attention, MonthSummary, NextLines, PaidBar, useChanged, type Concern } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, jobLine, longDate, monthLong, monthLongYear, paise, payable, rupees, rupeesOf, shortDate, slipTarget, usePayrollPrint, usePayrollScope, useSave, type PayMonth, type PayPerson, type PaySlip, type PayWaiting } from "./data";
import { AddToMonthDialog, ChangeSlipDialog, PayDialog, SalaryDialog } from "./dialogs";
import { sum } from "./logic";
import { EarlierFigure, MonthArrows, RunBody, foot } from "./run-page";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Card, DeskDialog, Failed, Figure, PageHead, PageSkeleton, PersonCell, SearchBox, Seg, SlipStatus, TableSkeleton, Tick, btn, orDash, rowOpens, td, th } from "./ui";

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
  const changed = useChanged(data);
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
  const listed = { net: sum(shown.map((s) => s.net)), paid: sum(shown.map((s) => s.paid)) };
  // A column nobody has anything in only pushes the others apart.
  const paidCol = slips.some((s) => paise(s.paid) > 0n);
  const cols = paidCol ? 7 : 6;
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
                  <PrinterIcon aria-hidden />
                  {c.month.printAll}
                </button>
              ) : null}
              {can.pay && openSlips.length ? (
                <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "pay", slips: openSlips })}>
                  <CheckIcon aria-hidden />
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

      <Summary data={data} slips={slips} />

      {data ? <Waiting data={data} people={people} changed={changed.rows} canManage={can.manage} onOpen={setOpen} /> : null}
      {changed.dialog}
      {data?.next?.lines.length ? <NextLines next={data.next} people={people} /> : null}

      {data && !data.added ? (
        <SoonTable data={data} people={people} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Seg value={tab} label={c.month.cols.status} onChange={setTab} options={(["all", "toPay", "paid"] as const).map((v) => ({ value: v, label: c.month.tabs[v] }))} />
            <SearchBox value={query} onChange={setQuery} placeholder={c.month.search} className="w-56" />
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-[13.5px]">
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
                    {paidCol ? <th className={cn(th, "text-right")}>{c.month.cols.paid}</th> : null}
                    <th className={cn(th, "pl-8")}>{c.month.cols.status}</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {!data ? (
                    <TableSkeleton cols={cols} />
                  ) : shown.length === 0 ? (
                    <tr>
                      <td colSpan={cols} className="px-4 py-12 text-center text-muted-foreground">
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
                          {paidCol ? <td className={cn(td, "text-right tabular-nums", paise(slip.paid) === 0n && "text-faint")}>{orDash(slip.paid)}</td> : null}
                          <td className={cn(td, "pl-8")}>
                            <SlipStatus slip={slip} />
                          </td>
                          <td className={cn(td, "pr-[18px] text-right")}>
                            <span className="inline-flex items-center gap-1">
                              {can.manage && !isLocked(person) && paise(slip.left) > 0n ? (
                                <button type="button" className={btn.ghostSm} aria-label={`${c.month.change}: ${person.name}`} onClick={() => setOpen({ kind: "change", slip })}>
                                  {c.month.change}
                                </button>
                              ) : null}
                              {can.pay && payable(slip) ? (
                                <button type="button" className={btn.secSm} aria-label={`${c.month.markPaid}: ${person.name}`} onClick={() => setOpen({ kind: "pay", slips: [slip] })}>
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
                {shown.length ? (
                  <tfoot>
                    <tr className={foot}>
                      <td />
                      <td className="!pl-0">{c.run.total(shown.length)}</td>
                      <td />
                      <td className="text-right">{rupeesOf(listed.net)}</td>
                      {paidCol ? <td className="text-right">{listed.paid ? rupeesOf(listed.paid) : c.nothing}</td> : null}
                      <td />
                      <td />
                    </tr>
                  </tfoot>
                ) : null}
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

/** Where the month stands and its few figures, before it is added and after. */
function Summary({ data, slips }: { data: PayMonth | undefined; slips: readonly PaySlip[] }) {
  const s = c.month.stats;
  const steps = [c.month.steps.soon, c.month.steps.added, c.month.steps.paid];
  if (data && !data.added) {
    const ready = data.waiting.filter((w) => w.reason === "ready");
    return (
      <MonthSummary steps={steps} at={0}>
        <Figure lead label={s.expected} value={rupeesOf(sum(ready.map((w) => w.net ?? "0")))} sub={s.expectedSub} />
        <Figure label={s.ready} value={String(ready.length)} sub={s.ofAll(data.waiting.length)} />
        <EarlierFigure data={data} />
      </MonthSummary>
    );
  }
  const net = sum(slips.map((x) => x.net));
  const paid = sum(slips.map((x) => x.paid));
  const open = slips.filter((x) => paise(x.left) > 0n).length;
  return (
    <MonthSummary steps={steps} at={!data ? -1 : slips.length && !open && !data.waiting.length ? 2 : 1}>
      <Figure
        lead
        label={s.left}
        value={data ? rupeesOf(net - paid) : null}
        sub={
          data ? (
            <>
              {c.people(open)}
              <PaidBar paid={paid} net={net} />
            </>
          ) : null
        }
      />
      <Figure label={s.full} value={data ? String(slips.length - open) : null} sub={data ? s.ofAll(slips.length) : null} />
      {!data || data.isLatest ? <EarlierFigure data={data} /> : null}
    </MonthSummary>
  );
}

const URGENT: readonly PayWaiting["reason"][] = ["mismatch", "no_salary", "needs_days", "suspended", "ready"];

/** People the month can't work out yet or left out, and pay whose days changed since, each with the one thing that fixes it. */
function Waiting({ data, people, changed, canManage, onOpen }: { data: PayMonth; people: Map<string, PayPerson>; changed: readonly Concern[]; canManage: boolean; onOpen: (o: Open) => void }) {
  const { scope, isLocked } = usePayrollScope();
  const add = trpc.payroll.addToMonth.useMutation();
  const { pending, save } = useSave(() => undefined);
  const w = c.month.waiting;
  const look: Record<PayWaiting["reason"], { icon: ReactNode; tone: Concern["tone"] }> = {
    no_salary: { icon: <BanknoteIcon />, tone: "red" },
    needs_days: { icon: <CalendarDaysIcon />, tone: "amber" },
    suspended: { icon: <PauseIcon />, tone: "grey" },
    mismatch: { icon: <TriangleAlertIcon />, tone: "red" },
    ready: { icon: <UserPlusIcon />, tone: "green" },
  };
  const text = (x: PayWaiting, p: PayPerson): [string, string] => {
    if (x.reason === "no_salary") return [w.noSalary(p.name), p.leftOn ? w.noSalaryLeft(jobLine(p)) : jobLine(p) ? w.noSalarySub(jobLine(p)) : w.noSalaryNoJob];
    if (x.reason === "needs_days") return [w.days(p.name), data.added ? w.daysSub(rupees(x.rate), monthLong(data.month)) : w.daysSoon(rupees(x.rate))];
    if (x.reason === "suspended") return [w.suspended(p.name), data.added ? w.suspendedSub : w.suspendedSoon];
    if (x.reason === "mismatch") return [w.mismatch(p.name), w.mismatchSub];
    return [w.ready(p.name), w.readySub(rupees(x.net))];
  };
  const waiting = data.waiting
    .filter((x) => people.has(x.staffId) && (data.added || x.reason !== "ready"))
    .sort((a, b) => URGENT.indexOf(a.reason) - URGENT.indexOf(b.reason))
    .map((x): Concern => {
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
      return {
        key: x.staffId,
        ...look[x.reason],
        title,
        sub,
        action: action ? (
          <button type="button" className={btn.secSm} disabled={pending} aria-label={`${action.label}: ${person.name}`} onClick={action.run}>
            {action.label}
          </button>
        ) : null,
      };
    });
  // Someone only left out can wait behind pay that is wrong.
  const late = waiting.filter((x) => x.tone === "green");
  return <Attention rows={[...waiting.filter((x) => x.tone !== "green"), ...(data.added ? changed : []), ...late]} />;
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
        <tfoot>
          <tr className={foot}>
            <td className="!pl-[18px]">{c.run.total(ready.length)}</td>
            <td />
            <td className="!pr-[18px] text-right">{rupeesOf(sum(ready.map((w) => w.net ?? "0")))}</td>
          </tr>
        </tfoot>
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
