import { dayOf, placeLessons, teachersOf, timingOf, weekdayOf as mondayFirst, type PlacedLesson, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";

import { weekdayOf } from "./calendar-tools";
import { groupOn, inForce, type Group, type Person } from "./staff-attendance-maths";

/**
 * WHEN SOMEONE IS DUE (ADR-137). Pure. The first of these that says a time
 * decides: their own time, the timetable (teachers only), their group's time.
 *
 * Clock times are "HH:MM". Weeks here are Sunday first, like every staff week;
 * the timetable counts from Monday.
 */

/** Seven entries, 0 = Sunday. Null = that day says nothing of its own. */
export type DayStarts = readonly (string | null)[];
export type Due = { at: string; from: "own" | "timetable" | "group" };
export type StartRules = {
  teachersFromTimetable: boolean;
  startsAt: Record<Group, string>;
  dayStarts: Record<Group, DayStarts | null>;
};
/** When each teacher's shift starts on a date. Nobody in it = the timetable can't say. */
export type Duties = ReadonlyMap<string, string>;

const clockOf = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** A week where no day says anything is no week at all. */
export const tidyStarts = (starts: DayStarts | null): (string | null)[] | null => (starts?.some((s) => s !== null) ? [...starts] : null);

export function groupStart(rules: StartRules, group: Group, date: string): string {
  return rules.dayStarts[group]?.[weekdayOf(date)] ?? rules.startsAt[group];
}

/** Does this person's time come from the timetable, when it has one for them? */
export const followsTimetable = (rules: StartRules, person: Person, date: string): boolean =>
  rules.teachersFromTimetable && groupOn(person, date) === "teaching" && !inForce(person.profiles, date)?.starts?.[weekdayOf(date)];

export function dueOn(rules: StartRules, person: Person, date: string, duties: Duties): Due {
  const own = inForce(person.profiles, date)?.starts?.[weekdayOf(date)];
  if (own) return { at: own, from: "own" };
  const shift = followsTimetable(rules, person, date) ? duties.get(person.staffId) : undefined;
  if (shift) return { at: shift, from: "timetable" };
  return { at: groupStart(rules, groupOn(person, date), date), from: "group" };
}

/**
 * The start of each teacher's shift on a date: when the day begins for the
 * sections they teach then, not their own first period. With sections in two
 * shifts it is the earlier one. A day with no periods goes by the shift they
 * are in on most days; when that shift is closed that day, nothing is said.
 * One-day covers don't count: nobody is late because of a period given to them
 * that morning.
 */
export function dutiesOn(setup: TimetableSetup, lessons: readonly TimetableLesson[], sectionIds: readonly string[], date: string): Map<string, string> {
  const weekday = mondayFirst(date);
  const startOf = (l: PlacedLesson) => dayOf(setup, l.ownerId, l.weekday)!.start;
  /** Per teacher and weekday, the lesson whose shift starts first. */
  const firsts = new Map<string, Map<number, PlacedLesson>>();
  for (const l of placeLessons(setup, lessons, sectionIds, date)) {
    for (const staffId of teachersOf(l)) {
      let days = firsts.get(staffId);
      if (!days) firsts.set(staffId, (days = new Map()));
      const now = days.get(l.weekday);
      if (!now || startOf(l) < startOf(now)) days.set(l.weekday, l);
    }
  }
  const out = new Map<string, string>();
  for (const [staffId, days] of firsts) {
    const here = days.get(weekday);
    if (here) {
      out.set(staffId, clockOf(startOf(here)));
      continue;
    }
    const usual = new Map<string, { days: number; start: number | null }>();
    for (const l of days.values()) {
      const timing = timingOf(setup, l.ownerId);
      if (!timing) continue;
      const row = usual.get(timing.id) ?? { days: 0, start: timing.days[weekday]?.start ?? null };
      row.days++;
      usual.set(timing.id, row);
    }
    const [most] = [...usual.values()].sort((x, y) => y.days - x.days || (x.start ?? Infinity) - (y.start ?? Infinity));
    if (most && most.start !== null) out.set(staffId, clockOf(most.start));
  }
  return out;
}
