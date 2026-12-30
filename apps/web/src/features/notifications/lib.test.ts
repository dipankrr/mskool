import { describe, expect, it } from "vitest";

import { badgeText, deskHref, titleWithCount, when } from "./lib";

const ID = "0193b1d2-7c4e-7a10-9a1b-2c3d4e5f6a7b";

describe("deskHref", () => {
  it("drops parent and phone-only paths", () => {
    expect(deskHref(null)).toBeNull();
    expect(deskHref("")).toBeNull();
    expect(deskHref("/family/homework/" + ID)).toBeNull();
    expect(deskHref("/homework/" + ID)).toBeNull();
    expect(deskHref("/(staff)/homework/check?id=" + ID)).toBeNull();
    expect(deskHref("https://example.com/students")).toBeNull();
    expect(deskHref("/my-salary")).toBeNull();
  });

  it("keeps detail pages the desk has, with group segments stripped", () => {
    expect(deskHref(`/students/${ID}`)).toBe(`/students/${ID}`);
    expect(deskHref(`/(staff)/students/${ID}?tab=fees`)).toBe(`/students/${ID}`);
    expect(deskHref(`/exams/${ID}`)).toBe(`/exams/${ID}`);
  });

  it("opens a notice, on its replies when the link says so", () => {
    expect(deskHref(`/notices/${ID}`)).toBe(`/notices/${ID}`);
    expect(deskHref(`/notices/${ID}?tab=replies`)).toBe(`/notices/${ID}?tab=replies`);
    expect(deskHref(`/(staff)/notices/${ID}?tab=other`)).toBe(`/notices/${ID}`);
    expect(deskHref("/notices")).toBe("/notices");
    expect(deskHref(`/students/${ID}?tab=replies`)).toBe(`/students/${ID}`);
    expect(deskHref(`/family/notice/${ID}`)).toBeNull();
  });

  it("falls back to the area's desk home", () => {
    expect(deskHref("/fees/receipt/" + ID)).toBe("/fees");
    expect(deskHref("/(staff)/(tabs)/attendance")).toBe("/attendance");
    expect(deskHref(`/exams/${ID}/marks`)).toBe("/exams");
    expect(deskHref("/students/add-many")).toBe("/students");
    expect(deskHref("/teaching")).toBe("/teaching");
    expect(deskHref("/staff-days?date=2026-12-21")).toBe("/staff/attendance");
    expect(deskHref("/more?open=enquiries")).toBe("/site/enquiries");
    expect(deskHref("/more")).toBeNull();
    expect(deskHref("/my-attendance")).toBeNull();
  });
});

describe("badgeText", () => {
  it("caps at 9+", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(3)).toBe("3");
    expect(badgeText(9)).toBe("9");
    expect(badgeText(10)).toBe("9+");
  });
});

describe("titleWithCount", () => {
  it("adds, replaces and removes the prefix", () => {
    expect(titleWithCount("mskool", 3)).toBe("(3) mskool");
    expect(titleWithCount("(3) mskool", 5)).toBe("(5) mskool");
    expect(titleWithCount("(5) mskool", 0)).toBe("mskool");
    expect(titleWithCount("mskool", 120)).toBe("(99+) mskool");
    expect(titleWithCount("(99+) mskool", 2)).toBe("(2) mskool");
  });
});

describe("when", () => {
  const now = new Date(2026, 11, 21, 15, 0);
  it("reads like a person", () => {
    expect(when(new Date(2026, 11, 21, 14, 59, 30).toISOString(), now)).toBe("just now");
    expect(when(new Date(2026, 11, 21, 14, 48).toISOString(), now)).toBe("12 min ago");
    expect(when(new Date(2026, 11, 21, 11, 0).toISOString(), now)).toBe("4 h ago");
    expect(when(new Date(2026, 11, 20, 18, 0).toISOString(), now)).toBe("yesterday");
    expect(when(new Date(2026, 10, 2, 9, 0).toISOString(), now)).toBe("2 Nov");
  });
});
