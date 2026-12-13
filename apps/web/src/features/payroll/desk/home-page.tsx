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
import { byId, jobLine, longDate, monthLong, monthLongYear, paise, rupees, rupeesOf, shortDate, usePayrollScope, type PayDue, type PayPerson, type PayrollHome, type PaySlip } from "./data";
import { monthsOfYear, slipFigure, sum, type YearView } from "./logic";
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
        {data.latest ? <LatestCard latest={data.latest} /> : <SoonCard info={info} />}
        <DueCard data={data} />
      </div>
      <Leavers data={data} />
      <div className={cn("transition-opacity", home.isPlaceholderData && "opacity-60")}>
        <YearGrid data={data} firstMonth={info.settings.firstMonth} onYear={setYear} onSlip={setSlip} />
      </div>
      {slip ? <SlipSheet staffId={slip.staffId} slipId={slip.id} known={{ slip, person: data.people.find((p) => p.staffId === slip.staffId) }} today={info.today} onClose={() => setSlip(null)} /> : null}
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
  return (
    <Card className="flex flex-col">
      <div className="flex-1 px-[18px] pt-4 pb-5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{monthLongYear(latest.month)}</h2>
          <Tag tone={done ? "pos" : "info"}>{done ? c.home.allPaid : c.home.due}</Tag>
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
        {latest.waiting.length ? (
          <Link href="/payroll/month" className="font-semibold text-caution hover:underline">
            {c.home.waiting(latest.waiting.length)}
          </Link>
        ) : null}
        <Link href="/payroll/month" className={cn(done ? btn.sec : btn.pri, "ml-auto")}>
          {done ? c.home.see : c.home.record}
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
  const rest = (month.data?.waiting.length ?? 0) - ready.length;
  return (
    <Card className="flex flex-col">
      <div className="flex-1 px-[18px] pt-4 pb-5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{monthLongYear(info.nextMonth.month)}</h2>
          <Tag tone="neu">{c.home.soon(longDate(info.nextMonth.dueOn))}</Tag>
        </div>
        <div className={bigClass}>{month.data ? rupeesOf(sum(ready.map((w) => w.net ?? "0"))) : " "}</div>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{month.data ? c.home.soonSub(ready.length) : " "}</p>
      </div>
      <div className={footClass}>
        {rest > 0 ? <span className="font-semibold text-caution">{c.home.waiting(rest)}</span> : <span>{c.home.soonNote}</span>}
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
function Leavers({ data }: { data: PayrollHome }) {
  const owed = new Map<string, bigint>();
  const put = (id: string, n: bigint) => owed.set(id, (owed.get(id) ?? 0n) + n);
  for (const d of data.dues) put(d.staffId, paise(d.left));
  for (const s of data.slips) if (s.month === data.latest?.month) put(s.staffId, paise(s.left));
  return data.people
    .filter((p) => p.leftOn && (owed.get(p.staffId) ?? 0n) > 0n)
    .map((p) => (
      <Notice
        key={p.staffId}
        icon={<UserMinusIcon />}
        action={
          <Link href={`/payroll/ledger/${p.staffId}`} className={btn.secSm}>
            {c.home.settle}
          </Link>
        }
      >
        <b className="font-semibold">{c.home.leaver(p.name, shortDate(p.leftOn))}</b> {c.home.leaverOwed(rupeesOf(owed.get(p.staffId)!))}
      </Notice>
    ));
}

// ── The whole year ─────────────────────────────────────────────────────────

const WAIT = { no_salary: c.year.noSalary, needs_days: c.year.needsDays, suspended: c.year.suspended, ready: c.year.ready };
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
  const waiting = new Map(data.latest?.waiting.map((w) => [w.staffId, w.reason]) ?? []);
  const people = data.people.filter((p) => !onlyDue || dueNow.has(p.staffId));
  const inMonth = (m: string) => data.slips.filter((s) => s.month === m);
  const open = (m: string) => m >= firstMonth && m <= latest;

  const exportCsv = () => {
    const rows = people.map((p) => [p.name, p.employeeCode, ...months.map((m) => {
      const s = at.get(`${p.staffId}|${m}`);
      return s ? fromPaise(slipFigure(s, view)) : "";
    }), fromPaise(data.slips.filter((s) => s.staffId === p.staffId).reduce((n, s) => n + slipFigure(s, view), 0n)), fromPaise(dueNow.get(p.staffId) ?? 0n)]);
    downloadText(c.year.file(data.year), toCsv([c.year.person, "Code", ...months.map(monthLongYear), `${c.year.total} (${c.year.views[view]})`, c.year.dueNow], rows));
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
          <Seg value={view} label={c.year.show} onChange={setView} options={(["net", "earned", "cuts"] as const).map((v) => ({ value: v, label: c.year.views[v] }))} />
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
                const note = !slips.length ? null : left === 0n ? c.year.headPaid : m === latest ? c.year.headToPay : c.year.headDue(bare(left));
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
                        {open(m) ? <YearCell person={p} slip={at.get(`${p.staffId}|${m}`)} latest={m === latest} waiting={m === latest ? waiting.get(p.staffId) : undefined} view={view} onSlip={onSlip} /> : null}
                      </td>
                    ))}
                    <td className={cn(cell, "pr-2.5 pl-4 font-semibold", !mine.length && "text-faint")}>{mine.length ? bare(mine.reduce((n, s) => n + slipFigure(s, view), 0n)) : c.nothing}</td>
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
                  {inMonth(m).length ? bare(inMonth(m).filter((s) => people.some((p) => p.staffId === s.staffId)).reduce((n, s) => n + slipFigure(s, view), 0n)) : null}
                </td>
              ))}
              <td className="px-2.5 text-right tabular-nums">{bare(data.slips.filter((s) => people.some((p) => p.staffId === s.staffId)).reduce((n, s) => n + slipFigure(s, view), 0n))}</td>
              <td className="pr-[18px] text-right tabular-nums">{bare(sum(data.dues.map((d) => d.left)))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="px-[18px] py-3 text-[12.5px] text-muted-foreground">{c.year.note(monthLongYear(firstMonth))}</p>
    </Card>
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
      {bare(slipFigure(slip, view))}
      {note ? <span className={cn("block text-[11px] leading-[14px] font-semibold", slip.held ? "text-muted-foreground" : "text-caution")}>{note}</span> : null}
    </button>
  );
}
