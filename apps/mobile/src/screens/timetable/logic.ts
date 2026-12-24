import {
  WEEKDAYS,
  addDays,
  lessonKey,
  teachersOf,
  timedRows,
  timingOf,
  weekdayOf,
  type PlacedLesson,
  type Slot,
  type TimetableLesson,
  type TimetableSetup,
} from "@repo/contracts/timetable";
import { freeSlots, keyOf, oncePerLesson, parseKey, type Board, type Doc } from "@repo/contracts/timetable-board";

/**
 * What the phone's timetable screens work out from a board. Pure, and tested
 * next to it; what a clash or a fit is stays in "@repo/contracts/timetable-board",
 * which the web desk runs too.
 */

/** Whose timetable is open. */
export type Who = { kind: "school" } | { kind: "section"; id: string } | { kind: "teacher"; id: string };

type Span = { a: number; b: number };
const overlaps = (x: Span, y: Span) => x.a < y.b && y.a < x.b;
const holds = (x: Span, minute: number | null) => minute !== null && x.a <= minute && minute < x.b;

/** 8:00, 1:25. */
export const clock = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")}`;
/** The time now at the school (IST), in minutes after midnight. */
export const minuteNow = (now: number = Date.now()) => Math.floor(now / 60_000 + 330) % 1440;

// ── Days ───────────────────────────────────────────────────────────────────

/** The weekdays the school works on; Monday to Saturday until there are timings. */
export function schoolDays(board: Board, date: string): number[] {
  const owners = board.owners(date);
  const days = WEEKDAYS.filter((d) => owners.some((o) => board.slots(o, d).length > 0));
  return days.length ? days : [0, 1, 2, 3, 4, 5];
}

/** The date each weekday has this week; next week's once this one's school days are over. */
export function weekDates(today: string, days: readonly number[]): Map<number, string> {
  const wd = weekdayOf(today);
  const monday = addDays(today, -wd + (days.some((d) => d >= wd) ? 0 : 7));
  return new Map(days.map((d) => [d, addDays(monday, d)]));
}

export type StartDay = { kind: "today" | "tomorrow" | "day"; date: string };

/** The start dates offered at publishing: today, the next school day, and Monday. */
export function startDays(today: string, session: { startDate: string; endDate: string }, days: readonly number[]): StartDay[] {
  const inside = (d: string) => d >= session.startDate && d <= session.endDate;
  const next = (from: string) => {
    let d = addDays(from, 1);
    for (let i = 0; i < 6 && !days.includes(weekdayOf(d)); i++) d = addDays(d, 1);
    return d;
  };
  const soon = next(today);
  const monday = addDays(today, 7 - weekdayOf(today));
  const out: StartDay[] = [{ kind: "today", date: today }, { kind: soon === addDays(today, 1) ? "tomorrow" : "day", date: soon }];
  if (monday !== soon && days.includes(0)) out.push({ kind: "day", date: monday });
  const open = out.filter((x) => inside(x.date));
  return open.length ? open : [{ kind: "day", date: today < session.startDate ? session.startDate : session.endDate }];
}

// ── One day, as a list ─────────────────────────────────────────────────────

export type DayItem =
  | (Span & { kind: "lesson"; lesson: PlacedLesson; period: number })
  /** `key` is the empty cell in a class's grid; a teacher's free time has none. */
  | (Span & { kind: "free"; key: string | null; count: number; period: number })
  | (Span & { kind: "break"; name: string });

export function sectionDay(board: Board, date: string, sectionId: string, weekday: number): DayItem[] {
  const ownerId = board.ownerOf(sectionId, date);
  const lessons = new Map(board.placed(date).map((l) => [l.key, l]));
  return timedRows(board.day(ownerId, weekday)).map((r): DayItem => {
    const at = { a: r.a, b: r.b };
    if (r.k === "B") return { ...at, kind: "break", name: r.name };
    const key = keyOf(ownerId, weekday, r.period!);
    const lesson = lessons.get(key);
    return lesson ? { ...at, kind: "lesson", lesson, period: r.period! } : { ...at, kind: "free", key, count: 1, period: r.period! };
  });
}

/** A teacher's lessons, one entry for sections taught together. */
export function lessonsOfTeacher(board: Board, date: string, staffId: string, weekday?: number): PlacedLesson[] {
  return oncePerLesson(board.placed(date).filter((l) => teachersOf(l).includes(staffId) && (weekday === undefined || l.weekday === weekday)));
}

/** Their lessons that day, with the free periods between and around them. Empty when they have none. */
export function teacherDay(board: Board, date: string, staffId: string, weekday: number, now: number | null = null): DayItem[] {
  const lessons = lessonsOfTeacher(board, date, staffId, weekday);
  if (!lessons.length) return [];
  const owners = [...new Set(lessons.map((l) => l.ownerId))];
  const free = freeSlots(board, owners, weekday, lessons);
  const periodAt = (s: Span) => owners.flatMap((o) => board.slots(o, weekday)).find((x) => x.a === s.a)?.period ?? 0;
  const busy: Span[] = [...lessons, ...free];
  const breaks: (Span & { name: string })[] = [];
  for (const o of owners) {
    for (const r of timedRows(board.day(o, weekday))) {
      if (r.k === "B" && ![...busy, ...breaks].some((x) => overlaps(x, r))) breaks.push({ a: r.a, b: r.b, name: r.name });
    }
  }
  const items: DayItem[] = [
    ...lessons.map((l): DayItem => ({ kind: "lesson", a: l.a, b: l.b, lesson: l, period: l.period })),
    ...free.map((s): DayItem => ({ ...s, kind: "free", key: null, count: 1, period: periodAt(s) })),
    ...breaks.map((b): DayItem => ({ ...b, kind: "break" })),
  ].sort((x, y) => x.a - y.a || x.b - y.b);
  // Free periods in a row read as one, except the one going on now.
  const out: DayItem[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind === "free" && last?.kind === "free" && last.b === item.a && !holds(item, now) && !holds(last, now)) {
      out[out.length - 1] = { ...last, b: item.b, count: last.count + 1 };
    } else out.push(item);
  }
  return out;
}

/** The teacher's first lesson of their next day with any, within a week. */
export function dayAhead(board: Board, today: string, staffId: string): { inDays: number; weekday: number; lesson: PlacedLesson } | null {
  for (let n = 1; n <= 7; n++) {
    const date = addDays(today, n);
    if (board.until && date > board.until) return null;
    const weekday = weekdayOf(date);
    const lesson = lessonsOfTeacher(board, date, staffId, weekday).sort((x, y) => x.a - y.a)[0];
    if (lesson) return { inDays: n, weekday, lesson };
  }
  return null;
}

export type DayState = "past" | "now" | "next";
export const stateOf = (item: Span, now: number | null): DayState => (now === null || now < item.a ? "next" : now < item.b ? "now" : "past");

// ── One week, as a grid ────────────────────────────────────────────────────

export type WeekCell = {
  weekday: number;
  /** The cell's key in a class's grid, or the lesson's in a teacher's; null when there is nothing to open. */
  key: string | null;
  /** More than one is a teacher's clash. */
  lessons: PlacedLesson[];
};
/** `null` where the day has no such period. */
export type WeekRow = { id: string; period: number; cells: (WeekCell | null)[]; breakAfter: boolean };
/** `name` only when the teacher works in more than one shift. */
export type WeekPart = { id: string; name: string | null; rows: WeekRow[] };

const breaksAfter = (board: Board, ownerId: string): Set<number> => {
  const out = new Set<number>();
  let last = -1;
  for (const r of timedRows(board.day(ownerId, board.mainDay(ownerId)))) {
    if (r.period !== null) last = r.period;
    else if (last >= 0) out.add(last);
  }
  return out;
};

export function sectionWeek(board: Board, date: string, sectionId: string, days: readonly number[]): WeekPart[] {
  const ownerId = board.ownerOf(sectionId, date);
  const lessons = new Map(board.placed(date).map((l) => [l.key, l]));
  const n = Math.max(0, ...days.map((d) => board.slots(ownerId, d).length));
  const rests = breaksAfter(board, ownerId);
  return [{
    id: ownerId,
    name: null,
    rows: Array.from({ length: n }, (_, period) => ({
      id: String(period),
      period,
      breakAfter: rests.has(period) && period < n - 1,
      cells: days.map((weekday) => {
        if (!board.slots(ownerId, weekday)[period]) return null;
        const key = keyOf(ownerId, weekday, period);
        const lesson = lessons.get(key);
        return { weekday, key, lessons: lesson ? [lesson] : [] };
      }),
    })),
  }];
}

/** A teacher's week by period. Someone in two shifts has two periods 1, so each shift is a part of its own. */
export function teacherWeek(board: Board, date: string, staffId: string, days: readonly number[]): WeekPart[] {
  const lessons = lessonsOfTeacher(board, date, staffId);
  const timingId = (ownerId: string) => timingOf(board.setup, ownerId)?.id ?? "";
  const start = (ownerId: string) => board.slots(ownerId, board.mainDay(ownerId))[0]?.a ?? 0;
  const owners = [...new Set(lessons.map((l) => l.ownerId))].sort((x, y) => start(x) - start(y));
  const shifts = [...new Set(owners.map(timingId))];
  return shifts.map((id) => {
    const mine = owners.filter((o) => timingId(o) === id);
    const slots = (d: number) => Math.max(0, ...mine.map((o) => board.slots(o, d).length));
    const n = Math.max(0, ...days.map(slots));
    const longest = mine.reduce((best, o) => (board.slots(o, board.mainDay(o)).length > board.slots(best, board.mainDay(best)).length ? o : best), mine[0]!);
    const rests = breaksAfter(board, longest);
    return {
      id,
      name: shifts.length > 1 ? board.timingName(mine[0]!) : null,
      rows: Array.from({ length: n }, (_, period) => ({
        id: `${id}|${period}`,
        period,
        breakAfter: rests.has(period) && period < n - 1,
        cells: days.map((weekday) => {
          if (period >= slots(weekday)) return null;
          const here = lessons.filter((l) => l.weekday === weekday && l.period === period && timingId(l.ownerId) === id);
          return { weekday, key: here[0]?.key ?? null, lessons: here };
        }),
      })),
    };
  });
}

/** Subjects of a class with how many periods a week, most first. */
export function subjectCounts(board: Board, ownerId: string): { id: string; label: string | null; count: number }[] {
  const n = new Map<string, { id: string; label: string | null; count: number }>();
  for (const l of board.lessonsOf(ownerId)) {
    const id = l.subjectId ?? `label:${l.label}`;
    const row = n.get(id);
    if (row) row.count++;
    else n.set(id, { id, label: l.label, count: 1 });
  }
  return [...n.values()].sort((x, y) => y.count - x.count);
}

// ── The whole school at one time ───────────────────────────────────────────

export type Moment = { ownerId: string; slot: Slot | null; lesson: TimetableLesson | null };
/** A lesson with a subject and nobody to teach it. "Library" with nobody is how it was planned. */
export const noTeacher = (l: Pick<TimetableLesson, "subjectId" | "staffId"> | null | undefined) => Boolean(l?.subjectId && !l.staffId);

export function shiftsOf(board: Board, date: string, weekday: number): { id: string; name: string; ownerIds: string[]; slots: Slot[] }[] {
  const owners = board.owners(date);
  return board.setup.timings.flatMap((t) => {
    const ownerIds = owners.filter((o) => timingOf(board.setup, o)?.id === t.id);
    // The shift's own day; a class with a day of its own differs from it.
    const longest = ownerIds.map((o) => board.slots(o, weekday)).reduce<Slot[]>((best, s) => (s.length > best.length ? s : best), []);
    const usual = timedRows(t.days[weekday]).flatMap((r) => (r.period === null ? [] : [{ period: r.period, a: r.a, b: r.b }]));
    const slots = usual.length >= longest.length ? usual : longest;
    return ownerIds.length && slots.length ? [{ id: t.id, name: t.name, ownerIds, slots }] : [];
  });
}

/** Every class of a shift in one period, those without a teacher first. */
export function schoolAt(board: Board, ownerIds: readonly string[], weekday: number, period: number): Moment[] {
  const all = ownerIds.map((ownerId) => ({ ownerId, slot: board.slots(ownerId, weekday)[period] ?? null, lesson: board.lesson(keyOf(ownerId, weekday, period)) }));
  const gap = (m: Moment) => Boolean(m.slot && noTeacher(m.lesson));
  return [...all.filter(gap), ...all.filter((m) => !gap(m))];
}

/** Every class that has a period at this minute. */
export function schoolNow(board: Board, date: string, weekday: number, minute: number): Moment[] {
  const all = board.owners(date).flatMap((ownerId) => {
    const slot = board.slots(ownerId, weekday).find((s) => holds(s, minute));
    return slot ? [{ ownerId, slot, lesson: board.lesson(keyOf(ownerId, weekday, slot.period)) }] : [];
  });
  return [...all.filter((m) => noTeacher(m.lesson)), ...all.filter((m) => !noTeacher(m.lesson))];
}

/** The next minute any class starts a period today, after this one. */
export function nextStart(board: Board, date: string, weekday: number, minute: number): number | null {
  const starts = board.owners(date).flatMap((o) => board.slots(o, weekday).map((s) => s.a)).filter((a) => a > minute);
  return starts.length ? Math.min(...starts) : null;
}

/** Which shift and period to open the school on: the one going on, else the next, else the first. */
export function openAt(board: Board, date: string, weekday: number, minute: number | null): { shift: string; period: number } | null {
  const shifts = shiftsOf(board, date, weekday);
  if (minute !== null) {
    for (const s of shifts) for (const x of s.slots) if (holds(x, minute)) return { shift: s.id, period: x.period };
    const next = shifts.flatMap((s) => s.slots.filter((x) => x.a > minute).slice(0, 1).map((x) => ({ s, x }))).sort((p, q) => p.x.a - q.x.a)[0];
    if (next) return { shift: next.s.id, period: next.x.period };
  }
  return shifts[0] ? { shift: shifts[0].id, period: 0 } : null;
}

// ── Choosing a teacher ─────────────────────────────────────────────────────

/** Every period this teacher has of this subject in the class; the one tapped is among them. */
export function sameLessons(board: Board, key: string): string[] {
  const l = board.lesson(key);
  if (!l) return [];
  return board.lessonsOf(l.ownerId).filter((x) => x.subjectId === l.subjectId && x.label === l.label && x.staffId === l.staffId).map(lessonKey);
}

export type Candidate = {
  staffId: string;
  /** Of the periods asked for, how many they are free in. */
  free: number;
  /** Periods they already have that day. */
  today: number;
  /** Teaches this subject somewhere in the branch. */
  subject: boolean;
  /** Is this class's own teacher of the subject. */
  own: boolean;
  /** Where they are when busy in the one period asked for. */
  at: PlacedLesson | null;
};

/** Who could take these periods: free the most first, then the lightest day. */
export function candidates(board: Board, date: string, args: { keys: readonly string[]; staffIds: readonly string[]; teaches: (staffId: string) => boolean; assigned: (staffId: string) => boolean }): Candidate[] {
  const cells = args.keys.map(parseKey);
  const day = cells[0]?.weekday ?? 0;
  const load = new Map<string, number>();
  for (const l of oncePerLesson(board.placed(date))) if (l.weekday === day) for (const t of teachersOf(l)) load.set(t, (load.get(t) ?? 0) + 1);
  return args.staffIds
    .map((staffId) => {
      const busy = cells.map((c) => board.busy([staffId], c.ownerId, c.weekday, c.period));
      return { staffId, free: busy.filter((b) => !b).length, today: load.get(staffId) ?? 0, subject: args.teaches(staffId), own: args.assigned(staffId), at: busy[0]?.lesson ?? null };
    })
    .sort((x, y) => y.free - x.free || Number(y.own) - Number(x.own) || x.today - y.today);
}

/** The class's periods that day, and in which of them a teacher is taken. */
export function dayBoxes(board: Board, date: string, staffId: string, key: string): ("free" | "busy" | "here")[] {
  const { ownerId, weekday, period } = parseKey(key);
  const mine = lessonsOfTeacher(board, date, staffId, weekday);
  return board.slots(ownerId, weekday).map((s) => (s.period === period ? "here" : mine.some((l) => overlaps(l, s)) ? "busy" : "free"));
}

/** Puts a busy teacher here and takes them off the lesson they were in, which may be left with nobody. */
export function takeFrom(board: Board, key: string, staffId: string, from: PlacedLesson): Doc {
  const lessons = new Map(board.doc.lessons);
  for (const k of board.members(from.key)) {
    const l = lessons.get(k)!;
    const other = l.staffId === staffId ? l.staff2Id : l.staffId;
    lessons.set(k, { ...l, staffId: other, staff2Id: null });
  }
  for (const k of board.members(key)) lessons.set(k, { ...lessons.get(k)!, staffId, staff2Id: null });
  return { setup: board.setup, lessons };
}

// ── What has changed ───────────────────────────────────────────────────────

export type Change = {
  id: string;
  /** `grid` is a class that had no timetable at all before. */
  kind: "teacher" | "swap" | "grid" | "other";
  /** Every cell it covers. */
  keys: string[];
  /** The classes it is in. */
  ownerIds: string[];
  before: TimetableLesson | null;
  after: TimetableLesson | null;
  /** It was already waiting when this phone opened the timetable. */
  earlier: boolean;
};

const same = (x: TimetableLesson | null | undefined, y: TimetableLesson | null | undefined) =>
  (!x && !y) || Boolean(x && y && x.subjectId === y.subjectId && x.label === y.label && x.staffId === y.staffId && x.staff2Id === y.staff2Id);
/** Past this many periods, a class's first timetable is one change. */
const WHOLE_GRID = 6;
const sameWhat = (x: TimetableLesson | null, y: TimetableLesson | null) => Boolean(x && y && x.subjectId === y.subjectId && x.label === y.label);

/**
 * The draft against what is published, as a person would say it: a swap is one
 * change, and so is one teacher taking a subject over. `opened` is the draft as
 * this phone first read it.
 */
export function changesOf(board: Board, base: Doc, opened: Doc): Change[] {
  const now = board.doc.lessons;
  // A timetable made for classes that now sit together is news of its own (`newGroups`), not forty changes.
  const fresh = new Set(newGroups(board.setup, base.setup).map((g) => g.id));
  const known = new Set([...board.sectionIds, ...board.setup.groups.map((g) => g.id)].filter((id) => !fresh.has(id)));
  const keys = [...new Set([...base.lessons.keys(), ...now.keys()])].filter((k) => {
    const { ownerId, weekday, period } = parseKey(k);
    return known.has(ownerId) && Boolean(board.slots(ownerId, weekday)[period]) && !same(base.lessons.get(k), now.get(k));
  });
  const order = new Map([...known].map((id, i) => [id, i]));
  keys.sort((x, y) => {
    const [p, q] = [parseKey(x), parseKey(y)];
    return order.get(p.ownerId)! - order.get(q.ownerId)! || p.weekday - q.weekday || p.period - q.period;
  });
  const was = (k: string) => base.lessons.get(k) ?? null;
  const is = (k: string) => now.get(k) ?? null;
  const early = (k: string) => same(opened.lessons.get(k), is(k));

  const out = new Map<string, Change>();
  const used = new Set<string>();
  const had = new Set([...base.lessons.values()].map((l) => l.ownerId));
  for (const k of keys) {
    if (used.has(k)) continue;
    const { ownerId } = parseKey(k);
    const [before, after] = [was(k), is(k)];
    const whole = had.has(ownerId) ? [] : keys.filter((x) => parseKey(x).ownerId === ownerId && early(x) === early(k));
    if (whole.length > WHOLE_GRID) {
      whole.forEach((x) => used.add(x));
      out.set(k, { id: `g|${k}`, kind: "grid", keys: whole, ownerIds: [ownerId], before: null, after, earlier: early(k) });
      continue;
    }
    const pair = keys.find((x) => x !== k && !used.has(x) && parseKey(x).ownerId === ownerId && early(x) === early(k) && same(was(x), after) && same(is(x), before) && !sameWhat(before, after));
    if (pair) {
      used.add(k).add(pair);
      out.set(k, { id: k, kind: "swap", keys: [k, pair], ownerIds: [ownerId], before, after, earlier: early(k) });
      continue;
    }
    used.add(k);
    const teacher = sameWhat(before, after);
    // One lesson that several classes sit in is one change, not one a class.
    const joint = after?.jointId ?? before?.jointId;
    const { weekday, period } = parseKey(k);
    const id = teacher
      ? ["t", early(k), joint ? "" : ownerId, joint ? `${joint}` : "", after!.subjectId, after!.label, before!.staffId, before!.staff2Id, after!.staffId, after!.staff2Id].join("|")
      : joint ? ["j", early(k), joint, weekday, period].join("|") : k;
    const listed = out.get(id);
    if (listed) {
      listed.keys.push(k);
      if (!listed.ownerIds.includes(ownerId)) listed.ownerIds.push(ownerId);
    } else out.set(id, { id, kind: teacher ? "teacher" : "other", keys: [k], ownerIds: [ownerId], before, after, earlier: early(k) });
  }
  return [...out.values()];
}

/** Puts these cells back as they are published, with every class that shares their lessons. */
export function revert(board: Board, base: Doc, keys: readonly string[]): Doc {
  const all = new Set<string>();
  const add = (k: string) => {
    if (all.has(k)) return;
    all.add(k);
    board.members(k).forEach(add);
    const joint = base.lessons.get(k)?.jointId;
    if (joint) for (const [x, l] of base.lessons) if (l.jointId === joint) add(x);
  };
  keys.forEach(add);
  const known = new Set([...board.sectionIds, ...board.setup.groups.map((g) => g.id)]);
  const lessons = new Map(board.doc.lessons);
  for (const k of all) {
    const old = base.lessons.get(k);
    if (old && known.has(old.ownerId)) lessons.set(k, old);
    else lessons.delete(k);
  }
  return { setup: board.setup, lessons };
}

/** Classes that sit together in this draft and don't in what is published. */
export const newGroups = (setup: TimetableSetup, base: TimetableSetup) => setup.groups.filter((g) => !base.groups.some((x) => x.id === g.id));

/** The computer can change more than lessons: school timings, and until when classes sit together. */
export function setupChanged(setup: TimetableSetup, base: TimetableSetup): boolean {
  const fresh = newGroups(setup, base);
  return JSON.stringify({ ...setup, groups: setup.groups.filter((g) => !fresh.includes(g)) }) !== JSON.stringify(base);
}

/** A change that gives a teacher to a class that has none at this very moment. */
export function fixesNow(board: Board, changes: readonly Change[], weekday: number, minute: number | null): boolean {
  if (minute === null) return false;
  return changes.some((c) => noTeacher(c.before) && c.after?.staffId && c.keys.some((k) => {
    const at = parseKey(k);
    const slot = board.slots(at.ownerId, at.weekday)[at.period];
    return at.weekday === weekday && slot && holds(slot, minute);
  }));
}

