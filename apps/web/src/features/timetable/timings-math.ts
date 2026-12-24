import {
  MAX_ROWS,
  WEEKDAYS,
  lessonKey,
  sameDay,
  slotsOf,
  timingOf,
  type Clash,
  type TimetableDay,
  type TimetableLesson,
  type TimetableRow,
  type TimetableSetup,
} from "@repo/contracts/timetable";

import { Board, type Doc } from "@repo/contracts/timetable-board";
import * as edits from "@repo/contracts/timetable-edits";

/**
 * SCHOOL TIMINGS, the sums behind the dialogs: making a week from a few
 * numbers, what may be saved, and what a change does to lessons already there.
 */

export const MIN_MINUTES = 5;
export const MAX_MINUTES = 240;
export const MAX_TIMINGS = 20;
export const MAX_NAME = 40;
export const MAX_BREAK_NAME = 30;

export type Week = (TimetableDay | null)[];

// ── Making and reading a day ───────────────────────────────────────────────

/** The few numbers a first timetable starts from. `breakAfter` 0 is no break. */
export type DayNumbers = {
  start: number;
  periods: number;
  min: number;
  breakAfter: number;
  breakMin: number;
  saturday: "full" | "half" | "off";
  satPeriods: number;
};

export const periodsIn = (day: TimetableDay | null | undefined) => slotsOf(day).length;
export const endOf = (day: TimetableDay) => day.rows.reduce((at, r) => at + r.min, day.start);

export function makeDay(n: DayNumbers, breakName: string): TimetableDay {
  const rows: TimetableRow[] = [];
  for (let p = 1; p <= n.periods; p++) {
    rows.push({ k: "P", min: n.min });
    if (p === n.breakAfter && p < n.periods) rows.push({ k: "B", name: breakName, min: n.breakMin });
  }
  return { start: n.start, rows };
}

export function makeWeek(n: DayNumbers, breakName: string): Week {
  const day = makeDay(n, breakName);
  const saturday = n.saturday === "off" ? null : n.saturday === "half" ? edits.endAfter(day, n.satPeriods) : day;
  return [day, day, day, day, day, saturday, null];
}

/** The first half of a day's periods, rounded up. */
export const halfDay = (day: TimetableDay) => edits.endAfter(day, Math.ceil(periodsIn(day) / 2));

/** How many periods `day` keeps of `whole` when it is only a shorter version of it, else null. */
export function cutOf(day: TimetableDay | null, whole: TimetableDay | null): number | null {
  if (!day || !whole) return null;
  const n = periodsIn(day);
  return n > 0 && sameDay(edits.endAfter(whole, n), day) ? n : null;
}

/** The weekdays with the same shape as this one. Days off are never a group. */
export function alike(days: Week, weekday: number): number[] {
  const day = days[weekday];
  return day ? WEEKDAYS.filter((d) => sameDay(days[d], day)) : [weekday];
}

/** The longest day of a week, what an empty day starts from. */
export function longest(days: Week): TimetableDay | null {
  return days.reduce<TimetableDay | null>((best, d) => (d && periodsIn(d) > periodsIn(best) ? d : best), null);
}

/** One length for every period, or null when they differ. */
export function evenMinutes(day: TimetableDay): number | null {
  const mins = new Set(day.rows.filter((r) => r.k === "P").map((r) => r.min));
  return mins.size === 1 ? [...mins][0]! : null;
}

/** A new break goes near the middle, between two periods with no break between them yet. */
export function addBreak(day: TimetableDay, name: string, min = 15): TimetableDay {
  const gaps = day.rows.flatMap((r, i) => (i > 0 && r.k === "P" && day.rows[i - 1]!.k === "P" ? [i] : []));
  const middle = day.rows.length / 2;
  const at = gaps.sort((x, y) => Math.abs(x - middle) - Math.abs(y - middle))[0] ?? day.rows.length;
  return { ...day, rows: [...day.rows.slice(0, at), { k: "B", name, min }, ...day.rows.slice(at)] };
}

export function addPeriod(day: TimetableDay): TimetableDay {
  return { ...day, rows: [...day.rows, { k: "P", min: day.rows.filter((r) => r.k === "P").at(-1)?.min ?? 40 }] };
}

export function moveRow(day: TimetableDay, i: number, by: -1 | 1): TimetableDay {
  const rows = [...day.rows];
  const other = rows[i + by];
  if (!other) return day;
  rows[i + by] = rows[i]!;
  rows[i] = other;
  return { ...day, rows };
}

/** Taking this row out leaves later periods, so their lessons have to move up. */
export const isMiddlePeriod = (day: TimetableDay, i: number) => day.rows[i]?.k === "P" && day.rows.slice(i + 1).some((r) => r.k === "P");

// ── Typed times ────────────────────────────────────────────────────────────

/**
 * "8", "8:30", "830", "1.15 pm", "13:30" to minutes. Without am or pm it is a
 * school's hour: 5 to 11 is morning, 12 to 4 afternoon; the hour already
 * there keeps its half of the day.
 */
export function parseTime(text: string, now: number): number | null {
  const m = /^(\d{1,2})(?:[:.\s]?(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const half = m[3]?.toLowerCase();
  if (minute > 59 || hour > 23 || (half && (hour > 12 || hour === 0))) return null;
  if (hour > 12 || hour === 0) return hour * 60 + minute;
  const h12 = hour % 12;
  const sameHour = Math.floor(now / 60) % 12 === h12;
  const pm = half ? half === "p" : sameHour ? now >= 720 : hour === 12 || hour < 5;
  return (h12 + (pm ? 12 : 0)) * 60 + minute;
}

export function parseMinutes(text: string, min = MIN_MINUTES, max = MAX_MINUTES): number | null {
  if (!/^\d{1,4}$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

// ── What may not be saved ──────────────────────────────────────────────────

export type DayProblem = "no_period" | "too_many" | "midnight" | "break_name" | "minutes";
export function dayProblem(day: TimetableDay | null): DayProblem | null {
  if (!day) return null;
  if (!day.rows.some((r) => r.k === "P")) return "no_period";
  if (day.rows.length > MAX_ROWS) return "too_many";
  if (day.rows.some((r) => !Number.isInteger(r.min) || r.min < MIN_MINUTES || r.min > MAX_MINUTES)) return "minutes";
  if (day.rows.some((r) => r.k === "B" && (!r.name.trim() || r.name.trim().length > MAX_BREAK_NAME))) return "break_name";
  if (day.start < 0 || day.start > 1439 || endOf(day) > 1440) return "midnight";
  return null;
}

export type NameProblem = "empty" | "long" | "taken";
export function nameProblem(name: string, others: readonly string[]): NameProblem | null {
  const own = name.trim().toLowerCase();
  if (!own) return "empty";
  if (own.length > MAX_NAME) return "long";
  return others.some((o) => o.trim().toLowerCase() === own) ? "taken" : null;
}

export type SetupTrouble = { timingId: string; name: NameProblem } | { timingId: string; weekday: number; day: DayProblem };
/** The first timing that can't be saved as it is, and where. The one on screen is looked at first. */
export function setupTrouble(setup: TimetableSetup, openId?: string): SetupTrouble | null {
  for (const t of [...setup.timings].sort((x, y) => Number(y.id === openId) - Number(x.id === openId))) {
    const name = nameProblem(t.name, setup.timings.filter((o) => o.id !== t.id).map((o) => o.name));
    if (name) return { timingId: t.id, name };
    for (const weekday of WEEKDAYS) {
      const day = dayProblem(t.days[weekday] ?? null);
      if (day) return { timingId: t.id, weekday, day };
    }
  }
  return null;
}

/** A name nobody has yet: "Senior", "Senior 2", "Senior 3". */
export function freeName(want: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  for (let i = 1; ; i++) {
    const tail = i === 1 ? "" : ` ${i}`;
    const name = want.trim().slice(0, MAX_NAME - tail.length) + tail;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** Names go out without stray spaces around them. */
export function tidy(doc: Doc): Doc {
  const day = (d: TimetableDay | null) => d && { ...d, rows: d.rows.map((r) => (r.k === "B" ? { ...r, name: r.name.trim() } : r)) };
  return {
    ...doc,
    setup: {
      ...doc.setup,
      timings: doc.setup.timings.map((t) => ({ ...t, name: t.name.trim(), days: t.days.map(day) })),
      exceptions: doc.setup.exceptions.map((e) => ({ ...e, day: day(e.day) })),
    },
  };
}

const again = (board: Board, doc: Doc) => (doc === board.doc ? board : board.with(doc));

// ── One weekday of its own, for some sections ──────────────────────────────

/** What was done in the small editor, in order. Replayed on whoever it is applied to. */
export type DayStep = { day: TimetableDay } | { out: number };
export type OwnDayTarget = { sectionIds: readonly string[] } | { timingId: string };
export type OwnDayChoice = { kind: "usual" } | { kind: "off" } | { kind: "end"; after: number } | { kind: "custom"; base: TimetableDay; steps: readonly DayStep[] };

/** Everyone who must change with these sections: a group moves as one. */
export function withGroups(setup: TimetableSetup, sectionIds: readonly string[]): string[] {
  const all = new Set(sectionIds);
  for (let size = -1; size !== all.size; ) {
    size = all.size;
    for (const g of setup.groups) if (g.sectionIds.some((s) => all.has(s))) g.sectionIds.forEach((s) => all.add(s));
  }
  return [...all];
}

/** The day "ends after" cuts short: the timing's, or the section's own when that isn't a cut of it. */
export function wholeDay(board: Board, sectionId: string, weekday: number): TimetableDay | null {
  const days = timingOf(board.setup, sectionId)?.days ?? [];
  const usual = days[weekday] ?? null;
  const own = board.day(sectionId, weekday);
  if (own && !sameDay(own, usual) && cutOf(own, usual ?? longest(days)) === null) return own;
  return usual ?? longest(days);
}

export function applyOwnDay(board: Board, target: OwnDayTarget, weekday: number, choice: OwnDayChoice): Doc {
  let at = board;
  const step = (doc: Doc) => void (at = again(at, doc));
  const sections = "sectionIds" in target ? target.sectionIds : board.sectionIds.filter((s) => board.setup.sectionTimings[s] === target.timingId);
  const set = (ids: readonly string[], day: TimetableDay | null) =>
    step("timingId" in target ? edits.setDays(at, target.timingId, [weekday], day) : edits.setOwnDay(at, ids, weekday, day));

  if (choice.kind === "usual" || "timingId" in target) step(edits.clearOwnDay(at, sections, weekday));
  if (choice.kind === "off") set(sections, null);
  if (choice.kind === "end") {
    if ("timingId" in target) {
      const days = board.setup.timings.find((t) => t.id === target.timingId)?.days ?? [];
      const whole = days[weekday] ?? longest(days);
      if (whole) set(sections, edits.endAfter(whole, choice.after));
    } else {
      for (const s of sections) {
        const whole = wholeDay(board, board.setup.groups.find((g) => g.sectionIds.includes(s))?.sectionIds[0] ?? s, weekday);
        if (whole) set([s], edits.endAfter(whole, choice.after));
      }
    }
  }
  if (choice.kind === "custom") {
    set(sections, choice.base);
    for (const s of choice.steps) {
      if ("day" in s) set(sections, s.day);
      else step(edits.removePeriod(at, "timingId" in target ? target : { sectionIds: sections }, [weekday], s.out));
    }
  }
  return at.doc;
}

// ── What a change does to the timetable ────────────────────────────────────

export type Impact = {
  /** Lessons on screen before and not after, in one week. */
  lost: number;
  /** All of them come back when the day is made longer again. */
  kept: boolean;
  lostIn: string[];
  clashes: Clash[];
  /** Changed weekdays that some sections keep in their own version. */
  own: { weekday: number; sectionIds: string[] }[];
};

const same = (l: TimetableLesson) => `${l.subjectId}|${l.label}|${l.staffId}|${l.staff2Id}`;
const clashId = (c: Clash) => [c.staffId, c.weekday, ...[c.first, c.second].map((l) => `${l.ownerId}:${same(l)}`).sort()].join("/");

export function impactOf(before: Board, after: Board): Impact {
  const lostBy = new Map<string, Set<string>>();
  const lostIn = new Set<string>();
  let kept = true;
  const owners = [...before.sectionIds, ...before.setup.groups.map((g) => g.id)];
  const byOwner = (board: Board) => {
    const out = new Map<string, TimetableLesson[]>();
    for (const l of board.doc.lessons.values()) {
      const k = `${l.ownerId}|${l.weekday}`;
      out.set(k, [...(out.get(k) ?? []), l]);
    }
    return out;
  };
  const was = byOwner(before);
  const is = byOwner(after);
  for (const ownerId of owners) {
    for (const weekday of WEEKDAYS) {
      const k = `${ownerId}|${weekday}`;
      const a = before.slots(ownerId, weekday).length;
      const b = after.slots(ownerId, weekday).length;
      const left = (is.get(k) ?? []).filter((l) => l.period < b).map(same);
      const hidden = (is.get(k) ?? []).filter((l) => l.period >= b).map(same);
      for (const l of was.get(k) ?? []) {
        if (l.period >= a) continue;
        const i = left.indexOf(same(l));
        if (i >= 0) {
          left.splice(i, 1);
          continue;
        }
        lostBy.set(ownerId, (lostBy.get(ownerId) ?? new Set()).add(l.jointId ?? lessonKey(l)));
        before.sections(ownerId).forEach((s) => lostIn.add(s));
        const h = hidden.indexOf(same(l));
        if (h >= 0) hidden.splice(h, 1);
        else kept = false;
      }
    }
  }

  // A shared grid and the sections' own resting ones never run on the same date: the worst date is what is said.
  const lost = Math.max(...before.dates.map((date) => new Set(before.owners(date).flatMap((o) => [...(lostBy.get(o) ?? [])])).size));

  const known = new Map<string, number>();
  for (const c of before.clashes()) known.set(clashId(c), (known.get(clashId(c)) ?? 0) + 1);
  const clashes = after.clashes().filter((c) => {
    const n = known.get(clashId(c)) ?? 0;
    if (n > 0) known.set(clashId(c), n - 1);
    return n === 0;
  });

  const own = WEEKDAYS.flatMap((weekday) => {
    const sectionIds = after.setup.exceptions
      .filter((e) => e.weekday === weekday && before.setup.exceptions.some((x) => x.sectionId === e.sectionId && x.weekday === weekday && sameDay(x.day, e.day)))
      .map((e) => e.sectionId)
      .filter((s) => !sameDay(timingOf(before.setup, s)?.days[weekday], timingOf(after.setup, s)?.days[weekday]));
    return sectionIds.length ? [{ weekday: weekday as number, sectionIds }] : [];
  });
  return { lost, kept: lost > 0 && kept, lostIn: before.sectionIds.filter((s) => lostIn.has(s)), clashes, own };
}

/** Sections as people say them: a class whose sections are all there is said once. */
export function classNames(all: readonly { id: string; name: string; classId: string; className: string }[], ids: readonly string[]): string[] {
  const picked = new Set(ids);
  const byClass = new Map<string, (typeof all)[number][]>();
  for (const s of all) byClass.set(s.classId, [...(byClass.get(s.classId) ?? []), s]);
  return [...byClass.values()].flatMap((sections) => {
    const here = sections.filter((s) => picked.has(s.id));
    if (here.length === 0) return [];
    if (here.length === sections.length) return [here[0]!.className];
    return [`${here[0]!.className} ${here.map((s) => s.name).join(", ")}`];
  });
}
