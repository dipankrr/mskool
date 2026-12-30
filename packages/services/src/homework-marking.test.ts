import { describe, expect, it } from "vitest";

import { closeEnough, gradeAutoAnswer, revealed, sameText } from "./homework-marking";

const numeric = (given: number, value: number, tolerance?: number) =>
  gradeAutoAnswer("numeric", { value, tolerance }, null, { value: given }).isCorrect;
const blank = (given: string, accepted: string[], caseSensitive = false) =>
  gradeAutoAnswer("fill_blank", { accepted, case_sensitive: caseSensitive }, null, { text: given }).isCorrect;

describe("numbers", () => {
  it("the edge of the tolerance counts, just past it does not", () => {
    expect(numeric(1.1, 1, 0.1)).toBe(true);
    expect(numeric(0.9, 1, 0.1)).toBe(true);
    expect(numeric(1.11, 1, 0.1)).toBe(false);
    expect(numeric(0.3, 0.1 + 0.2)).toBe(true);
    expect(numeric(12, 13)).toBe(false);
    expect(closeEnough(1_000_000.1, 1_000_000, 0.1)).toBe(true);
  });
});

describe("words", () => {
  it("spaces, capitals and hidden characters don't matter", () => {
    expect(blank("  Photo   synthesis ", ["photo synthesis"])).toBe(true);
    expect(blank("New\u00A0Delhi", ["new delhi"])).toBe(true);
    expect(blank("কলকাতা\u200C", ["কলকাতা"])).toBe(true);
    expect(blank("photosynthesis", ["respiration"])).toBe(false);
    expect(blank("na", ["Na"], true)).toBe(false);
  });
  it("both ways to type ড় are the same word", () => {
    expect(blank("পাহা\u09DC", ["পাহা\u09A1\u09BC"])).toBe(true);
    expect(blank("পাহা\u09A1\u09BC", ["পাহা\u09DC"])).toBe(true);
    expect(blank("পাহার", ["পাহা\u09DC"])).toBe(false);
  });
  it("Bangla and English digits are the same number", () => {
    expect(sameText("১৯৪৭ সালে")).toBe("1947 সালে");
  });
});

describe("when a family sees the score", () => {
  it("follows the rule", () => {
    expect(revealed("never", true)).toBe(false);
    expect(revealed("after_submit", false)).toBe(true);
    expect(revealed("after_close", false)).toBe(false);
    expect(revealed("after_close", true)).toBe(true);
  });
});
