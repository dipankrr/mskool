import {
  WEEKDAYS,
  allClashes,
  dayOf,
  exceptionOf,
  fillEmpty,
  lessonKey,
  ownersOn,
  periodCount,
  phaseStarts,
  placeLessons,
  sectionsOf,
  slotsOf,
  teachersOf,
  timingOf,
  type Clash,
  type PlacedLesson,
  type Slot,
  type TimetableDay,
  type TimetableLesson,
  type TimetableSetup,
} from "./timetable";

/**
 * THE BOARD: one state of the timetable with everything the screens ask of it.
 * Pure and immutable. An edit makes a new one from a changed copy (`edits.ts`),
 * which is what makes undo a list of old boards.
 */

export type Doc = { setup: TimetableSetup; lessons: ReadonlyMap<string, TimetableLesson> };

/** What is being placed: a subject picked from the list, or a lesson lifted from its cell. */
export type Held = Pick<TimetableLesson, "subjectId" | "label" | "staffId" | "staff2Id"> & { fromKey?: string };

export type Busy = { staffId: string; lesson: PlacedLesson; from: string };

/** May the held lesson go here? `put` and `replace` and `swap` say what would happen. */
export type Fit =
  | { ok: "put" | "replace" | "swap" }
  | { ok: null; why: "self" | "no_period" | "shared" }
  | { ok: null; why: "busy" | "swap_busy"; busy: Busy };

export type Fix =
  | { kind: "join"; keys: [string, string]; lesson: PlacedLesson; other: PlacedLesson }
  | { kind: "move" | "swap"; key: string; to: { ownerId: string; weekday: number; period: number }; lesson: PlacedLesson; withLesson: TimetableLesson | null };

export const parseKey = (key: string) => {
  const [ownerId, weekday, period] = key.split("|") as [string, string, string];
  return { ownerId, weekday: Number(weekday), period: Number(period) };
};
export const keyOf = (ownerId: string, weekday: number, period: number) => lessonKey({ ownerId, weekday, period });

export class Board {
  /** Every date from `from` on when a different grid starts running, with its lessons. */
  private readonly phases: { date: string; owners: Set<string>; placed: PlacedLesson[]; byTeacherDay: Map<string, PlacedLesson[]> }[];
  private clashList: Clash[] | null = null;
  private slotCache = new Map<string, Slot[]>();
  private jointCache: Map<string, string[]> | null = null;

  constructor(
    readonly doc: Doc,
    readonly sectionIds: readonly string[],
    /** The first date that matters: today, or the session's first day. */
    readonly from: string,
    /** The session's last day: nothing runs after it. */
    readonly until?: string,
  ) {
    const lessons = [...doc.lessons.values()];
    this.phases = phaseStarts(doc.setup, from, until).map((date) => {
      const placed = placeLessons(doc.setup, lessons, sectionIds, date);
      const byTeacherDay = new Map<string, PlacedLesson[]>();
      for (const l of placed) {
        for (const t of teachersOf(l)) {
          const k = `${t}|${l.weekday}`;
          byTeacherDay.set(k, [...(byTeacherDay.get(k) ?? []), l]);
        }
      }
      return { date, owners: new Set(ownersOn(doc.setup, sectionIds, date)), placed, byTeacherDay };
    });
  }

  /** The same timetable after an edit. */
  with(doc: Doc): Board {
    return doc === this.doc ? this : new Board(doc, this.sectionIds, this.from, this.until);
  }

  get setup() {
    return this.doc.setup;
  }

  /** The dates the "from" switch offers: when sections come together or separate. */
  get dates() {
    return this.phases.map((p) => p.date);
  }

  private phaseOn(date: string) {
    return this.phases.filter((p) => p.date <= date).at(-1) ?? this.phases[0]!;
  }

  /** The grids running on a date, in class order: sections, and groups in their first section's place. */
  owners(date: string): string[] {
    return ownersOn(this.setup, this.sectionIds, date);
  }

  /** The grid a section follows on a date. */
  ownerOf(sectionId: string, date: string): string {
    return ownersOn(this.setup, [sectionId], date)[0]!;
  }

  placed(date: string): PlacedLesson[] {
    return this.phaseOn(date).placed;
  }

  day(ownerId: string, weekday: number): TimetableDay | null {
    return dayOf(this.setup, ownerId, weekday);
  }

  slots(ownerId: string, weekday: number): Slot[] {
    const k = `${ownerId}|${weekday}`;
    let slots = this.slotCache.get(k);
    if (!slots) this.slotCache.set(k, (slots = slotsOf(this.day(ownerId, weekday))));
    return slots;
  }

  lesson(key: string): TimetableLesson | null {
    return this.doc.lessons.get(key) ?? null;
  }

  total(ownerId: string): number {
    return periodCount(this.setup, ownerId);
  }

  /** The owner's lessons whose period exists. */
  lessonsOf(ownerId: string): TimetableLesson[] {
    return WEEKDAYS.flatMap((d) => this.slots(ownerId, d).flatMap((s) => this.lesson(keyOf(ownerId, d, s.period)) ?? []));
  }

  filled(ownerId: string): number {
    return this.lessonsOf(ownerId).length;
  }

  /** The weekday whose shape most of the week follows, for the row labels: the longest. */
  mainDay(ownerId: string): number {
    return WEEKDAYS.reduce<number>((best, d) => (this.slots(ownerId, d).length > this.slots(ownerId, best).length ? d : best), 0);
  }

  /** Every cell of one lesson: itself, and the same joint lesson in other sections. */
  members(key: string): string[] {
    const jointId = this.lesson(key)?.jointId;
    if (!jointId) return [key];
    if (!this.jointCache) {
      this.jointCache = new Map();
      for (const [k, l] of this.doc.lessons) if (l.jointId) this.jointCache.set(l.jointId, [...(this.jointCache.get(l.jointId) ?? []), k]);
    }
    return this.jointCache.get(jointId) ?? [key];
  }

  /** The first of these teachers who is in another lesson then, on any date this grid runs. */
  busy(staffIds: readonly string[], ownerId: string, weekday: number, period: number, skip: readonly string[] = []): Busy | null {
    const slot = this.slots(ownerId, weekday)[period];
    if (!slot) return null;
    const own = new Set([keyOf(ownerId, weekday, period), ...this.members(keyOf(ownerId, weekday, period)), ...skip]);
    for (const phase of this.phases) {
      if (!phase.owners.has(ownerId)) continue;
      for (const staffId of staffIds) {
        const lesson = phase.byTeacherDay.get(`${staffId}|${weekday}`)?.find((l) => l.a < slot.b && slot.a < l.b && !own.has(l.key));
        if (lesson) return { staffId, lesson, from: phase.date };
      }
    }
    return null;
  }

  clashes(): Clash[] {
    return (this.clashList ??= allClashes(this.setup, [...this.doc.lessons.values()], this.sectionIds, this.from, this.until));
  }

  fit(held: Held, ownerId: string, weekday: number, period: number): Fit {
    const to = keyOf(ownerId, weekday, period);
    if (!this.slots(ownerId, weekday)[period]) return { ok: null, why: "no_period" };
    if (held.fromKey === to) return { ok: null, why: "self" };
    const moving = held.fromKey ? this.members(held.fromKey) : [];
    const busy = this.busy(teachersOf(held), ownerId, weekday, period, moving);
    if (busy) return { ok: null, why: "busy", busy };
    const there = this.lesson(to);
    if (!held.fromKey) return { ok: there ? "replace" : "put" };

    const from = parseKey(held.fromKey);
    const targets = moving.map((k) => keyOf(parseKey(k).ownerId, weekday, period));
    for (const key of moving) {
      const o = parseKey(key).ownerId;
      if (!this.slots(o, weekday)[period]) return { ok: null, why: "no_period" };
      const target = keyOf(o, weekday, period);
      const other = this.lesson(target);
      if (!other) continue;
      // A joint lesson only trades places with one that covers the same sections.
      if (this.members(target).some((k) => !targets.includes(k))) return { ok: null, why: "shared" };
      const back = this.busy(teachersOf(other), o, from.weekday, from.period, [...moving, ...targets]);
      if (back) return { ok: null, why: "swap_busy", busy: back };
    }
    return { ok: there ? "swap" : "put" };
  }

  /** The smallest changes that end a clash: teach together, or move or swap either lesson. */
  fixes(clash: Clash): Fix[] {
    const { first, second } = clash;
    const out: Fix[] = [];
    if (first.subjectId && first.subjectId === second.subjectId && first.a === second.a && first.b === second.b && first.period === second.period) {
      out.push({ kind: "join", keys: [first.key, second.key], lesson: first, other: second });
    }
    for (const l of [first, second]) {
      const move = this.bestMove(l);
      if (move) out.push(move);
    }
    return out;
  }

  private bestMove(l: PlacedLesson): Fix | null {
    const held: Held = { ...l, fromKey: l.key };
    let best: { fix: Fix; cost: number } | null = null;
    for (const weekday of WEEKDAYS) {
      for (const { period } of this.slots(l.ownerId, weekday)) {
        const there = this.lesson(keyOf(l.ownerId, weekday, period));
        if (there && there.subjectId === l.subjectId) continue;
        const cost = (weekday === l.weekday ? 0 : 3) + (there ? 1 : 0) + Math.abs(period - l.period) / 10;
        if ((best && cost >= best.cost) || !this.fit(held, l.ownerId, weekday, period).ok) continue;
        best = { cost, fix: { kind: there ? "swap" : "move", key: l.key, to: { ownerId: l.ownerId, weekday, period }, lesson: l, withLesson: there } };
      }
    }
    return best?.fix ?? null;
  }

  /** The days a subject could take one period: free, teacher busy, or already full. */
  rowDays(held: Held, ownerId: string, period: number, replace: boolean): { ok: number[]; busy: number[] } {
    const out = { ok: [] as number[], busy: [] as number[] };
    for (const weekday of WEEKDAYS) {
      if (!this.slots(ownerId, weekday)[period]) continue;
      const there = this.lesson(keyOf(ownerId, weekday, period));
      if (there && (!replace || (there.subjectId === held.subjectId && there.label === held.label))) continue;
      (this.busy(teachersOf(held), ownerId, weekday, period) ? out.busy : out.ok).push(weekday);
    }
    return out;
  }

  count(ownerId: string, subjectId: string): number {
    return this.lessonsOf(ownerId).filter((l) => l.subjectId === subjectId).length;
  }

  /** How many more of each subject this grid needs to have as many as another. */
  needLike(ownerId: string, other: string, subjectIds: readonly string[]): Record<string, number> {
    const need: Record<string, number> = {};
    for (const id of subjectIds) {
      const n = this.count(other, id) - this.count(ownerId, id);
      if (n > 0) need[id] = n;
    }
    return need;
  }

  fillFor(ownerId: string, need: Record<string, number>, teacherFor: (subjectId: string) => string | null): TimetableLesson[] {
    const phase = this.phases.find((p) => p.owners.has(ownerId));
    if (!phase) return [];
    const found = fillEmpty({ setup: this.setup, lessons: [...this.doc.lessons.values()], sectionIds: this.sectionIds, ownerId, date: phase.date, need, teacherFor });
    // Free on the first date isn't always free after a group separates.
    return found.filter((l) => !this.busy(teachersOf(l), ownerId, l.weekday, l.period));
  }

  timingName(ownerId: string): string | null {
    return timingOf(this.setup, ownerId)?.name ?? null;
  }

  hasOwnDay(ownerId: string, weekday: number): boolean {
    return exceptionOf(this.setup, ownerId, weekday) !== null;
  }

  sections(ownerId: string): string[] {
    return sectionsOf(this.setup, ownerId);
  }
}

// ── What both apps ask about a day ─────────────────────────────────────────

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
