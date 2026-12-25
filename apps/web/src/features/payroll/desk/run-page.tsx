"use client";

import { BanknoteIcon, CalendarDaysIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CoinsIcon, LockIcon, PauseIcon, PrinterIcon, TrendingDownIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, type ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { ChangedList } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, longDate, monthLong, monthLongYear, payable, rupees, rupeesOf, shortDate, slipTarget, usePayrollPrint, usePayrollScope, useSave, type DraftPerson, type PayDraft, type PayMonth, type PayPerson } from "./data";
import { PayDialog, SalaryDialog } from "./dialogs";
import { firstNames, signed } from "./logic";
import type { ReadyInfo } from "./ready";
import { DaysCell, DaysDialog, FinaliseDialog, HoldDraftDialog, ReopenDialog, SuspendedPayDialog } from "./run-dialogs";
import { counts, figuresOf, runRows, statusOf, totalsOf, type RunRow, type RunStatus } from "./run-logic";
import { RunPanel } from "./run-panel";
import { Card, Figure, Figures, PageHead, PersonCell, SearchBox, Seg, SlipStatus, Tag, btn, rowOpens, td, th } from "./ui";

const r = c.run;
type Tab = "all" | "look" | "toPay" | "held";
type Open = { kind: "finalise" | "reopen" | "pay" } | { kind: "salary" | "days" | "suspended" | "hold"; row: RunRow };

/** Walk the months that have pay, oldest first. */
export function MonthArrows({ months, month }: { months: readonly string[]; month: string }) {
  const router = useRouter();
  const at = months.indexOf(month);
  const go = (m: string | undefined) => m && router.replace(`/payroll/month?month=${m}`, { scroll: false });
  return (
    <span className="flex gap-0.5">
      <button type="button" className={btn.iconSm} aria-label={c.month.previous} title={c.month.previous} disabled={at <= 0} onClick={() => go(months[at - 1])}>
        <ChevronLeftIcon />
      </button>
      <button type="button" className={btn.iconSm} aria-label={c.month.next} title={c.month.next} disabled={at < 0 || at >= months.length - 1} onClick={() => go(months[at + 1])}>
        <ChevronRightIcon />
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
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

  const { draft, added } = data;
  const month = monthLong(data.month);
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
  const inTab = (x: RunRow) => (tab === "held" ? x.held !== null : tab === "look" ? needsLook(x) : tab === "toPay" ? Boolean(x.slip?.id && payable(x.slip)) : true);
  const shown = rows.filter((x) => inTab(x) && (!q || x.person.name.toLowerCase().includes(q)));
  const picked = rows.find((x) => x.staffId === pickedId) ?? null;
  const typed = draft?.unpaidFrom === "typed" && !added;
  const tabs: Tab[] = added ? ["all", "toPay", "held"] : ["all", "look", "held"];
  const done = added && totals.net === totals.paid && !heldRows.length;

  return (
    <div className={cn("pb-24 transition-opacity", stale && "opacity-60")}>
      <PageHead
        title={
          <>
            {r.title(monthLongYear(data.month))}
            <MonthArrows months={data.months} month={data.month} />
          </>
        }
        sub={!added ? (typed ? r.subTyped : r.subDraft) : done ? r.subDone : r.subFinal(longDate(data.addedOn), data.by)}
        right={
          added ? (
            <>
              {can.pay && data.reopen !== null ? (
                <button
                  type="button"
                  className={btn.sec}
                  disabled={data.reopen !== "yes"}
                  title={data.reopen === "paid" ? r.reopenPaid(monthLong(data.next?.month ?? info.nextMonth.month)) : data.reopen === "later" ? r.reopenLater : undefined}
                  onClick={() => setOpen({ kind: "reopen" })}
                >
                  <Undo2Icon />
                  {r.reopen}
                </button>
              ) : null}
              {data.slips.length ? (
                <button type="button" className={btn.sec} disabled={busy} onClick={() => void printSlips(data.slips.map((s) => s.id))}>
                  <PrinterIcon />
                  {c.month.printAll}
                </button>
              ) : null}
              {can.pay && toPay.length ? (
                <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "pay" })}>
                  <CoinsIcon />
                  {r.record}
                </button>
              ) : null}
            </>
          ) : draft ? (
            <FinaliseButton draft={draft} onClick={() => setOpen({ kind: "finalise" })} />
          ) : null
        }
      />

      <Stages data={data} toFix={draft?.toFix ?? 0} net={totals.net} paid={totals.paid} done={done} />

      <Figures>
        <Figure
          lead
          label={added ? r.stats.left : r.stats.toPay}
          value={rupeesOf(added ? totals.net - totals.paid : totals.net)}
          sub={r.stats.heldSub(added ? toPay.length : totals.people, heldRows.length, rupeesOf(heldTotal))}
        />
        <Figure label={r.stats.earned} value={rupeesOf(totals.gross)} sub={r.stats.earnedSub} />
        <Figure label={r.stats.cuts} value={rupeesOf(totals.cuts)} sub={r.stats.cutsSub} />
        {added ? (
          <Figure label={r.stats.paid} value={rupeesOf(totals.paid)} sub={r.stats.paidSub(data.payments.filter((p) => !p.cancelled).length)} />
        ) : (
          <Figure
            label={r.stats.earlier}
            value={rupees(data.earlierDue)}
            sub={
              data.earlierPeople ? (
                <>
                  {r.stats.earlierSub}{" "}
                  <Link href="/payroll/due" className={btn.link}>
                    {c.month.stats.seeWho}
                  </Link>
                </>
              ) : (
                c.month.stats.earlierNone
              )
            }
          />
        )}
      </Figures>

      {draft && !added ? <FixList draft={draft} rows={rows} name={name} onOpen={setOpen} onPick={setPickedId} /> : null}
      <ChangedList data={data} />
      {added && data.reopen === "paid" && data.next ? (
        <Strip icon={<LockIcon />}>
          <b className="font-semibold">{r.lockPaid(month)}</b> {r.lockPaidSub(monthLong(data.next.month))}
        </Strip>
      ) : null}
      {added && data.next?.lines.length ? <NextLines next={data.next} people={people} /> : null}

      <div className={cn("grid items-start gap-4", picked && "xl:grid-cols-[minmax(0,1fr)_372px]")}>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Seg
              value={tabs.includes(tab) ? tab : "all"}
              label={r.cols.status}
              onChange={setTab}
              options={tabs.map((v) => ({ value: v, label: [r.tabs[v], v === "look" ? rows.filter(needsLook).length : v === "held" ? heldRows.length : null].filter((x) => x !== null).join(" ") }))}
            />
            <SearchBox value={query} onChange={setQuery} placeholder={c.month.search} className="w-56" />
            <WorthALook rows={rows} data={data} onPick={setPickedId} />
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className={cn("w-full border-separate border-spacing-0 text-[13.5px]", picked ? "min-w-[700px]" : "min-w-[860px]")}>
                <thead>
                  <tr>
                    <th className={cn(th, "pl-[18px]")}>{r.cols.person}</th>
                    {typed ? <th className={cn(th, "text-right")}>{r.cols.unpaid}</th> : null}
                    <th className={cn(th, "text-right")}>{r.cols.salary}</th>
                    <th className={cn(th, "text-right")}>{r.cols.change}</th>
                    <th className={cn(th, "text-right")}>{r.cols.cuts}</th>
                    <th className={cn(th, "text-right")}>{r.cols.net}</th>
                    <th className={cn(th, "pr-[18px] pl-6")}>{r.cols.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={typed ? 7 : 6} className="px-4 py-12 text-center text-muted-foreground">
                        {rows.length ? c.month.empty : c.month.emptyMonth}
                      </td>
                    </tr>
                  ) : (
                    shown.map((x) => (
                      <PersonRow key={x.staffId} row={x} status={status(x)} month={data.month} typed={typed} on={x.staffId === pickedId} onPick={() => setPickedId(x.staffId === pickedId ? null : x.staffId)} />
                    ))
                  )}
                </tbody>
                {counted.length ? (
                  <tfoot>
                    <tr className="[&>td]:border-t [&>td]:border-t-line-strong [&>td]:bg-sunk [&>td]:px-3.5 [&>td]:py-3 [&>td]:font-semibold [&>td]:tabular-nums">
                      <td className="!pl-[18px]">{r.total(totals.people)}</td>
                      {typed ? <td /> : null}
                      <td className="text-right">{rupeesOf(totals.full)}</td>
                      <td className="text-right">{plusMinus(totals.gross - totals.full)}</td>
                      <td className="text-right">{totals.cuts ? `−${rupeesOf(totals.cuts)}` : c.nothing}</td>
                      <td className="text-right">{rupeesOf(totals.net)}</td>
                      <td />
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
            <RunPanel row={picked} data={data} today={info.today} earlier={earlier.has(picked.staffId) ? rupees(earlier.get(picked.staffId)!) : null} onClose={closePanel} />
          </>
        ) : null}
      </div>

      {open?.kind === "finalise" && draft ? <FinaliseDialog draft={draft} names={name} slips={counted.flatMap((x) => (x.slip ? [x.slip] : []))} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "reopen" ? <ReopenDialog month={data.month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "pay" ? <PayDialog targets={toPay.map((s) => slipTarget(s, name(s.staffId)))} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "salary" ? <SalaryDialog person={open.row.person} current={null} latestMonth={null} startMonth={data.month} today={info.today} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "days" && open.row.draft ? <DaysDialog person={open.row.draft} name={open.row.person.name} month={data.month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "suspended" && open.row.draft ? <SuspendedPayDialog person={open.row.draft} name={open.row.person.name} month={data.month} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "hold" ? <HoldDraftDialog staffId={open.row.staffId} name={open.row.person.name} month={data.month} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

const plusMinus = (n: bigint) => (n === 0n ? c.nothing : n > 0n ? `+${rupeesOf(n)}` : `−${rupeesOf(-n)}`);

function FinaliseButton({ draft, onClick }: { draft: PayDraft; onClick: () => void }) {
  const { can } = usePayrollScope();
  const note = !can.pay ? r.someoneElse : draft.toFix ? r.fixFirst(draft.toFix) : !draft.open ? r.from(longDate(draft.opensOn)) : null;
  return (
    <>
      {note ? <span className="text-[13px] text-muted-foreground">{note}</span> : null}
      {can.pay ? (
        <button type="button" className={btn.pri} disabled={Boolean(note) || draft.ready === 0} onClick={onClick}>
          <LockIcon />
          {r.finalise(monthLong(draft.month))}
        </button>
      ) : null}
    </>
  );
}

/** Draft, Finalised, Paid: where the month is, and what moves it on. */
function Stages({ data, toFix, net, paid, done }: { data: PayMonth; toFix: number; net: bigint; paid: bigint; done: boolean }) {
  const at = !data.added ? 0 : done ? 3 : 2;
  const s = r.stages;
  const steps = [
    [s.draft, at > 0 ? s.draftDone : toFix || data.draft?.open ? s.draftNow : s.draftEarly],
    [s.final, at > 1 ? s.finalDone : data.draft?.unpaidFrom === "typed" ? s.finalNextTyped : s.finalNext],
    [s.paid, at === 3 ? s.paidDone : at === 2 && paid > 0n ? s.paidNow(rupeesOf(paid), rupeesOf(net)) : s.paidNext],
  ] as const;
  return (
    <ol className="mb-4 grid gap-px overflow-hidden rounded-[14px] border bg-border sm:grid-cols-3">
      {steps.map(([title, sub], i) => {
        const was = i < at;
        const on = i === at;
        return (
          <li key={title} aria-current={on ? "step" : undefined} className={cn("flex items-center gap-3 bg-card px-[18px] py-3", on && "bg-[color-mix(in_srgb,var(--primary-tint)_55%,white)]")}>
            <span className={cn("grid size-6 shrink-0 place-items-center rounded-full bg-neutral-tint text-xs font-semibold text-muted-foreground", (was || on) && "bg-primary text-white")}>
              {was ? <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden /> : i + 1}
            </span>
            <span className="min-w-0">
              <b className={cn("block text-[13.5px] font-semibold", !was && !on && "text-muted-foreground")}>{title}</b>
              <span className="block truncate text-xs text-muted-foreground">{sub}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Strip({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="mb-4 flex items-center gap-3 px-[18px] py-2.5 text-[13.5px]">
      <span className="text-muted-foreground [&_svg]:size-[17px]">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </Card>
  );
}

const DAYS_SHOWN = 2;
const TINT = { red: "bg-danger-tint text-danger", amber: "bg-caution-tint text-caution", grey: "bg-neutral-tint text-neutral" };

/** Only what stops the month from being finalised, each with the button that settles it. */
function FixList({ draft, rows, name, onOpen, onPick }: { draft: PayDraft; rows: readonly RunRow[]; name: (id: string) => string; onOpen: (o: Open) => void; onPick: (id: string) => void }) {
  const { scope, can, isLocked } = usePayrollScope();
  const count = trpc.payroll.draft.countUnmarked.useMutation();
  const { pending, save } = useSave(() => undefined);
  const [allDays, setAllDays] = useState(false);
  const f = r.fix;
  const countAll = (on: boolean) => void save(() => count.mutateAsync({ ...scope, month: draft.month, on }), on ? f.counted : c.settings.saved);
  // Someone on hold is left out, so their problem can wait too.
  const stuck = rows.filter((x) => x.held === null && x.draft?.problem);
  const days = draft.countUnmarked ? [] : draft.unmarked;
  // Half a month nobody marked is one job, not fifteen rows above everything else.
  const shownDays = allDays || days.length <= DAYS_SHOWN + 1 ? days : days.slice(0, DAYS_SHOWN);

  if (!draft.toFix) {
    if (!rows.length) return null;
    return (
      <Strip
        icon={<CheckIcon className="text-positive" />}
        action={
          draft.countUnmarked && can.manage ? (
            <button type="button" className={btn.ghostSm} disabled={pending} onClick={() => countAll(false)}>
              {f.undo}
            </button>
          ) : null
        }
      >
        <b className="font-semibold">{f.none}</b> <span className="text-muted-foreground">{draft.countUnmarked ? f.counted : draft.unpaidFrom === "attendance" ? f.allMarked : f.allTyped}</span>
      </Strip>
    );
  }

  const stuckRow = (x: RunRow) => {
    const draftPerson = x.draft!;
    const who = x.person.name;
    const act = can.manage && !isLocked(x.person);
    const look: Record<NonNullable<DraftPerson["problem"]>, { tone: keyof typeof TINT; icon: ReactNode; title: string; sub: string; button: string; run: () => void }> = {
      no_salary: { tone: "red", icon: <BanknoteIcon />, title: c.month.waiting.noSalary(who), sub: f.noSalarySub(x.person.designation ?? x.person.employeeCode), button: f.setSalary, run: () => onOpen({ kind: "salary", row: x }) },
      needs_days: { tone: "amber", icon: <CalendarDaysIcon />, title: f.needsDays(who), sub: f.needsDaysSub(rupees(draftPerson.rate)), button: f.typeDays, run: () => onOpen({ kind: "days", row: x }) },
      suspended: { tone: "grey", icon: <PauseIcon />, title: f.suspended(who), sub: f.suspendedSub, button: f.decide, run: () => onOpen({ kind: "suspended", row: x }) },
      short: { tone: "red", icon: <TrendingDownIcon />, title: f.short(who, rupees(draftPerson.short)), sub: f.shortSub, button: f.open, run: () => onPick(x.staffId) },
    };
    const { button, run, ...row } = look[draftPerson.problem!];
    return (
      <FixRow key={x.staffId} {...row}>
        {act ? (
          <>
            <button type="button" className={btn.ghostSm} onClick={() => onOpen({ kind: "hold", row: x })}>
              {f.hold}
            </button>
            <button type="button" className={btn.secSm} onClick={run}>
              {button}
            </button>
          </>
        ) : null}
      </FixRow>
    );
  };

  return (
    <Card className="mb-4 overflow-hidden">
      <h2 className="flex min-h-[50px] items-center gap-2 px-[18px] text-sm font-semibold">
        {f.title}
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[11.5px] text-white tabular-nums">{draft.toFix}</span>
        {days.length && can.manage ? (
          <button type="button" className={cn(btn.secSm, "ml-auto")} disabled={pending} onClick={() => countAll(true)}>
            {days.length > 1 ? f.countAll : f.count}
          </button>
        ) : null}
      </h2>
      <ul className="max-h-[320px] overflow-y-auto">
        {shownDays.map((d) => {
          const few = firstNames(d.staffIds.map(name), 4);
          return (
            <FixRow key={d.date} tone="amber" icon={<CalendarDaysIcon />} title={f.unmarked(shortDate(d.date), d.staffIds.length)} sub={f.unmarkedSub(few.more ? c.pay.andMore(few.names, few.more) : few.names)}>
              <Link href={`/staff/attendance?date=${d.date}`} className={btn.secSm}>
                {f.mark}
              </Link>
            </FixRow>
          );
        })}
        {shownDays.length < days.length ? (
          <FixRow tone="amber" icon={<CalendarDaysIcon />} title={f.moreDays(days.length - shownDays.length)} sub={f.moreDaysSub}>
            <button type="button" className={btn.secSm} onClick={() => setAllDays(true)}>
              {f.seeDays}
            </button>
          </FixRow>
        ) : null}
        {stuck.map(stuckRow)}
      </ul>
    </Card>
  );
}

function FixRow({ tone, icon, title, sub, children }: { tone: keyof typeof TINT; icon: ReactNode; title: string; sub: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-t px-[18px] py-2.5">
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px] [&_svg]:size-[17px]", TINT[tone])}>{icon}</span>
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[13.5px] font-semibold">{title}</b>
        <span className="block truncate text-[12.5px] text-muted-foreground">{sub}</span>
      </span>
      {children}
    </li>
  );
}

/** Corrections this month made that the next one will pay. */
function NextLines({ next, people }: { next: NonNullable<PayMonth["next"]>; people: ReadonlyMap<string, PayPerson> }) {
  const { scope, can, isLocked } = usePayrollScope();
  const remove = trpc.payroll.draft.removeLine.useMutation();
  const { pending, save } = useSave(() => undefined);
  return (
    <Card className="mb-4 overflow-hidden">
      <h2 className="px-[18px] py-3 text-sm font-semibold">{r.waitingFor(monthLong(next.month))}</h2>
      <ul>
        {next.lines.map((l) => {
          const person = people.get(l.staffId);
          if (!person) return null;
          return (
            <li key={l.id} className="flex items-center gap-3 border-t px-[18px] py-2 text-[13.5px]">
              <b className="font-semibold">{person.name}</b>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{l.label}</span>
              <b className="font-semibold tabular-nums">{plusMinus(signed(l.amount))}</b>
              {can.manage && !isLocked(person) ? (
                <button type="button" className={btn.ghostSm} disabled={pending} onClick={() => void save(() => remove.mutateAsync({ ...scope, lineId: l.id }), c.line.removed)}>
                  {r.remove}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** The few people whose month isn't an ordinary one, so they are checked before it is final. */
function WorthALook({ rows, data, onPick }: { rows: readonly RunRow[]; data: PayMonth; onPick: (id: string) => void }) {
  const raised = new Map(data.usual.map((u) => [u.staffId, u.raisedOn]));
  const found = rows.flatMap((x) => {
    const { name, leftOn, joinedOn } = x.person;
    const raisedOn = raised.get(x.staffId);
    const text = leftOn?.startsWith(data.month)
      ? r.lookLeft(name, shortDate(leftOn))
      : joinedOn?.startsWith(data.month) && !joinedOn.endsWith("-01")
        ? r.lookJoined(name, shortDate(joinedOn))
        : raisedOn
          ? r.lookRaise(name, shortDate(raisedOn))
          : null;
    return text ? [{ id: x.staffId, text }] : [];
  });
  if (!found.length) return null;
  return (
    <span className="min-w-0 text-[13px] text-muted-foreground">
      {r.look}{" "}
      {found.slice(0, 3).map((x, i) => (
        <span key={x.id}>
          {i ? ", " : ""}
          <button type="button" className={btn.link} onClick={() => onPick(x.id)}>
            {x.text}
          </button>
        </span>
      ))}
      {found.length > 3 ? ` ${c.home.more(found.length - 3)}` : null}
    </span>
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
    case "unmarked":
      return <Tag tone="cau">{s.unmarked(status.days)}</Tag>;
    case "notFinal":
      return <Tag tone="cau">{s.notFinal}</Tag>;
    default:
      return <Tag tone="pos">{s.ready}</Tag>;
  }
}

function PersonRow({ row, status, month, typed, on, onPick }: { row: RunRow; status: RunStatus; month: string; typed: boolean; on: boolean; onPick: () => void }) {
  const { can, isLocked } = usePayrollScope();
  const { slip, draft, person } = row;
  const f = slip ? figuresOf(slip) : null;
  const opens = rowOpens(onPick);
  const short = draft?.problem === "short";
  return (
    <tr {...opens} aria-label={person.name} aria-expanded={on} className={cn(opens.className, on && "[&>td]:!bg-primary-tint/60")}>
      <td className={cn(td, "max-w-[260px] pl-[18px]")}>
        <PersonCell person={person} />
      </td>
      {typed ? (
        <td className={cn(td, "text-right")}>
          {draft && draft.problem !== "no_salary" ? <DaysCell key={`${month}|${draft.typedDays}`} person={draft} name={person.name} month={month} locked={!can.manage || isLocked(person)} /> : null}
        </td>
      ) : null}
      {f && slip ? (
        <>
          <td className={cn(td, "text-right tabular-nums")}>
            {rupeesOf(f.full)}
            {slip.payKind === "daily" ? <span className="block text-xs text-muted-foreground">{c.month.byDay}</span> : null}
          </td>
          <td className={cn(td, "text-right tabular-nums", f.change < 0n && "text-danger", f.change > 0n && "text-positive", !f.change && "text-faint")}>{plusMinus(f.change)}</td>
          <td className={cn(td, "text-right tabular-nums", !f.cuts && "text-faint")}>{f.cuts ? `−${rupeesOf(f.cuts)}` : c.nothing}</td>
          <td className={cn(td, "text-right font-semibold tabular-nums", short && "text-danger", row.held !== null && "text-muted-foreground")}>{short ? `−${rupees(draft.short)}` : rupeesOf(f.net)}</td>
        </>
      ) : (
        <>
          <td className={cn(td, "text-right text-faint")}>{draft?.rate ? `${rupees(draft.rate)} ${c.salary.day}` : draft?.problem === "no_salary" ? r.notSet : c.nothing}</td>
          <td className={cn(td, "text-right text-faint")}>{c.nothing}</td>
          <td className={cn(td, "text-right text-faint")}>{c.nothing}</td>
          <td className={cn(td, "text-right text-faint")}>{c.nothing}</td>
        </>
      )}
      <td className={cn(td, "pr-[18px] pl-6")}>
        <StatusTag status={status} slip={slip} />
      </td>
    </tr>
  );
}
