/**
 * Notification clock rules, all in India time (every school today is in IST).
 * Pure functions so the tests can pin them.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MIN_MS = 60_000;
const DAY_MIN = 24 * 60;

/**
 * Night hours, as minutes after India midnight: no push from `from` to `to`.
 * The inbox row still appears at once. Each school sets its own (Settings →
 * Notifications, ADR-129); the same time twice means no night hours.
 */
export type NightHours = { from: number; to: number };
export const DEFAULT_NIGHT: NightHours = { from: 22 * 60, to: 7 * 60 };

/** "2026-12-20" for the India day this instant falls in. */
export function istDate(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes after India midnight. */
export function istMinute(at: Date): number {
  const local = new Date(at.getTime() + IST_OFFSET_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** The instant of an India day and minute. Minutes past the day's end run into the next day. */
export function istInstant(date: string, minute: number): Date {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() - IST_OFFSET_MS + minute * MIN_MS);
}

export function inNight(at: Date, night: NightHours): boolean {
  const m = istMinute(at);
  if (night.from === night.to) return false;
  return night.from < night.to ? m >= night.from && m < night.to : m >= night.from || m < night.to;
}

/** When a push made at `at` may go out: `at` itself, or the end of the night it falls in. */
export function pushTimeFor(at: Date, night: NightHours = DEFAULT_NIGHT): Date {
  if (!inNight(at, night)) return at;
  const morning = istInstant(istDate(at), night.to);
  return morning > at ? morning : new Date(morning.getTime() + DAY_MIN * MIN_MS);
}

/** One hour before the night that `at` falls in began: the last call before it. */
export function beforeNight(at: Date, night: NightHours): Date {
  const start = istInstant(istDate(at), night.from);
  const began = start <= at ? start : new Date(start.getTime() - DAY_MIN * MIN_MS);
  return new Date(began.getTime() - 60 * MIN_MS);
}

/** Homework results wait for one message in the evening (ADR-129). */
export const EVENING_MIN = 20 * 60;

/** The evening something that happened at `at` is told on: today's, or tomorrow's once 8 pm has gone. */
export function eveningDate(at: Date): string {
  return istDate(new Date(at.getTime() + (DAY_MIN - EVENING_MIN) * MIN_MS));
}

/** 8 pm on that evening, or an hour before night hours when they start earlier. */
export function eveningFor(at: Date, night: NightHours): Date {
  const evening = istInstant(eveningDate(at), EVENING_MIN);
  return inNight(evening, night) ? beforeNight(evening, night) : evening;
}

/** "Mon 21 Dec" for an ISO date, as parents read it. */
export function shortDay(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  // A missing or bad date must never print "Invalid Date" on a parent's phone.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(day.getTime())) return "that day";
  return day.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
