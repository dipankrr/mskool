import { monthNameOf } from "../../../lib/fees";
import { feesListCopy as words } from "../../../lib/fees-list-copy";
import { isPositiveMoney } from "../../../lib/money";

export type Mode = "collect" | "browse";
export type Show = "all" | "owes" | "paid" | "not_billed";
export type Sort = "class" | "highest" | "oldest" | "name";
/** "2026-08", or "previous" for what last session left unpaid. */
export type DueMonth = string;

export const SHOWS: readonly Show[] = ["all", "owes", "paid", "not_billed"];
export const SORTS: readonly Sort[] = ["class", "highest", "oldest", "name"];
const MODES: readonly Mode[] = ["collect", "browse"];

export type Filters = {
  show: Show;
  /** Only with `owes`: who still owes for this month. */
  month: DueMonth | null;
  classId: string | null;
  sectionId: string | null;
};

export const everyone: Filters = { show: "all", month: null, classId: null, sectionId: null };

type Param = string | string[] | undefined;
const one = (value: Param) => (Array.isArray(value) ? value[0] : value);
const among = <T extends string>(options: readonly T[], value: Param, fallback: T): T =>
  options.find((option) => option === one(value)) ?? fallback;

/** The route's params are typed by whoever made the link, so anything odd falls back. */
export function readParams(params: {
  mode?: Param;
  focus?: Param;
  show?: Param;
  sort?: Param;
  month?: Param;
}): { mode: Mode; focus: boolean; filters: Filters; sort: Sort } {
  const month = one(params.month) ?? "";
  const known = month === "previous" || /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  return {
    mode: among(MODES, params.mode, "collect"),
    focus: one(params.focus) === "1",
    filters: {
      ...everyone,
      show: known ? "owes" : among(SHOWS, params.show, "all"),
      month: known ? month : null,
    },
    sort: among(SORTS, params.sort, "class"),
  };
}

/** Any chip drops the month; pressing "Owes for August" itself leaves plain "Owes". */
export function chooseShow(filters: Filters, show: Show): Filters {
  return { ...filters, show, month: null };
}

export function chooseClass(filters: Filters, classId: string | null): Filters {
  return { ...filters, classId, sectionId: null };
}

export function isFiltered(filters: Filters): boolean {
  return filters.show !== "all" || filters.classId !== null || filters.sectionId !== null;
}

/**
 * Drops a class or section this branch and session don't have (the session was
 * switched, or it was removed). `undefined` lists are still loading: trust the pick.
 */
export function knownPlace(
  filters: Filters,
  classes: readonly { id: string }[] | undefined,
  sections: readonly { id: string }[] | undefined,
): Filters {
  if (filters.classId && classes && !classes.some((row) => row.id === filters.classId)) {
    return chooseClass(filters, null);
  }
  if (filters.sectionId && sections && !sections.some((row) => row.id === filters.sectionId)) {
    return { ...filters, sectionId: null };
  }
  return filters;
}

/** A bare number or numeral needs the word: "7" → "Class 7", "Class 7" and "Nursery" don't. */
export function classLabel(className: string, sectionName?: string | null): string {
  const name = className.trim();
  const spoken = /^(\d+|[ivx]+)$/i.test(name) ? `Class ${name}` : name;
  return [spoken, sectionName?.trim()].filter(Boolean).join(" ");
}

/** "A" alone says little on a button; "Rabindranath" needs no help. */
export function sectionLabel(name: string): string {
  return name.trim().length <= 2 ? `Section ${name.trim()}` : name.trim();
}

export function owesLabel(month: DueMonth | null): string {
  if (!month) return words.show.owes;
  return month === "previous" ? words.owesLastYear : words.owesFor(monthNameOf(month));
}

type Dues = { billed: boolean; dueNow: string; monthDue?: string };

export type Standing = { kind: "due"; amount: string } | { kind: "paid" } | { kind: "not_billed" };

/** What the right of a row says. Last session's dues are owed even by someone not billed yet. */
export function standing(row: Dues, month: DueMonth | null): Standing {
  const amount = month ? (row.monthDue ?? row.dueNow) : row.dueNow;
  if (isPositiveMoney(amount)) return { kind: "due", amount };
  return { kind: row.billed ? "paid" : "not_billed" };
}

/** Someone not billed who owes nothing has nothing to pay, not even ahead. */
export function opensCollect(row: Dues, mode: Mode, canCollect: boolean): boolean {
  return mode === "collect" && canCollect && (row.billed || isPositiveMoney(row.dueNow));
}

/** A payment between two page loads can move a student onto both pages. */
export function uniqueStudents<T extends { studentId: string }>(rows: readonly T[]): T[] {
  return [...new Map(rows.map((row) => [row.studentId, row])).values()];
}

export function inChunks<T>(rows: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, index) =>
    rows.slice(index * size, (index + 1) * size),
  );
}
