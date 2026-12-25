"use client";

import { BookTextIcon, DownloadIcon, UserMinusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { downloadText, monthShort, toCsv } from "@/features/fees/desk/format";
import { formatMoneyPlain, fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, jobLine, longDate, monthLong, monthLongYear, paise, rupees, rupeesOf, shortDate, usePayrollScope, type DraftPerson, type PayDue, type PayPerson, type PayrollHome, type PaySlip } from "./data";
import { monthsOfYear, slipFigure, sum, type YearView } from "./logic";
import { SettlementDialog } from "./paper";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Card, Failed, Notice, PageHead, PageSkeleton, Seg, Tag, Tick, btn } from "./ui";

/** "30,050": the grid says "in rupees" once instead of on every cell. */
const bare = (amount: bigint) => formatMoneyPlain(fromPaise(amount)).replace(/\.00$/, "");

export function PayrollHomePage() {
  return <PayrollReady>{(info) => <HomeBody info={info} />}</PayrollReady>;
}

function HomeBody({ info }: { info: ReadyInfo }) {
  const { scope } = usePayrollScope();
  const [year, setYear] = useState<number>();
  const home = trpc.payroll.home.useQuery({ ...scope, year }, { placeholderData: (prev) => prev });
  const [slip, setSlip] = useState<PaySlip | null>(null);
  const [settling, setSettling] = useState<string | null>(null);
  if (home.error && !home.data) return <Failed onRetry={() => void home.refetch()} />;
  const data = home.data;
  if (!data) return <PageSkeleton />;
  return (
    <div className="pb-12">
      <PageHead
        title={c.home.title}
        sub={c.home.sub}
        right={
          <Link href="/payroll/ledger" className={btn.sec}>
            <BookTextIcon />
            {c.home.ledger}
          </Link>
        }
      />
      <div className="mb-4 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        {data.draft && (data.draft.open || !data.latest) ? <DraftCard draft={data.draft} people={data.people} /> : data.latest ? <LatestCard latest={data.latest} /> : <SoonCard info={info} />}
        <DueCard data={data} />
      </div>
      <Leavers data={data} onOpen={setSettling} />
      <div className={cn("transition-opacity", home.isPlaceholderData && "opacity-60")}>
        <YearGrid data={data} firstMonth={info.settings.firstMonth} onYear={setYear} onSlip={setSlip} />
      </div>
      {slip ? <SlipSheet staffId={slip.staffId} slipId={slip.id} known={{ slip, person: data.people.find((p) => p.staffId === slip.staffId) }} today={info.today} onClose={() => setSlip(null)} /> : null}
      {settling ? <SettlementDialog staffId={settling} today={info.today} onClose={() => setSettling(null)} /> : null}
    </div>
  );
}

const bigClass = "mt-1 font-heading text-[44px] leading-[1.1] font-medium tracking-[-0.02em] tabular-nums";
const footClass = "flex min-h-[61px] items-center gap-3 border-t px-[18px] py-3 text-[13px] text-muted-foreground";

function LatestCard({ latest }: { latest: NonNullable<PayrollHome["latest"]> }) {
  const net = paise(latest.net);
  const paid = paise(latest.paid);
  const left = net - paid;
  const done = left === 0n;
  const href = `/payroll/month?month=${latest.month}`;
  return (
    <Card className="flex flex-col">
      <div className="flex-1 px-[18px] pt-4 pb-5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{monthLongYear(latest.month)}</h2>
          <Tag tone={done ? "pos" : "info"}>{done ? c.home.allPaid : latest.way === "full" ? c.home.finalised : c.home.due}</Tag>
        </div>
        <div className={bigClass}>{rupeesOf(done ? net : left)}</div>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{done ? c.home.doneSub(rupeesOf(net), latest.people) : c.home.toPay(latest.people - latest.paidPeople)}</p>
        {paid > 0n && !done ? (
          <div className="mt-5">
            <div className="h-1.5 overflow-hidden rounded-full bg-neutral-tint">
              <i className="block h-full rounded-full bg-primary" style={{ width: `${Number((paid * 100n) / net)}%` }} />
            </div>
            <p className="mt-2 text-[12.5px] text-muted-foreground">{c.home.paidBar(rupeesOf(paid), rupeesOf(net))}</p>
          </div>
        ) : null}
      </div>
      <div className={footClass}>
        {latest.waiting.length || latest.leftOut ? (
          <Link href={href} className="font-semibold text-caution hover:underline">
            {latest.way === "full" ? c.home.leftOut(latest.leftOut) : c.home.waiting(latest.waiting.length)}
          </Link>
        ) : null}
        <Link href={href} className={cn(done ? btn.sec : btn.pri, "ml-auto")}>
          {done ? c.home.see : c.home.record}
        </Link>
      </div>
    </Card>
  );
}

/** Full payroll's month before it is final: what it comes to, and the first things in its way. */
function DraftCard({ draft, people }: { draft: NonNullable<PayrollHome["draft"]>; people: PayPerson[] }) {
  const names = byId(people);
  const held = draft.people.filter((p) => p.heldReason).length;
  const month = monthLong(draft.month);
  const href = `/payroll/month?month=${draft.month}`;
  const name = (id: string) => names.get(id)?.name ?? "";
  const fixes = [
    ...(draft.countUnmarked ? [] : draft.unmarked.map((d) => ({ key: d.date, text: c.home.notMarked(shortDate(d.date)), href: `/staff/attendance?date=${d.date}`, label: c.home.mark, red: false }))),
    ...draft.people.flatMap((p) => {
      if (!p.problem || p.heldReason) return [];
      const text = { no_salary: c.home.noSalary, needs_days: c.home.needsDays, suspended: c.home.suspended, short: c.home.short, mismatch: c.home.mismatch }[p.problem](name(p.staffId));
      return [{ key: p.staffId, text, href, label: c.open, red: p.problem === "no_salary" || p.problem === "short" || p.problem === "mismatch" }];
    }),
  ];
  return (
    <Card className="flex flex-col">
      <div className="flex-1 px-[18px] pt-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{monthLongYear(draft.month)}</h2>
          <Tag tone="cau">{c.home.draft}</Tag>
        </div>
        <div className={bigClass}>{rupees(draft.net)}</div>
        <p className="mt-1 pb-4 text-[13.5px] text-muted-foreground">{c.home.draftSub(draft.ready, held)}</p>
        {fixes.length ? (
          <ul className="-mx-[18px] text-[13.5px]">
            {fixes.slice(0, 3).map((x) => (
              <li key={x.key} className="flex items-center gap-2.5 border-t px-[18px] py-2">
                <i className={cn("size-2 shrink-0 rounded-full", x.red ? "bg-danger" : "bg-caution")} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{x.text}</span>
                <Link href={x.href} className={btn.link}>
                  {x.label}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className={footClass}>
        <span>{draft.toFix ? c.home.fixFirst(draft.toFix) : draft.open ? c.home.readyToFinalise : c.home.finaliseFrom(longDate(draft.opensOn))}</span>
        <Link href={href} className={cn(btn.pri, "ml-auto")}>
          {c.home.openMonth(month)}
        </Link>
      </div>
    </Card>
  );
}

/** Before the first month is added: what it will come to. */
function SoonCard({ info }: { info: ReadyInfo }) {
  const { scope } = usePayrollScope();
  const month = trpc.payroll.month.useQuery({ ...scope, month: info.nextMonth.month });
  const ready = (month.data?.waiting ?? []).filter((w) => w.reason === "ready");
  const draft = month.data?.draft;
  const rest = draft ? draft.toFix : (month.data?.waiting.length ?? 0) - ready.length;
  const full = info.settings.way === "full";
  return (
    <Card className="flex flex-col">
      <div className="flex-1 px-[18px] pt-4 pb-5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{monthLongYear(info.nextMonth.month)}</h2>
          {full ? null : <Tag tone="neu">{c.home.soon(longDate(info.nextMonth.dueOn))}</Tag>}
        </div>
        <div className={bigClass}>{draft ? rupees(draft.net) : month.data ? rupeesOf(sum(ready.map((w) => w.net ?? "0"))) : " "}</div>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{month.data ? c.home.soonSub(draft?.ready ?? ready.length) : " "}</p>
      </div>
      <div className={footClass}>
        {full ? <span>{c.home.finaliseFrom(longDate(info.nextMonth.dueOn))}</span> : rest > 0 ? <span className="font-semibold text-caution">{c.home.waiting(rest)}</span> : <span>{c.home.soonNote}</span>}
        <Link href="/payroll/month" className={cn(btn.sec, "ml-auto")}>
          {c.home.seeSoon}
        </Link>
      </div>
    </Card>
  );
}

const dueFor = (due: PayDue) => (due.month ? monthLongYear(due.month) : c.home.beforeMskool);

function DueCard({ data }: { data: PayrollHome }) {
  const people = byId(data.people);
  const total = sum(data.dues.map((d) => d.left));
  const n = new Set(data.dues.map((d) => d.staffId)).size;
  const top = data.dues.slice(0, 2);
  return (
    <Card className="flex flex-col">
      <div className="flex-1 px-[18px] pt-4">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold">{c.home.owed}</h2>
          <span className="truncate text-[12.5px] text-muted-foreground">{data.latest ? c.home.owedMeta(monthLong(data.latest.month)) : c.home.owedMetaNone}</span>
        </div>
        <div className={cn(bigClass, total > 0n && "text-caution")}>{rupeesOf(total)}</div>
        <p className="mt-1 pb-4 text-[13.5px] text-muted-foreground">{n ? c.home.owedSub(n) : c.home.owedNone}</p>
        {top.length ? (
          <ul className="-mx-[18px] text-[13.5px]">
            {top.map((d) => (
              <li key={d.id} className="flex items-baseline gap-2 border-t px-[18px] py-2">
                <b className="font-semibold">{people.get(d.staffId)?.name}</b>
                <span className="truncate text-muted-foreground">{[dueFor(d), d.held ? c.home.heldSuffix : null].filter(Boolean).join(", ")}</span>
                <b className="ml-auto font-semibold tabular-nums">{rupees(d.left)}</b>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className={footClass}>
        <span className="min-w-0">
          {paise(data.advancesOwed) > 0n ? (
            <>
              {c.home.advances(rupees(data.advancesOwed))}{" "}
              <Link href="/payroll/advances" className={btn.link}>
                {c.home.advancesLink}
              </Link>
            </>
          ) : (
            c.home.noAdvances
          )}
        </span>
        {n ? (
          <Link href="/payroll/due" className={cn(btn.sec, "ml-auto")}>
            {c.home.seeAll}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

/** Someone who left and is still owed something, the newest month included. */
function Leavers({ data, onOpen }: { data: PayrollHome; onOpen: (staffId: string) => void }) {
  const people = byId(data.people);
  return data.leavers.map(({ staffId, toPay }) => {
    const person = people.get(staffId);
    return person ? (
      <Notice
        key={staffId}
        icon={<UserMinusIcon />}
        action={
          <button type="button" className={btn.secSm} onClick={() => onOpen(staffId)}>
            {c.home.settle}
          </button>
        }
      >
        <b className="font-semibold">{c.home.leaver(person.name, shortDate(person.leftOn))}</b> {c.home.leaverOwed(rupees(toPay))}
      </Notice>
    ) : null;
  });
}

// ── The whole year ─────────────────────────────────────────────────────────

const WAIT = { no_salary: c.year.noSalary, needs_days: c.year.needsDays, suspended: c.year.suspended, ready: c.year.ready, short: c.year.short, mismatch: c.year.mismatch };
/** A figure in the grid: rupees, or days when unpaid days are shown. */
const shownAs = (view: YearView, n: bigint) => (view === "unpaid" ? (n ? String(Number(n) / 2) : c.nothing) : bare(n));
/** On hold in full payroll is never in a total (D11). */
const inTotal = (s: PaySlip) => !(s.held && s.detail);
const headCell = "border-b bg-card px-2.5 py-2 text-right align-top text-xs font-semibold text-muted-foreground";
const cell = "h-11 border-b px-1 text-right tabular-nums";

function YearGrid({ data, firstMonth, onYear, onSlip }: { data: PayrollHome; firstMonth: string; onYear: (y: number) => void; onSlip: (slip: PaySlip) => void }) {
  const router = useRouter();
  const [view, setView] = useState<YearView>("net");
  const [onlyDue, setOnlyDue] = useState(false);
  const months = useMemo(() => monthsOfYear(data.year), [data.year]);
  const at = useMemo(() => new Map(data.slips.map((s) => [`${s.staffId}|${s.month}`, s])), [data.slips]);
  const dueNow = useMemo(() => {
    const out = new Map<string, bigint>();
    for (const d of data.dues) out.set(d.staffId, (out.get(d.staffId) ?? 0n) + paise(d.left));
    return out;
  }, [data.dues]);
  const latest = data.latest?.month ?? "";
  const waiting = new Map<string, keyof typeof WAIT>(data.latest?.waiting.map((w) => [w.staffId, w.reason]) ?? []);
  const draft = data.draft;
  const drafted = byId(draft?.people ?? []);
  const anyFull = Boolean(draft) || data.slips.some((s) => s.detail);
  const views: YearView[] = anyFull ? ["net", "earned", "cuts", "unpaid"] : ["net", "earned", "cuts"];
  const figure = (list: readonly PaySlip[]) => list.filter(inTotal).reduce((n, s) => n + slipFigure(s, view), 0n);
  const people = data.people.filter((p) => !onlyDue || dueNow.has(p.staffId));
  const inMonth = (m: string) => data.slips.filter((s) => s.month === m);
  const open = (m: string) => m >= firstMonth && (m <= latest || m === draft?.month);

  const exportCsv = () => {
    const plain = (n: bigint) => (view === "unpaid" ? String(Number(n) / 2) : fromPaise(n));
    const rows = people.map((p) => [p.name, p.employeeCode, ...months.map((m) => {
      const s = at.get(`${p.staffId}|${m}`);
      return s ? plain(slipFigure(s, view)) : "";
    }), plain(figure(data.slips.filter((s) => s.staffId === p.staffId))), fromPaise(dueNow.get(p.staffId) ?? 0n)]);
    downloadText(c.year.file(data.year), toCsv([c.year.person, c.ledger.yearCode, ...months.map(monthLongYear), `${c.year.total} (${c.year.views[view]})`, c.year.dueNow], rows));
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-[18px] py-3.5">
        <h2 className="text-sm font-semibold">{c.year.title}</h2>
        {data.years.length > 1 ? (
          <Seg value={String(data.year)} label={c.year.title} onChange={(y) => onYear(Number(y))} options={data.years.map((y) => ({ value: String(y), label: c.year.name(y) }))} />
        ) : null}
        <span className="text-[12.5px] text-muted-foreground">{c.year.sub(data.year)}</span>
        <div className="ml-auto flex items-center gap-3">
          <button type="button" role="checkbox" aria-checked={onlyDue} onClick={() => setOnlyDue((x) => !x)} className="flex items-center gap-2 text-[13px]">
            <Tick on={onlyDue} />
            {c.year.onlyDue}
          </button>
          <Seg value={view} label={c.year.show} onChange={setView} options={views.map((v) => ({ value: v, label: c.year.views[v] }))} />
          <button type="button" className={btn.secSm} onClick={exportCsv}>
            <DownloadIcon />
            {c.download}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto border-t">
        <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className={cn(headCell, "sticky left-0 z-10 min-w-[180px] pl-[18px] text-left")}>{c.year.person}</th>
              {months.map((m) => {
                const slips = inMonth(m);
                const left = sum(slips.map((s) => s.left));
                const note = m === draft?.month ? c.year.draft : !slips.length ? null : left === 0n ? c.year.headPaid : m === latest ? c.year.headToPay : c.year.headDue(bare(left));
                const label = (
                  <>
                    {monthShort(m)}
                    {note ? <span className={cn("block font-medium", left > 0n && m !== latest ? "text-caution" : "text-faint")}>{note}</span> : null}
                  </>
                );
                return (
                  <th key={m} className={cn(headCell, !open(m) && "bg-sunk font-medium text-faint")}>
                    {open(m) ? (
                      <Link href={`/payroll/month?month=${m}`} className="hover:text-foreground hover:underline">
                        {label}
                      </Link>
                    ) : (
                      label
                    )}
                  </th>
                );
              })}
              <th className={cn(headCell, "pl-4")}>{c.year.total}</th>
              <th className={cn(headCell, "pr-[18px]")}>{c.year.dueNow}</th>
            </tr>
          </thead>
          <tbody>
            {people.length === 0 ? (
              <tr>
                <td colSpan={15} className="px-4 py-10 text-center text-muted-foreground">
                  {c.year.empty}
                </td>
              </tr>
            ) : (
              people.map((p) => {
                const mine = data.slips.filter((s) => s.staffId === p.staffId);
                const due = dueNow.get(p.staffId) ?? 0n;
                return (
                  <tr key={p.staffId} className="group">
                    <td className="sticky left-0 z-10 border-b bg-card pl-[18px]">
                      <button type="button" className="block max-w-[170px] text-left" onClick={() => router.push(`/payroll/ledger/${p.staffId}`)}>
                        <b className="block truncate text-[13.5px] font-semibold group-hover:underline">{p.name}</b>
                        {p.leftOn ? <span className="block text-xs text-muted-foreground">{jobLine(p)}</span> : null}
                      </button>
                    </td>
                    {months.map((m) => (
                      <td key={m} className={cn(cell, !open(m) && "border-b-transparent bg-sunk")}>
                        {m === draft?.month ? (
                          <DraftCell month={m} person={p} draft={drafted.get(p.staffId)} view={view} />
                        ) : open(m) ? <YearCell person={p} slip={at.get(`${p.staffId}|${m}`)} latest={m === latest} waiting={m === latest ? waiting.get(p.staffId) : undefined} view={view} onSlip={onSlip} /> : null}
                      </td>
                    ))}
                    <td className={cn(cell, "pr-2.5 pl-4 font-semibold", !mine.length && "text-faint")}>{mine.length ? shownAs(view, figure(mine)) : c.nothing}</td>
                    <td className={cn(cell, "pr-[18px] font-semibold", due > 0n ? "text-caution" : "text-faint")}>{due > 0n ? bare(due) : c.nothing}</td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="[&>td]:border-t [&>td]:border-t-line-strong [&>td]:bg-sunk [&>td]:py-3 [&>td]:font-semibold">
              <td className="sticky left-0 z-10 pl-[18px]">{c.year.sum}</td>
              {months.map((m) => (
                <td key={m} className="px-2.5 text-right tabular-nums">
                  {inMonth(m).length ? shownAs(view, figure(inMonth(m).filter((s) => people.some((p) => p.staffId === s.staffId)))) : null}
                </td>
              ))}
              <td className="px-2.5 text-right tabular-nums">{shownAs(view, figure(data.slips.filter((s) => people.some((p) => p.staffId === s.staffId))))}</td>
              <td className="pr-[18px] text-right tabular-nums">{bare(sum(data.dues.map((d) => d.left)))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="px-[18px] py-3 text-[12.5px] text-muted-foreground">{c.year.note(monthLongYear(firstMonth))} {anyFull ? c.year.noteFull : null}</p>
    </Card>
  );
}

/** The open month in the year grid. It opens the month, where it can still change. */
function DraftCell({ month, person, draft, view }: { month: string; person: PayPerson; draft: DraftPerson | undefined; view: YearView }) {
  if (!draft) return <span className="px-1.5 text-faint">{c.nothing}</span>;
  return (
    <Link href={`/payroll/month?month=${month}`} aria-label={`${person.name}, ${monthLongYear(month)}, ${c.year.draft}`} className={cn("block rounded-[7px] px-1.5 py-0.5 hover:bg-foreground/5", draft.problem && !draft.heldReason ? "text-xs font-semibold text-danger" : "text-muted-foreground")}>
      {draft.heldReason ? c.status.held : draft.problem ? WAIT[draft.problem] : draft.slip ? shownAs(view, slipFigure(draft.slip, view)) : c.nothing}
    </Link>
  );
}

function YearCell({ person, slip, latest, waiting, view, onSlip }: { person: PayPerson; slip: PaySlip | undefined; latest: boolean; waiting?: keyof typeof WAIT; view: YearView; onSlip: (slip: PaySlip) => void }) {
  if (!slip) {
    return waiting ? (
      <Link href="/payroll/month" className="block px-1.5 text-xs font-semibold text-danger hover:underline">
        {WAIT[waiting]}
      </Link>
    ) : (
      <span className="px-1.5 text-faint">{c.nothing}</span>
    );
  }
  const left = paise(slip.left);
  const part = paise(slip.paid) > 0n;
  const note = slip.held ? c.status.held : left === 0n ? null : latest && !part ? c.status.toPay : c.year.cellDue(bare(left));
  return (
    <button
      type="button"
      onClick={() => onSlip(slip)}
      aria-label={`${person.name}, ${monthLongYear(slip.month)}`}
      className={cn("block w-full rounded-[7px] px-1.5 py-0.5 text-right hover:bg-foreground/5", slip.held ? "bg-neutral-tint text-muted-foreground" : left > 0n && "bg-caution-tint")}
    >
      {shownAs(view, slipFigure(slip, view))}
      {note ? <span className={cn("block text-[11px] leading-[14px] font-semibold", slip.held ? "text-muted-foreground" : "text-caution")}>{note}</span> : null}
    </button>
  );
}
