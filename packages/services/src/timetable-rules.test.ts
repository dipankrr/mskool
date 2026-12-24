import {
  allClashes,
  dayOf,
  fillEmpty,
  firstTeachers,
  phaseStarts,
  placeLessons,
  setupProblem,
  slotsOf,
  teachingIn,
  teachingPlan,
  type TimetableDay,
  type TimetableLesson,
  type TimetableSetup,
} from "@repo/contracts/timetable";
import { describe, expect, it } from "vitest";

const day = (start: number, n: number, min = 40): TimetableDay => ({ start, rows: Array.from({ length: n }, () => ({ k: "P" as const, min })) });
const week = (d: TimetableDay) => [d, d, d, d, d, d, null];
const setup = (more: Partial<TimetableSetup> = {}): TimetableSetup => ({
  timings: [
    { id: "senior", name: "Senior", days: week(day(480, 4)) },
    { id: "junior", name: "Junior", days: week(day(500, 4)) }, // 20 minutes later
    { id: "noon", name: "Day school", days: week(day(700, 4)) },
  ],
  sectionTimings: { a: "senior", b: "senior", j: "junior", n: "noon" },
  exceptions: [],
  groups: [],
  ...more,
});
const lesson = (ownerId: string, weekday: number, period: number, staffId: string | null, more: Partial<TimetableLesson> = {}): TimetableLesson => ({
  ownerId, weekday, period, staffId, subjectId: "maths", label: null, staff2Id: null, jointId: null, ...more,
});
const all = ["a", "b", "j", "n"];
const JAN = "2027-01-04"; // a Monday

describe("clashes", () => {
  it("are about the clock: another period number still clashes, the same number in another shift doesn't", () => {
    const s = setup();
    expect(allClashes(s, [lesson("a", 0, 1, "T"), lesson("j", 0, 0, "T")], all, JAN)).toHaveLength(1);
    expect(allClashes(s, [lesson("a", 0, 1, "T"), lesson("n", 0, 1, "T")], all, JAN)).toHaveLength(0);
    expect(allClashes(s, [lesson("a", 0, 1, "T"), lesson("b", 1, 1, "T")], all, JAN)).toHaveLength(0);
  });
  it("end to end is not an overlap", () => {
    expect(allClashes(setup(), [lesson("a", 0, 0, "T"), lesson("b", 0, 1, "T")], all, JAN)).toHaveLength(0);
  });
  it("count the second teacher, and a joint lesson once", () => {
    const s = setup();
    expect(allClashes(s, [lesson("a", 0, 0, "X", { staff2Id: "T" }), lesson("b", 0, 0, "T")], all, JAN)).toHaveLength(1);
    const joint = [lesson("a", 0, 0, "T", { jointId: "J" }), lesson("b", 0, 0, "T", { jointId: "J" })];
    expect(allClashes(s, joint, all, JAN)).toHaveLength(0);
    expect(allClashes(s, [...joint, lesson("j", 0, 0, "T")], all, JAN)).toHaveLength(1);
  });
  it("forget a lesson whose period is gone, and one in a section that is retired", () => {
    const s = setup({ exceptions: [{ sectionId: "a", weekday: 2, day: day(480, 2) }] });
    expect(dayOf(s, "a", 2)?.rows).toHaveLength(2);
    expect(allClashes(s, [lesson("a", 2, 3, "T"), lesson("b", 2, 3, "T")], all, JAN)).toHaveLength(0);
    expect(allClashes(setup(), [lesson("a", 0, 0, "T"), lesson("b", 0, 0, "T")], ["a"], JAN)).toHaveLength(0);
  });
});

describe("sections that sit together", () => {
  const s = setup({ groups: [{ id: "g", sectionIds: ["a", "b"], from: "2027-01-04", to: "2027-03-31" }] });
  it("run the group's grid between the dates and their own after", () => {
    expect(phaseStarts(s, "2026-12-01")).toEqual(["2026-12-01", "2027-01-04", "2027-04-01"]);
    // Together until the session's last day: there is no day after for their own grids to run.
    expect(phaseStarts(s, "2026-12-01", "2027-03-31")).toEqual(["2026-12-01", "2027-01-04"]);
    const lessons = [lesson("g", 0, 0, "T"), lesson("a", 0, 0, "X"), lesson("b", 0, 0, "Y")];
    expect(placeLessons(s, lessons, all, "2027-02-01").map((l) => l.ownerId)).toEqual(["g"]);
    expect(placeLessons(s, lessons, all, "2027-04-01").map((l) => l.ownerId)).toEqual(["a", "b"]);
  });
  it("a clash that starts when they separate is found now, with its date", () => {
    const c = allClashes(s, [lesson("a", 0, 0, "T"), lesson("j", 0, 0, "T")], all, "2027-01-10");
    expect(c.map((x) => x.from)).toEqual(["2027-04-01"]);
  });
  it("refuse a section in two groups at once, and groups across timings", () => {
    const g = { id: "h", sectionIds: ["b", "a"], from: "2027-03-31", to: "2027-04-30" };
    expect(setupProblem(s)).toBeNull();
    expect(setupProblem({ ...s, groups: [...s.groups, g] })).toBe("group_overlap");
    expect(setupProblem({ ...s, groups: [...s.groups, { ...g, from: "2027-04-01" }] })).toBeNull();
    expect(setupProblem(setup({ groups: [{ ...g, sectionIds: ["a", "j"] }] }))).toBe("group_timings");
  });
});

describe("teaching", () => {
  it("assigns who has periods, asks about who lost them, shows who never had any", () => {
    const s = setup({ groups: [{ id: "g", sectionIds: ["a", "b"], from: "2027-01-04", to: "2027-03-31" }] });
    const now = teachingIn(s, [lesson("g", 0, 0, "New")], all);
    expect([...now.values()].map((f) => f.sectionId)).toEqual(["a", "b"]);
    const before = teachingIn(s, [lesson("a", 0, 0, "Old")], all);
    const held = [
      { assignmentId: "1", sectionId: "a", subjectId: "maths", staffId: "Old" },
      { assignmentId: "2", sectionId: "a", subjectId: "maths", staffId: "Never" },
      { assignmentId: "3", sectionId: "b", subjectId: "maths", staffId: "New" },
    ];
    const plan = teachingPlan(now, before, held);
    expect(plan.add).toEqual([{ sectionId: "a", subjectId: "maths", staffId: "New" }]);
    expect(plan.left.map((x) => x.assignmentId)).toEqual(["1"]);
    expect(plan.idle.map((x) => x.assignmentId)).toEqual(["2"]);
  });
  it("the first teacher of the day skips a period with nobody, and follows the group", () => {
    const s = setup({ groups: [{ id: "g", sectionIds: ["a", "b"], from: "2027-01-04", to: "2027-01-31" }] });
    const lessons = [lesson("a", 0, 0, null, { subjectId: null, label: "Assembly" }), lesson("a", 0, 1, "T", { staff2Id: "U" }), lesson("g", 0, 2, "G")];
    expect(firstTeachers(s, lessons, "a", "2027-02-01")).toEqual(["T", "U"]);
    expect(firstTeachers(s, lessons, "b", JAN)).toEqual(["G"]);
    expect(firstTeachers(s, lessons, "a", "2027-02-02")).toEqual([]);
  });
});

describe("filling empty periods", () => {
  it("never moves a lesson, never makes a clash, and never goes over what was asked", () => {
    const s = setup();
    const lessons = [lesson("b", 0, 0, "T"), lesson("a", 1, 1, "Z", { subjectId: "art" }), ...[0, 1, 2, 3].map((p) => lesson("j", 3, p, "T"))];
    for (let i = 0; i < 40; i++) {
      const out = fillEmpty({ setup: s, lessons, sectionIds: all, ownerId: "a", date: JAN, need: { maths: 9, art: 12 }, teacherFor: (x) => (x === "maths" ? "T" : "Z"), tries: 5 });
      expect(allClashes(s, [...lessons, ...out], all, JAN)).toEqual([]);
      expect(out.filter((l) => l.subjectId === "maths").length).toBeLessThanOrEqual(9);
      expect(out.some((l) => l.weekday === 1 && l.period === 1)).toBe(false);
      expect(out.length).toBeGreaterThan(15);
    }
  });
  it("times come from the start and the lengths before", () => {
    expect(slotsOf({ start: 480, rows: [{ k: "P", min: 40 }, { k: "B", name: "Tiffin", min: 15 }, { k: "P", min: 35 }] })).toEqual([
      { period: 0, a: 480, b: 520 },
      { period: 1, a: 535, b: 570 },
    ]);
  });
});
