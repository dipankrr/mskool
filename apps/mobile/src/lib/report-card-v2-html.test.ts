import { isCardSnapshotV2, reportCardsV2Document } from "./report-card-v2-html";
import type { CardSnapshotV2 } from "./report-card-v2-html";

const snapshot: CardSnapshotV2 = {
  v: 2,
  result: { label: "Final result" },
  subjects: [
    { subjectId: "phy", name: "Physics", counts: true, partOf: null },
    { subjectId: "sup", name: "SUPW <co>", counts: false, partOf: null },
  ],
  student: {
    firstName: "Chitra",
    lastName: "R",
    admissionNumber: "A-12",
    rollNumber: "4",
    sectionName: "Sci",
    total: "50.95",
    fullMarks: "100.00",
    percent: "50.95",
    grade: "C1",
    passed: true,
    outcome: "compartment",
    ranks: { class: 2 },
    attendancePercent: "82.50",
    remark: "Keep going",
    subjects: [
      { subjectId: "phy", marks: "50.95", fullMarks: "100.00", grade: "C1", passed: true, absent: false, counts: true },
      { subjectId: "sup", marks: null, fullMarks: null, grade: "B1", passed: true, absent: false, counts: false },
    ],
  },
};

describe("v2 report card pages", () => {
  it("draws one page per card from the frozen snapshot only", () => {
    const doc = reportCardsV2Document([{ snapshot, version: 2, publishedAt: "2027-03-20T05:00:00Z" }], "Demo School", "Class 11", "final");
    expect(doc.html.match(/class="page"/g)).toHaveLength(1);
    expect(doc.html).toContain("50.95/100");
    expect(doc.html).toContain("Compartment");
    expect(doc.html).toContain("Class 11-Sci · roll 4 · A-12");
    expect(doc.html).toContain("version 2");
    expect(doc.html).toContain("SUPW &lt;co&gt;");
    expect(doc.html).not.toContain("SUPW <co>");
  });

  it("knows a v2 snapshot from an old one", () => {
    expect(isCardSnapshotV2(snapshot)).toBe(true);
    expect(isCardSnapshotV2({ student: {}, totals: {} })).toBe(false);
  });
});
