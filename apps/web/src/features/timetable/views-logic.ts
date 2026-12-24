import { addDays, clashesIn, teachersOf, timedRows, timingOf, type Clash, type PlacedLesson, type TimetableGroup, type TimetableSetup } from "@repo/contracts/timetable";

import { Board, type Doc } from "./board";
import { separate, setGroupDates } from "./edits";

/** What the teacher, school and clash screens work out from a board. Pure. */

export const nextBoard = (board: Board, doc: Doc) => board.with(doc);

/** A lesson several sections sit in counts, and is drawn, once. */
export function oncePerLesson(placed: readonly PlacedLesson[]): PlacedLesson[] {
  const out = new Map<string, PlacedLesson>();
  for (const l of placed) {
    const id = l.jointId ?? l.key;
    const had = out.get(id);
    out.set(id, had ? { ...had, sectionIds: [...had.sectionIds, ...l.sectionIds] } : l);
  }
  return [...out.values()];
}

/** Periods each teacher has on each weekday. */
export function loads(lessons: readonly PlacedLesson[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const l of oncePerLesson(lessons)) {
    for (const t of teachersOf(l)) {
      let days = out.get(t);
      if (!days) out.set(t, (days = [0, 0, 0, 0, 0, 0, 0]));
      days[l.weekday]!++;
    }
  }
  return out;
}

export const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0);

/** Side by side places for lessons at the same time: which column of how many. */
export function lanes<T extends { a: number; b: number }>(items: readonly T[]): (T & { lane: number; of: number })[] {
  const out: (T & { lane: number; of: number })[] = [];
  let bunch: (T & { lane: number; of: number })[] = [];
  let ends: number[] = [];
  const close = () => {
    for (const x of bunch) x.of = ends.length;
    out.push(...bunch);
    bunch = [];
    ends = [];
  };
  for (const item of [...items].sort((x, y) => x.a - y.a || x.b - y.b)) {
    if (ends.length && item.a >= Math.max(...ends)) close();
    const free = ends.findIndex((e) => e <= item.a);
    const lane = free === -1 ? ends.length : free;
    ends[lane] = item.b;
    bunch.push({ ...item, lane, of: 1 });
  }
  close();
  return out;
}

type Span = { a: number; b: number };
const overlaps = (x: Span, y: Span) => x.a < y.b && y.a < x.b;

/** The school periods of these grids when the teacher has no lesson. The first grid's periods win where two shifts overlap. */
export function freeSlots(board: Board, ownerIds: readonly string[], weekday: number, lessons: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const id of ownerIds) {
    for (const s of board.slots(id, weekday)) {
      if (![...lessons, ...out].some((x) => overlaps(x, s))) out.push({ a: s.a, b: s.b });
    }
  }
  return out.sort((x, y) => x.a - y.a);
}

export type FreeTeacher = { staffId: string; today: number; first: number | null; last: number | null; between: boolean };

/** Who has no lesson then, by the clock, whatever shift they teach in. Those with lessons on both sides come first: they are surely there. */
export function freeTeachers(staffIds: readonly string[], day: readonly PlacedLesson[], at: Span): FreeTeacher[] {
  const mine = new Map<string, PlacedLesson[]>();
  for (const l of oncePerLesson(day)) for (const t of teachersOf(l)) mine.set(t, [...(mine.get(t) ?? []), l]);
  return staffIds
    .flatMap((staffId) => {
      const list = mine.get(staffId) ?? [];
      if (list.some((l) => overlaps(l, at))) return [];
      const first = list.length ? Math.min(...list.map((l) => l.a)) : null;
      const last = list.length ? Math.max(...list.map((l) => l.b)) : null;
      return [{ staffId, today: list.length, first, last, between: first !== null && last !== null && first < at.a && last > at.b }];
    })
    .sort((x, y) => Number(y.between) - Number(x.between) || Number(y.today > 0) - Number(x.today > 0) || x.today - y.today);
}

/** The cells in red on a date, each with the lesson it clashes with. Every section of a joint lesson is marked. */
export function clashCells(board: Board, date: string): Map<string, { staffId: string; other: PlacedLesson }> {
  const out = new Map<string, { staffId: string; other: PlacedLesson }>();
  for (const c of clashesIn(board.placed(date), date)) {
    for (const k of board.members(c.first.key)) out.set(k, { staffId: c.staffId, other: c.second });
    for (const k of board.members(c.second.key)) out.set(k, { staffId: c.staffId, other: c.first });
  }
  return out;
}

const clashId = (c: Clash) => `${c.staffId}|${[c.first.key, c.second.key].sort().join("|")}`;

/** Clashes an edit makes, or makes start sooner. */
export function newClashes(before: Board, after: Board): Clash[] {
  const had = new Map(before.clashes().map((c) => [clashId(c), c.from]));
  return after.clashes().filter((c) => {
    const from = had.get(clashId(c));
    return from === undefined || c.from < from;
  });
}

/** What to tell before sections go together: what the shared timetable clashes with, and what waits for the day after it ends. */
export function togetherClashes(before: Board, after: Board, groupId: string): Clash[] {
  const group = after.setup.groups.find((g) => g.id === groupId);
  if (!group) return [];
  const own = new Set(group.sectionIds);
  const fresh = new Set(newClashes(before, after));
  return after.clashes().filter((c) => fresh.has(c) || (c.from > group.to && (own.has(c.first.ownerId) || own.has(c.second.ownerId))));
}

export type Starts = { why: "now" } | { why: "apart" | "together"; date: string; sectionIds: string[] } | { why: "date"; date: string };

/** When a clash begins, and what brings it: sections coming together, or going back to their own timetables. */
export function clashStarts(setup: TimetableSetup, clash: Clash, now: string): Starts {
  if (clash.from <= now) return { why: "now" };
  const ids = new Set([...clash.first.sectionIds, ...clash.second.sectionIds]);
  const own = setup.groups.filter((g) => g.sectionIds.some((s) => ids.has(s)));
  const together = own.find((g) => g.from === clash.from);
  if (together) return { why: "together", date: clash.from, sectionIds: together.sectionIds };
  const apart = own.find((g) => addDays(g.to, 1) === clash.from);
  if (apart) return { why: "apart", date: clash.from, sectionIds: apart.sectionIds };
  return { why: "date", date: clash.from };
}

/** Another group that already has one of these sections on one of these dates. */
export function groupInTheWay(setup: TimetableSetup, sectionIds: readonly string[], from: string, to: string, skip?: string): { group: TimetableGroup; sectionId: string } | null {
  for (const group of setup.groups) {
    if (group.id === skip || group.from > to || from > group.to) continue;
    const sectionId = sectionIds.find((s) => group.sectionIds.includes(s));
    if (sectionId) return { group, sectionId };
  }
  return null;
}

/** Ends a group today. One that has already run keeps its past days; one that hasn't, or whose timetable moves into its sections, goes. */
export function separateToday(board: Board, groupId: string, keepIn: readonly string[], today: string): Doc {
  const group = board.setup.groups.find((g) => g.id === groupId);
  if (!group) return board.doc;
  if (keepIn.length || group.from >= today) return separate(board, groupId, keepIn);
  const yesterday = addDays(today, -1);
  return setGroupDates(board, groupId, { to: group.to < yesterday ? group.to : yesterday });
}

export type Shift = { id: string; name: string; ownerIds: string[]; lo: number; hi: number; heads: { period: number | null; name: string; a: number; b: number }[] };

/** One weekday's classes by the school timings they follow, each group on a clock of its own. */
export function shiftsOn(board: Board, date: string, weekday: number): Shift[] {
  const owners = board.owners(date);
  return board.setup.timings.flatMap((t) => {
    const ownerIds = owners.filter((o) => timingOf(board.setup, o)?.id === t.id);
    if (!ownerIds.length) return [];
    const slots = ownerIds.flatMap((o) => board.slots(o, weekday));
    const rows = timedRows(t.days[weekday]);
    const lo = slots.length ? Math.min(...slots.map((s) => s.a)) : 0;
    const hi = slots.length ? Math.max(...slots.map((s) => s.b)) : 0;
    const heads = rows.filter((r) => r.a >= lo && r.b <= hi).map((r) => ({ period: r.period, name: r.k === "B" ? r.name : "", a: r.a, b: r.b }));
    return [{ id: t.id, name: t.name, ownerIds, lo, hi, heads }];
  });
}
