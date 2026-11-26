import { describe, expect, it } from "vitest";

import { incrementAdmissionNumber } from "./admission-number";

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
