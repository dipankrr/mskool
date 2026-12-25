import { describe, expect, it } from "vitest";

import { dueDate, EMPTY_ROW, lastCheck, reasonFor, reasonOf, firstNames, gridTotals, monthsOfYear, monthsToReturn, pasteInto, readRupees, rowProblem, slipFigure, spread, yearColumns, type PayTarget } from "./logic";

const target = (id: string, left: string): PayTarget => ({ kind: "month", id, staffId: "s", name: "Sunita", month: "2026-10", left });

describe("months", () => {
  it("a year runs April to March", () => {
    const months = monthsOfYear(2026);
    expect([months[0], months[9], months[11]]).toEqual(["2026-04", "2027-01", "2027-03"]);
  });
  it("pay is added in the month after", () => {
    expect(dueDate("2026-12", 5)).toBe("2027-01-05");
  });
  it("folds the months before payroll began and the months to come", () => {
    const show = (first: string, last: string) => yearColumns(monthsOfYear(2026), first, last).map((x) => (x.kind === "gap" ? `${x.from}>${x.to}${x.before ? " before" : ""}` : x.month));
    expect(show("2026-11", "2026-12")).toEqual(["2026-04>2026-10 before", "2026-11", "2026-12", "2027-01>2027-03"]);
    expect(show("2025-06", "2027-05")).toEqual(monthsOfYear(2026));
    expect(show("2026-12", "")).toEqual(["2026-04>2026-11 before", "2026-12>2027-03"]);
  });
});

it("reads amounts the way people type and paste them", () => {
  expect(["₹32,000", "32000.00", " 1,20,000 ", "Rs. 450", "", "-", "007"].map(readRupees)).toEqual(["32000", "32000", "120000", "450", "", "", "7"]);
  expect(["abc", "12.50", "-5", "123456789"].map(readRupees)).toEqual([null, null, null, null]);
});

it("shares one payment over months, oldest first", () => {
  const owed = [target("oct", "7230.00"), target("nov", "13230.00")];
  expect(spread(owed, 1_000_000n).map((p) => [p.target.id, p.amount])).toEqual([["oct", 723_000n], ["nov", 277_000n]]);
  expect(spread(owed, 100n)).toHaveLength(1);
});

it("names a few people and counts the rest", () => {
  expect(firstNames(["A", "B", "B", "C"], 2)).toEqual({ names: "A, B", more: 1 });
});

it("counts the months an advance takes", () => {
  expect([monthsToReturn(900_000n, 300_000n), monthsToReturn(1_000_000n, 300_000n), monthsToReturn(1n, 0n)]).toEqual([3, 4, 0]);
});

describe("the setup grid", () => {
  const order = ["a", "b", "c"];
  it("pastes a block from the clicked cell and drops what runs off", () => {
    const { grid, cells } = pasteInto({}, order, { staffId: "b", col: "amount" }, "32,000\t1800\t150\n₹18000\tabc\t130\n999\t1\t1\n");
    expect(grid).toEqual({ b: { ...EMPTY_ROW, amount: "32000", pf: "1800", tax: "150" }, c: { ...EMPTY_ROW, amount: "18000", tax: "130" } });
    expect(cells).toBe(5);
  });
  it("reads how someone is paid, and leaves a locked row alone", () => {
    const { grid } = pasteInto({}, order, { staffId: "a", col: "kind" }, "Daily\t450\nMonth\t1\nnot paid\t", new Set(["b"]));
    expect(grid).toEqual({ a: { ...EMPTY_ROW, kind: "daily", amount: "450" }, c: { ...EMPTY_ROW, kind: "none" } });
  });
  it("counts what is typed and finds rows that can't be saved", () => {
    const bad = { ...EMPTY_ROW, amount: "1000", pf: "900", tax: "200" };
    expect(rowProblem(bad)).toBe("cuts");
    expect(rowProblem({ ...EMPTY_ROW, owed: "500" })).toBe("salary");
    expect(rowProblem({ ...EMPTY_ROW, kind: "none", advance: "500", back: "600" })).toBe("back");
    expect(rowProblem({ ...EMPTY_ROW, kind: "none", owed: "500" })).toBe(null);
    expect(gridTotals({ a: { ...EMPTY_ROW, amount: "32000" }, b: { ...EMPTY_ROW, kind: "daily", amount: "450" }, c: bad }, order)).toEqual({ set: 3, daily: 1, monthly: "33000.00", wrong: 1 });
  });
});

it("earned less deductions is always the net pay", () => {
  const slip = { id: "1", staffId: "s", month: "2026-11", net: "31650.00", earned: "36000.00", pf: "1800.00", esi: "0.00", professionalTax: "150.00", tds: "0.00", advance: "0.00", change: "-2400.00", left: "0.00", held: false, detail: null };
  for (const s of [slip, { ...slip, change: "500.00", net: "34550.00" }]) {
    expect(slipFigure(s, "earned") - slipFigure(s, "cuts")).toBe(slipFigure(s, "net"));
    expect(slipFigure(s, "cuts") >= 0n).toBe(true);
  }
});

describe("last month's pay beside a usual month", () => {
  const row = { ...EMPTY_ROW, amount: "32000", pf: "1800", tax: "150" };
  it("compares only a monthly salary with a figure to compare", () => {
    expect(lastCheck(row).state).toBe("none");
    expect(lastCheck({ ...row, last: "30050" }).state).toBe("same");
    expect(lastCheck({ ...row, kind: "daily", last: "9000" }).state).toBe("none");
  });
  it("a reason answers that difference only", () => {
    const open = lastCheck({ ...row, last: "29000" });
    expect(open).toEqual({ state: "open", diff: BigInt(105000) });
    const answered = { ...row, last: "29000", why: reasonFor("A bonus", open.diff) };
    expect(lastCheck(answered).state).toBe("answered");
    expect(reasonOf(answered, open.diff)).toBe("A bonus");
    expect(lastCheck({ ...answered, amount: "33000" }).state).toBe("open");
  });
});
