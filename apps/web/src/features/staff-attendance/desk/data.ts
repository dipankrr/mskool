"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";

import { staffAttCopy as c } from "./copy";

type Out = inferRouterOutputs<AppRouter>["staffAttendance"];
type In = inferRouterInputs<AppRouter>["staffAttendance"];
export type Info = Out["info"];
export type Day = Out["day"];
export type DayPerson = Day["people"][number];
export type StaffDayState = DayPerson["state"];
export type CheckIn = NonNullable<DayPerson["checkIn"]>;
export type LeaveType = Day["types"][number];
export type StaffMark = In["saveDay"]["people"][number]["mark"];
export type Register = Out["register"];
export type LeavePage = Out["leave"]["page"];
export type LeaveRow = LeavePage["leaves"][number];
export type Person = LeavePage["people"][number];
export type Preview = Out["leave"]["preview"];
export type Calendar = Out["calendar"]["month"];
export type CalendarDay = Calendar["days"][number];
export type SettingsPage = Out["settings"]["page"];
export type Group = Person["group"];
export const GROUPS = ["teaching", "office"] as const satisfies readonly Group[];

/** The branch every call names, and what this person may do in it. */
export function useAttScope() {
  const { organizationId, schoolId, schools, has } = useActiveContext();
  return {
    scope: { organizationId, schoolId: schoolId ?? "" },
    branch: schools.find((s) => s.id === schoolId)?.name ?? "",
    enabled: Boolean(schoolId) && has("staff_attendance:read"),
    can: { read: has("staff_attendance:read"), mark: has("staff_attendance:mark"), manage: has("staff_attendance:manage") },
  };
}

/** Where staff attendance stands. Shared by every page and the sidebar count. */
export function useAttInfo() {
  const { scope, enabled } = useAttScope();
  return trpc.staffAttendance.info.useQuery(scope, { enabled, staleTime: 60_000 });
}

/**
 * One save: run it, refresh, say what happened, close. Every figure here is
 * worked out from the same few facts, so they all refresh together. A refusal
 * keeps the form open with everything typed still there.
 */
export function useSave(onDone: () => void = () => undefined) {
  const utils = trpc.useUtils();
  const refresh = useCallback(() => utils.staffAttendance.invalidate(), [utils]);
  const [pending, setPending] = useState(false);
  const save = async <T,>(work: () => Promise<T>, said: string | null | ((result: T) => string | null)) => {
    if (pending) return undefined;
    setPending(true);
    try {
      const result = await work();
      await refresh();
      const text = typeof said === "function" ? said(result) : said;
      if (text) toast.success(text);
      onDone();
      return result;
    } catch (error) {
      toast.error(errorMessage(error));
      return undefined;
    } finally {
      setPending(false);
    }
  };
  return { pending, save, refresh };
}

const fmt = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat(intlLocale, { ...options, timeZone: "UTC" });
  return (iso: string) => f.format(new Date(`${iso}T00:00:00Z`)).replace(/^(\w{3}),/, "$1");
};
/** "Thursday, 3 December" */
export const dayLong = fmt({ weekday: "long", day: "numeric", month: "long" });
/** "Fri 20 Nov" */
export const dayName = fmt({ weekday: "short", day: "numeric", month: monthStyle });
/** "3 Dec" */
export const dayShort = fmt({ day: "numeric", month: monthStyle });
/** "3 December 2026" */
export const dayFull = fmt({ day: "numeric", month: "long", year: "numeric" });
const MONTH = fmt({ month: "long", year: "numeric" });
export const monthName = (month: string) => MONTH(`${month}-01`);

const WHEN = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
export const whenSaved = (iso: string) => WHEN.format(new Date(iso));

const TIME = new Intl.DateTimeFormat(intlLocale, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
/** "8:41 am" */
export const timeOf = (iso: string) => TIME.format(new Date(iso));
/** "09:00" as "9:00 am". */
export const clock = (hm: string) => timeOf(`2000-01-01T${hm}:00+05:30`);

export const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const addMonths = (month: string, n: number): string => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
export const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const spanOf = (from: string, to: string) => (from === to ? dayName(from) : `${dayShort(from)} to ${dayShort(to)}`);

/** Their job under their name, or that they just joined or left. */
export function jobLine(p: Pick<Person, "designation" | "employeeCode" | "joinedOn" | "leftOn">, range?: { from: string; to: string }) {
  if (p.leftOn && (!range || p.leftOn <= range.to)) return c.left(dayShort(p.leftOn));
  if (range && p.joinedOn && p.joinedOn > range.from && p.joinedOn <= range.to) return c.joined(dayShort(p.joinedOn));
  return p.designation ?? p.employeeCode;
}

export const matches = (p: Pick<Person, "name" | "designation">, query: string) => {
  const q = query.trim().toLowerCase();
  return !q || `${p.name} ${p.designation ?? ""}`.toLowerCase().includes(q);
};
