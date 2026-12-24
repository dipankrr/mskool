import { WEEKDAYS, teachersOf, timedRows, type Clash, type TimetableDay, type PlacedLesson, type TimetableLesson } from "@repo/contracts/timetable";

import { Board, keyOf, parseKey, type Held } from "@repo/contracts/timetable-board";

/** What the class view works out from a board. Pure; tested next to it. */

/** Monday to Saturday, and Sunday only where there is school on it. */
export function weekOf(board: Board, ownerId: string): number[] {
  return WEEKDAYS.filter((d) => d < 6 || board.slots(ownerId, d).length > 0);
}

/** When a day starts and ends, assembly and breaks included. */
export function daySpan(day: TimetableDay | null): { from: number; to: number } | null {
  const rows = timedRows(day);
  return rows.length ? { from: rows[0]!.a, to: rows.at(-1)!.b } : null;
}

/** The next empty period after a cell, day by day, coming round to the start of the week. */
export function nextEmpty(board: Board, key: string): string | null {
  const { ownerId } = parseKey(key);
  const all = WEEKDAYS.flatMap((d) => board.slots(ownerId, d).map((s) => keyOf(ownerId, d, s.period)));
  const i = all.indexOf(key);
  return [...all.slice(i + 1), ...all.slice(0, Math.max(i, 0))].find((k) => !board.lesson(k)) ?? null;
}

export type CellClash = { staffId: string; other: PlacedLesson; clash: Clash };

/** Every cell with a clash, joint lessons in all their sections, and the lesson it clashes with. */
export function clashCells(board: Board): Map<string, CellClash> {
  const out = new Map<string, CellClash>();
  for (const clash of board.clashes()) {
    for (const [mine, other] of [[clash.first, clash.second], [clash.second, clash.first]] as const) {
      for (const key of board.members(mine.key)) if (!out.has(key)) out.set(key, { staffId: clash.staffId, other, clash });
    }
  }
  return out;
}

/** The clashes one cell's lesson is in. */
export function clashesAt(board: Board, key: string): { clash: Clash; other: PlacedLesson }[] {
  const mine = new Set(board.members(key));
  return board.clashes().flatMap((clash) => (mine.has(clash.first.key) ? [{ clash, other: clash.second }] : mine.has(clash.second.key) ? [{ clash, other: clash.first }] : []));
}

export const sameContent = (a: Pick<Held, "subjectId" | "label"> | null, b: Pick<Held, "subjectId" | "label"> | null) =>
  Boolean(a && b && a.subjectId === b.subjectId && a.label === b.label);

/**
 * How well a name answers what was typed: 0 its start, 1 the start of a later
 * word, 2 the short name; null not at all.
 */
export function matchRank(q: string, name: string, short?: string | null): number | null {
  const t = q.trim().toLocaleLowerCase();
  const n = name.toLocaleLowerCase();
  if (!t || n.startsWith(t)) return 0;
  if (n.split(/[\s(/-]+/).some((w) => w.startsWith(t))) return 1;
  return short?.toLocaleLowerCase().startsWith(t) ? 2 : null;
}

/** Subjects for what was typed: by their own name first, then by their teacher's. Order is kept within each. */
export function findSubjects<S extends { name: string; shortName?: string | null }>(q: string, subjects: readonly S[], teacherNames: (s: S) => readonly string[]): S[] {
  return subjects
    .map((s, i) => {
      const own = matchRank(q, s.name, s.shortName);
      const byTeacher = own === null && teacherNames(s).some((n) => matchRank(q, n) !== null);
      return { s, i, rank: own ?? (byTeacher ? 9 : null) };
    })
    .filter((x) => x.rank !== null)
    .sort((a, b) => a.rank! - b.rank! || a.i - b.i)
    .map((x) => x.s);
}

/** Empty periods shared out evenly, the first subjects on the list getting the odd ones. */
export function evenShare(subjectIds: readonly string[], empty: number): Record<string, number> {
  const each = Math.floor(empty / Math.max(1, subjectIds.length));
  return Object.fromEntries(subjectIds.map((id, i) => [id, each + (i < empty - each * subjectIds.length ? 1 : 0)]));
}

/**
 * Classes to copy subject counts from: mostly filled ones, on the same timings
 * when there are any, nearest class first.
 */
export function similarClasses(board: Board, ownerId: string, date: string, classIdOf: (ownerId: string) => string | undefined): string[] {
  const owners = board.owners(date);
  const ready = owners.filter((o) => o !== ownerId && board.total(o) > 0 && board.filled(o) >= board.total(o) * 0.6);
  const same = ready.filter((o) => board.timingName(o) === board.timingName(ownerId));
  const me = owners.indexOf(ownerId);
  const far = (o: string) => (classIdOf(o) === classIdOf(ownerId) ? -1000 : 0) + Math.abs(owners.indexOf(o) - me);
  return (same.length ? same : ready).sort((a, b) => far(a) - far(b));
}

/** How many periods each teacher has on a weekday; a joint lesson is one. */
export function dayLoad(board: Board, date: string, weekday: number): Map<string, number> {
  const out = new Map<string, number>();
  const seen = new Set<string>();
  for (const l of board.placed(date)) {
    if (l.weekday !== weekday) continue;
    if (l.jointId) {
      if (seen.has(l.jointId)) continue;
      seen.add(l.jointId);
    }
    for (const t of teachersOf(l)) out.set(t, (out.get(t) ?? 0) + 1);
  }
  return out;
}

/** Could these two lessons be one, taught to both classes at once? */
export function canShare(board: Board, key: string, subjectId: string | null, other: PlacedLesson): boolean {
  const { ownerId, weekday, period } = parseKey(key);
  const slot = board.slots(ownerId, weekday)[period];
  return Boolean(subjectId && slot && other.subjectId === subjectId && other.ownerId !== ownerId && other.period === period && other.a === slot.a && other.b === slot.b && !board.lesson(key)?.jointId);
}

/** Labels already used anywhere ("Library"), most used first. */
export function usedLabels(lessons: Iterable<TimetableLesson>): string[] {
  const n = new Map<string, number>();
  for (const l of lessons) if (l.label) n.set(l.label, (n.get(l.label) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([label]) => label);
}
