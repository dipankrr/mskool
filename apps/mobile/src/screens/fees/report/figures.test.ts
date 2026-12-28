import { against, bestDay, daysIn, lowestFirst, nearestDay, percentLabel, plus, type ReportClass, type ReportDay } from "./figures";

const day = (date: string, amount: string): ReportDay => ({ date, receipts: 1, ways: [{ mode: "cash", amount }] });
const days = [day("2026-11-02", "100.00"), day("2026-11-10", "300.00"), day("2026-11-29", "50.00")];
const row = (className: string, fees: string, left: string): ReportClass => ({ classId: null, className, fees, left, students: 1, unpaid: 0, owed: left });

describe("the monthly report's figures", () => {
  it("opens on the biggest day and finds the nearest one to a tap", () => {
    expect(bestDay(days)?.date).toBe("2026-11-10");
    expect(bestDay([])).toBeNull();
    expect(nearestDay(days, 0, 30)?.date).toBe("2026-11-02");
    expect(nearestDay(days, 0.4, 30)?.date).toBe("2026-11-10");
    expect(nearestDay(days, 1, 30)?.date).toBe("2026-11-29");
  });

  it("knows how long a month is", () => {
    expect([daysIn("2026-11"), daysIn("2027-02"), daysIn("2028-02"), daysIn("2026-12")]).toEqual([30, 28, 29, 31]);
  });

  it("never says all or nothing when it isn't", () => {
    expect(percentLabel(1n, 1000n)).toBe("<1%");
    expect(percentLabel(999n, 1000n)).toBe("99%");
    expect(percentLabel(1000n, 1000n)).toBe("100%");
    expect(percentLabel(0n, 0n)).toBe("0%");
  });

  it("compares in words, and marks what was added", () => {
    expect(against(500_00n, 200_00n, "October")).toBe("₹300 more than October");
    expect(against(200_00n, 500_00n, "October")).toBe("₹300 less than October");
    expect(against(1n, 1n, "October")).toBe("Same as October");
    expect(plus(5_00n)).toBe("+₹5");
    expect(plus(0n)).toBe("₹0");
  });

  it("puts the least paid class first and one with no fees last", () => {
    const names = lowestFirst([row("A", "0.00", "0.00"), row("B", "100.00", "0.00"), row("C", "100.00", "80.00"), row("D", "100.00", "80.00")]).map((r) => r.className);
    expect(names).toEqual(["C", "D", "B", "A"]);
  });
});
