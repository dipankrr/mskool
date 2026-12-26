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

// ── What a pay is made of ──────────────────────────────────────────────────

/** A reason beside an amount. `own` is a line with words of its own, like a bonus. */
export type Part = { kind: "unpaid" | "suspended" | "joined" | "left" | "away" | "pf" | "esi" | "professionalTax" | "tds" | "advance" | "own"; label: string; amount: bigint };

/** The server's own words for its lines. An office's line can say anything, so the rest are shown as typed. */
const AWAY: Record<string, Part["kind"]> = { "Before joining": "joined", "After leaving": "left", "Before coming back": "away", Away: "away" };
const CUTS: Record<string, Part["kind"]> = { PF: "pf", ESI: "esi", "Professional tax": "professionalTax", TDS: "tds", "Advance taken back": "advance" };

/** What was added to or cut from the salary, before deductions. Adds up to `figuresOf().change`. */
export function addedOf(slip: SlipLike): Part[] {
  const out: Part[] = [];
  // The salary comes first, one line for each salary the month had. They add up to `full`.
  let salary = signed(slip.detail?.full ?? "0");
  for (const line of slip.detail?.earnings ?? []) {
    const amount = signed(line.amount);
    if (salary > 0n && amount > 0n) {
      salary -= amount;
      continue;
    }
    if (amount === 0n) continue;
    const kind = amount > 0n ? "own" : line.label.startsWith("Suspended") ? "suspended" : (AWAY[line.label] ?? "unpaid");
    // Absent days and unpaid leave are one reason in a table. The panel has them apart.
    const same = kind === "unpaid" ? out.find((p) => p.kind === kind) : undefined;
    if (same) same.amount += amount;
    else out.push({ kind, label: line.label, amount });
  }
  return out;
}

/** Each deduction that took something. Adds up to `figuresOf().cuts`. */
export const cutsOf = (slip: SlipLike): Part[] => (slip.detail?.deductions ?? []).map((l): Part => ({ kind: CUTS[l.label] ?? "own", label: l.label, amount: signed(l.amount) })).filter((p) => p.amount !== 0n);

export type SumKey = "salaries" | "notHere" | "suspended" | "unpaid" | "extra" | "pf" | "esi" | "professionalTax" | "tds" | "advance" | "other";
const FIXED = ["pf", "esi", "professionalTax", "tds", "advance"] as const;

/** The month's total taken apart, for the rail. The lines always add up to `totalsOf().net`. */
export function sumsOf(rows: readonly RunRow[]): { key: SumKey; amount: bigint }[] {
  const t: Record<SumKey, bigint> = { salaries: 0n, notHere: 0n, suspended: 0n, unpaid: 0n, extra: 0n, pf: 0n, esi: 0n, professionalTax: 0n, tds: 0n, advance: 0n, other: 0n };
  for (const { slip } of rows) {
    if (!slip) continue;
    const f = figuresOf(slip);
    t.salaries += f.full;
    for (const p of addedOf(slip)) t[p.kind === "unpaid" || p.kind === "suspended" ? p.kind : p.kind === "own" ? "extra" : "notHere"] += p.amount;
    for (const k of FIXED) t[k] -= signed(slip[k]);
    t.other -= FIXED.reduce((n, k) => n - signed(slip[k]), f.cuts);
  }
  return (Object.keys(t) as SumKey[]).filter((key) => key === "salaries" || t[key] !== 0n).map((key) => ({ key, amount: t[key] }));
}

/** The same person's slip a month earlier, to tell a new salary or other days from the usual ones. */
export type Before = Pick<SlipLike, "payKind" | "salary" | "days">;

/**
 * Not what a normal month gives them, so somebody should look before it is
 * final: anything added or cut, an advance taken, a new salary, joining or
 * leaving, or other days than last month for someone paid by the day. PF and
 * tax that come out every month are not a difference.
 */
export function isDifferent({ slip, person }: Pick<RunRow, "slip" | "person">, month: string, usual: { net: string | null; raisedOn: string | null } | undefined, before: Before | undefined): boolean {
  if (!slip) return false;
  if (usual?.raisedOn || person.joinedOn?.startsWith(month) || person.leftOn?.startsWith(month)) return true;
  if (addedOf(slip).length || cutsOf(slip).some((p) => p.kind === "advance" || p.kind === "own")) return true;
  if (before && (before.payKind !== slip.payKind || signed(before.salary) !== signed(slip.salary))) return true;
  // With no month to compare with, the days are worth a look.
  if (slip.payKind === "daily") return before?.days !== slip.days;
  return usual?.net ? signed(usual.net) !== signed(slip.net) : false;
}

export type GroupKey = "fix" | "different" | "same" | "toPay" | "paid" | "none" | "held" | "notFinal";
export const GROUPS: readonly GroupKey[] = ["fix", "different", "same", "toPay", "paid", "none", "held", "notFinal"];

/** The one group a person is listed in. */
export function groupOf(row: RunRow, added: boolean, different: boolean): GroupKey {
  if (row.held !== null) return "held";
  if (!added) return row.draft?.problem ? "fix" : different ? "different" : "same";
  if (row.draft || !row.slip) return "notFinal";
  if (signed(row.slip.net) === 0n) return "none";
  return signed(row.slip.left) > 0n ? "toPay" : "paid";
}

/** 1.5 → "1½", 0.5 → "½". */
export const dayCount = (n: number): string => (Number.isInteger(n) ? String(n) : `${Math.floor(n) || ""}½`);
