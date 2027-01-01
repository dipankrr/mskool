import { describe, expect, it } from "vitest";
import { CAPACITY, type SlipFeeItem } from "./lines";
import { renderAdmissionSlips, type SlipRenderInput, type SlipStudent } from "./render";

const due = (headName: string, dueDate: string, amount: number, paid = 0, month: number | null = null): SlipFeeItem => ({
  headName,
  period: month ? "January" : null,
  periodMonth: month,
  periodYear: month ? 2027 : null,
  dueDate,
  amount: BigInt(amount * 100),
  paid: BigInt(paid * 100),
  balance: BigInt((amount - paid) * 100),
  waived: false,
  previous: false,
});

const student: SlipStudent = {
  studentId: "s1",
  name: "Riya <Sharma>",
  admissionNumber: "2026/0142",
  admissionDate: "2026-12-03",
  dateOfBirth: "2018-03-14",
  gender: "female",
  bloodGroup: "B+",
  className: "Class 3",
  sectionName: "A",
  rollNumber: "27",
  sessionName: "2026-27",
  address: null,
  photoDataUri: null,
  family: [{ relation: "Mother", name: "Neha Sharma", phone: "9832041177", occupation: null }],
  signInPhone: "9832041177",
  join: null,
  items: [due("Admission fee", "2026-12-03", 5000, 5000), due("Tuition", "2027-01-10", 1500, 0, 1)],
  receiptsToday: ["R-0871"],
};

const base: SlipRenderInput = {
  school: { name: "Green Valley School", addressLine: "Station Road", contactLine: "", logoDataUri: null },
  students: [student],
  layout: "two",
  fees: "admission",
  today: "2026-12-03",
  appQrSvg: "<svg></svg>",
};

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("renderAdmissionSlips", () => {
  it("two copies: a parent half with the app box and an office half without", () => {
    const doc = renderAdmissionSlips(base);
    expect(doc.sheets).toBe(1);
    expect(doc.slips).toBe(1);
    expect(doc.fullPage).toBe(0);
    expect(count(doc.html, 'class="half"')).toBe(2);
    expect(doc.html).toContain("PARENT COPY");
    expect(doc.html).toContain("OFFICE COPY");
    expect(count(doc.html, 'class="app"')).toBe(1);
    expect(doc.html).toContain("Received by");
  });

  it("escapes what people typed", () => {
    const doc = renderAdmissionSlips(base);
    expect(doc.html).toContain("Riya &lt;Sharma&gt;");
    expect(doc.html).not.toContain("<Sharma>");
  });

  it("prints the fee table with today's receipt and the session totals", () => {
    const doc = renderAdmissionSlips(base);
    expect(doc.html).toContain("Paid today · Receipt R-0871");
    expect(doc.html).toContain("₹6,500");
    expect(doc.html).toContain("₹5,000");
    expect(doc.html).toContain("₹1,500");
  });

  it("no fees: no table at all", () => {
    const doc = renderAdmissionSlips({ ...base, fees: "none" });
    expect(doc.html).not.toContain('class="ft"');
  });

  it("no fee plan yet: says so instead of an empty table", () => {
    const doc = renderAdmissionSlips({ ...base, students: [{ ...student, items: [] }] });
    expect(doc.html).toContain("No fees are set for this student yet");
  });

  it("fees too long for half A4: two full pages, one per copy", () => {
    const items = Array.from({ length: CAPACITY.half[8] + 2 }, (_, index) => due(`Fee ${index}`, "2026-12-03", 100));
    const doc = renderAdmissionSlips({ ...base, students: [{ ...student, items }] });
    expect(doc.fullPage).toBe(1);
    expect(doc.sheets).toBe(2);
    expect(count(doc.html, 'class="full"')).toBe(2);
  });

  it("one page: the parent's copy only, with due dates", () => {
    const doc = renderAdmissionSlips({ ...base, layout: "one", fees: "instalments" });
    expect(doc.sheets).toBe(1);
    expect(doc.html).not.toContain("OFFICE COPY");
    expect(doc.html).toContain("Due by");
  });

  it("each student starts a fresh sheet", () => {
    const doc = renderAdmissionSlips({ ...base, students: [student, { ...student, studentId: "s2" }] });
    expect(doc.sheets).toBe(2);
    expect(count(doc.html, "page break")).toBe(1);
  });

  it("the joining code is on the parent's copy only", () => {
    const doc = renderAdmissionSlips({ ...base, students: [{ ...student, join: { kind: "code", code: "042917", until: "2027-02-21" } }] });
    expect(count(doc.html, "042 917")).toBe(1);
    expect(doc.html.indexOf("042 917")).toBeLessThan(doc.html.indexOf("OFFICE COPY"));
    expect(doc.html).toContain("21 Feb 2027");
  });

  it("says what to do when a code is already out, or the parent has joined", () => {
    const say = (kind: "out" | "joined") => renderAdmissionSlips({ ...base, students: [{ ...student, join: { kind } }] }).html;
    expect(say("out")).toContain("already given you");
    expect(say("joined")).toContain("your password");
    expect(renderAdmissionSlips(base).html).toContain("ask the school office for a joining code");
  });

  it("a receipt roll: one parent copy, without what the office keeps", () => {
    const code = { kind: "code", code: "042917", until: "2027-02-01" } as const;
    const doc = renderAdmissionSlips({ ...base, layout: "thermal_58", students: [{ ...student, address: "12 Lake Road", join: code }] });
    expect(doc).toMatchObject({ width: 164, slips: 1, sheets: 1, fullPage: 0 });
    for (const kept of ["Riya &lt;Sharma&gt;", "2026/0142", "Class 3", "Neha Sharma", "9832041177", "Admission fee", "R-0871", "042 917", "₹6,500", "₹5,000", "₹1,500"]) {
      expect(doc.html).toContain(kept);
    }
    for (const left of ["OFFICE COPY", "Paste photo", "B+", "Female", "12 Lake Road", "Principal"]) expect(doc.html).not.toContain(left);
  });

  it("a receipt roll without fees says nothing about money, and grows with the lines", () => {
    const plain = renderAdmissionSlips({ ...base, layout: "thermal_80", fees: "none" });
    expect(plain.html).not.toContain("₹");
    const items = Array.from({ length: 40 }, () => due("Tuition", "2027-01-10", 1500, 0, 1));
    const long = renderAdmissionSlips({ ...base, layout: "thermal_80", fees: "instalments", students: [{ ...student, items }, student] });
    expect(long.height).toBeGreaterThan(plain.height * 3);
    expect(long.sheets).toBe(2);
  });
});
