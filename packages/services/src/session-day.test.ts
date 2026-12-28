import { describe, expect, it } from "vitest";

import { outsideSession } from "./session-day";

const year = { startDate: "2027-04-01", endDate: "2028-03-31", onMskoolFrom: null };

describe("a day outside the session", () => {
  it("has nothing to mark, before it starts and after it ends", () => {
    expect(outsideSession(year, "2027-03-25", false)).toMatchObject({ kind: "holiday", outside: { when: "before", day: "2027-04-01" } });
    expect(outsideSession(year, "2027-04-01", false)).toBeNull();
    expect(outsideSession(year, "2028-04-01", false)).toMatchObject({ outside: { when: "after", day: "2028-03-31" } });
  });

  it("a school that joined partway starts from its own first day, unless that day has marks", () => {
    const partway = { ...year, onMskoolFrom: "2027-12-15" };
    expect(outsideSession(partway, "2027-12-14", false)?.outside?.day).toBe("2027-12-15");
    expect(outsideSession(partway, "2027-12-14", true)).toBeNull();
    expect(outsideSession(partway, "2027-12-15", false)).toBeNull();
  });
});
