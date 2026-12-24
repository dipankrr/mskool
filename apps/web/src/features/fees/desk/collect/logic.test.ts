import { describe, expect, it } from "vitest";

import { allocate, keysCovering, parseRupees, quickAmounts, sum, typedRupees, type Group, type Item } from "./logic";

const item = (id: string, rupees: number, kind: Item["kind"] = "due"): Item => ({
  kind,
  id,
  name: id,
  balance: BigInt(rupees * 100),
  concession: 0n,
  paid: 0n,
  dueDate: null,
});
const group = (key: string, items: Item[], state: Group["state"] = "overdue"): Group => ({
  key,
  month: key === "prev" ? null : key,
  items,
  balance: items.reduce((a, i) => a + i.balance, 0n),
  dueDate: null,
  state,
});

const groups = [
  group("prev", [item("old", 1800, "prev")]),
  group("2026-10", [item("oct-tui", 1200), item("oct-lab", 600)]),
  group("2026-11", [item("nov-tui", 1200)], "due"),
  group("2026-12", [item("dec-tui", 1200)], "ahead"),
];

describe("allocate", () => {
  it("pays oldest first and leaves the last one part paid", () => {
    const out = allocate(groups, new Set(["prev", "2026-10", "2026-11"]), 250000n, 0n);
    expect(out.allocations.map((a) => [a.item.id, a.amount])).toEqual([
      ["old", 180000n],
      ["oct-tui", 70000n],
    ]);
    expect(out.covers.map((c) => [c.group.key, c.full])).toEqual([
      ["prev", true],
      ["2026-10", false],
    ]);
    expect(out.excess).toBe(0n);
  });

  it("skips groups that aren't ticked", () => {
    const out = allocate(groups, new Set(["2026-11"]), 120000n, 0n);
    expect(out.allocations.map((a) => a.item.id)).toEqual(["nov-tui"]);
  });

  it("reports money nothing ticked can take", () => {
    const out = allocate(groups, new Set(["2026-11"]), 150000n, 0n);
    expect(out.excess).toBe(30000n);
  });

  it("takes a discount off the newest dues, never off last session", () => {
    const out = allocate(groups, new Set(["prev", "2026-10"]), 330000n, 20000n);
    // 3,300 paid + 200 off covers 3,500: old 1,800, Oct tuition 1,200, 500 of the lab fee, which takes the 200 off.
    const lab = out.allocations.find((a) => a.item.id === "oct-lab")!;
    expect(lab.discount).toBe(20000n);
    expect(lab.amount).toBe(30000n);
    expect(out.allocations.find((a) => a.item.id === "old")!.discount).toBe(0n);
    expect(out.discountLeft).toBe(0n);
  });
});

describe("keysCovering", () => {
  it("ticks the fewest groups oldest first", () => {
    expect(keysCovering(groups, 190000n)).toEqual(["prev", "2026-10"]);
    expect(keysCovering(groups, 0n)).toEqual([]);
  });
});

describe("quickAmounts", () => {
  it("offers old, each month so far, then all due", () => {
    expect(quickAmounts(groups).map((q) => [q.label, q.month, q.amount])).toEqual([
      ["old", null, 180000n],
      ["upTo", "2026-10", 360000n],
      ["all", null, 480000n],
    ]);
  });
});

describe("parseRupees / typedRupees", () => {
  it("reads what people type", () => {
    expect(parseRupees("4,200")).toBe(420000n);
    expect(parseRupees("₹ 12.5")).toBe(1250n);
    expect(parseRupees("")).toBe(0n);
    expect(parseRupees("12a")).toBeNull();
    expect(typedRupees(12345600n)).toBe("1,23,456");
    expect(typedRupees(1250n)).toBe("12.50");
  });
});

describe("what the screen says is what is sent", () => {
  it("for any baskets, amounts and discounts, cash sent is the amount less the discount, or it is blocked", () => {
    let a = 20261224;
    const rand = (n: number) => {
      a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
      return a % n;
    };
    for (let run = 0; run < 3000; run++) {
      const groups: Group[] = Array.from({ length: 1 + rand(5) }, (_, g) => {
        const items: Item[] = Array.from({ length: 1 + rand(3) }, (_, i) => ({
          kind: g === 0 && run % 2 === 0 ? ("prev" as const) : ("due" as const),
          id: `${g}-${i}`,
          name: "x",
          balance: BigInt(1 + rand(100000)),
          concession: 0n,
          paid: 0n,
          dueDate: null,
        }));
        return { key: String(g), month: `2026-0${g + 1}`, items, balance: sum(items.map((x) => x.balance)), dueDate: null, state: "due" as const };
      });
      const ticked = new Set(groups.filter(() => rand(3) > 0).map((g) => g.key));
      const amount = BigInt(rand(250000));
      const discount = BigInt(rand(Number(amount) + 1));
      const out = allocate(groups, ticked, amount - discount, discount);
      for (const row of out.allocations) {
        expect(row.amount >= 0n && row.discount >= 0n).toBe(true);
        expect(row.amount + row.discount <= row.item.balance).toBe(true);
        if (row.item.kind === "prev") expect(row.discount).toBe(0n);
      }
      // The page blocks saving when either of these is above zero.
      if (out.excess > 0n || out.discountLeft > 0n) continue;
      expect(sum(out.allocations.map((x) => x.amount))).toBe(amount - discount);
      expect(sum(out.allocations.map((x) => x.discount))).toBe(discount);
    }
  });
});
