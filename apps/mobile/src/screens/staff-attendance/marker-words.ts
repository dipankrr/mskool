import { copy } from "../../lib/copy";
import { formatShortWeekday } from "../../lib/format";
import type { MarkerSectionRow } from "./use-marker-sections";

/** Pure words and grouping for "who marks" (ADR-105). */

const words = copy.attendance.whoMarks;

export const sectionName = (row: { className: string; sectionName: string }) => `${row.className} ${row.sectionName}`;

/** "Thu 24 Dec", or "Thu 24 Dec to Mon 28 Dec". */
export const daysText = (from: string, to: string) =>
  from === to ? formatShortWeekday(from) : words.range(formatShortWeekday(from), formatShortWeekday(to));

/** "Rahul Das", "Rahul Das and Rita Roy", "Rahul Das, Rita Roy and 3 more". */
export function namesText(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return words.two(names[0]!, names[1]!);
  return words.more(names.slice(0, 2).join(", "), names.length - 2);
}

/** Who marks a section that day, in one line. */
export function whoText(row: Pick<MarkerSectionRow, "markers">): string {
  const { covers, usual, anyTeacher } = row.markers;
  if (covers.length) return words.marks(namesText(covers.map((p) => p.name)), covers.length);
  if (anyTeacher) return words.anyTeacher;
  if (usual.length) return words.marks(namesText(usual.map((p) => p.name)), usual.length);
  return words.officeMarks;
}

/** The chooser's three groups: the classes they teach, others they may mark, and the rest. */
export function groupSections(rows: readonly MarkerSectionRow[]) {
  return {
    mine: rows.filter((r) => r.canMark && r.canView),
    also: rows.filter((r) => r.canMark && !r.canView),
    others: rows.filter((r) => !r.canMark),
  };
}

/** The section the tab opens on: one they can mark, their own class first. */
export function firstSection(rows: readonly MarkerSectionRow[]): MarkerSectionRow | undefined {
  const { mine, also } = groupSections(rows);
  return mine[0] ?? also[0] ?? rows.find((r) => r.canView);
}
