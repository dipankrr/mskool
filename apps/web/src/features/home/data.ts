"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useMemo, useState } from "react";

import { attendedPct, countsList, offWords, sumCounts } from "@/features/attendance/desk/shared";
import { usePolicy } from "@/features/attendance/desk/use-policy";
import { paise } from "@/features/fees/desk/format";
import { useActiveContext } from "@/features/session/active-context";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { homeCopy } from "./copy";
import { addDays, calendarEvents, mainDueDates, nextSchoolDay, runningTotal, weekdayOf, type HomeEvent } from "./logic";
import { monthLong, rupees } from "@/features/fees/desk/format";

/**
 * Home's reads. Each card calls the hooks it needs; the same read is made once
 * however many cards ask. A read the caller may not make never leaves.
 */

type Out = inferRouterOutputs<AppRouter>;
export type SectionToday = Out["home"]["attendanceToday"]["sections"][number];

const MIN = 60_000;

/** Home is about today, so it reads the running session whatever session is picked at the top. */
export function useBase() {
  const { scopeArgs, activeSession, currentSession, has, schoolId, organizationId } = useActiveContext();
  const session = currentSession ?? activeSession;
  const yearId = session?.id ?? "";
  return { args: { ...scopeArgs(), academicYearId: yearId }, yearId, session, has, schoolId, organizationId, ready: Boolean(yearId && schoolId), today: useToday() };
}

/** Minutes after midnight and the date, kept current while the page stays open. */
export function useNow(): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function useToday(): string {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const id = setInterval(() => setToday(todayIso()), MIN);
    return () => clearInterval(id);
  }, []);
  return today;
}

// ── Attendance ─────────────────────────────────────────────────────────────

export function useTrend() {
  const { args, today, has, ready } = useBase();
  return trpc.attendance.trend.useQuery({ ...args, to: today, days: 30 }, { enabled: ready && has("attendance:read"), staleTime: MIN });
}

/**
 * The day the attendance pieces show: today, or on a day with no school the
 * last day that was marked.
 */
export function useAttendance() {
  const { args, today, has, ready, schoolId } = useBase();
  const enabled = ready && has("attendance:read");
  const first = trpc.home.attendanceToday.useQuery({ ...args, date: today }, { enabled, staleTime: 30_000, refetchInterval: 3 * MIN });
  const trend = useTrend();
  const kind = first.data?.day?.kind;
  const off = kind === "holiday" || kind === "weekend";
  const markedToday = first.data?.sections.some((s) => s.marked > 0) ?? false;
  const last = trend.data?.filter((d) => d.date < today).at(-1)?.date ?? null;
  const date = off && !markedToday && last ? last : today;
  const past = trpc.home.attendanceToday.useQuery({ ...args, date }, { enabled: enabled && date !== today, staleTime: 5 * MIN });
  const policy = usePolicy(schoolId ?? "");
  const lateCounts = policy.data?.lateCountsAsPresent ?? true;
  const shown = date === today ? first : past;

  const day = useMemo(() => {
    if (!shown.data) return null;
    // A section with nobody in it has nothing to mark.
    const sections = shown.data.sections.filter((s) => s.students > 0);
    const marked = sections.filter((s) => s.marked > 0);
    const unmarked = sections.filter((s) => s.marked === 0);
    const counts = sumCounts(marked.map((s) => s.counts));
    const [present = 0, late = 0] = countsList(counts);
    return {
      sections,
      marked,
      unmarked,
      counts,
      markedStudents: countsList(counts).reduce((a, n) => a + n, 0),
      attended: present + (lateCounts ? late : 0),
      pct: attendedPct(counts, lateCounts),
      waiting: unmarked.reduce((n, s) => n + s.students, 0),
      // Too few sections in to say anything about the school: show progress, not a percentage.
      early: date === today && marked.length * 2 < sections.length,
    };
  }, [shown.data, lateCounts, date, today]);

  const previous = trend.data?.filter((d) => d.date < date && d.marked > 0) ?? [];
  return {
    enabled,
    loading: first.isLoading || trend.isLoading || (date !== today && past.isLoading),
    failed: first.isError || (date !== today && past.isError),
    retry: () => void Promise.all([first.refetch(), trend.refetch(), past.isError ? past.refetch() : null]),
    updatedAt: first.dataUpdatedAt,
    date,
    isToday: date === today,
    off: off ? { reason: first.data?.day ? offWords(first.data.day) : null } : null,
    wholeSchool: first.data?.wholeSchool ?? false,
    day,
    previous,
    lateCounts,
  };
}

// ── Fees ───────────────────────────────────────────────────────────────────

export function useFees() {
  const { args, has, ready, today } = useBase();
  const enabled = ready && has("fee_report:read");
  const overview = trpc.fees.dashboard.overview.useQuery(args, { enabled, staleTime: 30_000 });
  const desk = trpc.fees.dashboard.desk.useQuery(args, { enabled, staleTime: 30_000 });
  const home = trpc.home.fees.useQuery(args, { enabled, staleTime: 30_000 });

  const month = useMemo(() => {
    const h = home.data;
    const o = overview.data;
    if (!h || !o) return null;
    const day = today.slice(0, 7) === h.month ? Number(today.slice(8)) : 31;
    const now = runningTotal(h.daily, h.month, day);
    const before = h.previousMonth ? runningTotal(h.daily, h.previousMonth, 31) : [];
    const collected = paise(o.collectedThisMonth);
    const sameDay = h.previousMonth ? h.daily.filter((d) => d.date.slice(0, 7) === h.previousMonth && Number(d.date.slice(8)) <= day).reduce((sum, d) => sum + signed(d.amount), 0n) : null;
    return { key: h.month, previous: h.previousMonth, day: now.length, now, before, collected, billed: paise(o.billedThisMonth), sameDay, due: mainDueDates(h.dueDates).find((d) => d.date.startsWith(h.month))?.date ?? null };
  }, [home.data, overview.data, today]);

  return {
    enabled,
    overview: overview.data,
    desk: desk.data,
    home: home.data,
    month,
    loading: overview.isLoading || desk.isLoading || home.isLoading,
    failed: overview.isError || desk.isError || home.isError,
    // Loaded, but this session has no fees to show.
    none: enabled && (overview.data === null || desk.data === null || home.data === null),
    retry: () => void Promise.all([overview.refetch(), desk.refetch(), home.refetch()]),
  };
}

/** A decimal string that may be below zero. */
export const signed = (amount: string) => (amount.startsWith("-") ? -paise(amount.slice(1)) : paise(amount));

// ── School ─────────────────────────────────────────────────────────────────

export function useSchool() {
  const { args, has, ready } = useBase();
  return trpc.home.school.useQuery(args, { enabled: ready && has("student:read"), staleTime: MIN });
}

export function useExams() {
  const { args, has, ready } = useBase();
  return trpc.exam.exam.list.useQuery(args, { enabled: ready && has("exam:read"), staleTime: MIN });
}

// ── The calendar ───────────────────────────────────────────────────────────

export function useSchoolCalendar() {
  const { args, has, ready } = useBase();
  return trpc.attendance.calendar.list.useQuery(args, { enabled: ready && has("attendance:read"), staleTime: 5 * MIN });
}

export function useEvents() {
  const { has } = useBase();
  const days = useSchoolCalendar();
  const exams = useExams();
  const fees = useFees();
  const t = homeCopy.calendar;
  const events = useMemo(() => {
    const list: HomeEvent[] = calendarEvents(days.data ?? [], { holiday: t.holiday, half: t.half, exam: t.exam }, !has("exam:read") || (exams.data?.length ?? 0) === 0);
    for (const e of exams.data ?? []) {
      if (e.firstDate && e.lastDate) list.push({ from: e.firstDate, to: e.lastDate, kind: "exam", title: e.name, detail: `${t.classes(e.scheduledClasses)} · ${t.papers(e.paperCount)}` });
    }
    for (const d of mainDueDates(fees.home?.dueDates ?? [])) {
      list.push({ from: d.date, to: d.date, kind: "fees", title: t.feesDue(monthLong(d.date)), detail: t.billed(rupees(d.amount)) });
    }
    return list;
  }, [days.data, exams.data, fees.home, has, t]);
  const weekend = useMemo(() => new Set((days.data ?? []).filter((d) => d.dayType === "weekend").map((d) => d.date)), [days.data]);
  const known = (days.data?.length ?? 0) > 0;
  return { events, isOff: (date: string) => (known ? weekend.has(date) : weekdayOf(date) === 6), loading: days.isLoading };
}

// ── The timetable ──────────────────────────────────────────────────────────

/** Today's timetable, or the next school day's when there is no school today. */
export function useTimetableDay() {
  const { args, today, has, ready } = useBase();
  const attendance = useAttendance();
  const calendar = useSchoolCalendar();
  const enabled = ready && has("timetable:read");
  const known = (calendar.data?.length ?? 0) > 0;
  const todayRow = calendar.data?.find((d) => d.date === today);
  const off = known ? todayRow?.dayType === "holiday" || todayRow?.dayType === "weekend" || attendance.off !== null : weekdayOf(today) === 6;
  const next = off ? (known ? nextSchoolDay(calendar.data!, today) : addDays(today, 1)) : null;
  const date = next ?? today;
  // Read beside the calendar, not after it: only a day off needs a second read, for the next school day.
  const q = trpc.home.timetable.useQuery({ ...args, date }, { enabled, staleTime: 5 * MIN, refetchInterval: 5 * MIN });
  return { ...q, enabled, date, isToday: date === today && !calendar.isLoading, loading: enabled && (calendar.isLoading || q.isLoading), offReason: off ? (todayRow?.reason ?? attendance.off?.reason ?? "") : null };
}

/** "Class 10" + "A" → "10 A": a tile has room for the number, not the word. */
export const shortSection = (s: { className: string; sectionName: string }) => `${s.className.replace(/(^|· )class\s+/i, "$1")} ${s.sectionName}`;
