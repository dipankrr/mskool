import { describe, expect, it } from "vitest";
import { CAPACITY, fitSlip, fontFor, mergeRuns, periodOf, plainAmount, slipFitSummary, slipLines, type SlipFeeItem } from "./lines";

const TODAY = "2026-12-03";
const MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function due(headName: string, month: number | null, dueDate: string, amount: number, paid = 0): SlipFeeItem {
  return {
    headName,
    period: month ? MONTHS[month]! : null,
    periodMonth: month,
    periodYear: month ? (month < 4 ? 2027 : 2026) : null,
    dueDate,
    amount: BigInt(amount * 100),
    paid: BigInt(paid * 100),
    balance: BigInt((amount - paid) * 100),
    waived: false,
    previous: false,
  };
}

/** Riya, admitted 3 Dec: two one-time fees and December paid, January to March still to come. */
const riya = [
  due("Admission fee", null, "2026-12-03", 5000, 5000),
  due("Annual charges", null, "2026-12-03", 2000, 2000),
  due("Tuition", 12, "2026-12-10", 1500, 1500),
  due("Tuition", 1, "2027-01-10", 1500),
  due("Tuition", 2, "2027-02-10", 1500),
  due("Tuition", 3, "2027-03-10", 1500),
];

describe("periodOf", () => {
  it("names a month, keeps a term, and drops a one-time fee's period", () => {
    expect(periodOf("Tuition — 2026-10", "Tuition")).toBe("October");
    expect(periodOf("Exam fee — Term 1", "Exam fee")).toBe("Term 1");
    expect(periodOf("Admission fee", "Admission fee")).toBeNull();
    expect(periodOf("Admission fee — once", "Admission fee")).toBeNull();
    expect(periodOf(null, "Tuition")).toBeNull();
  });
});

describe("plainAmount", () => {
  it("groups the Indian way and shows paise only when there are some", () => {
    expect(plainAmount(150000n)).toBe("1,500");
    expect(plainAmount(10500000n)).toBe("1,05,000");
    expect(plainAmount(150050n)).toBe("1,500.50");
  });
});

describe("slipLines", () => {
  it("admission: today's fees line by line, the months to come as one line per fee", () => {
    const lines = slipLines(riya, "admission", TODAY);
    expect(lines.map((line) => line.label)).toEqual([
      "Admission fee",
      "Annual charges",
      "Tuition, December",
      "Tuition, Jan to Mar",
    ]);
    const later = lines[3]!;
    expect(later.note).toBe("3 × 1,500");
    expect(later.amount).toBe(450000n);
    expect(later.balance).toBe(450000n);
    expect(lines[0]!.note).toBe("one time");
  });

  it("instalments: every due on its own line, previous dues first", () => {
    const previous: SlipFeeItem = { ...due("Previous dues (2025-26)", null, "2026-04-01", 800), dueDate: null, previous: true };
    const lines = slipLines([...riya, previous], "instalments", TODAY);
    expect(lines).toHaveLength(7);
    expect(lines[0]!.label).toBe("Previous dues (2025-26)");
    expect(lines[0]!.note).toBeNull();
  });

  it("totals never change with the grouping", () => {
    const sum = (mode: "admission" | "instalments") =>
      slipLines(riya, mode, TODAY).reduce((acc, line) => [acc[0]! + line.amount, acc[1]! + line.paid, acc[2]! + line.balance], [0n, 0n, 0n]);
    expect(sum("admission")).toEqual(sum("instalments"));
    expect(sum("admission")).toEqual([1300000n, 850000n, 450000n]);
  });

  it("a lone later due keeps its own label", () => {
    const lines = slipLines([due("Tuition", 1, "2027-01-10", 1500)], "admission", TODAY);
    expect(lines[0]!.label).toBe("Tuition, January");
  });
});

describe("mergeRuns", () => {
  it("merges equal months of one fee, but never paid with owing", () => {
    const year = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map((month, index) =>
      due("Tuition", month, `${month < 4 ? 2027 : 2026}-${String(month).padStart(2, "0")}-10`, 1500, index < 8 ? 1500 : 0),
    );
    const lines = mergeRuns(year);
    expect(lines.map((line) => line.label)).toEqual(["Tuition, Apr to Nov", "Tuition, Dec to Mar"]);
    expect(lines[0]!.balance).toBe(0n);
    expect(lines[1]!.balance).toBe(600000n);
  });
});

describe("fitting", () => {
  it("the largest text that holds the rows, never below the floor", () => {
    expect(fontFor(1, CAPACITY.half)).toBe(10);
    expect(fontFor(CAPACITY.half[8], CAPACITY.half)).not.toBeNull();
    expect(fontFor(CAPACITY.half[8] + 1, CAPACITY.half)).toBeNull();
  });

  it("Riya fits half A4 at full size", () => {
    const fit = fitSlip(riya, "admission", "two", TODAY);
    expect(fit.paper).toBe("half");
    if (fit.paper === "half") expect(fit.font).toBe(10);
  });

  it("instalments too long for half A4 fall back to the grouped lines", () => {
    const many = [...riya, ...[4, 5, 6].map((month) => due("Tuition", month, `2027-0${month}-10`, 1500))];
    const twice = [...many, ...many.map((item) => ({ ...item, headName: "Transport" }))];
    const fit = fitSlip(twice, "instalments", "two", TODAY);
    expect(fit.paper).toBe("half");
    if (fit.paper === "half") expect(fit.lines.length).toBeLessThan(twice.length);
  });

  it("fees that don't fit half A4 even grouped go to a full page", () => {
    const heads = Array.from({ length: CAPACITY.half[8] + 2 }, (_, index) => due(`Fee ${index}`, null, "2026-12-03", 100));
    expect(fitSlip(heads, "admission", "two", TODAY).paper).toBe("full");
    expect(slipFitSummary(heads, TODAY).fitsHalf.admission).toBe(false);
  });

  it("a very long full page carries on over more pages, every line kept", () => {
    const heads = Array.from({ length: CAPACITY.full[8] + 10 }, (_, index) => due(`Fee ${index}`, null, "2026-12-03", 100));
    const fit = fitSlip(heads, "instalments", "one", TODAY);
    expect(fit.paper).toBe("full");
    if (fit.paper === "full") {
      expect(fit.pages).toHaveLength(2);
      expect(fit.pages.flat()).toHaveLength(heads.length);
      expect(fit.font).toBe(8);
    }
  });

  it("no fees: an empty table on the paper asked for", () => {
    expect(fitSlip(riya, "none", "two", TODAY)).toEqual({ paper: "half", lines: [], font: 10 });
    expect(fitSlip([], "admission", "one", TODAY)).toEqual({ paper: "full", pages: [[]], font: 10 });
  });
});
