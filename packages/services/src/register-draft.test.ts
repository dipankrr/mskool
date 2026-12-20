import { describe, expect, it } from "vitest";

import { matchRegisterRows, parseRegisterAnswer, readMark, registerQuestion, totalAgrees } from "@repo/contracts/register-draft";

const reply = [
  "Couldn't read: Roll 3, day 4.",
  "",
  "```",
  "MSKOOL-REGISTER|Class 6 A|2026-07|3",
  "roll|name|1|2|3|4|5|total",
  "1|Aarav Mehta|P|P|A|P||3",
  "2|BHAVYA RAO|✓|A|L|P|-|3",
  "03|Chirag Das|P|P|P|?|P|4?",
  "```",
].join("\n");

describe("reading a paper register", () => {
  it("asks for the month's days, the codes and one block", () => {
    const q = registerQuestion({ schoolName: "Demo", sectionLabel: "Class 6 A", month: "2026-07", monthName: "July 2026", schoolDays: [1, 2, 3], students: [{ roll: "1", name: "Aarav Mehta" }] });
    expect(q).toContain("MSKOOL-REGISTER|Class 6 A|2026-07|");
    expect(q).toContain("roll|name|1|2|3|");
    expect(q).toContain("|31|total");
    expect(q).toContain("1. Aarav Mehta");
  });

  it("reads the block: marks, ticks, blanks, unclear marks and totals", () => {
    const p = parseRegisterAnswer(reply)!;
    expect(p).toMatchObject({ marked: true, sectionLabel: "Class 6 A", month: "2026-07", count: 3 });
    expect(p.rows.map((r) => [r.roll, r.name, r.total, r.totalUnsure])).toEqual([
      ["1", "Aarav Mehta", 3, false],
      ["2", "BHAVYA RAO", 3, false],
      ["03", "Chirag Das", 4, true],
    ]);
    expect([...p.rows[1]!.cells].map(([d, c]) => [d, c.code])).toEqual([[1, "P"], [2, "A"], [3, "L"], [4, "P"]]);
    expect(p.rows[2]!.cells.get(4)).toEqual({ code: null, unsure: true });
    expect(p.rows[0]!.cells.has(5)).toBe(false);
  });

  it("reads a plain table when the block is missing", () => {
    const p = parseRegisterAnswer("| Roll | Name | 1 | 2 | Total |\n|---|---|---|---|---|\n| 1 | Asha | P | A | 1 |")!;
    expect(p.marked).toBe(false);
    expect(p.rows[0]).toMatchObject({ name: "Asha", total: 1 });
    expect(parseRegisterAnswer("Sorry, I can't read this photo.")).toBeNull();
  });

  it("knows the usual ways a mark is written, and keeps a guess as unclear", () => {
    expect(["Ab", "x", "CL", "½", "•"].map((v) => readMark(v)?.code)).toEqual(["A", "A", "O", "H", "P"]);
    expect(readMark("A?")).toEqual({ code: "A", unsure: true });
    expect(readMark("Z")).toEqual({ code: null, unsure: true });
    expect(readMark("")).toBeNull();
  });

  it("matches by name first, then roll and first name, each student once", () => {
    const students = [
      { studentId: "a", roll: "1", name: "Aarav Mehta" },
      { studentId: "b", roll: "2", name: "Bhavya Rao" },
      { studentId: "c", roll: "3", name: "Chirag Das" },
      { studentId: "d", roll: "4", name: "Divya Nair" },
    ];
    const rows = [
      { roll: "9", name: "Mehta Aarav" },
      { roll: "2", name: "BHAVYA  RAO" },
      { roll: "03", name: "Chirag D." },
      { roll: "4", name: "Someone Else" },
      { roll: "1", name: "Aarav Mehta" },
    ];
    expect(matchRegisterRows(rows, students)).toEqual([
      { studentId: "a", how: "name" },
      { studentId: "b", how: "name" },
      { studentId: "c", how: "roll" },
      { studentId: null, how: null },
      { studentId: null, how: null },
    ]);
  });

  it("checks the marks against the register's own total, late counted or not", () => {
    const p = parseRegisterAnswer(reply)!;
    expect(totalAgrees(p.rows[0]!.cells, 3)).toBe(true);
    expect(totalAgrees(p.rows[1]!.cells, 3)).toBe(true); // 2 present + 1 late
    expect(totalAgrees(p.rows[1]!.cells, 2)).toBe(true); // late not counted
    expect(totalAgrees(p.rows[0]!.cells, 4)).toBe(false);
    expect(totalAgrees(p.rows[0]!.cells, null)).toBe(true);
  });
});
