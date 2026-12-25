import type { DraftPerson, PayDraft, PayMonth, PayPerson, SlipLike } from "./data";
import { signed } from "./logic";

/**
 * One row for each person in a full month, whether they come from the draft
 * or from a finalised slip, so the table and the panel never ask which.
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
export type RunStatus = { kind: "held" | "no_salary" | "needs_days" | "suspended" | "short" | "mismatch" | "ready" | "notFinal" | "slip" } | { kind: "unmarked"; days: number };

export function runRows(data: PayMonth, people: ReadonlyMap<string, PayPerson>): RunRow[] {
  const rows: RunRow[] = [];
  for (const slip of data.slips) {
    const person = people.get(slip.staffId);
    if (person) rows.push({ staffId: slip.staffId, person, slip, draft: null, held: slip.held ? (slip.heldReason ?? "") : null });
  }
  for (const draft of data.draft?.people ?? []) {
    const person = people.get(draft.staffId);
    if (person) rows.push({ staffId: draft.staffId, person, slip: draft.slip, draft, held: draft.heldReason });
  }
  return rows.sort((a, b) => a.person.name.localeCompare(b.person.name));
}

export function statusOf(row: RunRow, data: Pick<PayMonth, "added">, draft: Pick<PayDraft, "countUnmarked"> | null): RunStatus {
  if (row.held !== null) return { kind: "held" };
  if (!row.draft) return { kind: "slip" };
  if (row.draft.problem) return { kind: row.draft.problem };
  if (data.added) return { kind: "notFinal" };
  if (row.draft.unmarked.length && !draft?.countUnmarked) return { kind: "unmarked", days: row.draft.unmarked.length };
  return { kind: "ready" };
}

/** In the totals: worked out, the deductions fit, and not on hold (D11). */
export const counts = (row: RunRow, added: boolean) => row.held === null && row.slip !== null && row.draft?.problem !== "short" && row.draft?.problem !== "mismatch" && (added ? row.draft === null : true);

const add = (lines: readonly { amount: string }[]) => lines.reduce((n, l) => n + signed(l.amount), 0n);
export function figuresOf(slip: SlipLike) {
  const full = signed(slip.detail?.full ?? slip.earned);
  const gross = slip.detail ? add(slip.detail.earnings) : signed(slip.earned);
  return { full, gross, change: gross - full, cuts: slip.detail ? add(slip.detail.deductions) : gross - signed(slip.net), net: signed(slip.net) };
}

export function totalsOf(rows: readonly RunRow[]) {
  const t = { people: 0, full: 0n, gross: 0n, cuts: 0n, net: 0n, paid: 0n };
  for (const r of rows) {
    if (!r.slip) continue;
    const f = figuresOf(r.slip);
    t.people += 1;
    t.full += f.full;
    t.gross += f.gross;
    t.cuts += f.cuts;
    t.net += f.net;
    t.paid += signed(r.slip.paid);
  }
  return t;
}
