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

describe("admission fees only (ADR-133)", () => {
  const parts = (n: number, each: number) => Array.from({ length: n }, (_, i) => ({ name: `Part ${i + 1}`, amount: BigInt(each * 100) }));
  const session = { ...due("Admission Fee", "2026-12-03", 5000), once: true, parts: parts(5, 1000), discount: 0n };
  const joining = { ...due("New join fee", "2026-12-03", 1000), once: true, newOnly: true };
  const tuition = due("Tuition", "2026-12-03", 1500, 0, 1);
  const print = (items: SlipFeeItem[], more: Partial<SlipRenderInput> = {}) =>
    renderAdmissionSlips({ ...base, fees: "admission_only", students: [{ ...student, items }], ...more });

  it("one table: the parts, then the new student's fee, one total, no tuition", () => {
    const { html, fullPage } = print([tuition, joining, session]);
    expect(fullPage).toBe(0);
    expect(html).toContain("Admission Fee · Session");
    expect(html).not.toContain("Tuition");
    expect(html.indexOf("Part 5")).toBeLessThan(html.indexOf("New join fee"));
    expect(html).toContain("Total ₹6,000");
    expect(html).toContain("Balance ₹6,000");
    expect(html).toContain("Monthly and other fees are not shown here.");
  });

  it("an old student's has no joining fee", () => {
    const { html } = print([tuition, session]);
    expect(html).toContain("Total ₹5,000");
    expect(html).not.toContain("New join fee");
  });

  it("part paid over both fees adds up", () => {
    const { html } = print([{ ...session, paid: 500000n, balance: 0n }, { ...joining, paid: 50000n, balance: 50000n }]);
    expect(html).toContain("Total ₹6,000");
    expect(html).toContain("Received ₹5,500");
    expect(html).toContain("Balance ₹500");
    expect(html).not.toContain("are not shown here");
  });

  it("a discount is a row of its own, so the rows add up to the total", () => {
    const { html } = print([{ ...session, amount: 300000n, balance: 300000n, discount: 200000n }]);
    expect(html).toContain("-2,000");
    expect(html).toContain("Total ₹3,000");
  });

  it("sixteen parts still fit half A4", () => {
    const long = { ...session, parts: parts(16, 312.5) };
    expect(print([long, joining]).fullPage).toBe(0);
    expect(count(print([long, joining]).html, "Part 16")).toBe(2);
  });

  it("two fees with a breakup each get a heading; a fee due later stays out", () => {
    const annual = { ...session, headName: "Annual Fee" };
    const exam = { ...due("Exam Fee", "2027-02-01", 400), once: true };
    const { html } = print([session, annual, exam]);
    expect(html).toContain("Admission fees · Session");
    expect(count(html, 'class="hd"')).toBe(4);
    expect(html).not.toContain("Exam Fee");
  });

  it("admitted before the session: its first one-time fees still print", () => {
    const { html } = print([{ ...due("Annual Fee", "2027-04-10", 2000), once: true }, { ...due("Exam Fee", "2027-09-01", 400), once: true }]);
    expect(html).toContain("Annual Fee");
    expect(html).not.toContain("Exam Fee");
  });

  it("once the school marks its admission fees, only those and new-student fees print", () => {
    const picnic = { ...due("Picnic", "2026-12-03", 500, 500), once: true };
    const annual = { ...due("Annual Fee", "2026-12-03", 2000), once: true, parts: parts(2, 1000) };
    const { html } = print([{ ...session, admission: true }, annual, picnic, joining]);
    expect(html).not.toContain("Picnic");
    expect(html).not.toContain("Annual Fee");
    expect(html).toContain("Total ₹6,000");
    // Marked, and still to come: it prints all the same.
    const later = { ...due("Admission Fee", "2027-03-01", 5000), once: true, admission: true };
    expect(print([later, picnic]).html).toContain("Total ₹5,000");
  });

  it("the first month on request: every repeating fee of that month, one total, nothing later", () => {
    const monthly = (name: string, m: number, year: number, amount: number): SlipFeeItem => ({ ...due(name, `${year}-${String(m).padStart(2, "0")}-05`, amount, 0, m), period: m === 12 ? "December" : "January", periodYear: year, repeats: true });
    const items = [session, joining, monthly("Tuition", 12, 2026, 1500), monthly("Bus", 12, 2026, 700), monthly("Tuition", 1, 2027, 1500), { ...due("Broken window", "2026-12-04", 300), repeats: false }];
    const { html } = print(items, { firstMonth: true });
    expect(html).toContain("Admission and first month");
    expect(count(html, "Tuition, December")).toBe(2);
    expect(html).toContain("Bus, December");
    expect(html).not.toContain("January");
    expect(html).not.toContain("Broken window");
    expect(html).toContain("Total ₹8,200");
    expect(html).toContain("Later fees are not shown here.");
    expect(print(items).html).not.toContain("Tuition");
    expect(print(items, { firstMonth: true, layout: "thermal_58" }).html).toContain("₹8,200");
  });

  it("on a roll too, and under the fee in the other choices", () => {
    const roll = print([session, joining, tuition], { layout: "thermal_58" }).html;
    expect(roll).toContain("Part 5");
    expect(roll).toContain("₹6,000");
    const all = print([session, joining, tuition], { fees: "admission" }).html;
    expect(all).toContain("Part 1 1,000 · Part 2 1,000");
    expect(all).toContain("₹7,500");
  });
});
