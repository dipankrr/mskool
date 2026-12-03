import { describe, expect, it } from "vitest";

import { draftFromSettings, sampleNumber, settingsFromDraft, validateDraft } from "./admission-number-logic";

describe("admission number settings form", () => {
  const format = { auto: true, mode: "format" as const, prefix: "ADM-", digits: "4", start: "1043" };

  it("round-trips settings and shows the first number", () => {
    const saved = settingsFromDraft(format);
    expect([saved, draftFromSettings(saved), sampleNumber(format), sampleNumber({ ...format, start: "" })]).toEqual([
      { auto: true, prefix: "ADM-", digits: 4, start: 1043 },
      format,
      "ADM-1043",
      "ADM-0001",
    ]);
  });

  it("follow mode saves no format and checks nothing", () => {
    const follow = { ...format, mode: "follow" as const, digits: "" };
    expect([settingsFromDraft(follow), validateDraft(follow)]).toEqual([
      { auto: true, prefix: "", digits: null, start: null },
      {},
    ]);
  });

  it("refuses a prefix ending in a digit and digits out of range", () => {
    expect(validateDraft({ ...format, prefix: "ADM1", digits: "9", start: "0" })).toEqual({
      prefix: "End the prefix with a letter or symbol, not a number.",
      digits: "Between 1 and 8.",
      start: "A whole number from 1.",
    });
  });
});
