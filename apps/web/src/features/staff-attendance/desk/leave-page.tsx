"use client";

import { InfoIcon, PlusIcon } from "lucide-react";
import { keepPreviousData } from "@tanstack/react-query";
import Link from "@/components/link";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { num, staffAttCopy as c } from "./copy";
import { dayFull, jobLine, matches, spanOf, useAttScope, type LeavePage, type LeaveRow, type Person } from "./data";
import { BalanceDialog, LeaveDialog } from "./leave-dialogs";
import { AttendanceReady } from "./ready";
import { Card, CardHead, Failed, PageHead, PageSkeleton, PersonCell, RowMenu, SearchBox, Strip, Tag, btn, inputClass, td, th } from "./ui";

const t = c.leave;
const RECENT = 6;
type Open = { kind: "leave"; staffId?: string; leave?: LeaveRow } | { kind: "days"; person: Person };

export function StaffLeavePage() {
  return <AttendanceReady>{() => <LeaveBody />}</AttendanceReady>;
}

function LeaveBody() {
  const { scope, can } = useAttScope();
  const [year, setYear] = useState<number>();
  const page = trpc.staffAttendance.leave.page.useQuery({ ...scope, ...(year ? { year } : {}) }, { placeholderData: keepPreviousData });
  const [open, setOpen] = useState<Open | null>(null);
  const [query, setQuery] = useState("");
  const data = page.data;
  if (page.error && !data) return <Failed onRetry={() => void page.refetch()} />;
  if (!data) return <PageSkeleton />;

  const people = data.people.filter((p) => !p.leftOn || p.leftOn >= data.today);
  const start = `${data.year}-04-01`;
  // Leave taken before mskool is asked for once, and only while nobody has typed any.
  const askTaken = can.manage && data.startsOn > start && data.startsOn <= `${data.year + 1}-03-31` && !data.typed.some((x) => x.takenBefore > 0);
  return (
    <div className={cn("pb-12 transition-opacity", page.isPlaceholderData && "opacity-60")}>
      <PageHead
        title={t.title}
        sub={t.sub(dayFull(start), dayFull(`${data.year + 1}-03-31`))}
        right={
          <>
            {data.years.length > 1 ? (
              <select className={cn(inputClass, "w-32")} aria-label={t.year} value={data.year} onChange={(e) => setYear(Number(e.target.value))}>
                {data.years.map((y) => (
                  <option key={y} value={y}>
                    {`${y}-${String(y + 1).slice(2)}`}
                  </option>
                ))}
              </select>
            ) : null}
            {can.mark ? (
              <button type="button" className={btn.pri} onClick={() => setOpen({ kind: "leave" })}>
                <PlusIcon />
                {t.record}
              </button>
            ) : null}
          </>
        }
      />
      {askTaken ? (
        <Strip
          tone="info"
          icon={<InfoIcon />}
          title={t.takenNotice}
          action={
            <Link href="/staff/leave/taken" className={btn.secSm}>
              {t.takenGo}
            </Link>
          }
        >
          {t.takenNoticeSub(dayFull(start))}
        </Strip>
      ) : null}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="overflow-hidden">
          <CardHead
            title={t.daysLeft}
            meta={c.people(people.length)}
            right={
              <>
                {can.manage && !askTaken ? (
                  <Link href="/staff/leave/taken" className={btn.ghostSm}>
                    {t.taken}
                  </Link>
                ) : null}
                <Link href="/staff/attendance/settings" className={btn.ghostSm}>
                  {t.types}
                </Link>
              </>
            }
          />
          {people.length > 12 ? (
            <div className="px-[18px] pb-3">
              <SearchBox value={query} onChange={setQuery} />
            </div>
          ) : null}
          <Balances data={data} people={people.filter((p) => matches(p, query))} canMark={can.mark} canManage={can.manage} onOpen={setOpen} />
        </Card>
        <Side data={data} canMark={can.mark} onOpen={(leave) => setOpen({ kind: "leave", leave })} />
      </div>
      {open?.kind === "leave" ? (
        <LeaveDialog key={open.leave?.id ?? open.staffId ?? "new"} page={data} staffId={open.staffId} leave={open.leave} onOpen={(leave) => setOpen({ kind: "leave", leave })} onClose={() => setOpen(null)} />
      ) : null}
      {open?.kind === "days" ? <BalanceDialog page={data} person={open.person} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function Balances({ data, people, canMark, canManage, onOpen }: { data: LeavePage; people: Person[]; canMark: boolean; canManage: boolean; onOpen: (o: Open) => void }) {
  // Long leave like maternity is for a few people, so it shows in the list of leave and not as a column.
  const shown = data.types.filter((x) => x.kind === "normal" && !x.everyDay && !x.archived);
  const earned = data.types.find((x) => x.kind === "earned");
  const of = (staffId: string, typeId: string) => data.balances.find((b) => b.staffId === staffId && b.typeId === typeId);
  if (!people.length) return <p className="border-t px-[18px] py-8 text-center text-muted-foreground">{c.noMatch}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={cn(th, "pl-[18px]")}>{t.cols.person}</th>
            {shown.map((x) => (
              <th key={x.id} className={th}>
                {x.name}
              </th>
            ))}
            <th className={cn(th, "text-right")}>{t.cols.earned}</th>
            <th className={cn(th, "text-right")}>{t.cols.unpaid}</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {people.map((p) => {
            const unpaid = data.balances.filter((b) => b.staffId === p.staffId).reduce((n, b) => n + b.unpaid, 0);
            const extra = earned ? (of(p.staffId, earned.id)?.left ?? 0) : 0;
            return (
              <tr key={p.staffId} className="hover:[&>td]:bg-sunk">
                <td className={cn(td, "max-w-[230px] pl-[18px]")}>
                  <PersonCell person={p} sub={jobLine(p, { from: `${data.year}-04-01`, to: data.today })} />
                </td>
                {shown.map((x) => {
                  const b = of(p.staffId, x.id);
                  return (
                    <td key={x.id} className={td}>
                      {!b ? c.none : b.total === null ? <span className="text-muted-foreground">{b.used ? t.used(num(b.used)) : c.none}</span> : <Left left={b.left ?? 0} total={b.total} />}
                    </td>
                  );
                })}
                <td className={cn(td, "text-right tabular-nums", extra ? "font-semibold" : "text-faint")}>{extra ? num(extra) : c.none}</td>
                <td className={cn(td, "text-right tabular-nums", unpaid ? "font-semibold text-danger" : "text-faint")}>{unpaid ? num(unpaid) : c.none}</td>
                <td className={cn(td, "pr-3 text-right")}>
                  <span className="inline-flex items-center gap-1">
                    {canMark ? (
                      <button type="button" className={btn.secSm} aria-label={t.recordFor(p.name)} onClick={() => onOpen({ kind: "leave", staffId: p.staffId })}>
                        {t.recordShort}
                      </button>
                    ) : null}
                    <RowMenu items={[canManage && { label: t.changeDays, onClick: () => onOpen({ kind: "days", person: p }) }]} />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Left({ left, total }: { left: number; total: number }) {
  const pct = total ? Math.min(100, (left / total) * 100) : 0;
  return (
    <span className="flex items-center gap-2">
      <b className={cn("min-w-[22px] font-semibold tabular-nums", !left && "text-danger")}>{num(left)}</b>
      <span className="min-w-10 text-faint">{t.of(num(total))}</span>
      <span className="h-1.5 w-9 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
        <i className={cn("block h-full rounded-full", pct < 35 ? "bg-[#F0B45A]" : "bg-present")} style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

function Side({ data, canMark, onOpen }: { data: LeavePage; canMark: boolean; onOpen: (leave: LeaveRow) => void }) {
  const [all, setAll] = useState(false);
  const away = data.leaves.filter((l) => l.to >= data.today).sort((a, b) => (a.from < b.from ? -1 : 1));
  const past = data.leaves.filter((l) => l.to < data.today).sort((a, b) => (a.from < b.from ? 1 : -1));
  const item = (l: LeaveRow) => <LeaveItem key={l.id} leave={l} data={data} onOpen={canMark ? () => onOpen(l) : undefined} />;
  return (
    <div className="grid gap-4">
      <Card className="overflow-hidden">
        <CardHead title={t.awayNext} />
        {away.length ? <div className="divide-y">{away.map(item)}</div> : <p className="px-[18px] pb-4 text-[13.5px] text-muted-foreground">{t.nobodyAway}</p>}
      </Card>
      <Card className="overflow-hidden">
        <CardHead title={t.recent} />
        {past.length ? <div className="divide-y">{(all ? past : past.slice(0, RECENT)).map(item)}</div> : <p className="px-[18px] pb-4 text-[13.5px] text-muted-foreground">{t.noRecent}</p>}
        {past.length > RECENT ? (
          <div className="border-t px-3 py-2">
            <button type="button" className={btn.ghostSm} onClick={() => setAll((v) => !v)}>
              {all ? t.showLess : t.showAll(past.length)}
            </button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function LeaveItem({ leave: l, data, onOpen }: { leave: LeaveRow; data: LeavePage; onOpen?: () => void }) {
  const person = data.people.find((p) => p.staffId === l.staffId);
  const type = data.types.find((x) => x.id === l.typeId)?.name ?? c.status.leave;
  if (!person) return null;
  const now = l.from <= data.today && l.to >= data.today;
  const body = (
    <>
      <PersonCell person={person} size={30} sub={`${l.half ? t.halfPrefix(type) : type} · ${spanOf(l.from, l.to)}`} />
      <span className="ml-auto shrink-0 text-right text-[12.5px] text-muted-foreground">
        {now ? (
          <Tag tone="neu" className="bg-area-classes-tint text-area-classes">
            {t.awayNow}
          </Tag>
        ) : null}
        {l.paid ? <span className="block">{t.paid(l.paid)}</span> : null}
        {l.unpaid ? <span className="block text-danger">{t.notPaid(l.unpaid)}</span> : null}
      </span>
    </>
  );
  const look = "flex w-full items-center gap-3 px-[18px] py-2.5 text-left";
  return onOpen ? (
    <button type="button" title={l.note ?? undefined} onClick={onOpen} className={cn(look, "outline-none hover:bg-sunk focus-visible:bg-sunk")}>
      {body}
    </button>
  ) : (
    <div title={l.note ?? undefined} className={look}>
      {body}
    </div>
  );
}
