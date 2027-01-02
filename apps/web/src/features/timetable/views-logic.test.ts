import { EMPTY_SETUP, lessonKey, type TimetableDay, type TimetableGroup, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { describe, expect, it } from "vitest";

import { Board } from "@repo/contracts/timetable-board";
import { putTogether, setGroupDates } from "@repo/contracts/timetable-edits";
import { clashCells, clashStarts, dueRuns, freeSlots, freeTeachers, groupInTheWay, lanes, loads, newClashes, nextBoard, oncePerLesson, separateToday, shiftsOn, togetherClashes } from "./views-logic";

const day = (n: number, start: number, min = 40): TimetableDay => ({ start, rows: Array.from({ length: n }, () => ({ k: "P" as const, min })) });
const week = (d: TimetableDay) => [d, d, d, d, d, d, null];
const setup: TimetableSetup = {
  ...EMPTY_SETUP,
  timings: [{ id: "am", name: "Morning", days: week(day(4, 390, 35)) }, { id: "sr", name: "Senior", days: week(day(4, 480)) }],
  sectionTimings: { m: "am", a: "sr", b: "sr", c: "sr" },
};
const TODAY = "2027-01-04";
const L = (ownerId: string, weekday: number, period: number, staffId: string | null, extra: Partial<TimetableLesson> = {}): TimetableLesson => ({ ownerId, weekday, period, staffId, subjectId: "maths", label: null, staff2Id: null, jointId: null, ...extra });
const board = (lessons: TimetableLesson[], groups: TimetableGroup[] = []) => new Board({ setup: { ...setup, groups }, lessons: new Map(lessons.map((l) => [lessonKey(l), l])) }, ["m", "a", "b", "c"], TODAY);
const G = (from: string, to: string): TimetableGroup => ({ id: "g", sectionIds: ["a", "b"], from, to });

describe("a teacher's week", () => {
  it("counts a joint lesson once, with all its sections", () => {
    const placed = board([L("a", 0, 0, "T", { jointId: "J" }), L("b", 0, 0, "T", { jointId: "J" }), L("c", 0, 1, "T")]).placed(TODAY);
    expect(oncePerLesson(placed).map((l) => l.sectionIds)).toEqual([["a", "b"], ["c"]]);
    expect(loads(placed).get("T")).toEqual([2, 0, 0, 0, 0, 0, 0]);
  });
  it("puts lessons at the same time side by side, and later ones full width", () => {
    const out = lanes([{ a: 0, b: 40 }, { a: 20, b: 60 }, { a: 40, b: 80 }, { a: 80, b: 90 }]);
    expect(out.map((x) => [x.lane, x.of])).toEqual([[0, 2], [1, 2], [0, 2], [0, 1]]);
  });
  it("finds free periods by the clock across two shifts", () => {
    const b = board([L("a", 0, 0, "T")]);
    // Morning runs 6:30 to 8:50, Senior from 8:00. The lesson is 8:00 to 8:40.
    expect(freeSlots(b, ["a", "m"], 0, b.placed(TODAY)).map((s) => s.a)).toEqual([390, 425, 520, 560, 600]);
  });
});

describe("start times that change on publishing", () => {
  it("tells days that change the same way together", () =>
    expect(dueRuns([{ weekday: 0, before: "09:00", after: "06:30" }, { weekday: 1, before: "09:00", after: "10:30" }, { weekday: 2, before: "09:00", after: "06:30" }])).toEqual([
      { weekdays: [0, 2], before: "09:00", after: "06:30" },
      { weekdays: [1], before: "09:00", after: "10:30" },
    ]));
});

describe("the whole school", () => {
  it("knows who is free by the clock, whatever their shift, those between lessons first", () => {
    const b = board([L("m", 0, 3, "M"), L("a", 0, 0, "T"), L("a", 0, 2, "T"), L("b", 0, 1, "U")]);
    // Senior P2 is 8:40 to 9:20; Morning P4 is 8:15 to 8:50, so M is not free.
    expect(freeTeachers(["M", "N", "T", "U"], b.placed(TODAY), { a: 520, b: 560 }).map((f) => [f.staffId, f.between])).toEqual([["T", true], ["N", false]]);
  });
  it("gives each shift its own clock and keeps a group in its first section's place", () => {
    const out = shiftsOn(board([], [G(TODAY, "2027-03-31")]), TODAY, 0);
    expect(out.map((s) => [s.name, s.ownerIds, s.lo, s.hi])).toEqual([["Morning", ["m"], 390, 530], ["Senior", ["g", "c"], 480, 640]]);
    expect(shiftsOn(board([]), TODAY, 6).every((s) => s.hi === 0)).toBe(true);
  });
  it("marks every section of a joint lesson that clashes", () => {
    const cells = clashCells(board([L("a", 0, 0, "T", { jointId: "J" }), L("b", 0, 0, "T", { jointId: "J" }), L("c", 0, 0, "T")]), TODAY);
    expect([...cells.keys()].sort()).toEqual(["a|0|0", "b|0|0", "c|0|0"]);
  });
});

describe("sections together and apart", () => {
  const lessons = [L("a", 0, 0, "T"), L("b", 0, 0, "U"), L("c", 0, 0, "U")];
  it("says what brings a later clash", () => {
    const b = board(lessons, [G(TODAY, "2027-03-31")]);
    const [clash] = b.clashes();
    expect(clashStarts(b.setup, clash!, TODAY)).toEqual({ why: "apart", date: "2027-04-01", sectionIds: ["a", "b"] });
    const now = board(lessons).clashes()[0]!;
    expect(clashStarts(setup, now, TODAY)).toEqual({ why: "now" });
  });
  it("tells of clashes the group makes, and of one that waits until it ends", () => {
    const b = board(lessons);
    const { doc, id } = putTogether(b, { sectionIds: ["a", "b"], from: TODAY, to: "2027-02-28", copyFrom: "b", teachers: {} });
    expect(togetherClashes(b, nextBoard(b, doc), id).map((c) => c.from)).toEqual([TODAY, "2027-03-01"]);
  });
  it("an earlier last day brings a clash sooner", () => {
    const b = board(lessons, [G(TODAY, "2027-03-31")]);
    expect(newClashes(b, nextBoard(b, setGroupDates(b, "g", { to: "2027-01-31" })))).toHaveLength(1);
    expect(newClashes(b, nextBoard(b, setGroupDates(b, "g", { to: "2027-04-30" })))).toHaveLength(0);
  });
  it("finds the group in the way, but not itself", () => {
    const s = { ...setup, groups: [G("2027-02-01", "2027-02-28")] };
    expect(groupInTheWay(s, ["b", "c"], "2027-02-28", "2027-03-31")?.sectionId).toBe("b");
    expect(groupInTheWay(s, ["b", "c"], "2027-03-01", "2027-03-31")).toBeNull();
    expect(groupInTheWay(s, ["a", "b"], "2027-02-01", "2027-03-31", "g")).toBeNull();
  });
  it("ends a running group yesterday, drops one that never ran, and can keep its timetable", () => {
    const shared = [...lessons, L("g", 1, 1, "X")];
    const ran = separateToday(board(shared, [G("2026-12-01", "2027-03-31")]), "g", [], TODAY);
    expect(ran.setup.groups[0]!.to).toBe("2027-01-03");
    expect(ran.lessons.has("g|1|1")).toBe(true);
    const fresh = separateToday(board(shared, [G(TODAY, "2027-03-31")]), "g", [], TODAY);
    expect([fresh.setup.groups.length, fresh.lessons.has("g|1|1"), fresh.lessons.has("a|0|0")]).toEqual([0, false, true]);
    const kept = separateToday(board(shared, [G("2026-12-01", "2027-03-31")]), "g", ["b"], TODAY);
    expect([kept.setup.groups.length, kept.lessons.get("b|1|1")?.staffId, kept.lessons.has("b|0|0"), kept.lessons.has("a|0|0")]).toEqual([0, "X", false, true]);
  });
});
