/** Words for the Fees tab (2026-12). Collect's list reads `fees-list-copy`. */
const students = (count: number) => (count === 1 ? "1 student" : `${count} students`);

export const feesHomeCopy = {
  title: "Fees",
  payments: "Payments",
  more: "More",
  monthDue: (month: string) => `${month} due`,
  totalDue: "Total due",
  received: "Received",
  receivedInline: "received",
  dueInline: "due",
  outOf: "Out of",
  outOfAmount: (amount: string) => `out of ${amount}`,
  old: "Old",
  lastYear: "Last year",
  whoIsPaying: "Who is paying?",
  findHint: "Opens the student list, ready to search",
  collect: "Collect",
  collectHint: "Opens the student list to collect a fee",
  urgent: {
    notBilled: (count: number) => `${students(count)} not billed`,
    notBilledBody: "They are not being charged. Tap to bill them.",
    noPlan: (names: string[]) =>
      names.length === 1 ? `${names[0]} has no fee plan` : `${names.length} classes have no fee plan`,
    noPlanBody: "Nobody in them can be charged. Tap to add one.",
    paused: (month: string) => `${month} dues not created`,
    pausedBody: (count: number) => (count === 1 ? "1 due is waiting" : `${count} dues are waiting`),
  },
  highest: "Highest dues",
  notPaidFor: (month: string) => `Not paid for ${month}`,
  fromLastYear: "Due from last year",
  all: (count: number) => `All ${count}`,
  nobodyOwes: "Nobody owes anything",
  nobodyOwesLastYear: "Nobody owes from last year",
  nobodyOwesMonth: (month: string) => `Everyone has paid for ${month}`,
  today: "Today",
  noneToday: "No payments yet today",
  /** Cheques, drafts and bank transfers still waiting for the money. */
  toClear: (count: number) => (count === 1 ? "1 payment to clear" : `${count} payments to clear`),
  toClearTag: "to clear",
  nothingBilled: "Nothing billed",
  monthsFailed: "The months didn't load. Pull down to try again.",
  /** Read aloud for the ring and the bars. */
  ringLabel: (month: string, percent: number, received: string, outOf: string) =>
    `${month}: ${percent}% received. ${received} received out of ${outOf}.`,
  ringEmptyLabel: (month: string) => `${month}: nothing billed.`,
  barLabel: (month: string, received: string, due: string) =>
    `${month}: ${received} received, ${due} due`,
  barHint: "Shows who hasn't paid for it",
  barOnHint: "Shows every month again",
  menu: { print: "Print lists", check: "Fees check", setup: "Fee setup", ledger: "Ledger", report: "Monthly report" },
} as const;
