import { planAdmitCards } from "@repo/contracts/admit-plan";

import {
  dayMonth,
  defaultExam,
  duesDay,
  examGroups,
  filterStudents,
  hueOf,
  initialsOf,
  weekdayDayMonth,
} from "./admit-print";

const exam = (id: string, firstDate: string | null, lastDate: string | null, paperCount = 6) => ({
  id,
  firstDate,
  lastDate,
  paperCount,
});

describe("admit print logic", () => {
  it("formats days like the mockup", () => {
    expect(dayMonth("2026-12-14")).toBe("14 Dec");
    expect(weekdayDayMonth("2026-12-14")).toBe("Mon 14 Dec");
    expect(weekdayDayMonth("2026-11-20")).toBe("Fri 20 Nov");
  });

  it("filters rows by dues", () => {
    const rows = [{ hasDues: true }, { hasDues: false }, { hasDues: null }];
    expect(filterStudents(rows, "all")).toHaveLength(3);
    expect(filterStudents(rows, "dues")).toHaveLength(1);
    expect(filterStudents(rows, "clear")).toHaveLength(2);
  });

  it("opens on the running or next exam, else the latest one held", () => {
    const today = "2026-11-20";
    const rows = [
      exam("ut1", "2026-10-08", "2026-10-10"),
      exam("hy", "2026-12-14", "2026-12-22"),
      exam("ut2", "2026-12-02", "2026-12-05"),
      exam("annual", null, null, 0),
    ];
    expect(defaultExam(rows, today)?.id).toBe("ut2");
    expect(defaultExam([rows[0]!, rows[3]!], today)?.id).toBe("ut1");
    expect(defaultExam([rows[3]!], today)).toBeNull();
    const groups = examGroups(rows, today);
    expect(groups.ahead.map((row) => row.id)).toEqual(["ut2", "hy", "annual"]);
    expect(groups.held.map((row) => row.id)).toEqual(["ut1"]);
  });

  it("picks the dues day", () => {
    const defaults = { examStart: "2026-12-14", today: "2026-11-20" };
    expect(duesDay({ kind: "exam" }, defaults)).toBe("2026-12-14");
    expect(duesDay({ kind: "today" }, defaults)).toBe("2026-11-20");
    expect(duesDay({ kind: "date", date: "2026-12-01" }, defaults)).toBe("2026-12-01");
  });

  it("names and colours", () => {
    expect(initialsOf("Aarav Gupta")).toBe("AG");
    expect(initialsOf("Meera")).toBe("ME");
    expect(hueOf("a")).toBe(hueOf("a"));
  });

  it("the shared plan counts the mockup's sheets", () => {
    const students = Array.from({ length: 38 }, (_, index) => ({
      studentId: `s${index}`,
      hasDues: index < 5,
    }));
    expect(planAdmitCards({ students, who: "everyone", dues: "card_notice", alsoNotices: false, layout: "two" })).toMatchObject({
      cards: 38,
      notices: 5,
      sheets: 22,
    });
  });
});
