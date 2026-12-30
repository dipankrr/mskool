"use client";

import { CheckCircle2Icon, DownloadIcon, LockOpenIcon, PrinterIcon, UserMinusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Pager } from "@/features/fees/desk/books/common";
import { downloadText, toCsv } from "@/features/fees/desk/format";
import { errorMessage } from "@/lib/errors";
import { formatMoneyPlain, fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, dueTarget, longDate, monthLong, monthLongYear, paise, rupeesOf, sameNames, shortDate, usePayrollPrint, usePayrollScope, type LedgerLine } from "./data";
import { PayDialog } from "./dialogs";
import { signed, sum } from "./logic";
import { SettlementDialog } from "./paper";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Card, Failed, Notice, PageHead, PageSkeleton, PersonCell, SearchBox, Seg, Skeleton, TableSkeleton, btn, rowOpens, td, th } from "./ui";

type Totals = { start: string; added: string; paid: string; due: string; advance: string };
const PAGE = 50;
const t = c.ledger;

/** Signed rupees without the sign for zero: "−3,000", "+9,000", "–". */
function bare(amount: string | bigint, plus = false): string {
  const value = typeof amount === "bigint" ? amount : signed(amount);
  if (value === 0n) return c.nothing;
  const text = formatMoneyPlain(fromPaise(value < 0n ? -value : value)).replace(/\.00$/, "");
  return value < 0n ? `−${text}` : plus ? `+${text}` : text;
}
/** The same for a balance, where zero is worth reading. */
const balance = (amount: string | null) => (amount === null ? "" : signed(amount) === 0n ? "0" : bare(amount));

export function lineLabel(l: LedgerLine): string {
  const month = l.month ? monthLongYear(l.month) : "";
  if (l.kind === "month_added") return t.monthPay(month);
  if (l.kind === "month_changed") return t.monthChanged(month);
  if (l.kind === "month_reopened") return t.monthReopened(month);
  if (l.kind === "payment") return month ? t.paidFor(month) : t.paidOld;
  return t.kinds[l.kind] ?? l.kind;
}
const isPayment = (l: LedgerLine) => l.kind === "payment" || l.kind === "payment_cancelled";

/**
 * The ledger in one line: owed at the start + pay added − paid = salary due.
 * The signs sit on the joints so it reads as the sum it is.
 */
function Equation({ totals, year, first }: { totals: Totals | undefined; year: number; first: boolean }) {
  const due = totals ? signed(totals.due) : 0n;
  const cells: { label: string; value: string | null; sub: string; sign?: string; tone?: boolean }[] = [
    { label: t.stats.start, value: totals ? rupeesOf(signed(totals.start)) : null, sub: first ? t.stats.startBefore : t.stats.startYear(year) },
    { label: t.stats.added, value: totals ? rupeesOf(signed(totals.added)) : null, sub: t.stats.addedSub, sign: "+" },
    { label: t.stats.paid, value: totals ? rupeesOf(signed(totals.paid)) : null, sub: t.stats.paidSub, sign: "−" },
    { label: t.stats.due, value: totals ? rupeesOf(due) : null, sub: due > 0n || !totals ? t.stats.dueSub : t.stats.dueNone, sign: "=", tone: due > 0n },
  ];
  return (
    <Card className="mb-4 grid grid-cols-2 lg:grid-cols-4">
      {cells.map((x, i) => (
        <div key={x.label} className={cn("relative px-[18px] py-4", i > 0 && "lg:border-l", i > 1 && "max-lg:border-t", i % 2 === 1 && "max-lg:border-l")}>
          {x.sign ? (
            <span className="absolute top-1/2 left-0 hidden size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-background text-[13px] font-semibold text-ink-2 lg:grid" aria-hidden>
              {x.sign}
            </span>
          ) : null}
          <div className="text-[12.5px] font-medium text-muted-foreground">{x.label}</div>
          {x.value === null ? <Skeleton className="mt-1.5 h-8 w-32" /> : <div className={cn("mt-0.5 font-heading text-[26px] leading-[1.2] font-medium tracking-[-0.01em] tabular-nums", x.tone && "text-caution")}>{x.value}</div>}
          <div className="mt-0.5 text-[12.5px] text-muted-foreground">{x.sub}</div>
        </div>
      ))}
    </Card>
  );
}

function YearPicker({ year, years, onYear }: { year: number; years: number[] | undefined; onYear: (y: number) => void }) {
  if (!years || years.length < 2) return null;
  return <Seg value={String(year)} label={c.year.title} onChange={(y) => onYear(Number(y))} options={years.map((y) => ({ value: String(y), label: c.year.name(y) }))} />;
}

const num = "text-right tabular-nums";

export function PayLedgerPage() {
  return <PayrollReady>{(info) => <LedgerBody info={info} />}</PayrollReady>;
}

function LedgerBody({ info }: { info: ReadyInfo }) {
  const { scope } = usePayrollScope();
  const router = useRouter();
  const utils = trpc.useUtils();
  const [year, setYear] = useState<number>();
  const [view, setView] = useState<"person" | "line">("person");
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<"all" | "pay" | "payments" | "advances">("all");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [slip, setSlip] = useState<{ staffId: string; id: string } | null>(null);

  const people = trpc.payroll.ledger.people.useQuery({ ...scope, year }, { placeholderData: (prev) => prev });
  const linesInput = { ...scope, year, show, page, pageSize: PAGE };
  const lines = trpc.payroll.ledger.lines.useQuery(linesInput, { enabled: view === "line", placeholderData: (prev) => prev });
  if (people.error && !people.data) return <Failed onRetry={() => void people.refetch()} />;

  const data = people.data;
  const names = byId(data?.people ?? []);
  const lineNames = byId(lines.data?.people ?? []);
  const q = query.trim().toLowerCase();
  const twins = sameNames(names.values());
  const rows = (data?.rows ?? [])
    .filter((r) => names.has(r.staffId) && names.get(r.staffId)!.name.toLowerCase().includes(q))
    .sort((a, b) => names.get(a.staffId)!.name.localeCompare(names.get(b.staffId)!.name));

  const exportCsv = async () => {
    setBusy(true);
    try {
      const all: LedgerLine[] = [];
      const who = new Map(names);
      for (let p = 1; ; p++) {
        const chunk = await utils.payroll.ledger.lines.fetch({ ...scope, year, show: "all", page: p, pageSize: 500 });
        all.push(...chunk.lines);
        for (const x of chunk.people) who.set(x.staffId, x);
        if (p * 500 >= chunk.total) break;
      }
      const out = all.reverse().map((l) => {
        const due = signed(l.dueChange);
        return [l.date, who.get(l.staffId)?.name ?? "", who.get(l.staffId)?.employeeCode ?? "", lineLabel(l), isPayment(l) || !due ? "" : fromPaise(due), isPayment(l) ? fromPaise(-due) : "", signed(l.advanceChange) ? l.advanceChange : "", l.note ?? "", l.by ?? ""];
      });
      downloadText(t.file(data?.year ?? 0), toCsv(t.csv, out));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-12">
      <PageHead
        title={t.title}
        sub={data ? t.sub(data.year) : " "}
        right={
          <>
            <YearPicker year={data?.year ?? 0} years={data?.years} onYear={(y) => (setYear(y), setPage(1))} />
            <button type="button" className={btn.sec} disabled={busy || !data?.rows.length} onClick={() => void exportCsv()}>
              <DownloadIcon />
              {c.download}
            </button>
          </>
        }
      />
      {info.nextMonth.way === "full" && `${info.nextMonth.month}-01` <= info.today ? (
        <Notice
          icon={<LockOpenIcon />}
          action={
            <Link href={`/payroll/month?month=${info.nextMonth.month}`} className={btn.secSm}>
              {c.home.openMonth(monthLong(info.nextMonth.month))}
            </Link>
          }
        >
          <b className="font-semibold">{t.draft(monthLong(info.nextMonth.month))}</b> {t.draftSub}
        </Notice>
      ) : null}
      <Equation totals={data?.totals} year={data?.year ?? 0} first={data?.year === data?.years[0]} />

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Seg
          value={view}
          label={t.view}
          onChange={setView}
          options={[
            { value: "person", label: t.byPerson },
            { value: "line", label: t.everyLine },
          ]}
        />
        {view === "person" ? (
          <SearchBox value={query} onChange={setQuery} placeholder={t.search} className="w-72" />
        ) : (
          <Seg value={show} label={t.show} onChange={(v) => (setShow(v), setPage(1))} options={(["all", "pay", "payments", "advances"] as const).map((v) => ({ value: v, label: t.shows[v] }))} />
        )}
      </div>

      <Card className={cn("overflow-hidden transition-opacity", (view === "person" ? people : lines).isPlaceholderData && "opacity-60")}>
        <div className="overflow-x-auto">
          {view === "person" ? (
            <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "pl-[18px]")}>{t.cols.person}</th>
                  <th className={cn(th, "text-right")}>{t.cols.start}</th>
                  <th className={cn(th, "text-right")}>{t.cols.added}</th>
                  <th className={cn(th, "text-right")}>{t.cols.paid}</th>
                  <th className={cn(th, "text-right")}>{t.cols.due}</th>
                  <th className={cn(th, "border-l pr-[18px] text-right")}>{t.cols.advance}</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <TableSkeleton cols={6} />
                ) : rows.length === 0 ? (
                  <Empty cols={6}>{data.rows.length ? t.emptySearch : t.empty}</Empty>
                ) : (
                  rows.map((r) => (
                    <tr key={r.staffId} {...rowOpens(() => router.push(`/payroll/ledger/${r.staffId}`))}>
                      <td className={cn(td, "pl-[18px]")}>
                        <PersonCell person={names.get(r.staffId)!} twin={twins.has(r.staffId)} />
                      </td>
                      <td className={cn(td, num, "text-muted-foreground")}>{bare(r.start)}</td>
                      <td className={cn(td, num)}>{bare(r.added)}</td>
                      <td className={cn(td, num)}>{bare(r.paid)}</td>
                      <td className={cn(td, num, signed(r.due) === 0n && "text-faint")}>{bare(r.due)}</td>
                      <td className={cn(td, num, "border-l pr-[18px]", signed(r.advance) === 0n && "text-faint")}>{bare(r.advance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {data && rows.length && !q ? (
                <tfoot>
                  <tr className="font-semibold [&>td]:bg-sunk [&>td]:py-3">
                    <td className="pl-[18px]">{t.total}</td>
                    {(["start", "added", "paid", "due"] as const).map((k) => (
                      <td key={k} className={cn("px-3.5", num, k === "due" && signed(data.totals.due) > 0n && "text-caution")}>
                        {bare(data.totals[k])}
                      </td>
                    ))}
                    <td className={cn("border-l pr-[18px]", num)}>{bare(data.totals.advance)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          ) : (
            <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "pl-[18px]")}>{t.cols.date}</th>
                  <th className={th}>{t.cols.person}</th>
                  <th className={th}>{t.cols.what}</th>
                  <th className={cn(th, "text-right")}>{t.cols.added}</th>
                  <th className={cn(th, "text-right")}>{t.cols.paid}</th>
                  <th className={cn(th, "border-l pr-[18px] text-right")}>{t.cols.advanceMove}</th>
                </tr>
              </thead>
              <tbody>
                {!lines.data ? (
                  <TableSkeleton cols={6} />
                ) : lines.data.lines.length === 0 ? (
                  <Empty cols={6}>{show === "all" ? t.empty : t.emptyFilter}</Empty>
                ) : (
                  lines.data.lines.map((l) => (
                    <tr key={l.id}>
                      <td className={cn(td, "pl-[18px] text-muted-foreground")}>{longDate(l.date)}</td>
                      <td className={td}>
                        <Link href={`/payroll/ledger/${l.staffId}`} className="font-semibold hover:underline">
                          {lineNames.get(l.staffId)?.name}
                        </Link>
                        {twins.has(l.staffId) ? <span className="block text-xs text-muted-foreground">{lineNames.get(l.staffId)?.employeeCode}</span> : null}
                      </td>
                      <What line={l} onSlip={setSlip} />
                      <Moves line={l} last />
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
        {view === "line" ? <Pager page={page} pageSize={PAGE} total={lines.data?.total ?? 0} onPage={setPage} /> : null}
      </Card>
      <p className="mt-3 text-[12.5px] text-muted-foreground">{t.foot}</p>
      {slip ? <SlipSheet staffId={slip.staffId} slipId={slip.id} today={info.today} onClose={() => setSlip(null)} /> : null}
    </div>
  );
}

function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-4 py-12 text-center text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

/** What happened, and why. A pay line opens its slip. */
function What({ line: l, onSlip }: { line: LedgerLine; onSlip: (s: { staffId: string; id: string }) => void }) {
  const note = [l.note, isPayment(l) && l.by ? t.by(l.by) : null].filter(Boolean).join(" · ");
  const slipId = l.slipId;
  return (
    <td className={cn(td, "max-w-[340px]")}>
      {slipId && l.kind !== "advance_taken_back" ? (
        <button type="button" className="font-semibold hover:underline" onClick={() => onSlip({ staffId: l.staffId, id: slipId })}>
          {lineLabel(l)}
        </button>
      ) : (
        <b className="font-semibold">{lineLabel(l)}</b>
      )}
      {note ? (
        <span className="block truncate text-xs text-muted-foreground" title={note}>
          {note}
        </span>
      ) : null}
    </td>
  );
}

/** Pay added, paid, and the advance's own column. A cancelled payment shows as a minus under Paid. */
function Moves({ line: l, last }: { line: LedgerLine; last?: boolean }) {
  const due = signed(l.dueChange);
  const added = isPayment(l) ? 0n : due;
  const paid = isPayment(l) ? -due : 0n;
  return (
    <>
      <td className={cn(td, num, added === 0n && "text-faint")}>{bare(added)}</td>
      <td className={cn(td, num, paid === 0n && "text-faint")}>{bare(paid)}</td>
      {last ? <td className={cn(td, num, "border-l pr-[18px]", signed(l.advanceChange) === 0n && "text-faint")}>{bare(l.advanceChange, true)}</td> : null}
    </>
  );
}

// ── One person ─────────────────────────────────────────────────────────────

export function PersonLedgerPage({ staffId }: { staffId: string }) {
  return <PayrollReady>{(info) => <PersonBody key={staffId} info={info} staffId={staffId} />}</PayrollReady>;
}

function PersonBody({ info, staffId }: { info: ReadyInfo; staffId: string }) {
  const { scope, can } = usePayrollScope();
  const [year, setYear] = useState<number>();
  const ledger = trpc.payroll.ledger.lines.useQuery({ ...scope, staffId, year }, { placeholderData: (prev) => prev });
  const page = trpc.payroll.person.useQuery({ ...scope, staffId });
  const { busy, printLedger } = usePayrollPrint();
  const [slip, setSlip] = useState<{ staffId: string; id: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [settling, setSettling] = useState(false);
  if (ledger.error && !ledger.data) return <Failed onRetry={() => void ledger.refetch()} />;
  const data = ledger.data;
  const person = data?.people[0];
  if (!data || !person) return <PageSkeleton />;

  const open = (page.data?.dues ?? []).filter((d) => !d.held);
  const owed = sum(open.map((d) => d.left));
  const owes = sum((page.data?.advances ?? []).map((a) => a.owed));
  const brought = data.opening && (signed(data.opening.due) !== 0n || signed(data.opening.advance) !== 0n);

  return (
    <div className="pb-12">
      <Link href="/payroll/ledger" className={cn(btn.link, "mt-1 inline-block text-[13.5px]")}>
        {t.everyone}
      </Link>
      <PageHead
        title={person.name}
        sub={[person.designation, person.employeeCode, person.leftOn ? c.left(shortDate(person.leftOn)) : null].filter(Boolean).join(" · ")}
        right={
          <>
            <YearPicker year={data.year} years={data.years} onYear={setYear} />
            <Link href={`/payroll/salaries/${staffId}`} className={btn.sec}>
              {t.seeSalary}
            </Link>
            <button type="button" className={btn.sec} disabled={busy} onClick={() => void printLedger(staffId, data.year)}>
              <PrinterIcon />
              {c.print}
            </button>
            {can.pay && owed > 0n ? (
              <button type="button" className={btn.pri} onClick={() => setPaying(true)}>
                {t.payAll(rupeesOf(owed))}
              </button>
            ) : null}
          </>
        }
      />
      {person.leftOn && page.data ? (
        <Notice
          icon={owed > 0n || owes > 0n ? <UserMinusIcon /> : <CheckCircle2Icon />}
          action={
            <button type="button" className={btn.secSm} onClick={() => setSettling(true)}>
              {c.home.settle}
            </button>
          }
        >
          <b className="font-semibold">{t.settleTitle(longDate(person.leftOn))}</b> {owed > 0n ? t.settlePay(rupeesOf(owed)) : null} {owes > 0n ? t.settleOwes(rupeesOf(owes)) : null}
          {owed === 0n && owes === 0n ? t.settleDone : null}
        </Notice>
      ) : null}
      {settling ? <SettlementDialog staffId={staffId} today={info.today} onClose={() => setSettling(false)} /> : null}
      <Equation totals={data.totals} year={data.year} first={data.year === data.years[0]} />
      <Card className={cn("overflow-hidden transition-opacity", ledger.isPlaceholderData && "opacity-60")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{t.cols.date}</th>
                <th className={th}>{t.cols.what}</th>
                <th className={cn(th, "text-right")}>{t.cols.added}</th>
                <th className={cn(th, "text-right")}>{t.cols.paid}</th>
                <th className={cn(th, "text-right")}>{t.cols.due}</th>
                <th className={cn(th, "border-l text-right")}>{t.cols.advanceMove}</th>
                <th className={cn(th, "pr-[18px] text-right")}>{t.cols.advanceOwed}</th>
              </tr>
            </thead>
            <tbody>
              {brought ? (
                <tr className="[&>td]:bg-sunk">
                  <td className={cn(td, "pl-[18px] text-muted-foreground")}>{longDate(`${data.year}-04-01`)}</td>
                  <td className={cn(td, "font-semibold")}>{t.brought}</td>
                  <td className={td} />
                  <td className={td} />
                  <td className={cn(td, num, "font-semibold")}>{balance(data.opening!.due)}</td>
                  <td className={cn(td, "border-l")} />
                  <td className={cn(td, num, "pr-[18px]")}>{balance(data.opening!.advance)}</td>
                </tr>
              ) : null}
              {data.lines.length === 0 ? (
                <Empty cols={7}>{t.empty}</Empty>
              ) : (
                data.lines.map((l) => (
                  <tr key={l.id}>
                    <td className={cn(td, "pl-[18px] text-muted-foreground")}>{longDate(l.date)}</td>
                    <What line={l} onSlip={setSlip} />
                    <Moves line={l} />
                    <td className={cn(td, num, "font-semibold")}>{balance(l.due)}</td>
                    <td className={cn(td, num, "border-l", signed(l.advanceChange) === 0n && "text-faint")}>{bare(l.advanceChange, true)}</td>
                    <td className={cn(td, num, "pr-[18px]", l.advance !== null && paise(l.advance.replace("-", "")) === 0n && "text-faint")}>{balance(l.advance)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-[12.5px] text-muted-foreground">{t.footOne}</p>
      {slip ? <SlipSheet staffId={slip.staffId} slipId={slip.id} today={info.today} onClose={() => setSlip(null)} /> : null}
      {paying ? <PayDialog targets={open.map((d) => dueTarget(d, person.name))} today={info.today} onClose={() => setPaying(false)} /> : null}
    </div>
  );
}
