import { describe, expect, it } from "vitest";

import { isExpoToken } from "./expo";
import { KINDS, renderKind, type KindDef } from "./kinds";
import { istDate, pushTimeFor, shortDay } from "./time";

/**
 * The notification clock (quiet hours 22:00–07:00 India time), the kind
 * list's text limits, and the Expo token check. Pure: no database.
 */

/** An instant given as India wall-clock time. */
const ist = (local: string) => new Date(`${local}+05:30`);

describe("pushTimeFor", () => {
  it("leaves a daytime push alone", () => {
    expect(pushTimeFor(ist("2026-12-21T10:00:00"))).toEqual(ist("2026-12-21T10:00:00"));
  });

  it("leaves 21:59 alone (quiet hours start at 22:00)", () => {
    expect(pushTimeFor(ist("2026-12-21T21:59:00"))).toEqual(ist("2026-12-21T21:59:00"));
  });

  it("moves 22:00 to 07:00 the next morning", () => {
    expect(pushTimeFor(ist("2026-12-21T22:00:00"))).toEqual(ist("2026-12-22T07:00:00"));
  });

  it("moves 23:45 on the last day of the year into the new year", () => {
    expect(pushTimeFor(ist("2026-12-31T23:45:00"))).toEqual(ist("2027-01-01T07:00:00"));
  });

  it("moves 02:30 to 07:00 the same day", () => {
    expect(pushTimeFor(ist("2026-12-21T02:30:00"))).toEqual(ist("2026-12-21T07:00:00"));
  });

  it("moves 06:59 to 07:00 the same day, and leaves 07:00 alone", () => {
    expect(pushTimeFor(ist("2026-12-21T06:59:00"))).toEqual(ist("2026-12-21T07:00:00"));
    expect(pushTimeFor(ist("2026-12-21T07:00:00"))).toEqual(ist("2026-12-21T07:00:00"));
  });
});

describe("istDate", () => {
  it("23:00 UTC is already the next India day", () => {
    expect(istDate(new Date("2026-12-20T23:00:00Z"))).toBe("2026-12-21");
  });

  it("18:29 UTC is still the same India day; 18:30 is the next", () => {
    expect(istDate(new Date("2026-12-20T18:29:59Z"))).toBe("2026-12-20");
    expect(istDate(new Date("2026-12-20T18:30:00Z"))).toBe("2026-12-21");
  });
});

describe("KINDS text", () => {
  const kinds = Object.entries(KINDS as Record<string, KindDef>);

  // Long but plausible inputs: a long first name, long labels, many items.
  const longName = "Venkatalakshmi";
  const longLabels = Array.from({ length: 12 }, (_, i) => `Chapter ${i + 1} practice worksheet with extra questions`);
  const params = {
    date: "2026-12-21",
    label: "Half-yearly examination in all subjects including practicals",
    childName: "Venkatalakshmi Subramanian",
    link: "/homework/abc",
  };

  it.each(kinds)("%s fits the inbox columns (title < 200, body < 500)", (kind, def) => {
    for (const count of [1, 2, 12]) {
      const out = renderKind(kind, def, { name: longName, count, labels: longLabels.slice(0, count), params });
      expect(out.title.length).toBeGreaterThan(0);
      expect(out.title.length).toBeLessThan(200);
      expect(out.body.length).toBeLessThan(500);
    }
  });

  it.each(kinds.filter(([, d]) => d.audience === "family"))(
    "%s never invents a number (money, marks) when the params carry none",
    (kind, def) => {
      const out = renderKind(kind, def, { name: "Riya", count: 1, labels: ["Maths worksheet"], params: {} });
      const text = `${out.title} ${out.body}`;
      expect(text).not.toMatch(/\d/);
      expect(text).not.toMatch(/₹|\bRs\.?\b|\bINR\b|\bout of\b|%|Invalid Date/i);
    },
  );

  it("every kind names a category the phone has a channel for", () => {
    const channels = ["attendance", "homework", "fees", "results", "account", "school", "staff"];
    for (const [, def] of kinds) expect(channels).toContain(def.category);
  });
});

describe("isExpoToken", () => {
  it("accepts Expo's token shapes", () => {
    expect(isExpoToken("ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]")).toBe(true);
    expect(isExpoToken("ExpoPushToken[xxxxxxxxxxxxxxxxxxxxxx]")).toBe(true);
  });

  it("rejects junk", () => {
    for (const junk of [
      "",
      "hello",
      "ExponentPushToken[]",
      "ExponentPushToken[short]",
      "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx",
      "xExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
      "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]x",
      "ExponentPushToken[xxxx]xxxxxxxxxxxxxxxxxx]",
      "fcm:dGhpcyBpcyBhIGZjbSB0b2tlbg",
      `ExponentPushToken[${"x".repeat(201)}]`,
    ]) {
      expect(isExpoToken(junk), junk).toBe(false);
    }
  });
});

describe("shortDay", () => {
  it("reads a date the way parents do", () => {
    expect(shortDay("2026-12-21")).toMatch(/21 Dec/);
  });

  it("never prints Invalid Date for a missing or bad date", () => {
    for (const bad of ["", "tomorrow", "2026-13-45"]) expect(shortDay(bad)).toBe("that day");
  });
});
