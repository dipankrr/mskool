import {
  cellState,
  classesLine,
  completeCount,
  dayLabel,
  dayTile,
  durationLabel,
  holdingUp,
  outOf,
  partTags,
  partsPass,
  plainNumber,
  shortRange,
  placedOnly,
  subjectCards,
  toVerify,
  weightsFollowMax,
  weightsFromMax,
} from "./exam-view";
import type { ProgressRow } from "./exam-view";

const row = (over: Partial<ProgressRow>): ProgressRow => ({
  scheduleId: "s1",
  classId: "c7",
  sectionId: "a",
  students: 40,
  entered: 0,
  verified: 0,
  teacher: null,
  ...over,
});

describe("dates", () => {
  it("shortens ranges inside a month, across months and across years", () => {
    expect(shortRange("2026-11-14", "2026-11-22")).toBe("14–22 Nov");
    expect(shortRange("2026-11-28", "2026-12-03")).toBe("28 Nov – 3 Dec");
    expect(shortRange("2026-12-29", "2027-01-03")).toBe("29 Dec 2026 – 3 Jan 2027");
    expect(shortRange("2026-11-14", "2026-11-14")).toBe("14 Nov");
    expect(shortRange("2026-11-14", null)).toBe("14 Nov");
    expect(shortRange(null, "2026-11-14")).toBeNull();
  });

  it("builds the day tile from local parts", () => {
    expect(dayTile("2026-03-07")).toEqual({ weekday: "Sat", day: "7", month: "Mar" });
    expect(dayLabel("2026-03-09")).toBe("Mon 9 Mar");
    expect(dayTile("")).toBeNull();
  });

  it("says durations the way a date sheet does", () => {
    expect(durationLabel(180)).toBe("3 h");
    expect(durationLabel(90)).toBe("1½ h");
    expect(durationLabel(135)).toBe("2 h 15 min");
    expect(durationLabel(45)).toBe("45 min");
  });

  it("names classes once", () => {
    expect(classesLine(["Class 6", "Class 7", "Class 8"])).toBe("Classes 6, 7, 8");
    expect(classesLine(["Class 7"])).toBe("Class 7");
    expect(classesLine(["Nursery"])).toBe("Class Nursery");
    expect(classesLine([])).toBeNull();
  });
});

describe("progress", () => {
  it("states each cell", () => {
    expect(cellState(row({ entered: 40 }))).toBe("done");
    expect(cellState(row({ entered: 18 }))).toBe("part");
    expect(cellState(row({ entered: 0 }))).toBe("none");
    expect(cellState(row({ students: 0 }))).toBe("empty");
  });

  it("counts complete papers, leaving out empty sections", () => {
    expect(
      completeCount([row({ entered: 40 }), row({ entered: 3 }), row({ students: 0 })]),
    ).toEqual({ done: 1, total: 2 });
  });

  it("folds a paper's open sections into one row, most owed first", () => {
    const out = holdingUp([
      row({ scheduleId: "sci", sectionId: "a", entered: 40 }),
      row({ scheduleId: "sci", sectionId: "b", entered: 18, teacher: "Ms. Nair" }),
      row({ scheduleId: "sst", sectionId: "a", students: 38 }),
      row({ scheduleId: "sst", sectionId: "b", teacher: "Mr. Rao" }),
      row({ scheduleId: "art", sectionId: "a", students: 0 }),
    ]);
    expect(out.map((h) => h.scheduleId)).toEqual(["sst", "sci"]);
    expect(out[0]).toMatchObject({ sectionIds: ["a", "b"], left: 78, started: false, teachers: ["Mr. Rao"] });
    expect(out[1]).toMatchObject({ sectionIds: ["b"], left: 22, started: true });
  });

  it("puts an unstarted paper before a started one of the same size", () => {
    const out = holdingUp([
      row({ scheduleId: "x", students: 10, entered: 5 }),
      row({ scheduleId: "y", students: 5, entered: 0 }),
    ]);
    expect(out.map((h) => h.scheduleId)).toEqual(["y", "x"]);
  });

  it("lists only rows with marks waiting for a reviewer", () => {
    const out = toVerify([
      row({ scheduleId: "m", entered: 38, verified: 0 }),
      row({ scheduleId: "e", entered: 12, verified: 0 }),
      row({ scheduleId: "h", entered: 40, verified: 40 }),
    ]);
    expect(out.map((r) => [r.scheduleId, r.waiting])).toEqual([
      ["m", 38],
      ["e", 12],
    ]);
  });
});

describe("marking", () => {
  const theory = { name: "Theory", maxMarks: "70.00", passMarks: "23.00", isMandatoryPass: true };
  const practical = { name: "Practical", maxMarks: "30.00", passMarks: "10.00", isMandatoryPass: false };

  it("tags parts and flags must-pass only when there is more than one part", () => {
    expect(partTags([theory, practical])).toEqual([
      { label: "Theory 70 · must pass", must: true },
      { label: "Practical 30", must: false },
    ]);
    expect(partTags([{ ...theory, maxMarks: "100" }])).toEqual([{ label: "Theory 100", must: false }]);
  });

  it("adds up out-of and pass", () => {
    expect(outOf([theory, practical])).toBe(100);
    expect(partsPass([theory, practical])).toBe(33);
    expect(plainNumber("33.50")).toBe("33.5");
  });

  it("derives weights from max marks, summing to exactly 100", () => {
    expect(weightsFromMax(["70", "30"])).toEqual(["70", "30"]);
    expect(weightsFromMax(["50"])).toEqual(["100"]);
    const thirds = weightsFromMax(["1", "1", "1"]).map(Number);
    expect(thirds.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 5);
  });

  it("keeps the weight column when stored weights don't follow max marks", () => {
    expect(weightsFollowMax([{ maxMarks: "80", weightagePercentage: "80.00" }, { maxMarks: "20", weightagePercentage: "20.00" }])).toBe(true);
    expect(weightsFollowMax([{ maxMarks: "80", weightagePercentage: "50.00" }, { maxMarks: "20", weightagePercentage: "50.00" }])).toBe(false);
  });
});

describe("subjectCards", () => {
  const clock = (hhmm: string) => (hhmm === "09:00" ? "9:00 am" : "11:00 am");
  const args = {
    classSectionIds: ["a", "b"],
    sectionName: (id: string) => (id === "a" ? "7-A" : "7-B"),
    subjectName: (id: string) => id,
    clock,
  };
  const sit = (subjectId: string, sectionId: string | null, examDate: string, startTime = "09:00") => ({
    subjectId,
    sectionId,
    examDate,
    startTime,
    durationMinutes: 180,
    venue: null,
  });

  it("orders by date with undated papers first, one card per subject", () => {
    const out = subjectCards(
      [sit("Maths", null, "2026-03-04"), sit("English", null, "2026-03-02"), sit("Hindi", null, "")],
      args,
    );
    expect(out.map((card) => card.subjectId)).toEqual(["Hindi", "English", "Maths"]);
    expect(out.every((card) => card.exception === null)).toBe(true);
  });

  it("names a section that sits on another day", () => {
    const [card] = subjectCards([sit("Science", "a", "2026-03-07"), sit("Science", "b", "2026-03-09", "11:00")], args);
    expect(card!.base.sectionId).toBe("a");
    expect(card!.exception).toBe("7-B on Mon 9 · 11:00 am");
  });

  it("says when only some sections sit it", () => {
    const [card] = subjectCards([sit("Sanskrit", "a", "2026-03-11")], args);
    expect(card!.exception).toBe("Only 7-A");
  });

  it("keeps identical section sittings quiet", () => {
    const [card] = subjectCards([sit("Art", "a", "2026-03-11"), sit("Art", "b", "2026-03-11")], args);
    expect(card!.exception).toBeNull();
  });
});

describe("placedOnly", () => {
  it("drops the no-section row only where the class has sections", () => {
    const rows = [
      { classId: "6", sectionId: "a" },
      { classId: "6", sectionId: null },
      { classId: "nursery", sectionId: null },
    ];
    expect(placedOnly(rows, new Set(["6"]))).toEqual([
      { classId: "6", sectionId: "a" },
      { classId: "nursery", sectionId: null },
    ]);
  });
});
