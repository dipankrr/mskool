import { describe, expect, it } from "vitest";

import {
  NO_PICKS,
  audienceOf,
  classPicked,
  firstGuess,
  isQuiet,
  istInstant,
  istParts,
  keepAllowed,
  onlySection,
  pickAll,
  pickedLabels,
  quietNote,
  saveAct,
  shareLink,
  shareText,
  timeProblem,
  toggleClass,
  toggleSection,
  type ClassOption,
} from "./lib";

const seven: ClassOption = { id: "c7", name: "Class 7", whole: true, sections: [{ id: "7a", name: "A" }, { id: "7b", name: "B" }] };
const eight: ClassOption = { id: "c8", name: "Class 8", whole: true, sections: [{ id: "8a", name: "A" }] };
const taught: ClassOption = { id: "c3", name: "Class 3", whole: false, sections: [{ id: "3a", name: "A" }] };

describe("picking classes", () => {
  it("turns every section into the class, and a dropped section into the rest", () => {
    const one = toggleSection(seven, "7a", NO_PICKS);
    expect(one).toEqual({ classIds: [], sectionIds: ["7a"] });
    expect(classPicked(seven, one)).toBe("some");
    const both = toggleSection(seven, "7b", one);
    expect(both).toEqual({ classIds: ["c7"], sectionIds: [] });
    expect(toggleSection(seven, "7a", both)).toEqual({ classIds: [], sectionIds: ["7b"] });
  });

  it("never names a class for a teacher who only has sections in it", () => {
    expect(toggleClass(taught, NO_PICKS)).toEqual({ classIds: [], sectionIds: ["3a"] });
    expect(classPicked(taught, { classIds: [], sectionIds: ["3a"] })).toBe("all");
    expect(toggleClass(taught, { classIds: [], sectionIds: ["3a"] })).toEqual(NO_PICKS);
  });

  it("picks a class with no sections as a whole", () => {
    const bare: ClassOption = { id: "c9", name: "Class 9", whole: true, sections: [] };
    expect(toggleClass(bare, NO_PICKS)).toEqual({ classIds: ["c9"], sectionIds: [] });
    expect(toggleClass(bare, { classIds: ["c9"], sectionIds: [] })).toEqual(NO_PICKS);
  });

  it("picks all, names them in class order and drops what is no longer offered", () => {
    const all = pickAll([taught, seven, eight]);
    expect(all).toEqual({ classIds: ["c7", "c8"], sectionIds: ["3a"] });
    expect(pickedLabels([taught, seven, eight], all)).toEqual(["Class 3 A", "Class 7", "Class 8"]);
    expect(keepAllowed([taught], all)).toEqual({ classIds: [], sectionIds: ["3a"] });
  });

  it("preselects only when there is nothing to choose", () => {
    const teacher = { mayWholeSchool: false, mayStaff: false };
    expect(onlySection({ ...teacher, classes: [taught] })).toEqual({ classIds: [], sectionIds: ["3a"] });
    expect(onlySection({ ...teacher, classes: [seven] })).toBeNull();
    expect(onlySection({ ...teacher, classes: [taught, eight] })).toBeNull();
    expect(onlySection({ mayWholeSchool: true, mayStaff: true, classes: [taught] })).toBeNull();
  });
});

describe("audienceOf", () => {
  const picks = { classIds: ["c7"], sectionIds: [] };
  it("is null while nobody is chosen", () => {
    expect(audienceOf({ families: true, staff: true, whole: false, picks: NO_PICKS })).toBeNull();
    expect(audienceOf({ families: false, staff: false, whole: true, picks })).toBeNull();
  });
  it("leaves out picks that don't count", () => {
    expect(audienceOf({ families: true, staff: false, whole: true, picks })).toEqual({ toFamilies: true, toStaff: false, wholeSchool: true, classIds: [], sectionIds: [] });
    expect(audienceOf({ families: false, staff: true, whole: true, picks })).toEqual({ toFamilies: false, toStaff: true, wholeSchool: false, classIds: [], sectionIds: [] });
  });
});

describe("India time", () => {
  const ist = (s: string) => new Date(`2026-12-${s}+05:30`);
  it("reads and writes an Indian clock", () => {
    expect(istInstant("2026-12-30", "08:00")).toBe("2026-12-30T02:30:00.000Z");
    expect(istInstant("2026-12-30", "")).toBeNull();
    expect(istParts(new Date("2026-12-29T19:00:00Z"))).toEqual({ date: "2026-12-30", time: "00:30" });
    expect(firstGuess(ist("31T23:30:00"))).toEqual({ date: "2027-01-01", time: "08:00" });
  });
  it("finds a time that can't be used", () => {
    const now = ist("28T12:00:00");
    expect(timeProblem(null, now)).toBe("missing");
    expect(timeProblem("2026-12-28T06:29:00Z", now)).toBe("past");
    expect(timeProblem("2028-01-28T06:30:00Z", now)).toBe("far");
    expect(timeProblem("2026-12-29T06:30:00Z", now)).toBeNull();
  });
  it("is quiet from 22:00 to 07:00", () => {
    expect(isQuiet(ist("28T21:59:59"))).toBe(false);
    expect(isQuiet(ist("28T22:00:00"))).toBe(true);
    expect(isQuiet(ist("29T00:10:00"))).toBe(true);
    expect(isQuiet(ist("29T06:59:59"))).toBe(true);
    expect(isQuiet(ist("29T07:00:00"))).toBe(false);
  });
  it("says when the phones wait", () => {
    const noon = ist("28T12:00:00");
    expect(quietNote(null, noon)).toBeNull();
    expect(quietNote(null, ist("28T21:59:30"))).toBe("now");
    expect(quietNote(null, ist("28T06:59:30"))).toBeNull();
    expect(quietNote(ist("28T23:00:00").toISOString(), noon)).toBe("later");
    expect(quietNote(ist("29T08:00:00").toISOString(), ist("28T23:00:00"))).toBeNull();
  });
});

describe("saveAct", () => {
  const before = (state: "waiting" | "returned" | "scheduled" | "sent", mine = true) => ({ state, mine });
  it("names what a new notice does", () => {
    expect(saveAct({ needsApproval: false, before: null, hasTime: false })).toBe("send");
    expect(saveAct({ needsApproval: false, before: null, hasTime: true })).toBe("schedule");
    expect(saveAct({ needsApproval: true, before: null, hasTime: true })).toBe("approval");
  });
  it("names what an edit does", () => {
    expect(saveAct({ needsApproval: false, before: before("sent"), hasTime: false })).toBe("save");
    expect(saveAct({ needsApproval: true, before: before("waiting"), hasTime: false })).toBe("save");
    expect(saveAct({ needsApproval: false, before: before("waiting", false), hasTime: false })).toBe("save");
    // Approval was switched off while it waited: saving sends it.
    expect(saveAct({ needsApproval: false, before: before("waiting"), hasTime: false })).toBe("send");
    expect(saveAct({ needsApproval: true, before: before("returned"), hasTime: false })).toBe("approval");
    expect(saveAct({ needsApproval: true, before: before("scheduled"), hasTime: true })).toBe("approval");
    expect(saveAct({ needsApproval: false, before: before("scheduled"), hasTime: true })).toBe("save");
    expect(saveAct({ needsApproval: false, before: before("scheduled"), hasTime: false })).toBe("send");
  });
});

describe("sharing on WhatsApp", () => {
  it("fills in the title and message, with no number", () => {
    expect(shareLink(shareText("Holiday", "Closed & quiet"))).toEqual({ href: "https://wa.me/?text=*Holiday*%0A%0AClosed%20%26%20quiet", cut: false });
  });
  it("cuts a message too long for a link", () => {
    const { href, cut } = shareLink("ছুটি ".repeat(800));
    expect(cut).toBe(true);
    expect(href.length).toBeLessThanOrEqual(6000);
    expect(decodeURIComponent(href)).toMatch(/…$/);
  });
});
