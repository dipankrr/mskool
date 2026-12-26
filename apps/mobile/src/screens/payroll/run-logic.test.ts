import type { PayMonth, PayPerson, SlipLike } from "./data";
import { counts, draftGroups, draftTotals, fewNames, isDifferent, isStuck, partsOf, runRows, sumParts, totalsOf, usualOf } from "./run-logic";
import type { PayParts, Usual } from "./run-logic";
import { changesOf, usualWords, whyOf } from "./run-words";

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

describe("what a draft's total is made of", () => {
  const total = (p: PayParts) => Object.values(p).reduce((n, x) => n + x, 0n);
  const detail = slip("a").detail!;
  const usual = (over: Partial<Usual> = {}): Usual => ({ net: "34050.00", raisedOn: null, was: null, ...over });
  const pf = { pf: "1800.00", esi: "0.00", professionalTax: "150.00", tds: "0.00", change: "0.00" };
  const plain = slip("a", pf);
  const left = slip("b", { ...pf, advance: "1000.00", net: "18850.00", detail: { ...detail, employed: "24000.00", earnings: [line("Monthly salary", "36000.00"), line("After leaving", "-12000.00"), line("Absent 1 day", "-1200.00"), line("Suspended, half pay", "-600.00"), line("Exam duty", "500.00")], deductions: [line("PF", "1800.00"), line("Professional tax", "150.00"), line("Broken laptop", "900.00"), line("Advance taken back", "1000.00")] } });
  const daily = slip("c", { ...pf, pf: "0.00", professionalTax: "0.00", payKind: "daily", salary: "800.00", days: 20, net: "16000.00", detail: { ...detail, full: "16000.00", employed: "16000.00", earnings: [line("20 days worked", "16000.00")], deductions: [] } });
  const tracked = slip("d", { ...pf, change: "-1000.00", net: "33050.00", detail: null });

  it("adds up to the net pay, person by person and together", () => {
    for (const s of [plain, left, daily, tracked]) expect(total(partsOf(s))).toBe(BigInt(s.net.replace(".", "")));
    const rows = [plain, left, daily, tracked].map((s) => ({ slip: s }));
    expect(total(sumParts(rows))).toBe(totalsOf(rows).net);
    expect(partsOf(left)).toEqual({ salary: 3_600_000n, notHere: -1_200_000n, unpaid: -120_000n, suspended: -60_000n, extra: 50_000n, regular: -295_000n, oneTime: -90_000n });
  });

  it("calls a month different only when it isn't the usual pay", () => {
    expect(isDifferent({ slip: plain }, usual())).toBe(false);
    expect(isDifferent({ slip: left }, usual())).toBe(true);
    expect(isDifferent({ slip: daily }, usual({ net: null }))).toBe(true);
    expect(isDifferent({ slip: plain }, usual({ was: "30000.00" }))).toBe(true);
    expect(isDifferent({ slip: plain }, usual({ net: "36000.00" }))).toBe(true);
    expect(usualWords(plain)).toBe("₹36,000 less PF ₹1,800, tax ₹150");
  });

  it("finds a salary changed on the 1st from the month before", () => {
    const now = month({ usual: [{ staffId: "a", net: "34050.00", raisedOn: null }], draft: { countUnmarked: false, people: [drafted("a", { slip: plain }), drafted("e", { problem: "no_salary", slip: null }), drafted("c", { heldReason: "Bank" })] } });
    const before = month({ added: true, slips: [{ ...slip("a", { salary: "30000.00" }), id: "1" }] });
    expect(usualOf(now).get("a")!.was).toBeNull();
    const found = usualOf(now, before);
    expect(found.get("a")!.was).toBe("30000.00");
    const rows = runRows(now);
    expect(whyOf(rows.find((r) => r.staffId === "a")!, found.get("a"))).toBe("New salary, was ₹30,000");
    const groups = draftGroups(rows, found);
    expect(Object.values(groups).map((g) => g.map((r) => r.staffId))).toEqual([["e"], ["a"], [], ["c"]]);
  });
});
