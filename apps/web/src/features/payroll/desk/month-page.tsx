"use client";

import { PrinterIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { NextLines, useChanged } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, longDate, monthLong, paise, payable, rupees, rupeesOf, sameNames, shortDate, slipTarget, usePayrollPrint, usePayrollScope, type PayMonth, type PayPerson, type PaySlip, type PayWaiting } from "./data";
import { AddToMonthDialog, ChangeSlipDialog, PayDialog, SalaryDialog } from "./dialogs";
import { sum } from "./logic";
import { MonthHead } from "./month-head";
import { SoonMonth } from "./month-soon";
import { useWaiting } from "./month-waiting";
import { EveryonePaid, PayBox, useTicks } from "./pay-box";
import { PayrollReady, type ReadyInfo } from "./ready";
import { runCopy as t } from "./run-copy";
import { RunBody } from "./run-page";
import { EarlierLine, PaidHead, Rail, railPart } from "./run-rail";
import { EmptyRows, FixRow, Group, LinkButton, PaidCell, TickBox, Who, WorkTable, num, td, type Col } from "./run-table";
import { SlipSheet } from "./slip-sheet";
import { Failed, PageSkeleton, Seg, btn, orDash, rowOpens } from "./ui";

const m = c.month;
type Tab = "all" | "toPay" | "paid";
type Open = { kind: "slip" | "pay" | "change"; slip: PaySlip } | { kind: "salary"; person: PayPerson } | { kind: "add"; waiting: PayWaiting };

const COLS: readonly Col[] = [
  { label: m.cols.person, width: 30 },
  { label: m.cols.usual, width: 13 },
  { label: m.cols.paid, width: 16, center: true },
  { label: t.cols.why, width: 15 },
  { label: m.cols.this, width: 13 },
  { label: "", width: 13 },
];
type GroupKey = "toPay" | "paid" | "none" | "held";
const GROUPS: readonly GroupKey[] = ["toPay", "paid", "none", "held"];
const groupOf = (s: PaySlip): GroupKey => (s.held ? "held" : paise(s.net) === 0n ? "none" : paise(s.left) > 0n ? "toPay" : "paid");

export function PayMonthPage() {
  return <PayrollReady>{(info) => <MonthBody info={info} />}</PayrollReady>;
}

/** Why this month differs from the usual pay, in two or three words. */
function noteFor(slip: PaySlip, person: PayPerson, raisedOn: string | null): string | null {
  const n = m.notes;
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
  if (!page.data) return <PageSkeleton />;
  const Body = page.data.way === "full" ? RunBody : TrackedMonth;
  return <Body key={page.data.month} info={info} data={page.data} stale={page.isPlaceholderData} />;
}

/** A month of a school that only tracks payments: everyone's pay as it was added, and who has it. */
function TrackedMonth({ info, data, stale }: { info: ReadyInfo; data: PayMonth; stale: boolean }) {
  const { can, isLocked } = usePayrollScope();
  const { busy, printSlips } = usePayrollPrint();
  const [asked, setAsked] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open | null>(null);
  const ticks = useTicks();
  const changed = useChanged(data);
  const { month, added } = data;

  const people = useMemo(() => byId(data.people), [data.people]);
  const twins = useMemo(() => sameNames(data.people), [data.people]);
  const usual = useMemo(() => byId(data.usual), [data.usual]);
  const slips = useMemo(
    () => data.slips.filter((s) => people.has(s.staffId)).sort((a, b) => people.get(a.staffId)!.name.localeCompare(people.get(b.staffId)!.name)),
    [data.slips, people],
  );
  const waiting = useWaiting({ data, people, changed: changed.rows, onSalary: (person) => setOpen({ kind: "salary", person }), onAdd: (x) => setOpen({ kind: "add", waiting: x }) });

  const name = (staffId: string) => people.get(staffId)?.name ?? "";
  const q = query.trim().toLowerCase();
  const found = (who: string) => !q || who.toLowerCase().includes(q);
  const unpaid = slips.filter((s) => paise(s.left) > 0n);
  const mixed = unpaid.length > 0 && unpaid.length < slips.length;
  const tab: Tab = mixed ? asked : "all";
  const shown = slips.filter((s) => (tab === "all" || (tab === "paid" ? paise(s.left) === 0n : paise(s.left) > 0n)) && found(name(s.staffId)));
  const fixes = tab === "all" ? waiting.filter((x) => found(x.person.name)) : [];
  const net = sum(slips.map((s) => s.net));
  const paid = sum(slips.map((s) => s.paid));
  const listedPaid = sum(shown.map((s) => s.paid));

  const openSlips = slips.filter(payable);
  const canTick = can.pay && openSlips.length > 0;
  const ticked = openSlips.filter((s) => ticks.has(s.id));
  const listedToPay = shown.filter(payable).map((s) => s.id);
  const listedTicked = listedToPay.filter(ticks.has).length;
  const target = (s: PaySlip) => slipTarget(s, twins.has(s.staffId) ? `${name(s.staffId)} (${people.get(s.staffId)!.employeeCode})` : name(s.staffId));
  const done = slips.length > 0 && !unpaid.length;

  const row = (slip: PaySlip) => {
    const person = people.get(slip.staffId)!;
    const normal = usual.get(slip.staffId);
    const note = noteFor(slip, person, normal?.raisedOn ?? null);
    return (
      <tr key={slip.id} {...rowOpens(() => setOpen({ kind: "slip", slip }))} aria-label={person.name}>
        <td className={td}>
          <span className="flex items-center gap-2.5">
            {canTick && payable(slip) ? <TickBox on={ticks.has(slip.id)} label={t.tick(person.name)} onClick={() => ticks.set([slip.id], !ticks.has(slip.id))} /> : canTick ? <span className="w-[18px] shrink-0" /> : null}
            <Who person={person} twin={twins.has(slip.staffId)} />
          </span>
        </td>
        <td className={cn(num, "text-muted-foreground")}>{slip.payKind === "daily" ? <span className="text-xs">{m.byDay}</span> : orDash(normal?.net ?? null)}</td>
        <td className={cn(td, "text-center")}>
          <PaidCell slip={slip} payments={data.payments.filter((p) => p.slipId === slip.id)} canPay={can.pay && payable(slip)} />
          {can.pay && payable(slip) ? (
            <span className="mt-0.5 block">
              <LinkButton label={m.markPaid} name={person.name} onClick={() => setOpen({ kind: "pay", slip })} />
            </span>
          ) : null}
        </td>
        <td className={cn(num, "text-[12.5px] text-muted-foreground [overflow-wrap:anywhere]")}>{note ?? c.nothing}</td>
        <td className={cn(num, "text-[14px] font-semibold")}>{rupees(slip.net)}</td>
        <td className={num}>
          {can.manage && !isLocked(person) && paise(slip.left) > 0n ? (
            <button type="button" className={btn.ghostSm} aria-label={`${m.change}: ${person.name}`} onClick={() => setOpen({ kind: "change", slip })}>
              {m.change}
            </button>
          ) : null}
        </td>
      </tr>
    );
  };
  const label: Record<GroupKey, string> = { toPay: m.tabs.toPay, paid: m.tabs.paid, none: c.status.none, held: c.status.held };
  const groups = GROUPS.map((key) => ({ key, slips: shown.filter((s) => groupOf(s) === key) })).filter((g) => g.slips.length);
  const subtotal = (key: GroupKey, list: readonly PaySlip[]) => {
    if (key === "none") return null;
    const some = sum(list.map((s) => s.paid)) > 0n;
    return key === "toPay" && some ? c.status.part(rupeesOf(sum(list.map((s) => s.left)))) : rupeesOf(sum(list.map((s) => s.net)));
  };

  const state = !added ? ({ tone: "neu", text: m.steps.soon } as const) : done && !data.waiting.length ? ({ tone: "pos", text: c.home.allPaid } as const) : openSlips.length ? ({ tone: "cau", text: t.paying } as const) : ({ tone: "neu", text: m.steps.added } as const);
  const next = info.nextMonth;

  return (
    <div className={cn("pb-24 transition-opacity", stale && "opacity-60")}>
      <MonthHead
        months={data.months}
        month={month}
        state={state}
        sub={!added ? m.soon(longDate(data.dueOn)) : data.byItself ? m.byItself(longDate(data.addedOn)) : m.added(longDate(data.addedOn))}
        search={{ value: query, onChange: setQuery }}
        right={
          added && slips.length ? (
            <button type="button" className={btn.sec} disabled={busy} onClick={() => void printSlips(slips.map((s) => s.id))}>
              <PrinterIcon aria-hidden />
              {m.printAll}
            </button>
          ) : null
        }
      />
      {changed.dialog}
      {!added ? (
        <SoonMonth data={data} people={people} twins={twins} fixes={fixes} found={found} today={info.today} />
      ) : (
        <>
          {mixed ? (
            <div className="mb-3">
              <Seg value={tab} label={m.cols.status} onChange={setAsked} options={(["all", "toPay", "paid"] as const).map((v) => ({ value: v, label: m.tabs[v] }))} />
            </div>
          ) : null}
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0">
              <WorkTable
                cols={COLS}
                total={
                  shown.length ? (
                    <>
                      <td>{c.run.total(shown.length)}</td>
                      <td />
                      <td className="!text-center">{listedPaid ? rupeesOf(listedPaid) : c.nothing}</td>
                      <td />
                      <td>{rupeesOf(sum(shown.map((s) => s.net)))}</td>
                      <td />
                    </>
                  ) : null
                }
              >
                {groups.length || fixes.length ? null : <EmptyRows>{slips.length ? m.empty : m.emptyMonth}</EmptyRows>}
                {fixes.length ? (
                  <Group label={t.fix} n={fixes.length}>
                    {fixes.map((x) => (
                      <FixRow key={x.key} fix={x} twin={twins.has(x.person.staffId)} />
                    ))}
                  </Group>
                ) : null}
                {groups.map((g) => (
                  <Group
                    key={g.key}
                    label={label[g.key]}
                    n={g.slips.length}
                    sum={subtotal(g.key, g.slips)}
                    tick={g.key === "toPay" && canTick ? <TickBox on={listedTicked === listedToPay.length} partial={listedTicked > 0 && listedTicked < listedToPay.length} label={t.tickAll} onClick={() => ticks.set(listedToPay, listedTicked < listedToPay.length)} /> : null}
                  >
                    {g.slips.map(row)}
                  </Group>
                ))}
              </WorkTable>
              <p className="mt-3 text-[12.5px] text-muted-foreground">{!data.isLatest ? m.footOld : (next.way === "full" ? c.run.footFinal : m.foot)(monthLong(next.month), longDate(next.dueOn))}</p>
            </div>
            <Rail>
              <div className={railPart}>
                <PaidHead paid={paid} net={net} open={unpaid.length} full={slips.length - unpaid.length} all={slips.length} />
              </div>
              {canTick ? (
                <div className={railPart}>
                  <PayBox targets={ticked.map(target)} hidden={ticked.filter((s) => !listedToPay.includes(s.id)).length} today={info.today} />
                </div>
              ) : done ? (
                <div className={railPart}>
                  <EveryonePaid />
                </div>
              ) : null}
              {(data.isLatest && data.earlierPeople) || data.next?.lines.length ? (
                <div className={cn(railPart, "text-[13px] md:max-xl:col-span-2")}>
                  {data.isLatest ? <EarlierLine data={data} /> : null}
                  {data.next?.lines.length ? <NextLines next={data.next} people={people} /> : null}
                </div>
              ) : null}
            </Rail>
          </div>
        </>
      )}

      {open?.kind === "slip" ? <SlipSheet staffId={open.slip.staffId} slipId={open.slip.id} known={{ slip: open.slip, person: people.get(open.slip.staffId) }} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "pay" ? <PayDialog targets={[target(open.slip)]} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "change" ? <ChangeSlipDialog slip={open.slip} name={name(open.slip.staffId)} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "salary" ? <SalaryDialog person={open.person} current={null} latestMonth={added ? month : null} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "add" ? <AddToMonthDialog waiting={open.waiting} name={name(open.waiting.staffId)} month={month} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
