import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trpc/client", () => ({ trpc: {} }));

import { canBillIn, changeGroups, changeName, firstPeriods, istDay, periodId, placeStep, tickedPrices } from "./logic";

const month = (periodKey: string, dues: number, before: string, after: string) => ({ periodKey, label: periodKey, dues, students: dues, before, after });
const fees = [
  { feeHeadId: "t", name: "Tuition", periods: [month("2026-04", 2, "2000.00", "2400.10"), month("2026-05", 1, "1000.00", "900.20")] },
  { feeHeadId: "l", name: "Lab", periods: [month("2026-04", 1, "100.00", "100.00")] },
];

describe("old prices", () => {
  it("adds up everything, to the paisa, when all are ticked", () => {
    const all = tickedPrices(fees, []);
    expect(all.expected).toEqual({ dues: 4, after: "3400.30" });
    expect(all.before).toBe(310000n);
    expect(all.raises).toBe(true);
    expect(all.periods).toHaveLength(3);
  });
  it("leaves out an unticked month of that fee only", () => {
    const some = tickedPrices(fees, [periodId("t", "2026-04")]);
    expect(some.expected).toEqual({ dues: 2, after: "1000.20" });
    expect(some.raises).toBe(false);
    expect(some.periods).toContainEqual({ feeHeadId: "l", periodKey: "2026-04" });
  });
});

describe("a new class or section", () => {
  const a = { id: "a", name: "8 A", started: true };
  const b = { id: "b", name: "8 B", started: true };
  const current = { id: "a", name: "8 A" };
  it("asks nothing when they aren't billed, or the plan is the same", () => {
    expect(placeStep({ current: null, suggestedId: "b", plans: [a, b] }, true).kind).toBe("none");
    expect(placeStep({ current, suggestedId: "a", plans: [a, b] }, false).kind).toBe("none");
    expect(placeStep({ current, suggestedId: null, plans: [a, b] }, false).kind).toBe("none");
  });
  it("asks when the section has another plan, unless that one hasn't started", () => {
    expect(placeStep({ current, suggestedId: "b", plans: [a, b] }, false)).toMatchObject({ kind: "ask", to: { id: "b" } });
    expect(placeStep({ current, suggestedId: "b", plans: [a, { ...b, started: false }] }, false).kind).toBe("stays");
  });
  it("must move with the class: the suggested plan, the only one, or one they choose", () => {
    const old = { id: "x", name: "7" };
    expect(placeStep({ current: old, suggestedId: "b", plans: [a, b] }, true)).toMatchObject({ kind: "must", planId: "b" });
    expect(placeStep({ current: old, suggestedId: null, plans: [a] }, true)).toMatchObject({ kind: "must", planId: "a" });
    expect(placeStep({ current: old, suggestedId: null, plans: [a, b] }, true)).toMatchObject({ kind: "must", planId: "" });
    expect(placeStep({ current: old, suggestedId: "b", plans: [{ ...b, started: false }] }, true).kind).toBe("blocked");
    expect(placeStep({ current: old, suggestedId: null, plans: [] }, true).kind).toBe("blocked");
  });
});

it("leaves out periods already begun when a fee joins a billing plan", () => {
  const options = [{ key: "a", startDate: "2026-11-01" }, { key: "b", startDate: "2026-12-01" }, { key: "c", startDate: "2027-01-01" }];
  expect(firstPeriods(options, true, "2026-12-01")).toEqual(["c"]);
  expect(firstPeriods(options, false, "2026-12-01")).toEqual(["a", "b", "c"]);
});

it("says a due's month the way people do", () => {
  expect(changeName("Tuition Fee — 2026-08")).toBe("Tuition Fee · August");
  expect(changeName("Exam Fee — Term 1")).toBe("Exam Fee · Term 1");
  expect(changeName("Annual Fee")).toBe("Annual Fee");
});

it("groups what changes and drops empty groups", () => {
  const row = { name: "x", paid: "0.00" };
  const groups = changeGroups([
    { ...row, kind: "kept", was: "1000.00", now: null },
    { ...row, kind: "price", was: "1000.00", now: "1500.00" },
    { ...row, kind: "price", was: "1000.00", now: "1500.00" },
  ]);
  expect(groups.map((g) => [g.kind, g.rows.length, g.was, g.now])).toEqual([["price", 2, 200000n, 300000n], ["kept", 1, 100000n, 0n]]);
});

it("knows a session that can still be billed, and the Indian day of a change", () => {
  expect(canBillIn({ status: "active" })).toBe(true);
  expect(canBillIn({ status: "closing" })).toBe(false);
  expect(canBillIn(null)).toBe(false);
  expect(istDay("2026-12-23T20:00:00.000Z")).toBe("2026-12-24");
});
