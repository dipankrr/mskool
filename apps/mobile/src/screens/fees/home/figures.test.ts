import {
  barHeights,
  monthBars,
  percentReceived,
  PREVIOUS,
  ringArcs,
  rupees,
  tallest,
  totals,
} from "./figures";

const bar = (paid: bigint, owed: bigint) => ({ key: "2026-04", paid, owed });

describe("percentReceived", () => {
  it("is null when there is nothing to receive", () => {
    expect(percentReceived("0.00", "0.00")).toBeNull();
  });

  it("only says 100 when nothing is due, and 0 when nothing came in", () => {
    expect(percentReceived("500.00", "0.00")).toBe(100);
    expect(percentReceived("999999.00", "1.00")).toBe(99);
    expect(percentReceived("0.00", "500.00")).toBe(0);
    expect(percentReceived("1.00", "999999.00")).toBe(1);
  });

  it("rounds to the nearest whole percent", () => {
    expect(percentReceived("2.00", "1.00")).toBe(67);
    expect(percentReceived("1.00", "2.00")).toBe(33);
  });
});

describe("ringArcs", () => {
  it("closes the ring when one side is empty", () => {
    expect(ringArcs("10.00", "0.00", 300, 3)).toEqual({ received: 300, due: 0, dueStart: 0 });
    expect(ringArcs("0.00", "10.00", 300, 3)).toEqual({ received: 0, due: 300, dueStart: 0 });
    expect(ringArcs("0.00", "0.00", 300, 3).due).toBe(0);
  });

  it("keeps slivers visible and leaves room for both gaps", () => {
    const arcs = ringArcs("999999.00", "1.00", 300, 3);
    expect(arcs.due).toBeGreaterThanOrEqual(3);
    expect(arcs.received + arcs.due + 6).toBeCloseTo(300);
    expect(arcs.dueStart).toBeCloseTo(arcs.received + 3);
  });
});

describe("monthBars", () => {
  const byMonth = [
    { month: "2026-04", paid: "100.00", owed: "0.00" },
    { month: "2026-05", paid: "0.00", owed: "0.00" },
    { month: "2026-06", paid: "40.00", owed: "60.00" },
    { month: "2026-07", paid: "0.00", owed: "100.00" },
  ];

  it("stops at the current month and leaves out months with no money", () => {
    const bars = monthBars({ byMonth, previous: { amount: "0.00", paid: "0.00" } }, "2026-06");
    expect(bars.map((b) => b.key)).toEqual(["2026-04", "2026-06"]);
  });

  it("puts last session's dues first, even when all of it is paid", () => {
    const bars = monthBars({ byMonth, previous: { amount: "0.00", paid: "25.00" } }, "2026-06");
    expect(bars[0]).toEqual({ key: PREVIOUS, paid: 2500n, owed: 0n });
  });

  it("always adds up: received plus due is out of", () => {
    const bars = monthBars({ byMonth, previous: { amount: "10.00", paid: "5.50" } }, "2026-06");
    expect(totals(bars, "70.00")).toEqual({ received: 14550n, outOf: 21550n });
  });
});

describe("barHeights", () => {
  it("measures against the tallest and never passes the height", () => {
    const bars = [bar(6000n, 4000n), bar(5000n, 0n), bar(9999n, 1n)];
    const most = tallest(bars);
    for (const one of bars) {
      const { paid, owed } = barHeights(one, most, 88);
      expect(paid + owed + (paid && owed ? 2 : 0)).toBeLessThanOrEqual(88);
    }
    expect(barHeights(bars[1]!, most, 88)).toEqual({ paid: 44, owed: 0 });
  });

  it("keeps a small part visible", () => {
    expect(barHeights(bar(9999n, 1n), 10000n, 88).owed).toBe(3);
    expect(barHeights(bar(0n, 1n), 1000000n, 88).owed).toBe(3);
    expect(barHeights(bar(0n, 0n), 0n, 88)).toEqual({ paid: 0, owed: 0 });
  });
});

describe("rupees", () => {
  it("groups the Indian way", () => {
    expect(rupees(1234567800n)).toBe("₹1,23,45,678");
  });
});
