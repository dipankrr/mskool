import { byDay, isNewer } from "./inbox";

describe("the inbox", () => {
  it("puts rows together by day and keeps their order", () => {
    const rows = ["b2", "b1", "a9"];
    expect(byDay(rows, (r) => r[0]!)).toEqual([{ day: "b", rows: ["b2", "b1"] }, { day: "a", rows: ["a9"] }]);
    expect(byDay([], () => "")).toEqual([]);
  });

  it("is new only after the last visit, and always on the first", () => {
    expect(isNewer("2026-12-17T10:00:00.000Z", null)).toBe(true);
    expect(isNewer("2026-12-17T10:00:00.000Z", "2026-12-17T09:59:59.000Z")).toBe(true);
    expect(isNewer("2026-12-17T10:00:00.000Z", "2026-12-17T10:00:00.000Z")).toBe(false);
  });
});
