import { sumMoney as total } from "../../lib/money";
import { FEE_CASES, feeSample } from "../screens/fees/sample";
import {
  addMonths,
  billOf,
  coverOf,
  duesNow,
  dueName,
  feeCard,
  feeMonth,
  feesTop,
  headIcon,
  isOpen,
  isPositive,
  modeKey,
  monthBill,
  paymentLook,
  receiptLines,
  sessionMoney,
  sumMoney,
} from "./fees";
import type { FeeDue } from "./fees";

const amounts = (list: readonly { amount: string }[]) => total(list.map((x) => x.amount));
const topOf = (name: Parameters<typeof feeSample>[0]) => {
  const s = feeSample(name);
  return feesTop(s.data, s.today);
};

describe("the lines of a bill add up", () => {
  it.each(FEE_CASES)("%s: to exactly what the server says is due", (name) => {
    const { data, today } = feeSample(name);
    const bill = billOf(data, today);
    if (!bill) {
      expect(isPositive(data.totals.dueNow)).toBe(false);
      return;
    }
    const owed = sumMoney([data.totals.dueNow, data.totals.lateFeeNow]);
    expect(bill.total).toBe(owed);
    expect(bill.heads ? amounts(bill.heads) : total([...bill.groups.map((g) => g.amount), ...bill.previous.map((p) => p.amount), bill.lateFee, bill.rest])).toBe(owed);
    // The samples are whole, so nothing should need explaining.
    expect(bill.rest).toBeNull();
    expect(bill.heads?.some((l) => l.kind === "other") ?? false).toBe(false);
  });

  it.each(FEE_CASES)("%s: in every month opened from the card", (name) => {
    const { data, today } = feeSample(name);
    for (const cell of feeCard(data, today)) {
      const bill = monthBill(cell);
      expect(amounts(bill.lines)).toBe(bill.total);
      if (cell.state !== "paid" && cell.state !== "waiting" && cell.state !== "none") expect(bill.total).toBe(data.months.find((m) => m.month === cell.month)!.balance);
    }
  });

  it.each(FEE_CASES)("%s: in every receipt", (name) => {
    for (const detail of feeSample(name).data.payments) expect(amounts(receiptLines(detail))).toBe(detail.totalAmount);
  });

  it.each(FEE_CASES)("%s: paid, with the bank and left make the session", (name) => {
    const { data } = feeSample(name);
    const money = sessionMoney(data);
    expect(sumMoney([money.paid, money.waiting, money.left])).toBe(sumMoney([data.totals.paid, data.totals.overdue, data.totals.thisMonth, data.totals.later]));
  });

  it("covers concession, counter discount, late fee, part payment and earlier dues together", () => {
    const { data, today } = feeSample("partlate");
    const dues = data.dues.map((d) => (d.id === "2027-01-Bus" ? { ...d, discountAmount: "100.05", netAmount: "399.95", balance: "399.95" } : d));
    const thisMonth = "749.95";
    const bill = billOf({ ...data, dues, totals: { ...data.totals, thisMonth, dueNow: thisMonth } }, today)!;
    expect(bill.heads!.map((l) => [l.kind, l.amount])).toEqual([
      ["head", "1500.00"],
      ["head", "500.00"],
      ["concession", "-150.00"],
      ["discount", "-100.05"],
      ["lateFee", "50.00"],
      ["paid", "-1050.00"],
    ]);
    expect(amounts(bill.heads!)).toBe("749.95");
    const old = billOf({ ...data, dues, previousDues: feeSample("old").data.previousDues, totals: { ...data.totals, thisMonth, previousDues: "2400.00", dueNow: "3149.95" } }, today)!;
    expect(old.heads).toBeNull();
    expect(old.groups.map((g) => g.amount)).toEqual(["749.95"]);
    expect(old.rest).toBeNull();
  });

  it("adds the late fee the office will ask for, in one month or several", () => {
    const { data, today } = feeSample("late");
    const one = { ...data, totals: { ...data.totals, lateFeeNow: "50.00" } };
    const bill = billOf(one, today)!;
    expect(bill.heads!.at(-1)).toMatchObject({ kind: "lateFee", amount: "50.00" });
    expect(amounts(bill.heads!)).toBe(bill.total);
    expect(feesTop(one, today)).toMatchObject({ kind: "pay", amount: bill.total });
    const many = feeSample("many");
    expect(billOf(many.data, many.today)).toMatchObject({ heads: null, lateFee: "100.00" });
  });

  it("shows what it can't explain instead of a wrong sum", () => {
    const { data, today } = feeSample("due");
    const one = billOf({ ...data, totals: { ...data.totals, dueNow: "2000.00" } }, today)!;
    expect(one.heads!.at(-1)).toMatchObject({ kind: "other", amount: "150.00" });
    const many = feeSample("many");
    expect(billOf({ ...many.data, totals: { ...many.data.totals, dueNow: "5000.00" } }, many.today)!.rest).toBe("-550.00");
  });

  it("shows the heads a part payment settled, so what was paid matches the receipt", () => {
    const { data, today } = feeSample("part");
    const paidBus = data.dues.map((d): FeeDue =>
      d.id === "2027-01-Bus"
        ? { ...d, paidAmount: "500.00", balance: "0.00", status: "paid" }
        : d.id === "2027-01-Tuition"
          ? { ...d, paidAmount: "500.00", balance: "850.00" }
          : d,
    );
    const heads = billOf({ ...data, dues: paidBus }, today)!.heads!;
    expect(heads.find((l) => l.kind === "paid")!.amount).toBe("-1000.00");
    expect(amounts(heads)).toBe("850.00");
  });
});

describe("what is due now", () => {
  it("follows the server's month when the phone's date disagrees", () => {
    const { data } = feeSample("due");
    expect(duesNow(data, "2027-01-07").map(feeMonth)).toEqual(["2027-01", "2027-01"]);
    expect(duesNow(data, "2026-12-31").map(feeMonth)).toEqual(["2027-01", "2027-01"]);
    expect(duesNow(data, "2027-06-01").map(feeMonth)).toEqual(["2027-01", "2027-01"]);
  });

  it("leaves waived and paid dues out", () => {
    expect(isOpen({ status: "waived", balance: "100.00" })).toBe(false);
    expect(isOpen({ status: "paid", balance: "0.00" })).toBe(false);
    expect(isOpen({ status: "partial", balance: "0.01" })).toBe(true);
  });

  it("puts a fee billed late under the month it is for", () => {
    const dueDate = "2026-12-24";
    expect(["2026-04", "q:2026-07", "one:abc", "once"].map((periodKey) => feeMonth({ periodKey, dueDate }))).toEqual(["2026-04", "2026-07", "2026-12", "2026-12"]);
    expect([addMonths("2026-11", 2), addMonths("2026-04", 0), addMonths("2026-12", 12)]).toEqual(["2027-01", "2026-04", "2027-12"]);
  });
});

describe("the top of the screen", () => {
  it("says one thing for each situation", () => {
    expect(topOf("due")).toMatchObject({ kind: "pay", amount: "1850.00", urgent: false, note: { kind: "by", date: "2027-01-10" } });
    expect(topOf("late")).toMatchObject({ kind: "pay", urgent: true, note: { kind: "late", date: "2026-12-10" } });
    expect(topOf("many")).toMatchObject({ amount: "5650.00", note: { kind: "lateMonths", count: 2 } });
    expect(topOf("part")).toMatchObject({ amount: "850.00", note: { kind: "by" } });
    expect(topOf("old")).toMatchObject({ amount: "4250.00", note: { kind: "previous", all: false } });
    expect(topOf("back")).toMatchObject({ amount: "1850.00", note: { kind: "returned", paper: true } });
    expect(topOf("wait")).toMatchObject({ kind: "waiting", payment: { id: "pay-9" } });
    expect(topOf("clear")).toEqual({ kind: "clear", next: { month: "2027-01", date: "2027-01-10", amount: "1850.00" } });
    expect(topOf("planned")).toEqual({ kind: "pay", amount: "1850.00", date: "2026-12-10", urgent: true, note: { kind: "late", date: "2026-12-10" } });
    expect(topOf("full")).toEqual({ kind: "full" });
    expect(topOf("free")).toEqual({ kind: "clear", next: null });
    expect(topOf("unset")).toEqual({ kind: "unset" });
    expect(topOf("settle")).toEqual({ kind: "settling" });
  });

  it("still asks for a one-off charge when the child has no fee plan", () => {
    const { data, today } = feeSample("due");
    expect(feesTop({ ...data, feeAssigned: false }, today).kind).toBe("pay");
  });

  it("says a cheque came back only while what it paid is still open", () => {
    const { data, today } = feeSample("back");
    const elsewhere = { ...data, payments: data.payments.map((p) => ({ ...p, allocations: p.allocations.map((a) => ({ ...a, periodKey: "2026-04" })) })) };
    expect(feesTop(elsewhere, today)).toMatchObject({ note: { kind: "by" } });
  });
});

describe("the fee card", () => {
  const states = (name: Parameters<typeof feeSample>[0]) => {
    const s = feeSample(name);
    return feeCard(s.data, s.today);
  };

  it("gives every month its mark", () => {
    expect(states("many").map((c) => c.state)).toEqual([...Array(7).fill("paid"), "late", "late", "due", "next", "next"]);
    expect(states("part")[9]).toMatchObject({ state: "part", amount: "850.00" });
    expect(states("waitpart")[9]).toMatchObject({ state: "due", amount: "1350.00" });
    expect(states("wait")[9]).toMatchObject({ state: "waiting", paidOn: null, paymentId: "pay-9" });
    expect(states("due")[0]).toMatchObject({ state: "paid", paidOn: "2026-04-08", amount: "4850.00" });
    expect(states("planned")[11]).toMatchObject({ state: "next", dueDate: null, amount: "1850.00" });
  });

  it("shows only the periods a school bills", () => {
    expect(states("quarter").map((c) => [c.month, c.span, c.state])).toEqual([
      ["2026-04", 3, "paid"],
      ["2026-07", 3, "paid"],
      ["2026-10", 3, "paid"],
      ["2027-01", 3, "due"],
    ]);
    expect(states("yearly")).toHaveLength(1);
    expect(states("free")).toHaveLength(0);
  });

  it("does not call a cheque with the bank paid", () => {
    const { data } = feeSample("wait");
    expect(sessionMoney(data)).toMatchObject({ waiting: "1850.00" });
  });
});

describe("payments", () => {
  it("says what became of each", () => {
    const row = { status: "cleared", refundedAmount: "0.00", totalAmount: "100.00" } as const;
    expect(paymentLook(row)).toBe("paid");
    expect(paymentLook({ ...row, refundedAmount: "40.00" })).toBe("partRefunded");
    expect(paymentLook({ ...row, refundedAmount: "100.00" })).toBe("refunded");
    expect(paymentLook({ ...row, status: "pending" })).toBe("waiting");
    expect(paymentLook({ ...row, status: "bounced" })).toBe("returned");
    expect(paymentLook({ ...row, status: "reversed" })).toBe("reversed");
  });

  it("names what a payment was for", () => {
    const cover = (name: Parameters<typeof feeSample>[0], id: string) => {
      const s = feeSample(name);
      const detail = s.data.payments.find((p) => p.id === id);
      return detail ? coverOf(detail, s.data.dues) : null;
    };
    expect(cover("due", "pay-3")).toEqual({ kind: "months", from: "2026-07", to: "2026-07", part: false, previous: false });
    expect(cover("part", "pay-part")).toMatchObject({ from: "2027-01", part: true });
    expect(cover("quarter", "pay-3")).toMatchObject({ from: "2026-07", to: "2026-09", part: false });
  });

  it("knows its words", () => {
    expect(modeKey("upi")).toBe("upi");
    expect(modeKey("barter")).toBe("other");
    expect(dueName({ feeHeadName: "Other", description: "Picnic", periodKey: "one:abc" })).toBe("Picnic");
    expect(dueName({ feeHeadName: "Tuition Fee", description: "Tuition Fee — 2026-05", periodKey: "2026-05" })).toBe("Tuition Fee");
  });

  it("finds a drawing by a word in the name, not a piece of one", () => {
    const names = ["Tuition Fee", "Bus fee", "Syllabus", "Library Books", "Sports uniform", "Computer Lab", "Science Lab", "Annual Day", "Annual Fee", "Label printing", "Exam fee", "Misc"];
    expect(names.map(headIcon)).toEqual(["tuition", "bus", "other", "library", "uniform", "computer", "lab", "event", "school", "other", "exam", "other"]);
  });
});
