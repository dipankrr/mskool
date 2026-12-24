"use client";

import type { ReactNode } from "react";

import { dayLong, timeOf } from "@/features/attendance/desk/shared";
import { useActiveContext } from "@/features/session/active-context";
import { cn } from "@/lib/utils";

import { AttendanceCard } from "./attendance-card";
import { CalendarCard } from "./calendar-card";
import { homeCopy } from "./copy";
import { useAttendance, useBase, useFees, useNow } from "./data";
import { DuesCard } from "./dues-card";
import { FeedCard } from "./feed-card";
import { FeesCard } from "./fees-card";
import { GlanceCard } from "./glance-card";
import { Kpis } from "./kpis";
import { weekdayOf } from "./logic";
import { NeedsYou } from "./needs-you";
import { QuickActions } from "./quick-actions";
import { SectionsTable } from "./sections-table";
import { TimetableCard } from "./timetable-card";
import { TipLayer } from "./tip";

const t = homeCopy.greet;

/** Week 1 is the one the session starts in; weeks turn over on Monday. */
function weekOf(start: string, today: string): number {
  return Math.floor((Date.parse(today) - Date.parse(start) + weekdayOf(start) * 86_400_000) / (7 * 86_400_000)) + 1;
}

/**
 * HOME (ADR-106). Mockup: docs/design/web/prototype/home.html, plus the day's
 * timetable. Every card reads for itself and shows only to those who may see
 * what is in it, so an accountant's Home is fees and a teacher's is classes.
 */
export function HomePage() {
  const { me, activeSession } = useActiveContext();
  const { session, today, has } = useBase();
  const now = useNow();
  const attendance = useAttendance();
  const fees = useFees();
  const name = me.user.name.split(" ")[0] ?? me.user.name;
  const showFees = fees.enabled && !fees.none;
  const dot = <span className="size-[3px] rounded-full bg-faint" aria-hidden />;

  return (
    <div className="pb-8">
      <div className="mt-2 mb-5">
        <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{now < 720 ? t.morning(name) : now < 1020 ? t.afternoon(name) : t.evening(name)}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[14.5px] text-muted-foreground">
          {dayLong(today)}
          {session && today >= session.startDate && today <= session.endDate ? <>{dot}{t.week(weekOf(session.startDate, today), session.name)}</> : null}
          {attendance.updatedAt ? (
            <>
              {dot}
              <span className="inline-flex items-center gap-1.5">
                <i className="size-[7px] rounded-full bg-present shadow-[0_0_0_3px_rgb(47_158_102/0.18)]" aria-hidden />
                {t.updated(timeOf(new Date(attendance.updatedAt).toISOString()))}
              </span>
            </>
          ) : null}
        </p>
        {session && activeSession && activeSession.id !== session.id ? <p className="mt-2 text-[13px] text-caution">{t.running(session.name)}</p> : null}
      </div>

      <QuickActions />

      <div className="grid gap-4 xl:grid-cols-12">
        <Kpis />
        <Cell className="xl:col-span-7"><NeedsYou /></Cell>
        <Cell className="xl:col-span-5"><CalendarCard /></Cell>
        {has("timetable:read") ? <Cell className="xl:col-span-12"><TimetableCard /></Cell> : null}
        {attendance.enabled ? <Cell className={showFees ? "xl:col-span-7" : "xl:col-span-12"}><AttendanceCard /></Cell> : null}
        {showFees ? <Cell className={attendance.enabled ? "xl:col-span-5" : "xl:col-span-12"}><FeesCard /></Cell> : null}
        {showFees ? <Cell className="xl:col-span-7"><DuesCard /></Cell> : null}
        <Cell className={showFees ? "xl:col-span-5" : "xl:col-span-12"}><FeedCard /></Cell>
        {has("student:read") ? <Cell className="xl:col-span-12"><GlanceCard /></Cell> : null}
        {attendance.enabled ? <Cell className="xl:col-span-12"><SectionsTable /></Cell> : null}
      </div>
      <TipLayer />
    </div>
  );
}

const Cell = ({ className, children }: { className: string; children: ReactNode }) => <div className={cn("min-w-0", className)}>{children}</div>;
