import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { formatMoney } from "./money";

type Warning = inferRouterOutputs<AppRouter>["fees"]["beforeEdit"];

/** "1 student owes", "12 students owe". */
const who = (count: number, one: string, many: string) =>
  count === 1 ? `1 student ${one}` : `${count} students ${many}`;

/** Said before an edit that looks harmless and changes what families owe. */
export const feesWarningCopy = {
  saveAnyway: "Save anyway",

  admissionTitle: "This adds fees",
  admission: ({ names, amount }: Warning) =>
    `This adds fees: ${names.join(", ")}, ${formatMoney(amount)}. With this date the student joined after the school started on mskool, so these fees are charged.`,

  lateFeeTitle: "Late fees are owed now",
  lateFeeConfirm: "Remove the rule",
  lateFee: ({ students, amount }: Warning) =>
    `${who(students, "owes", "owe")} ${formatMoney(amount)} in late fees now. Removing the rule means they won't be asked for it.`,

  retire: ({ students, names }: Warning) =>
    names.length > 0
      ? `${who(students, "is", "are")} still charged this fee from: ${names.join(", ")}. Retiring only hides it from new plans. To stop charging it, take it off those plans.`
      : `${who(students, "is", "are")} still charged this fee through a service. Retiring only hides it from new plans. To stop charging it, stop the service for them.`,

  dropTitle: "Dues already made stay",
  drop: ({ students, amount, names }: Warning) =>
    `${names.join(", ")}: ${who(students, "already has these dues and still owes", "already have these dues and still owe")} ${formatMoney(amount)}. Unticking stops new ones only. To take back a due, cancel it on the student's page.`,

  newLineBegun:
    "This plan is already billing. Months already begun are left out; tick them to charge for those too.",
  newLineOnce: "This plan is already billing. Students already billed will be charged this fee now.",
  newLineOnceNew:
    "This plan is already billing. New students already billed will be charged this fee now.",
} as const;
