import type { DraftPerson, PayDraft, PayMonth, PayPerson, SlipLike } from "./data";
import { ZERO, paise } from "./logic";

/**
 * One row for each person in a full month (ADR-091), whether they come from
 * the draft or from a finalised slip, so the screens never ask which.
 */
export type RunRow = {
  staffId: string;
  person: PayPerson;
  /** Null when the pay can't be worked out yet. */
  slip: SlipLike | null;
  /** Set while they have no finalised slip. */
  draft: DraftPerson | null;
  held: string | null;
};
export type RunState = "held" | "no_salary" | "needs_days" | "suspended" | "short" | "mismatch" | "unmarked" | "notFinal" | "changed" | "ready" | "slip";

export function stateOf(row: Omit<RunRow, "person">, added: boolean, countUnmarked: boolean): RunState {
  if (row.held !== null) return "held";
  if (!row.draft) return "slip";
  if (row.draft.problem) return row.draft.problem;
  if (added) return "notFinal";
  if (row.draft.unmarked.length && !countUnmarked) return "unmarked";
  return row.slip && isPlain(row.slip) ? "ready" : "changed";
}
/** The usual month: every rupee of the salary, and nothing one-time taken off. */
const isPlain = (slip: SlipLike) => slip.payKind === "monthly" && slip.detail !== null && slip.detail.earnings.length === 1 && paise(slip.detail.earnings[0]!.amount) === paise(slip.detail.full) && paise(slip.advance) === ZERO;

/** People to fix first, then whoever differs from a usual month; full months sink to the bottom (frame 31). */
const WEIGHT: Record<RunState, number> = { no_salary: 0, needs_days: 0, suspended: 0, short: 0, mismatch: 0, notFinal: 0, unmarked: 1, held: 2, changed: 3, ready: 4, slip: 4 };
/** Their pay can't be worked out or trusted until somebody acts. */
export const isStuck = (state: RunState) => WEIGHT[state] === 0 && state !== "notFinal";

export function runRows(data: PayMonth): (RunRow & { state: RunState })[] {
  const people = new Map(data.people.map((p) => [p.staffId, p]));
  const count = data.draft?.countUnmarked ?? false;
  const all = [
    ...data.slips.map((slip) => ({ staffId: slip.staffId, slip: slip as SlipLike, draft: null, held: slip.held ? (slip.heldReason ?? "") : null })),
    ...(data.draft?.people ?? []).map((draft) => ({ staffId: draft.staffId, slip: draft.slip, draft, held: draft.heldReason })),
  ];
  return all
    .flatMap((row) => {
      const person = people.get(row.staffId);
      return person ? [{ ...row, person, state: stateOf(row, data.added, count) }] : [];
    })
    .sort((a, b) => WEIGHT[a.state] - WEIGHT[b.state] || a.person.name.localeCompare(b.person.name));
}

/** In the totals: worked out, the deductions fit, and not on hold (D11). */
export const counts = (row: Pick<RunRow, "held" | "slip" | "draft">, added: boolean) => row.held === null && row.slip !== null && row.draft?.problem !== "short" && row.draft?.problem !== "mismatch" && (added ? row.draft === null : true);

const add = (lines: readonly { amount: string }[]) => lines.reduce((n, l) => n + paise(l.amount), ZERO);
export const grossOf = (slip: SlipLike) => (slip.detail ? add(slip.detail.earnings) : paise(slip.earned));
export const takenOf = (slip: SlipLike) => (slip.detail ? add(slip.detail.deductions) : grossOf(slip) - paise(slip.net));

export function totalsOf(rows: readonly Pick<RunRow, "slip">[]) {
  const t = { people: 0, gross: ZERO, cuts: ZERO, net: ZERO, paid: ZERO };
  for (const { slip } of rows) {
    if (!slip) continue;
    t.people += 1;
    t.gross += grossOf(slip);
    t.cuts += takenOf(slip);
    t.net += paise(slip.net);
    t.paid += paise(slip.paid);
  }
  return t;
}
/** A draft's own totals, for the pages that have no month around it. */
export const draftTotals = (draft: PayDraft) => totalsOf(draft.people.filter((p) => counts({ held: p.heldReason, slip: p.slip, draft: p }, false)));

/** "Neha, Arjun and Mou" stays readable in a sentence; past three it says how many more. */
export function fewNames(names: readonly string[], show = 2): { names: string; more: number } {
  const first = names.map((n) => n.split(" ")[0]!);
  if (first.length <= show + 1) return { names: first.length > 1 ? `${first.slice(0, -1).join(", ")} and ${first.at(-1)}` : (first[0] ?? ""), more: 0 };
  return { names: first.slice(0, show).join(", "), more: first.length - show };
}
