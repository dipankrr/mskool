import { lessonKey, type TimetableLesson, type TimetableSetup } from "@repo/contracts/timetable";
import { Board, keyOf, type Doc } from "@repo/contracts/timetable-board";
import { place, setLesson, handOver } from "@repo/contracts/timetable-edits";

import {
  candidates,
  changesOf,
  clock,
  dayAhead,
  dayBoxes,
  fixesNow,
  minuteNow,
  newGroups,
  nextStart,
  noTeacher,
  openAt,
  revert,
  sameLessons,
  schoolAt,
  schoolDays,
  schoolNow,
  setupChanged,
  sectionDay,
  sectionWeek,
  startDays,
  takeFrom,
  teacherDay,
  teacherWeek,
  weekDates,
} from "./logic";

const P = (min = 40) => ({ k: "P" as const, min });
const day = { start: 480, rows: [P(), P(), { k: "B" as const, name: "Break", min: 15 }, P(), P()] };
const late = { start: 780, rows: [P(), P()] };
const setup: TimetableSetup = {
  timings: [
    { id: "day", name: "Day", days: [day, day, day, day, day, { start: 480, rows: [P(), P()] }, null] },
    { id: "late", name: "Afternoon", days: [late, late, late, late, late, null, null] },
  ],
  sectionTimings: { A: "day", B: "day", C: "late" },
  exceptions: [],
  groups: [],
};
const L = (ownerId: string, weekday: number, period: number, subjectId: string | null, staffId: string | null, more: Partial<TimetableLesson> = {}): TimetableLesson =>
  ({ ownerId, weekday, period, subjectId, label: subjectId ? null : "Library", staffId, staff2Id: null, jointId: null, ...more });
const docOf = (...lessons: TimetableLesson[]): Doc => ({ setup, lessons: new Map(lessons.map((l) => [lessonKey(l), l])) });
const MON = "2026-01-05";
const boardOf = (doc: Doc) => new Board(doc, ["A", "B", "C"], MON, "2026-03-31");
const base = docOf(
  L("A", 0, 0, "ma", "anita"), L("A", 0, 1, "en", "rahul"), L("A", 1, 0, "ma", "anita"), L("A", 2, 0, "ma", "anita"),
  L("B", 0, 0, "en", "rahul"), L("B", 0, 1, "ma", null), L("B", 1, 0, "sc", "vik"), L("C", 0, 0, "ma", "anita"),
);
const board = boardOf(base);

it("reads the clock", () => {
  expect([clock(480), clock(765), clock(5)]).toEqual(["8:00", "12:45", "12:05"]);
  expect(minuteNow(Date.UTC(2026, 0, 5, 4, 30))).toBe(600);
  expect(minuteNow(Date.UTC(2026, 0, 5, 19, 0))).toBe(30);
});

describe("days", () => {
  it("knows the school's days and moves to next week when this one is over", () => {
    expect(schoolDays(board, MON)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(weekDates("2026-01-07", [0, 1, 5]).get(0)).toBe("2026-01-05");
    expect(weekDates("2026-01-11", [0, 1, 5]).get(0)).toBe("2026-01-12");
  });

  it("offers start days inside the session, on school days", () => {
    const session = { startDate: "2025-04-01", endDate: "2026-03-31" };
    const all = [0, 1, 2, 3, 4, 5];
    expect(startDays("2026-01-07", session, all)).toEqual([{ kind: "today", date: "2026-01-07" }, { kind: "tomorrow", date: "2026-01-08" }, { kind: "day", date: "2026-01-12" }]);
    expect(startDays("2026-01-10", session, all)).toEqual([{ kind: "today", date: "2026-01-10" }, { kind: "day", date: "2026-01-12" }]);
    expect(startDays("2026-03-31", session, all)).toEqual([{ kind: "today", date: "2026-03-31" }]);
    expect(startDays("2025-03-20", session, all)).toEqual([{ kind: "day", date: "2025-04-01" }]);
  });
});

describe("one day", () => {
  it("lists a class's periods, empty ones and breaks", () => {
    expect(sectionDay(board, MON, "A", 0).map((x) => [x.kind, x.a])).toEqual([["lesson", 480], ["lesson", 520], ["break", 560], ["free", 575], ["free", 615]]);
    expect(sectionDay(board, MON, "A", 6)).toEqual([]);
  });

  it("joins a teacher's free periods, but never across a break or over the current one", () => {
    const shape = (now: number | null) => teacherDay(board, MON, "rahul", 0, now).map((x) => (x.kind === "free" ? `free${x.count}` : x.kind));
    expect(shape(null)).toEqual(["lesson", "lesson", "break", "free2"]);
    expect(shape(580)).toEqual(["lesson", "lesson", "break", "free1", "free1"]);
    expect(teacherDay(board, MON, "rahul", 3)).toEqual([]);
  });

  it("shows both shifts of a teacher's day by the clock", () => {
    const items = teacherDay(board, MON, "anita", 0).filter((x) => x.kind === "lesson");
    expect(items.map((x) => x.a)).toEqual([480, 780]);
  });

  it("finds a teacher's next day, and stops at the session's end", () => {
    expect(dayAhead(board, MON, "anita")).toMatchObject({ inDays: 1, weekday: 1 });
    expect(dayAhead(board, "2026-01-07", "anita")).toMatchObject({ inDays: 5, weekday: 0 });
    expect(dayAhead(board, "2026-03-31", "anita")).toBeNull();
    expect(dayAhead(board, MON, "nobody")).toBeNull();
  });

  it("shows sections taught together once", () => {
    const joint = boardOf(docOf(L("A", 0, 0, "ma", "anita", { jointId: "j" }), L("B", 0, 0, "ma", "anita", { jointId: "j" })));
    const [first] = teacherDay(joint, MON, "anita", 0);
    expect(first).toMatchObject({ kind: "lesson", lesson: { sectionIds: ["A", "B"] } });
  });
});

describe("one week", () => {
  it("leaves out periods a short day doesn't have", () => {
    const [part] = sectionWeek(board, MON, "A", [0, 5]);
    expect(part!.rows).toHaveLength(4);
    expect(part!.rows.map((r) => r.cells[1] !== null)).toEqual([true, true, false, false]);
    expect(part!.rows.map((r) => r.breakAfter)).toEqual([false, true, false, false]);
  });

  it("gives a teacher in two shifts two parts, and names them", () => {
    const parts = teacherWeek(board, MON, "anita", [0, 1, 2]);
    expect(parts.map((p) => p.name)).toEqual(["Day", "Afternoon"]);
    expect(parts[1]!.rows[0]!.cells[0]!.lessons).toHaveLength(1);
    expect(teacherWeek(board, MON, "vik", [0, 1])[0]!.name).toBeNull();
  });

  it("keeps both lessons of a clash in one cell", () => {
    const bad = boardOf(docOf(L("A", 0, 0, "ma", "anita"), L("B", 0, 0, "ma", "anita")));
    expect(teacherWeek(bad, MON, "anita", [0])[0]!.rows[0]!.cells[0]!.lessons).toHaveLength(2);
  });
});

describe("the school at one time", () => {
  it("puts a class with no teacher first, and doesn't mind a label with nobody", () => {
    expect(schoolAt(board, ["A", "B"], 0, 1).map((m) => m.ownerId)).toEqual(["B", "A"]);
    expect(noTeacher(L("A", 0, 0, null, null))).toBe(false);
    expect(schoolNow(board, MON, 0, 530).map((m) => m.ownerId)).toEqual(["B", "A"]);
    expect(schoolNow(board, MON, 0, 565)).toEqual([]);
  });

  it("opens on the period going on, the next one, or the first", () => {
    expect(openAt(board, MON, 0, 530)).toEqual({ shift: "day", period: 1 });
    expect(openAt(board, MON, 0, 565)).toEqual({ shift: "day", period: 2 });
    expect(openAt(board, MON, 0, 790)).toEqual({ shift: "late", period: 0 });
    expect(openAt(board, MON, 0, 1200)).toEqual({ shift: "day", period: 0 });
    expect(openAt(board, MON, 6, null)).toBeNull();
    expect(nextStart(board, MON, 0, 700)).toBe(780);
    expect(nextStart(board, MON, 0, 900)).toBeNull();
  });
});

describe("choosing a teacher", () => {
  const ask = (keys: string[]) => candidates(board, MON, { keys, staffIds: ["rahul", "vik", "anita"], teaches: (t) => t === "anita", assigned: () => false });

  it("puts free teachers first and says where a busy one is", () => {
    const list = ask([keyOf("B", 0, 1)]);
    expect(list.map((c) => [c.staffId, c.free])).toEqual([["vik", 1], ["anita", 1], ["rahul", 0]]);
    expect(list[2]!.at!.ownerId).toBe("A");
  });

  it("counts how many of a subject's periods someone could take", () => {
    const keys = sameLessons(board, keyOf("A", 1, 0));
    expect(keys).toHaveLength(3);
    const free = Object.fromEntries(ask(keys).map((c) => [c.staffId, c.free]));
    expect(free).toMatchObject({ rahul: 2, vik: 2 });
  });

  it("draws the teacher's day against this class's periods", () => {
    expect(dayBoxes(board, MON, "rahul", keyOf("B", 0, 1))).toEqual(["busy", "here", "free", "free"]);
  });

  it("takes a busy teacher off the lesson they were in", () => {
    const at = ask([keyOf("B", 0, 1)])[2]!.at!;
    const next = boardOf(takeFrom(board, keyOf("B", 0, 1), "rahul", at));
    expect(next.lesson(keyOf("B", 0, 1))!.staffId).toBe("rahul");
    expect(noTeacher(next.lesson(keyOf("A", 0, 1)))).toBe(true);
    expect(next.clashes()).toEqual([]);
  });
});

describe("what has changed", () => {
  it("says a swap once, and puts both cells back", () => {
    const next = boardOf(place(board, { ...board.lesson(keyOf("A", 0, 1))!, fromKey: keyOf("A", 0, 1) }, "A", 1, 0));
    const list = changesOf(next, base, base);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "swap", earlier: false });
    expect(changesOf(boardOf(revert(next, base, list[0]!.keys)), base, base)).toEqual([]);
  });

  it("says one teacher taking a subject over once", () => {
    const next = boardOf(handOver(board, "A", "ma", "anita", "neha").doc);
    const list = changesOf(next, base, base);
    expect(list.map((c) => [c.kind, c.keys.length])).toEqual([["teacher", 3]]);
  });

  it("keeps apart what was waiting before this phone opened it", () => {
    const opened = setLesson(board, keyOf("B", 1, 0), null);
    const next = boardOf(setLesson(boardOf(opened), keyOf("A", 0, 1), null));
    expect(changesOf(next, base, opened).map((c) => [c.ownerIds[0], c.earlier])).toEqual([["A", false], ["B", true]]);
  });

  it("puts a shared lesson back in every class that sits in it", () => {
    const shared = docOf(L("A", 0, 0, "ma", "anita", { jointId: "j" }), L("B", 0, 0, "ma", "anita", { jointId: "j" }));
    const next = boardOf(setLesson(boardOf(shared), keyOf("A", 0, 0), { subjectId: "ma", label: null, staffId: "neha", staff2Id: null }));
    const list = changesOf(next, shared, shared);
    expect(list).toHaveLength(1);
    expect(list[0]!.ownerIds).toEqual(["A", "B"]);
    expect(changesOf(boardOf(revert(next, shared, [list[0]!.keys[0]!])), shared, shared)).toEqual([]);
  });

  it("says a class's first timetable once", () => {
    const next = boardOf({ setup, lessons: new Map([...base.lessons, ...[0, 1, 2, 3, 4].flatMap((d) => [0, 1].map((p) => L("C", d, p, "sc", "vik"))).map((l) => [lessonKey(l), l] as const)]) });
    const list = changesOf(next, docOf(L("A", 0, 0, "ma", "anita")), docOf());
    expect(list.filter((x) => x.kind === "grid")).toMatchObject([{ ownerIds: ["C"], keys: { length: 10 } }]);
  });

  it("keeps classes put together on the computer out of the list, and names them", () => {
    const g = { id: "G", sectionIds: ["A", "B"], from: MON, to: "2026-02-01" };
    const next = boardOf({ setup: { ...setup, groups: [g] }, lessons: new Map([...base.lessons, ["G|0|0", L("G", 0, 0, "ma", "anita")]]) });
    expect(changesOf(next, base, base)).toEqual([]);
    expect(newGroups(next.setup, setup)).toEqual([g]);
    expect(setupChanged(next.setup, setup)).toBe(false);
    expect(setupChanged({ ...setup, exceptions: [{ sectionId: "A", weekday: 5, day: null }] }, setup)).toBe(true);
  });

  it("notices a change for a class that is without a teacher right now", () => {
    const next = boardOf(setLesson(board, keyOf("B", 0, 1), { subjectId: "ma", label: null, staffId: "vik", staff2Id: null }));
    const list = changesOf(next, base, base);
    expect(fixesNow(next, list, 0, 530)).toBe(true);
    expect(fixesNow(next, list, 0, 600)).toBe(false);
    expect(fixesNow(next, list, 1, 530)).toBe(false);
  });
});
