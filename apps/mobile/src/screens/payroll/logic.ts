/**
 * Payroll's sums and sorting on the phone (ADR-088). Pure, so it is tested
 * without a screen. Money is BigInt paise; pay months are "2026-11".
 */
import { formatMoney, parseMoney, toMoneyString } from "../../lib/money";

export const ZERO = 0n;

/** Wire money, signed or not, to paise. Nothing typed is nothing. */
export const paise = (amount: string | null | undefined): bigint => parseMoney(amount || "0") ?? ZERO;
export const wire = (amount: bigint): string => toMoneyString(amount);
/** "₹32,000" */
export const rupees = (amount: string | bigint): string => formatMoney(typeof amount === "bigint" ? toMoneyString(amount) : amount);
/** A slip line can take away: "−₹2,400". */
export const signedRupees = (amount: string | bigint, plus = false): string => {
  const n = typeof amount === "bigint" ? amount : paise(amount);
  // The joiner keeps "−₹550" and "+₹550" on one line.
  return n < ZERO ? `−\u2060${rupees(-n)}` : `${plus && n > ZERO ? "+\u2060" : ""}${rupees(n)}`;
};
export const sum = (amounts: readonly string[]): bigint => amounts.reduce((n, a) => n + paise(a), ZERO);

/** Salaries are whole rupees, so a box keeps digits only: "₹32,000" and "32 000" both read as 32000. */
export const digitsOnly = (text: string): string => text.replace(/\.\d*$/, "").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7);
/** "32,000" while typing. */
export const grouped = (digits: string): string => (digits ? formatMoney(digits).replace("₹", "") : "");
/** A wire amount as the digits of a box, empty for nothing. */
export const toDigits = (amount: string | null | undefined): string => (paise(amount) > ZERO ? String(paise(amount) / 100n) : "");

export function shiftMonth(month: string, by: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}
/** The twelve pay months of a year that starts in April. */
export const monthsOfYear = (year: number): string[] => Array.from({ length: 12 }, (_, i) => shiftMonth(`${year}-04`, i));
/** The day a month's pay is added: `dueDay` of the month after. */
export const dueDate = (month: string, dueDay: number): string => `${shiftMonth(month, 1)}-${String(dueDay).padStart(2, "0")}`;

export type PayTarget = { kind: "month" | "opening"; id: string; staffId: string; name: string; month: string | null; left: string };

/** One amount shared over what is owed, oldest first. Targets come oldest first already. */
export function spread(targets: readonly PayTarget[], amount: bigint): { target: PayTarget; amount: bigint }[] {
  let rest = amount;
  const out: { target: PayTarget; amount: bigint }[] = [];
  for (const target of targets) {
    if (rest <= ZERO) break;
    const left = paise(target.left);
    const part = left < rest ? left : rest;
    if (part > ZERO) out.push({ target, amount: part });
    rest -= part;
  }
  return out;
}

/** How long an advance takes to come back at a monthly amount. */
export const monthsToReturn = (amount: bigint, monthly: bigint): number => (monthly > ZERO ? Number((amount + monthly - 1n) / monthly) : 0);

/** Days worked, in halves: "19", "18.5", "18½". Null when it isn't a number up to `max`. */
export function readHalves(text: string, max: number): number | null {
  const n = Number(text.trim().replace("½", ".5"));
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= max && Number.isInteger(n * 2) ? n : null;
}
/** One day's pay for this many days. */
export const payForDays = (rate: string, days: number): bigint => (paise(rate) * BigInt(Math.round(days * 2))) / 2n;

type SlipParts = { payKind: string; salary: string; earned: string; pf: string; esi: string; professionalTax: string; tds: string };
/** What someone gets with no one-time change: never below zero. */
export function normalPay(slip: SlipParts, days: number | null, advance: string): bigint {
  const earned = slip.payKind === "daily" && days !== null ? payForDays(slip.salary, days) : paise(slip.earned);
  const net = earned - paise(slip.pf) - paise(slip.esi) - paise(slip.professionalTax) - paise(slip.tds) - paise(advance);
  return net > ZERO ? net : ZERO;
}

/** Short notes joined into one line that starts like a sentence. */
export function noteLine(parts: readonly (string | null | undefined)[]): string | null {
  const text = parts.filter(Boolean).join(", ");
  return text ? text[0]!.toUpperCase() + text.slice(1) : null;
}

// ── Setting up ─────────────────────────────────────────────────────────────

export type SetupRow = { kind: "monthly" | "daily" | "none"; amount: string; pf: string; tax: string; advance: string; back: string; owed: string; last?: string; why?: string };
export type SetupRows = Readonly<Record<string, SetupRow>>;
export const EMPTY_ROW: SetupRow = { kind: "monthly", amount: "", pf: "", tax: "", advance: "", back: "", owed: "" };

/** Someone with a salary typed, or marked as not paid here. */
export const rowIsSet = (row: SetupRow | undefined): boolean => Boolean(row && (row.kind === "none" || paise(row.amount) > ZERO));
/** More cut than is paid, more taken back than is owed, or an old balance with no salary to hang it on. */
export function rowProblem(row: SetupRow): "cuts" | "back" | "salary" | null {
  if (!rowIsSet(row)) return paise(row.advance) > ZERO || paise(row.owed) > ZERO ? "salary" : null;
  if (row.kind === "monthly" && paise(row.pf) + paise(row.tax) > paise(row.amount)) return "cuts";
  return paise(row.back) > paise(row.advance) ? "back" : null;
}
/** A normal month's pay: what the person types against what they paid last month. */
export const usualOf = (row: SetupRow): bigint => paise(row.amount) - paise(row.pf) - paise(row.tax);

/**
 * A usual month here against what the school paid last month (rules G8, G9).
 * Paid by the day depends on the days worked, so it isn't compared. A reason
 * answers one exact difference: change a figure and it is asked again.
 */
export function lastCheck(row: SetupRow | undefined): { state: "none" | "same" | "answered" | "open"; diff: bigint } {
  if (!row || row.kind !== "monthly" || !row.last || !rowIsSet(row)) return { state: "none", diff: ZERO };
  const diff = paise(row.amount) - paise(row.pf) - paise(row.tax) - paise(row.last);
  if (diff === ZERO) return { state: "same", diff };
  return { state: reasonOf(row, diff) ? "answered" : "open", diff };
}
export const reasonFor = (reason: string, diff: bigint): string => (reason ? `${diff}|${reason}` : "");
export const reasonOf = (row: SetupRow, diff: bigint): string => (row.why?.startsWith(`${diff}|`) ? row.why.slice(String(diff).length + 1) : "");
