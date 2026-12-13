"use client";

import { ClipboardPasteIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, rupees, usePayrollScope, useSave, type PayPerson } from "./data";
import { dueDate, EMPTY_ROW, GRID_COLS, gridTotals, pasteInto, readRupees, rowIsSet, rowProblem, shiftMonth, type Grid, type GridCol, type GridRow } from "./logic";
import { Card, Failed, PageHead, PersonCell, TableSkeleton, btn, inputClass, th } from "./ui";

const t = c.setup;
const keyOf = (schoolId: string) => `mskool.payroll-setup.${schoolId}`;

/** What was typed survives a closed tab. It holds salaries, so it is cleared the moment payroll starts. */
function readDraft(schoolId: string): Grid {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(keyOf(schoolId)) ?? "{}");
    return saved && typeof saved === "object" ? (saved as Grid) : {};
  } catch {
    return {};
  }
}
function keepDraft(schoolId: string, grid: Grid | null) {
  try {
    if (grid && Object.keys(grid).length) window.localStorage.setItem(keyOf(schoolId), JSON.stringify(grid));
    else window.localStorage.removeItem(keyOf(schoolId));
  } catch {
    // Typing still works, it just won't survive a closed tab.
  }
}

/** First visit: type every salary in one grid, pick the first month, start. */
export function PayrollSetup({ today }: { today: string }) {
  const { scope, can } = usePayrollScope();
  const page = trpc.payroll.salaries.useQuery(scope, { enabled: can.manage });
  if (!can.manage) {
    return (
      <div className="pb-12">
        <PageHead title={t.title} />
        <Card className="px-6 py-10 text-center text-muted-foreground">{t.noManage}</Card>
      </div>
    );
  }
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;
  if (page.data && page.data.people.every((p) => p.leftOn)) {
    return (
      <div className="pb-12">
        <PageHead title={t.title} sub={t.sub} />
        <Card className="px-6 py-12 text-center">
          <p className="text-muted-foreground">{t.noStaff}</p>
          <Link href="/staff" className={cn(btn.pri, "mt-4")}>
            {t.toStaff}
          </Link>
        </Card>
      </div>
    );
  }
  return <SetupGrid key={scope.schoolId} today={today} everyone={page.data?.people} />;
}

function SetupGrid({ today, everyone }: { today: string; everyone: PayPerson[] | undefined }) {
  const { scope, isOrgAdmin } = usePayrollScope();
  const start = trpc.payroll.start.useMutation();
  const { pending, save } = useSave(() => keepDraft(scope.schoolId, null));
  const [grid, setGrid] = useState<Grid>(() => readDraft(scope.schoolId));
  const now = today.slice(0, 7);
  const [firstMonth, setFirstMonth] = useState(now);
  // Someone who left part way through the first month is still owed for those days.
  const people = useMemo(() => everyone?.filter((p) => !p.leftOn || p.leftOn >= `${firstMonth}-01`), [everyone, firstMonth]);
  const [dueDay, setDueDay] = useState(1);
  const [pasted, setPasted] = useState(0);
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => keepDraft(scope.schoolId, grid), [grid, scope.schoolId]);

  const order = useMemo(() => (people ?? []).map((p) => p.staffId), [people]);
  // Only the org admin may type their own salary, so anyone else's own row is locked.
  const own = useMemo(() => new Set((people ?? []).filter((p) => p.isMe && !isOrgAdmin).map((p) => p.staffId)), [people, isOrgAdmin]);
  const totals = gridTotals(grid, order);
  const without = order.length - totals.set;
  const change = (staffId: string, part: Partial<GridRow>) => setGrid((g) => ({ ...g, [staffId]: { ...EMPTY_ROW, ...g[staffId], ...part } }));

  /** Enter and the arrow keys walk the column, as they do in Excel. */
  const move = (e: React.KeyboardEvent, row: number, col: GridCol) => {
    const step = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || (col === "kind" && e.key !== "Enter")) return;
    e.preventDefault();
    table.current?.querySelector<HTMLElement>(`[data-cell="${row + step}-${col}"]`)?.focus();
  };
  const paste = (e: React.ClipboardEvent, staffId: string, col: GridCol) => {
    const text = e.clipboardData.getData("text/plain");
    // One plain value is an ordinary paste into the box.
    if (!/[\t\n]/.test(text.trim()) && col !== "kind") return;
    e.preventDefault();
    const result = pasteInto(grid, order, { staffId, col }, text, own);
    setGrid(result.grid);
    setPasted(result.cells);
  };

  const submit = () =>
    void save(
      () =>
        start.mutateAsync({
          ...scope,
          firstMonth,
          dueDay,
          people: order.flatMap((staffId) => {
            const row = grid[staffId];
            if (!row || !rowIsSet(row)) return [];
            const paid = row.kind !== "none";
            return [{ staffId, payKind: row.kind, amount: paid ? row.amount : "0", pf: (paid && row.pf) || "0", professionalTax: (paid && row.tax) || "0", advanceOwed: row.advance || "0", ...(row.back ? { advanceMonthly: row.back } : {}), salaryOwed: row.owed || "0" }];
          }),
        }),
      t.started,
    );

  // Stays busy after the save until the page behind it has changed over.
  const starting = pending || start.isSuccess;
  const last = shiftMonth(now, -1);
  const next = shiftMonth(now, 1);
  const options = [
    { month: last, label: t.firstOptions.last(monthLong(last)), sub: dueDate(last, dueDay) <= today ? t.firstOptions.lastSub : t.firstOptions.nowSub(longDate(dueDate(last, dueDay))) },
    { month: now, label: t.firstOptions.now(monthLong(now)), sub: t.firstOptions.nowSub(longDate(dueDate(now, dueDay))) },
    { month: next, label: t.firstOptions.next(monthLong(next)), sub: t.firstOptions.nextSub(longDate(dueDate(next, dueDay))) },
  ];

  return (
    <div className="pb-28">
      <PageHead title={t.title} sub={<span className="block max-w-[78ch]">{t.sub}</span>} />

      <Card className="mb-4 px-[18px] py-4">
        <h2 className="text-sm font-semibold">{t.first}</h2>
        <div role="radiogroup" aria-label={t.first} className="mt-3 grid gap-3 sm:grid-cols-3">
          {options.map((o) => {
            const on = o.month === firstMonth;
            return (
              <button
                key={o.month}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setFirstMonth(o.month)}
                className={cn("flex gap-3 rounded-xl px-4 py-3 text-left shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk", on && "bg-primary-tint/60 shadow-[inset_0_0_0_1.5px_var(--primary)] hover:bg-primary-tint/60")}
              >
                <span className={cn("mt-[3px] size-4 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", on && "shadow-[inset_0_0_0_5px_var(--primary)]")} aria-hidden />
                <span>
                  <b className="block text-[13.5px] font-semibold">{o.label}</b>
                  <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{o.sub}</span>
                </span>
              </button>
            );
          })}
        </div>
        <label className="mt-3.5 flex items-center gap-2.5 text-[13.5px] text-muted-foreground">
          {t.day}
          <select className={cn(inputClass, "h-8 w-[68px] text-foreground")} value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          {t.daySub}
        </label>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b px-[18px] py-3 text-[13px] text-muted-foreground">
          <ClipboardPasteIcon className="size-4 text-area-classes" aria-hidden />
          <span role="status">{pasted ? t.pasted(pasted) : t.paste}</span>
          {Object.keys(grid).length ? (
            <button type="button" className={cn(btn.ghostSm, "ml-auto")} onClick={() => (setGrid({}), setPasted(0))}>
              {t.clear}
            </button>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table ref={table} className="w-full min-w-[1060px] border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className="pl-[18px]" />
                <th colSpan={4} className="px-1.5 pt-3 text-left text-xs font-semibold">
                  {t.groupMonth}
                </th>
                <th colSpan={3} className="border-l px-3 pt-3 text-left text-xs font-semibold">
                  {t.groupOld}
                </th>
              </tr>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{t.cols.person}</th>
                <th className={cn(th, "w-[104px] px-1.5")}>{t.cols.kind}</th>
                <th className={cn(th, "w-[130px] px-1.5 text-right")}>{t.cols.amount}</th>
                <th className={cn(th, "w-[104px] px-1.5 text-right")}>{t.cols.pf}</th>
                <th className={cn(th, "w-[104px] px-1.5 text-right")}>{t.cols.tax}</th>
                <th className={cn(th, "w-[140px] border-l pr-1.5 pl-3 text-right")}>{t.cols.advance}</th>
                <th className={cn(th, "w-[124px] px-1.5 text-right")}>{t.cols.back}</th>
                <th className={cn(th, "w-[148px] pr-[18px] pl-1.5 text-right")}>{t.cols.owed}</th>
              </tr>
            </thead>
            <tbody>
              {!people ? (
                <TableSkeleton cols={8} />
              ) : (
                people.map((p, i) => {
                  const row = grid[p.staffId] ?? EMPTY_ROW;
                  const wrong = rowProblem(row);
                  const locked = own.has(p.staffId);
                  return (
                    <tr key={p.staffId} className="focus-within:[&>td]:bg-sunk [&>td]:border-b [&>td]:px-1.5 [&>td]:py-1.5">
                      <td className="!pl-[18px]">
                        <PersonCell person={p} size={30} />
                        {wrong ? <span className="block text-xs text-danger">{t.problem[wrong]}</span> : locked ? <span className="block text-xs text-muted-foreground">{t.own}</span> : null}
                      </td>
                      {GRID_COLS.map((col) => (
                        <td key={col} className={cn(col === "advance" && "border-l !pl-3", col === "owed" && "!pr-[18px]")}>
                          {col === "kind" ? (
                            <select
                              data-cell={`${i}-${col}`}
                              aria-label={`${p.name}, ${t.cols.kind}`}
                              disabled={locked}
                              className={cn(inputClass, "px-2")}
                              value={row.kind}
                              onChange={(e) => change(p.staffId, { kind: e.target.value as GridRow["kind"] })}
                              onKeyDown={(e) => move(e, i, col)}
                              onPaste={(e) => paste(e, p.staffId, col)}
                            >
                              {(["monthly", "daily", "none"] as const).map((k) => (
                                <option key={k} value={k}>
                                  {t.kinds[k]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              data-cell={`${i}-${col}`}
                              aria-label={`${p.name}, ${t.cols[col]}`}
                              placeholder={col === "back" && row.advance ? t.allAtOnce : undefined}
                              inputMode="numeric"
                              autoComplete="off"
                              disabled={locked || (col === "back" && !row.advance && !row.back) || (row.kind === "none" && (col === "amount" || col === "pf" || col === "tax"))}
                              value={row[col]}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => {
                                const value = readRupees(e.target.value);
                                if (value !== null) change(p.staffId, { [col]: value });
                              }}
                              onKeyDown={(e) => move(e, i, col)}
                              onPaste={(e) => paste(e, p.staffId, col)}
                              className={cn(inputClass, "text-right tabular-nums", col === "amount" && "font-semibold", ((wrong === "cuts" && (col === "pf" || col === "tax")) || (wrong === "back" && col === "back") || (wrong === "salary" && col === "amount")) && "border-danger")}
                            />
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-[12.5px] text-muted-foreground">{t.gridNote}</p>

      <div className="sticky bottom-5 z-20 mt-5 flex items-center gap-4 rounded-[14px] bg-foreground py-3 pr-3 pl-5 text-[13.5px] text-white shadow-pop">
        <span className="min-w-0">
          <b className="block font-semibold tabular-nums">
            {t.filled(totals.set, order.length, rupees(totals.monthly))}
            {totals.daily ? t.daily(totals.daily) : null}
          </b>
          <span className={cn("block truncate text-[12.5px]", totals.wrong ? "text-[#FFB4AB]" : "text-white/60")}>{totals.wrong ? t.fix(totals.wrong) : without && totals.set ? t.emptyOk(without) : t.kept}</span>
        </span>
        <button type="button" className={cn(btn.pri, "ml-auto")} disabled={starting || totals.wrong > 0 || totals.set === 0} onClick={submit}>
          {starting ? <Spinner /> : null}
          {t.start}
        </button>
      </div>
    </div>
  );
}
