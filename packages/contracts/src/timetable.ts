/**
 * THE TIMETABLE'S RULES (ADR-104). Pure, no imports: the web grid, the server's
 * publish check and the tests all run this same code, so a clash the office
 * sees is exactly the clash the server refuses.
 *
 * Words used here:
 * - weekday: 0 = Monday … 6 = Sunday.
 * - period: 0 is P1. It counts periods only, never breaks.
 * - owner: whose grid a lesson sits in. Normally a section. While sections sit
 *   together for some dates, the group owns a grid of its own and the sections'
 *   grids rest underneath, untouched, for when the group ends.
 * - times are minutes after midnight; dates are `YYYY-MM-DD` strings.
 */

export type TimetableRow = { k: "P"; min: number } | { k: "B"; name: string; min: number };
export type TimetableDay = { start: number; rows: TimetableRow[] };
/** Seven days, Monday first. `null` is no school that day. */
export type TimetableTiming = { id: string; name: string; days: (TimetableDay | null)[] };
/** One section's own version of one weekday, in place of its timing's. */
export type TimetableException = { sectionId: string; weekday: number; day: TimetableDay | null };
/** Sections that share one timetable between two dates, both included. */
export type TimetableGroup = { id: string; sectionIds: string[]; from: string; to: string };
export type TimetableSetup = {
  timings: TimetableTiming[];
  /** Section id → timing id. */
  sectionTimings: Record<string, string>;
  exceptions: TimetableException[];
  groups: TimetableGroup[];
};
export type TimetableLesson = {
  ownerId: string;
  weekday: number;
  period: number;
  /** A subject, or a plain label such as "Assembly". Exactly one of the two. */
  subjectId: string | null;
  label: string | null;
  staffId: string | null;
  staff2Id: string | null;
  /** The same id on lessons of different sections: one lesson they sit in together. */
  jointId: string | null;
};

export const EMPTY_SETUP: TimetableSetup = { timings: [], sectionTimings: {}, exceptions: [], groups: [] };
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const MAX_ROWS = 24;

// ── Times ──────────────────────────────────────────────────────────────────

export type Slot = { period: number; a: number; b: number };
export type TimedRow = TimetableRow & { a: number; b: number; period: number | null };

/** A day's rows with clock times: each starts when the one before ends. */
export function timedRows(day: TimetableDay | null | undefined): TimedRow[] {
  if (!day) return [];
  let at = day.start;
  let period = 0;
  return day.rows.map((row) => {
    const out = { ...row, a: at, b: at + row.min, period: row.k === "P" ? period++ : null };
    at = out.b;
    return out;
  });
}

export function slotsOf(day: TimetableDay | null | undefined): Slot[] {
  return timedRows(day).flatMap((r) => (r.period === null ? [] : [{ period: r.period, a: r.a, b: r.b }]));
}

export function sameDay(x: TimetableDay | null | undefined, y: TimetableDay | null | undefined): boolean {
  return JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
}

/** The section whose bells an owner follows: itself, or a group's first section. */
export function bellSection(setup: TimetableSetup, ownerId: string): string {
  return setup.groups.find((g) => g.id === ownerId)?.sectionIds[0] ?? ownerId;
}

export function sectionsOf(setup: TimetableSetup, ownerId: string): string[] {
  return setup.groups.find((g) => g.id === ownerId)?.sectionIds ?? [ownerId];
}

export function timingOf(setup: TimetableSetup, ownerId: string): TimetableTiming | null {
  const id = setup.sectionTimings[bellSection(setup, ownerId)];
  return setup.timings.find((t) => t.id === id) ?? null;
}

export function exceptionOf(setup: TimetableSetup, ownerId: string, weekday: number): TimetableException | null {
  const sectionId = bellSection(setup, ownerId);
  return setup.exceptions.find((e) => e.sectionId === sectionId && e.weekday === weekday) ?? null;
}

/** What an owner's weekday really looks like: its own exception, else its timing. */
export function dayOf(setup: TimetableSetup, ownerId: string, weekday: number): TimetableDay | null {
  const own = exceptionOf(setup, ownerId, weekday);
  return own ? own.day : (timingOf(setup, ownerId)?.days[weekday] ?? null);
}

export function slotAt(setup: TimetableSetup, ownerId: string, weekday: number, period: number): Slot | null {
  return slotsOf(dayOf(setup, ownerId, weekday))[period] ?? null;
}

export function periodCount(setup: TimetableSetup, ownerId: string): number {
  return WEEKDAYS.reduce<number>((n, d) => n + slotsOf(dayOf(setup, ownerId, d)).length, 0);
}

export const lessonKey = (l: Pick<TimetableLesson, "ownerId" | "weekday" | "period">) => `${l.ownerId}|${l.weekday}|${l.period}`;

export function teachersOf(l: Pick<TimetableLesson, "staffId" | "staff2Id">): string[] {
  return [l.staffId, l.staff2Id].filter((x): x is string => Boolean(x));
}

// ── Dates ──────────────────────────────────────────────────────────────────

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Monday, for a plain date. */
export function weekdayOf(date: string): number {
  return (new Date(`${date}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

export function groupOn(setup: TimetableSetup, sectionId: string, date: string): TimetableGroup | null {
  return setup.groups.find((g) => g.from <= date && date <= g.to && g.sectionIds.includes(sectionId)) ?? null;
}

/** Whose grid each section follows on a date, every owner once. */
export function ownersOn(setup: TimetableSetup, sectionIds: readonly string[], date: string): string[] {
  return [...new Set(sectionIds.map((id) => groupOn(setup, id, date)?.id ?? id))];
}

/** The dates, from `from` on, when which grid is running changes. Starts with `from`; none is after `until`, the session's last day. */
export function phaseStarts(setup: TimetableSetup, from: string, until = "9999-12-31"): string[] {
  const dates = setup.groups.flatMap((g) => [g.from, addDays(g.to, 1)]).filter((d) => d > from && d <= until);
  return [...new Set([from, ...dates])].sort();
}

// ── Lessons on the clock ───────────────────────────────────────────────────

export type PlacedLesson = TimetableLesson & { key: string; sectionIds: string[]; a: number; b: number };

/** The lessons really running on a date's timetable, with clock times. One whose period no longer exists is left out. */
export function placeLessons(setup: TimetableSetup, lessons: readonly TimetableLesson[], sectionIds: readonly string[], date: string): PlacedLesson[] {
  const owners = new Set(ownersOn(setup, sectionIds, date));
  const days = new Map<string, Slot[]>();
  return lessons.flatMap((l) => {
    if (!owners.has(l.ownerId)) return [];
    const dayKey = `${l.ownerId}|${l.weekday}`;
    let slots = days.get(dayKey);
    if (!slots) days.set(dayKey, (slots = slotsOf(dayOf(setup, l.ownerId, l.weekday))));
    const slot = slots[l.period];
    return slot ? [{ ...l, key: lessonKey(l), sectionIds: sectionsOf(setup, l.ownerId), a: slot.a, b: slot.b }] : [];
  });
}

const sameLesson = (x: PlacedLesson, y: PlacedLesson) => x.key === y.key || (x.jointId !== null && x.jointId === y.jointId);

export type Clash = { staffId: string; weekday: number; first: PlacedLesson; second: PlacedLesson; from: string };

/** One teacher in two different lessons whose clock times overlap. */
export function clashesIn(placed: readonly PlacedLesson[], from: string): Clash[] {
  const byTeacherDay = new Map<string, PlacedLesson[]>();
  for (const l of placed) {
    for (const staffId of teachersOf(l)) {
      const k = `${staffId}|${l.weekday}`;
      const list = byTeacherDay.get(k);
      if (list) list.push(l);
      else byTeacherDay.set(k, [l]);
    }
  }
  const out: Clash[] = [];
  const seen = new Set<string>();
  for (const [k, list] of byTeacherDay) {
    list.sort((x, y) => x.a - y.a || x.key.localeCompare(y.key));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length && list[j]!.a < list[i]!.b; j++) {
        const first = list[i]!;
        const second = list[j]!;
        if (sameLesson(first, second)) continue;
        const staffId = k.slice(0, k.lastIndexOf("|"));
        // A joint lesson sits in several grids; its clash with one other lesson is told once.
        const id = `${staffId}|${[first.jointId ?? first.key, second.jointId ?? second.key].sort().join("|")}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ staffId, weekday: first.weekday, first, second, from });
      }
    }
  }
  return out;
}

/**
 * Every clash from a date on, across each stretch of dates: a class that sits
 * together until March can clash again in April, when its own grid comes back.
 * `from` on a clash is the first date it happens.
 */
export function allClashes(setup: TimetableSetup, lessons: readonly TimetableLesson[], sectionIds: readonly string[], from: string, until?: string): Clash[] {
  const seen = new Set<string>();
  return phaseStarts(setup, from, until).flatMap((date) =>
    clashesIn(placeLessons(setup, lessons, sectionIds, date), date).filter((c) => {
      const id = `${c.staffId}|${c.first.key}|${c.second.key}`;
      return seen.has(id) ? false : (seen.add(id), true);
    }),
  );
}

/**
 * The first teacher of a section's day: who takes its attendance when a school
 * takes that from the timetable. Skips periods with nobody (Assembly).
 */
export function firstTeachers(setup: TimetableSetup, lessons: readonly TimetableLesson[], sectionId: string, date: string): string[] {
  const placed = placeLessons(setup, lessons, [sectionId], date)
    .filter((l) => l.weekday === weekdayOf(date) && teachersOf(l).length > 0)
    .sort((x, y) => x.a - y.a);
  return placed[0] ? teachersOf(placed[0]) : [];
}

/** Everyone with a period in the section that day, for a school that marks every period. */
export function dayTeachers(setup: TimetableSetup, lessons: readonly TimetableLesson[], sectionId: string, date: string): string[] {
  const placed = placeLessons(setup, lessons, [sectionId], date).filter((l) => l.weekday === weekdayOf(date));
  return [...new Set(placed.flatMap(teachersOf))];
}

// ── Teaching (who is assigned) ─────────────────────────────────────────────

export type TeachingFact = { sectionId: string; subjectId: string; staffId: string };
export type AssignmentFact = TeachingFact & { assignmentId: string };
export const factKey = (f: TeachingFact) => `${f.sectionId}|${f.subjectId}|${f.staffId}`;

/** Every (section, subject, teacher) the lessons say, in the sections' own grids and the groups'. */
export function teachingIn(setup: TimetableSetup, lessons: readonly TimetableLesson[], sectionIds: readonly string[]): Map<string, TeachingFact & { periods: number }> {
  const active = new Set(sectionIds);
  const out = new Map<string, TeachingFact & { periods: number }>();
  for (const l of lessons) {
    if (!l.subjectId || !slotAt(setup, l.ownerId, l.weekday, l.period)) continue;
    for (const sectionId of sectionsOf(setup, l.ownerId)) {
      if (!active.has(sectionId)) continue;
      for (const staffId of teachersOf(l)) {
        const fact = { sectionId, subjectId: l.subjectId, staffId };
        const row = out.get(factKey(fact));
        if (row) row.periods++;
        else out.set(factKey(fact), { ...fact, periods: 1 });
      }
    }
  }
  return out;
}

/**
 * What publishing does to Teaching: `add` is assigned by itself, `left` had
 * periods in the running timetable and has none now (ask), `idle` never had
 * any (a gap to show, nothing to ask).
 */
export function teachingPlan(
  now: ReadonlyMap<string, TeachingFact>,
  before: ReadonlyMap<string, TeachingFact>,
  assignments: readonly AssignmentFact[],
): { add: TeachingFact[]; left: AssignmentFact[]; idle: AssignmentFact[] } {
  const held = new Set(assignments.map(factKey));
  const add = [...now].filter(([k]) => !held.has(k)).map(([, f]) => ({ sectionId: f.sectionId, subjectId: f.subjectId, staffId: f.staffId }));
  const none = assignments.filter((a) => !now.has(factKey(a)));
  return { add, left: none.filter((a) => before.has(factKey(a))), idle: none.filter((a) => !before.has(factKey(a))) };
}

// ── What a setup may not be ────────────────────────────────────────────────

export type SetupProblem = "timing_missing" | "group_small" | "group_dates" | "group_timings" | "group_overlap" | "duplicate";

/** The first thing wrong with a setup, or null. The shape itself is the schema's job. */
export function setupProblem(setup: TimetableSetup): SetupProblem | null {
  const timingIds = new Set(setup.timings.map((t) => t.id));
  if (timingIds.size !== setup.timings.length) return "duplicate";
  if (Object.values(setup.sectionTimings).some((id) => !timingIds.has(id))) return "timing_missing";
  if (new Set(setup.exceptions.map((e) => `${e.sectionId}|${e.weekday}`)).size !== setup.exceptions.length) return "duplicate";
  for (const [i, g] of setup.groups.entries()) {
    if (new Set(g.sectionIds).size < 2) return "group_small";
    if (g.from > g.to) return "group_dates";
    if (new Set(g.sectionIds.map((id) => setup.sectionTimings[id])).size > 1) return "group_timings";
    for (const h of setup.groups.slice(i + 1)) {
      if (h.id === g.id) return "duplicate";
      if (g.from <= h.to && h.from <= g.to && g.sectionIds.some((id) => h.sectionIds.includes(id))) return "group_overlap";
    }
  }
  return null;
}

// ── Filling empty periods ──────────────────────────────────────────────────

/**
 * Puts `need` (subject → how many) into an owner's empty periods, only where
 * the subject's teacher is free, spreading a subject over the week. A helper
 * for one class, not a timetable generator: it never moves a lesson that is
 * already there, and what does not fit stays empty.
 */
export function fillEmpty(args: {
  setup: TimetableSetup;
  lessons: readonly TimetableLesson[];
  sectionIds: readonly string[];
  ownerId: string;
  /** A date when this owner's grid is running. */
  date: string;
  need: Readonly<Record<string, number>>;
  teacherFor: (subjectId: string) => string | null;
  tries?: number;
  random?: () => number;
}): TimetableLesson[] {
  const { setup, lessons, ownerId, need, teacherFor } = args;
  const random = args.random ?? Math.random;
  const others = placeLessons(setup, lessons, args.sectionIds, args.date);
  const taken = new Set(lessons.filter((l) => l.ownerId === ownerId).map(lessonKey));
  const empty = WEEKDAYS.flatMap((weekday) => slotsOf(dayOf(setup, ownerId, weekday)).map((s) => ({ weekday, ...s })))
    .filter((s) => !taken.has(lessonKey({ ownerId, weekday: s.weekday, period: s.period })))
    .sort((x, y) => x.period - y.period || x.weekday - y.weekday);
  const busyAt = new Map<string, [number, number][]>();
  for (const l of others) for (const t of teachersOf(l)) {
    const k = `${t}|${l.weekday}`;
    const list = busyAt.get(k);
    if (list) list.push([l.a, l.b]);
    else busyAt.set(k, [[l.a, l.b]]);
  }
  const free = (staffId: string | null, weekday: number, a: number, b: number) =>
    !staffId || !(busyAt.get(`${staffId}|${weekday}`) ?? []).some(([x, y]) => x < b && a < y);
  const already = new Map<string, number>();
  for (const l of others) if (l.ownerId === ownerId && l.subjectId) already.set(`${l.subjectId}|${l.weekday}`, (already.get(`${l.subjectId}|${l.weekday}`) ?? 0) + 1);

  let best: TimetableLesson[] = [];
  for (let i = 0; i < (args.tries ?? 60) && best.length < empty.length; i++) {
    const left = { ...need };
    const perDay = new Map(already);
    const out = new Map<string, TimetableLesson>();
    for (const strict of [true, false]) {
      for (const s of empty) {
        const key = lessonKey({ ownerId, weekday: s.weekday, period: s.period });
        if (out.has(key)) continue;
        const pick = Object.keys(left)
          .map((subjectId) => ({ subjectId, that: perDay.get(`${subjectId}|${s.weekday}`) ?? 0 }))
          .filter(({ subjectId, that }) => left[subjectId]! > 0 && that < (strict && need[subjectId]! <= 6 ? 1 : 2) && free(teacherFor(subjectId), s.weekday, s.a, s.b))
          .map((x) => ({ ...x, score: left[x.subjectId]! - x.that * 3 + random() * 3 }))
          .sort((x, y) => y.score - x.score)[0];
        if (!pick) continue;
        left[pick.subjectId]!--;
        perDay.set(`${pick.subjectId}|${s.weekday}`, pick.that + 1);
        out.set(key, { ownerId, weekday: s.weekday, period: s.period, subjectId: pick.subjectId, label: null, staffId: teacherFor(pick.subjectId), staff2Id: null, jointId: null });
      }
    }
    if (out.size > best.length) best = [...out.values()];
  }
  return best;
}
