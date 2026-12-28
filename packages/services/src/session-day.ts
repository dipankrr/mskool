import type { HomeAttendanceToday } from "@repo/contracts";

/**
 * A school often sets up before its session starts. That day isn't on its calendar,
 * so without this every section reads as "not marked" and teachers get reminded.
 */
export function outsideSession(
  year: { startDate: string; endDate: string; onMskoolFrom: string | null } | undefined,
  date: string,
  /** Marks brought in from the paper register: that day was a school day. */
  hasMarks: boolean,
): HomeAttendanceToday["day"] {
  if (!year || hasMarks) return null;
  const first = year.onMskoolFrom && year.onMskoolFrom > year.startDate ? year.onMskoolFrom : year.startDate;
  const words = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  if (date < first) return { kind: "holiday", reason: `Attendance starts on ${words(first)}`, outside: { when: "before", day: first } };
  if (date > year.endDate) return { kind: "holiday", reason: `Session ended on ${words(year.endDate)}`, outside: { when: "after", day: year.endDate } };
  return null;
}
