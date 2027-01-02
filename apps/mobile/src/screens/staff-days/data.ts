import type { AppRouter } from "@repo/trpc";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import * as Haptics from "expo-haptics";
import { useCallback, useState } from "react";

import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { errorMessage } from "../../lib/errors";
import { formatClock } from "../../lib/format";
import { trpc } from "../../lib/trpc";

type Out = inferRouterOutputs<AppRouter>["staffAttendance"];
type In = inferRouterInputs<AppRouter>["staffAttendance"];
export type Info = Out["info"];
export type Day = Out["day"];
export type DayPerson = Day["people"][number];
export type StaffDayState = DayPerson["state"];
export type CheckIn = NonNullable<DayPerson["checkIn"]>;
export type Due = NonNullable<CheckIn["due"]>;
export type LeaveType = Day["types"][number];
export type StaffMark = In["saveDay"]["people"][number]["mark"];
export type Register = Out["register"];
export type LeavePage = Out["leave"]["page"];
export type LeaveRow = LeavePage["leaves"][number];
export type Person = LeavePage["people"][number];
export type LeavePreview = Out["leave"]["preview"];
export type Calendar = Out["calendar"]["month"];
export type CalendarDay = Calendar["days"][number];
export type SettingsPage = Out["settings"]["page"];
export type MyDay = NonNullable<Out["my"]["today"]>;
export type Group = Person["group"];
export type DayOffChoice = NonNullable<StaffDayState["choice"]>;
export const GROUPS = ["teaching", "office"] as const satisfies readonly Group[];

/** The branch every call names, and what this person may do in it. */
export function useAttScope() {
  const { organizationId, schoolId } = useActiveContext();
  const { has } = usePermissions();
  return {
    scope: { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    here: Boolean(organizationId && schoolId),
    can: { read: has("staff_attendance:read"), mark: has("staff_attendance:mark"), manage: has("staff_attendance:manage") },
  };
}

/** Where staff attendance stands. Shared by the area screens and every page here. */
export function useAttInfo() {
  const { scope, here, can } = useAttScope();
  return trpc.staffAttendance.info.useQuery(scope, { enabled: here && can.read, staleTime: 60_000 });
}

/**
 * One save: run it, refresh, close. Every figure here is worked out from the
 * same few facts, so they all refresh together. A refusal leaves the form as it
 * was, with the reason in `error`. `refreshFor` is how long to wait for the fresh
 * figures (0 to go straight on, when the next step doesn't show them).
 */
export function useSave(onDone: () => void = () => undefined, refreshFor = 8000) {
  const utils = trpc.useUtils();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => Promise.all([utils.staffAttendance.invalidate(), utils.payroll.invalidate()]), [utils]);
  const save = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (pending) return undefined;
    setPending(true);
    setError(null);
    try {
      const result = await work();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // Wait for the fresh figures, so a closed sheet never shows the old ones under it (someone could
      // pay twice). Not for ever, though: the save itself is already done.
      await Promise.race([refresh(), new Promise((resolve) => setTimeout(resolve, refreshFor))]);
      onDone();
      return result;
    } catch (cause) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(errorMessage(cause));
      return undefined;
    } finally {
      setPending(false);
    }
  };
  return { pending, error, setError, save, refresh };
}

/** Pull to refresh. The spinner shows for a pull only, not for the refresh after every save. */
export function usePull(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    setRefreshing(true);
    void refetch().finally(() => setRefreshing(false));
  };
  return { refreshing, onRefresh };
}

// ── Dates: strings all the way, so no time zone can move a day ─────────────

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const addDays = (iso: string, n: number): string => {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const addMonths = (month: string, n: number): string => {
  const d = utc(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
export const weekdayOf = (iso: string) => utc(iso).getUTCDay();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "3 Dec" */
export const dayShort = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** "Thu 3 Dec" */
export const dayName = (iso: string) => `${DAYS[weekdayOf(iso)]} ${dayShort(iso)}`;
/** "1 to 4 Dec", "28 Nov to 2 Dec", "Thu 3 Dec" */
export const spanOf = (from: string, to: string) =>
  from === to ? dayName(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))} to ${dayShort(to)}` : `${dayShort(from)} to ${dayShort(to)}`;

/** A moment in India, whatever the phone is set to. */
const ist = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString();
/** "8:41 am" */
export const timeOf = (iso: string) => formatClock(ist(iso).slice(11, 16));
/** "8:41 am", or "3 Dec, 8:41 am" for another day. */
export const whenOf = (iso: string, today: string) => (ist(iso).slice(0, 10) === today ? timeOf(iso) : `${dayShort(ist(iso).slice(0, 10))}, ${timeOf(iso)}`);

export const firstName = (name: string) => name.split(" ")[0] ?? name;
export const jobOf = (p: Pick<Person, "designation" | "employeeCode">) => p.designation ?? p.employeeCode;
export const matches = (p: Pick<Person, "name" | "designation">, query: string) => {
  const q = query.trim().toLowerCase();
  return !q || `${p.name} ${p.designation ?? ""}`.toLowerCase().includes(q);
};
