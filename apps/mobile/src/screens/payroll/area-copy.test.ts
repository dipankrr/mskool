import { areaCopy as a } from "./area-copy";

describe("areaCopy", () => {
  it("says who is paid, on hold, and when the next month is added", () => {
    expect(a.paid(3, 14, 0)).toBe("3 of 14 people paid");
    expect(a.paid(0, 1, 2, { month: "December", day: "1 Jan" })).toBe("0 of 1 person paid · 2 on hold · December is added on 1 Jan");
    expect(a.paid(0, 0, 0)).toBe("Nobody to pay");
    expect(a.paid(0, 0, 2)).toBe("2 on hold");
  });
  it("counts a draft in words", () => {
    expect(a.draftSub(12, 2)).toBe("12 people, 2 on hold");
  });
});
