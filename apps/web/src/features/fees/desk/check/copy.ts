import { pickCopy } from "@/lib/i18n";

import { checkCopyBn } from "./copy.bn";

const s = (n: number) => (n === 1 ? "1 student" : `${n} students`);

/** Fees check: each problem says what is wrong, what it costs, and where to put it right. */
export const checkCopyEn = {
  title: "Fees check",
  sub: "Things that quietly cost the school money. Nothing here changes by itself.",
  allGoodTitle: "Nothing to check",
  allGood: "Every student is billed, on the right plan, for every month you charge.",
  losing: "Losing money",
  also: "Also worth fixing",
  more: (n: number) => `${n} more. Fix some of these first, then refresh.`,
  ignore: "Ignore",
  ignoreHint: "Takes it off this list. It comes back if something more goes wrong with it.",
  ignored: "Ignored",
  ignoredWhy: "You said these are fine. One comes back by itself if something more goes wrong with it.",
  putBack: "Put back",
  ignoredOne: (name: string) => `${name} ignored.`,
  back: "Back on the list.",
  columns: {
    name: "Name",
    student: "Student",
    class: "Class",
    plan: "Plan",
    fee: "Fee",
    students: "Students",
    admission: "Admission no.",
    choose: "Plans to choose from",
    paysNow: "Pays now",
    shouldPay: "Should pay",
    leftOut: "Left out",
    problem: "Problem",
    action: "Action",
  },
  overview: (n: number) => (n === 1 ? "1 thing to check" : `${n} things to check`),
  kinds: {
    class_no_plan: { short: "Class without a plan", title: (n: number) => (n === 1 ? "1 class has no fee plan" : `${n} classes have no fee plan`), why: "No student there can be billed until you make a plan.", fix: "Add a plan" },
    not_started: { short: "Billing not started", title: (n: number) => (n === 1 ? "1 plan hasn't started billing" : `${n} plans haven't started billing`), why: "The plan is ready, but its students owe nothing until you press Start billing.", fix: "Open the plan" },
    plan_unclear: { short: "Plan not chosen", title: (n: number) => `${s(n)} not billed: choose a plan`, why: "Their class has more than one plan, and their section isn't on any of them.", fix: "Choose a plan" },
    not_billed: { short: "Students not billed", title: (n: number) => `${s(n)} not billed`, why: "Their class is being billed, but they were missed. Open the student to start.", fix: "Bill the student" },
    no_class: { short: "Not in any class", title: (n: number) => `${s(n)} not in any class`, why: "They are active in the school but not in a class this session, so nobody bills them.", fix: "Open the student" },
    record_cancelled: { short: "Fees stopped", title: (n: number) => `Fees stopped for ${s(n)}`, why: "Their fee record was cancelled, but they are still studying.", fix: "Open their fees" },
    dues_missing: { short: "Dues not made", title: (n: number) => (n === 1 ? "1 due wasn't made on time" : `${n} dues weren't made on time`), why: "Monthly dues should be made automatically each night. Make them by hand now, and tell us if this keeps happening.", fix: "Make them now" },
    wrong_plan: { short: "Wrong section's plan", title: (n: number) => `${s(n)} on another section's plan`, why: "They changed section, but still pay the old section's fees.", fix: "Open their fees" },
    periods_missing: { short: "Months left out", title: (n: number) => (n === 1 ? "1 fee has months nobody pays for" : `${n} fees have months nobody pays for`), why: "These months or terms are left out of the plan, or priced at ₹0.", fix: "Open the plan" },
    retired_type: { short: "Retired fee charged", title: (n: number) => (n === 1 ? "1 retired fee is still charged" : `${n} retired fees are still charged`), why: "You retired the fee type, but it is still in a plan, so students keep getting it.", fix: "Open the plan" },
    same_child: { short: "Maybe added twice", title: (n: number) => (n === 1 ? "1 child may be added twice" : `${n} children may be added twice`), why: "Same name and date of birth. If it is one child, they are being billed twice.", fix: "Open the newer one" },
    no_phone: { short: "No parent phone", title: (n: number) => `${s(n)} with no parent phone`, why: "Fee reminders can't reach the family.", fix: "Add a phone" },
  },
} as const;

export type CheckCopyEn = typeof checkCopyEn;
export const checkCopy = pickCopy(checkCopyEn, checkCopyBn);
