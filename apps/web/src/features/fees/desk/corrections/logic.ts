import type { MovePlanPreview, OldPrices, PlanChoices } from "@repo/contracts";

import { fromPaise } from "@/lib/money";

import { localMonthLabel, monthLong, paise } from "../format";

/** What the correction screens decide, apart from React. Rules: docs/design/fee-corrections.md. */

/** Dues can still be billed or changed: not in a session that is closed or closing. */
export function canBillIn(session: { status: string } | null | undefined): boolean {
  return Boolean(session) && session?.status !== "closed" && session?.status !== "closing";
}

export const periodId = (feeHeadId: string, periodKey: string) => `${feeHeadId}|${periodKey}`;

/** The ticked months of the old-price list, their totals, and whether any of them goes up. */
export function tickedPrices(fees: OldPrices["fees"], unticked: readonly string[]) {
  const picked = fees.flatMap((fee) =>
    fee.periods.filter((p) => !unticked.includes(periodId(fee.feeHeadId, p.periodKey))).map((p) => ({ ...p, feeHeadId: fee.feeHeadId })),
  );
  const before = picked.reduce((sum, p) => sum + paise(p.before), 0n);
  const after = picked.reduce((sum, p) => sum + paise(p.after), 0n);
  return {
    periods: picked.map(({ feeHeadId, periodKey }) => ({ feeHeadId, periodKey })),
    dues: picked.reduce((sum, p) => sum + p.dues, 0),
    before,
    after,
    raises: picked.some((p) => paise(p.after) > paise(p.before)),
    expected: { dues: picked.reduce((sum, p) => sum + p.dues, 0), after: fromPaise(after) },
  };
}

export type PlaceStep =
  /** Nothing to ask: not billed, or the new place is on the same plan. */
  | { kind: "none" }
  /** Another section, another plan: move their fees or keep the plan. */
  | { kind: "ask"; from: string; to: { id: string; name: string } }
  /** The section's own plan hasn't started, so they stay where they are. */
  | { kind: "stays"; from: string; to: string }
  /** Another class: the fees must move. `planId` is empty when someone has to choose. */
  | { kind: "must"; planId: string; plans: { id: string; name: string }[] }
  /** Another class with no plan to move to. */
  | { kind: "blocked" };

/** What changing the class or section means for a student's fees. */
export function placeStep(choices: PlanChoices, classChanged: boolean): PlaceStep {
  if (!choices.current) return { kind: "none" };
  const started = choices.plans.filter((p) => p.started);
  const suggested = choices.plans.find((p) => p.id === choices.suggestedId);
  if (classChanged) {
    if (started.length === 0) return { kind: "blocked" };
    if (suggested?.started) return { kind: "must", planId: suggested.id, plans: [suggested] };
    return { kind: "must", planId: started.length === 1 ? (started[0]?.id ?? "") : "", plans: started };
  }
  if (!suggested || suggested.id === choices.current.id) return { kind: "none" };
  if (!suggested.started) return { kind: "stays", from: choices.current.name, to: suggested.name };
  return { kind: "ask", from: choices.current.name, to: suggested };
}

/** "Tuition Fee — 2026-08" (as a due is described) → "Tuition Fee · August". */
export function changeName(name: string): string {
  return name.replace(/ — (\d{4}-\d{2})$/, (_, key: string) => ` · ${monthLong(key)}`).replace(" — ", " · ");
}

/** "August 2026" → the page's language, keeping the year; a term's or quarter's name passes through. */
export function periodName(label: string): string {
  const match = /^([A-Za-z]+) (\d{4})$/.exec(label);
  return match ? `${localMonthLabel(match[1] ?? "")} ${match[2]}` : label;
}

/** The periods a new fee starts with: on a plan already billing, only those still to begin. */
export function firstPeriods(options: readonly { key: string; startDate: string }[], billing: boolean, today: string): string[] {
  return options.filter((o) => !billing || o.startDate > today).map((o) => o.key);
}

const ORDER = ["price", "new", "cancelled", "kept"] as const;
export type ChangeKind = (typeof ORDER)[number];

/** The preview's changes by what happens to them, with what each group came to and comes to. */
export function changeGroups(changes: MovePlanPreview["changes"]) {
  return ORDER.map((kind) => {
    const rows = changes.filter((c) => c.kind === kind);
    return {
      kind,
      rows,
      was: rows.reduce((sum, r) => sum + paise(r.was), 0n),
      now: rows.reduce((sum, r) => sum + paise(r.now), 0n),
    };
  }).filter((g) => g.rows.length > 0);
}

/** The Indian calendar day of a timestamp, as an ISO date. */
export function istDay(at: string): string {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? "" : new Date(ms + 330 * 60 * 1000).toISOString().slice(0, 10);
}
