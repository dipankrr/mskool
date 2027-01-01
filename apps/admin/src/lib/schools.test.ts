import type { PlatformSchool, PlatformSetup } from "@repo/contracts";
import { describe, expect, it } from "vitest";

import { ago, daysSince, dialable, rupees } from "./format";
import { billedFor, callList, grouped, stops } from "./schools";

const NOW = new Date("2027-01-10T06:00:00Z");
const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString();
const school = (id: string, over: Partial<PlatformSchool> = {}): PlatformSchool => ({
  id, organizationId: "o1", organizationName: "Trust", name: id, city: null, phone: null, joinedOn: "2026-12-01", sessionName: "2026-27",
  studying: 200, active: 200, thisSession: 200, notInClass: 0, addedThisMonth: 0, leftThisMonth: 0, sections: 6, sectionsMarkedToday: 0, dayType: null,
  collectedToday: "0.00", collectedThisMonth: "0.00", feeAlerts: 0, lastActiveAt: at(0), staffActiveWeek: 1, familiesActiveWeek: 0, familiesJoined: 0, ...over,
});
const on = (schoolId: string, key: string): PlatformSetup => ({ schoolId, done: 3, total: 20, skipped: 0, stuckOn: { key, title: key, fact: "", holdsUp: 0 } });

describe("who to call", () => {
  it("names each school once, worst first, and leaves out a busy one", () => {
    const list = callList(
      [
        school("busy"),
        school("never", { studying: 0, lastActiveAt: null }),
        school("quiet", { lastActiveAt: at(9) }),
        school("setup", { studying: 0, lastActiveAt: at(8) }),
        school("fees", { feeAlerts: 2, lastActiveAt: at(30) }),
      ],
      { setup: on("setup", "Fee plans") },
      NOW,
    );
    expect(list.map((c) => [c.school.id, c.why])).toEqual([["fees", "Fee problem"], ["quiet", "Gone quiet"], ["never", "Never started"], ["setup", "Stopped in setup"]]);
    expect(list[3]!.detail).toBe("Stuck on Fee plans, quiet for 8 days");
  });
  it("gives a school that joined this week time to start", () => {
    expect(callList([school("new", { studying: 0, lastActiveAt: null, joinedOn: "2027-01-08" })], {}, NOW)).toEqual([]);
  });
});

it("counts schools by the step they are stuck on, and skips finished and unread ones", () => {
  const out = stops([school("a"), school("b"), school("c"), school("d"), school("e")], {
    a: on("a", "plans"), b: on("b", "students"), c: on("c", "plans"), d: { ...on("d", "x"), stuckOn: null }, e: "failed",
  });
  expect(out.map((s) => [s.key, s.schools.length])).toEqual([["plans", 2], ["students", 1]]);
});

it("bills the minimum per school, and nothing before anyone is studying", () => {
  expect([0, 40, 150, 320].map((studying) => billedFor({ studying }))).toEqual([0, 150, 150, 320]);
  const [g] = grouped([school("a", { studying: 40 }), school("b", { studying: 320 })], "students");
  expect(g).toMatchObject({ studying: 360, billed: 470 });
});

describe("format", () => {
  it("writes money exactly", () => {
    expect(["0.00", "1234567.50", "-450.25", "99999999999999.01"].map(rupees)).toEqual(["₹0", "₹12,34,567.50", "-₹450.25", "₹9,99,99,99,99,99,999.01"]);
  });
  it("counts days by the calendar in India", () => {
    // 11:30 pm and 12:30 am in India are different days.
    expect(daysSince("2027-01-01T18:00:00.000Z", new Date("2027-01-01T19:00:00Z"))).toBe(1);
    expect(daysSince("2027-01-01", new Date("2027-01-01T19:00:00Z"))).toBe(1);
    expect(ago(at(1), NOW)).toBe("yesterday");
  });
  it("dials ten digits only", () => {
    expect([dialable("+91 98765 43210"), dialable("12345"), dialable(null)]).toEqual(["919876543210", null, null]);
  });
});
