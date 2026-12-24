const dues = (count: number) => (count === 1 ? "1 due" : `${count} dues`);

/** Words for putting fees right after billing (docs/design/fee-corrections.md). */
export const feesCorrectCopy = {
  tryAgain: "Try again",
  arrow: (before: string, after: string) => `${before} → ${after}`,

  prices: {
    notice: (count: number) =>
      count === 1 ? "1 due was made at an old price" : `${count} dues were made at an old price`,
    noticeBody: "The price changed after they were made. They still ask for the old amount.",
    open: "Correct their dues",
    title: "Correct their dues",
    intro: "Ticked months get the plan's price now. Money already paid is never touched.",
    dues,
    total: (count: number) => `${dues(count)} ticked`,
    noneTicked: "Tick at least one month.",
    raiseTitle: "Some dues go up",
    raiseBody: "Families may already have a printed notice with the old amount.",
    raise: "Yes, raise these dues",
    left: (count: number) => (count === 1 ? "1 due won't change" : `${count} dues won't change`),
    leftHint: "Paid, waived or given a discount",
    leftMore: (count: number) => `And ${count} more.`,
    why: {
      paid: (paid: string) => `Fully paid at the old price, ${paid}`,
      paid_more: (paid: string, now: string) =>
        `Paid ${paid}, the new price is ${now}. Refund the extra if you want.`,
      discount: () => "Got a discount at the counter",
      waived: () => "Waived",
    },
    save: (count: number) => `Correct ${dues(count)}`,
    done: (count: number) => `${dues(count)} corrected`,
    nothingLeft: "Nothing left to correct. These dues are at the new price.",
  },

  move: {
    tile: "Change plan",
    title: "Change fee plan",
    now: (plan: string) => `Now on ${plan}`,
    choose: "New plan",
    onlyOne: "This class has only one plan.",
    noOther: "This class has no other plan to move to.",
    notStarted: "Hasn't started billing",
    noneStarted: "No other plan of this class has started billing. Start one first in Fee setup.",
    start: "New plan starts",
    wholeSession: "The whole session",
    from: (when: string) => `From ${when}`,
    owed: "Owed now",
    session: "Whole session",
    nothingByItself:
      "Money already paid stays as it is. Nothing is charged or refunded by itself.",
    groups: {
      new: "New dues",
      price: "Price changed",
      cancelled: "Cancelled",
      kept: "Kept as they are",
    },
    paid: (amount: string) => `Paid ${amount}`,
    keptNoMoney: "Waived or has a discount",
    notInNew: "Not in the new plan",
    newPlanMore: (amount: string) => `New plan is ${amount} more`,
    newPlanLess: (amount: string) => `New plan is ${amount} less`,
    showAll: (count: number) => `Show all ${count}`,
    showLess: "Show less",
    noChanges: "The dues made so far stay the same.",
    oneTime: "One-time fees of the new plan",
    oneTimeHint: "Untick any this student shouldn't pay.",
    lostTitle: "Concessions that won't carry over",
    lostBody: (list: string) => `${list}. Give them again if the student should keep them.`,
    allFees: "All fees",
    save: "Change plan",
    done: (plan: string) => `Moved to ${plan}`,
  },

  enrollment: {
    label: "Their fees",
    move: (plan: string) => `Move their fees to ${plan}`,
    keep: (plan: string) => `Keep ${plan}`,
    must: (plan: string) => `Their fees move to ${plan}.`,
    pick: "Fee plan in the new class",
    pickFirst: "Choose the plan their fees move to.",
    stay: (plan: string, current: string) =>
      `${plan} hasn't started billing, so their fees stay on ${current}.`,
    noPlan: (className: string) =>
      `${className} has no fee plan that has started billing. Start it first, then correct the class.`,
    thisClass: "This class",
  },

  priceWas: (amount: string) => `Price corrected, was ${amount}`,
  movedBack: "To owe it again, move the student back to the old plan.",
} as const;
