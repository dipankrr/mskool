import { describe, expect, it } from "vitest";

import { num } from "./copy";
import type { CalendarDay, LeaveType } from "./data";
import { calendarRuns, draftOf, firstDraft, firstType, isChange, leftNote, letterOf, lettersOf, pasteDays, readDays, staffDiffer } from "./logic";

const type = (id: string, over: Partial<LeaveType> = {}): LeaveType => ({ id, name: id, kind: "normal", daysPerYear: 10, halfDays: true, everyDay: false, carryLimit: 0, archived: false, ...over });
const casual = type("Casual");
const sick = type("Sick");
const maternity = type("Maternity", { everyDay: true, halfDays: false });
const earned = type("Day off earned", { kind: "earned", daysPerYear: null });
const unpaid = type("Unpaid", { kind: "unpaid", daysPerYear: null });
const types = [casual, sick, maternity, earned, unpaid];

describe("marking", () => {
  it("starts with everyone present, except someone whose record says they are away", () => {
    expect(firstDraft({ state: { kind: "unmarked" }, recordSaysAway: false })).toEqual({ kind: "present" });
    expect(firstDraft({ state: { kind: "unmarked" }, recordSaysAway: true })).toBeNull();
    expect(firstDraft({ state: { kind: "absent" }, recordSaysAway: true })).toEqual({ kind: "absent" });
  });
  it("knows a change from a click that changed nothing", () => {
    expect(isChange({ kind: "unmarked" }, { kind: "present" })).toBe(true);
    expect(isChange({ kind: "late", minutes: 10 }, { kind: "late", minutes: 10 })).toBe(false);
    expect(isChange({ kind: "late", minutes: 10 }, { kind: "late", minutes: null })).toBe(true);
    expect(isChange({ kind: "leave", typeId: "Casual", paid: 1, days: 1 }, draftOf({ kind: "leave", typeId: "Casual" }))).toBe(false);
    expect(isChange({ kind: "worked_off", choice: "pay" }, null)).toBe(true);
  });
  it("picks a kind of leave with days left, and never long leave or an earned day that isn't there", () => {
    const left = (c: number, s: number, e = 0) => [{ typeId: "Casual", days: c }, { typeId: "Sick", days: s }, { typeId: "Day off earned", days: e }];
    expect(firstType(types, left(3, 3), false)).toBe("Casual");
    expect(firstType(types, left(0.5, 3), false)).toBe("Sick");
    expect(firstType(types, left(0.5, 3), true)).toBe("Casual");
    expect(firstType(types, left(0, 0, 1), false)).toBe("Casual");
    expect(leftNote(types, left(0, 3), "Casual", 1).bad).toBe(true);
    expect(leftNote(types, left(4, 3), "Casual", 1)).toEqual({ text: "4 left before this", bad: false });
  });
});

it("every kind of leave has its own letter, apart from the marks'", () => {
  const letters = lettersOf([...types, type("Paternity"), type("Study")]);
  expect([...letters.values()]).toEqual(["C", "S", "M", "E", "U", "T", "Y"]);
  expect(letterOf({ kind: "leave", typeId: "Sick" }, letters)).toBe("S");
});

describe("typed days", () => {
  it("reads whole and half days, however they are written", () => {
    expect(["", "3", "2.5", "2,5", "4½", "1.2", "-1", "abc", "–"].map(readDays)).toEqual(["", 3, 2.5, 2.5, 4.5, null, null, null, ""]);
    expect([0, 0.5, 7, 7.5].map(num)).toEqual(["0", "½", "7", "7½"]);
  });
  it("pastes a block from Excel and drops what runs off the edge", () => {
    const out = pasteDays({}, ["a", "b"], ["x", "y"], { row: "a", col: "y" }, "1\t9\r\n2.5\t9\r\n3\t9\r\n");
    expect(out).toEqual({ grid: { "a|y": "1", "b|y": "2.5" }, cells: 2 });
  });
});

it("a break reads as one entry, and splits where staff differ or a working day comes between", () => {
  const day = (date: string, students: "in" | "off", teaching: boolean, office: boolean, why: "holiday" | "change" | "group_week", name: string | null = null): CalendarDay => ({
    date, students, name, changedBy: null, groups: { teaching: { in: teaching, why: why === "change" ? "holiday" : why }, office: { in: office, why } },
  });
  const runs = calendarRuns([
    day("2026-11-06", "off", false, false, "holiday", "Diwali"),
    day("2026-11-07", "off", false, false, "group_week"),
    day("2026-11-08", "off", false, false, "holiday", "Diwali"),
    day("2026-11-09", "off", false, true, "change", "Diwali"),
    day("2026-11-10", "in", true, true, "group_week"),
    day("2026-11-11", "off", false, true, "change", "Diwali"),
  ]);
  expect(runs.map((r) => [r.from.date, r.to.date])).toEqual([["2026-11-06", "2026-11-08"], ["2026-11-09", "2026-11-09"], ["2026-11-11", "2026-11-11"]]);
  expect(runs.map((r) => staffDiffer(r.from))).toEqual([false, true, true]);
});
