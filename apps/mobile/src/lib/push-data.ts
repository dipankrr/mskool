/**
 * Pure pieces of the push setup (plan: .kilo/plans/2026-11-09-notifications.md),
 * kept apart from `push.ts` so they test without the native module.
 */

/** Android channel id = the server's category. */
export const PUSH_CATEGORIES = ["attendance", "homework", "fees", "results", "account", "school", "staff"] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

/**
 * What a tap needs from a push's `data`: where to go, for whom, and (staff
 * pushes only) the inbox row to mark read. Family rows have no read mark:
 * opening their inbox clears the bell.
 */
export type PushTarget = { link: string; studentId: string | null; staffRowId: string | null };

/**
 * Reads a push's `data`. Only an app path counts: a link that does not start
 * with "/" (a full URL, "//host", nothing) is ignored, so a push can never
 * send the phone off the app.
 */
export function readPushTarget(data: unknown): PushTarget | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const link = typeof record.link === "string" ? record.link.trim() : "";
  if (!isAppPath(link)) return null;
  const studentId = typeof record.studentId === "string" && record.studentId.length > 0 ? record.studentId : null;
  const staffRowId =
    record.category === "staff" && typeof record.notificationId === "string" && record.notificationId.length > 0
      ? record.notificationId
      : null;
  return { link, studentId, staffRowId };
}

export function isAppPath(link: string | null | undefined): link is string {
  return typeof link === "string" && link.startsWith("/") && !link.startsWith("//");
}

/** "Not now" holds the ask back this long. */
export const PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Whether to offer the "Turn on notifications" card: only when the phone
 * can still ask, and not within a week of "Not now".
 */
export function shouldOfferPrompt(
  permission: { granted: boolean; canAskAgain: boolean } | null,
  snoozedAt: number | null,
  now: number,
): boolean {
  if (!permission || permission.granted || !permission.canAskAgain) return false;
  if (snoozedAt !== null && now - snoozedAt < PROMPT_SNOOZE_MS) return false;
  return true;
}

/** The bell's badge: nothing at 0, "9+" above 9. */
export function badgeLabel(count: number | null | undefined): string | null {
  if (!count || count <= 0) return null;
  return count > 9 ? "9+" : String(count);
}

export type RelativeTime =
  | { kind: "now" }
  | { kind: "minutes"; count: number }
  | { kind: "hours"; count: number }
  | { kind: "yesterday" }
  | { kind: "date"; day: string };

/** Local calendar day, `YYYY-MM-DD` (the phone's clock, not UTC). */
export function localDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * "Just now", "5 min ago", "3 hr ago" (same day), "Yesterday", else the
 * date. A clock a little ahead of the server reads as "Just now".
 */
export function relativeTime(iso: string, now: Date): RelativeTime {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return { kind: "now" };
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return { kind: "now" };
  const sameDay = localDay(then) === localDay(now);
  if (minutes < 60) return { kind: "minutes", count: minutes };
  if (sameDay) return { kind: "hours", count: Math.floor(minutes / 60) };
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (localDay(then) === localDay(yesterday)) return { kind: "yesterday" };
  return { kind: "date", day: localDay(then) };
}
