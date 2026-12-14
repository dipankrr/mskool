import {
  chooseClass,
  chooseShow,
  classLabel,
  everyone,
  inChunks,
  isFiltered,
  knownPlace,
  opensCollect,
  owesLabel,
  readParams,
  sectionLabel,
  standing,
  uniqueStudents,
} from "./logic";

describe("readParams", () => {
  it("opens Collect on everyone, in class order", () => {
    expect(readParams({})).toEqual({
      mode: "collect",
      focus: false,
      filters: everyone,
      sort: "class",
    });
  });

  it("reads what a link asks for", () => {
    expect(readParams({ mode: "browse", focus: "1", show: "paid", sort: "oldest" })).toEqual({
      mode: "browse",
      focus: true,
      filters: { ...everyone, show: "paid" },
      sort: "oldest",
    });
  });

  it("ignores values it doesn't know", () => {
    const read = readParams({ mode: "x", focus: "yes", show: "late", sort: "", month: "2026-13" });
    expect(read).toEqual(readParams({}));
  });

  it("shows who owes when there is a month, whatever show says", () => {
    expect(readParams({ month: "2026-08", show: "paid" }).filters).toMatchObject({
      show: "owes",
      month: "2026-08",
    });
    expect(readParams({ month: ["previous"] }).filters.month).toBe("previous");
  });
});

describe("filters", () => {
  const august = { show: "owes", month: "2026-08", classId: "c7", sectionId: "a" } as const;

  it("drops the month with any chip, its own included, and keeps the class", () => {
    expect(chooseShow(august, "paid")).toEqual({ ...august, show: "paid", month: null });
    expect(chooseShow(august, "owes")).toEqual({ ...august, month: null });
  });

  it("drops the section when the class changes", () => {
    expect(chooseClass(august, "c8")).toEqual({ ...august, classId: "c8", sectionId: null });
  });

  it("knows when something narrows the list", () => {
    expect(isFiltered(everyone)).toBe(false);
    expect(isFiltered(chooseClass(everyone, "c7"))).toBe(true);
    expect(isFiltered(chooseShow(everyone, "owes"))).toBe(true);
  });

  it("forgets a class or section the session doesn't have, once the lists are in", () => {
    const classes = [{ id: "c7" }];
    expect(knownPlace(august, undefined, undefined)).toBe(august);
    expect(knownPlace(august, classes, [{ id: "a" }])).toBe(august);
    expect(knownPlace(august, classes, [])).toEqual({ ...august, sectionId: null });
    expect(knownPlace(august, [], [])).toEqual({ ...august, classId: null, sectionId: null });
  });
});

describe("labels", () => {
  it("says Class once", () => {
    expect(classLabel("7", "B")).toBe("Class 7 B");
    expect(classLabel("Class 7", "B")).toBe("Class 7 B");
    expect(classLabel("XII", null)).toBe("Class XII");
    expect(classLabel("Nursery", "A")).toBe("Nursery A");
  });

  it("names short sections and months", () => {
    expect(sectionLabel("A")).toBe("Section A");
    expect(sectionLabel("Rabindranath")).toBe("Rabindranath");
    expect(owesLabel(null)).toBe("Owes");
    expect(owesLabel("2026-08")).toBe("Owes for August");
    expect(owesLabel("previous")).toBe("Owes from last year");
  });
});

describe("a student's row", () => {
  const paid = { billed: true, dueNow: "0.00" };
  const owes = { billed: true, dueNow: "4500.00", monthDue: "1500.00" };
  const unbilled = { billed: false, dueNow: "0.00" };
  const oldDuesOnly = { billed: false, dueNow: "900.00" };

  it("shows the month's amount only when a month is picked", () => {
    expect(standing(owes, null)).toEqual({ kind: "due", amount: "4500.00" });
    expect(standing(owes, "2026-08")).toEqual({ kind: "due", amount: "1500.00" });
    expect(standing(paid, null)).toEqual({ kind: "paid" });
    expect(standing(unbilled, null)).toEqual({ kind: "not_billed" });
    expect(standing(oldDuesOnly, null)).toEqual({ kind: "due", amount: "900.00" });
  });

  it("opens Collect for anyone who can pay, also ahead", () => {
    expect(opensCollect(owes, "collect", true)).toBe(true);
    expect(opensCollect(paid, "collect", true)).toBe(true);
    expect(opensCollect(oldDuesOnly, "collect", true)).toBe(true);
    expect(opensCollect(unbilled, "collect", true)).toBe(false);
    expect(opensCollect(owes, "browse", true)).toBe(false);
    expect(opensCollect(owes, "collect", false)).toBe(false);
  });
});

it("keeps one row per student across pages, and splits them evenly", () => {
  const rows = ["a", "b", "a", "c"].map((studentId) => ({ studentId }));
  expect(uniqueStudents(rows).map((row) => row.studentId)).toEqual(["a", "b", "c"]);
  expect(inChunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  expect(inChunks([], 2)).toEqual([]);
});
