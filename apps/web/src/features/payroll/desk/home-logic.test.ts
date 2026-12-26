import { describe, expect, it } from "vitest";

import type { DraftPerson, PayPerson, PayrollHome, PaySlip } from "./data";
import { chartMonths, draftDiff, homeMonths, leadMonth, shortAmount, topRows, type Soon } from "./home-logic";
import { sum } from "./logic";

const person = (staffId: string, more: Partial<PayPerson> = {}): PayPerson => ({ staffId, name: staffId, employeeCode: staffId, designation: null, teaching: false, joinedOn: null, leftOn: null, suspended: false, isMe: false, ...more });

type Parts = { full?: number; part?: number; days?: number; change?: number; reason?: string; pf?: number; advance?: number; unpaid?: number; paid?: number; held?: boolean };
/** A slip built up the way the server builds it, so net always follows from its lines. */
function slip(staffId: string, month: string, { full = 20000, part = 0, days = 0, change = 0, reason, pf = 0, advance = 0, unpaid = 0, paid = 0, held = false }: Parts = {}): PaySlip {
  const rs = (n: number) => `${n}.00`;
  const net = full + part + days + change - pf - advance;
  return {
    id: `${staffId}-${month}`, staffId, month, payKind: "monthly", salary: rs(full), days: 30, daysInMonth: 30, earned: rs(full + part + days),
    pf: rs(pf), esi: "0.00", professionalTax: "0.00", tds: "0.00", advance: rs(advance), change: rs(change), changeReason: reason ?? null, net: rs(net), paid: rs(paid), left: rs(net - paid), held, heldReason: held ? "Papers" : null,
    detail: {
      full: rs(full), employed: rs(full + part), worked: null, paidLeave: null, late: null, unpaid, notEmployed: 0, strip: null,
      earnings: [{ label: "Pay", note: null, amount: rs(full + part + days + Math.max(change, 0)) }],
      deductions: [{ label: "Cuts", note: null, amount: rs(pf + advance - Math.min(change, 0)) }],
    },
  };
}
const drafted = (staffId: string, parts: Parts | null, more: Partial<DraftPerson> = {}): DraftPerson => ({
  staffId, problem: null, slip: parts ? slip(staffId, "2026-12", parts) : null, short: null, second: null, rate: null, maxDays: null, unmarked: [], heldReason: null, typedDays: null, suspendedPay: null, advanceTyped: null, advanceOwed: "0.00", lines: [], ...more,
});
function draftOf(people: DraftPerson[], more: Partial<NonNullable<PayrollHome["draft"]>> = {}): NonNullable<PayrollHome["draft"]> {
  const going = people.filter((p) => p.slip && !p.problem && !p.heldReason);
  return { month: "2026-12", opensOn: "2026-12-31", open: false, unpaidFrom: "typed", countUnmarked: false, unmarked: [], people, toFix: 0, ready: going.length, net: `${sum(going.map((p) => p.slip!.net)) / 100n}.00`, ...more };
}
const latestOf = (more: Partial<NonNullable<PayrollHome["latest"]>> = {}): NonNullable<PayrollHome["latest"]> => ({ month: "2026-11", net: "1000.00", paid: "400.00", people: 2, paidPeople: 1, way: "full", held: 0, leftOut: 0, waiting: [], ...more });
const soon: Soon = { month: "2026-12", dueOn: "2027-01-01", net: 100n, ready: 1, rest: 0 };

describe("the draft against the month before", () => {
  const before = [
    slip("raised", "2026-11"), slip("absent", "2026-11"), slip("advance", "2026-11"), slip("extra", "2026-11", { change: 500, reason: "Exam duty" }), slip("same", "2026-11"),
    slip("left", "2026-11"), slip("goneBefore", "2026-11"), slip("stopped", "2026-11"), slip("heldNow", "2026-11"), slip("heldThen", "2026-11", { held: true }), slip("mixed", "2026-11", { pf: 1800 }),
  ];
  const draft = draftOf([
    drafted("raised", { full: 23000 }), drafted("absent", { days: -1290, unpaid: 2 }), drafted("advance", { advance: 3000 }), drafted("extra", {}), drafted("same", {}), drafted("goneBefore", { full: 0, change: 500, reason: "Exam duty" }),
    drafted("stopped", null, { problem: "suspended" }), drafted("heldNow", {}, { heldReason: "Papers" }), drafted("heldThen", {}), drafted("mixed", { full: 25000, pf: 1800, change: 700, reason: "Bonus" }),
    drafted("new", { full: 15000, part: -7000 }), drafted("noSalary", null, { problem: "no_salary" }), drafted("short", { full: 100, days: -100 }, { problem: "short" }),
  ]);
  const ids = [...new Set([...before.map((s) => s.staffId), ...draft.people.map((p) => p.staffId)])];
  const people = ids.map((id) => person(id, id === "left" || id === "goneBefore" ? { leftOn: "2026-11-20" } : id === "new" ? { joinedOn: "2026-12-15" } : {}));
  const diff = draftDiff({ slips: before, draft, people })!;
  const why = (id: string) => diff.rows.find((r) => r.staffId === id)?.reasons;

  it("adds up to the difference exactly, however many are shown", () => {
    const counted = before.filter((s) => !s.held);
    expect(diff.total).toBe(sum([draft.net]) - sum(counted.map((s) => s.net)));
    for (let show = 0; show <= diff.rows.length; show++) {
      const { shown, more, rest } = topRows(diff.rows, show);
      expect(shown.reduce((n, r) => n + r.delta, 0n) + rest).toBe(diff.total);
      expect(shown.length + more).toBe(diff.rows.length);
    }
  });
  it("puts the biggest first and leaves out who didn't change", () => {
    const sizes = diff.rows.map((r) => (r.delta < 0n ? -r.delta : r.delta));
    expect(sizes).toEqual([...sizes].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)));
    expect(why("same")).toBeUndefined();
    expect(why("noSalary")).toBeUndefined();
    expect(diff.undecided).toBe(3);
  });
  it("gives a reason only from the lines on record", () => {
    expect(why("raised")).toEqual([{ key: "salary" }]);
    expect(why("absent")).toEqual([{ key: "unpaidMore" }]);
    expect(why("advance")).toEqual([{ key: "advanceMore" }]);
    expect(why("extra")).toEqual([{ key: "extraBefore", text: "Exam duty" }]);
    expect(why("mixed")).toEqual([{ key: "salary" }, { key: "extraNow", text: "Bonus" }]);
    expect([why("left"), why("stopped"), why("heldNow"), why("heldThen"), why("new")]).toEqual([[{ key: "left" }], [{ key: "suspended" }], [{ key: "held" }], [{ key: "wasHeld" }], [{ key: "joined" }]]);
    expect(why("goneBefore")).toEqual([{ key: "left" }]);
    const tracked = before.map((s) => ({ ...s, detail: null }));
    expect(draftDiff({ slips: tracked, draft, people })!.rows.find((r) => r.staffId === "raised")?.reasons).toEqual([]);
  });
  it("counts somebody with no name in the rest, never on a row", () => {
    const rows = draftDiff({ slips: before, draft, people: people.filter((p) => p.staffId !== "left") })!.rows;
    const { shown, more, rest } = topRows(rows, 50);
    expect(shown.every((r) => r.person)).toBe(true);
    expect([more, rest]).toEqual([1, -2_000_000n]);
  });
  it("says nothing without the month before, or when the parts don't make the total", () => {
    expect(draftDiff({ slips: [slip("same", "2026-10")], draft, people })).toBeNull();
    expect(draftDiff({ slips: before, draft: { ...draft, net: "1.00" }, people })).toBeNull();
  });
});

describe("the months", () => {
  const home = (more: Partial<PayrollHome> = {}) => ({ year: 2026, years: [2025, 2026], slips: [slip("a", "2026-10", { paid: 20000 }), slip("a", "2026-11", { paid: 5000 }), slip("b", "2026-10", { held: true })], latest: latestOf(), draft: null, ...more });

  it("opens on the month being paid, then on the draft", () => {
    const draft = draftOf([]);
    expect(leadMonth({ latest: latestOf(), draft }, null)).toBe("2026-11");
    expect(leadMonth({ latest: latestOf(), draft: { ...draft, open: true } }, null)).toBe("2026-12");
    expect(leadMonth({ latest: latestOf({ paid: "1000.00" }), draft }, null)).toBe("2026-12");
    expect(leadMonth({ latest: latestOf({ paid: "1000.00", leftOut: 1 }), draft }, null)).toBe("2026-11");
    expect(leadMonth({ latest: latestOf({ paid: "1000.00" }), draft: null }, soon)).toBe("2026-11");
    expect(leadMonth({ latest: null, draft: null }, soon)).toBe("2026-12");
  });
  it("leaves held people out of a month's sums, and takes the newest month from the server", () => {
    const { bars } = homeMonths(home(), soon);
    expect(bars.map((b) => [b.month, b.kind, b.net, b.paid, b.held])).toEqual([["2026-10", "final", 2_000_000n, 2_000_000n, 1], ["2026-11", "final", 100_000n, 40_000n, 0], ["2026-12", "soon", 100n, 0n, 0]]);
  });
  it("shows an earlier year alone, and keeps March beside April", () => {
    const old = homeMonths(home({ year: 2025, slips: [slip("a", "2025-12")] }), soon);
    expect([old.bars.map((b) => b.month), old.now.map((b) => b.month)]).toEqual([["2025-12"], ["2026-11", "2026-12"]]);
    const april = homeMonths(home({ year: 2027, years: [2026, 2027], slips: [], latest: latestOf({ month: "2027-03" }) }), { ...soon, month: "2027-04" });
    expect(april.bars.map((b) => b.month)).toEqual(["2027-03", "2027-04"]);
    expect(april.bars[0]!.earned).toBeNull();
  });
  it("gives one or two bars some of the year around them", () => {
    expect(chartMonths(["2026-11", "2026-12"], 2026)).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(chartMonths(["2026-04"], 2026)).toHaveLength(6);
    expect(chartMonths(["2027-03", "2027-04"], 2027)[0]).toBe("2027-03");
    expect(chartMonths([], 2026)).toHaveLength(6);
  });
  it("shortens lakhs and crores only", () => {
    expect([9_999_900n, 34_350_000n, 10_000_000n, 1_234_567_800n].map(shortAmount)).toEqual([null, { value: "3.44", unit: "lakh" }, { value: "1.00", unit: "lakh" }, { value: "1.23", unit: "crore" }]);
  });
});
