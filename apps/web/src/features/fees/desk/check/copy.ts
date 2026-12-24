import { pickCopy } from "@/lib/i18n";

import { checkCopyBn } from "./copy.bn";

const s = (n: number) => (n === 1 ? "1 student" : `${n} students`);

/** Fees check: each problem says what is wrong, what it costs, and where to put it right. */
export const checkCopyEn = {
  title: "Fees check",
  sub: "Things that quietly cost the school money. Nothing here changes by itself.",
  allGoodTitle: "Nothing to check",
  allGood: "Every student is billed, on the right plan, for every month you charge.",
  showAll: (n: number) => `Show all ${n}`,
  more: (n: number) => `${n} more. Fix some of these first, then refresh.`,
  intend: "This is intended",
  intendHint: "Takes it off this list. It comes back if something more goes wrong with it.",
  intended: (n: number) => `Marked as intended · ${n}`,
  putBack: "Put back",
  marked: "Taken off the list.",
  back: "Back on the list.",
  students: s,
  overview: (n: number) => (n === 1 ? "1 thing to check" : `${n} things to check`),
  kinds: {
    class_no_plan: { title: (n: number) => (n === 1 ? "1 class has no fee plan" : `${n} classes have no fee plan`), why: "Nobody in it can be billed until you make a plan.", fix: "Add a plan" },
    not_started: { title: (n: number) => (n === 1 ? "1 plan hasn't started billing" : `${n} plans haven't started billing`), why: "The plan is ready, but its students owe nothing until you press Start billing.", fix: "Open the plan" },
    plan_unclear: { title: (n: number) => `${s(n)} not billed: choose a plan`, why: "Their class has more than one plan, and their section isn't on any of them.", fix: "Choose a plan" },
    not_billed: { title: (n: number) => `${s(n)} not billed`, why: "Their class is being billed, but they were missed. Open the student to start.", fix: "Bill the student" },
    no_class: { title: (n: number) => `${s(n)} not in any class`, why: "They are active in the school but not in a class this session, so nobody bills them.", fix: "Open the student" },
    record_cancelled: { title: (n: number) => `Fees stopped for ${s(n)}`, why: "Their fee record was cancelled, but they are still studying.", fix: "Open their fees" },
    dues_missing: { title: (n: number) => (n === 1 ? "1 due wasn't made on time" : `${n} dues weren't made on time`), why: "Monthly dues should be made automatically each night. Make them by hand now, and tell us if this keeps happening.", fix: "Make them now" },
    wrong_plan: { title: (n: number) => `${s(n)} on another section's plan`, why: "They changed section, but still pay the old section's fees.", fix: "Open their fees" },
    periods_missing: { title: (n: number) => (n === 1 ? "1 fee has months nobody pays for" : `${n} fees have months nobody pays for`), why: "These months or terms are left out of the plan, or priced at ₹0.", fix: "Open the plan" },
    retired_type: { title: (n: number) => (n === 1 ? "1 retired fee is still charged" : `${n} retired fees are still charged`), why: "You retired the fee type, but it is still in a plan, so students keep getting it.", fix: "Open the plan" },
    same_child: { title: (n: number) => (n === 1 ? "1 child may be added twice" : `${n} children may be added twice`), why: "Same name and date of birth. If it is one child, they are being billed twice.", fix: "Open the newer one" },
    no_phone: { title: (n: number) => `${s(n)} with no parent phone`, why: "Fee reminders can't reach the family.", fix: "Add a phone" },
  },
  place: {
    plansTo: (from: string, to: string) => (from ? `Pays ${from}, should be ${to}` : `Should be on ${to}`),
    choose: (plans: string) => `Choose from ${plans}`,
    plan: (name: string) => `Plan: ${name}`,
    admission: (numbers: string) => `Admission no. ${numbers}`,
  },
} as const;

export type CheckCopyEn = typeof checkCopyEn;
export const checkCopy = pickCopy(checkCopyEn, checkCopyBn);
