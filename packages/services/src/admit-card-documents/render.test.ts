import { planAdmitCards, type AdmitPaper } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { dateRange, monthOf, renderAdmitCards, timeRange, type AdmitCardStudent } from "./render";

// Class 8 A from the approved mockup: 38 students, 5 with dues.
const roster = Array.from({ length: 38 }, (_, index) => ({
  studentId: `s${index + 1}`,
  hasDues: [1, 6, 7, 9, 30].includes(index + 1),
}));

const plan = (over: Partial<Parameters<typeof planAdmitCards>[0]> = {}) =>
  planAdmitCards({
    students: roster,
    who: "everyone",
    dues: "card_notice",
    alsoNotices: false,
    layout: "two",
    ...over,
  });

describe("planAdmitCards", () => {
  it("everyone with card + notice: 38 cards, 5 notices, 22 sheets", () => {
    const out = plan();
    expect(out).toMatchObject({ cards: 38, notices: 5, held: 0, sheets: 22 });
    // Clear cards first, in roll order; card-and-notice sheets after.
    expect(out.pieces.slice(0, 2).map((p) => p.studentId)).toEqual(["s2", "s3"]);
    expect(out.pieces.slice(-5).every((p) => p.kind === "card_notice")).toBe(true);
  });

  it("clear only, with and without notices for the held: 20 and 17 sheets", () => {
    expect(plan({ who: "clear", alsoNotices: true })).toMatchObject({ cards: 33, notices: 5, held: 0, sheets: 20 });
    expect(plan({ who: "clear" })).toMatchObject({ cards: 33, notices: 0, held: 5, sheets: 17 });
  });

  it("everyone + hold is the same pages as clear only", () => {
    expect(plan({ dues: "hold" }).pieces).toEqual(plan({ who: "clear" }).pieces);
  });

  it("notice only holds the card and prints the notice after the cards", () => {
    const out = plan({ dues: "notice" });
    expect(out).toMatchObject({ cards: 33, notices: 5, held: 5, sheets: 20 });
    expect(out.pieces.at(-1)).toEqual({ studentId: "s30", kind: "notice" });
  });

  it("amount on card and card only keep roll order among the cards", () => {
    const out = plan({ dues: "amount" });
    expect(out).toMatchObject({ cards: 38, notices: 0, sheets: 19 });
    expect(out.pieces[0]).toEqual({ studentId: "s1", kind: "card_amount" });
    expect(plan({ dues: "card" }).pieces.every((p) => p.kind === "card")).toBe(true);
  });

  it("dues only and selected", () => {
    expect(plan({ who: "dues" })).toMatchObject({ cards: 5, notices: 5, sheets: 5 });
    expect(plan({ who: "dues", dues: "hold" }).pieces).toEqual([]);
    expect(plan({ who: "selected", selected: ["s1", "s3", "s5"] })).toMatchObject({ cards: 3, notices: 1, sheets: 2 });
  });

  it("one per A4 gives every half its own sheet", () => {
    expect(plan({ layout: "one" })).toMatchObject({ sheets: 38 });
  });

  it("a caller who cannot see fees prints everyone as clear", () => {
    const blind = roster.map((row) => ({ ...row, hasDues: null }));
    expect(planAdmitCards({ students: blind, who: "everyone", dues: "hold", alsoNotices: false, layout: "two" })).toMatchObject({
      cards: 38,
      held: 0,
    });
  });
});

describe("dates and times", () => {
  it("prints ranges the way a school writes them", () => {
    expect(dateRange("2026-12-14", "2026-12-22")).toBe("14 – 22 Dec 2026");
    expect(dateRange("2026-11-28", "2026-12-04")).toBe("28 Nov – 4 Dec 2026");
    expect(dateRange("2026-12-14", "2026-12-14")).toBe("14 Dec 2026");
    expect(dateRange(null, null)).toBe("");
    expect(monthOf("2026-12-14")).toBe("December 2026");
    expect(timeRange("10:00", 180)).toBe("10:00 – 1:00");
    expect(timeRange("09:30", 150)).toBe("9:30 – 12:00");
  });
});

describe("renderAdmitCards", () => {
  const papers: AdmitPaper[] = [
    { subjectName: "English", sectionId: null, examDate: "2026-12-14", startTime: "10:00", durationMinutes: 180, venue: "Room 12" },
    { subjectName: "Maths <b>", sectionId: null, examDate: "2026-12-16", startTime: "10:00", durationMinutes: 180, venue: null },
  ];
  const student = (id: string, due: string | null): AdmitCardStudent => ({
    studentId: id,
    name: `Student ${id}`,
    admissionNumber: `2019/${id}`,
    rollNumber: id,
    className: "Class 8",
    sectionName: "A",
    parentName: "Vikram Gupta",
    photoDataUri: null,
    qrSvg: null,
    papers,
    due,
    dueLines: due ? [{ label: "November 2026 Tuition", amount: "750.00" }, { label: "December 2026 Tuition", amount: "750.00" }] : [],
    upiSvg: null,
  });
  const base = {
    school: { name: "Sunrise Public School", addressLine: "12 Lake Road, Siliguri", logoDataUri: null, sessionName: "2026-27" },
    exam: { name: "Half-yearly Examination", termName: "Term 1" },
    students: new Map([
      ["1", student("1", "1500.00")],
      ["2", student("2", null)],
      ["3", student("3", null)],
    ]),
    timetable: true,
    duesAsOf: "2026-12-14",
    today: "2026-11-20",
    upiImageDataUri: null,
    upiPayee: null,
  };

  it("pairs cards on a sheet and gives card + notice a sheet of its own", () => {
    const out = renderAdmitCards({
      ...base,
      layout: "two",
      pieces: [
        { studentId: "2", kind: "card" },
        { studentId: "3", kind: "card" },
        { studentId: "1", kind: "card_notice" },
      ],
    });
    expect(out.html.match(/class="page/g)).toHaveLength(2);
    expect(out.html).toContain("ADMIT CARD");
    expect(out.html).toContain("DUE NOTICE");
    expect(out.html).toContain("₹1,500");
    expect(out.html).toContain("14 – 16 Dec 2026");
    // Typed text is escaped.
    expect(out.html).toContain("Maths &lt;b&gt;");
    expect(out.html).not.toContain("held at the school office");
    expect(out).toMatchObject({ width: 595, height: 842 });
  });

  it("puts the amount on the card, and hides the timetable when asked", () => {
    const out = renderAdmitCards({
      ...base,
      timetable: false,
      layout: "one",
      pieces: [{ studentId: "1", kind: "card_amount" }],
    });
    expect(out.html).toContain("Fees due ₹1,500");
    expect(out.html).toContain("December 2026");
    expect(out.html).toContain("Invigilator</span>");
    expect(out.html).not.toContain("<th>Date</th>");
  });

  it("a held student's notice says the card is waiting", () => {
    const out = renderAdmitCards({ ...base, layout: "two", pieces: [{ studentId: "1", kind: "notice" }] });
    expect(out.html).toContain("held at the school office");
    expect(out.html.match(/class="page/g)).toHaveLength(1);
  });
});
