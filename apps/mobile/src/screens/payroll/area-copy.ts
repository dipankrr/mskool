/** Words for the payroll overview and the lists, beside copy.ts. */
const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

export const areaCopy = {
  left: (month: string) => `Left to pay for ${month}`,
  draft: (month: string) => `${month} draft, to pay`,
  draftSoFar: (month: string) => `${month} draft, to pay so far`,
  draftSub: (n: number, held: number) => [people(n), held ? `${held} on hold` : null].filter(Boolean).join(", "),
  paidSoFar: "Paid so far",
  inAll: "To pay in all",
  earlier: (n: number) => `Due from earlier to ${people(n)}, not in this`,
  dueSum: "Still to pay",
  dueSub: (n: number) => `Owed to ${people(n)} from earlier months`,
  /** "3 of 14 people paid", and what else is true of the month. */
  paid: (done: number, of: number, held: number, adds?: { month: string; day: string } | null) =>
    [of ? `${done} of ${people(of)} paid` : held ? null : "Nobody to pay", held ? `${held} on hold` : null, adds ? `${adds.month} is added on ${adds.day}` : null].filter(Boolean).join(" · "),
};
