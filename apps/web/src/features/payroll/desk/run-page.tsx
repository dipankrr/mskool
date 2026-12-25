"use client";

import { BanknoteIcon, CalendarDaysIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CoinsIcon, HourglassIcon, LockIcon, PauseIcon, PrinterIcon, TrendingDownIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { Attention, MonthSummary, NextLines, PaidBar, plusMinus, useChanged, type Concern } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, longDate, monthLong, monthLongYear, payable, rupees, rupeesOf, shortDate, slipTarget, usePayrollPrint, usePayrollScope, useSave, type DraftPerson, type PayDraft, type PayMonth } from "./data";
import { PayDialog, SalaryDialog } from "./dialogs";
import { firstNames, type PayTarget } from "./logic";
import type { ReadyInfo } from "./ready";
import { DaysCell, DaysDialog, FinaliseDialog, HoldDraftDialog, ReopenDialog, SuspendedPayDialog } from "./run-dialogs";
import { counts, figuresOf, runRows, statusOf, totalsOf, type RunRow, type RunStatus } from "./run-logic";
import { RunPanel, useFinalisePerson } from "./run-panel";
import { Card, Figure, PageHead, PersonCell, SearchBox, Seg, SlipStatus, Tag, btn, rowOpens, td, th } from "./ui";

const r = c.run;
type Tab = "all" | "look" | "toPay" | "held";
type Open = { kind: "finalise" | "reopen" } | { kind: "pay"; targets: PayTarget[] } | { kind: "salary" | "days" | "suspended" | "hold"; row: RunRow };

/** The total row at the foot of a month's table. */
export const foot = "[&>td]:border-t [&>td]:border-t-line-strong [&>td]:bg-sunk [&>td]:px-3.5 [&>td]:py-3 [&>td]:font-semibold [&>td]:whitespace-nowrap [&>td]:tabular-nums";

/** Walk the months that have pay, oldest first. */
export function MonthArrows({ months, month }: { months: readonly string[]; month: string }) {
  const router = useRouter();
  const at = months.indexOf(month);
  const go = (m: string | undefined) => m && router.replace(`/payroll/month?month=${m}`, { scroll: false });
  return (
    <span className="flex gap-0.5">
      <button type="button" className={btn.iconSm} aria-label={c.month.previous} title={c.month.previous} disabled={at <= 0} onClick={() => go(months[at - 1])}>
        <ChevronLeftIcon aria-hidden />
      </button>
      <button type="button" className={btn.iconSm} aria-label={c.month.next} title={c.month.next} disabled={at < 0 || at >= months.length - 1} onClick={() => go(months[at + 1])}>
        <ChevronRightIcon aria-hidden />
      </button>
    </span>
  );
}

/**
 * A month of full payroll on one page: a draft that follows attendance,
 * leave and salaries, what needs fixing, then finalised and paid.
 */
export function RunBody({ info, data, stale }: { info: ReadyInfo; data: PayMonth; stale: boolean }) {
  const { can } = usePayrollScope();
  const { busy, printSlips } = usePayrollPrint();
  const [asked, setAsked] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const changed = useChanged(data);

  const { draft, added } = data;
  const people = useMemo(() => byId(data.people), [data.people]);
  const rows = useMemo(() => runRows(data, people), [data, people]);
  const earlier = useMemo(() => new Map(data.added && !data.isLatest ? [] : data.earlier.map((e) => [e.staffId, e.left])), [data]);
  const name = useCallback((id: string) => people.get(id)?.name ?? "", [people]);
  const closePanel = useCallback(() => setPickedId(null), []);

  const counted = rows.filter((x) => counts(x, added));
  const totals = totalsOf(counted);
  const heldRows = rows.filter((x) => x.held !== null);
  const heldTotal = totalsOf(heldRows).net;
  const toPay = data.slips.filter(payable);
  const status = (x: RunRow) => statusOf(x, data, draft);
  const needsLook = (x: RunRow) => !["ready", "slip", "held"].includes(status(x).kind);
  const q = query.trim().toLowerCase();
  const notes = useMemo(() => new Map(rows.map((x) => [x.staffId, noteOf(x, data)])), [rows, data]);
  const lookAt = rows.filter((x) => needsLook(x) || notes.get(x.staffId));
  const tabs = [
    { value: "all" as const, label: r.tabs.all },
    ...(added && toPay.length ? [{ value: "toPay" as const, label: `${r.tabs.toPay} ${toPay.length}` }] : []),
    ...(lookAt.length ? [{ value: "look" as const, label: `${r.tabs.look} ${lookAt.length}` }] : []),
    ...(heldRows.length ? [{ value: "held" as const, label: `${r.tabs.held} ${heldRows.length}` }] : []),
  ];
  // The last person of a filter can be settled while it is on.
  const tab: Tab = tabs.some((t) => t.value === asked) ? asked : "all";
  const inTab = (x: RunRow) => (tab === "held" ? x.held !== null : tab === "look" ? lookAt.includes(x) : tab === "toPay" ? Boolean(x.slip?.id && payable(x.slip)) : true);
  const shown = rows.filter((x) => inTab(x) && (!q || x.person.name.toLowerCase().includes(q)));
  const picked = rows.find((x) => x.staffId === pickedId) ?? null;
  const typed = draft?.unpaidFrom === "typed" && !added;
  const done = added && totals.net === totals.paid && !heldRows.length && !rows.some((x) => x.draft);
  const listed = totalsOf(shown.filter((x) => counts(x, added)));
  // A column nobody has anything in only pushes the others apart. Beside the panel, which lists every cut, there is room for the pay only.
  const cols: Cols = {
    typed,
    salary: !picked,
    change: !picked && rows.some((x) => x.slip && figuresOf(x.slip).change !== 0n),
    cuts: !picked && rows.some((x) => x.slip && figuresOf(x.slip).cuts !== 0n),
    // The panel has the button for the person it shows.
    pay: can.pay && toPay.length > 0 && !picked,
  };
  const next = monthLong(data.next?.month ?? info.nextMonth.month);
  const shut = data.reopen === "paid" ? r.shutPaid(next) : data.reopen === "later" && can.pay ? r.shutLater : null;

  return (
    <div className={cn("pb-24 transition-opacity", stale && "opacity-60")}>
      <PageHead
        title={
          <>
            {r.title(monthLongYear(data.month))}
            <MonthArrows months={data.months} month={data.month} />
          </>
        }
        sub={
          <>
            {!added ? (typed ? r.subTyped : r.subDraft) : done ? r.subDone : r.subFinal(longDate(data.addedOn), data.by)}
            {added && shut ? <span className="mt-0.5 block max-w-[62ch] text-[13px]">{shut}</span> : null}
          </>
        }
        right={
          added ? (
            <>
              {can.pay && data.reopen === "yes" ? (
                <button type="button" className={btn.sec} onClick={() => setOpen({ kind: "reopen" })}>
                  <Undo2Icon aria-hidden />
                  {r.reopen}
                </button>
              ) : null}
              {data.slips.length ? (
                <button type="button" className={btn.sec} disabled={busy} onClick={() => void printSlips(data.slips.map((s) => s.id))}>
                  <PrinterIcon aria-hidden />
                  {c.month.printAll}
                </button>
              ) : null}
              {can.pay && toPay.length ? (
                <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "pay", targets: toPay.map((s) => slipTarget(s, name(s.staffId))) })}>
                  <CoinsIcon aria-hidden />
                  {r.record}
                </button>
              ) : null}
            </>
          ) : draft ? (
            <FinaliseButton draft={draft} onClick={() => setOpen({ kind: "finalise" })} />
          ) : null
        }
      />

      <MonthSummary steps={[r.stages.draft, r.stages.final, r.stages.paid]} at={!added ? 0 : done ? 2 : 1}>
        <Figure
          lead
          label={added ? r.stats.left : r.stats.toPay}
          value={rupeesOf(added ? totals.net - totals.paid : totals.net)}
          sub={
            <>
              {r.stats.heldSub(added ? toPay.length : totals.people, heldRows.length, rupeesOf(heldTotal))}
              {added ? <PaidBar paid={totals.paid} net={totals.net} /> : null}
            </>
          }
        />
        <Figure label={r.stats.earned} value={rupeesOf(totals.gross)} sub={r.stats.earnedSub} />
        <Figure label={r.stats.cuts} value={rupeesOf(totals.cuts)} sub={r.stats.cutsSub} />
        {!added || data.isLatest ? <EarlierFigure data={data} /> : null}
      </MonthSummary>

      <Concerns data={data} rows={rows} changed={changed.rows} name={name} onOpen={setOpen} onPick={setPickedId} />
      {changed.dialog}
      {added && data.next?.lines.length ? <NextLines next={data.next} people={people} /> : null}

      <div className={cn("grid items-start gap-4", picked && "xl:grid-cols-[minmax(0,1fr)_372px]")}>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Seg value={tab} label={r.cols.status} onChange={setAsked} options={tabs} />
            <SearchBox value={query} onChange={setQuery} placeholder={c.month.search} className="w-56" />
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-[13.5px]">
                <thead>
                  <tr>
                    <th className={cn(th, "pl-[18px]")}>{r.cols.person}</th>
                    {typed ? <th className={cn(th, "text-right")}>{r.cols.unpaid}</th> : null}
                    {cols.salary ? <th className={cn(th, "text-right")}>{r.cols.salary}</th> : null}
                    {cols.change ? <th className={cn(th, "text-right")}>{r.cols.change}</th> : null}
                    {cols.cuts ? <th className={cn(th, "text-right")}>{r.cols.cuts}</th> : null}
                    <th className={cn(th, "text-right")}>{r.cols.net}</th>
                    <th className={cn(th, "pr-[18px] pl-6")}>{r.cols.status}</th>
                    {cols.pay ? <th className={th} /> : null}
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={3 + Object.values(cols).filter(Boolean).length} className="px-4 py-12 text-center text-muted-foreground">
                        {rows.length ? c.month.empty : c.month.emptyMonth}
                      </td>
                    </tr>
                  ) : (
                    shown.map((x) => (
                      <PersonRow
                        key={x.staffId}
                        row={x}
                        note={notes.get(x.staffId) ?? null}
                        status={status(x)}
                        month={data.month}
                        cols={cols}
                        on={x.staffId === pickedId}
                        onPick={() => setPickedId(x.staffId === pickedId ? null : x.staffId)}
                        onPay={(target) => setOpen({ kind: "pay", targets: [target] })}
                      />
                    ))
                  )}
                </tbody>
                {listed.people ? (
                  <tfoot>
                    <tr className={foot}>
                      <td className="!pl-[18px]">{r.total(listed.people)}</td>
                      {typed ? <td /> : null}
                      {cols.salary ? <td className="text-right">{rupeesOf(listed.full)}</td> : null}
                      {cols.change ? <td className="text-right">{plusMinus(listed.gross - listed.full)}</td> : null}
                      {cols.cuts ? <td className="text-right">{listed.cuts ? `−${rupeesOf(listed.cuts)}` : c.nothing}</td> : null}
                      <td className="text-right">{rupeesOf(listed.net)}</td>
                      <td />
                      {cols.pay ? <td /> : null}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
          </Card>
          <p className="mt-3 text-[12.5px] text-muted-foreground">{!added ? r.footDraft : data.isLatest ? r.footFinal(monthLong(info.nextMonth.month), longDate(info.nextMonth.dueOn)) : c.month.footOld}</p>
        </div>
        {picked ? (
          <>
            <button type="button" aria-label={r.panel.close} tabIndex={-1} className="fixed inset-0 z-30 bg-foreground/20 xl:hidden" onClick={closePanel} />
            <RunPanel row={picked} status={<StatusTag status={status(picked)} slip={picked.slip} />} data={data} today={info.today} earlier={earlier.has(picked.staffId) ? rupees(earlier.get(picked.staffId)!) : null} onClose={closePanel} />
          </>
        ) : null}
      </div>

      {open?.kind === "finalise" && draft ? <FinaliseDialog draft={draft} names={name} slips={counted.flatMap((x) => (x.slip ? [x.slip] : []))} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "reopen" ? <ReopenDialog month={data.month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "pay" ? <PayDialog targets={open.targets} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "salary" ? <SalaryDialog person={open.row.person} current={null} latestMonth={null} startMonth={data.month} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "days" && open.row.draft ? <DaysDialog person={open.row.draft} name={open.row.person.name} month={data.month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "suspended" && open.row.draft ? <SuspendedPayDialog person={open.row.draft} name={open.row.person.name} month={data.month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "hold" ? <HoldDraftDialog staffId={open.row.staffId} name={open.row.person.name} month={data.month} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

/** Why somebody's month isn't an ordinary one, so they are checked before it is paid. */
function noteOf({ staffId, person }: RunRow, data: PayMonth): string | null {
  const { leftOn, joinedOn } = person;
  if (leftOn?.startsWith(data.month)) return c.month.notes.left(shortDate(leftOn));
  if (joinedOn?.startsWith(data.month) && !joinedOn.endsWith("-01")) return c.month.notes.joined(shortDate(joinedOn));
  const raisedOn = data.usual.find((u) => u.staffId === staffId)?.raisedOn;
  return raisedOn ? r.newSalary(shortDate(raisedOn)) : null;
}

/** What is owed from months before this one, and the way to it. */
export function EarlierFigure({ data }: { data: PayMonth | undefined }) {
  const s = c.month.stats;
  return (
    <Figure
      label={s.earlier}
      value={data ? rupees(data.earlierDue) : null}
      sub={
        data?.earlierPeople ? (
          <>
            {s.earlierSub}{" "}
            <Link href="/payroll/due" className={btn.link}>
              {s.seeWho}
            </Link>
          </>
        ) : (
          s.earlierNone
        )
      }
    />
  );
}

function FinaliseButton({ draft, onClick }: { draft: PayDraft; onClick: () => void }) {
  const { can } = usePayrollScope();
  const left = [draft.toFix ? r.fixFirst(draft.toFix) : null, draft.open ? null : r.from(longDate(draft.opensOn)), !draft.toFix && draft.open && draft.ready === 0 ? r.nobodyReady : null].filter(Boolean);
  const note = can.pay ? left.join(" · ") : r.someoneElse;
  return (
    <>
      {note ? (
        <span id="finalise-note" className={cn("text-[13px] font-medium text-muted-foreground", can.pay && draft.toFix && "text-caution")}>
          {note}
        </span>
      ) : null}
      {can.pay ? (
        <button type="button" className={btn.pri} disabled={left.length > 0 || draft.ready === 0} aria-describedby={note ? "finalise-note" : undefined} onClick={onClick}>
          <LockIcon aria-hidden />
          {r.finalise(monthLong(draft.month))}
        </button>
      ) : null}
    </>
  );
}

const URGENT: readonly (DraftPerson["problem"])[] = ["mismatch", "short", "no_salary", "needs_days", "suspended", null];

/** What stops the month, what changed after it was fixed, and who it left out, each with the button that settles it. */
function Concerns({ data, rows, changed, name, onOpen, onPick }: { data: PayMonth; rows: readonly RunRow[]; changed: readonly Concern[]; name: (id: string) => string; onOpen: (o: Open) => void; onPick: (id: string) => void }) {
  const { scope, can, isLocked } = usePayrollScope();
  const count = trpc.payroll.draft.countUnmarked.useMutation();
  const { pending, save } = useSave(() => undefined);
  const { pending: finalising, finalise } = useFinalisePerson();
  const { draft, added, month } = data;
  const f = r.fix;
  const countAll = (on: boolean) => void save(() => count.mutateAsync({ ...scope, month, on }), on ? f.counted : c.settings.saved);

  const stuck = (x: RunRow, draftPerson: DraftPerson): Concern => {
    const who = x.person.name;
    const look: Record<NonNullable<DraftPerson["problem"]> | "left_out", Omit<Concern, "key" | "action"> & { button: string; run: () => void }> = {
      no_salary: { tone: "red", icon: <BanknoteIcon />, title: c.month.waiting.noSalary(who), sub: f.noSalarySub(x.person.designation ?? x.person.employeeCode), button: f.setSalary, run: () => onOpen({ kind: "salary", row: x }) },
      needs_days: { tone: "amber", icon: <CalendarDaysIcon />, title: f.needsDays(who), sub: f.needsDaysSub(rupees(draftPerson.rate)), button: f.typeDays, run: () => onOpen({ kind: "days", row: x }) },
      suspended: { tone: "grey", icon: <PauseIcon />, title: f.suspended(who), sub: f.suspendedSub, button: f.decide, run: () => onOpen({ kind: "suspended", row: x }) },
      short: { tone: "red", icon: <TrendingDownIcon />, title: f.short(who, rupees(draftPerson.short)), sub: f.shortSub, button: f.open, run: () => onPick(x.staffId) },
      // A final month has no hold for somebody it left out, so there it only opens them.
      mismatch: { tone: "red", icon: <TriangleAlertIcon />, title: f.mismatch(who), sub: f.mismatchSub(rupees(x.slip?.net), rupees(draftPerson.second)), ...(added ? { button: f.open, run: () => onPick(x.staffId) } : { button: f.hold, run: () => onOpen({ kind: "hold", row: x }) }) },
      left_out: { tone: "amber", icon: <HourglassIcon />, title: f.leftOut(who, monthLong(month)), sub: f.leftOutSub(rupees(x.slip?.net)), button: r.panel.finalise, run: () => finalise(x.staffId, month, who) },
    };
    const { button, run, ...row } = look[draftPerson.problem ?? "left_out"];
    const may = draftPerson.problem ? can.manage : can.pay;
    return {
      ...row,
      key: x.staffId,
      action:
        may && !isLocked(x.person) ? (
          <button type="button" className={btn.secSm} disabled={finalising} aria-label={`${button}: ${who}`} onClick={run}>
            {button}
          </button>
        ) : null,
    };
  };

  // Someone on hold is left out, so their problem can wait too.
  const people = rows
    .flatMap((x) => (x.held === null && x.draft && (x.draft.problem || added) ? [{ x, draft: x.draft }] : []))
    .sort((a, b) => URGENT.indexOf(a.draft.problem) - URGENT.indexOf(b.draft.problem))
    .map((p) => stuck(p.x, p.draft));
  const unmarked = !draft || added || draft.countUnmarked ? [] : draft.unmarked;
  const days = unmarked.map((d): Concern => {
    const few = firstNames(d.staffIds.map(name), 4);
    return {
      key: d.date,
      tone: "amber",
      icon: <CalendarDaysIcon />,
      title: f.unmarked(shortDate(d.date), d.staffIds.length),
      sub: f.unmarkedSub(few.more ? c.pay.andMore(few.names, few.more) : few.names),
      action: (
        <Link href={`/staff/attendance?date=${d.date}`} className={btn.secSm}>
          {f.mark}
        </Link>
      ),
    };
  });
  const all = [...people, ...changed, ...days];
  const counted = Boolean(draft?.countUnmarked) && !added;

  return (
    <>
      <Attention
        rows={all}
        right={
          days.length && can.manage ? (
            <button type="button" className={btn.secSm} disabled={pending} onClick={() => countAll(true)}>
              {f.countDays}
            </button>
          ) : null
        }
      />
      {draft && !added && rows.length && (counted || !all.length) ? (
        <p className="mb-4 flex flex-wrap items-center gap-x-1.5 px-1 text-[13px] text-muted-foreground">
          <CheckIcon className="size-4 text-positive" aria-hidden />
          {all.length ? null : <b className="font-semibold text-foreground">{f.none}</b>}
          {counted ? f.counted : draft.unpaidFrom === "attendance" ? f.allMarked : f.allTyped}
          {counted && can.manage ? (
            <button type="button" className={btn.ghostSm} disabled={pending} onClick={() => countAll(false)}>
              {f.undo}
            </button>
          ) : null}
        </p>
      ) : null}
    </>
  );
}

function StatusTag({ status, slip }: { status: RunStatus; slip: RunRow["slip"] }) {
  const s = r.status;
  switch (status.kind) {
    case "held":
      return <Tag tone="neu">{c.status.held}</Tag>;
    case "slip":
      return slip ? <SlipStatus slip={slip} /> : null;
    case "no_salary":
      return <Tag tone="cri">{s.noSalary}</Tag>;
    case "needs_days":
      return <Tag tone="cau">{s.needsDays}</Tag>;
    case "suspended":
      return <Tag tone="neu">{s.suspended}</Tag>;
    case "short":
      return <Tag tone="cri">{s.short}</Tag>;
    case "mismatch":
      return <Tag tone="cri">{s.mismatch}</Tag>;
    case "unmarked":
      return <Tag tone="cau">{s.unmarked(status.days)}</Tag>;
    case "notFinal":
      return <Tag tone="cau">{s.notFinal}</Tag>;
    default:
      return <Tag tone="pos">{s.ready}</Tag>;
  }
}

type Cols = { typed: boolean; salary: boolean; change: boolean; cuts: boolean; pay: boolean };

function PersonRow({ row, note, status, month, cols, on, onPick, onPay }: { row: RunRow; note: string | null; status: RunStatus; month: string; cols: Cols; on: boolean; onPick: () => void; onPay: (target: PayTarget) => void }) {
  const { can, isLocked } = usePayrollScope();
  const { slip, draft, person } = row;
  const f = slip ? figuresOf(slip) : null;
  const opens = rowOpens(onPick);
  const short = draft?.problem === "short";
  return (
    <tr {...opens} aria-label={person.name} aria-expanded={on} className={cn(opens.className, on && "[&>td]:!bg-primary-tint/60")}>
      <td className={cn(td, "max-w-[260px] pl-[18px]")}>
        {/* What is unusual about them comes first under the name, before the job. */}
        <PersonCell person={note ? { ...person, leftOn: null, designation: `${note} · ${person.designation ?? person.employeeCode}` } : person} />
      </td>
      {cols.typed ? (
        <td className={cn(td, "text-right")}>
          {draft && draft.problem !== "no_salary" ? <DaysCell key={`${month}|${draft.typedDays}`} person={draft} name={person.name} month={month} locked={!can.manage || isLocked(person)} /> : null}
        </td>
      ) : null}
      {f && slip ? (
        <>
          {cols.salary ? (
            <td className={cn(td, "text-right tabular-nums")}>
              {rupeesOf(f.full)}
              {slip.payKind === "daily" ? <span className="block text-xs text-muted-foreground">{c.month.byDay}</span> : null}
            </td>
          ) : null}
          {cols.change ? <td className={cn(td, "text-right tabular-nums", f.change < 0n && "text-danger", f.change > 0n && "text-positive", !f.change && "text-faint")}>{plusMinus(f.change)}</td> : null}
          {cols.cuts ? <td className={cn(td, "text-right tabular-nums", !f.cuts && "text-faint")}>{f.cuts ? `−${rupeesOf(f.cuts)}` : c.nothing}</td> : null}
          <td className={cn(td, "text-right font-semibold tabular-nums", short && "text-danger", row.held !== null && "text-muted-foreground")}>{short ? `−${rupees(draft.short)}` : rupeesOf(f.net)}</td>
        </>
      ) : (
        <>
          {cols.salary ? <td className={cn(td, "text-right text-faint")}>{draft?.rate ? `${rupees(draft.rate)} ${c.salary.day}` : draft?.problem === "no_salary" ? r.notSet : c.nothing}</td> : null}
          {cols.change ? <td className={cn(td, "text-right text-faint")}>{c.nothing}</td> : null}
          {cols.cuts ? <td className={cn(td, "text-right text-faint")}>{c.nothing}</td> : null}
          <td className={cn(td, "text-right text-faint")}>{c.nothing}</td>
        </>
      )}
      <td className={cn(td, "pr-[18px] pl-6")}>
        <StatusTag status={status} slip={slip} />
      </td>
      {cols.pay ? (
        <td className={cn(td, "pr-[18px] text-right")}>
          {slip?.id && payable(slip) ? (
            <button type="button" className={btn.secSm} aria-label={`${c.month.markPaid}: ${person.name}`} onClick={() => onPay(slipTarget({ ...slip, id: slip.id! }, person.name))}>
              {c.month.markPaid}
            </button>
          ) : null}
        </td>
      ) : null}
    </tr>
  );
}
