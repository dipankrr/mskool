import type { FeesCheck } from "../screens/fees/types";

type Kind = FeesCheck["groups"][number]["kind"];
type Item = FeesCheck["groups"][number]["items"][number];

const students = (count: number) => (count === 1 ? "1 student" : `${count} students`);

/** Words for the Fees check, the same as the web desk's (`desk/check/copy.ts`). */
export const feesCheckCopy = {
  title: "Fees check",
  intro: "Things that quietly cost the school money. Nothing here changes by itself.",
  allGoodTitle: "Nothing to check",
  allGood: "Every student is billed, on the right plan, for every month you charge.",
  home: (count: number) => (count === 1 ? "1 thing to check" : `${count} things to check`),
  showAll: (count: number) => `Show all ${count}`,
  more: (count: number) => `${count} more. Fix some of these first, then pull down to refresh.`,
  intend: "This is intended",
  intended: (count: number) => `Marked as intended · ${count}`,
  putBack: "Put back",
  students,
  kinds: {
    class_no_plan: { title: (n) => (n === 1 ? "1 class has no fee plan" : `${n} classes have no fee plan`), why: "Nobody in it can be billed until you make a plan.", fix: "Add a plan" },
    not_started: { title: (n) => (n === 1 ? "1 plan hasn't started billing" : `${n} plans haven't started billing`), why: "The plan is ready, but its students owe nothing until you press Start billing.", fix: "Start billing" },
    plan_unclear: { title: (n) => `${students(n)} not billed: choose a plan`, why: "Their class has more than one plan, and their section isn't on any of them.", fix: "Choose a plan" },
    not_billed: { title: (n) => `${students(n)} not billed`, why: "Their class is being billed, but they were missed. Open the student to start.", fix: "Bill the student" },
    no_class: { title: (n) => `${students(n)} not in any class`, why: "They are active in the school but not in a class this session, so nobody bills them.", fix: "Open the student" },
    record_cancelled: { title: (n) => `Fees stopped for ${students(n)}`, why: "Their fee record was cancelled, but they are still studying.", fix: "Open their fees" },
    dues_missing: { title: (n) => (n === 1 ? "1 due wasn't made on time" : `${n} dues weren't made on time`), why: "Monthly dues should be made automatically each night. Make them by hand now, and tell us if this keeps happening.", fix: "Make them now" },
    wrong_plan: { title: (n) => `${students(n)} on another section's plan`, why: "They changed section, but still pay the old section's fees.", fix: "Open their fees" },
    periods_missing: { title: (n) => (n === 1 ? "1 fee has months nobody pays for" : `${n} fees have months nobody pays for`), why: "These months or terms are left out of the plan, or priced at ₹0.", fix: "Open the plan" },
    retired_type: { title: (n) => (n === 1 ? "1 retired fee is still charged" : `${n} retired fees are still charged`), why: "You retired the fee type, but it is still in a plan, so students keep getting it.", fix: "Open the plan" },
    same_child: { title: (n) => (n === 1 ? "1 child may be added twice" : `${n} children may be added twice`), why: "Same name and date of birth. If it is one child, they are being billed twice.", fix: "Open the newer one" },
    no_phone: { title: (n) => `${students(n)} with no parent phone`, why: "Fee reminders can't reach the family.", fix: "Add a phone" },
  } satisfies Record<Kind, { title: (count: number) => string; why: string; fix: string }>,
} as const;

/** Problems that lose money now; the other two only make it harder to collect. */
export const isMoneyKind = (kind: Kind) => kind !== "same_child" && kind !== "no_phone";

export const titleOfGroup = (group: FeesCheck["groups"][number]) =>
  feesCheckCopy.kinds[group.kind].title(group.kind === "dues_missing" ? (group.items[0]?.count ?? 0) : group.count);

/** The line under a name: where they are and what is wrong. */
export function checkDetail(kind: Kind, item: Item): string {
  const [first = "", second = ""] = item.details;
  const list = item.details.join(", ");
  const about =
    kind === "wrong_plan"
      ? first
        ? `Pays ${first}, should be ${second}`
        : `Should be on ${second}`
      : kind === "plan_unclear"
        ? `Choose from ${list}`
        : kind === "not_billed"
          ? `Plan: ${first}`
          : kind === "same_child" || kind === "no_class"
            ? `Admission no. ${list}`
            : kind === "periods_missing"
              ? list
              : item.count !== null
                ? students(item.count)
                : "";
  return [item.place, about].filter(Boolean).join(" · ");
}
