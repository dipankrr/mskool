/**
 * Pure helpers for the desk's notification bell (plan:
 * .kilo/plans/2026-11-09-notifications.md). No React, so they are unit-tested.
 */
import { intlLocale, monthStyle } from "@/lib/i18n";

import { notificationsCopy } from "./copy";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Areas that exist on both the phone app and the desk, by their first path segment. */
const SHARED_AREAS = new Set(["attendance", "fees", "students", "exams", "results", "staff", "payroll", "teaching", "notices"]);

/** Phone areas whose desk page lives under another path. */
const RENAMED_AREAS: Record<string, string> = { "staff-days": "/staff/attendance" };

/** Areas whose `/<area>/<uuid>` page has the same shape on the desk as on the phone. */
const SAME_DETAIL = new Set(["students", "exams", "notices"]);

/**
 * A stored link is a PHONE app path (expo-router: `/family/...`, `/(staff)/homework/...`).
 * Returns the matching desk page, or null when the desk has none — the caller
 * then just marks the row read, so a click never lands on a 404.
 *
 *   /family/...                  → null (parents' screens; staff never get these)
 *   /homework/...                → null (homework is phone-only for now)
 *   /students/<uuid>, /exams/<uuid> → same path (the desk's detail pages)
 *   /notices/<uuid>?tab=replies  → same path, on its replies
 *   /staff-days?...               → /staff/attendance (check-ins waiting)
 *   /more?open=enquiries         → /site/enquiries (website enquiries)
 *   /attendance/manage/who-marks → /attendance/who-marks (a teacher asks to mark)
 *   /<shared area>/anything else → the area's desk home
 *   anything else                → null
 */
export function deskHref(link: string | null | undefined): string | null {
  if (!link) return null;
  const path = link.split(/[?#]/)[0] ?? "";
  if (!path.startsWith("/")) return null;
  // expo-router group segments, e.g. "(staff)" or "(tabs)", are not part of the URL.
  const parts = path.split("/").filter((s) => s && !/^\(.*\)$/.test(s));
  const [area, second] = parts;
  if (path.endsWith("/manage/who-marks")) return "/attendance/who-marks";
  if (area === "more" && link.includes("open=enquiries")) return "/site/enquiries";
  if (area && RENAMED_AREAS[area]) return RENAMED_AREAS[area];
  if (!area || !SHARED_AREAS.has(area)) return null;
  if (second && SAME_DETAIL.has(area) && UUID.test(second) && parts.length === 2) {
    const replies = area === "notices" && /[?&]tab=replies\b/.test(link);
    return `/${area}/${second}${replies ? "?tab=replies" : ""}`;
  }
  return `/${area}`;
}

/** The badge on the bell: nothing at 0, "9+" above 9. */
export function badgeText(n: number): string | null {
  if (n <= 0) return null;
  return n > 9 ? "9+" : String(n);
}

/** The tab title with the unread count in front, without stacking prefixes. */
export function titleWithCount(title: string, n: number): string {
  const bare = title.replace(/^\(\d+\+?\)\s/, "");
  if (n <= 0) return bare;
  return `(${n > 99 ? "99+" : n}) ${bare}`;
}

const DAY = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, timeZone: "UTC" });

/** "just now", "12 min ago", "3 h ago", "yesterday", else "2 Nov". */
export function when(at: string, now: Date = new Date()): string {
  const d = new Date(at);
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return notificationsCopy.when.justNow;
  if (mins < 60) return notificationsCopy.when.minAgo(mins);
  if (d.toDateString() === now.toDateString()) return notificationsCopy.when.hAgo(Math.floor(mins / 60));
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return notificationsCopy.when.yesterday;
  return DAY.format(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}
