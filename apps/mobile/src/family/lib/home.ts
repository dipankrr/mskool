import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import type { MonthDay } from "./attendance";
import { addDays, isoOf } from "./days";
import { dueDay, isOpen } from "./homework";
import type { HomeworkItem } from "./homework";

/**
 * The rules behind family Home: which day it is about, the one thing the top
 * says, and what that day needs. Pure, so they are tested without a screen.
 */

// ---------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------

export { addDays, isoOf };

function isSunday(iso: string): boolean {
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))).getDay() === 0;
}

export type DayKind = "school" | "half_day" | "exam_day" | "holiday" | "weekend";

/**
 * What kind of day a date is. The school's calendar decides; a day it has
 * not filled in yet is taken as a school day, except a Sunday.
 */
export function dayKind(info: Pick<MonthDay, "dayType"> | undefined, iso: string): DayKind {
  switch (info?.dayType) {
    case "working":
      return "school";
    case "half_day":
      return "half_day";
    case "exam_day":
      return "exam_day";
    case "holiday":
      return "holiday";
    case "weekend":
      return "weekend";
    default:
      return isSunday(iso) ? "weekend" : "school";
  }
}

export function isOff(kind: DayKind): boolean {
  return kind === "holiday" || kind === "weekend";
}

export type Ahead = {
  /** Tomorrow, whatever it is. */
  tomorrow: { date: string; kind: DayKind; label: string | null };
  /** The next day with school, within the next ten days; null in a long break. */
  next: { date: string; kind: DayKind; daysAway: number } | null;
};

/** Tomorrow and the next school day, from the calendar days the phone has. */
export function lookAhead(days: readonly MonthDay[], today: string): Ahead {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const tomorrowDate = addDays(today, 1);
  const tomorrowInfo = byDate.get(tomorrowDate);
  const tomorrowKind = dayKind(tomorrowInfo, tomorrowDate);
  let next: Ahead["next"] = null;
  for (let i = 1; i <= 10; i += 1) {
    const date = addDays(today, i);
    const kind = dayKind(byDate.get(date), date);
    if (!isOff(kind)) {
      next = { date, kind, daysAway: i };
      break;
    }
  }
  return {
    tomorrow: { date: tomorrowDate, kind: tomorrowKind, label: isOff(tomorrowKind) ? (tomorrowInfo?.label ?? null) : null },
    next,
  };
}

/** A break this long is a holiday, not a weekend: Home stops getting ready for the next day. */
const LONG_BREAK = 4;

export type Aim = "holidays" | "day";

/** What the page about the days to come is for. */
export function aimOf(ahead: Ahead): Aim {
  return ahead.next && ahead.next.daysAway < LONG_BREAK ? "day" : "holidays";
}

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------

export type Timetable = inferRouterOutputs<AppRouter>["portalTimetable"]["days"];
export type ClassDay = Timetable["days"][number];
export type ClassRow = ClassDay["rows"][number];
export type Lesson = Extract<ClassRow, { kind: "lesson" }>;

export const minutesNow = (now: Date) => now.getHours() * 60 + now.getMinutes();
/** 470 → "07:50", as the formatters take it. */
export const clockAt = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Used only to choose what to open with when the school has no timetable; never shown. */
const USUAL = { starts: 8 * 60, ends: 14 * 60 };

export type Phase = "before" | "during" | "after";

export function phaseOf(day: Pick<ClassDay, "starts" | "ends"> | undefined, now: Date): Phase {
  const { starts, ends } = day ?? USUAL;
  const at = minutesNow(now);
  return at < starts ? "before" : at < ends ? "during" : "after";
}

// ---------------------------------------------------------------------------
// Which page
// ---------------------------------------------------------------------------

export type HomePage = "today" | "ahead";
export type DayStatus = NonNullable<MonthDay["status"]>;

/**
 * The pages there are, and the one Home opens with. A day off has nothing to
 * say about today, so it goes straight to the next school day. A child who is
 * away today opens on today: that is the news.
 */
export function homePages(input: { schoolToday: boolean; phase: Phase; status: DayStatus | null }): { pages: HomePage[]; opens: HomePage } {
  if (!input.schoolToday) return { pages: ["ahead"], opens: "ahead" };
  const away = input.status === "absent" || input.status === "on_leave";
  return { pages: ["today", "ahead"], opens: away || input.phase !== "after" ? "today" : "ahead" };
}

// ---------------------------------------------------------------------------
// The one thing the top says
// ---------------------------------------------------------------------------

export type TodayHead =
  | { kind: "absent" }
  | { kind: "leave" }
  | { kind: "exam" }
  | { kind: "starts"; at: number }
  | { kind: "inSchool"; status: DayStatus }
  | { kind: "came"; status: "present" | "late" | "half_day" }
  /** School is over and nobody marked attendance. */
  | { kind: "over" }
  /** No timetable and no mark: only the day's name is known. */
  | { kind: "plain" };

export function todayHead(input: { status: DayStatus | null; phase: Phase; school: Pick<ClassDay, "starts"> | undefined; paper: boolean }): TodayHead {
  const status = input.status ?? "not_marked";
  if (status === "absent") return { kind: "absent" };
  if (status === "on_leave") return { kind: "leave" };
  if (input.paper) return { kind: "exam" };
  if (input.school && input.phase === "before" && status === "not_marked") return { kind: "starts", at: input.school.starts };
  if (input.school && input.phase === "during") return { kind: "inSchool", status };
  if (status !== "not_marked") return { kind: "came", status };
  return { kind: input.school ? "over" : "plain" };
}

export type AheadHead = { kind: "holidays" } | { kind: "exam" } | { kind: "todo"; count: number } | { kind: "ready" } | { kind: "free" };

export function aheadHead(input: { aim: Aim; paper: boolean; needs: Pick<Needs, "left" | "total"> }): AheadHead {
  if (input.aim === "holidays") return { kind: "holidays" };
  if (input.paper) return { kind: "exam" };
  if (input.needs.left > 0) return { kind: "todo", count: input.needs.left };
  return { kind: input.needs.total > 0 ? "ready" : "free" };
}

// ---------------------------------------------------------------------------
// What a day needs
// ---------------------------------------------------------------------------

/** Homework as Home counts it: finished, or ticked on this phone when nothing goes to the teacher. */
export const isDone = (item: HomeworkItem) => item.ready === true || !isOpen(item);

export type Needs = {
  work: HomeworkItem[];
  /** Work that is carried to class and handed over there. */
  bring: HomeworkItem[];
  total: number;
  left: number;
};

const byDue = (a: HomeworkItem, b: HomeworkItem) => Number(b.word === "redo") - Number(a.word === "redo") || new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();

/**
 * What is due from one day to another, both included: a Saturday evening asks
 * for Sunday to Monday. Work still open that was due by `cutoff` (late, or
 * sent back) is needed too; what was finished for an earlier day is history.
 */
export function needsFor(items: readonly HomeworkItem[], from: string, until: string, cutoff: Date): Needs {
  const all = items
    .filter((item) => item.word !== "missed" && item.word !== "over")
    .filter((item) => {
      const day = dueDay(item);
      return (from <= day && day <= until) || (!isDone(item) && new Date(item.dueAt).getTime() <= cutoff.getTime());
    })
    .sort(byDue);
  const bring = all.filter((item) => item.comesBack === "brought");
  return { work: all.filter((item) => item.comesBack !== "brought"), bring, total: all.length, left: all.filter((item) => !isDone(item)).length };
}

/** Homework given on a day, oldest first. */
export function givenOn(items: readonly HomeworkItem[], iso: string): HomeworkItem[] {
  return items
    .filter((item) => isoOf(new Date(item.givenAt)) === iso)
    .sort((a, b) => new Date(a.givenAt).getTime() - new Date(b.givenAt).getTime());
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A lesson's own homework: due that day, or given in it when the day is today. */
export function homeworkOf(items: readonly HomeworkItem[], lesson: Lesson, iso: string, today: string): HomeworkItem[] {
  return items.filter((item) => sameName(item.subjectName, lesson.name) && (dueDay(item) === iso || (iso === today && isoOf(new Date(item.givenAt)) === today)));
}

/** The word a lesson carries that day: a class test, or a quiz still to do for it. */
export function lessonTag(items: readonly HomeworkItem[], tests: readonly string[], lesson: Lesson, iso: string): "test" | "quiz" | null {
  if (tests.some((name) => sameName(name, lesson.name))) return "test";
  return items.some((item) => item.kind === "quiz" && !isDone(item) && dueDay(item) === iso && sameName(item.subjectName, lesson.name)) ? "quiz" : null;
}

/** Results and messages not opened yet, newest due first; homework already on the page is not said twice. */
export function newsFrom(items: readonly HomeworkItem[], shown: ReadonlySet<string>): HomeworkItem[] {
  return items
    .filter((item) => (item.isNew || item.newReplies > 0) && !shown.has(item.studentAssignmentId))
    .sort((a, b) => new Date(b.dueAt).getTime() - new Date(a.dueAt).getTime());
}

/** Homework of the session that is over, and how much of it was done. */
export function homeworkRecord(items: readonly HomeworkItem[], today: string): { done: number; of: number } {
  const over = items.filter((item) => dueDay(item) < today && item.word !== "over");
  return { done: over.filter((item) => isDone(item) && item.word !== "missed").length, of: over.length };
}
