/** Where the Add many pages live, and a short "2 h ago". */
import { intlLocale, monthStyle } from "@/lib/i18n";

import { addManyCopy } from "./copy";

export function sheetHref(classId: string, sectionId?: string | null, extra?: Record<string, string>) {
  const q = new URLSearchParams({ ...(sectionId ? { section: sectionId } : {}), ...extra });
  const qs = q.toString();
  return `/students/add-many/${classId}${qs ? `?${qs}` : ""}`;
}

export function savedHref(classId: string, sectionId: string, add = false) {
  return `/students/add-many/${classId}/saved?section=${sectionId}${add ? "&add=1" : ""}`;
}

export function ago(iso: string | null): string {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return addManyCopy.ago.justNow;
  if (mins < 60) return addManyCopy.ago.mins(mins);
  const hours = Math.round(mins / 60);
  if (hours < 24) return addManyCopy.ago.hours(hours);
  const days = Math.round(hours / 24);
  if (days < 30) return addManyCopy.ago.days(days);
  return new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle }).format(new Date(iso));
}
