import {
  addDays,
  aheadHead,
  aimOf,
  clockAt,
  dayKind,
  givenOn,
  homePages,
  homeworkOf,
  homeworkRecord,
  lessonTag,
  lookAhead,
  needsFor,
  newsFrom,
  phaseOf,
  todayHead,
} from "./home";
import type { MonthDay } from "./attendance";
import type { Lesson } from "./home";
import type { HomeworkItem } from "./homework";

const NOW = new Date(2026, 10, 16, 18, 40); // Mon 16 Nov 2026, 6:40 pm
const TODAY = "2026-11-16";
const TOMORROW = "2026-11-17";

type Over = { [K in keyof HomeworkItem]?: HomeworkItem[K] | Date } & { id: string };

function item({ id, ...rest }: Over): HomeworkItem {
  return {
    studentAssignmentId: id,
    kind: "homework",
    comesBack: "sent",
    title: id,
    subjectName: "Maths",
    givenAt: new Date(2026, 10, 14),
    dueAt: new Date(2026, 10, 17, 8, 0),
    word: "to_do",
    isNew: false,
    newReplies: 0,
    ...rest,
  } as unknown as HomeworkItem;
}

const at = (day: number, hour = 8) => new Date(2026, 10, day, hour);
const ids = (items: readonly HomeworkItem[]) => items.map((i) => i.studentAssignmentId);
const lesson = (name: string): Lesson => ({ kind: "lesson", name, isSubject: true, starts: 470, ends: 510, teachers: [] });

function day(date: string, over: Partial<MonthDay> = {}): MonthDay {
  return { date, dayType: "working", label: null, enrolled: true, status: null, ...over };
}

describe("days", () => {
  it("adds days across a month end", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("takes a day the school has not filled in as school, except Sunday", () => {
    expect(dayKind(undefined, TOMORROW)).toBe("school");
    expect(dayKind(undefined, "2026-11-22")).toBe("weekend");
    expect(dayKind({ dayType: "working" }, "2026-11-22")).toBe("school");
  });

  it("finds the next school day past a holiday and a Sunday", () => {
    const ahead = lookAhead([day("2026-11-22", { dayType: "weekend" }), day("2026-11-23", { dayType: "holiday", label: "Founder's Day" })], "2026-11-21");
    expect(ahead.tomorrow).toEqual({ date: "2026-11-22", kind: "weekend", label: null });
    expect(ahead.next).toEqual({ date: "2026-11-24", kind: "school", daysAway: 3 });
    expect(aimOf(ahead)).toBe("day");
  });

  it("calls a longer break holidays", () => {
    const off = (n: number) => Array.from({ length: n }, (_, i) => day(addDays(TODAY, i + 1), { dayType: "holiday" }));
    expect(aimOf(lookAhead(off(4), TODAY))).toBe("holidays");
    expect(aimOf(lookAhead(off(12), TODAY))).toBe("holidays");
  });
});

describe("which page opens", () => {
  const school = { starts: 470, ends: 810 };
  const clock = (h: number, m = 0) => new Date(2026, 10, 16, h, m);

  it("reads the time against the day's bells, or usual hours without a timetable", () => {
    expect(phaseOf(school, clock(7, 49))).toBe("before");
    expect(phaseOf(school, clock(7, 50))).toBe("during");
    expect(phaseOf(school, clock(13, 30))).toBe("after");
    expect(phaseOf(undefined, clock(13, 30))).toBe("during");
    expect(clockAt(470)).toBe("07:50");
  });

  it("is today until school ends, then the next day", () => {
    const opens = (phase: "before" | "during" | "after", status: MonthDay["status"] = null) => homePages({ schoolToday: true, phase, status }).opens;
    expect([opens("before"), opens("during"), opens("after")]).toEqual(["today", "today", "ahead"]);
    expect(opens("after", "present")).toBe("ahead");
    expect(opens("after", "absent")).toBe("today");
  });

  it("has only the next school day on a day off", () => {
    expect(homePages({ schoolToday: false, phase: "during", status: null })).toEqual({ pages: ["ahead"], opens: "ahead" });
  });
});

describe("what the top says", () => {
  const today = (over: Partial<Parameters<typeof todayHead>[0]>) => todayHead({ status: null, phase: "during", school: { starts: 470 }, paper: false, ...over });

  it("puts an absence before everything, even an exam", () => {
    expect(today({ status: "absent", paper: true }).kind).toBe("absent");
    expect(today({ status: "on_leave" }).kind).toBe("leave");
    expect(today({ paper: true }).kind).toBe("exam");
  });

  it("follows the day", () => {
    expect(today({ phase: "before" })).toEqual({ kind: "starts", at: 470 });
    expect(today({})).toEqual({ kind: "inSchool", status: "not_marked" });
    expect(today({ status: "late" })).toEqual({ kind: "inSchool", status: "late" });
    expect(today({ phase: "after", status: "present" })).toEqual({ kind: "came", status: "present" });
    expect(today({ phase: "after" }).kind).toBe("over");
  });

  it("never claims a time it does not know", () => {
    expect(today({ school: undefined, phase: "before" }).kind).toBe("plain");
    expect(today({ school: undefined, status: "present" })).toEqual({ kind: "came", status: "present" });
  });

  it("says what is left for the next day", () => {
    const ahead = (left: number, total: number, over = {}) => aheadHead({ aim: "day", paper: false, needs: { left, total }, ...over });
    expect(ahead(3, 4)).toEqual({ kind: "todo", count: 3 });
    expect(ahead(0, 4).kind).toBe("ready");
    expect(ahead(0, 0).kind).toBe("free");
    expect(ahead(3, 4, { paper: true }).kind).toBe("exam");
    expect(ahead(3, 4, { aim: "holidays" }).kind).toBe("holidays");
  });
});

describe("what a day needs", () => {
  it("takes the days up to the next school day, and late or returned work", () => {
    const needs = needsFor(
      [
        item({ id: "tomorrow" }),
        item({ id: "later", dueAt: at(20) }),
        item({ id: "late", dueAt: at(12) }),
        item({ id: "back", dueAt: at(13), word: "redo" }),
        item({ id: "history", dueAt: at(12), word: "sent" }),
        item({ id: "missed", dueAt: at(12), word: "missed" }),
        item({ id: "sent", word: "sent" }),
      ],
      TOMORROW,
      TOMORROW,
      NOW,
    );
    expect(ids(needs.work)).toEqual(["back", "late", "tomorrow", "sent"]);
    expect(needs).toMatchObject({ total: 4, left: 3 });
  });

  it("does not count this morning's work as tomorrow's before it is due", () => {
    const morning = new Date(2026, 10, 16, 7, 0);
    const items = [item({ id: "due today", dueAt: at(16, 9) })];
    expect(needsFor(items, TOMORROW, TOMORROW, morning).total).toBe(0);
    expect(needsFor(items, TODAY, TODAY, morning).total).toBe(1);
  });

  it("keeps things to bring apart, done once ticked", () => {
    const needs = needsFor([item({ id: "chart", comesBack: "brought", ready: true }), item({ id: "atlas", comesBack: "brought" })], TOMORROW, TOMORROW, NOW);
    expect(ids(needs.bring)).toEqual(["chart", "atlas"]);
    expect(needs).toMatchObject({ work: [], total: 2, left: 1 });
  });
});

describe("a lesson's homework", () => {
  const quiz = item({ id: "quiz", kind: "quiz" });
  const map = item({ id: "map", subjectName: "History", givenAt: at(16, 11), dueAt: at(21) });

  it("is what is due that day, or was given today", () => {
    expect(ids(homeworkOf([quiz, map], lesson("maths "), TOMORROW, TODAY))).toEqual(["quiz"]);
    expect(ids(homeworkOf([quiz, map], lesson("History"), TODAY, TODAY))).toEqual(["map"]);
    expect(homeworkOf([quiz, map], lesson("History"), TOMORROW, TODAY)).toEqual([]);
    expect(ids(givenOn([quiz, map], TODAY))).toEqual(["map"]);
  });

  it("tags a class test first, then a quiz still to do", () => {
    expect(lessonTag([quiz], ["Maths"], lesson("Maths"), TOMORROW)).toBe("test");
    expect(lessonTag([quiz], [], lesson("Maths"), TOMORROW)).toBe("quiz");
    expect(lessonTag([item({ id: "q", kind: "quiz", word: "checked" })], [], lesson("Maths"), TOMORROW)).toBeNull();
  });
});

describe("news and the record", () => {
  it("skips homework already on the page", () => {
    const items = [item({ id: "old", isNew: true, dueAt: at(10) }), item({ id: "new", newReplies: 1, dueAt: at(12) }), item({ id: "shown", isNew: true }), item({ id: "quiet" })];
    expect(ids(newsFrom(items, new Set(["shown"])))).toEqual(["new", "old"]);
  });

  it("counts homework that is over", () => {
    const items = [item({ id: "a", dueAt: at(10), word: "checked" }), item({ id: "b", dueAt: at(11), word: "missed" }), item({ id: "c", dueAt: at(12), word: "over" }), item({ id: "d" })];
    expect(homeworkRecord(items, TODAY)).toEqual({ done: 1, of: 2 });
  });
});
