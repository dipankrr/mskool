import {
  lessonKey,
  sameDay,
  teachersOf,
  timingOf,
  type TimetableDay,
  type TimetableGroup,
  type TimetableLesson,
  type TimetableSetup,
} from "./timetable";

import { Board, keyOf, parseKey, type Doc, type Fix, type Held } from "./timetable-board";

/**
 * EVERY CHANGE A PERSON CAN MAKE. Each takes a board and returns the next
 * document; none of them saves or shows anything. A joint lesson changes in all
 * its sections at once, so nothing here touches one cell of it alone.
 */

type Body = Pick<TimetableLesson, "subjectId" | "label" | "staffId" | "staff2Id">;

const bodyOf = (l: Body): Body => ({ subjectId: l.subjectId, label: l.label, staffId: l.staffId, staff2Id: l.staffId ? l.staff2Id : null });
/** An id made here. The phone's JavaScript has no `crypto`; an id only has to be unique, never secret. */
export function newId(): string {
  const maker = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (maker?.randomUUID) return maker.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

const withLessons = (board: Board, change: (m: Map<string, TimetableLesson>) => void): Doc => {
  const lessons = new Map(board.doc.lessons);
  change(lessons);
  return { setup: board.setup, lessons };
};
const withSetup = (board: Board, patch: Partial<TimetableSetup>): Doc => ({ ...board.doc, setup: { ...board.setup, ...patch } });

/** Takes a cell out of its joint lesson; a lesson left alone is an ordinary one. */
function loosen(m: Map<string, TimetableLesson>, key: string) {
  const l = m.get(key);
  if (!l?.jointId) return;
  const rest = [...m].filter(([k, x]) => k !== key && x.jointId === l.jointId);
  m.set(key, { ...l, jointId: null });
  if (rest.length === 1) m.set(rest[0]![0], { ...rest[0]![1], jointId: null });
}

/** Puts a lesson in a cell, or empties it, in every section that shares it. */
export function setLesson(board: Board, key: string, body: Body | null): Doc {
  return withLessons(board, (m) => {
    for (const k of board.members(key)) {
      if (body) m.set(k, { ...parseKey(k), jointId: m.get(k)?.jointId ?? null, ...bodyOf(body) });
      else m.delete(k);
    }
  });
}

/** Moves a lifted lesson, trading places with what is there. The caller has checked `board.fit`. */
export function place(board: Board, held: Held, ownerId: string, weekday: number, period: number): Doc {
  const to = keyOf(ownerId, weekday, period);
  if (!held.fromKey) return setLesson(board, to, held);
  const from = parseKey(held.fromKey);
  return withLessons(board, (m) => {
    for (const k of board.members(held.fromKey!)) {
      const owner = parseKey(k).ownerId;
      const target = keyOf(owner, weekday, period);
      const moved = board.lesson(k)!;
      const other = board.lesson(target);
      m.set(target, { ...moved, weekday, period });
      if (other) m.set(k, { ...other, weekday: from.weekday, period: from.period });
      else m.delete(k);
    }
  });
}

/** Two lessons become one that their sections sit in together. The first one's teachers stay. */
export function join(board: Board, a: string, b: string): Doc {
  const first = board.lesson(a);
  if (!first) return board.doc;
  const jointId = first.jointId ?? board.lesson(b)?.jointId ?? newId();
  return withLessons(board, (m) => {
    for (const k of new Set([...board.members(a), ...board.members(b)])) m.set(k, { ...parseKey(k), ...bodyOf(first), jointId });
  });
}

/** Another section joins this lesson (its own lesson then is replaced), or leaves it with an empty period. */
export function toggleJoint(board: Board, key: string, otherOwnerId: string): Doc {
  const { weekday, period } = parseKey(key);
  const other = keyOf(otherOwnerId, weekday, period);
  const lesson = board.lesson(key);
  if (!lesson) return board.doc;
  return withLessons(board, (m) => {
    if (board.members(key).includes(other) && other !== key) {
      loosen(m, other);
      m.delete(other);
      return;
    }
    if (m.has(other)) loosen(m, other);
    const jointId = lesson.jointId ?? newId();
    m.set(key, { ...lesson, jointId });
    m.set(other, { ...parseKey(other), ...bodyOf(lesson), jointId });
  });
}

export function applyFix(board: Board, fix: Fix): Doc {
  if (fix.kind === "join") return join(board, ...fix.keys);
  return place(board, { ...fix.lesson, fromKey: fix.key }, fix.to.ownerId, fix.to.weekday, fix.to.period);
}

export function fillRow(board: Board, held: Held, ownerId: string, period: number, days: readonly number[]): Doc {
  return withLessons(board, (m) => {
    for (const d of days) {
      const key = keyOf(ownerId, d, period);
      loosen(m, key);
      m.set(key, { ownerId, weekday: d, period, ...bodyOf(held), jointId: null });
    }
  });
}

export function addLessons(board: Board, lessons: readonly TimetableLesson[]): Doc {
  return withLessons(board, (m) => lessons.forEach((l) => m.set(lessonKey(l), l)));
}

/** Copies a day onto others. A teacher who is busy then is left out, and counted. */
export function copyDay(board: Board, ownerId: string, weekday: number, to: readonly number[], replace: boolean): { doc: Doc; copied: number; left: number } {
  let copied = 0;
  let left = 0;
  const doc = withLessons(board, (m) => {
    for (const day of to) {
      for (const { period } of board.slots(ownerId, day)) {
        const from = board.lesson(keyOf(ownerId, weekday, period));
        if (!from || !board.slots(ownerId, weekday)[period]) continue;
        const key = keyOf(ownerId, day, period);
        if (m.has(key) && !replace) continue;
        if (board.busy(teachersOf(from), ownerId, day, period)) {
          left++;
          continue;
        }
        loosen(m, key);
        m.set(key, { ownerId, weekday: day, period, ...bodyOf(from), jointId: null });
        copied++;
      }
    }
  });
  return { doc, copied, left };
}

/** Empties a day, or the whole grid when no day is given. Joint lessons stay in the other sections. */
export function clearGrid(board: Board, ownerId: string, weekday?: number): Doc {
  return withLessons(board, (m) => {
    for (const [k, l] of board.doc.lessons) {
      if (l.ownerId !== ownerId || (weekday !== undefined && l.weekday !== weekday)) continue;
      loosen(m, k);
      m.delete(k);
    }
  });
}

/** One subject's periods in one grid go to another teacher, where that teacher is free. */
export function handOver(board: Board, ownerId: string, subjectId: string, fromStaffId: string | null, toStaffId: string): { doc: Doc; moved: number; left: number } {
  let moved = 0;
  let left = 0;
  const doc = withLessons(board, (m) => {
    for (const l of board.lessonsOf(ownerId)) {
      if (l.subjectId !== subjectId || l.staffId !== fromStaffId || l.staff2Id === toStaffId) continue;
      const key = lessonKey(l);
      if (board.busy([toStaffId], ownerId, l.weekday, l.period)) {
        left++;
        continue;
      }
      for (const k of board.members(key)) m.set(k, { ...m.get(k)!, staffId: toStaffId });
      moved++;
    }
  });
  return { doc, moved, left };
}

// ── School timings ─────────────────────────────────────────────────────────

export function addTiming(board: Board, name: string, days: (TimetableDay | null)[], sectionIds: readonly string[] = []): { doc: Doc; id: string } {
  const id = newId();
  return {
    id,
    doc: withSetup(board, {
      timings: [...board.setup.timings, { id, name, days }],
      sectionTimings: { ...board.setup.sectionTimings, ...Object.fromEntries(sectionIds.map((s) => [s, id])) },
    }),
  };
}

export function renameTiming(board: Board, id: string, name: string): Doc {
  return withSetup(board, { timings: board.setup.timings.map((t) => (t.id === id ? { ...t, name } : t)) });
}

/** Only a timing nobody follows can go. */
export function removeTiming(board: Board, id: string): Doc {
  if (Object.values(board.setup.sectionTimings).includes(id)) return board.doc;
  return withSetup(board, { timings: board.setup.timings.filter((t) => t.id !== id) });
}

/** Changes the given weekdays of a timing. Sections with their own version of a day keep it. */
export function setDays(board: Board, timingId: string, weekdays: readonly number[], day: TimetableDay | null): Doc {
  return withSetup(board, {
    timings: board.setup.timings.map((t) => (t.id === timingId ? { ...t, days: t.days.map((d, i) => (weekdays.includes(i) ? day : d)) } : t)),
  });
}

/**
 * Takes one period out of the middle of some days: the lessons after it move up
 * with their periods, so P5's lesson isn't left in what is now P6's place.
 */
export function removePeriod(board: Board, scope: { timingId: string } | { sectionIds: readonly string[] }, weekdays: readonly number[], rowIndex: number): Doc {
  const setup = board.setup;
  let next = board;
  const cut = (day: TimetableDay): TimetableDay => ({ ...day, rows: day.rows.filter((_, i) => i !== rowIndex) });
  const owners = [...new Set([...board.sectionIds, ...setup.groups.map((g) => g.id)])];
  const affects = (ownerId: string, weekday: number) =>
    "timingId" in scope
      ? timingOf(setup, ownerId)?.id === scope.timingId && !board.hasOwnDay(ownerId, weekday)
      : scope.sectionIds.includes(board.sections(ownerId)[0]!);
  const lessons = new Map(board.doc.lessons);
  for (const weekday of weekdays) {
    for (const ownerId of owners) {
      const day = board.day(ownerId, weekday);
      const row = day?.rows[rowIndex];
      if (!day || row?.k !== "P" || !affects(ownerId, weekday)) continue;
      const gone = day.rows.slice(0, rowIndex).filter((r) => r.k === "P").length;
      const count = board.slots(ownerId, weekday).length;
      for (let p = gone; p < count; p++) {
        const key = keyOf(ownerId, weekday, p);
        const after = p + 1 < count ? board.lesson(keyOf(ownerId, weekday, p + 1)) : null;
        if (after) lessons.set(key, { ...after, period: p });
        else lessons.delete(key);
      }
    }
  }
  // A joint lesson stays one where it is still the same period in every section.
  const joint = new Map<string, string[]>();
  for (const [k, l] of lessons) {
    if (!l.jointId) continue;
    const at = `${l.jointId}|${l.weekday}|${l.period}`;
    joint.set(at, [...(joint.get(at) ?? []), k]);
  }
  for (const keys of joint.values()) if (keys.length === 1) lessons.set(keys[0]!, { ...lessons.get(keys[0]!)!, jointId: null });
  next = board.with({ setup, lessons });
  if ("timingId" in scope) {
    const timing = setup.timings.find((t) => t.id === scope.timingId);
    for (const d of weekdays) {
      const day = timing?.days[d];
      if (day) next = board.with(setDays(next, scope.timingId, [d], cut(day)));
    }
    return next.doc;
  }
  for (const d of weekdays) {
    for (const s of scope.sectionIds) {
      const day = board.day(s, d);
      if (day) next = board.with(setOwnDay(next, [s], d, cut(day)));
    }
  }
  return next.doc;
}

/**
 * Sections can only sit in one lesson at one clock time. After timings change,
 * a joint lesson that now runs at different times is separate lessons, and the
 * teacher's clash shows. A cell whose period is hidden keeps its link. Called
 * once all the changes are in: halfway through them, times differ in passing.
 */
export function splitUneven(doc: Doc, board: Board): Doc {
  const at = board.with(doc);
  const joint = new Map<string, Map<string, TimetableLesson[]>>();
  for (const l of doc.lessons.values()) {
    const slot = l.jointId ? at.slots(l.ownerId, l.weekday)[l.period] : null;
    if (!slot) continue;
    const times = joint.get(l.jointId!) ?? new Map<string, TimetableLesson[]>();
    const k = `${l.period}|${slot.a}|${slot.b}`;
    times.set(k, [...(times.get(k) ?? []), l]);
    joint.set(l.jointId!, times);
  }
  const uneven = [...joint.values()].filter((times) => times.size > 1);
  if (uneven.length === 0) return doc;
  const lessons = new Map(doc.lessons);
  for (const times of uneven) {
    for (const cells of times.values()) {
      const jointId = cells.length > 1 ? newId() : null;
      for (const l of cells) lessons.set(lessonKey(l), { ...l, jointId });
    }
  }
  return { ...doc, lessons };
}

/** Moves sections to another timing. Sections that sit together move together. */
export function moveSections(board: Board, sectionIds: readonly string[], timingId: string): Doc {
  const all = new Set(sectionIds);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of board.setup.groups.filter((g) => g.sectionIds.some((s) => all.has(s)))) {
      if (g.sectionIds.every((s) => all.has(s))) continue;
      g.sectionIds.forEach((s) => all.add(s));
      grew = true;
    }
  }
  return withSetup(board, { sectionTimings: { ...board.setup.sectionTimings, ...Object.fromEntries([...all].map((s) => [s, timingId])) } });
}

/** A weekday of its own for some sections; the same as their timing means no exception at all. */
export function setOwnDay(board: Board, sectionIds: readonly string[], weekday: number, day: TimetableDay | null): Doc {
  const keep = board.setup.exceptions.filter((e) => e.weekday !== weekday || !sectionIds.includes(e.sectionId));
  const add = sectionIds
    .filter((s) => !sameDay(timingOf(board.setup, s)?.days[weekday], day))
    .map((sectionId) => ({ sectionId, weekday, day }));
  return withSetup(board, { exceptions: [...keep, ...add] });
}

export function clearOwnDay(board: Board, sectionIds: readonly string[], weekday: number): Doc {
  return withSetup(board, { exceptions: board.setup.exceptions.filter((e) => e.weekday !== weekday || !sectionIds.includes(e.sectionId)) });
}

/** A day that ends after its nth period: breaks past it go too. */
export function endAfter(day: TimetableDay, periods: number): TimetableDay {
  let n = 0;
  const rows = day.rows.filter((r) => (r.k === "P" ? ++n <= periods : n < periods));
  return { ...day, rows };
}

// ── Sections that sit together ─────────────────────────────────────────────

/** A shared grid between two dates, starting as a copy of one section's. Their own grids rest untouched. */
export function putTogether(
  board: Board,
  input: { sectionIds: string[]; from: string; to: string; copyFrom: string; teachers: Record<string, string> },
): { doc: Doc; id: string } {
  const group: TimetableGroup = { id: newId(), sectionIds: input.sectionIds, from: input.from, to: input.to };
  const lessons = new Map(board.doc.lessons);
  for (const l of board.lessonsOf(input.copyFrom)) {
    const teacher = l.subjectId ? input.teachers[l.subjectId] : undefined;
    const copy = { ...l, ownerId: group.id, jointId: null, ...(teacher ? { staffId: teacher, staff2Id: l.staff2Id === teacher ? null : l.staff2Id } : {}) };
    lessons.set(lessonKey(copy), copy);
  }
  return { id: group.id, doc: { setup: { ...board.setup, groups: [...board.setup.groups, group] }, lessons } };
}

export function setGroupDates(board: Board, groupId: string, dates: { from?: string; to?: string }): Doc {
  return withSetup(board, { groups: board.setup.groups.map((g) => (g.id === groupId ? { ...g, ...dates } : g)) });
}

/** Removes the shared grid. `keepIn` first copies it into those sections' own grids. */
export function separate(board: Board, groupId: string, keepIn: readonly string[] = []): Doc {
  const shared = board.lessonsOf(groupId);
  const lessons = new Map(board.doc.lessons);
  // Kept in more than one section, they are still taught together.
  const joint = new Map(shared.map((l) => [lessonKey(l), keepIn.length > 1 ? newId() : null]));
  for (const [k, l] of board.doc.lessons) if (l.ownerId === groupId) lessons.delete(k);
  for (const sectionId of keepIn) {
    for (const [k, l] of board.doc.lessons) {
      if (l.ownerId !== sectionId) continue;
      loosen(lessons, k);
      lessons.delete(k);
    }
    for (const l of shared) {
      const copy = { ...l, ownerId: sectionId, jointId: joint.get(lessonKey(l)) ?? null };
      lessons.set(lessonKey(copy), copy);
    }
  }
  return { setup: { ...board.setup, groups: board.setup.groups.filter((g) => g.id !== groupId) }, lessons };
}

