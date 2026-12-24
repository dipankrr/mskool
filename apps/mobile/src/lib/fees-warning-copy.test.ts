import { feesWarningCopy as words } from "./fees-warning-copy";

describe("fee edit warnings", () => {
  it("counts one student and many", () => {
    expect(words.lateFee({ students: 1, amount: "600.00", names: [] })).toMatch(/^1 student owes ₹600 in late fees/);
    expect(words.lateFee({ students: 12, amount: "600.00", names: [] })).toMatch(/^12 students owe ₹600 in late fees/);
  });
  it("names the months whose dues stay", () => {
    expect(words.drop({ students: 38, amount: "76000.00", names: ["Aug", "Sep"] })).toMatch(
      /^Aug, Sep: 38 students already have these dues and still owe ₹76,000\./,
    );
  });
  it("points at the service when no plan has the fee", () => {
    expect(words.retire({ students: 2, amount: "0.00", names: ["Class 6 Fees"] })).toContain("from: Class 6 Fees.");
    expect(words.retire({ students: 2, amount: "0.00", names: [] })).toContain("stop the service");
  });
});
