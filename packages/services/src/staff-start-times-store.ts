import type { StaffDueChange } from "@repo/contracts";
import { weekdayOf as mondayFirst, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { academicYears, sections, timetableLessons as L, timetables as T } from "@repo/db/schema";
import { and, desc, eq, gte, inArray, lte, or } from "drizzle-orm";

import { datesBetween, dayShift, weekdayOf } from "./calendar-tools";
import { inBranch, type Branch, type Reader } from "./payroll-store";
import { attendanceSettings, openBook, type Book } from "./staff-attendance-store";
import { ruleFor, type Calendar } from "./staff-attendance-maths";
import { dueOn, dutiesOn, followsTimetable, type Due, type Duties, type StartRules } from "./staff-start-times";
import { lessonRows, toLesson } from "./timetable-store";

/** The facts behind `staff-start-times.ts`, and the questions screens ask of it (ADR-137). */

const short = (clock: string) => clock.slice(0, 5);

export const startRulesOf = (s: Book["settings"]): StartRules => ({
  teachersFromTimetable: s.teachersFromTimetable,
  startsAt: { teaching: short(s.teachingStartsAt), office: short(s.officeStartsAt) },
  dayStarts: { teaching: s.teachingDayStarts, office: s.officeDayStarts },
});

/** A timetable that isn't published yet, to see what it would change. */
type Coming = { academicYearId: string; effectiveFrom: string; setup: TimetableSetup; lessons: readonly TimetableLesson[] };

/**
 * When each teacher's shift starts, for any date in the range, from whichever
 * published timetable runs that day. `staffId` reads one person's periods only.
 */
export async function dutiesBetween(ex: Reader, b: Branch, from: string, to: string, opts: { staffId?: string; coming?: Coming } = {}): Promise<{ any: boolean; on: (date: string) => Duties }> {
  const { staffId, coming } = opts;
  const [years, published] = await Promise.all([
    ex
      .select({ id: academicYears.id, startDate: academicYears.startDate, endDate: academicYears.endDate })
      .from(academicYears)
      .where(and(inBranch(academicYears, b), lte(academicYears.startDate, to), gte(academicYears.endDate, from))),
    ex
      .select({ id: T.id, academicYearId: T.academicYearId, effectiveFrom: T.effectiveFrom, setup: T.setup })
      .from(T)
      .where(and(inBranch(T, b), eq(T.status, "published"), lte(T.effectiveFrom, to)))
      .orderBy(desc(T.effectiveFrom), desc(T.publishedAt)),
  ]);
  type Version = { id: string | null; academicYearId: string; effectiveFrom: string; setup: TimetableSetup };
  // Newest first, and what is about to be published beats an older one of the same date.
  const versions: Version[] = published.map((v) => ({ ...v, effectiveFrom: v.effectiveFrom! }));
  if (coming) {
    const at = versions.findIndex((v) => v.effectiveFrom <= coming.effectiveFrom);
    versions.splice(at < 0 ? versions.length : at, 0, { id: null, ...coming });
  }
  const runningOn = (date: string) =>
    years
      .filter((y) => y.startDate <= date && date <= y.endDate)
      .flatMap((y) => versions.find((v) => v.academicYearId === y.id && v.effectiveFrom <= date) ?? []);
  const used = new Set(datesBetween(from, to).flatMap(runningOn));
  const saved = [...used].flatMap((v) => v.id ?? []);
  const yearIds = [...new Set([...used].map((v) => v.academicYearId))];
  const [rows, active] = await Promise.all([
    lessonRows(ex, b, saved, staffId ? or(eq(L.staffId, staffId), eq(L.staff2Id, staffId)) : undefined),
    yearIds.length
      ? ex
          .select({ id: sections.id, academicYearId: sections.academicYearId })
          .from(sections)
          .where(and(inBranch(sections, b), inArray(sections.academicYearId, yearIds), eq(sections.status, "active")))
      : [],
  ]);
  const lessons = new Map<string | null, readonly TimetableLesson[]>([[null, coming?.lessons ?? []]]);
  for (const id of saved) lessons.set(id, rows.filter((r) => r.timetableId === id).map(toLesson));
  const made = new Map<string, Duties>();
  return {
    any: used.size > 0,
    on(date) {
      let duties = made.get(date);
      if (!duties) {
        const all = new Map<string, string>();
        for (const v of runningOn(date)) {
          const sectionIds = active.filter((s) => s.academicYearId === v.academicYearId).map((s) => s.id);
          for (const [id, at] of dutiesOn(v.setup, lessons.get(v.id) ?? [], sectionIds, date)) if (!all.has(id) || at < all.get(id)!) all.set(id, at);
        }
        made.set(date, (duties = all));
      }
      return duties;
    },
  };
}

const NOBODY: Duties = new Map();

/** When one person is due on a date, and what says so. */
export async function dueFor(ex: Reader, b: Branch, book: Book, staffId: string, date: string): Promise<Due> {
  const rules = startRulesOf(book.settings);
  const person = book.of(staffId)!.person;
  return dueOn(rules, person, date, followsTimetable(rules, person, date) ? (await dutiesBetween(ex, b, date, date, { staffId })).on(date) : NOBODY);
}

/** A plain week: no holidays and no changed days, which move with the date. */
const plain = (cal: Calendar): Calendar => ({ ...cal, holidays: new Map(), changes: new Map() });

/** Everyone's next seven days as a week, 0 = Sunday. Null = a day off. */
export async function dueWeeks(ex: Reader, b: Branch, book: Book, today: string): Promise<{ hasTimetable: boolean; of: (staffId: string) => (Due | null)[] }> {
  const rules = startRulesOf(book.settings);
  const dates = datesBetween(today, dayShift(today, 6)).sort((x, y) => weekdayOf(x) - weekdayOf(y));
  const duties = await dutiesBetween(ex, b, today, dayShift(today, 6));
  const cal = plain(book.cal);
  return {
    hasTimetable: duties.any,
    of: (staffId) => {
      const { person } = book.of(staffId)!;
      return dates.map((date) => (ruleFor(cal, person, date).off ? null : dueOn(rules, person, date, duties.on(date))));
    },
  };
}

/**
 * Who would be due at another time once a timetable is published, by weekday.
 * Empty when staff don't check in on their phones: then no time is used.
 */
export async function dueChanges(ex: Reader, b: Branch, coming: Coming): Promise<StaffDueChange[]> {
  const settings = await attendanceSettings(ex, b);
  if (!settings || settings.checkInWay === "off" || !settings.teachersFromTimetable) return [];
  const rules = startRulesOf(settings);
  const [from, to] = [coming.effectiveFrom, dayShift(coming.effectiveFrom, 6)];
  const [book, before, after] = [await openBook(ex, b, "", { from, to }), await dutiesBetween(ex, b, from, to), await dutiesBetween(ex, b, from, to, { coming })];
  const cal = plain(book.cal);
  const dates = datesBetween(from, to).sort((x, y) => mondayFirst(x) - mondayFirst(y));
  return book.people.flatMap((p) => {
    if (p.leftOn && p.leftOn < from) return [];
    const days = dates.flatMap((date) => {
      if (ruleFor(cal, p, date).off) return [];
      const [was, now] = [dueOn(rules, p, date, before.on(date)).at, dueOn(rules, p, date, after.on(date)).at];
      return was === now ? [] : [{ weekday: mondayFirst(date), before: was, after: now }];
    });
    return days.length ? [{ staffId: p.staffId, name: p.name, days }] : [];
  });
}
