import { cardColumns, isCardSnapshot, reportCardsDocument, type CardSet, type CardSheet, type CardSnapshot } from "./report-card-html";

const sheet: CardSheet = {
  v: 3,
  columns: [
    { key: "0:term:t1", label: "Term 1", parts: null },
    { key: "0:term:t2", label: "Term 2", parts: null },
  ],
  subjects: [
    { subjectId: "phy", name: "Physics", counts: true, partOf: null },
    { subjectId: "sup", name: "SUPW <co>", counts: false, partOf: null },
  ],
  ranks: { s1: { class: 2, section: 1 } },
};

const snapshot: CardSnapshot = {
  v: 3,
  result: { kind: "final", label: "Final result" },
  card: {
    total: "50.95",
    fullMarks: "100.00",
    percent: "50.95",
    grade: "C1",
    passed: true,
    outcome: "compartment",
    attendance: { attended: 165, working: 200, percent: "82.50" },
    remark: "Keep going",
    subjects: [
      {
        subjectId: "phy",
        marks: "50.95",
        fullMarks: "100.00",
        grade: "C1",
        passed: true,
        absent: false,
        counts: true,
        cells: [
          { column: "0:term:t1", marks: "41.00", fullMarks: "100.00", grade: null, absent: false, used: false },
          { column: "0:term:t2", marks: "50.95", fullMarks: "100.00", grade: null, absent: false, used: true },
        ],
      },
      { subjectId: "sup", marks: null, fullMarks: null, grade: "B1", passed: true, absent: false, counts: false, cells: [] },
    ],
  },
};

const set: CardSet = {
  schoolName: "Demo School",
  className: "Class 11",
  sheet,
  cards: [
    {
      studentId: "s1",
      student: { firstName: "Chitra", lastName: "R", admissionNumber: "A-12", rollNumber: "4", sectionName: "Sci" },
      version: 2,
      publishedAt: "2027-03-20T05:00:00Z",
      snapshot,
    },
  ],
};

describe("report card pages", () => {
  it("draws one page per card from the frozen card, the class sheet and the live name", () => {
    const { document, count } = reportCardsDocument(set, "final");
    expect(count).toBe(1);
    expect(document.html.match(/class="page"/g)).toHaveLength(1);
    expect(document.html).toContain("50.95/100");
    expect(document.html).toContain("Compartment");
    expect(document.html).toContain("Class 11-Sci · roll 4 · A-12");
    expect(document.html).toContain("Rank 2 in class");
    expect(document.html).toContain("165 of 200 days");
    expect(document.html).toContain("version 2");
    expect(document.html).toContain("SUPW &lt;co&gt;");
    expect(document.html).not.toContain("SUPW <co>");
  });

  it("prints each column, striking the one best N left out", () => {
    const { document } = reportCardsDocument(set, "final");
    expect(document.html).toContain("<th class=\"r\">Term 1</th><th class=\"r\">Term 2</th>");
    expect(document.html).toContain("<s>41/100</s>");
  });

  it("prints one student's card, and nothing without a sheet", () => {
    expect(reportCardsDocument(set, "x", "s2").count).toBe(0);
    expect(reportCardsDocument({ ...set, sheet: null }, "x").count).toBe(0);
  });

  it("merges one exam's columns across subject lines and names the part", () => {
    const lines: CardSheet = {
      ...sheet,
      columns: [
        { key: "0:exam:pt", label: "PT 1", parts: ["theory"] },
        { key: "1:exam:an", label: "Annual", parts: ["practical"] },
        { key: "2:exam:pt", label: "PT 1", parts: null },
        { key: "3:exam:hy", label: "Half-yearly", parts: null },
      ],
    };
    const cell = (column: string) => ({ column, marks: "1", fullMarks: "2", grade: null, absent: false, used: true });
    const cols = cardColumns(lines, [{ cells: [cell("0:exam:pt"), cell("1:exam:an")] }, { cells: [cell("2:exam:pt")] }]);
    expect(cols).toEqual([
      { label: "PT 1 · Theory", keys: ["0:exam:pt"] },
      { label: "Annual · Practical", keys: ["1:exam:an"] },
      { label: "PT 1", keys: ["2:exam:pt"] },
    ]);
  });

  it("knows a current card from an old one", () => {
    expect(isCardSnapshot(snapshot)).toBe(true);
    expect(isCardSnapshot({ v: 2, student: {} })).toBe(false);
  });
});
