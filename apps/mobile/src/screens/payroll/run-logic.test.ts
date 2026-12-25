import type { PayMonth, PayPerson, SlipLike } from "./data";
import { counts, draftTotals, fewNames, isStuck, runRows, totalsOf } from "./run-logic";
import { changesOf, whyOf } from "./run-words";

// Its module reaches the API client, which a plain test can't load.
jest.mock("../staff-days/data", () => ({ dayShort: (iso: string) => iso }));

const line = (label: string, amount: string) => ({ label, note: null, amount });
const slip = (staffId: string, over: Partial<SlipLike> = {}): SlipLike =>
  ({
    staffId,
    month: "2026-11",
    payKind: "monthly",
    salary: "36000.00",
    earned: "36000.00",
    advance: "0.00",
    net: "34050.00",
    paid: "0.00",
    left: "34050.00",
    held: false,
    heldReason: null,
    days: 30,
    detail: { full: "36000.00", employed: "36000.00", earnings: [line("Monthly salary", "36000.00")], deductions: [line("PF", "1800.00"), line("Professional tax", "150.00")], worked: 18, paidLeave: 0, late: 0, unpaid: 0, notEmployed: 0, strip: null },
    ...over,
  }) as SlipLike;
const absent = (id: string) => {
  const s = slip(id, { net: "31650.00", left: "31650.00" });
  return { ...s, detail: { ...s.detail!, unpaid: 2, earnings: [line("Monthly salary", "36000.00"), line("Absent 2 days", "-2400.00")] } } as SlipLike;
};
const drafted = (staffId: string, over: Record<string, unknown> = {}) => ({ staffId, problem: null, slip: slip(staffId), short: null, rate: null, maxDays: null, unmarked: [], heldReason: null, typedDays: null, suspendedPay: null, advanceTyped: null, advanceOwed: "0.00", lines: [], ...over });
const people = ["a", "b", "c", "d", "e"].map((id) => ({ staffId: id, name: `${id.toUpperCase()} Roy`, leftOn: null, joinedOn: null }) as unknown as PayPerson);
const month = (over: Record<string, unknown>) => ({ added: false, slips: [], people, draft: { countUnmarked: false, people: [] }, ...over }) as unknown as PayMonth;

describe("a full month on the phone", () => {
  const draft = {
    countUnmarked: false,
    people: [drafted("a"), drafted("b", { slip: absent("b") }), drafted("c", { heldReason: "Bank details" }), drafted("d", { unmarked: ["2026-11-20"] }), drafted("e", { problem: "no_salary", slip: null })],
  };

  it("puts people to fix first, then changes, and lets full months sink", () => {
    const rows = runRows(month({ draft }));
    expect(rows.map((r) => [r.staffId, r.state])).toEqual([
      ["e", "no_salary"],
      ["d", "unmarked"],
      ["c", "held"],
      ["b", "changed"],
      ["a", "ready"],
    ]);
    expect(rows.filter((r) => isStuck(r.state)).map((r) => r.staffId)).toEqual(["e"]);
  });

  it("totals everyone but those on hold or stuck, the same on home and in the month", () => {
    const totals = totalsOf(runRows(month({ draft })).filter((r) => counts(r, false)));
    expect(totals).toMatchObject({ people: 3, gross: 10_560_000n, cuts: 585_000n, net: 9_975_000n });
    expect(draftTotals(draft as never)).toEqual(totals);
  });

  it("says in a few words why pay isn't the usual", () => {
    const rows = runRows(month({ draft }));
    const why = Object.fromEntries(rows.map((r) => [r.staffId, whyOf(r)]));
    expect(why).toEqual({ a: "Full month", b: "Absent 2 days −\u2060₹2,400", c: "On hold: Bank details", d: "1 day not marked", e: "Set a salary" });
  });

  it("skips every salary line when a raise splits the month", () => {
    const detail = { ...slip("a").detail!, full: "31500.00", earnings: [line("Salary ₹30,000", "15000.00"), line("Salary ₹33,000", "16500.00"), line("Half day", "-550.00")] };
    expect(changesOf(detail).map((l) => l.label)).toEqual(["Half day"]);
  });

  it("once final, a person left out is first and never in the total", () => {
    const rows = runRows(month({ added: true, slips: [{ ...slip("a"), id: "1" }], draft: { countUnmarked: false, people: [drafted("b")] } }));
    expect(rows.map((r) => r.state)).toEqual(["notFinal", "slip"]);
    expect(rows.some((r) => isStuck(r.state))).toBe(false);
    expect(totalsOf(rows.filter((r) => counts(r, true))).people).toBe(1);
  });
});

it("names a few people and counts the rest", () => {
  expect(fewNames(["Neha Gupta"])).toEqual({ names: "Neha", more: 0 });
  expect(fewNames(["Neha Gupta", "Arjun Sen", "Mou Saha"])).toEqual({ names: "Neha, Arjun and Mou", more: 0 });
  expect(fewNames(["Neha Gupta", "Arjun Sen", "Mou Saha", "Imran Sheikh"])).toEqual({ names: "Neha, Arjun", more: 2 });
});
