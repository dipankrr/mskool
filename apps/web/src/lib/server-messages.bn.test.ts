import { describe, expect, it } from "vitest";

import { translateServerMessage } from "./server-messages.bn";

describe("translateServerMessage", () => {
  it("swaps a known sentence for its Bangla", () => {
    expect(translateServerMessage("Choose a class.")).toBe("ক্লাস বেছে নিন।");
  });

  it("puts captured values back into a patterned sentence", () => {
    expect(
      translateServerMessage("This branch already has a session named 2026-27. Pick a different name."),
    ).toBe("এই ব্রাঞ্চে 2026-27 নামে সেশন আগেই আছে। অন্য নাম দিন।");
    expect(translateServerMessage("3 children still study in this class. Move them to another class first.")).toBe(
      "এই ক্লাসে এখনও 3 জন পড়ছে। আগে তাদের অন্য ক্লাসে সরান।",
    );
  });

  it("leaves an unknown sentence as it is", () => {
    expect(translateServerMessage("Something nobody wrote yet.")).toBe("Something nobody wrote yet.");
  });

  it("compiles every pattern and fills every placeholder", async () => {
    const { SERVER_PATTERNS_BN } = await import("./server-messages.bn");
    for (const [pattern, bangla] of SERVER_PATTERNS_BN) {
      const groups = new RegExp(`${pattern.source}|`).exec("")!.length - 1;
      const used = new Set((bangla.match(/\{\d\}/g) ?? []).map((s) => Number(s[1])));
      expect(Math.max(0, ...used)).toBeLessThanOrEqual(groups);
    }
  });
});
