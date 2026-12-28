import { pickCopy } from "@/lib/i18n";

import { reportCopyBn } from "./copy.bn";

const receipts = (n: number) => `${n} ${n === 1 ? "receipt" : "receipts"}`;

/** Words for the monthly fee report. `day` is "7 November", `month` is "November". */
export const reportCopyEn = {
  title: (month: string) => `${month} fee report`,
  dates: (to: string, year: string) => `1 to ${to} ${year}`,
  datesSoFar: (to: string, year: string) => `1 to ${to} ${year}, so far`,
  excel: "Excel",
  print: "Print",
  pickMonth: "Month",
  monthLabel: (month: string, amount: string) => `${month}, ${amount} received`,
  notStarted: (month: string) => `${month}, not started`,

  received: "Received",
  more: (amount: string, than: string) => `${amount} more than ${than}`,
  less: (amount: string, than: string) => `${amount} less than ${than}`,
  same: (as: string) => `Same as ${as}`,
  byDay: (day: string) => `by ${day}`,
  thanMonth: (month: string) => month,
  firstMonth: "First month of the session",
  back: "Refunded, bounced or cancelled",
  waiting: (amount: string) => `Not counted: ${amount} still waiting to clear`,

  monthFees: (month: string) => `${month} fees`,
  noFees: (month: string) => `No fees for ${month}.`,
  paid: "Paid",
  paidShare: "paid",
  notPaid: "Not paid",
  stillToPay: (n: number, of: number) => `${n} of ${of} students still to pay`,

  owe: "What parents owe",
  oweOn: (day: string) => `Owed on ${day}`,
  oweToday: "Owed today",
  onFirst: (month: string) => `on 1 ${month}`,
  feesAdded: (month: string) => `${month} fees added`,
  afterDiscounts: (amount: string) => `After ${amount} discounts`,
  again: "Owed again from last session",
  parentsPaid: "Parents paid",
  paidBefore: (amount: string, month: string) => `${amount} of it before ${month}`,
  givenBack: "Given back to parents",

  days: "Day by day",
  daysHint: "Click a day to see its receipts",
  noDays: (month: string) => `No money received in ${month}.`,
  from: (n: number) => `from ${receipts(n)}`,
  dayLabel: (day: string, amount: string) => `${day}, ${amount}`,

  paidFor: "What the money was for",
  byMonth: "Which month",
  byFee: "Which fee",
  older: "Older months",
  lastSession: "Last session",
  ahead: "Paid ahead",
  lateFees: "Late fees",

  classes: "Class by class",
  classesHint: "Click a class to see who had not paid",
  cols: { class: "Class", share: "Share paid", unpaid: "Still to pay", owed: "Owed with older dues" },
  of: (n: number) => `of ${n}`,
  school: "Whole school",
  noClass: "No class",
  noClasses: "No fees yet.",

  changes: "Refunds and corrections",
  noChanges: (month: string) => `None in ${month}.`,
  kind: { refund: "Refund", bounced: "Cheque bounced", reversed: "Receipt undone", cancelled: "Receipt cancelled" },
  notCounted: "never counted",
  noReason: "No reason written",
  letOffLate: "Late fees let off",
  letOffFees: "Fees let off",
  letOffDiscounts: "Discounts at the counter",
  showAll: (n: number) => `Show all ${n}`,

  who: "Who took the money",
  noWho: "Nobody yet.",
  whoCols: { name: "Name", receipts: "Receipts", cash: "Cash", other: "Other ways" },
  unknown: "Not recorded",

  dayTotal: (amount: string, n: number) => `${amount} from ${receipts(n)}`,
  status: { pending: "Waiting to clear", bounced: "Bounced", reversed: "Undone later", cancelled: "Cancelled" } as Record<string, string>,
  openReceipts: "Open in Receipts",
  moreReceipts: (n: number) => `${n} more in Receipts`,
  classTotal: (n: number, of: number, amount: string, month: string) => `${n} of ${of} had not paid ${amount} for ${month}`,
  classAllPaid: "Everyone has paid.",
  paidSince: "Paid since",
  leftNow: (amount: string) => `${amount} left now`,
  part: "Paid a part",
  leftSchool: "Left the school",
  held: "This class's earlier payments are still being added.",
  roll: (n: string) => `Roll ${n}`,
  openDues: "Open in Dues",
};

export type ReportCopyEn = typeof reportCopyEn;
export const reportCopy = pickCopy(reportCopyEn, reportCopyBn);
