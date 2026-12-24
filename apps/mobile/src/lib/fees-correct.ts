import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { friendlyDueName, monthNameOf } from "./fees";
import { feesCorrectCopy } from "./fees-correct-copy";
import { formatReadableDate } from "./format";
import { formatMoney, isPositiveMoney, parseMoney, subtractMoney, sumMoney } from "./money";

type Correct = inferRouterOutputs<AppRouter>["fees"]["correct"];
export type OldPrices = Correct["oldPrices"];
export type PlanChoices = Correct["planChoices"];
export type MovePreview = Correct["previewMove"];
type Change = MovePreview["changes"][number];

const words = feesCorrectCopy.move;

export const periodKeyOf = (feeHeadId: string, periodKey: string) => `${feeHeadId}:${periodKey}`;

/** What the ticked months come to, and what the server is told was on screen. */
export function tickedPrices(fees: OldPrices["fees"], unticked: ReadonlySet<string>) {
  const rows = fees.flatMap((fee) =>
    fee.periods
      .filter((period) => !unticked.has(periodKeyOf(fee.feeHeadId, period.periodKey)))
      .map((period) => ({ ...period, feeHeadId: fee.feeHeadId })),
  );
  return {
    periods: rows.map(({ feeHeadId, periodKey }) => ({ feeHeadId, periodKey })),
    dues: rows.reduce((count, row) => count + row.dues, 0),
    before: sumMoney(rows.map((row) => row.before)),
    after: sumMoney(rows.map((row) => row.after)),
    raises: rows.some((row) => (parseMoney(row.after) ?? 0n) > (parseMoney(row.before) ?? 0n)),
  };
}

/** "The whole session", "From August", or the full date when it isn't the 1st. */
export function startLabel(start: MovePreview["starts"][number]): string {
  if (start.startsOn === null) return words.wholeSession;
  return words.from(
    start.day.endsWith("-01") ? monthNameOf(start.day) : formatReadableDate(start.day),
  );
}

/** "Tuition Fee — 2026-04" → "Tuition Fee · April 2026". */
export const changeName = (name: string) => friendlyDueName(name).replaceAll(" — ", " · ");

/** One changed due: the amounts, and for a kept one how far the new plan is from it. */
export function changeLine(change: Change): { amount: string; detail: string | null } {
  if (change.kind === "new") return { amount: formatMoney(change.now), detail: null };
  if (change.kind === "cancelled") return { amount: formatMoney(change.was), detail: null };
  if (change.kind === "price") {
    return {
      amount: feesCorrectCopy.arrow(formatMoney(change.was), formatMoney(change.now)),
      detail: isPositiveMoney(change.paid) ? words.paid(formatMoney(change.paid)) : null,
    };
  }
  const was = parseMoney(change.was) ?? 0n;
  const now = parseMoney(change.now);
  const gap =
    now === null
      ? words.notInNew
      : now > was
        ? words.newPlanMore(formatMoney(subtractMoney(change.now ?? "", change.was ?? "")))
        : now < was
          ? words.newPlanLess(formatMoney(subtractMoney(change.was ?? "", change.now ?? "")))
          : null;
  return {
    amount: formatMoney(change.was),
    detail: [
      isPositiveMoney(change.paid) ? words.paid(formatMoney(change.paid)) : words.keptNoMoney,
      gap,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

/** The plan to offer first: the one the class and section say, or the only one there is. */
export function firstPlan(choices: PlanChoices): string | null {
  const started = choices.plans.filter((plan) => plan.started && plan.id !== choices.current?.id);
  const suggested = started.find((plan) => plan.id === choices.suggestedId);
  return (suggested ?? (started.length === 1 ? started[0] : undefined))?.id ?? null;
}

export type EnrollmentFeeStep =
  /** Not billed, or the new place is on the same plan. */
  | { kind: "none" }
  /** The new section's plan can't take them yet. */
  | { kind: "stay"; plan: string; current: string }
  /** A new section: move the fees or keep the old plan. */
  | { kind: "choose"; planId: string; plan: string; current: string }
  /** A corrected class: the fees have to move. `plans` only when someone must pick. */
  | { kind: "must"; planId: string | null; plans: PlanChoices["plans"] }
  /** A corrected class with no plan to move to. */
  | { kind: "blocked" };

/** What a change of section or class asks about the student's fees. */
export function enrollmentFeeStep(choices: PlanChoices, classChanged: boolean): EnrollmentFeeStep {
  const { current, plans, suggestedId } = choices;
  if (!current) return { kind: "none" };
  const suggested = plans.find((plan) => plan.id === suggestedId);
  if (classChanged) {
    if (!plans.some((plan) => plan.started)) return { kind: "blocked" };
    return {
      kind: "must",
      planId: firstPlan(choices),
      plans: suggested?.started ? [suggested] : plans,
    };
  }
  if (!suggested || suggested.id === current.id) return { kind: "none" };
  return suggested.started
    ? { kind: "choose", planId: suggested.id, plan: suggested.name, current: current.name }
    : { kind: "stay", plan: suggested.name, current: current.name };
}
