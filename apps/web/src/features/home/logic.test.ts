import { describe, expect, it } from "vitest";

import { axis, bellAt, calendarEvents, commonBells, doingAt, mainDueDates, monthGrid, nextSchoolDay, runningTotal, shiftMonth, stateOf, uncovered, type Lesson, type SectionDay } from "./logic";

const LABEL = { holiday: "Holiday", half: "Half day", exam: "Exam day" };
const day = (date: string, dayType: string, reason: string | null = null) => ({ date, dayType, reason });
const teacher = (name: string, away = false) => ({ staffId: name, name, away, isMe: false, coverFor: null });
const lesson = (period: number, a: number, teachers = [teacher("Rita")], what: string | null = "Maths"): Lesson => ({ period, a, b: a + 40, what, teachers });
const section = (id: string, lessons: Lesson[], breaks: SectionDay["breaks"] = []): SectionDay => ({ sectionId: id, className: "6", sectionName: id, lessons, breaks });

describe("dates", () => {
  it("steps months across a year", () => {
    expect([shiftMonth("2026-12", 1), shiftMonth("2027-01", -1), shiftMonth("2026-12", 0)]).toEqual(["2027-01", "2026-12", "2026-12"]);
  });
  it("draws whole Monday-first weeks", () => {
    const g = monthGrid("2026-12");
    expect([g[0], g.length, g.at(-1)]).toEqual(["2026-11-30", 35, "2027-01-03"]);
  });
});

describe("calendar", () => {
  it("joins a break across its weekend and keeps different reasons apart", () => {
    const e = calendarEvents(
      [day("2026-12-25", "holiday", "Winter break"), day("2026-12-26", "holiday", "Winter break"), day("2026-12-27", "weekend"), day("2026-12-28", "holiday", "Winter break"), day("2026-12-29", "holiday", "Founder's day")],
      LABEL,
      true,
    );
    expect(e.map((x) => [x.from, x.to, x.title])).toEqual([["2026-12-25", "2026-12-28", "Winter break"], ["2026-12-29", "2026-12-29", "Founder's day"]]);
  });
  it("a school day in between splits it; a plain working day is no event", () => {
    const e = calendarEvents([day("2026-12-01", "holiday"), day("2026-12-02", "working"), day("2026-12-03", "holiday"), day("2026-12-04", "working", "Sports day")], LABEL, true);
    expect(e.map((x) => [x.from, x.kind, x.title])).toEqual([["2026-12-01", "holiday", "Holiday"], ["2026-12-03", "holiday", "Holiday"], ["2026-12-04", "event", "Sports day"]]);
  });
  it("finds the next school day", () => {
    const days = [day("2026-12-25", "holiday"), day("2026-12-27", "weekend"), day("2026-12-26", "holiday"), day("2026-12-28", "half_day")];
    expect(nextSchoolDay(days, "2026-12-25")).toBe("2026-12-28");
    expect(nextSchoolDay(days, "2026-12-28")).toBeNull();
  });
  it("drops due dates only a few students have", () => {
    expect(mainDueDates([{ students: 400 }, { students: 2 }, { students: 100 }]).map((d) => d.students)).toEqual([400, 100]);
    expect(mainDueDates([])).toEqual([]);
  });
});

describe("fees", () => {
  it("adds up day by day and carries quiet days", () => {
    expect(runningTotal([{ date: "2026-12-02", amount: "100.50" }, { date: "2026-12-04", amount: "-20.50" }, { date: "2026-11-02", amount: "9" }], "2026-12", 5)).toEqual([0, 100.5, 100.5, 80, 80]);
    expect(runningTotal([], "2026-11", 31)).toHaveLength(30);
  });
  it("axis covers the data in a few round steps", () => {
    for (const max of [1, 7, 99, 4300, 510000, 12345678]) {
      const a = axis(max);
      expect(a.top).toBeGreaterThanOrEqual(max);
      expect(a.ticks.at(-1)).toBeCloseTo(a.top);
      expect(a.ticks.length).toBeLessThanOrEqual(5);
    }
    expect(axis(0).ticks).toEqual([0]);
  });
});

describe("timetable", () => {
  const a = section("A", [lesson(0, 480), lesson(1, 540, [teacher("Sen", true)])], [{ name: "Break", a: 520, b: 540 }]);
  const b = section("B", [lesson(0, 480), lesson(1, 540)], [{ name: "Break", a: 520, b: 540 }]);
  const c = section("C", [lesson(0, 600)]);

  it("takes the bells most sections follow", () => {
    const { bells, mixed } = commonBells([c, a, b]);
    expect(bells.map((x) => [x.a, x.period])).toEqual([[480, 0], [520, null], [540, 1]]);
    expect(mixed).toBe(true);
    expect(commonBells([]).bells).toEqual([]);
  });
  it("knows which bell a time is in", () => {
    const { bells } = commonBells([a]);
    expect([400, 480, 519, 520, 579, 580].map((m) => bellAt(bells, m))).toEqual([0, 0, 0, 1, 2, -1]);
    expect(bellAt([], 500)).toBe(-1);
  });
  it("says what a section is doing", () => {
    expect(doingAt(a, 500)).toMatchObject({ lesson: { period: 0 } });
    expect(doingAt(a, 530)).toEqual({ breakName: "Break" });
    expect(doingAt(c, 500)).toBeNull();
  });
  it("counts a period as uncovered only when nobody is left to teach it", () => {
    expect(stateOf(lesson(0, 0, [teacher("x", true), teacher("y")]))).toBe("ok");
    expect(stateOf(lesson(0, 0, []))).toBe("no_teacher");
    expect(stateOf(lesson(0, 0, [], null))).toBe("empty");
    expect(uncovered([a, b], 500)).toHaveLength(1);
    expect(uncovered([a, b], 580)).toHaveLength(0);
  });
});
