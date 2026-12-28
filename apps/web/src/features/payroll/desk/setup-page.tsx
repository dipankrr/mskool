"use client";

import { ClipboardPasteIcon } from "lucide-react";
import Link from "@/components/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { fromPaise, toPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, rupees, sameNames, type PayWay, usePayrollScope, useSave, type PayPerson } from "./data";
import { dueDate, EMPTY_ROW, GRID_COLS, gridTotals, lastCheck, pasteInto, reasonFor, reasonOf, readRupees, rowIsSet, rowProblem, shiftMonth, type Grid, type GridCol, type GridRow } from "./logic";
import { Card, Choice, DeskDialog, Failed, PageHead, PersonCell, TableSkeleton, btn, inputClass, th } from "./ui";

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
  const [way, setWay] = useState<PayWay>("track");
  const [dueDay, setDueDay] = useState(1);
  const [pasted, setPasted] = useState(0);
  const [checking, setChecking] = useState(false);
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => keepDraft(scope.schoolId, grid), [grid, scope.schoolId]);

  const twins = useMemo(() => sameNames(people ?? []), [people]);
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

  // Only full payroll works the pay out, so only there can a wrong salary hide (G14).
  const cols = way === "full" ? GRID_COLS : GRID_COLS.filter((col) => col !== "last");
  const differ = way === "full" ? (people ?? []).filter((p) => ["open", "answered"].includes(lastCheck(grid[p.staffId]).state)) : [];
  const unanswered = differ.filter((p) => lastCheck(grid[p.staffId]).state === "open").length;
  const blank = way === "full" ? order.filter((id) => grid[id]?.kind === "monthly" && rowIsSet(grid[id]) && !grid[id]!.last).length : 0;

  const submit = () =>
    void save(
      () =>
        start.mutateAsync({
          ...scope,
          firstMonth,
          way,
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
    { month: last, label: t.firstOptions.last(monthLong(last)), sub: way === "full" ? t.fullLast(monthLong(last)) : dueDate(last, dueDay) <= today ? t.firstOptions.lastSub : t.firstOptions.nowSub(longDate(dueDate(last, dueDay))) },
    { month: now, label: t.firstOptions.now(monthLong(now)), sub: way === "full" ? t.fullNow(monthLong(now)) : t.firstOptions.nowSub(longDate(dueDate(now, dueDay))) },
    { month: next, label: t.firstOptions.next(monthLong(next)), sub: way === "full" ? t.fullNow(monthLong(next)) : t.firstOptions.nextSub(longDate(dueDate(next, dueDay))) },
  ];

  return (
    <div className="pb-28">
      <PageHead title={t.title} sub={<span className="block max-w-[78ch]">{way === "full" ? t.subFull : t.sub}</span>} />

      <Card className="mb-4 px-[18px] py-4">
        <h2 className="text-sm font-semibold">{t.how}</h2>
        <div role="radiogroup" aria-label={t.how} className="mt-3 grid gap-3 sm:grid-cols-2">
          {(["track", "full"] as const).map((v) => (
            <Choice key={v} on={v === way} title={c.settings[v]} sub={c.settings[`${v}Sub`]} onPick={() => setWay(v)} />
          ))}
        </div>
        <p className="mt-3 text-[12.5px] text-muted-foreground">{t.howNote}</p>
      </Card>

      <Card className="mb-4 px-[18px] py-4">
        <h2 className="text-sm font-semibold">{t.first}</h2>
        <div role="radiogroup" aria-label={t.first} className="mt-3 grid gap-3 sm:grid-cols-3">
          {options.map((o) => (
            <Choice key={o.month} on={o.month === firstMonth} title={o.label} sub={o.sub} onPick={() => setFirstMonth(o.month)} />
          ))}
        </div>
        {way === "track" ? (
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
        ) : null}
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
          <table ref={table} className={cn("w-full min-w-[1060px] border-separate border-spacing-0 text-[13.5px]", way === "full" && "min-w-[1090px]")}>
            <thead>
              <tr>
                <th className="pl-[18px]" />
                <th colSpan={4} className="px-1.5 pt-3 text-left text-xs font-semibold">
                  {t.groupMonth}
                </th>
                <th colSpan={3} className="border-l px-3 pt-3 text-left text-xs font-semibold">
                  {t.groupOld}
                </th>
                {way === "full" ? <th className="border-l px-3 pt-3 text-left text-xs font-semibold">{t.groupCheck}</th> : null}
              </tr>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{t.cols.person}</th>
                <th className={cn(th, "w-[104px] px-1.5")}>{t.cols.kind}</th>
                <th className={cn(th, "w-[130px] px-1.5 text-right")}>{t.cols.amount}</th>
                <th className={cn(th, "w-[104px] px-1.5 text-right")}>{t.cols.pf}</th>
                <th className={cn(th, "w-[104px] px-1.5 text-right")}>{t.cols.tax}</th>
                <th className={cn(th, "w-[128px] border-l pr-1.5 pl-3 text-right")}>{t.cols.advance}</th>
                <th className={cn(th, "w-[124px] px-1.5 text-right")}>{t.cols.back}</th>
                <th className={cn(th, "w-[132px] pr-[18px] pl-1.5 text-right")}>{t.cols.owed}</th>
                {way === "full" ? <th className={cn(th, "w-[128px] border-l pr-[18px] pl-3 text-right")}>{t.cols.last}</th> : null}
              </tr>
            </thead>
            <tbody>
              {!people ? (
                <TableSkeleton cols={cols.length + 1} />
              ) : (
                people.map((p, i) => {
                  const row = { ...EMPTY_ROW, ...grid[p.staffId] };
                  const wrong = rowProblem(row);
                  const locked = own.has(p.staffId);
                  return (
                    <tr key={p.staffId} className="focus-within:[&>td]:bg-sunk [&>td]:border-b [&>td]:px-1.5 [&>td]:py-1.5">
                      <td className="!pl-[18px]">
                        <PersonCell person={p} twin={twins.has(p.staffId)} size={30} />
                        {p.joinedOn && p.joinedOn > `${firstMonth}-01` ? <span className="block text-xs text-caution">{t.joined(longDate(p.joinedOn))}</span> : null}
                        {wrong ? <span className="block text-xs text-danger">{t.problem[wrong]}</span> : locked ? <span className="block text-xs text-muted-foreground">{t.own}</span> : null}
                      </td>
                      {cols.map((col) => (
                        <td key={col} className={cn((col === "advance" || col === "last") && "border-l !pl-3", (col === "owed" || col === "last") && "!pr-[18px]")}>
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
                              disabled={locked || (col === "back" && !row.advance && !row.back) || (row.kind === "none" && (col === "amount" || col === "pf" || col === "tax")) || (row.kind !== "monthly" && col === "last")}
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
      <p className="mt-3 text-[12.5px] text-muted-foreground">{way === "full" ? `${t.gridNoteOld} ${t.gridNoteFull}` : t.gridNote}</p>

      <div className="sticky bottom-5 z-20 mt-5 flex items-center gap-4 rounded-[14px] bg-foreground py-3 pr-3 pl-5 text-[13.5px] text-white shadow-pop">
        <span className="min-w-0">
          <b className="block font-semibold tabular-nums">
            {t.filled(totals.set, order.length, rupees(totals.monthly))}
            {totals.daily ? t.daily(totals.daily) : null}
          </b>
          <span className={cn("block truncate text-[12.5px]", totals.wrong ? "text-[#FFB4AB]" : "text-white/60")}>{totals.wrong ? t.fix(totals.wrong) : unanswered ? t.check.open(unanswered) : without && totals.set ? t.emptyOk(without) : blank ? t.check.blank(blank) : t.kept}</span>
        </span>
        <button type="button" className={cn(btn.pri, "ml-auto")} disabled={starting || totals.wrong > 0 || totals.set === 0} onClick={() => (differ.length ? setChecking(true) : submit())}>
          {starting ? <Spinner /> : null}
          {t.start}
        </button>
      </div>
      {checking && differ.length ? (
        <DeskDialog title={t.check.title} body={t.check.body} confirm={t.start} xwide pending={starting} disabled={unanswered > 0 || totals.wrong > 0} onClose={() => setChecking(false)} onSubmit={submit}>
          <div className="max-h-[52vh] overflow-auto">
            <table className="w-full min-w-[640px] text-[13.5px]">
              <thead>
                <tr>
                  <th className={th}>{t.check.cols.person}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.usual}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.last}</th>
                  <th className={cn(th, "text-right")}>{t.check.cols.diff}</th>
                  <th className={cn(th, "pl-4")}>{t.check.cols.why}</th>
                </tr>
              </thead>
              <tbody>
                {differ.map((p) => {
                  const row = grid[p.staffId]!;
                  const { diff, state } = lastCheck(row);
                  const last = toPaise(row.last);
                  return (
                    <tr key={p.staffId} className="[&>td]:border-b [&>td]:py-2">
                      <td>
                        <b className="font-semibold">{p.name}</b>
                        {twins.has(p.staffId) ? <span className="block text-xs text-muted-foreground">{p.employeeCode}</span> : null}
                        {!row.pf && diff > 0n && Number(row.amount) >= 15000 ? <span className="block text-xs text-caution">{t.check.noPf}</span> : null}
                      </td>
                      <td className="text-right tabular-nums">{rupees(fromPaise(last + diff))}</td>
                      <td className="text-right tabular-nums">{rupees(row.last)}</td>
                      <td className={cn("text-right font-semibold whitespace-nowrap tabular-nums", state === "open" ? "text-caution" : "text-muted-foreground")}>
                        {diff > 0n ? "+" : "−"}
                        {rupees(fromPaise(diff > 0n ? diff : -diff))}
                      </td>
                      <td className="!pl-4">
                        <select className={cn(inputClass, "min-w-[190px]")} aria-label={`${t.check.cols.why}, ${p.name}`} value={reasonOf(row, diff)} onChange={(e) => change(p.staffId, { why: reasonFor(e.target.value, diff) })}>
                          <option value="">{t.check.pick}</option>
                          {t.check.reasons.map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {blank ? <p className="text-[12.5px] text-muted-foreground">{t.check.blank(blank)}</p> : null}
        </DeskDialog>
      ) : null}
    </div>
  );
}
