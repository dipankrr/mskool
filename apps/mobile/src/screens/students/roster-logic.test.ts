import {
  activeFilterCount,
  classWord,
  countIn,
  emptyFilters,
  listTotal,
  matchedBy,
  measureList,
  readSearch,
  rosterItems,
  rosterList,
  rosterVisibleViews,
  sideLabels,
  stuckAt,
  wholeSchool,
} from "./roster-logic";

const row = (id: string, classId: string | null, sectionId: string | null) => ({
  id,
  classId,
  sectionId,
});
const six = { classId: "6", sectionId: null };

describe("readSearch", () => {
  it("finds a roll number inside the picked class", () => {
    expect(readSearch(" 14 ", six)).toEqual({ kind: "roll", roll: "14" });
  });

  it("searches the whole school for names, phones and anything without a class", () => {
    expect(readSearch("14", wholeSchool)).toEqual({ kind: "school", q: "14" });
    expect(readSearch("aarav", six)).toEqual({ kind: "school", q: "aarav" });
    expect(readSearch("9876", six)).toEqual({ kind: "school", q: "9876" });
    expect(readSearch("  ", six)).toEqual({ kind: "none" });
  });
});

describe("rosterList", () => {
  const filters = { ...emptyFilters, gender: "female" as const, hasDues: true };

  it("sends the picked class, the filters and what's missing", () => {
    expect(rosterList("y", six, "name", filters, "noPhoto", { kind: "none" })).toEqual({
      academicYearId: "y",
      view: "current",
      sort: "name",
      classId: "6",
      gender: "female",
      hasDues: true,
      noPhoto: true,
    });
  });

  it("drops the class and filters when searching the school", () => {
    expect(
      rosterList("y", six, "name", filters, "noPhoto", { kind: "school", q: "aarav" }),
    ).toEqual({ academicYearId: "y", view: "all", sort: "match", q: "aarav" });
  });

  it("ignores the picked class for students who have none", () => {
    expect(
      rosterList("y", six, "name", { ...emptyFilters, view: "notPlaced" }, null, { kind: "none" }),
    ).toEqual({ academicYearId: "y", view: "notPlaced", sort: "name" });
  });

  it("keeps the class for a roll number", () => {
    expect(
      rosterList("y", { classId: "6", sectionId: "a" }, "name", filters, null, {
        kind: "roll",
        roll: "7",
      }),
    ).toEqual({
      academicYearId: "y",
      view: "current",
      sort: "class",
      rollNumber: "7",
      classId: "6",
      sectionId: "a",
    });
  });
});

describe("matchedBy", () => {
  const row = { name: "Aarav Mehta", admissionNumber: "WALK-7", phones: [null, "+91 98300 12345"] };

  it("says nothing when the name shows the match", () => {
    expect(matchedBy("meh", row)).toBeNull();
  });

  it("names the admission number or the phone that matched", () => {
    expect(matchedBy("walk", row)).toBe("WALK-7");
    expect(matchedBy("983001", row)).toBe("+91 98300 12345");
    expect(matchedBy("09830012345", row)).toBe("+91 98300 12345");
    expect(matchedBy("555", row)).toBeNull();
  });
});

describe("sideLabels", () => {
  const classes = [
    { id: "n", name: "Nursery" },
    { id: "6", name: "Class 6" },
    { id: "10", name: "Class 10" },
  ];

  it("shortens names that fit beside the rows", () => {
    const labels = sideLabels(classes, [{ id: "a", name: "A" }]);
    expect(labels?.get("n")).toBe("Nur");
    expect(labels?.get("6")).toBe("6");
    expect(labels?.get("a")).toBe("A");
  });

  it("gives up on a long section name", () => {
    expect(sideLabels(classes, [{ id: "r", name: "Srinivasa Ramanujan" }])).toBeNull();
  });

  it("gives up when two classes would look the same", () => {
    expect(
      sideLabels(
        [
          { id: "1", name: "Pre-Nursery" },
          { id: "2", name: "Pre-Primary" },
        ],
        [],
      ),
    ).toBeNull();
  });

  it("drops only a leading Class", () => {
    expect(classWord("Class 6")).toBe("6");
    expect(classWord("Classical Music")).toBe("Classical Music");
    expect(classWord("Class ")).toBe("Class");
  });
});

describe("rosterItems", () => {
  const rows = [row("a", "6", "A"), row("b", "6", "A"), row("c", "6", "B"), row("d", "7", "A")];

  it("marks where each class and section starts", () => {
    const items = rosterItems(rows, { blocks: true, headings: false });
    expect(
      items.map(
        (item) => item.kind === "student" && [item.classStart, item.sectionStart, item.classEnd],
      ),
    ).toEqual([
      [true, true, false],
      [false, false, false],
      [false, true, true],
      [true, true, true],
    ]);
  });

  it("puts a heading above each section when names are long", () => {
    const items = rosterItems(rows, { blocks: true, headings: true });
    expect(items.map((item) => item.kind)).toEqual([
      "heading",
      "student",
      "student",
      "heading",
      "student",
      "heading",
      "student",
    ]);
    expect(items[2]).toMatchObject({ key: "b", classEnd: true });
    expect(items[4]).toMatchObject({ key: "c", classStart: true });
  });

  it("makes one block of a list that isn't in class order", () => {
    const items = rosterItems(rows, { blocks: false, headings: true });
    expect(
      items.map((item) => item.kind === "student" && [item.classStart, item.classEnd]),
    ).toEqual([
      [true, false],
      [false, false],
      [false, false],
      [false, true],
    ]);
  });
});

describe("totals", () => {
  const counts = [
    { classId: "6", sectionId: "A", count: 21 },
    { classId: "6", sectionId: null, count: 3 },
    { classId: "7", sectionId: "C", count: 30 },
  ];

  it("counts a section, a class or the school", () => {
    expect(countIn(counts, { classId: "6", sectionId: "A" })).toBe(21);
    expect(countIn(counts, six)).toBe(24);
    expect(countIn(counts, wholeSchool)).toBe(54);
  });

  it("says 50+ only while the total isn't known", () => {
    expect(listTotal({ loaded: 50, hasMore: true, known: 554 })).toBe("554");
    expect(listTotal({ loaded: 50, hasMore: true, known: null })).toBe("50+");
    expect(listTotal({ loaded: 12, hasMore: false, known: 554 })).toBe("12");
  });
});

describe("stuckAt", () => {
  const blocks = [
    { top: 0, bottom: 400 },
    { top: 400, bottom: 800 },
  ];

  it("keeps no label at rest, when the block prints its own", () => {
    expect(stuckAt(blocks, 0, 46)).toBeNull();
  });

  it("keeps the block's label until the next one pushes it out", () => {
    expect(stuckAt(blocks, 100, 46)).toEqual({ index: 0, push: 0 });
    expect(stuckAt(blocks, 380, 46)).toEqual({ index: 0, push: -26 });
    expect(stuckAt(blocks, 401, 46)).toEqual({ index: 1, push: 0 });
  });
});

describe("measureList", () => {
  it("finds where each block starts and ends, leaving out the gap between classes", () => {
    const items = rosterItems([row("a", "6", "A"), row("c", "6", "B"), row("d", "7", "A")], {
      blocks: true,
      headings: false,
    });
    const at = measureList(items, { row: 46, heading: 32, gap: 8 });
    expect(at.offsets).toEqual([0, 46, 100]);
    expect(at.lengths).toEqual([46, 54, 54]);
    expect(at.classes.map(({ top, bottom }) => [top, bottom])).toEqual([
      [0, 92],
      [100, 146],
    ]);
    expect(at.sections.map(({ top, bottom }) => [top, bottom])).toEqual([
      [0, 46],
      [46, 92],
      [100, 146],
    ]);
  });
});

describe("rosterVisibleViews", () => {
  const counts = { current: 5, notPlaced: 0, left: 2, alumni: 0, all: 7 };

  it("always shows Current and All, and the rest only with someone in them", () => {
    expect(rosterVisibleViews("current", counts)).toEqual(["current", "left", "all"]);
  });

  it("keeps the open view after its last student has moved", () => {
    expect(rosterVisibleViews("alumni", counts)).toContain("alumni");
  });

  it("shows only the two fixed views before the counts arrive", () => {
    expect(rosterVisibleViews("current", undefined)).toEqual(["current", "all"]);
  });
});

describe("activeFilterCount", () => {
  it("counts each filter in use", () => {
    expect(activeFilterCount(emptyFilters)).toBe(0);
    expect(
      activeFilterCount({ ...emptyFilters, view: "left", gender: "female", hasDues: true }),
    ).toBe(3);
  });

  it("ignores a half-typed admission year", () => {
    expect(activeFilterCount({ ...emptyFilters, admissionYear: "20" })).toBe(0);
    expect(activeFilterCount({ ...emptyFilters, admissionYear: "2026" })).toBe(1);
  });
});
