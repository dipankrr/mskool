import { EMPTY_SETUP, lessonKey, type TimetableDay, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { describe, expect, it } from "vitest";

import { Board, type Doc } from "@repo/contracts/timetable-board";
import * as edits from "@repo/contracts/timetable-edits";
import * as m from "./timings-math";

const day = (n: number, start = 480): TimetableDay => ({ start, rows: Array.from({ length: n }, () => ({ k: "P" as const, min: 40 })) });
const setup: TimetableSetup = { ...EMPTY_SETUP, timings: [{ id: "t", name: "Senior", days: [...Array(6).fill(day(4)), null] }, { id: "u", name: "Morning", days: [...Array(6).fill(day(4, 400)), null] }], sectionTimings: { a: "t", b: "t", c: "u" } };
const L = (ownerId: string, weekday: number, period: number, staffId: string, jointId: string | null = null): TimetableLesson => ({ ownerId, weekday, period, staffId, subjectId: "maths", label: null, staff2Id: null, jointId });
const board = (lessons: TimetableLesson[], s = setup) => new Board({ setup: s, lessons: new Map(lessons.map((l) => [lessonKey(l), l])) }, ["a", "b", "c"], "2027-01-04");
const next = (b: Board, d: Doc) => b.with(d);

describe("a week from numbers", () => {
  const n: m.DayNumbers = { start: 480, periods: 8, min: 40, breakAfter: 4, breakMin: 30, saturday: "half", satPeriods: 4 };
  it("puts the break where asked, and leaves it off a half day that ends there", () => {
    const week = m.makeWeek(n, "Tiffin");
    expect(week[0]!.rows.findIndex((r) => r.k === "B")).toBe(4);
    expect(m.endOf(week[0]!)).toBe(480 + 320 + 30);
    expect(week[5]!.rows).toHaveLength(4);
    expect(week[6]).toBeNull();
    expect(m.cutOf(week[5]!, week[0]!)).toBe(4);
    expect(m.alike(week, 0)).toEqual([0, 1, 2, 3, 4]);
  });
  it("a new break lands between two periods in the middle", () => {
    expect(m.addBreak(day(6), "Break").rows.findIndex((r) => r.k === "B")).toBe(3);
    expect(m.addBreak(day(1), "Break").rows.at(-1)!.k).toBe("B");
  });
});

describe("typed values", () => {
  it("reads times the way an office types them", () => {
    expect(["8", "8:30", "830", "1050", "1.15 pm", "13:30", "12:10", "6:30 AM"].map((t) => m.parseTime(t, 480))).toEqual([480, 510, 510, 650, 795, 810, 730, 390]);
    expect(m.parseTime("1:30", 480)).toBe(810);
    expect(m.parseTime("7:10", 1140)).toBe(1150);
    expect(["", "25:00", "8:75", "abc", "13 pm"].map((t) => m.parseTime(t, 480))).toEqual([null, null, null, null, null]);
  });
  it("whole minutes from 5 to 240", () => {
    expect(["5", "240", "4", "241", "40.5", "", "-5"].map((t) => m.parseMinutes(t))).toEqual([5, 240, null, null, null, null, null]);
  });
  it("finds what can't be saved", () => {
    expect(m.dayProblem(day(4, 1300))).toBe("midnight");
    expect(m.dayProblem({ start: 480, rows: [{ k: "B", name: " ", min: 10 }, { k: "P", min: 40 }] })).toBe("break_name");
    expect(m.dayProblem({ start: 480, rows: [{ k: "B", name: "x", min: 10 }] })).toBe("no_period");
    expect(m.setupTrouble({ ...setup, timings: setup.timings.map((t) => ({ ...t, name: "senior " })) })).toEqual({ timingId: "t", name: "taken" });
    expect(m.freeName("Senior", ["senior", "Senior 2"])).toBe("Senior 3");
  });
});

describe("what a change does", () => {
  it("counts lessons that lose their period, and says they come back", () => {
    const b = board([L("a", 0, 3, "T"), L("a", 0, 0, "T"), L("b", 0, 3, "U")]);
    const out = m.impactOf(b, next(b, edits.setDays(b, "t", [0], day(3))));
    expect(out).toMatchObject({ lost: 2, kept: true, lostIn: ["a", "b"], clashes: [] });
  });
  it("a period out of the middle loses only its own lesson; joint lessons after it stay joint", () => {
    const b = board([L("a", 0, 1, "T"), L("a", 0, 2, "U", "J"), L("b", 0, 2, "U", "J")]);
    const after = next(b, edits.removePeriod(b, { timingId: "t" }, [0], 1));
    expect(m.impactOf(b, after)).toMatchObject({ lost: 1, kept: false, lostIn: ["a"], clashes: [] });
    expect(after.members("a|0|1").sort()).toEqual(["a|0|1", "b|0|1"]);
  });
  it("a joint lesson pulled to different times becomes a clash", () => {
    const b = board([L("a", 0, 0, "T", "J"), L("b", 0, 0, "T", "J")]);
    const moved = edits.setOwnDay(b, ["a"], 0, day(4, 490));
    expect(m.impactOf(b, next(b, moved)).clashes).toEqual([]);
    expect(m.impactOf(b, next(b, edits.splitUneven(moved, b))).clashes).toHaveLength(1);
  });
  it("new clashes only, and who keeps their own day", () => {
    const own = next(board([]), edits.setOwnDay(board([L("a", 0, 0, "T"), L("c", 0, 0, "T"), L("a", 1, 1, "T"), L("b", 1, 1, "T")]), ["a"], 2, day(2)));
    expect(own.clashes()).toHaveLength(1);
    const after = next(own, edits.setDays(own, "u", [0, 2], day(4)));
    expect(m.impactOf(own, after)).toMatchObject({ own: [], lost: 0 });
    expect(m.impactOf(own, after).clashes.map((c) => c.weekday)).toEqual([0]);
    expect(m.impactOf(own, next(own, edits.setDays(own, "t", [2], day(3)))).own).toEqual([{ weekday: 2, sectionIds: ["a"] }]);
  });
});

describe("one class's own day", () => {
  it("replays the small editor: later lessons move up, for a class or for the whole timing", () => {
    const b = board([L("a", 2, 2, "T"), L("b", 2, 2, "U")]);
    const steps: m.DayStep[] = [{ out: 1 }, { day: day(3, 500) }];
    const one = next(b, m.applyOwnDay(b, { sectionIds: ["a"] }, 2, { kind: "custom", base: day(4), steps }));
    expect([one.lesson("a|2|1")?.staffId, one.lesson("b|2|2")?.staffId, one.slots("a", 2)[0]!.a, one.slots("b", 2).length]).toEqual(["T", "U", 500, 4]);
    const all = next(b, m.applyOwnDay(one, { timingId: "t" }, 2, { kind: "end", after: 2 }));
    expect([all.slots("a", 2).length, all.slots("b", 2).length, all.setup.exceptions.length]).toEqual([2, 2, 0]);
    expect(m.applyOwnDay(one, { sectionIds: ["a"] }, 2, { kind: "usual" }).setup.exceptions).toEqual([]);
  });
  it("ends after a later period than the class's shorter day", () => {
    const b = board([]);
    const short = next(b, m.applyOwnDay(b, { sectionIds: ["a"] }, 2, { kind: "end", after: 2 }));
    expect(short.slots("a", 2)).toHaveLength(2);
    expect(next(short, m.applyOwnDay(short, { sectionIds: ["a"] }, 2, { kind: "end", after: 3 })).slots("a", 2)).toHaveLength(3);
  });
});

it("sections sitting together change their day together", () => {
  const g = "g";
  const b = board([L(g, 2, 3, "T"), L("a", 2, 3, "T")], { ...setup, groups: [{ id: g, sectionIds: ["a", "b"], from: "2027-01-01", to: "2027-02-28" }] });
  expect(m.withGroups(b.setup, ["b"])).toEqual(["b", "a"]);
  const after = next(b, m.applyOwnDay(b, { sectionIds: m.withGroups(b.setup, ["b"]) }, 2, { kind: "end", after: 2 }));
  expect([after.slots("a", 2).length, after.slots("b", 2).length, after.slots(g, 2).length]).toEqual([2, 2, 2]);
  expect(m.impactOf(b, after)).toMatchObject({ lost: 1, kept: true, lostIn: ["a", "b"] });
});

it("says a whole class once", () => {
  const s = ["6A", "6B", "7A", "7B"].map((x) => ({ id: x, name: x[1]!, classId: x[0]!, className: `Class ${x[0]}` }));
  expect(m.classNames(s, ["6A", "6B", "7B"])).toEqual(["Class 6", "Class 7 B"]);
});
