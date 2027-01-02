import type { TimetableDay, TimetableLesson, TimetableSetup } from "@repo/contracts/timetable";
import { describe, expect, it } from "vitest";

import type { Person } from "./staff-attendance-maths";
import { dueOn, dutiesOn, groupStart, tidyStarts, type StartRules } from "./staff-start-times";

// 2027-01-04 is a Monday.
const [MON, TUE, SAT, SUN] = ["2027-01-04", "2027-01-05", "2027-01-09", "2027-01-10"];
const day = (start: number): TimetableDay => ({ start, rows: [{ k: "P", min: 40 }, { k: "P", min: 40 }] });
const week = (start: number, saturday: TimetableDay | null) => [...Array.from({ length: 5 }, () => day(start)), saturday, null];
const setup: TimetableSetup = {
  timings: [
    { id: "morning", name: "Morning", days: week(390, day(420)) },
    { id: "day", name: "Day", days: week(630, null) },
  ],
  sectionTimings: { m1: "morning", d1: "day", d2: "day" },
  exceptions: [{ sectionId: "d2", weekday: 1, day: day(660) }],
  groups: [],
};
const lesson = (ownerId: string, weekday: number, staffId: string, period = 0, staff2Id: string | null = null): TimetableLesson => ({ ownerId, weekday, period, subjectId: "s", label: null, staffId, staff2Id, jointId: null });
const lessons = [
  lesson("m1", 0, "both"),
  lesson("d1", 0, "both"),
  lesson("d1", 0, "day", 1),
  lesson("d1", 2, "day"),
  lesson("m1", 1, "mixed"),
  lesson("d1", 3, "mixed"),
  lesson("d1", 4, "mixed"),
  lesson("d2", 1, "late", 0, "second"),
  lesson("m1", 3, "morning"),
];
const on = (date: string) => dutiesOn(setup, lessons, ["m1", "d1", "d2"], date);

describe("when a teacher's shift starts", () => {
  it("is the shift's start, not their own first period", () => expect(on(MON).get("day")).toBe("10:30"));
  it("is the morning when they teach in both", () => expect(on(MON).get("both")).toBe("06:30"));
  it("changes with the weekday", () => {
    expect(on(TUE).get("mixed")).toBe("06:30");
    expect(on("2027-01-07").get("mixed")).toBe("10:30");
  });
  it("follows a class whose own day starts later, for the second teacher too", () => {
    expect(on(TUE).get("late")).toBe("11:00");
    expect(on(TUE).get("second")).toBe("11:00");
  });
  it("with no periods that day, goes by the shift they are in most, at that day's time", () => {
    expect(on(MON).get("mixed")).toBe("10:30");
    expect(on(SAT).get("morning")).toBe("07:00");
  });
  it("says nothing when that shift is closed, or they teach nothing", () => {
    expect(on(SAT).has("day")).toBe(false);
    expect(on(SUN).size).toBe(0);
    expect(on(MON).has("nobody")).toBe(false);
  });
  it("leaves out a section that is no longer there", () => expect(dutiesOn(setup, lessons, ["d1"], MON).get("both")).toBe("10:30"));
});

const rules: StartRules = { teachersFromTimetable: true, startsAt: { teaching: "09:00", office: "08:30" }, dayStarts: { teaching: [null, null, null, null, null, null, "07:30"], office: null } };
const person = (over: Partial<Person> = {}): Person => ({ staffId: "day", joinedOn: null, leftOn: null, teaches: true, profiles: [], marks: new Map(), leaves: [], balances: [], ...over });
const own = (starts: (string | null)[], from = "2027-01-01") => [{ from, group: null, weekdays: null, starts }];

describe("when someone is due", () => {
  it("teachers from the timetable, office staff from their group", () => {
    expect(dueOn(rules, person(), MON, on(MON))).toEqual({ at: "10:30", from: "timetable" });
    expect(dueOn(rules, person({ teaches: false }), MON, on(MON))).toEqual({ at: "08:30", from: "group" });
  });
  it("the group's time when the timetable can't say, with that weekday's own time", () => {
    expect(dueOn(rules, person(), SAT, on(SAT))).toEqual({ at: "07:30", from: "group" });
    expect(dueOn(rules, person({ staffId: "nobody" }), MON, on(MON))).toEqual({ at: "09:00", from: "group" });
    expect(groupStart(rules, "office", SAT)).toBe("08:30");
  });
  it("the group's time when the school turned the timetable off", () =>
    expect(dueOn({ ...rules, teachersFromTimetable: false }, person(), MON, on(MON))).toEqual({ at: "09:00", from: "group" }));
  it("their own time first, only on the days that have one, and only from its date", () => {
    const p = person({ profiles: own([null, "11:00", null, null, null, null, null], TUE) });
    expect(dueOn(rules, p, MON, on(MON)).from).toBe("timetable");
    expect(dueOn(rules, p, "2027-01-11", on("2027-01-11"))).toEqual({ at: "11:00", from: "own" });
    expect(dueOn(rules, p, "2027-01-13", on("2027-01-13"))).toEqual({ at: "10:30", from: "timetable" });
  });
  it("a week that says nothing is no week", () => {
    expect(tidyStarts(Array(7).fill(null))).toBeNull();
    expect(tidyStarts(null)).toBeNull();
  });
});
