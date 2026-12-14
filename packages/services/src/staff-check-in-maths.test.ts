import { describe, expect, it } from "vitest";

import { dayOfTap, isAtSchool, lateBy, metresBetween, reasonsFor } from "./staff-check-in-maths";

const school = { lat: 22.5726, lng: 88.3639 };
const fine = { distance: 40, accuracy: 12, radius: 150, knownPhone: "a", phoneId: "a", usedByAnother: false, fakeLocation: false, sentLater: false, day: "working" as const };

describe("distance", () => {
  it("measures along the ground", () => {
    expect(metresBetween(school, school)).toBe(0);
    // A thousandth of a degree north is about 111 m, anywhere.
    expect(metresBetween(school, { ...school, lat: school.lat + 0.001 })).toBe(111);
    // East shrinks with latitude.
    expect(metresBetween(school, { ...school, lng: school.lng + 0.001 })).toBe(103);
  });
  it("forgives a poor fix by 50 m and no more", () => {
    expect(isAtSchool(150, 5, 150)).toBe(true);
    expect(isAtSchool(190, 40, 150)).toBe(true);
    expect(isAtSchool(201, 50, 150)).toBe(false);
    expect(isAtSchool(260, 180, 150)).toBe(false);
  });
});

describe("the clock is the school's, not the server's", () => {
  it("counts late from the start, past the spare minutes", () => {
    const at = (t: string) => new Date(`2026-12-14T${t}:00+05:30`);
    expect(lateBy(at("08:41"), "09:00", 10)).toBeNull();
    expect(lateBy(at("09:10"), "09:00", 10)).toBeNull();
    expect(lateBy(at("09:11"), "09:00", 10)).toBe(11);
    expect(lateBy(at("09:20"), "09:00:00", 10)).toBe(20);
    expect(lateBy(at("23:30"), "09:00", 10)).toBe(600);
  });
  it("knows the day just after midnight", () => {
    expect(dayOfTap(new Date("2026-12-13T19:00:00Z"))).toBe("2026-12-14");
  });
});

describe("what the office has to look at", () => {
  it("nothing, normally", () => {
    expect(reasonsFor(fine)).toEqual([]);
    expect(reasonsFor({ ...fine, knownPhone: null })).toEqual([]);
  });
  it("says every reason there is", () => {
    expect(reasonsFor({ ...fine, distance: 640, phoneId: "b", fakeLocation: true, sentLater: true, day: "off" })).toEqual(["far", "new_phone", "fake_location", "sent_later", "day_off"]);
    expect(reasonsFor({ ...fine, day: "leave" })).toEqual(["on_leave"]);
  });
  it("another person's phone says so once, not as a new phone too", () => {
    expect(reasonsFor({ ...fine, phoneId: "b", usedByAnother: true })).toEqual(["shared_phone"]);
  });
});
