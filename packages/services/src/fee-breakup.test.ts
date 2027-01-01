import { describe, expect, it } from "vitest";
import { partsFor, planAt, savedBreakups } from "./fee-breakup";

const A = [{ name: "Registration", amount: "500.00" }, { name: "Library", amount: "1000.00" }];
const B = [{ name: "Registration", amount: "700.00" }, { name: "Library", amount: "800.00" }];
const C = [{ name: "Registration", amount: "500.00" }, { name: "Library", amount: "1500.00" }];
const day = (n: number) => `2026-04-0${n}T00:00:00.000Z`;
const names = (parts: { amount: string }[] | null) => parts?.map((p) => p.amount) ?? null;

describe("savedBreakups", () => {
  const once = { frequency: "once", amount: "1500" };
  it("keeps the old one when it changes, and adds nothing when it doesn't", () => {
    const one = savedBreakups([], A, once, day(1));
    expect(one).toHaveLength(1);
    expect(savedBreakups(one, A, once, day(2))).toBe(one);
    expect(savedBreakups(one, undefined, once, day(2))).toBe(one);
    expect(savedBreakups(one, B, once, day(2)).map((v) => v.at)).toEqual([day(1), day(2)]);
  });
  it("refuses parts that don't add up, also when only the price changes", () => {
    expect(() => savedBreakups([], A, { ...once, amount: "1600" }, day(1))).toThrow(/add up/);
    const one = savedBreakups([], A, once, day(1));
    expect(() => savedBreakups(one, undefined, { ...once, amount: "1600" }, day(2))).toThrow(/add up/);
  });
  it("only on a fee charged once; switching to monthly takes it off", () => {
    expect(() => savedBreakups([], A, { frequency: "monthly", amount: "1500" }, day(1))).toThrow(/charged once/);
    const one = savedBreakups([], A, once, day(1));
    expect(savedBreakups(one, undefined, { frequency: "monthly", amount: "1500" }, day(2)).at(-1)!.parts).toEqual([]);
  });
});

describe("partsFor", () => {
  const versions = [{ at: day(2), parts: A }, { at: day(4), parts: B }, { at: day(6), parts: C }];
  const at = (n: number) => new Date(day(n));
  it("a paid fee keeps the breakup it was paid under", () => {
    expect(names(partsFor(versions, 150000n, at(3)))).toEqual(["500.00", "1000.00"]);
    expect(names(partsFor(versions, 150000n, at(5)))).toEqual(["700.00", "800.00"]);
  });
  it("paid before there was a breakup: the first one added later", () => {
    expect(names(partsFor(versions, 150000n, at(1)))).toEqual(["500.00", "1000.00"]);
  });
  it("a due left at the old price finds its own parts, never ones that don't add up", () => {
    expect(names(partsFor(versions, 150000n, null))).toEqual(["700.00", "800.00"]);
    expect(names(partsFor(versions, 200000n, null))).toEqual(["500.00", "1500.00"]);
    expect(partsFor(versions, 160000n, null)).toBeNull();
  });
  it("taken off: unpaid fees print none, older receipts still do", () => {
    const off = [...versions, { at: day(8), parts: [] }];
    expect(partsFor(off, 200000n, null)).toBeNull();
    expect(names(partsFor(off, 200000n, at(7)))).toEqual(["500.00", "1500.00"]);
  });
});

describe("planAt", () => {
  const moves = [{ fromStructureId: "a", toStructureId: "b", startsOn: null, at: day(3), by: null }, { fromStructureId: "b", toStructureId: "c", startsOn: null, at: day(6), by: null }];
  it("the plan in force at that moment", () => {
    expect([null, 1, 4, 7].map((n) => planAt("c", moves, n === null ? null : new Date(day(n))))).toEqual(["c", "a", "b", "c"]);
  });
});
