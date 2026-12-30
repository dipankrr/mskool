"use client";

import { DownloadIcon } from "lucide-react";
import Link from "@/components/link";
import { useMemo, useState } from "react";

import { downloadText, monthShort, toCsv } from "@/features/fees/desk/format";
import { fromPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, monthLongYear, paise, sameNames, type PayrollHome, type PaySlip } from "./data";
import { DraftCell, STATE_WORD, Square, UnpaidDot, WAIT, YearCell, bare, figureOf, shownAs, slipState, type GridView, type SlipState } from "./home-cells";
import { homeCopy } from "./home-copy";
import { countsInDraft, inTotal } from "./home-logic";
import { monthsOfYear, slipFigure, sum, yearColumns } from "./logic";
import { Card, PersonCell, Seg, Tick, btn } from "./ui";

const t = homeCopy.year;
const headCell = "border-b bg-card px-2.5 py-2 align-top text-xs font-semibold text-muted-foreground";
const cell = "h-[46px] border-b px-1 tabular-nums";
const STATES: readonly SlipState[] = ["paid", "part", "left", "held", "none"];

/** Everyone, month by month: who is paid, or any one figure of the slip. */
export function YearGrid({ data, firstMonth, onYear, onSlip }: { data: PayrollHome; firstMonth: string; onYear: (y: number) => void; onSlip: (slip: PaySlip) => void }) {
  const [view, setView] = useState<GridView>("state");
  const [onlyDue, setOnlyDue] = useState(false);
  const months = useMemo(() => monthsOfYear(data.year), [data.year]);
  const at = useMemo(() => new Map(data.slips.map((s) => [`${s.staffId}|${s.month}`, s])), [data.slips]);
  const dueNow = useMemo(() => {
    const out = new Map<string, bigint>();
    for (const d of data.dues) out.set(d.staffId, (out.get(d.staffId) ?? 0n) + paise(d.left));
    return out;
  }, [data.dues]);
  const twins = useMemo(() => sameNames(data.people), [data.people]);
  const latest = data.latest?.month ?? "";
  const waiting = new Map<string, keyof typeof WAIT>(data.latest?.waiting.map((w) => [w.staffId, w.reason]) ?? []);
  const draft = data.draft;
  const drafted = byId(draft?.people ?? []);
  const anyFull = Boolean(draft) || data.slips.some((s) => s.detail);
  const views: GridView[] = anyFull ? ["state", "net", "earned", "cuts", "unpaid"] : ["state", "net", "earned", "cuts"];
  const amount = figureOf(view);
  const figure = (list: readonly PaySlip[]) => list.filter(inTotal).reduce((n, s) => n + slipFigure(s, amount), 0n);
  const people = data.people.filter((p) => !onlyDue || dueNow.has(p.staffId));
  const listed = new Set(people.map((p) => p.staffId));
  const inMonth = (m: string) => data.slips.filter((s) => s.month === m);
  const cols = yearColumns(months, firstMonth, draft?.month ?? latest);
  const gaps = cols.filter((x) => x.kind === "gap").length;
  const states = new Set(data.slips.map(slipState));
  const align = view === "state" ? "text-center" : "text-right";
  /** The draft's column adds up too, in grey: it isn't in the year's total until it is final. */
  const drafts = (draft?.people ?? []).filter(countsInDraft).filter((p) => listed.has(p.staffId));

  const exportCsv = () => {
    const plain = (n: bigint) => (amount === "unpaid" ? String(Number(n) / 2) : fromPaise(n));
    const rows = people.map((p) => [
      p.name,
      p.employeeCode,
      ...months.map((m) => {
        const s = at.get(`${p.staffId}|${m}`);
        return s ? plain(slipFigure(s, amount)) : "";
      }),
      plain(figure(data.slips.filter((s) => s.staffId === p.staffId))),
      fromPaise(dueNow.get(p.staffId) ?? 0n),
    ]);
    downloadText(c.year.file(data.year), toCsv([c.year.person, c.ledger.yearCode, ...months.map(monthLongYear), `${c.year.total} (${c.year.views[amount]})`, c.year.dueNow], rows));
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-[22px] pt-[18px] pb-3">
        <h2 className="font-heading text-[17px] font-semibold">{t.title}</h2>
        {data.years.length > 1 ? (
          <Seg value={String(data.year)} label={c.year.title} onChange={(y) => onYear(Number(y))} options={data.years.map((y) => ({ value: String(y), label: c.year.name(y) }))} />
        ) : null}
        <span className="text-[12.5px] text-muted-foreground">{c.year.sub(data.year)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <button type="button" role="checkbox" aria-checked={onlyDue} onClick={() => setOnlyDue((x) => !x)} className="flex items-center gap-2 text-[13px]">
            <Tick on={onlyDue} />
            {c.year.onlyDue}
          </button>
          <Seg value={view} label={c.year.show} onChange={setView} options={views.map((v) => ({ value: v, label: v === "state" ? t.paidOrNot : c.year.views[v] }))} />
          <button type="button" className={btn.secSm} onClick={exportCsv}>
            <DownloadIcon />
            {c.download}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto border-t">
        <table className="w-full border-separate border-spacing-0 text-[13px]" style={{ minWidth: 390 + (cols.length - gaps) * 62 + gaps * 64 }}>
          <thead>
            <tr>
              <th className={cn(headCell, "sticky left-0 z-10 min-w-[200px] pl-[22px] text-left")}>{c.year.person}</th>
              {cols.map((x) => {
                if (x.kind === "gap") {
                  return (
                    <th key={x.from} title={x.before ? c.year.gapBefore : c.year.gapAfter} className={cn(headCell, "w-16 bg-sunk text-center font-medium")}>
                      {x.from === x.to ? monthShort(x.from) : `${monthShort(x.from)}–${monthShort(x.to)}`}
                      <span className="sr-only">, {x.before ? c.year.gapBefore : c.year.gapAfter}</span>
                    </th>
                  );
                }
                const m = x.month;
                const slips = inMonth(m);
                const left = sum(slips.map((s) => s.left));
                const note = m === draft?.month ? c.year.draft : !slips.length ? null : left === 0n ? c.year.headPaid : m === latest ? c.year.headToPay : c.year.headDue(bare(left));
                return (
                  <th key={m} className={cn(headCell, align)}>
                    <Link href={`/payroll/month?month=${m}`} className="hover:text-foreground hover:underline">
                      {monthShort(m)}
                      {note ? <span className={cn("block font-medium", left > 0n && m !== latest ? "text-caution" : "text-muted-foreground")}>{note}</span> : null}
                    </Link>
                  </th>
                );
              })}
              <th className={cn(headCell, "pl-4 text-right")}>{c.year.total}</th>
              <th className={cn(headCell, "pr-[22px] text-right")}>{c.year.dueNow}</th>
            </tr>
          </thead>
          <tbody>
            {people.length === 0 ? (
              <tr>
                <td colSpan={cols.length + 3} className="px-4 py-10 text-center text-muted-foreground">
                  {c.year.empty}
                </td>
              </tr>
            ) : (
              people.map((p) => {
                const mine = data.slips.filter((s) => s.staffId === p.staffId);
                const due = dueNow.get(p.staffId) ?? 0n;
                return (
                  <tr key={p.staffId} className="group">
                    <td className="sticky left-0 z-10 border-b bg-card py-1.5 pr-2 pl-[22px]">
                      <Link href={`/payroll/ledger/${p.staffId}`} className="block max-w-[200px] rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 [&_b]:group-hover:underline">
                        <PersonCell person={p} twin={twins.has(p.staffId)} size={30} />
                      </Link>
                    </td>
                    {cols.map((x) =>
                      x.kind === "gap" ? (
                        <td key={x.from} className="bg-sunk" />
                      ) : (
                        <td key={x.month} className={cn(cell, align)}>
                          {x.month === draft?.month ? (
                            <DraftCell month={x.month} person={p} draft={drafted.get(p.staffId)} view={view} />
                          ) : (
                            <YearCell person={p} slip={at.get(`${p.staffId}|${x.month}`)} month={x.month} waiting={x.month === latest ? waiting.get(p.staffId) : undefined} view={view} onSlip={onSlip} />
                          )}
                        </td>
                      ),
                    )}
                    <td className={cn(cell, "pr-2.5 pl-4 text-right font-semibold", !mine.length && "text-faint")}>{mine.length ? shownAs(amount, figure(mine)) : c.nothing}</td>
                    <td className={cn(cell, "pr-[22px] text-right font-semibold", due > 0n ? "text-caution" : "text-faint")}>{due > 0n ? bare(due) : c.nothing}</td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="[&>td]:border-t [&>td]:border-t-line-strong [&>td]:bg-sunk [&>td]:py-3 [&>td]:font-semibold">
              <td className="sticky left-0 z-10 pl-[22px]">{c.year.sum}</td>
              {cols.map((x) =>
                x.kind === "gap" ? (
                  <td key={x.from} />
                ) : x.month === draft?.month ? (
                  <td key={x.month} className={cn("px-2.5 text-muted-foreground tabular-nums", align)} title={c.year.draft}>
                    {drafts.length ? shownAs(amount, drafts.reduce((n, p) => n + slipFigure(p.slip, amount), 0n)) : null}
                  </td>
                ) : (
                  <td key={x.month} className={cn("px-2.5 tabular-nums", align)}>
                    {inMonth(x.month).length ? shownAs(amount, figure(inMonth(x.month).filter((s) => listed.has(s.staffId)))) : null}
                  </td>
                ),
              )}
              <td className="px-2.5 text-right tabular-nums">{shownAs(amount, figure(data.slips.filter((s) => listed.has(s.staffId))))}</td>
              <td className="pr-[22px] text-right tabular-nums">{bare(sum(data.dues.map((d) => d.left)))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="px-[22px] py-3 text-[12.5px] text-muted-foreground">
        {view === "state" ? (
          <span className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-medium text-ink-2">
            {STATES.filter((s) => states.has(s)).map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <Square state={s} />
                {STATE_WORD[s]}
              </span>
            ))}
          </span>
        ) : states.has("part") || states.has("left") ? (
          <span className="mr-3 inline-flex items-center gap-1.5 font-medium text-ink-2">
            <UnpaidDot />
            {c.year.legend}
          </span>
        ) : null}
        {(view === "state" ? t.note : c.year.note)(monthLongYear(firstMonth))} {anyFull ? c.year.noteFull : null}
      </p>
    </Card>
  );
}
