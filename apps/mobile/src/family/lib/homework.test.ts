import { around, countdown, dayMark, dayOf, landingDay, nextOpen, openingDay, resultLabel, shownWord, subjectSlot, weekDays, weekSpan, withReady } from "./homework";
import type { PortalItem } from "./homework";

const NOW = new Date(2026, 10, 9, 19, 20); // Mon 9 Nov 2026, 7:20 pm

// Dates travel as strings on the wire; the rules accept either, so Dates keep the tests readable.
type Over = { [K in keyof PortalItem]?: PortalItem[K] | Date } & { id: string };

function item(over: Over): PortalItem {
  const { id, ...rest } = over;
  return {
    studentAssignmentId: id,
    kind: "homework",
    comesBack: "sent",
    gradingMode: "none",
    maxMarks: null,
    title: id,
    book: null,
    subjectName: "Maths",
    teacherName: "Mrs. Rao",
    estimatedMinutes: null,
    givenAt: new Date(2026, 10, 8),
    dueAt: new Date(2026, 10, 9, 20, 0),
    closeAt: new Date(2026, 10, 9, 20, 0),
    word: "to_do",
    checkStatus: null,
    marks: null,
    grade: null,
    remark: null,
    hasNote: false,
    canUntick: false,
    isNew: false,
    newReplies: 0,
    ...rest,
  } as unknown as PortalItem;
}

describe("shownWord", () => {
  it("says Done for a ticked homework and keeps the server word otherwise", () => {
    expect(shownWord({ word: "sent", comesBack: "tick" })).toBe("done");
    expect(shownWord({ word: "sent", comesBack: "sent" })).toBe("sent");
    expect(shownWord({ word: "redo", comesBack: "sent" })).toBe("redo");
  });
});

describe("countdown", () => {
  it("counts down in minutes, hours and days with a tone", () => {
    expect(countdown(new Date(2026, 10, 9, 20, 0).toISOString(), new Date(2026, 10, 9, 20, 0).toISOString(), NOW)).toEqual({ kind: "left", amount: 40, unit: "m", tone: "critical" });
    expect(countdown(new Date(2026, 10, 10, 8, 0).toISOString(), new Date(2026, 10, 10, 8, 0).toISOString(), NOW)).toMatchObject({ amount: 13, unit: "h", tone: "caution" });
    expect(countdown(new Date(2026, 10, 14, 19, 20).toISOString(), new Date(2026, 10, 14, 19, 20).toISOString(), NOW)).toMatchObject({ amount: 5, unit: "d", tone: "neutral" });
  });

  it("shows the late window after the due time, then closed", () => {
    expect(countdown(new Date(2026, 10, 9, 8, 0).toISOString(), new Date(2026, 10, 10, 19, 20).toISOString(), NOW)).toEqual({ kind: "lateOpen", amount: 1, unit: "d" });
    expect(countdown(new Date(2026, 10, 9, 8, 0).toISOString(), new Date(2026, 10, 9, 8, 0).toISOString(), NOW)).toEqual({ kind: "closed" });
  });
});

describe("nextOpen and the rest", () => {
  it("picks the soonest other to-do", () => {
    const next = nextOpen(
      [item({ id: "x" }), item({ id: "late", dueAt: new Date(2026, 10, 12) }), item({ id: "soon", dueAt: new Date(2026, 10, 10) })],
      "x",
    );
    expect(next?.studentAssignmentId).toBe("soon");
  });

  it("gives a subject the same colour slot every time", () => {
    expect(subjectSlot("Maths")).toBe(subjectSlot("Maths"));
    expect(subjectSlot("Maths")).toBeLessThan(5);
  });

  it("reads the result as marks, grade or remark", () => {
    expect(resultLabel({ gradingMode: "marks", marks: "9.00", maxMarks: "10.00", grade: null, remark: null })).toEqual({ value: "9", unit: "/10" });
    expect(resultLabel({ gradingMode: "grade", marks: null, maxMarks: null, grade: "A", remark: null })).toEqual({ value: "A" });
    expect(resultLabel({ gradingMode: "remark", marks: null, maxMarks: null, grade: null, remark: "good" })).toEqual({ remark: "good" });
    expect(resultLabel({ gradingMode: "none", marks: null, maxMarks: null, grade: null, remark: null })).toBeNull();
  });
});

describe("the week", () => {
  const at = (day: number, hour = 8) => ({ dueAt: new Date(2026, 10, day, hour), closeAt: new Date(2026, 10, day, hour) });
  const items = [
    item({ id: "missed", ...at(6), word: "missed" }),
    item({ id: "checked", ...at(5), word: "checked", isNew: true }),
    item({ id: "late", dueAt: new Date(2026, 10, 9, 8), closeAt: new Date(2026, 10, 9, 21), word: "to_do" }),
    item({ id: "sent", ...at(10), word: "sent" }),
    item({ id: "maths", ...at(10), estimatedMinutes: 20 }),
    item({ id: "bring", ...at(10), comesBack: "brought", estimatedMinutes: 30 }),
    item({ id: "redo", ...at(12), word: "redo" }),
    item({ id: "far", ...at(17) }),
  ];

  it("marks each homework by what is left of it", () => {
    expect(items.map((i) => dayMark(i, NOW))).toEqual(["missed", "done", "care", "done", "open", "open", "care", "open"]);
  });

  it("opens on the next day with homework", () => {
    expect(openingDay(items, NOW)).toBe("2026-11-10");
    // All done: still the next day with homework, so the ticks are seen.
    expect(openingDay([item({ id: "a", ...at(10), word: "sent" })], NOW)).toBe("2026-11-10");
    expect(openingDay([item({ id: "a", ...at(10), word: "sent" }), item({ id: "b", ...at(12) })], NOW)).toBe("2026-11-10");
    // Tonight's is finished: on to tomorrow's.
    expect(openingDay([item({ id: "a", ...at(9, 21), word: "sent" }), item({ id: "b", ...at(10) })], NOW)).toBe("2026-11-10");
    expect(openingDay([], NOW)).toBe("2026-11-09");
    // An empty Sunday gives way to Monday.
    expect(openingDay([], new Date(2026, 10, 8, 10))).toBe("2026-11-09");
  });

  it("counts a day, with what is left on top", () => {
    const day = dayOf(withReady(items, new Set(["bring", "maths"])), "2026-11-10", NOW);
    // A tick on the phone counts only for work that sends nothing back.
    expect(day).toMatchObject({ left: 1, done: 2, missed: 0, minutes: 20 });
    expect(day.items[0]!.studentAssignmentId).toBe("maths");
  });

  it("shows Sunday only when something is due on it", () => {
    expect(weekDays(items, "2026-11-09")).toHaveLength(6);
    expect(weekDays([item({ id: "s", ...at(15) })], "2026-11-09").at(-1)).toBe("2026-11-15");
  });

  it("turns between the first and last weeks that hold homework", () => {
    expect(weekSpan(items, NOW)).toEqual({ first: "2026-11-02", last: "2026-11-16" });
    expect(landingDay(items, "2026-11-02", NOW)).toBe("2026-11-06");
    expect(landingDay(items, "2026-11-09", NOW)).toBe("2026-11-10");
    expect(landingDay(items, "2026-11-16", NOW)).toBe("2026-11-17");
  });

  it("lists other days' work once each", () => {
    const ids = (list: PortalItem[]) => list.map((i) => i.studentAssignmentId);
    const more = around(items, "2026-11-10", NOW);
    expect(ids(more.care)).toEqual(["late", "redo"]);
    expect(ids(more.news)).toEqual(["checked"]);
    expect(ids(more.later)).toEqual(["far"]);
  });
});
