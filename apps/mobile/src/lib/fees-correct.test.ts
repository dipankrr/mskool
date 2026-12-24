import {
  changeLine,
  changeName,
  enrollmentFeeStep,
  periodKeyOf,
  startLabel,
  tickedPrices,
  type PlanChoices,
} from "./fees-correct";

const period = (periodKey: string, dues: number, before: string, after: string) => ({
  periodKey,
  label: periodKey,
  dues,
  students: dues,
  before,
  after,
});
const fees = [
  {
    feeHeadId: "h1",
    name: "Tuition",
    periods: [period("2026-04", 2, "2000.10", "1800.20"), period("2026-05", 3, "3000.00", "3300.10")],
  },
];

describe("tickedPrices", () => {
  it("adds in paise and always sends two decimals", () => {
    expect(tickedPrices(fees, new Set())).toMatchObject({ dues: 5, before: "5000.10", after: "5100.30", raises: true });
  });
  it("asks about a raise only for a ticked month that goes up", () => {
    const ticked = tickedPrices(fees, new Set([periodKeyOf("h1", "2026-05")]));
    expect(ticked).toMatchObject({ dues: 2, after: "1800.20", raises: false });
    expect(ticked.periods).toEqual([{ feeHeadId: "h1", periodKey: "2026-04" }]);
  });
  it("sees a raise even when the total goes down", () => {
    const mixed = [{ ...fees[0]!, periods: [period("a", 1, "100.00", "110.00"), period("b", 1, "100.00", "50.00")] }];
    expect(tickedPrices(mixed, new Set()).raises).toBe(true);
  });
});

describe("words for a move", () => {
  it("names the start", () => {
    expect(startLabel({ startsOn: null, day: "2026-04-01" })).toBe("The whole session");
    expect(startLabel({ startsOn: "2026-08-01", day: "2026-08-01" })).toBe("From August");
    expect(startLabel({ startsOn: "2026-08-15", day: "2026-08-15" })).toBe("From 15 Aug 2026");
  });
  it("names a due without a dash", () => {
    expect(changeName("Tuition Fee — 2026-04")).toBe("Tuition Fee · April 2026");
    expect(changeName("Annual Fee — once")).toBe("Annual Fee");
  });
  it("says how far a kept due is from the new plan", () => {
    const kept = { name: "x", kind: "kept" as const, was: "1000.00", paid: "1000.00" };
    expect(changeLine({ ...kept, now: "1500.00" }).detail).toBe("Paid ₹1,000 · New plan is ₹500 more");
    expect(changeLine({ ...kept, now: "800.00" }).detail).toBe("Paid ₹1,000 · New plan is ₹200 less");
    expect(changeLine({ ...kept, now: null }).detail).toBe("Paid ₹1,000 · Not in the new plan");
  });
});

describe("enrollmentFeeStep", () => {
  const a = { id: "a", name: "A", started: true };
  const b = { id: "b", name: "B", started: true };
  const c = { id: "c", name: "C", started: false };
  const choices = (over: Partial<PlanChoices>): PlanChoices => ({
    current: { id: "a", name: "A" },
    suggestedId: "b",
    plans: [a, b],
    ...over,
  });

  it("asks nothing when not billed or on the same plan", () => {
    expect(enrollmentFeeStep(choices({ current: null }), true).kind).toBe("none");
    expect(enrollmentFeeStep(choices({ suggestedId: "a" }), false).kind).toBe("none");
    expect(enrollmentFeeStep(choices({ suggestedId: null }), false).kind).toBe("none");
  });
  it("asks on a section with another plan, and stays when that plan hasn't started", () => {
    expect(enrollmentFeeStep(choices({}), false)).toMatchObject({ kind: "choose", planId: "b" });
    expect(enrollmentFeeStep(choices({ suggestedId: "c", plans: [a, c] }), false).kind).toBe("stay");
  });
  it("moves the fees with a corrected class", () => {
    expect(enrollmentFeeStep(choices({ plans: [b, c] }), true)).toEqual({ kind: "must", planId: "b", plans: [b] });
    expect(enrollmentFeeStep(choices({ plans: [c], suggestedId: "c" }), true).kind).toBe("blocked");
    expect(enrollmentFeeStep(choices({ plans: [], suggestedId: null }), true).kind).toBe("blocked");
  });
  it("lets staff pick when the class doesn't say which plan", () => {
    const d = { id: "d", name: "D", started: true };
    expect(enrollmentFeeStep(choices({ plans: [b, d], suggestedId: null }), true)).toEqual({
      kind: "must",
      planId: null,
      plans: [b, d],
    });
  });
});
