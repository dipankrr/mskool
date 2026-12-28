import { toCsv } from "../../../lib/csv";
import { monthGrid, oddFees, usualOf } from "../structure-months";
import type { FeeLedgerDay, FeePaymentDay } from "../types";
import { byDate, dayTotal, effectOf, ledgerDays, litWay, noteOf, paidLines, spanOf, tileOf, WAY_MODES, waysOf } from "./figures";
import { firstPeriod, monthsOf, rangeOf } from "./period";

const day = (mode: string, cleared: string, lateFees = "0.00", pending = "0.00", undone = "0.00") => ({ date: "2026-12-10", mode, cleared, lateFees, pending, undone }) as FeePaymentDay;

describe("payments", () => {
  const days = [day("cash", "1100.00", "100.00"), day("cheque", "0.00", "0.00", "250.00"), day("neft_rtgs", "2000.00", "0.00", "0.00", "80.00")];

  it("counts cleared money, with or without late fees", () => {
    expect(dayTotal(days, "all", true)).toBe(310000n);
    expect(dayTotal(days, "all", false)).toBe(300000n);
    expect(dayTotal(days, "pending", true)).toBe(25000n);
    expect(dayTotal(days, "undone", true)).toBe(8000n);
  });

  it("heads a day that only has waiting money with that, not with nothing", () => {
    expect(tileOf([days[1]!], "all", true)).toBe("pending");
    expect(tileOf(days, "all", true)).toBe("all");
    expect(tileOf([day("cash", "0.00", "0.00", "0.00", "80.00")], "all", true)).toBe("undone");
  });

  it("splits the total by way of paying, biggest first", () => {
    expect(waysOf(days, true)).toEqual([
      { way: "bank", amount: 200000n },
      { way: "cash", amount: 110000n },
      { way: "upi", amount: 0n },
    ]);
  });

  it("lights a figure only when exactly its ways are chosen", () => {
    expect(litWay(WAY_MODES.bank)).toBe("bank");
    expect(litWay(["cash"])).toBe("cash");
    expect(litWay(["cash", "upi"])).toBeNull();
    expect(litWay([])).toBeNull();
  });

  it("shows a payment once when it slid onto the next page", () => {
    const rows = [
      { id: "a", on: "2026-12-10" },
      { id: "b", on: "2026-12-09" },
      { id: "b", on: "2026-12-09" },
      { id: "c", on: "2026-12-09" },
    ];
    expect(byDate(rows, (row) => row.on).map((group) => [group.date, group.rows.length])).toEqual([
      ["2026-12-10", 1],
      ["2026-12-09", 2],
    ]);
  });
});

describe("ledger", () => {
  const entry = (date: string, type: string, cashEffect: string, amount: string, direction = "credit", rows = 1) => ({ date, type, cashEffect, amount, direction, rows }) as FeeLedgerDay;

  it("reads a concession as money off dues, and one taken back as added", () => {
    expect(effectOf({ cashEffect: "none", direction: "debit" })).toBe("off");
    expect(effectOf({ cashEffect: "none", direction: "credit" })).toBe("added");
    expect(effectOf({ cashEffect: "out", direction: "debit" })).toBe("out");
  });

  it("adds up each day, newest first", () => {
    const days = ledgerDays([entry("2026-12-15", "fee_payment", "in", "5100.00"), entry("2026-12-10", "fee_payment", "in", "900.00", "credit", 2), entry("2026-12-10", "fee_refund", "out", "300.00", "debit")]);
    expect(days.map((d) => [d.date, d.soFar, d.entries])).toEqual([
      ["2026-12-15", 570000n, 1],
      ["2026-12-10", 60000n, 3],
    ]);
  });

  it("keeps only what a note adds to its row", () => {
    const receiptNumber = "RCP-1";
    expect(noteOf({ description: "Fee payment RCP-1", receiptNumber })).toBeNull();
    expect(noteOf({ description: "Refund against RCP-1: paid twice", receiptNumber })).toBe("paid twice");
    expect(noteOf({ description: "Discount undone: wrong child (RCP-1)", receiptNumber })).toBe("Discount undone: wrong child");
    expect(noteOf({ description: "Concession on billed months", receiptNumber: null })).toBe("Concession on billed months");
    expect(noteOf({ description: null, receiptNumber })).toBeNull();
  });
});

describe("receipt lines", () => {
  const due = (id: string, description: string | null, amountAllocated: string, feeHeadId = "t") => ({ installmentId: id, feeHeadId, feeHeadName: "Tuition Fee", description, amountAllocated });

  it("joins a fee's months in a row, across a new year, and breaks at a gap", () => {
    const lines = paidLines([due("3", "Tuition Fee — 2027-01", "1000.00"), due("1", "Tuition Fee — 2026-11", "1000.00"), due("2", "Tuition Fee — 2026-12", "1000.00"), due("4", "Tuition Fee — 2027-03", "400.00"), due("5", "Admission Fee — once", "500.00", "a")]);
    expect(lines.map(({ name, span, amount }) => [name, span, amount])).toEqual([
      ["Tuition Fee", "Nov 2026 to Jan 2027", 300000n],
      ["Tuition Fee", "Mar 2027", 40000n],
      ["Admission Fee", null, 50000n],
    ]);
  });

  it("falls back to the fee's name", () => {
    expect(paidLines([due("1", null, "10.00")])[0]?.name).toBe("Tuition Fee");
    expect(paidLines([due("1", "Optional service — 2026-12", "10.00")])[0]?.name).toBe("Tuition Fee");
    expect(spanOf("2026-07", "2026-12")).toBe("Jul to Dec 2026");
  });
});

describe("periods", () => {
  const session = { startDate: "2026-04-01", endDate: "2027-03-31" };

  it("offers months up to now, newest first", () => {
    expect(monthsOf(session, "2026-06-20")).toEqual(["2026-06", "2026-05", "2026-04"]);
    expect(monthsOf(session, "2027-08-01")).toHaveLength(12);
  });

  it("opens on this month, or the whole of a finished session", () => {
    expect(firstPeriod(session, "2026-12-28")).toBe("2026-12");
    expect(firstPeriod(session, "2027-04-01")).toBe("session");
  });

  it("asks for a month's first to last day", () => {
    expect(rangeOf("2028-02", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(rangeOf("session", "2026-12-28")).toEqual({});
  });
});

describe("month by month", () => {
  const months = (keys: string[], amount: string) => keys.map((key) => ({ startDate: `${key}-01`, amount }));
  const lines = [
    { id: "tuition", whoPays: "everyone", periods: months(["2026-04", "2026-05", "2026-06"], "1000.00") },
    { id: "exam", whoPays: "everyone", periods: months(["2026-06"], "300.00") },
    { id: "admission", whoPays: "new_students", periods: months(["2026-04"], "5000.00") },
  ];

  it("leaves a new student's fee out for the others", () => {
    expect(monthGrid(lines, false).map((month) => month.total)).toEqual([100000n, 100000n, 130000n]);
    expect(monthGrid(lines, true)[0]?.total).toBe(600000n);
  });

  it("finds the usual month, and what an odd one adds", () => {
    const grid = monthGrid(lines, false);
    const usual = usualOf(grid);
    expect(usual?.total).toBe(100000n);
    expect(oddFees(grid[2]!, usual!).added.map((line) => line.id)).toEqual(["exam"]);
    expect(oddFees({ key: "2027-02", total: 0n, fees: [] }, usual!).missing).toEqual(["tuition"]);
    expect(usualOf(grid.slice(2))).toBeNull();
  });
});

it("writes a CSV no cell of which can run as a formula", () => {
  expect(toCsv(["Name", "Amount"], [["=1+1", "-500.00"], ['A "B", C', "2"]])).toBe('\uFEFFName,Amount\r\n\'=1+1,-500.00\r\n"A ""B"", C",2\r\n');
});
