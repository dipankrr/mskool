import { describe, expect, it } from "vitest";

import type { PayMonth, PayPerson, SlipLike } from "./data";
import { readDays, slipFigure } from "./logic";
import { counts, figuresOf, runRows, statusOf, totalsOf } from "./run-logic";

const line = (label: string, amount: string) => ({ label, note: null, amount });
const slip = (staffId: string, over: Partial<SlipLike> = {}): SlipLike =>
  ({
    staffId,
    month: "2026-11",
    payKind: "monthly",
    salary: "36000.00",
    earned: "33600.00",
    pf: "1800.00",
    esi: "0.00",
    professionalTax: "150.00",
    tds: "0.00",
    advance: "0.00",
    change: "0.00",
    changeReason: null,
    net: "31650.00",
    paid: "0.00",
    left: "31650.00",
    held: false,
    heldReason: null,
    days: 30,
    daysInMonth: 30,
    detail: { full: "36000.00", employed: "36000.00", earnings: [line("Monthly salary", "36000.00"), line("Absent 2 days", "-2400.00")], deductions: [line("PF", "1800.00"), line("Professional tax", "150.00")], worked: 17, paidLeave: 0, late: 1, unpaid: 1.5, notEmployed: 0, strip: null },
    ...over,
  }) as SlipLike;
const drafted = (staffId: string, over: Record<string, unknown> = {}) => ({ staffId, problem: null, slip: slip(staffId), short: null, rate: null, maxDays: null, unmarked: [], heldReason: null, typedDays: null, suspendedPay: null, advanceTyped: null, advanceOwed: "0.00", lines: [], ...over });
const people = new Map(["a", "b", "c", "d"].map((id) => [id, { staffId: id, name: id.toUpperCase() } as PayPerson]));
const month = (over: Record<string, unknown>) => ({ added: false, slips: [], draft: { countUnmarked: false, people: [] }, ...over }) as unknown as PayMonth;

describe("a full month's rows", () => {
  it("splits a slip into salary, what changed it, what was cut and what is paid", () => {
    expect(figuresOf(slip("a"))).toEqual({ full: 3_600_000n, gross: 3_360_000n, change: -240_000n, cuts: 195_000n, net: 3_165_000n });
    expect(slipFigure(slip("a"), "cuts")).toBe(195_000n);
    // Unpaid days add up in halves.
    expect(slipFigure(slip("a"), "unpaid")).toBe(3n);
  });

  it("a draft counts everyone but those on hold, stuck, or with more cut than earned", () => {
    const data = month({
      draft: { countUnmarked: false, people: [drafted("d", { unmarked: ["2026-11-20"] }), drafted("a"), drafted("b", { heldReason: "Bank details" }), drafted("c", { problem: "short", short: "200.00" })] },
    });
    const rows = runRows(data, people);
    expect(rows.map((r) => r.staffId)).toEqual(["a", "b", "c", "d"]);
    expect(rows.map((r) => statusOf(r, data, data.draft).kind)).toEqual(["ready", "held", "short", "unmarked"]);
    expect(totalsOf(rows.filter((r) => counts(r, false)))).toMatchObject({ people: 2, net: 6_330_000n });
    expect(statusOf(rows[3]!, data, { countUnmarked: true }).kind).toBe("ready");
  });

  it("once final, someone left out or on hold is listed but never in the total", () => {
    const data = month({ added: true, slips: [{ ...slip("a"), id: "1" }, { ...slip("b", { held: true, heldReason: null }), id: "2" }], draft: { countUnmarked: false, people: [drafted("c")] } });
    const rows = runRows(data, people);
    expect(rows.map((r) => statusOf(r, data, data.draft).kind)).toEqual(["slip", "held", "notFinal"]);
    expect(totalsOf(rows.filter((r) => counts(r, true))).people).toBe(1);
  });
});

it("reads days in halves, and nothing else", () => {
  expect(["0", "2", "1.5", ".5", "18.0"].map((t) => readDays(t, 30))).toEqual([0, 2, 1.5, 0.5, 18]);
  expect(["", "1.2", "31", "-1", "two"].map((t) => readDays(t, 30))).toEqual([null, null, null, null, null]);
});
