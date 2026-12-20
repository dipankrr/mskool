/**
 * Notification clock rules, all in India time (every school today is in IST).
 * Pure functions so the tests can pin them.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Quiet hours: no push from 22:00 to 07:00. The inbox row still appears at once. */
export const QUIET_START_HOUR = 22;
export const QUIET_END_HOUR = 7;

/** "2026-12-20" for the India day this instant falls in. */
export function istDate(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** When a push made at `at` may go out: `at` itself, or 07:00 India time if `at` is in quiet hours. */
export function pushTimeFor(at: Date): Date {
  const local = new Date(at.getTime() + IST_OFFSET_MS);
  const hour = local.getUTCHours();
  if (hour >= QUIET_END_HOUR && hour < QUIET_START_HOUR) return at;
  const morning = new Date(local);
  morning.setUTCHours(QUIET_END_HOUR, 0, 0, 0);
  if (hour >= QUIET_START_HOUR) morning.setUTCDate(morning.getUTCDate() + 1);
  return new Date(morning.getTime() - IST_OFFSET_MS);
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
