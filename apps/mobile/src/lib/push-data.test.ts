import { badgeLabel, PROMPT_SNOOZE_MS, readPushTarget, relativeTime, shouldOfferPrompt } from "./push-data";

describe("readPushTarget", () => {
  it("keeps an app path and the child", () => {
    expect(
      readPushTarget({ link: "/family/homework/abc", studentId: "s1", category: "homework", notificationId: "n1" }),
    ).toEqual({
      link: "/family/homework/abc",
      studentId: "s1",
      staffRowId: null,
    });
  });

  it("staff pushes carry no child, and their row to mark read", () => {
    expect(readPushTarget({ link: "/homework/1", category: "staff", notificationId: "n1" })).toEqual({
      link: "/homework/1",
      studentId: null,
      staffRowId: "n1",
    });
    expect(readPushTarget({ link: "/homework/1" })).toEqual({ link: "/homework/1", studentId: null, staffRowId: null });
  });

  it("ignores anything that is not an app path", () => {
    expect(readPushTarget({ link: "https://evil.example" })).toBeNull();
    expect(readPushTarget({ link: "//evil.example/x" })).toBeNull();
    expect(readPushTarget({ link: "" })).toBeNull();
    expect(readPushTarget({ link: null })).toBeNull();
    expect(readPushTarget(null)).toBeNull();
    expect(readPushTarget("x")).toBeNull();
  });
});

describe("shouldOfferPrompt", () => {
  const now = 1_000_000_000_000;
  const ask = { granted: false, canAskAgain: true };

  it("offers when the phone can still ask", () => {
    expect(shouldOfferPrompt(ask, null, now)).toBe(true);
  });

  it("never when granted, blocked, or unknown", () => {
    expect(shouldOfferPrompt({ granted: true, canAskAgain: true }, null, now)).toBe(false);
    expect(shouldOfferPrompt({ granted: false, canAskAgain: false }, null, now)).toBe(false);
    expect(shouldOfferPrompt(null, null, now)).toBe(false);
  });

  it("waits a week after Not now", () => {
    expect(shouldOfferPrompt(ask, now - 1000, now)).toBe(false);
    expect(shouldOfferPrompt(ask, now - PROMPT_SNOOZE_MS + 1, now)).toBe(false);
    expect(shouldOfferPrompt(ask, now - PROMPT_SNOOZE_MS, now)).toBe(true);
  });
});

describe("badgeLabel", () => {
  it("hides at zero and caps at 9+", () => {
    expect(badgeLabel(0)).toBeNull();
    expect(badgeLabel(undefined)).toBeNull();
    expect(badgeLabel(3)).toBe("3");
    expect(badgeLabel(9)).toBe("9");
    expect(badgeLabel(10)).toBe("9+");
  });
});

describe("relativeTime", () => {
  const now = new Date(2026, 11, 21, 18, 30); // 21 Dec, 6:30 PM local

  it("minutes and hours today", () => {
    expect(relativeTime(new Date(2026, 11, 21, 18, 29, 50).toISOString(), now)).toEqual({ kind: "now" });
    expect(relativeTime(new Date(2026, 11, 21, 18, 25).toISOString(), now)).toEqual({ kind: "minutes", count: 5 });
    expect(relativeTime(new Date(2026, 11, 21, 15, 0).toISOString(), now)).toEqual({ kind: "hours", count: 3 });
  });

  it("a future clock reads as now", () => {
    expect(relativeTime(new Date(2026, 11, 21, 18, 35).toISOString(), now)).toEqual({ kind: "now" });
  });

  it("yesterday, then the date", () => {
    expect(relativeTime(new Date(2026, 11, 20, 23, 0).toISOString(), now)).toEqual({ kind: "yesterday" });
    expect(relativeTime(new Date(2026, 11, 18, 9, 0).toISOString(), now)).toEqual({ kind: "date", day: "2026-12-18" });
  });

  it("late last night under an hour ago is still minutes", () => {
    const early = new Date(2026, 11, 22, 0, 10);
    expect(relativeTime(new Date(2026, 11, 21, 23, 50).toISOString(), early)).toEqual({ kind: "minutes", count: 20 });
  });
});
