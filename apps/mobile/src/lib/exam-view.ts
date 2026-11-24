import { isIsoDate } from "./format";

/**
 * The pure layer behind the revamped exam screens (More › Exams, the exam
 * screen's views, the Papers list): short date ranges, the date tile, the
 * grid's cell states and the "holding it up" grouping. No React, no wire
 * types beyond the few fields each helper reads, so every rule is testable.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function parts(iso: string): { y: number; m: number; d: number; wd: number } {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  // Local parts only: `new Date(iso)` parses as UTC and slips a day west.
  const wd = new Date(y, m - 1, d).getDay();
  return { y, m, d, wd };
}

/**
 * `14–22 Nov`, `28 Nov – 3 Dec`, `14 Nov`; a range across years names both
 * (`29 Dec 2026 – 3 Jan 2027`). Null when there is no first date.
 */
export function shortRange(first: string | null | undefined, last: string | null | undefined): string | null {
  if (!isIsoDate(first)) return null;
  const a = parts(first);
  if (!isIsoDate(last) || last === first) return `${a.d} ${MONTHS[a.m - 1]}`;
  const b = parts(last);
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.m === b.m) return `${a.d}–${b.d} ${MONTHS[a.m - 1]}`;
  return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]}`;
}

/** The date tile on a paper or exam row: `Thu` / `14` / `Nov`. */
export function dayTile(iso: string | null | undefined): { weekday: string; day: string; month: string } | null {
  if (!isIsoDate(iso)) return null;
  const p = parts(iso);
  return { weekday: WEEKDAYS[p.wd]!, day: String(p.d), month: MONTHS[p.m - 1]! };
}

/** `Sat 7 Mar` — a paper's day in a sheet header. */
export function dayLabel(iso: string | null | undefined): string | null {
  const tile = dayTile(iso);
  return tile ? `${tile.weekday} ${tile.day} ${tile.month}` : null;
}

/** `3 h`, `1½ h`, `2 h 15 min`, `45 min`. */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return `${hours} h`;
  if (rest === 30) return `${hours}½ h`;
  return `${hours} h ${rest} min`;
}

/** `Classes 6, 7, 8` / `Class 7` / null for none. Names keep the order given. */
export function classesLine(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const bare = names.map((name) => name.replace(/^Class\s+/i, ""));
  return names.length === 1 ? (/^Class\s/i.test(names[0]!) ? names[0]! : `Class ${bare[0]}`) : `Classes ${bare.join(", ")}`;
}

// ---------------------------------------------------------------------------
// Progress: one unit = one paper in one section (exam.exam.progress rows)
// ---------------------------------------------------------------------------

export type ProgressRow = {
  scheduleId: string;
  classId: string;
  sectionId: string | null;
  students: number;
  entered: number;
  verified: number;
  teacher: string | null;
  /** Every current subject teacher of the section and subject. */
  teachers?: { firstName: string; userId: string | null }[];
};

export type CellState = "done" | "part" | "none" | "empty";

/** Done = every student entered; empty = nobody sits it in that section. */
export function cellState(row: Pick<ProgressRow, "students" | "entered">): CellState {
  if (row.students === 0) return "empty";
  if (row.entered >= row.students) return "done";
  if (row.entered === 0) return "none";
  return "part";
}

/** Units that count toward "papers complete": a section with nobody in it doesn't. */
export function countedUnits<T extends Pick<ProgressRow, "students">>(rows: readonly T[]): T[] {
  return rows.filter((row) => row.students > 0);
}

export function completeCount(rows: readonly Pick<ProgressRow, "students" | "entered">[]): {
  done: number;
  total: number;
} {
  const counted = rows.filter((row) => row.students > 0);
  return { done: counted.filter((row) => row.entered >= row.students).length, total: counted.length };
}

/** One row of "Holding it up": a paper and the sections still owing marks. */
export type HoldUp = {
  scheduleId: string;
  sectionIds: (string | null)[];
  left: number;
  started: boolean;
  teachers: string[];
};

/**
 * The unfinished papers, one row per paper (its open sections folded into
 * it, so a paper both sections owe reads "7-A, 7-B"), most marks owed first.
 * A paper nobody has started sorts before one that is under way at the same
 * size, because it is the one most likely to be forgotten.
 */
export function holdingUp(rows: readonly ProgressRow[]): HoldUp[] {
  const byPaper = new Map<string, HoldUp>();
  for (const row of rows) {
    if (row.students === 0 || row.entered >= row.students) continue;
    const entry = byPaper.get(row.scheduleId) ?? {
      scheduleId: row.scheduleId,
      sectionIds: [],
      left: 0,
      started: false,
      teachers: [],
    };
    entry.sectionIds.push(row.sectionId);
    entry.left += row.students - row.entered;
    if (row.entered > 0) entry.started = true;
    if (row.teacher && !entry.teachers.includes(row.teacher)) entry.teachers.push(row.teacher);
    byPaper.set(row.scheduleId, entry);
  }
  return [...byPaper.values()].sort(
    (a, b) => b.left - a.left || Number(a.started) - Number(b.started) || a.scheduleId.localeCompare(b.scheduleId),
  );
}

/** Rows with marks waiting for a reviewer, most waiting first. */
export function toVerify(rows: readonly ProgressRow[]): (ProgressRow & { waiting: number })[] {
  return rows
    .map((row) => ({ ...row, waiting: row.entered - row.verified }))
    .filter((row) => row.waiting > 0)
    .sort((a, b) => b.waiting - a.waiting || a.scheduleId.localeCompare(b.scheduleId));
}

// ---------------------------------------------------------------------------
// Marking tags on a paper card
// ---------------------------------------------------------------------------

export type PartLike = {
  name: string;
  maxMarks: string;
  passMarks: string;
  isMandatoryPass: boolean;
};

/** Numbers as people write them: `80.00` → `80`, `33.50` → `33.5`. */
export function plainNumber(value: string | number): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return String(Math.round(n * 100) / 100);
}

/** `Theory 80` / `Theory 70 · must pass` — one tag per part. */
export function partTags(parts: readonly PartLike[]): { label: string; must: boolean }[] {
  const many = parts.length > 1;
  return parts.map((part) => ({
    label: `${part.name} ${plainNumber(part.maxMarks)}${many && part.isMandatoryPass ? " · must pass" : ""}`,
    must: many && part.isMandatoryPass,
  }));
}

/** The paper's "out of": the sum of its parts' maxima. */
export function outOf(parts: readonly Pick<PartLike, "maxMarks">[]): number {
  return Math.round(parts.reduce((sum, part) => sum + (Number(part.maxMarks) || 0), 0) * 100) / 100;
}

/** The pass mark the paper uses when there is no override: the parts' passes added up. */
export function partsPass(parts: readonly Pick<PartLike, "passMarks">[]): number {
  return Math.round(parts.reduce((sum, part) => sum + (Number(part.passMarks) || 0), 0) * 100) / 100;
}

/**
 * Weights follow max marks (the owner-facing editor hides the weight column):
 * each part's share of the paper, rounded to two places, with the rounding
 * remainder on the last part so the sum is exactly 100.
 */
export function weightsFromMax(maxima: readonly (string | number)[]): string[] {
  const values = maxima.map((value) => Number(value) || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => "0");
  const out = values.map((value) => Math.round((value / total) * 10000) / 100);
  const drift = Math.round((100 - out.reduce((sum, value) => sum + value, 0)) * 100) / 100;
  out[out.length - 1] = Math.round((out[out.length - 1]! + drift) * 100) / 100;
  return out.map((value) => String(value));
}

/**
 * Whether a paper's stored weights are the ones max marks would give. Only
 * then may the editor hide the weight column: a paper saved with its own
 * weights (Theory 80 weighted 50) keeps the column, so nothing changes
 * behind the office's back.
 */
export function weightsFollowMax(parts: readonly { maxMarks: string; weightagePercentage: string }[]): boolean {
  const expected = weightsFromMax(parts.map((part) => part.maxMarks));
  return parts.every((part, index) => Math.abs(Number(part.weightagePercentage) - Number(expected[index])) < 0.02);
}

// ---------------------------------------------------------------------------
// The date-ordered paper list: one card per subject in a class
// ---------------------------------------------------------------------------

export type SittingLike = {
  subjectId: string;
  sectionId: string | null;
  /** Empty = no date yet (a Start fresh draft). */
  examDate: string;
  startTime: string;
  durationMinutes: number;
  venue?: string | null;
};

const sittingKey = (row: SittingLike) =>
  [row.examDate.slice(0, 10), row.startTime.slice(0, 5), row.durationMinutes, (row.venue ?? "").trim()].join("|");

/** `9:00 am · 3 h · Lab block`. */
export function timeLine(row: Pick<SittingLike, "startTime" | "durationMinutes" | "venue">, clock: (hhmm: string) => string): string {
  return [clock(row.startTime.slice(0, 5)), durationLabel(row.durationMinutes), row.venue?.trim() || null]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A class's papers as the list shows them: one card per subject, in date
 * order with undated papers first (the screen leads with what is missing).
 * A subject sat separately by section is one card built on its earliest
 * sitting, with one amber line naming the sections that differ ("7-B on
 * Mon 9 · 11:00 am") or that alone sit it ("Only 7-A").
 */
export function subjectCards<T extends SittingLike>(
  rows: readonly T[],
  args: {
    classSectionIds: readonly string[];
    sectionName: (id: string) => string;
    subjectName: (id: string) => string;
    clock: (hhmm: string) => string;
  },
): { subjectId: string; base: T; rows: T[]; exception: string | null }[] {
  const bySubject = new Map<string, T[]>();
  for (const row of rows) {
    const list = bySubject.get(row.subjectId) ?? [];
    list.push(row);
    bySubject.set(row.subjectId, list);
  }
  const order = (row: SittingLike) => `${row.examDate ? `1${row.examDate.slice(0, 10)}` : "0"}${row.startTime.slice(0, 5)}`;
  const cards = [...bySubject.entries()].map(([subjectId, own]) => {
    const sorted = [...own].sort((a, b) => order(a).localeCompare(order(b)));
    const base = sorted[0]!;
    let exception: string | null = null;
    if (base.sectionId !== null) {
      const parts: string[] = [];
      if (args.classSectionIds.length > 0 && sorted.length < args.classSectionIds.length) {
        parts.push(`Only ${sorted.map((row) => args.sectionName(row.sectionId as string)).join(", ")}`);
      }
      for (const row of sorted.slice(1)) {
        if (sittingKey(row) === sittingKey(base)) continue;
        const day = dayTile(row.examDate);
        parts.push(
          `${args.sectionName(row.sectionId as string)} on ${day ? `${day.weekday} ${day.day}` : "no date"} · ${args.clock(row.startTime.slice(0, 5))}`,
        );
      }
      exception = parts.length > 0 ? parts.join(" · ") : null;
    }
    return { subjectId, base, rows: sorted, exception };
  });
  return cards.sort(
    (a, b) =>
      order(a.base).localeCompare(order(b.base)) || args.subjectName(a.subjectId).localeCompare(args.subjectName(b.subjectId)),
  );
}

/**
 * Rows for students with no section, in a class that has sections, are not a
 * paper of their own: they never count as "papers complete" or get a grid
 * column (their marks still block verification; the screens say so apart).
 * A class with no sections at all keeps its one row.
 */
export function placedOnly<T extends { classId: string; sectionId: string | null }>(
  rows: readonly T[],
  sectionedClassIds: ReadonlySet<string>,
): T[] {
  return rows.filter((row) => row.sectionId !== null || !sectionedClassIds.has(row.classId));
}

/** A date the server sent as a string or a Date, as an ISO string. */
export function isoOf(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : value.toISOString();
}
