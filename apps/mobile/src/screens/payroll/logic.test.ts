import { EMPTY_ROW, lastCheck, reasonFor, reasonOf, digitsOnly, dueDate, monthsOfYear, monthsToReturn, normalPay, noteLine, payForDays, paise, readHalves, rowIsSet, rowProblem, shiftMonth, spread, usualOf } from "./logic";
import type { PayTarget } from "./logic";

const target = (id: string, left: string): PayTarget => ({ kind: "month", id, staffId: "s", name: "Bimal", month: "2026-11", left });

describe("sharing one payment", () => {
  it("pays the oldest first and stops when the money is used up", () => {
    const parts = spread([target("a", "7000.00"), target("b", "28050.00")], paise("10000"));
    expect(parts.map((p) => [p.target.id, p.amount])).toEqual([["a", 700_000n], ["b", 300_000n]]);
  });
  it("never gives more than is owed", () => {
    expect(spread([target("a", "500.50")], paise("900")).map((p) => p.amount)).toEqual([50_050n]);
    expect(spread([target("a", "500")], 0n)).toEqual([]);
  });
});

describe("pay", () => {
  const slip = { payKind: "monthly", salary: "30000", earned: "30000", pf: "1800", esi: "0", professionalTax: "150", tds: "0" };
  it("takes the cuts and the advance off, and never goes below zero", () => {
    expect(normalPay(slip, null, "0")).toBe(paise("28050"));
    expect(normalPay(slip, null, "3000")).toBe(paise("25050"));
    expect(normalPay({ ...slip, earned: "1000" }, null, "0")).toBe(0n);
  });
  it("pays a daily person by halves", () => {
    expect(payForDays("600", 26.5)).toBe(paise("15900"));
    expect(normalPay({ ...slip, payKind: "daily", salary: "600", pf: "0", professionalTax: "0" }, 26.5, "0")).toBe(paise("15900"));
    expect([readHalves("18½", 30), readHalves("18.5", 30), readHalves("31", 30), readHalves("1.2", 30), readHalves("", 30)]).toEqual([18.5, 18.5, null, null, null]);
  });
  it("counts the months an advance takes to come back, the last one part full", () => {
    expect(monthsToReturn(paise("6000"), paise("1000"))).toBe(6);
    expect(monthsToReturn(paise("6500"), paise("1000"))).toBe(7);
    expect(monthsToReturn(paise("6000"), 0n)).toBe(0);
  });
});

describe("typing and reading", () => {
  it("keeps rupees only", () => {
    expect([digitsOnly("₹12,000"), digitsOnly("12000.50"), digitsOnly("007")]).toEqual(["12000", "12000", "7"]);
  });
  it("walks months over a year end", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(dueDate("2026-12", 5)).toBe("2027-01-05");
    expect(monthsOfYear(2026).at(-1)).toBe("2027-03");
  });
  it("starts a line of notes like a sentence", () => {
    expect(noteLine([null, "advance taken back", "2 days absent"])).toBe("Advance taken back, 2 days absent");
    expect(noteLine([null, ""])).toBeNull();
  });
});

describe("setting up", () => {
  const row = (over: Partial<typeof EMPTY_ROW>) => ({ ...EMPTY_ROW, ...over });
  it("knows a finished person", () => {
    expect([rowIsSet(undefined), rowIsSet(EMPTY_ROW), rowIsSet(row({ amount: "12000" })), rowIsSet(row({ kind: "none" }))]).toEqual([false, false, true, true]);
    expect(usualOf(row({ amount: "12000", tax: "110" }))).toBe(paise("11890"));
  });
  it("names what is wrong", () => {
    expect(rowProblem(row({ amount: "1000", pf: "900", tax: "200" }))).toBe("cuts");
    expect(rowProblem(row({ amount: "12000", advance: "500", back: "600" }))).toBe("back");
    expect(rowProblem(row({ owed: "2000" }))).toBe("salary");
    expect(rowProblem(row({ amount: "12000", advance: "3000", back: "1000" }))).toBeNull();
  });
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
