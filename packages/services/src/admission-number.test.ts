import { describe, expect, it } from "vitest";

import {
  formatAdmissionNumber,
  incrementAdmissionNumber,
  splitAdmissionNumber,
} from "./admission-number";

describe("incrementAdmissionNumber", () => {
  it("keeps the prefix", () => {
    expect(incrementAdmissionNumber("ADM-1042")).toBe("ADM-1043");
  });

  it("keeps the zero padding and a prefix with digits in it", () => {
    expect(incrementAdmissionNumber("2026/0043")).toBe("2026/0044");
  });

  it("carries into a longer number when the run is all nines", () => {
    expect(incrementAdmissionNumber("099")).toBe("100");
    expect(incrementAdmissionNumber("A-999")).toBe("A-1000");
  });

  it("handles a plain number", () => {
    expect(incrementAdmissionNumber("7")).toBe("8");
  });

  it("starts at 1 when there is nothing to go on", () => {
    expect(incrementAdmissionNumber(null)).toBe("1");
    expect(incrementAdmissionNumber("")).toBe("1");
    expect(incrementAdmissionNumber("ADM-X")).toBe("1");
  });

  it("ignores spaces around the number", () => {
    expect(incrementAdmissionNumber(" ADM-0009 ")).toBe("ADM-0010");
  });

  it("does not lose precision on a long run", () => {
    expect(incrementAdmissionNumber("ADM-12345678901234567899")).toBe("ADM-12345678901234567900");
  });
});

describe("splitAdmissionNumber and formatAdmissionNumber", () => {
  it("splits at the last run of digits and pads back", () => {
    expect([
      splitAdmissionNumber("ADM-0043"),
      splitAdmissionNumber("2026/12"),
      splitAdmissionNumber("ADM-12A"),
      formatAdmissionNumber("ADM-", 43n, 4),
      formatAdmissionNumber("", 12345n, 3),
    ]).toEqual([
      { prefix: "ADM-", digits: "0043" },
      { prefix: "2026/", digits: "12" },
      null,
      "ADM-0043",
      "12345",
    ]);
  });
});
