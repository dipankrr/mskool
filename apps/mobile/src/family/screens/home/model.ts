import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { missed, monthKeyOf, nextBadge, runs, seenDays } from "../../lib/attendance";
import type { MonthDay } from "../../lib/attendance";
import { clockOf } from "../../lib/days";
import { isNewResult, paperDone } from "../../lib/exams";
import { feesTop } from "../../lib/fees";
import type { FeeSummary } from "../../lib/fees";
import { addDays, aheadHead, aimOf, dayKind, givenOn, homePages, homeworkRecord, isOff, isoOf, lookAhead, needsFor, newsFrom, phaseOf, todayHead } from "../../lib/home";
import type { Ahead, AheadHead, ClassDay, DayKind, DayStatus, HomePage, Needs, Phase, Timetable, TodayHead } from "../../lib/home";
import type { HomeworkItem } from "../../lib/homework";
import type { Exam, Paper, Published, Result } from "../exams/types";

type Session = inferRouterOutputs<AppRouter>["portalAttendance"]["session"];

/** Everything Home draws from. The live screen reads it, the dev preview makes it up. */
export type HomeData = {
  now: Date;
  /** The session's homework, with the ticks kept on this phone. */
  items: readonly HomeworkItem[];
  /** The calendar and the marks up to the end of this month. */
  session: Session | undefined;
  /** Next month's calendar, once the next school day may be in it. */
  nextMonth: readonly MonthDay[];
  timetable: Timetable | undefined;
  exams: readonly Exam[];
  /** The date sheets of the exams on today or on the next school day, by exam. */
  papers: ReadonlyMap<string, readonly Paper[]>;
  results: readonly Result[];
  seen: ReadonlySet<string>;
  fees: FeeSummary | undefined;
  /** Fees are still on their way: their tile keeps its place. */
  feesPending?: boolean;
};

export type ExamDay = {
  id: string;
  name: string;
  /** That day's papers still to write. */
  papers: Paper[];
  /** All that is left of the exam. */
  left: Paper[];
  /** A test inside an ordinary school day: classes run around it. */
  single: boolean;
};

type Shared = {
  date: string;
  kind: DayKind;
  classes: ClassDay | null;
  exam: ExamDay | null;
  /** The head says this and nothing else until the result is opened. */
  result: Published | null;
};
export type TodayPage = Shared & {
  page: "today";
  head: TodayHead;
  phase: Phase;
  status: DayStatus | null;
  /** Before school: what today needs. Afterwards: what was given in class. */
  needs: Needs | null;
  given: HomeworkItem[];
};
export type AheadPage = Shared & { page: "ahead"; head: AheadHead; daysAway: number | null; needs: Needs };

export type AttendanceTile =
  /** Heads for the best run so far, then for the next badge past it. */
  | { kind: "run"; run: number; best: number; badge: number | null }
  | { kind: "month"; month: string; attended: number; working: number; best: number };

export type HomeModel = {
  today: string;
  /** Set until the first day of a new session. */
  startsOn: string | null;
  pages: HomePage[];
  opens: HomePage;
  todayPage: TodayPage;
  aheadPage: AheadPage;
  attendance: AttendanceTile | null;
  /** The last result, else the next exam. */
  result: Published | null;
  nextExam: Exam | null;
  fees: ReturnType<typeof feesTop> | null;
  feesPending: boolean;
  homework: { done: number; of: number } | null;
};

/** The exam that covers a day; one school never runs two for a class at once. */
export const examOn = (exams: readonly Exam[], date: string) =>
  exams.find((e) => (e.state === "upcoming" || e.state === "ongoing") && e.firstDate !== null && e.lastDate !== null && e.firstDate <= date && date <= e.lastDate) ?? null;

/** The next school day from what the phone knows; the calendar may still be loading. */
export const aheadFrom = (session: Session | undefined, nextMonth: readonly MonthDay[], today: string): Ahead => lookAhead([...(session?.days ?? []), ...nextMonth], today);

const latest = (results: readonly Result[]): Published | null =>
  results.reduce<Published | null>((best, r) => (r.state === "published" && (!best || String(r.publishedAt) > String(best.publishedAt)) ? r : best), null);

export function homeModel(data: HomeData): HomeModel {
  const { now, items, session, timetable } = data;
  const today = isoOf(now);
  const ahead = aheadFrom(session, data.nextMonth, today);
  const todayInfo = session?.days.find((d) => d.date === today);
  const startsOn = session && today < session.academicYear.startDate ? session.academicYear.startDate : null;
  const kindToday = dayKind(todayInfo, today);
  const schoolToday = !startsOn && todayInfo?.enrolled !== false && !isOff(kindToday);

  const last = latest(data.results);
  const fresh = last && isNewResult(last, data.seen, today) ? last : null;

  const examDay = (date: string): ExamDay | null => {
    const exam = examOn(data.exams, date);
    if (!exam) return null;
    const all = data.papers.get(exam.id) ?? [];
    const left = all.filter((p) => !paperDone(p, today, clockOf(now)));
    if (left.length === 0) return null;
    return { id: exam.id, name: exam.name, left, papers: left.filter((p) => p.examDate === date), single: new Set(all.map((p) => p.examDate)).size === 1 };
  };
  // During an exam the ordinary timetable does not run.
  const classesOn = (date: string, kind: DayKind, exam: ExamDay | null) =>
    isOff(kind) || (exam ? !exam.single : kind === "exam_day") ? null : (timetable?.days.find((d) => d.date === date) ?? null);

  // Today
  const status = todayInfo?.status ?? null;
  const examToday = schoolToday ? examDay(today) : null;
  const classesToday = schoolToday ? classesOn(today, kindToday, examToday) : null;
  const phase = phaseOf(classesToday ?? undefined, now);
  const headToday = todayHead({ status, phase, school: classesToday ?? undefined, paper: (examToday?.papers.length ?? 0) > 0 });
  const todayPage: TodayPage = {
    page: "today",
    date: today,
    kind: kindToday,
    classes: classesToday,
    exam: examToday,
    // An absence or a paper is the bigger news.
    result: ["absent", "leave", "exam"].includes(headToday.kind) ? null : fresh,
    head: headToday,
    phase,
    status,
    needs: phase === "before" && status !== "absent" && status !== "on_leave" ? needsFor(items, today, today, now) : null,
    given: givenOn(items, today),
  };

  // The days to come
  const aim = startsOn ? "holidays" : aimOf(ahead);
  const next = ahead.next;
  const date = startsOn ?? next?.date ?? addDays(today, 60);
  const examNext = aim === "day" ? examDay(date) : null;
  // Before school, what is due later today is still Today's. After that it is the next thing to do.
  const cutoff = schoolToday && phase === "before" ? now : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  const needs = needsFor(items, addDays(today, 1), date, cutoff);
  const headAhead = aheadHead({ aim, paper: (examNext?.papers.length ?? 0) > 0, needs });
  const aheadPage: AheadPage = {
    page: "ahead",
    date,
    kind: next?.kind ?? "holiday",
    daysAway: next?.daysAway ?? null,
    classes: startsOn ? classesOn(date, "school", null) : aim === "day" ? classesOn(date, next?.kind ?? "holiday", examNext) : null,
    exam: examNext,
    result: headAhead.kind === "exam" ? null : fresh,
    head: headAhead,
    needs,
  };

  const { pages, opens } = homePages({ schoolToday, phase, status });
  const record = homeworkRecord(items, today);
  return {
    today,
    startsOn,
    pages,
    opens,
    todayPage,
    aheadPage,
    attendance: attendanceTile(session, today),
    result: last,
    nextExam: data.exams.filter((e) => e.state === "upcoming" && e.firstDate !== null).sort((a, b) => a.firstDate!.localeCompare(b.firstDate!))[0] ?? null,
    fees: data.fees ? feesTop(data.fees, today) : null,
    feesPending: !data.fees && data.feesPending === true,
    homework: record.of > 0 ? record : null,
  };
}

function attendanceTile(session: Session | undefined, today: string): AttendanceTile | null {
  if (!session) return null;
  const days = seenDays(session.days, today);
  const { current, best } = runs(days);
  // A run cut short by today's absence, or only just begun, is not worth showing off.
  if (current >= 2 && !missed(days.at(-1)?.look ?? "none")) return { kind: "run", run: current, best, badge: current < best ? null : nextBadge(best) };
  const month = session.months.find((m) => m.month === monthKeyOf(today))?.counts;
  return month && month.workingDays > 0 ? { kind: "month", month: today, attended: month.daysAttended, working: month.workingDays, best } : null;
}

/** Results and replies not opened yet that the open page does not already show. */
export function newsFor(items: readonly HomeworkItem[], page: TodayPage | AheadPage): HomeworkItem[] {
  const shown = page.page === "today" ? [...page.given, ...(page.needs ? page.needs.work : [])] : page.needs.work;
  return newsFrom(items, new Set(shown.map((i) => i.studentAssignmentId)));
}
