import {
  clampMonth,
  dayLook,
  earnedRuns,
  fullMonths,
  monthBounds,
  monthGrid,
  monthKeyOf,
  nextBadge,
  runs,
  shiftMonth,
  unmarkedDays,
  wholePercent,
} from "./attendance";
import type { DayLook, MonthDay, SeenDay } from "./attendance";

const day = (date: string, extra: Partial<MonthDay> = {}): MonthDay => ({
  date,
  dayType: "working",
  label: null,
  enrolled: true,
  status: "present",
  ...extra,
});

describe("family attendance rules", () => {
  it("steps months across year ends", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-04", -11)).toBe("2025-05");
    expect(monthKeyOf("2026-11-07")).toBe("2026-11");
    expect(clampMonth("2027-02", "2026-04", "2026-11")).toBe("2026-11");
  });

  it("bounds months from the first term to today", () => {
    expect(monthBounds("2026-11-07", ["2026-10-01", "2026-04-01"])).toEqual({ first: "2026-04", last: "2026-11" });
    expect(monthBounds("2026-11-07", [])).toEqual({ first: "2025-12", last: "2026-11" });
  });

  it("lays a month out Monday first with blanks", () => {
    // November 2026 starts on a Sunday: six blanks, then the 1st.
    const weeks = monthGrid("2026-11", [day("2026-11-02")]);
    expect(weeks[0]!.slice(0, 6).every((c) => c.kind === "blank")).toBe(true);
    expect(weeks[0]![6]).toMatchObject({ kind: "day", day: 1, info: null });
    expect(weeks.flat().filter((c) => c.kind === "day")).toHaveLength(30);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[1]![0]).toMatchObject({ kind: "day", day: 2, info: { status: "present" } });
  });

  it("counts working days nobody marked", () => {
    const c = { workingDays: 21, daysPresent: 4, daysLate: 1, daysHalfDay: 0, daysAbsent: 0, daysOnLeave: 0 };
    expect(unmarkedDays(c)).toBe(16);
    expect(unmarkedDays({ ...c, workingDays: 5 })).toBe(0);
  });

  it("reads each day for a family", () => {
    const today = "2026-11-07";
    expect(dayLook(day("2026-11-02"), "2026-11-02", today)).toBe("present");
    expect(dayLook(day("2026-11-03", { status: "absent" }), "2026-11-03", today)).toBe("absent");
    expect(dayLook(day("2026-11-04", { status: "not_marked" }), "2026-11-04", today)).toBe("notMarked");
    expect(dayLook(day("2026-11-09", { status: "not_marked" }), "2026-11-09", today)).toBe("upcoming");
    expect(dayLook(day("2026-11-08", { dayType: "weekend", status: null }), "2026-11-08", today)).toBe("holiday");
    expect(dayLook(day("2026-11-05", { enrolled: false }), "2026-11-05", today)).toBe("notEnrolled");
    expect(dayLook(null, "2026-11-20", today)).toBe("upcoming");
    expect(dayLook(day("2026-11-10"), "2026-11-10", today)).toBe("upcoming");
    expect(dayLook(null, "2026-11-01", today)).toBe("none");
  });
});

describe("runs and badges", () => {
  const day = (n: number, look: DayLook): SeenDay => ({ date: `2026-12-${String(n).padStart(2, "0")}`, look, label: null });

  it("a holiday or an unmarked day keeps the run; a missed day ends it", () => {
    const days = [day(1, "present"), day(2, "holiday"), day(3, "late"), day(4, "notMarked"), day(5, "halfDay"), day(6, "absent"), day(7, "present"), day(8, "upcoming")];
    expect(runs(days)).toEqual({ current: 1, best: 3 });
    expect(runs([...days, day(9, "leave")])).toEqual({ current: 0, best: 3 });
    expect(runs([])).toEqual({ current: 0, best: 0 });
  });

  it("badges follow the longest run", () => {
    expect(nextBadge(0)).toBe(5);
    expect(nextBadge(5)).toBe(10);
    expect(nextBadge(200)).toBeNull();
    expect(earnedRuns(4)).toEqual([]);
    expect(earnedRuns(20)).toEqual([20, 10, 5]);
  });

  it("a full month is over and has nothing missed", () => {
    const counts = (workingDays: number, daysAttended: number) => ({ workingDays, daysAttended });
    const months = [
      { month: "2026-10", counts: counts(12, 12) },
      { month: "2026-11", counts: counts(22, 21) },
      { month: "2026-12", counts: counts(5, 5) },
    ];
    expect(fullMonths(months, "2026-12-17")).toEqual(["2026-10"]);
    expect(fullMonths([{ month: "2026-10", counts: null }], "2026-12-17")).toEqual([]);
  });
});

it("never rounds a missed day away", () => {
  expect(["100.00", "99.51", "95.65", "0.40", "0.00"].map(wholePercent)).toEqual([100, 99, 96, 1, 0]);
});
