import { EMPTY_SETUP, lessonKey, type TimetableDay, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { describe, expect, it } from "vitest";

import { Board } from "@repo/contracts/timetable-board";
import { canShare, clashCells, dayLoad, findSubjects, nextEmpty, similarClasses, weekOf } from "./class-logic";

const day = (n: number): TimetableDay => ({ start: 480, rows: Array.from({ length: n }, () => ({ k: "P" as const, min: 40 })) });
const setup: TimetableSetup = { ...EMPTY_SETUP, timings: [{ id: "t", name: "Senior", days: [day(2), day(2), null, null, null, null, null] }], sectionTimings: { a: "t", b: "t", c: "t" } };
const L = (ownerId: string, weekday: number, period: number, staffId: string | null, subjectId = "maths", jointId: string | null = null): TimetableLesson => ({ ownerId, weekday, period, staffId, subjectId, label: null, staff2Id: null, jointId });
const board = (lessons: TimetableLesson[], s = setup) => new Board({ setup: s, lessons: new Map(lessons.map((l) => [lessonKey(l), l])) }, ["a", "b", "c"], "2027-01-04");

describe("class view logic", () => {
  it("shows Sunday only when there is school on it", () => {
    expect(weekOf(board([]), "a")).toEqual([0, 1, 2, 3, 4, 5]);
    const sunday = { ...setup, timings: [{ ...setup.timings[0]!, days: [day(1), null, null, null, null, null, day(1)] }] };
    expect(weekOf(board([], sunday), "a")).toHaveLength(7);
  });

  it("goes to the next empty period and comes round", () => {
    const b = board([L("a", 0, 1, "T"), L("a", 1, 1, "T")]);
    expect(nextEmpty(b, "a|0|0")).toBe("a|1|0");
    expect(nextEmpty(b, "a|1|1")).toBe("a|0|0");
    expect(nextEmpty(board([L("a", 0, 0, "T"), L("a", 0, 1, "T"), L("a", 1, 0, "T"), L("a", 1, 1, "T")]), "a|0|0")).toBeNull();
  });

  it("a subject's own name comes before its teacher's", () => {
    const subjects = [{ name: "Science" }, { name: "Social Studies", shortName: "SST" }, { name: "Mathematics" }];
    const teacher = (s: { name: string }) => (s.name === "Science" ? ["Manu Sen"] : ["Rahul Das"]);
    expect(findSubjects("ma", subjects, teacher).map((s) => s.name)).toEqual(["Mathematics", "Science"]);
    expect(findSubjects("sst", subjects, teacher).map((s) => s.name)).toEqual(["Social Studies"]);
    expect(findSubjects("", subjects, teacher)).toHaveLength(3);
    expect(findSubjects("zz", subjects, teacher)).toEqual([]);
  });

  it("marks a clash in every section of a joint lesson", () => {
    const b = board([L("a", 0, 0, "T", "pe", "J"), L("b", 0, 0, "T", "pe", "J"), L("c", 0, 0, "T", "art")]);
    const cells = clashCells(b);
    expect([...cells.keys()].sort()).toEqual(["a|0|0", "b|0|0", "c|0|0"]);
    expect(cells.get("b|0|0")?.other.ownerId).toBe("c");
    expect(dayLoad(b, "2027-01-04", 0).get("T")).toBe(2);
  });

  it("offers a shared lesson only for the same subject at the same time", () => {
    const b = board([L("b", 0, 0, "T")]);
    const other = b.placed("2027-01-04")[0]!;
    expect(canShare(b, "a|0|0", "maths", other)).toBe(true);
    expect(canShare(b, "a|0|0", "art", other)).toBe(false);
    expect(canShare(b, "a|0|1", "maths", other)).toBe(false);
  });

  it("offers filled classes, the same class's other section first", () => {
    const full = (o: string) => [L(o, 0, 0, null), L(o, 0, 1, null), L(o, 1, 0, null)];
    const b = board([...full("a"), ...full("c")]);
    expect(similarClasses(b, "b", "2027-01-04", (o) => (o === "a" ? "x" : "y"))).toEqual(["c", "a"]);
    expect(similarClasses(b, "a", "2027-01-04", () => "x")).toEqual(["c"]);
  });
});
