import { readBreakup, withBlank } from "@repo/contracts/fee-breakup";
import { describe, expect, it } from "vitest";

describe("typing a breakup", () => {
  it("adds up to the paisa and leaves empty rows out", () => {
    const typed = readBreakup([{ name: " Library ", amount: "0.10" }, { name: "Sports", amount: "1000.2" }, { name: "", amount: " " }]);
    expect(typed).toEqual({ parts: [{ name: "Library", amount: "0.10" }, { name: "Sports", amount: "1000.2" }], total: "1000.30", problem: null });
  });
  it("says what is missing", () => {
    expect(readBreakup([]).problem).toBe("empty");
    expect(readBreakup([{ name: "", amount: "5" }]).problem).toBe("name");
    expect(readBreakup([{ name: "A", amount: "" }]).problem).toBe("amount");
    expect(readBreakup([{ name: "A", amount: "0" }]).problem).toBe("amount");
    expect(readBreakup([{ name: "A", amount: "1" }, { name: "a", amount: "2" }]).problem).toBe("twice");
  });
  it("keeps one empty row at the end, up to thirty", () => {
    expect(withBlank([])).toHaveLength(1);
    expect(withBlank([{ name: "", amount: "" }])).toHaveLength(1);
    expect(withBlank([{ name: "A", amount: "" }])).toHaveLength(2);
    expect(withBlank(Array.from({ length: 30 }, (_, i) => ({ name: `${i}`, amount: "1" })))).toHaveLength(30);
  });
});
