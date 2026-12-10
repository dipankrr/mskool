/** Where the Add many pages live, and a short "2 h ago". */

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
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(new Date(iso));
}
