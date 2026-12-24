"use client";

import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { dayLong, dayShort } from "@/features/attendance/desk/shared";
import { monthLongYear } from "@/features/fees/desk/format";
import { Card, btn } from "@/features/fees/desk/ui";
import { intlLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { Head, Legend, Swatch, TextLink, pct1 } from "./bits";
import { homeCopy } from "./copy";
import { useBase, useEvents, useTrend } from "./data";
import { addDays, eventsOn, monthGrid, shiftMonth, weekdayOf, type EventKind } from "./logic";
import { tip, type TipRow } from "./tip";

const t = homeCopy.calendar;
export const KIND: Record<EventKind, string> = { exam: "var(--area-exams)", fees: "var(--area-fees)", event: "var(--area-classes)", half: "var(--late)", holiday: "#98A2B3" };
const WEEKDAY = new Intl.DateTimeFormat(intlLocale, { weekday: "short", timeZone: "UTC" });
const weekdayName = (iso: string) => WEEKDAY.format(new Date(`${iso}T00:00:00Z`));

export function CalendarCard() {
  const { today, session, has } = useBase();
  const { events, isOff } = useEvents();
  const trend = useTrend();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const present = new Map((trend.data ?? []).filter((d) => d.marked > 0).map((d) => [d.date, (d.attended / d.marked) * 100]));
  const first = session?.startDate.slice(0, 7) ?? month;
  const last = session?.endDate.slice(0, 7) ?? month;

  const cells = monthGrid(month);
  const pick = (date: string) => {
    setPicked(picked === date ? null : date);
    if (date.slice(0, 7) !== month && date.slice(0, 7) >= first && date.slice(0, 7) <= last) setMonth(date.slice(0, 7));
  };
  const agenda = picked ? [picked] : Array.from({ length: 7 }, (_, i) => addDays(today, i));

  return (
    <Card className="h-full pb-2">
      <Head
        icon={CalendarDaysIcon}
        hue="classes"
        title={t.title}
        right={
          <>
            <div className="flex items-center gap-0.5 [&_button]:grid [&_button]:size-7 [&_button]:place-items-center [&_button]:rounded-lg [&_button]:text-ink-2 [&_button:disabled]:opacity-30 [&_button:hover:enabled]:bg-foreground/5">
              <button type="button" aria-label={t.prev} disabled={month <= first} onClick={() => setMonth(shiftMonth(month, -1))}>
                <ChevronLeftIcon className="size-4" />
              </button>
              <b className="min-w-[104px] text-center text-[13px] font-semibold" aria-live="polite">{monthLongYear(month)}</b>
              <button type="button" aria-label={t.next} disabled={month >= last} onClick={() => setMonth(shiftMonth(month, 1))}>
                <ChevronRightIcon className="size-4" />
              </button>
            </div>
            {has("attendance:read") ? <TextLink href="/attendance/calendar">{t.full}</TextLink> : null}
          </>
        }
      />
      <div className="px-3.5 pt-2.5">
        <div className="grid grid-cols-7 pb-1 text-center text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          {cells.slice(0, 7).map((d) => <span key={d}>{weekdayName(d)}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {cells.map((date) => {
            const on = eventsOn(events, date);
            const holiday = on.find((e) => e.kind === "holiday");
            const exam = on.find((e) => e.kind === "exam" && e.from !== e.to);
            const col = weekdayOf(date);
            const dots = [...new Set(on.filter((e) => e !== holiday && e !== exam).map((e) => e.kind))].slice(0, 3);
            const isToday = date === today;
            const rows: TipRow[] = on.map((e) => [e.title, e.from !== e.to ? `${dayShort(e.from)} – ${dayShort(e.to)}` : e.detail, KIND[e.kind]]);
            const pct = present.get(date);
            if (pct !== undefined) rows.push([pct1(pct), t.present, "var(--present)"]);
            return (
              <button
                key={date}
                type="button"
                onClick={() => pick(date)}
                aria-pressed={picked === date}
                aria-label={[dayLong(date), ...on.map((e) => e.title)].join(", ")}
                {...tip({ title: dayLong(date), rows, note: rows.length ? undefined : isOff(date) ? t.off : t.normal })}
                className="group relative isolate flex h-[42px] flex-col items-center rounded-[9px] pt-1"
              >
                {holiday ? (
                  <span
                    aria-hidden
                    className={cn("absolute inset-y-0.5 -z-10 bg-[#EEF0F3]", date === holiday.from || col === 0 ? "left-[3px] rounded-l-[9px]" : "left-0", date === holiday.to || col === 6 ? "right-[3px] rounded-r-[9px]" : "right-0")}
                  />
                ) : null}
                {exam ? (
                  <span
                    aria-hidden
                    className={cn("absolute bottom-1 h-[3px]", date === exam.from || col === 0 ? "left-2 rounded-l-sm" : "left-0", date === exam.to || col === 6 ? "right-2 rounded-r-sm" : "right-0")}
                    style={{ background: KIND.exam }}
                  />
                ) : null}
                <span
                  className={cn(
                    "h-6 w-7 rounded-[7px] text-[13px] leading-6 font-medium tabular-nums transition-colors group-hover:bg-neutral-tint",
                    date < today && "text-muted-foreground",
                    (holiday || isOff(date)) && "text-faint",
                    date.slice(0, 7) !== month && "text-[#CDD2DA]",
                    isToday && "bg-foreground font-semibold text-white group-hover:bg-foreground",
                    picked === date && !isToday && "bg-card shadow-[inset_0_0_0_1.5px_var(--foreground)]",
                  )}
                >
                  {Number(date.slice(8))}
                </span>
                <span className="mt-1 flex h-[5px] gap-[3px]">
                  {dots.map((k) => <i key={k} className="size-[5px] rounded-full" style={{ background: KIND[k] }} />)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <Legend className="gap-x-3 px-[18px] pt-1.5 text-xs">
        {(["exam", "fees", "event", "half", "holiday"] as const).map((k) => (
          <span key={k}>
            <Swatch color={k === "holiday" ? "#DDE1E7" : KIND[k]} look={k === "exam" ? "bar" : k === "holiday" ? "box" : "dot"} />
            {t.keys[k]}
          </span>
        ))}
      </Legend>
      <div className="mt-3 border-t pt-2.5">
        <div className="flex items-center gap-2 px-[18px] pb-0.5 text-xs">
          <b className="font-semibold tracking-[0.05em] text-muted-foreground uppercase">{picked ? dayLong(picked) : t.next7}</b>
          {picked ? <button type="button" className={cn(btn.link, "ml-auto text-[12.5px]")} onClick={() => setPicked(null)}>{t.back}</button> : null}
        </div>
        <div className="px-2.5 pt-1">
          {agenda.map((date, i) => {
            // A run of days shows once in the week: on its first day, or on the list's first day if it is already going.
            const on = eventsOn(events, date).filter((e) => picked || date === e.from || i === 0);
            const pct = present.get(date);
            if (!on.length && !picked) return null;
            return (
              <div key={date} className="grid grid-cols-[44px_1fr] gap-2.5 rounded-[10px] px-2 py-[7px] hover:bg-sunk">
                <div className="text-center leading-[1.1]">
                  <small className="block text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{date === today ? t.today : weekdayName(date)}</small>
                  <b className={cn("font-heading text-[19px] font-medium", date === today && "mt-0.5 inline-block w-8 rounded-lg bg-foreground leading-[30px] text-white")}>{Number(date.slice(8))}</b>
                </div>
                <div className="flex min-w-0 flex-col gap-[5px] pt-0.5">
                  {on.length ? (
                    on.map((e) => (
                      <div key={e.kind + e.title + e.from} className="relative pl-2.5 text-[13px] leading-[1.35] font-medium">
                        <i className="absolute inset-y-0.5 left-0 w-[3px] rounded-[3px]" style={{ background: KIND[e.kind] }} aria-hidden />
                        {e.title}
                        {e.from !== e.to ? <span className="font-normal text-muted-foreground"> · {dayShort(e.from)} – {dayShort(e.to)}</span> : null}
                        {e.detail ? <small className="block text-xs font-normal text-muted-foreground">{e.detail}</small> : null}
                      </div>
                    ))
                  ) : (
                    <div className="pt-[3px] text-[12.5px] text-muted-foreground">{isOff(date) ? t.off : pct !== undefined ? `${t.normal} · ${pct1(pct)} ${t.present}` : t.nothing}</div>
                  )}
                </div>
              </div>
            );
          })}
          {!picked && !agenda.some((d) => eventsOn(events, d).length) ? <p className="px-2 py-1.5 text-[12.5px] text-muted-foreground">{t.nothingWeek}</p> : null}
        </div>
      </div>
    </Card>
  );
}
