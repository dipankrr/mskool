function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** A Date's own calendar day as ISO, never through UTC. */
export function isoOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Its clock, for the family formatters: "19:20:00". */
export function clockOf(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function local(iso: string, by = 0): Date {
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) + by);
}

/** "2026-11-30" + 1 → "2026-12-01". */
export function addDays(iso: string, by: number): string {
  return isoOf(local(iso, by));
}

/** 0 for Sunday, as in the language files. */
export function weekdayOf(iso: string): "0" | "1" | "2" | "3" | "4" | "5" | "6" {
  return String(local(iso).getDay()) as "0" | "1" | "2" | "3" | "4" | "5" | "6";
}

/** The Monday of a day's week. */
export function mondayOf(iso: string): string {
  return addDays(iso, -((Number(weekdayOf(iso)) + 6) % 7));
}
