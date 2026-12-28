"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { AlertTriangleIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon, PlusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffAttCopy as c } from "./copy";
import { GROUPS, addMonths, dayName, monthName, spanOf, useAttScope, useSave, weekdayOf, type Calendar, type CalendarDay, type Group } from "./data";
import { calendarRuns, staffDiffer } from "./logic";
import { AttendanceReady, type ReadyInfo } from "./ready";
import { Card, CardHead, DeskDialog, Failed, Field, PageHead, Seg, Skeleton, Strip, Tag, btn, inputClass } from "./ui";

const t = c.calendar;
const f = c.calendarForm;
const SCHOOL_CALENDAR = "/attendance/calendar";
type Open = { from: CalendarDay | null; to: CalendarDay | null };

const everyoneOff = (d: CalendarDay) => !d.groups.teaching.in && !d.groups.office.in && (d.students === "off" || d.students === "unset");
const who = (d: CalendarDay) =>
  everyoneOff(d)
    ? t.everyoneOff
    : [...(d.students === "unset" ? [] : [t.inOff(t.students, d.students !== "off")]), ...GROUPS.map((g) => t.inOff(c.groupShort[g], d.groups[g].in))]
        .map((x, i) => (i ? x.toLowerCase() : x))
        .join(", ");

export function StaffCalendarPage() {
  return <AttendanceReady>{(info) => <CalendarBody info={info} />}</AttendanceReady>;
}

function CalendarBody({ info }: { info: ReadyInfo }) {
  const { scope, can } = useAttScope();
  const { has } = useActiveContext();
  const router = useRouter();
  const asked = useSearchParams().get("month");
  const month = asked && /^\d{4}-\d{2}$/.test(asked) ? asked : info.today.slice(0, 7);
  const page = trpc.staffAttendance.calendar.month.useQuery({ ...scope, month }, { placeholderData: keepPreviousData });
  const [open, setOpen] = useState<Open | null>(null);
  const data = page.data;
  if (page.error && !data) return <Failed onRetry={() => void page.refetch()} />;
  const go = (m: string) => router.replace(`/staff/calendar?month=${m}`, { scroll: false });
  const seesSchool = has("attendance:read");
  const open_ = can.manage ? (from: CalendarDay, to = from) => setOpen({ from, to }) : undefined;
  return (
    <div className="pb-12">
      <PageHead
        title={t.title}
        sub={t.sub}
        right={
          <>
            {seesSchool ? (
              <Link href={SCHOOL_CALENDAR} className={btn.sec} title={t.holidayHint}>
                <PlusIcon />
                {t.holiday}
              </Link>
            ) : null}
            {can.manage ? (
              <button type="button" className={btn.pri} disabled={!data} onClick={() => setOpen({ from: null, to: null })}>
                <PencilIcon />
                {t.change}
              </button>
            ) : null}
          </>
        }
      />
      {data && !data.hasSchoolCalendar ? (
        <Strip
          tone="warn"
          icon={<AlertTriangleIcon />}
          title={t.noSchool}
          action={
            seesSchool ? (
              <Link href={SCHOOL_CALENDAR} className={btn.secSm}>
                {t.openSchool}
              </Link>
            ) : null
          }
        >
          {t.noSchoolSub}
        </Strip>
      ) : null}
      <div className={cn("grid items-start gap-4 transition-opacity xl:grid-cols-[minmax(0,1fr)_310px]", page.isPlaceholderData && "opacity-60")}>
        {data ? (
          <Month
            data={data}
            previous={month > info.settings.startsOn.slice(0, 7) ? () => go(addMonths(month, -1)) : null}
            next={() => go(addMonths(month, 1))}
            month={month}
            onOpen={open_}
          />
        ) : (
          <Skeleton className="h-[640px] w-full rounded-[14px]" />
        )}
        {data ? <Side data={data} onOpen={open_} /> : <Skeleton className="h-96 w-full rounded-[14px]" />}
      </div>
      {open && data ? <DayDialog open={open} today={data.today} startsOn={data.startsOn} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function Month({ data, month, previous, next, onOpen }: { data: Calendar; month: string; previous: (() => void) | null; next: () => void; onOpen?: (d: CalendarDay) => void }) {
  const lead = (weekdayOf(data.days[0]!.date) + 6) % 7;
  const tail = (7 - ((lead + data.days.length) % 7)) % 7;
  const counts = t.workingCounts(data.days.filter((d) => d.groups.teaching.in).length, data.days.filter((d) => d.groups.office.in).length);
  const blank = (n: number, at: string) => Array.from({ length: n }, (_, i) => <div key={`${at}${i}`} className="bg-sunk" aria-hidden />);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-[18px] py-3">
        <h2 className="font-heading text-xl font-semibold">{monthName(month)}</h2>
        <span className="ml-auto text-[12.5px] text-muted-foreground">
          {t.working} <b className="font-semibold text-foreground">{counts.teaching}</b>, <b className="font-semibold text-foreground">{counts.office}</b>
        </span>
        <button type="button" className={btn.iconSm} aria-label={t.previous} title={t.previous} disabled={!previous} onClick={previous ?? undefined}>
          <ChevronLeftIcon />
        </button>
        <button type="button" className={btn.iconSm} aria-label={t.next} title={t.next} onClick={next}>
          <ChevronRightIcon />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-px border-t bg-[#E9EBEF]">
        {[1, 2, 3, 4, 5, 6, 0].map((i) => (
          <div key={i} className="bg-card px-2.5 py-2 text-xs font-semibold text-muted-foreground">
            {c.weekdays[i]}
          </div>
        ))}
        {blank(lead, "a")}
        {data.days.map((d) => (
          <DayCell key={d.date} day={d} today={data.today} before={d.date < data.startsOn} onOpen={onOpen} />
        ))}
        {blank(tail, "z")}
      </div>
    </Card>
  );
}

function DayCell({ day: d, today, before, onOpen }: { day: CalendarDay; today: string; before: boolean; onOpen?: (d: CalendarDay) => void }) {
  const off = everyoneOff(d);
  const differ = !off && staffDiffer(d);
  const line = (label: string, isIn: boolean) => (
    <span key={label} className={cn("flex items-center gap-1.5 text-xs", isIn ? "font-semibold text-primary-strong" : "text-muted-foreground")}>
      <i aria-hidden className={cn("size-[7px] shrink-0 rounded-full", isIn ? "bg-present" : "shadow-[inset_0_0_0_1.5px_#98A2B3]")} />
      {t.inOff(label, isIn)}
    </span>
  );
  const body = (
    <>
      <span className={cn("font-heading text-base leading-none font-medium tabular-nums", d.date === today && "grid size-6 place-items-center rounded-full bg-primary text-[13px] text-white")}>{Number(d.date.slice(8))}</span>
      {d.name ? <span className="mt-0.5 line-clamp-2 text-xs leading-tight font-semibold">{d.name}</span> : null}
      {differ ? (
        <>
          {d.students === "unset" ? null : line(t.students, d.students !== "off")}
          {GROUPS.map((g) => line(c.groupShort[g], d.groups[g].in))}
        </>
      ) : off ? (
        <span className="text-xs text-muted-foreground">{d.name ? t.everyoneOff : t.off}</span>
      ) : d.students === "half" ? (
        <span className="text-xs text-muted-foreground">{t.halfDay}</span>
      ) : null}
    </>
  );
  const look = cn("flex min-h-24 min-w-0 flex-col items-start gap-1 bg-card px-2.5 py-2 text-left", off && "bg-[#EEF0F4]", differ && "bg-[#F8F7FF] shadow-[inset_0_3px_0_var(--area-classes)]", before && "opacity-50");
  const label = `${dayName(d.date)}${d.name ? `, ${d.name}` : ""}: ${who(d)}`;
  return onOpen && !before ? (
    <button type="button" aria-label={label} onClick={() => onOpen(d)} className={cn(look, "outline-none hover:brightness-[0.98] focus-visible:shadow-[inset_0_0_0_2px_var(--primary)]")}>
      {body}
    </button>
  ) : (
    <div aria-label={label} title={before ? t.beforeStart : undefined} className={look}>
      {body}
    </div>
  );
}

function Side({ data, onOpen }: { data: Calendar; onOpen?: (from: CalendarDay, to: CalendarDay) => void }) {
  const runs = calendarRuns(data.days);
  return (
    <Card className="overflow-hidden">
      <CardHead title={t.list} />
      {runs.length ? (
        <ul className="divide-y">
          {runs.map(({ from, to }) => {
            const changed = GROUPS.some((g) => from.groups[g].why === "change");
            const body = (
              <>
                <b className="block text-[13.5px] font-semibold">{from.name ?? t.unnamed}</b>
                <span className="mt-0.5 block text-[12.5px] text-muted-foreground">
                  {spanOf(from.date, to.date)} · {who(from)}
                </span>
                <span className="mt-1.5 block">
                  {staffDiffer(from) ? (
                    <Tag tone="neu" className="bg-area-classes-tint text-area-classes">
                      {t.differ}
                    </Tag>
                  ) : (
                    <Tag tone="neu">{changed ? t.changed : t.fromSchool}</Tag>
                  )}
                </span>
              </>
            );
            const look = "block w-full px-[18px] py-3 text-left";
            return (
              <li key={from.date}>
                {onOpen && from.date >= data.startsOn ? (
                  <button type="button" onClick={() => onOpen(from, to)} className={cn(look, "outline-none hover:bg-sunk focus-visible:bg-sunk")}>
                    {body}
                  </button>
                ) : (
                  <div className={look}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-[18px] pb-4 text-[13.5px] text-muted-foreground">{t.noList}</p>
      )}
      <div className="border-t px-[18px] py-4 text-[12.5px] text-muted-foreground">
        <b className="block text-[13px] font-semibold text-foreground">{t.how}</b>
        {t.howSub}
        <ol className="my-2 ml-[18px] list-decimal space-y-1">
          {t.order.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
        {t.howNote}{" "}
        <Link href="/staff/attendance/settings" className={cn(btn.link, "mt-1 block w-fit")}>
          {t.week}
        </Link>
      </div>
    </Card>
  );
}

/** Say who comes in on one day or several. What it does to days already marked shows before it is saved. */
function DayDialog({ open, today, startsOn, onClose }: { open: Open; today: string; startsOn: string; onClose: () => void }) {
  const { scope } = useAttScope();
  const day = open.from;
  const first = day?.date ?? today;
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(open.to?.date ?? first);
  const [name, setName] = useState(day && GROUPS.some((g) => day.groups[g].why === "change") ? (day.name ?? "") : "");
  const [groups, setGroups] = useState<Record<Group, boolean>>({ teaching: day?.groups.teaching.in ?? true, office: day?.groups.office.in ?? true });
  const setDays = trpc.staffAttendance.calendar.setDays.useMutation();
  const clearDays = trpc.staffAttendance.calendar.clearDays.useMutation();
  const { pending, save } = useSave(onClose);

  const whole = Boolean(from && to);
  const ordered = whole && to >= from;
  const asWas = day !== null && from === day.date && to === (open.to?.date ?? day.date) && GROUPS.every((g) => groups[g] === day.groups[g].in);
  const wasChanged = day !== null && GROUPS.some((g) => day.groups[g].why === "change");
  const renamed = wasChanged && name.trim() !== (day?.name ?? "");
  const effect = trpc.staffAttendance.calendar.preview.useQuery({ ...scope, from, to, groups }, { enabled: ordered && from >= startsOn && !asWas, placeholderData: keepPreviousData, staleTime: 0 });
  const lines = asWas || !effect.data ? [] : [effect.data.marksHidden ? f.marks(effect.data.marksHidden) : null, effect.data.leaveBack ? f.back(effect.data.leaveBack) : null, effect.data.toMark ? f.unmarked(effect.data.toMark) : null].filter(Boolean);

  return (
    <DeskDialog
      title={day && from === to ? dayName(from) : f.title}
      body={f.sub}
      confirm={c.save}
      aside={
        wasChanged ? (
          <button type="button" className={btn.ghost} disabled={pending || !ordered} onClick={() => void save(() => clearDays.mutateAsync({ ...scope, from, to }), f.cleared)}>
            {f.reset}
          </button>
        ) : null
      }
      pending={pending}
      disabled={!ordered || (asWas && !renamed)}
      onClose={onClose}
      onSubmit={() => void save(() => setDays.mutateAsync({ ...scope, from, to, groups, name: name.trim() || undefined }), f.saved)}
    >
      <Field label={f.name}>
        <input className={inputClass} maxLength={100} placeholder={day?.name ?? f.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={f.from}>
          <input
            type="date"
            className={inputClass}
            min={startsOn}
            value={from}
            onChange={(e) => {
              if (to === from || to < e.target.value) setTo(e.target.value);
              setFrom(e.target.value);
            }}
          />
        </Field>
        <Field label={f.to} error={whole && !ordered ? f.order : null}>
          <input type="date" className={inputClass} min={from || startsOn} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <div className="divide-y border-y">
        {GROUPS.map((g) => (
          <div key={g} className="flex items-center justify-between py-2 text-[13.5px] font-medium">
            {c.group[g]}
            <Seg
              label={c.group[g]}
              value={groups[g] ? "in" : "off"}
              options={[
                { value: "in", label: f.in },
                { value: "off", label: f.off },
              ]}
              onChange={(v) => setGroups((was) => ({ ...was, [g]: v === "in" }))}
            />
          </div>
        ))}
      </div>
      {from !== to ? <p className="-mt-2 text-xs text-muted-foreground">{f.weekly}</p> : null}
      {day ? (
        <div className="rounded-xl bg-sunk px-3.5 py-2.5 text-[12.5px] text-muted-foreground">
          <b className="block font-semibold text-foreground">{f.now}</b>
          {GROUPS.map((g) => (
            <span key={g} className="block">
              {f.nowLine(c.group[g], day.groups[g].in, f.why[day.groups[g].why])}
            </span>
          ))}
          {wasChanged && day.changedBy ? <span className="block">{f.by(day.changedBy)}</span> : null}
        </div>
      ) : null}
      <div aria-live="polite" className="empty:hidden">
        {lines.length ? (
          <div className="rounded-xl bg-caution-tint px-3.5 py-2.5 text-[13px]">
            {lines.map((x) => (
              <p key={x}>{x}</p>
            ))}
          </div>
        ) : null}
      </div>
    </DeskDialog>
  );
}
