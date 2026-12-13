"use client";

import { ClipboardPasteIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { num, staffAttCopy as c } from "./copy";
import { addDays, dayFull, jobLine, useAttScope, useSave, type LeavePage } from "./data";
import { DaysInput } from "./leave-dialogs";
import { pasteDays, readDays } from "./logic";
import { AttendanceReady } from "./ready";
import { Card, Failed, NoAccess, PageHead, PageSkeleton, PersonCell, SaveBar, btn, th } from "./ui";

const t = c.taken;

/** Leave taken this year before mskool began counting, typed or pasted once for everyone (G5). */
export function LeaveTakenPage() {
  return <AttendanceReady>{() => <TakenLoader />}</AttendanceReady>;
}

function TakenLoader() {
  const { scope, can } = useAttScope();
  const page = trpc.staffAttendance.leave.page.useQuery(scope, { enabled: can.manage });
  if (!can.manage) return <NoAccess />;
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;
  if (!page.data) return <PageSkeleton />;
  return <TakenGrid data={page.data} />;
}

function TakenGrid({ data }: { data: LeavePage }) {
  const { scope } = useAttScope();
  const router = useRouter();
  const saveBalances = trpc.staffAttendance.leave.saveBalances.useMutation();
  const { pending, save } = useSave(() => router.push("/staff/leave"));
  const table = useRef<HTMLTableElement>(null);
  const people = data.people.filter((p) => !p.leftOn || p.leftOn >= data.today);
  const types = data.types.filter((x) => x.kind === "normal" && x.daysPerYear !== null && !x.archived);
  const saved = useMemo(
    () => Object.fromEntries(data.typed.filter((x) => x.takenBefore > 0).map((x) => [`${x.staffId}|${x.typeId}`, String(x.takenBefore)])) as Record<string, string>,
    [data.typed],
  );
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [pasted, setPasted] = useState(0);
  const grid = { ...saved, ...edits };
  const total = (staffId: string, typeId: string) => data.balances.find((b) => b.staffId === staffId && b.typeId === typeId)?.total ?? null;
  const over = (staffId: string, typeId: string) => {
    const max = total(staffId, typeId);
    return max !== null && Number(readDays(grid[`${staffId}|${typeId}`] ?? "") || 0) > max;
  };

  const keys = people.flatMap((p) => types.map((x) => ({ staffId: p.staffId, typeId: x.id, key: `${p.staffId}|${x.id}` })));
  const changed = keys.filter(({ key }) => key in edits && readDays(edits[key]!) !== readDays(saved[key] ?? ""));
  const bad = keys.filter(({ key }) => readDays(grid[key] ?? "") === null).length;
  const withLeave = people.filter((p) => types.some((x) => Number(readDays(grid[`${p.staffId}|${x.id}`] ?? "") || 0) > 0)).length;

  /** Enter and the arrow keys walk the column, as they do in Excel. */
  const move = (e: React.KeyboardEvent, row: number, col: number) => {
    const step = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    table.current?.querySelector<HTMLElement>(`[data-cell="${row + step}-${col}"]`)?.focus();
  };
  const paste = (e: React.ClipboardEvent, row: string, col: string) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const result = pasteDays(edits, people.map((p) => p.staffId), types.map((x) => x.id), { row, col }, text);
    setEdits(result.grid);
    setPasted(result.cells);
  };

  const from = `${data.year}-04-01`;
  const until = data.startsOn > from ? addDays(data.startsOn, -1) : null;
  return (
    <div className="pb-20">
      <PageHead title={t.title} sub={until ? t.subRange(dayFull(from), dayFull(until)) : t.sub(dayFull(from))} />
      <Card className="max-w-[860px] overflow-hidden">
        <p role="status" className="flex items-center gap-2 border-b px-[18px] py-3 text-[13px] text-muted-foreground">
          <ClipboardPasteIcon className="size-4 text-area-classes" aria-hidden />
          {pasted ? t.pasted(pasted) : t.paste}
        </p>
        <div className="overflow-x-auto">
          <table ref={table} className="w-full border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{c.leave.cols.person}</th>
                {types.map((x) => (
                  <th key={x.id} className={cn(th, "w-[150px]")}>
                    {x.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {people.map((p, r) => (
                <tr key={p.staffId} className="focus-within:[&>td]:bg-sunk">
                  <td className="border-b py-1.5 pl-[18px]">
                    <PersonCell person={p} size={30} sub={jobLine(p, { from, to: data.today })} />
                  </td>
                  {types.map((x, i) => {
                    const key = `${p.staffId}|${x.id}`;
                    const max = total(p.staffId, x.id);
                    return (
                      <td key={x.id} className="border-b px-3.5 py-1.5">
                        <span className="flex items-center gap-2">
                          <DaysInput
                            data-cell={`${r}-${i}`}
                            label={`${p.name}, ${x.name}`}
                            className="w-16 px-2 text-right font-semibold"
                            value={grid[key] ?? ""}
                            onChange={(v) => setEdits((was) => ({ ...was, [key]: v }))}
                            onKeyDown={(e) => move(e, r, i)}
                            onPaste={(e) => paste(e, p.staffId, x.id)}
                          />
                          <span className={cn("text-xs text-faint", over(p.staffId, x.id) && "text-caution")} title={over(p.staffId, x.id) ? t.over : undefined}>
                            {max === null ? "" : t.of(num(max))}
                          </span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="max-w-[860px]">
        <SaveBar
          actions={
            <>
              <button type="button" className={cn(btn.ghost, "text-white hover:bg-white/10")} onClick={() => router.push("/staff/leave")}>
                {c.cancel}
              </button>
              <button
                type="button"
                className={btn.pri}
                disabled={pending || bad > 0 || !changed.length}
                onClick={() =>
                  void save(
                    () => saveBalances.mutateAsync({ ...scope, year: data.year, rows: changed.map((x) => ({ staffId: x.staffId, typeId: x.typeId, takenBefore: readDays(edits[x.key]!) || 0 })) }),
                    t.saved,
                  )
                }
              >
                {pending ? <Spinner /> : null}
                {c.save}
              </button>
            </>
          }
        >
          <b className="mr-2 font-semibold text-white">{t.count(withLeave)}</b>
          {bad ? <span className="text-[#FFB4AB]">{t.fix(bad)}</span> : changed.length ? null : t.unchanged}
        </SaveBar>
      </div>
    </div>
  );
}
