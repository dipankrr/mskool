/** Words of the month and person pages, beside copy.ts. English only, like the rest of the phone. */
const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

export const monthCopy = {
  leftToPay: "Left to pay",
  peoplePaid: (done: number, of: number) => `${done} of ${people(of)} paid`,
  deductions: "Deductions",
  totalPay: "Total pay",
  paidSoFar: "Paid so far",
  /** The pay already in Salary due, which this month's amount leaves out. */
  earlier: "Due from earlier, not in this",
  heldOut: "On hold, not in this",
  notFinalOut: "Not finalised, not in this",
  daysChanged: "Days changed later",
  finalisedOn: (day: string, by: string | null) => `Finalised on ${day}${by ? ` by ${by}` : ""}`,
  notFinal: "Not finalised",
  payAll: (n: number) => (n === 1 ? "Pay the last person" : `Pay all ${n} together`),

  draftToPay: "To pay so far · draft",
  forPeople: (n: number) => `For ${people(n)}`,
  than: (gap: string, more: boolean, month: string) => `${gap} ${more ? "more" : "less"} than ${month}`,
  sameAs: (month: string) => `the same as ${month}`,
  sums: {
    salary: "Salaries",
    notHere: "Days not employed",
    unpaid: "Unpaid days",
    suspended: "Cut while suspended",
    extra: "Bonus and extra",
    regular: "PF, tax and advances",
    oneTime: "One-time cuts",
  },
  earnedAndOff: (earned: string, off: string) => `Earned ${earned}, taken off ${off}`,
  different: "Different this month",
  same: "Same as usual",
  found: "Found",
  less: (salary: string, cuts: string) => `${salary} less ${cuts}`,
  lessOnly: (cuts: string) => `less ${cuts}`,
  cut: { pf: "PF", esi: "ESI", professionalTax: "tax", tds: "TDS" },
  newSalary: (day: string | null, was: string | null) => `new salary${day ? ` from ${day}` : ""}${was ? `, was ${was}` : ""}`,

  fix: {
    title: "Fix first",
    no_salary: "No salary set. Set it, or put on hold",
    needs_days: "Paid by the day. Type the days worked",
    suspended: "Suspended. Choose what they get for those days",
    short: (amount: string) => `Deductions are ${amount} more than the pay`,
    go: { no_salary: "Set", needs_days: "Type", suspended: "Decide", short: "See", mismatch: "See" },
    day: "Open",
  },

  person: {
    gets: (month: string) => `Gets in ${month} · draft`,
    toPay: "To pay",
    place: (at: number, of: number) => `${at} of ${of}`,
    before: "Person before",
    after: "Person after",
    oneTime: "Add a bonus or a cut",
    oneTimeSub: "This month only",
    noUnpaid: "no unpaid days",
  },
};
