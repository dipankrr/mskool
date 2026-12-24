import { pickCopy } from "@/lib/i18n";

import { correctionsCopyBn } from "./copy.bn";

const dues = (n: number) => (n === 1 ? "1 due" : `${n} dues`);

/** Words for putting fees right after billing: a changed price, a changed plan. */
export const correctionsCopyEn = {
  prices: {
    notice: (n: number) => (n === 1 ? "1 due was made at an old price" : `${n} dues were made at an old price`),
    noticeSub: "The price was changed after they were made.",
    open: "Correct their dues",
    title: "Correct their dues",
    body: "Ticked dues get the plan's price as it is now. Concessions are worked out again. Money already paid stays.",
    dues,
    raise: "Some of these dues go up. Families may already have a printed notice with the old amount.",
    raiseOk: "Yes, raise these dues",
    confirm: "Correct dues",
    done: (n: number) => (n === 1 ? "1 due corrected." : `${n} dues corrected.`),
    none: "No dues are left at an old price.",
    left: (n: number) => `Not changed (${n})`,
    more: (n: number) => `${n} more like these.`,
    why: {
      paid: (paid: string, now: string) => `Already paid ${paid}. New price ${now}.`,
      paid_more: (paid: string, now: string) => `Paid ${paid}, more than the new price ${now}. Refund if you want.`,
      discount: (_paid: string, now: string) => `A discount was given at the counter. New price ${now}.`,
      waived: () => "Waived.",
    },
  },

  move: {
    button: "Change plan",
    title: "Change fee plan",
    body: (plan: string) => `They are on ${plan} now.`,
    confirm: "Change plan",
    done: (plan: string) => `Moved to ${plan}.`,
    onlyOne: "This class has only one fee plan.",
    plan: "New plan",
    choose: "Choose a plan",
    notStarted: (plan: string) => `${plan} (hasn't started billing)`,
    start: "Charge the new plan from",
    whole: "The whole session",
    fromMonth: (month: string) => `From ${month}`,
    left: "Left to pay on dues made so far",
    session: "Fees for the whole session",
    noChange: "No dues made so far will change.",
    groups: {
      price: (n: number) => `${dues(n)} get a new price`,
      new: (n: number) => (n === 1 ? "1 new due" : `${n} new dues`),
      cancelled: (n: number) => `${dues(n)} cancelled`,
      kept: (n: number) => (n === 1 ? "1 due stays as it is" : `${n} dues stay as they are`),
    },
    keptWhy: "Already paid, waived or given a discount.",
    keptRow: (was: string, now: string) => `${was}, new plan says ${now}`,
    keptMore: (d: string) => `${d} more`,
    keptLess: (d: string) => `${d} less`,
    keptGone: (was: string) => `${was}, not in the new plan`,
    oneTime: "One-time fees in the new plan. Untick any they shouldn't pay.",
    lost: "These concessions give less on the new plan. Add them again if they should stay the same.",
    allFees: "All fees",
    note: "Money already paid stays where it is. Nothing is charged or refunded by itself.",
  },

  /** Asked before an edit that moves money without saying so. */
  ask: {
    admission: {
      title: "This adds fees",
      body: (fees: string, amount: string) =>
        `This adds: ${fees}, ${amount}. With this date the student joined after the school started on mskool, so these fees are charged.`,
      confirm: "Save anyway",
    },
    late: {
      title: "Remove this late fee rule?",
      body: (n: number, amount: string) =>
        n === 1
          ? `1 student owes ${amount} in late fees now. Removing the rule means they won't be asked for it.`
          : `${n} students owe ${amount} in late fees now. Removing the rule means they won't be asked for it.`,
      confirm: "Remove the rule",
    },
    retire: {
      title: "Retire this fee type?",
      plans: (n: number, plans: string) =>
        `${n === 1 ? "1 student is" : `${n} students are`} still charged this fee from: ${plans}. Retiring only hides it from new plans. To stop charging it, take it off those plans.`,
      service: (n: number) =>
        `${n === 1 ? "1 student is" : `${n} students are`} still charged this fee as a service. Retiring only hides it from new use. To stop charging it, stop the service for them.`,
      confirm: "Retire anyway",
    },
    months: {
      title: "These months already have dues",
      body: (months: string, n: number, amount: string) =>
        `${months}: ${n === 1 ? "1 student already has these dues and still owes" : `${n} students already have these dues and still owe`} ${amount}. Unticking stops new ones only. To take back a due, cancel it on the student's page.`,
      confirm: "Save anyway",
    },
  },

  /** Adding a fee to a plan that is already billing. */
  newFee: {
    begun: "This plan is already billing. Months already begun are left out; tick them to charge for those too.",
    past: (n: number) => (n === 1 ? "1 billed student will get dues for the months already begun." : `${n} billed students will get dues for the months already begun.`),
    pastNew: "New students already billed will get dues for the months already begun.",
    once: (n: number) => (n === 1 ? "The 1 student already billed will be charged this now." : `The ${n} students already billed will be charged this now.`),
    onceNew: "New students already billed will be charged this now.",
  },

  place: {
    title: "Their fees",
    ask: (section: string) => `${section} is on a different fee plan.`,
    noSection: "Without a section",
    move: (plan: string) => `Move their fees to ${plan}`,
    keep: (plan: string) => `Keep ${plan}`,
    stays: (to: string, from: string) => `${to} hasn't started billing, so their fees stay on ${from}.`,
    must: "Their fees move to the new class's plan.",
    blocked: (cls: string) => `${cls} has no fee plan that has started billing. Start it first, then correct the class.`,
  },
} as const;

export type CorrectionsCopyEn = typeof correctionsCopyEn;

export const correctionsCopy = pickCopy(correctionsCopyEn, correctionsCopyBn);
