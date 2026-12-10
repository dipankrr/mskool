import { describe, expect, it } from "vitest";

import {
  attendancePercent,
  countAttendance,
  countingStart,
  enrolledRanges,
  hasAttendanceMarks,
  isOnBooks,
  monthBounds,
  mskoolCoverage,
  schoolCountingStart,
} from "./attendance-counting";

/** Weekdays Mon-Fri between two ISO dates, inclusive. */
function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

describe("enrolledRanges", () => {
  it("starts on the enrolment date", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2025-09-01", leftOn: null, leavingHistory: [] }],
      "2025-09-02",
    );
    expect(ranges).toEqual([{ from: "2025-09-01", until: null }]);
    expect(isOnBooks(ranges, "2025-08-29")).toBe(false);
    expect(isOnBooks(ranges, "2025-09-01")).toBe(true);
  });

  it("drops the gap between leaving and rejoining", () => {
    const ranges = enrolledRanges(
      [
        {
          enrollmentDate: "2025-04-01",
          leftOn: null,
          leavingHistory: [{ leftOn: "2025-07-10", rejoinedOn: "2025-08-01" }],
        },
      ],
      null,
    );
    expect(ranges).toEqual([
      { from: "2025-04-01", until: "2025-07-10" },
      { from: "2025-08-01", until: null },
    ]);
    expect(isOnBooks(ranges, "2025-07-09")).toBe(true);
    expect(isOnBooks(ranges, "2025-07-10")).toBe(false);
    expect(isOnBooks(ranges, "2025-07-31")).toBe(false);
    expect(isOnBooks(ranges, "2025-08-01")).toBe(true);
  });

  it("stops on the day a student left", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2025-04-01", leftOn: "2025-10-15", leavingHistory: [] }],
      null,
    );
    expect(isOnBooks(ranges, "2025-10-14")).toBe(true);
    expect(isOnBooks(ranges, "2025-10-15")).toBe(false);
  });

  it("starts at the first mark when marks predate the enrolment date", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2026-11-01", leftOn: null, leavingHistory: [] }],
      "2025-07-07",
    );
    expect(ranges[0]!.from).toBe("2025-07-07");
  });

  it("counts from the first mark when no enrolment row was read", () => {
    expect(enrolledRanges([], "2025-07-07")).toEqual([{ from: "2025-07-07", until: null }]);
    expect(enrolledRanges([], null)).toEqual([]);
  });
});

describe("countAttendance", () => {
  const july = weekdays("2025-07-01", "2025-07-31"); // 23 weekdays
  const base = {
    workingDates: july,
    from: "2025-07-01",
    to: "2025-07-31",
    lateCountsAsPresent: true,
  };

  it("counts only the days a late joiner was on the books", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2025-07-21", leftOn: null, leavingHistory: [] }],
      null,
    );
    const counts = countAttendance({
      ...base,
      ranges,
      statuses: [{ date: "2025-07-21", status: "present" }],
    });
    // 21st-31st July 2025: Mon 21 to Thu 31 = 9 weekdays.
    expect(counts.workingDays).toBe(9);
    expect(counts.daysAttended).toBe(1);
  });

  it("ignores a mark on a day that is no longer a school day", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2025-04-01", leftOn: null, leavingHistory: [] }],
      null,
    );
    // 2 July was marked, then turned into a holiday: it leaves workingDates.
    const counts = countAttendance({
      ...base,
      workingDates: july.filter((d) => d !== "2025-07-02"),
      ranges,
      statuses: [
        { date: "2025-07-01", status: "present" },
        { date: "2025-07-02", status: "absent" },
      ],
    });
    expect(counts.workingDays).toBe(22);
    expect(counts.daysPresent).toBe(1);
    expect(counts.daysAbsent).toBe(0);
  });

  it("counts late as attended only when the school says so", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2025-04-01", leftOn: null, leavingHistory: [] }],
      null,
    );
    const statuses = [
      { date: "2025-07-01", status: "present" as const },
      { date: "2025-07-02", status: "late" as const },
      { date: "2025-07-03", status: "half_day" as const },
      { date: "2025-07-04", status: "absent" as const },
      { date: "2025-07-07", status: "on_leave" as const },
    ];
    const on = countAttendance({ ...base, ranges, statuses });
    expect(on).toMatchObject({
      daysPresent: 1,
      daysLate: 1,
      daysHalfDay: 1,
      daysAbsent: 1,
      daysOnLeave: 1,
      daysAttended: 2,
    });
    const off = countAttendance({ ...base, ranges, statuses, lateCountsAsPresent: false });
    expect(off.daysAttended).toBe(1);
    expect(off.daysPresent).toBe(1);
  });

  it("stops at asOf for the so-far figure", () => {
    const ranges = enrolledRanges(
      [{ enrollmentDate: "2025-04-01", leftOn: null, leavingHistory: [] }],
      null,
    );
    const statuses = weekdays("2025-07-01", "2025-07-10").map((date) => ({
      date,
      status: "present" as const,
    }));
    const whole = countAttendance({ ...base, ranges, statuses });
    const soFar = countAttendance({ ...base, ranges, statuses, asOf: "2025-07-10" });
    expect(whole.workingDays).toBe(23);
    expect(soFar.workingDays).toBe(8);
    expect(attendancePercent(soFar.daysAttended, soFar.workingDays)).toBe("100.00");
  });

  it("reports no marks as no figure", () => {
    const counts = countAttendance({ ...base, ranges: [], statuses: [] });
    expect(hasAttendanceMarks(counts)).toBe(false);
  });
});

describe("attendancePercent", () => {
  it("matches the database's two-decimal rounding", () => {
    expect(attendancePercent(2, 3)).toBe("66.67");
    expect(attendancePercent(1, 3)).toBe("33.33");
    expect(attendancePercent(1, 8)).toBe("12.50");
    expect(attendancePercent(0, 0)).toBe("0.00");
  });
});

describe("monthBounds", () => {
  it("knows month lengths, leap years included", () => {
    expect(monthBounds("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthBounds("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthBounds("2025-12")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });
});

describe("countingStart (a school that starts mid-session)", () => {
  it("starts an old admission at the school's first marked day", () => {
    expect(countingStart("2019-04-01", "2026-11-26")).toBe("2026-11-26");
  });

  it("keeps a later join date", () => {
    expect(countingStart("2026-12-05", "2026-11-26")).toBe("2026-12-05");
  });

  it("leaves the join date alone before anything is marked", () => {
    expect(countingStart("2026-04-01", null)).toBe("2026-04-01");
  });

  it("an existing child entered in November is not shown at 15%", () => {
    const workingDates = weekdays("2026-04-01", "2026-11-30");
    const ranges = enrolledRanges(
      [{ enrollmentDate: countingStart("2019-04-01", "2026-11-23"), leftOn: null, leavingHistory: [] }],
      "2026-11-23",
    );
    const statuses = weekdays("2026-11-23", "2026-11-27").map((date) => ({ date, status: "present" as const }));
    const counts = countAttendance({
      workingDates,
      statuses,
      ranges,
      from: "2026-04-01",
      to: "2027-03-31",
      asOf: "2026-11-27",
      lateCountsAsPresent: true,
    });
    expect([counts.workingDays, counts.daysAttended]).toEqual([5, 5]);
    expect(attendancePercent(counts.daysAttended, counts.workingDays)).toBe("100.00");
  });
});

describe("schoolCountingStart (ADR-087: first day on mskool)", () => {
  it("uses the first day on mskool when set, even when marking began later", () => {
    expect(schoolCountingStart("2026-12-15", "2027-01-05")).toBe("2026-12-15");
  });

  it("uses the first day on mskool when marks came earlier", () => {
    expect(schoolCountingStart("2026-12-15", "2026-12-01")).toBe("2026-12-15");
  });

  it("falls back to the school's first mark when no first day is set", () => {
    expect(schoolCountingStart(null, "2026-11-26")).toBe("2026-11-26");
    expect(schoolCountingStart(null, null)).toBeNull();
  });

  it("a session-start admission counts from the first day on mskool", () => {
    const start = countingStart("2026-04-01", schoolCountingStart("2026-12-15", null));
    expect(start).toBe("2026-12-15");
    // A child who joined after that day still counts from their own date.
    expect(countingStart("2027-01-10", schoolCountingStart("2026-12-15", null))).toBe("2027-01-10");
  });
});

describe("mskoolCoverage", () => {
  it("is fully when no first day is set", () => {
    expect(mskoolCoverage("2026-04-01", "2026-09-30", null)).toBe("fully");
  });

  it("is none for a term that ended before the first day", () => {
    expect(mskoolCoverage("2026-04-01", "2026-09-30", "2026-12-15")).toBe("none");
  });

  it("is partly for a term that straddles it, both ends inclusive", () => {
    expect(mskoolCoverage("2026-10-01", "2027-03-31", "2026-12-15")).toBe("partly");
    expect(mskoolCoverage("2026-10-01", "2026-12-15", "2026-12-15")).toBe("partly");
  });

  it("is fully when the period starts on or after the first day", () => {
    expect(mskoolCoverage("2026-12-15", "2027-03-31", "2026-12-15")).toBe("fully");
    expect(mskoolCoverage("2027-01-01", "2027-03-31", "2026-12-15")).toBe("fully");
  });
});
