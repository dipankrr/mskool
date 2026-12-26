import { describe, expect, it } from "vitest";

import type { PayMonth, PayPerson, SlipLike } from "./data";
import { readDays, slipFigure } from "./logic";
import { addedOf, counts, cutsOf, dayCount, figuresOf, groupOf, isDifferent, runRows, statusOf, sumsOf, totalsOf, type Before, type RunRow } from "./run-logic";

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

describe("what a month's pay is made of", () => {
  const detail = (full: string, employed: string, earnings: [string, string][], deductions: [string, string][] = []): SlipLike["detail"] => ({ ...slip("x").detail!, full, employed, earnings: earnings.map(([l, a]) => line(l, a)), deductions: deductions.map(([l, a]) => line(l, a)) });
  const plain = { pf: "0.00", professionalTax: "0.00" };
  const row = (s: SlipLike, over: Partial<PayPerson> = {}): RunRow => ({ staffId: s.staffId, person: { staffId: s.staffId, name: s.staffId, joinedOn: null, leftOn: null, ...over } as PayPerson, slip: s, draft: null, held: null });
  const usual = (net: string | null, raisedOn: string | null = null) => ({ net, raisedOn });

  const raised = slip("raised", {
    ...plain,
    salary: "30000.00",
    net: "26000.00",
    advance: "2000.00",
    detail: detail("28500.00", "28500.00", [["Salary ₹27,000", "13500.00"], ["Salary ₹30,000", "15000.00"], ["Suspended, half pay", "-1000.00"], ["Festival bonus", "1000.00"]], [["Advance taken back", "2000.00"], ["Broken projector", "500.00"]]),
  });
  const joined = slip("joined", { ...plain, net: "14000.00", detail: detail("30000.00", "15000.00", [["Monthly salary", "30000.00"], ["Before joining", "-15000.00"], ["Absent 1 day", "-500.00"], ["Unpaid leave, 1 day", "-500.00"]]) });

  it("tells a second salary in the month from an amount added to it", () => {
    expect(addedOf(raised)).toEqual([
      { kind: "suspended", label: "Suspended, half pay", amount: -100_000n },
      { kind: "own", label: "Festival bonus", amount: 100_000n },
    ]);
    expect(cutsOf(raised).map((p) => p.kind)).toEqual(["advance", "own"]);
    // Absent days and unpaid leave are one reason.
    expect(addedOf(joined).map((p) => [p.kind, p.amount])).toEqual([["joined", -1_500_000n], ["unpaid", -100_000n]]);
  });

  it("an amount typed for somebody with no salary this month is all added", () => {
    const only = slip("only", { ...plain, net: "633.00", detail: detail("0.00", "0.00", [["November days corrected", "633.00"]]) });
    expect(sumsOf([row(only)])).toEqual([{ key: "salaries", amount: 0n }, { key: "extra", amount: 63_300n }]);
  });

  it("the lines beside the list add up to its total, exactly", () => {
    const rows = [slip("a"), raised, joined, slip("t", { ...plain, detail: null, earned: "9000.00", net: "8000.00", pf: "600.00" })].map((s) => row(s));
    const sums = sumsOf(rows);
    const t = totalsOf(rows);
    expect(sums.reduce((n, l) => n + l.amount, 0n)).toBe(t.net);
    expect(Object.fromEntries(sums.map((l) => [l.key, l.amount]))).toEqual({ salaries: t.full, notHere: -1_500_000n, suspended: -100_000n, unpaid: -340_000n, extra: 100_000n, pf: -240_000n, professionalTax: -15_000n, advance: -200_000n, other: -90_000n });
    for (const { slip: s } of rows.slice(0, 3)) {
      expect(addedOf(s!).reduce((n, p) => n + p.amount, 0n)).toBe(figuresOf(s!).change);
      expect(cutsOf(s!).reduce((n, p) => n + p.amount, 0n)).toBe(figuresOf(s!).cuts);
    }
  });

  it("PF and tax alone are a usual month; anything else is a difference", () => {
    const same = slip("s", { net: "34050.00", detail: detail("36000.00", "36000.00", [["Monthly salary", "36000.00"]], [["PF", "1800.00"], ["Professional tax", "150.00"]]) });
    const before: Before = { payKind: "monthly", salary: "36000.00", days: 31 };
    const is = (r: RunRow, u = usual("34050.00"), b: Before | null = before) => isDifferent(r, "2026-11", u, b ?? undefined);
    expect(is(row(same))).toBe(false);
    expect(is(row(same), usual("34050.00"), null)).toBe(false);
    expect(is(row(same), usual("34050.00", "2026-11-10"))).toBe(true);
    expect(is(row(same), usual("34050.00"), { ...before, salary: "34000.00" })).toBe(true);
    expect(is(row(same, { leftOn: "2026-11-30" }))).toBe(true);
    expect(is(row(same, { joinedOn: "2026-10-30" }))).toBe(false);
    expect(is(row(slip("a")))).toBe(true);
    expect(is(row(raised))).toBe(true);
    // A bonus and a cut of the same size still show.
    expect(is(row({ ...same, detail: detail("36000.00", "36000.00", [["Monthly salary", "36000.00"], ["Absent 1 day", "-1200.00"], ["Bonus", "1200.00"]]) }))).toBe(true);
  });

  it("paid by the day: the same days as last month is a usual month", () => {
    const daily = slip("d", { ...plain, payKind: "daily", salary: "500.00", days: 20, net: "10000.00", detail: detail("10000.00", "10000.00", [["20 days worked", "10000.00"]]) });
    const is = (b?: Before) => isDifferent(row(daily), "2026-11", usual(null), b);
    expect(is({ payKind: "daily", salary: "500.00", days: 20 })).toBe(false);
    expect(is({ payKind: "daily", salary: "500.00", days: 22 })).toBe(true);
    expect(is()).toBe(true);
  });

  it("lists everyone in exactly one group", () => {
    const draft = (over: Record<string, unknown>) => ({ ...row(slip("a")), draft: drafted("a", over) as unknown as RunRow["draft"] });
    expect(groupOf(draft({ problem: "short" }), false, true)).toBe("fix");
    expect(groupOf({ ...draft({ problem: "short" }), held: "Bank" }, false, true)).toBe("held");
    expect([groupOf(draft({}), false, true), groupOf(draft({}), false, false)]).toEqual(["different", "same"]);
    expect(groupOf(draft({}), true, false)).toBe("notFinal");
    expect(groupOf(row(slip("a")), true, false)).toBe("toPay");
    expect(groupOf(row(slip("a", { left: "0.00", paid: "31650.00" })), true, false)).toBe("paid");
    expect(groupOf(row(slip("a", { net: "0.00", left: "0.00" })), true, false)).toBe("none");
  });

  it("writes half days short", () => {
    expect([0, 0.5, 2, 2.5].map(dayCount)).toEqual(["0", "½", "2", "2½"]);
  });
});
