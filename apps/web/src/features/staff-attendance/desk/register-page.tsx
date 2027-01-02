"use client";

import { Popover } from "@base-ui/react/popover";
import { keepPreviousData } from "@tanstack/react-query";
import { DownloadIcon, PrinterIcon, XIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { downloadText, printHtml, toCsv } from "@/features/fees/desk/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { metres, num, staffAttCopy as c } from "./copy";
import { GROUPS, addMonths, clock, dayLong, dayName, jobLine, matches, monthName, spanOf, timeOf, useAttScope, useSave, weekdayOf, whenSaved, type LeaveType, type Register, type StaffDayState, type StaffMark } from "./data";
import { describe, draftOf, leftOf, letterOf, lettersOf, pickable, sameDraft } from "./logic";
import { AttendanceReady, type ReadyInfo } from "./ready";
import { registerHtml, registerSheet } from "./register-print";
import { AttTabs, Card, ClosedStrip, Failed, Nothing, PageHead, SearchBox, Skeleton, Stepper, btn } from "./ui";

const t = c.register;
type Cell = { staffId: string; name: string; date: string; anchor: HTMLElement };

const LOOK: Partial<Record<StaffDayState["kind"], string>> = {
  present: "text-primary-strong hover:bg-primary-tint",
  late: "bg-caution-tint text-caution shadow-[inset_0_0_0_1px_rgb(181_71_8/0.2)]",
  half: "bg-[#F0B45A] text-[#4A2A00]",
  absent: "bg-danger text-white",
  leave: "bg-area-classes-tint text-area-classes",
  on_duty: "bg-area-students-tint text-area-students",
  worked_off: "bg-area-fees text-white",
  unmarked: "bg-card text-caution shadow-[inset_0_0_0_1.5px_#F0B45A]",
  off: "hover:bg-foreground/10",
};
const UNPAID = "bg-card text-danger shadow-[inset_0_0_0_1.5px_var(--danger)]";
const isUnpaid = (s: StaffDayState) => s.kind === "leave" && (s.paid ?? 0) < (s.days ?? 1);
const cellClass = "inline-grid h-[26px] w-5 place-items-center rounded-md align-middle text-[11.5px] font-semibold";

export function StaffRegisterPage() {
  return <AttendanceReady>{(info) => <RegisterBody info={info} />}</AttendanceReady>;
}

function RegisterBody({ info }: { info: ReadyInfo }) {
  const { scope, branch, can } = useAttScope();
  const router = useRouter();
  const asked = useSearchParams().get("month");
  const month = asked && /^\d{4}-\d{2}$/.test(asked) ? asked : info.today.slice(0, 7);
  const page = trpc.staffAttendance.register.useQuery({ ...scope, month }, { placeholderData: keepPreviousData });
  const [query, setQuery] = useState("");
  const [cell, setCell] = useState<Cell | null>(null);
  const data = page.data;
  const go = (m: string) => {
    setCell(null);
    router.replace(`/staff/attendance/register?month=${m}`, { scroll: false });
  };
  const open = useCallback((next: Cell) => setCell(next), []);

  if (page.error && !data) return <Failed onRetry={() => void page.refetch()} />;
  const rows = data?.rows.filter((r) => matches(r.person, query)) ?? [];
  return (
    <div className="pb-12">
      <PageHead
        title={t.title}
        sub={(can.mark && !data?.closed ? t.sub : t.subRead)(monthName(month))}
        right={
          <>
            <Stepper
              label={monthName(month)}
              previous={t.previous}
              next={t.next}
              onPrevious={month > info.settings.startsOn.slice(0, 7) ? () => go(addMonths(month, -1)) : null}
              onNext={() => go(addMonths(month, 1))}
            />
            <button
              type="button"
              className={btn.sec}
              disabled={!data?.rows.length}
              onClick={() => {
                const sheet = registerSheet(data!);
                downloadText(`staff-register-${month}.csv`, toCsv(sheet.header, sheet.lines));
              }}
            >
              <DownloadIcon />
              {t.download}
            </button>
            <button type="button" className={btn.sec} disabled={!data?.rows.length} onClick={() => printHtml(registerHtml(data!, branch), () => toast.error(c.popup))}>
              <PrinterIcon />
              {t.print}
            </button>
          </>
        }
      />
      <AttTabs on="register" />
      {data?.closed && !page.isPlaceholderData ? <ClosedStrip date={`${month}-01`} /> : null}
      <div className="mb-3.5">
        <SearchBox value={query} onChange={setQuery} />
      </div>
      {!data ? (
        <Skeleton className="h-[560px] w-full rounded-[14px]" />
      ) : !data.rows.length ? (
        <Nothing title={t.empty} sub={t.emptySub} />
      ) : !rows.length ? (
        <Nothing title={c.noMatch} sub={c.noMatchSub} />
      ) : (
        <div className={cn("transition-opacity", page.isPlaceholderData && "opacity-60")}>
          <Card className="overflow-hidden">
            <div className="max-h-[calc(100vh-250px)] min-h-72 overflow-auto">
              <Grid data={data} rows={rows} onOpen={open} selected={cell} />
            </div>
          </Card>
          <Legend types={data.types} />
        </div>
      )}
      {cell && data ? <CellPopover key={`${cell.staffId}|${cell.date}`} cell={cell} types={data.types} today={info.today} onClose={() => setCell(null)} /> : null}
    </div>
  );
}

function Grid({ data, rows, onOpen, selected }: { data: Register; rows: Register["rows"]; onOpen: (c: Cell) => void; selected: Cell | null }) {
  const letters = useMemo(() => lettersOf(data.types), [data.types]);
  const head = "sticky top-0 z-[3] h-11 border-b bg-card px-0 text-center text-xs leading-[1.15] font-semibold";
  return (
    <table className="w-full min-w-max border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr>
          <th scope="col" className={cn(head, "left-0 z-[4] w-[160px] min-w-[160px] border-r pl-4 text-left text-muted-foreground")}>
            {t.name}
          </th>
          {data.dates.map((d) => (
            <th key={d} scope="col" className={cn(head, d === data.today && "text-primary")}>
              {Number(d.slice(8))}
              <small className={cn("block text-[10.5px] font-medium text-faint", d === data.today && "text-primary")}>{c.weekdayLetters[weekdayOf(d)]}</small>
            </th>
          ))}
          {(["worked", "leave", "unpaid", "late"] as const).map((k) => (
            <th key={k} scope="col" className={cn(head, "px-1 text-[11.5px] text-muted-foreground")}>
              {t[k]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {GROUPS.map((group) => {
          const mine = rows.filter((r) => r.person.group === group);
          if (!mine.length) return null;
          return [
            <tr key={group}>
              <td className="sticky left-0 z-[2] h-7 border-r border-b bg-sunk pl-4 text-xs font-semibold">{c.group[group]}</td>
              <td colSpan={data.dates.length + 4} className="h-7 border-b bg-sunk pl-2 text-xs text-muted-foreground">
                {t.working(data.off[group].filter((x) => !x).length)}
              </td>
            </tr>,
            ...mine.map((r) => <PersonRow key={r.person.staffId} row={r} data={data} letters={letters} onOpen={onOpen} open={selected?.staffId === r.person.staffId ? selected.date : null} />),
          ];
        })}
      </tbody>
    </table>
  );
}

const PersonRow = memo(function PersonRow({ row, data, letters, onOpen, open }: { row: Register["rows"][number]; data: Register; letters: ReadonlyMap<string, string>; onOpen: (c: Cell) => void; open: string | null }) {
  const { person, states, totals } = row;
  const total = (n: number, bad?: boolean) => <td className={cn("border-b text-center text-[12.5px] font-semibold tabular-nums", n ? bad && "text-danger" : "font-normal text-faint")}>{num(n)}</td>;
  return (
    <tr>
      <th scope="row" className="sticky left-0 z-[2] h-[41px] border-r border-b bg-card pr-2.5 pl-4 text-left whitespace-nowrap">
        <span className="block max-w-[146px] truncate text-[13px] leading-[1.2] font-semibold">{person.name}</span>
        <span className="block max-w-[146px] truncate text-[11.5px] leading-[1.3] font-normal text-muted-foreground">{jobLine(person, { from: data.dates[0]!, to: data.dates.at(-1)! })}</span>
      </th>
      {states.map((s, i) => {
        const date = data.dates[i]!;
        const what = describe(s, data.types);
        // A day off is shaded; so is one somebody came in on, behind their mark.
        const shaded = s.kind === "off" || s.kind === "worked_off";
        return (
          <td key={date} className={cn("h-[41px] min-w-[22px] border-b text-center", shaded && "bg-[#EEF0F4]")}>
            {s.kind === "out" ? (
              <span title={t.legendOut} className={cn(cellClass, "font-normal text-faint")}>
                ·
              </span>
            ) : s.kind === "future" || (s.kind === "off" && date > data.today) ? null : (
              <button
                type="button"
                title={`${dayName(date)}: ${what}`}
                aria-label={`${person.name}, ${dayName(date)}: ${what}`}
                aria-expanded={open === date}
                onClick={(e) => onOpen({ staffId: person.staffId, name: person.name, date, anchor: e.currentTarget })}
                className={cn(cellClass, "outline-none focus-visible:ring-2 focus-visible:ring-foreground aria-expanded:ring-2 aria-expanded:ring-foreground", isUnpaid(s) ? UNPAID : LOOK[s.kind])}
              >
                {letterOf(s, letters)}
              </button>
            )}
          </td>
        );
      })}
      {total(totals.worked)}
      {total(totals.leave)}
      {total(totals.unpaid, true)}
      {total(totals.late)}
    </tr>
  );
});

function Legend({ types }: { types: LeaveType[] }) {
  const letters = lettersOf(types);
  const item = (letter: string, look: string | undefined, text: string) => (
    <li key={text} className="flex items-center gap-1.5">
      <span aria-hidden className={cn(cellClass, "h-[22px] min-w-5", letter.length > 2 && "w-auto px-1.5", look)}>
        {letter}
      </span>
      {text}
    </li>
  );
  const paid = types.filter((x) => x.kind !== "unpaid").map((x) => letters.get(x.id)!);
  return (
    <div className="mt-3 text-[12.5px] text-muted-foreground">
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {item("P", LOOK.present, c.status.present)}
        {item("L", LOOK.late, c.status.late)}
        {item("½", LOOK.half, c.status.half)}
        {item("A", LOOK.absent, c.status.absent)}
        {item(paid.join(" "), LOOK.leave, `${t.legendLeave} (${types.filter((x) => x.kind !== "unpaid").map((x) => x.name.toLowerCase()).join(", ")})`)}
        {item("U", UNPAID, t.legendUnpaid)}
        {item("D", LOOK.on_duty, c.status.on_duty)}
        {item("+", LOOK.worked_off, c.status.worked_off)}
        {item("?", LOOK.unmarked, c.status.unmarked)}
        {item("", "bg-[#E2E5EB]", t.legendOff)}
        {item("·", "font-normal text-faint", t.legendOut)}
      </ul>
      <p className="mt-2">{t.foot}</p>
    </div>
  );
}

/** One person's day: what it is, the buttons to put it right, and everything that was saved for it. */
function CellPopover({ cell, types, today, onClose }: { cell: Cell; types: LeaveType[]; today: string; onClose: () => void }) {
  const { scope, can } = useAttScope();
  const at = { ...scope, staffId: cell.staffId, date: cell.date };
  const { data, error } = trpc.staffAttendance.cell.useQuery(at, { staleTime: 0 });
  const saveDay = trpc.staffAttendance.saveDay.useMutation();
  const { pending, save } = useSave(onClose);
  const future = cell.date > today;

  const set = (mark: StaffMark) => {
    if (!data) return;
    void save(async () => {
      const result = await saveDay.mutateAsync({ ...scope, date: cell.date, people: [{ staffId: cell.staffId, seen: data.seen, mark }], replace: false });
      if (result.conflicts.length) throw new Error(t.clash);
      return result;
    }, t.set(cell.name, dayName(cell.date), mark.kind === "clear" ? t.didNot.toLowerCase() : describe(mark as StaffDayState, types).toLowerCase()));
  };

  const full = data ? pickable(types, data.left, false) : [];
  const halves = data ? pickable(types, data.left, true) : [];
  const choices: { label: string; mark: StaffMark }[] = !data
    ? []
    : data.off.off
      ? [...(["pay", "off", "note"] as const).map((choice) => ({ label: c.choice[choice], mark: { kind: "worked_off" as const, choice } })), { label: t.didNot, mark: { kind: "clear" as const } }]
      : [
          { label: c.status.present, mark: { kind: "present" } },
          { label: c.status.late, mark: { kind: "late", minutes: data.state.kind === "late" ? (data.state.minutes ?? null) : null } },
          { label: c.status.absent, mark: { kind: "absent" } },
          { label: c.status.on_duty, mark: { kind: "on_duty" } },
          ...full.map((x) => ({ label: c.leaveName(x.name), mark: { kind: "leave" as const, typeId: x.id } })),
          ...halves.map((x) => ({ label: t.half(x.name.toLowerCase()), mark: { kind: "half" as const, typeId: x.id, half: data.state.half ?? ("second" as const) } })),
        ];
  const now = data ? draftOf(data.state) : null;
  const low = data ? full.filter((x) => x.kind === "normal" && (leftOf(data.left, x.id)?.days ?? 1) < 1).map((x) => x.name.toLowerCase()) : [];

  return (
    <Popover.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Popover.Portal>
        <Popover.Positioner anchor={cell.anchor} side="bottom" align="center" sideOffset={8} collisionPadding={12} className="z-50">
          <Popover.Popup className="max-h-[min(560px,calc(100vh-40px))] w-[348px] overflow-y-auto rounded-[14px] bg-popover p-4 text-sm shadow-pop outline-none">
            <div className="flex items-start gap-3">
              <div className="min-w-0">
                <Popover.Title className="truncate text-[15px] font-semibold">{cell.name}</Popover.Title>
                <span className="text-[12.5px] text-muted-foreground">
                  {dayLong(cell.date)}
                  {data?.off.off ? ` · ${(data.off.name ?? c.status.off).toLowerCase()}` : ""}
                </span>
              </div>
              <button type="button" className={cn(btn.iconSm, "-mt-1 -mr-1.5 ml-auto")} aria-label={c.close} onClick={onClose}>
                <XIcon />
              </button>
            </div>
            {error ? (
              <p className="mt-3 text-[13px] text-danger">{c.failed}</p>
            ) : !data ? (
              <div aria-busy aria-label={t.loading}>
                <Skeleton className="mt-3 h-4 w-24" />
                <Skeleton className="mt-3 h-32 w-full rounded-lg" />
              </div>
            ) : (
              <>
                <p className="mt-2 font-semibold">{describe(data.state, types)}</p>
                {data.checkIn ? (
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    {c.phones.cell(timeOf(data.checkIn.at), metres(data.checkIn.distance))}
                    {data.checkIn.due ? `, ${c.phones.due(clock(data.checkIn.due.at))}` : ""}
                    {data.checkIn.state === "waiting" ? `. ${c.phones.cellWaiting}` : data.checkIn.state === "refused" ? `. ${c.phones.saidNo(data.checkIn.refusal)}` : ""}
                  </p>
                ) : null}
                {future || data.closed ? (
                  <p className="mt-2 text-[12.5px] text-muted-foreground">{data.closed ? c.closed.cell : t.futureNote}</p>
                ) : can.mark ? (
                  <>
                    {data.off.off ? <p className="mt-1 text-[12.5px] text-muted-foreground">{t.offAsk}</p> : null}
                    <div className={cn("mt-2.5 grid gap-1.5", data.off.off ? "grid-cols-2" : "grid-cols-12")}>
                      {choices.map((x) => {
                        const on = x.mark.kind === "clear" ? now === null : sameDraft(now, x.mark);
                        return (
                          <button
                            key={x.label}
                            type="button"
                            aria-pressed={on}
                            disabled={pending || on}
                            onClick={() => set(x.mark)}
                            className={cn(
                              "min-h-[34px] rounded-[9px] px-1.5 py-1 text-[12.5px] leading-tight font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:hover:bg-transparent",
                              // The four plain marks share the first row, then leave in threes.
                              !data.off.off && ("typeId" in x.mark ? "col-span-4" : "col-span-3"),
                              on && "shadow-[inset_0_0_0_2px_var(--foreground)]",
                              pending && !on && "opacity-50",
                            )}
                          >
                            {x.label}
                          </button>
                        );
                      })}
                    </div>
                    {low.length && !data.off.off ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t.noneLeft(low.join(" or "))}</p> : null}
                  </>
                ) : null}
                <History rows={data.history} types={types} />
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

type Entry = { at: string; by: string | null; self: boolean; entry: { kind: "mark"; status: string | null; minutes: number | null; choice: "pay" | "off" | "note" | null } | { kind: "leave"; typeId: string; from: string; to: string; half: string | null; cancelled: boolean } };

function History({ rows, types }: { rows: readonly Entry[]; types: LeaveType[] }) {
  if (!rows.length) return <p className="mt-3 border-t pt-3 text-[12.5px] text-muted-foreground">{t.noHistory}</p>;
  const say = ({ entry: e }: Entry) => {
    if (e.kind === "leave") {
      const type = types.find((x) => x.id === e.typeId);
      const what = `${e.half ? `${c.status.half}, ` : ""}${type ? c.leaveName(type.name).toLowerCase() : c.status.leave.toLowerCase()}`;
      return `${t.history.leave(what.replace(/^./, (x) => x.toUpperCase()), spanOf(e.from, e.to))}${e.cancelled ? ` (${t.history.cancelled})` : ""}`;
    }
    if (!e.status) return t.history.back;
    return t.history.marked(describe({ kind: e.status as StaffDayState["kind"], minutes: e.minutes, ...(e.choice ? { choice: e.choice } : {}) }, types).toLowerCase());
  };
  return (
    <ul className="mt-3 grid gap-2 border-t pt-3 text-[12.5px]">
      {rows.map((r) => (
        <li key={`${r.at}${r.entry.kind}`}>
          {say(r)}
          <span className="block text-muted-foreground">
            {[r.by, whenSaved(r.at), r.self ? t.history.self : null].filter(Boolean).join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
