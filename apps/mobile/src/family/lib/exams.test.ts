import {
  againstClass,
  plainAverage,
  changeFrom,
  daysUntil,
  endTime,
  examEntries,
  firstEntry,
  hundredths,
  isNewResult,
  nextPaper,
  oneRoom,
  share,
  wholePercent,
} from "./exams";
import type { ExamState } from "./exams";

const TODAY = "2026-12-17";
const exam = (id: string, state: ExamState, firstDate: string | null, lastDate: string | null = firstDate) => ({ id, name: id, state, firstDate, lastDate });
type Subject = { subjectId: string; counts: boolean; marks: string | null };
type Result = { id: string; kind: "exam" | "term" | "final"; examId: string | null; label: string } & (
  | { state: "withheld" }
  | { state: "published"; publishedAt: string; percent: string | null; subjects: Subject[] }
);
const result = (examId: string, publishedAt: string, percent = "80.00", subjects = ["m", "e"]): Result => ({
  id: `card-${examId}`,
  kind: "exam",
  examId,
  label: examId,
  state: "published",
  publishedAt: `${publishedAt}T08:00:00.000Z`,
  percent,
  subjects: subjects.map((subjectId) => ({ subjectId, counts: true, marks: "10.00" })),
});
const seen = (...ids: string[]) => new Set(ids.map((id) => `card-${id}`));

describe("family exam rules", () => {
  it("counts whole days across months", () => {
    expect(daysUntil("2026-11-07", "2026-11-07")).toBe(0);
    expect(daysUntil("2026-12-01", "2026-11-30")).toBe(1);
    expect(daysUntil("2026-11-02", "2026-11-07")).toBe(-5);
  });

  it("compares marks as decimals, and never calls a level class the highest", () => {
    expect(hundredths("72.5")).toBe(7250);
    expect(hundredths("0.10") + hundredths("0.20")).toBe(hundredths("0.30"));
    expect(wholePercent("86.80")).toBe(87);
    expect(wholePercent("86.49")).toBe(86);
    expect(againstClass("48.00", "34.20", "48.00")).toEqual({ kind: "highest" });
    expect(againstClass("44.00", "36.50", "46.00")).toEqual({ kind: "above", by: "7.00" });
    expect(againstClass("8.00", "6.46", "9.00", "10.00")).toEqual({ kind: "above", by: "1.50" });
    // The best mark stays the best when the average rounds up to it.
    expect(againstClass("48.00", "47.90", "48.00", "50.00")).toEqual({ kind: "highest" });
    expect(plainAverage("48.89", "100.00")).toBe("49.00");
    expect(againstClass("38.00", "40.00", "47.00")).toEqual({ kind: "below", by: "2.00" });
    expect(againstClass("40.00", "40.00", "40.00")).toEqual({ kind: "same" });
    expect(againstClass("40.00", null, null)).toBeNull();
    expect(share("45.00", "50.00")).toBe(0.9);
    expect(share(null, "50.00")).toBe(0);
    expect(share("1.00", "0.00")).toBe(0);
  });
});

describe("the exam chooser", () => {
  it("puts what is coming first, soonest first, then what is done, latest first", () => {
    const entries = examEntries(
      [
        exam("old", "results_out", "2026-07-27", "2026-07-31"),
        exam("annual", "upcoming", null),
        exam("ut3", "upcoming", "2027-01-18"),
        exam("practical", "marks_being_checked", "2026-12-15", "2026-12-16"),
      ],
      [result("old", "2026-08-10"), { id: "term1", kind: "term", examId: null, label: "Term 1", state: "published", publishedAt: "2026-10-02T00:00:00.000Z", percent: "81.00", subjects: [] }],
    );
    expect(entries.map((e) => [e.key, e.group])).toEqual([
      ["ut3", "coming"],
      ["annual", "coming"],
      ["practical", "done"],
      ["term1", "done"],
      ["old", "done"],
    ]);
    expect(entries.find((e) => e.key === "old")?.result?.id).toBe("card-old");
  });

  it("keeps a result whose date sheet is gone", () => {
    expect(examEntries([], [result("lost", "2026-08-10")]).map((e) => e.name)).toEqual(["lost"]);
  });

  it("knows a new card version, and that an old result is not news", () => {
    const card = result("ut2", "2026-12-16");
    expect(isNewResult(card, seen(), TODAY)).toBe(true);
    expect(isNewResult(card, seen("ut2"), TODAY)).toBe(false);
    expect(isNewResult({ ...card, id: "card-ut2-v2" }, seen("ut2"), TODAY)).toBe(true);
    expect(isNewResult(result("ut1", "2026-08-10"), seen(), TODAY)).toBe(false);
    expect(isNewResult({ id: "x", kind: "exam", examId: "ut2", label: "", state: "withheld" }, seen(), TODAY)).toBe(false);
  });
});

describe("which exam opens first", () => {
  const ongoing = exam("on", "ongoing", "2026-12-16", "2026-12-20");
  const soon = exam("soon", "upcoming", "2026-12-28");
  const far = exam("far", "upcoming", "2027-01-18");
  const past = exam("past", "results_out", "2026-12-07", "2026-12-11");
  const checking = exam("checking", "marks_being_checked", "2026-12-14");
  const first = (exams: ReturnType<typeof exam>[], results: Result[], opened = seen()) => firstEntry(examEntries(exams, results), opened, TODAY)?.key;
  const card = result("past", "2026-12-15");

  it("follows the order: on now, new result, soon, latest result, next exam", () => {
    expect(first([past, ongoing, soon], [card])).toBe("on");
    expect(first([past, soon], [card])).toBe("past");
    expect(first([past, soon], [card], seen("past"))).toBe("soon");
    expect(first([past, far], [card], seen("past"))).toBe("past");
    expect(first([far], [])).toBe("far");
    expect(first([checking], [])).toBe("checking");
    expect(first([], [])).toBeUndefined();
    // A held result gives way to one that can be read.
    const held: Result = { id: "held", kind: "term", examId: null, label: "Term 1", state: "withheld" };
    expect(first([past], [held, card], seen("past"))).toBe("past");
    expect(first([], [held])).toBe("held");
  });

  it("takes exactly 14 days as soon", () => {
    expect(first([past, exam("edge", "upcoming", "2026-12-31")], [card], seen("past"))).toBe("edge");
    expect(first([past, exam("edge", "upcoming", "2027-01-01")], [card], seen("past"))).toBe("past");
  });
});

describe("the change from the exam before", () => {
  const exams = [exam("ut2", "results_out", "2026-12-07"), exam("practical", "results_out", "2026-10-07"), exam("half", "results_out", "2026-09-14")];

  it("skips an exam in other subjects", () => {
    const entries = examEntries(exams, [
      result("ut2", "2026-12-15", "86.80", ["m", "e", "s", "b"]),
      result("practical", "2026-10-15", "95.00", ["s"]),
      result("half", "2026-09-30", "82.00", ["m", "e", "s"]),
    ]);
    expect(changeFrom(entries, "ut2")).toEqual({ name: "half", change: 5 });
    expect(changeFrom(entries, "half")).toBeNull();
  });

  it("says nothing without a percentage", () => {
    const graded = { ...result("ut2", "2026-12-15"), percent: null };
    expect(changeFrom(examEntries(exams, [graded, result("half", "2026-09-30")]), "ut2")).toBeNull();
  });
});

describe("papers", () => {
  const papers = [
    { examDate: "2026-12-17", startTime: "10:00", durationMinutes: 90, venue: "12" },
    { examDate: "2026-12-18", startTime: "10:00", durationMinutes: 90, venue: "12" },
  ];
  it("moves to the next paper once one has ended", () => {
    expect(nextPaper(papers, TODAY, "11:00")?.examDate).toBe("2026-12-17");
    expect(nextPaper(papers, TODAY, "11:30")?.examDate).toBe("2026-12-18");
    expect(nextPaper(papers, "2026-12-19", "09:00")).toBeNull();
  });
  it("works out the end and a shared room", () => {
    expect(endTime("10:00", 90)).toBe("11:30");
    expect(oneRoom(papers)).toBe("12");
    expect(oneRoom([...papers, { venue: "Lab" }])).toBeNull();
    expect(oneRoom([{ venue: null }])).toBeNull();
  });
});
