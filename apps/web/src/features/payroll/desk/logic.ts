/**
 * Payroll's sums and sorting on the browser side. Pure, so it is tested
 * without a page. Money is BigInt paise; pay months are "2026-11".
 */
import { fromPaise, toPaise } from "@/lib/money";

export const ZERO = 0n;

export function shiftMonth(month: string, by: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The twelve pay months of a year that starts in April. */
export function monthsOfYear(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => shiftMonth(`${year}-04`, i));
}

/** The day a month's pay is added: `dueDay` of the month after. */
export function dueDate(month: string, dueDay: number): string {
  return `${shiftMonth(month, 1)}-${String(dueDay).padStart(2, "0")}`;
}

/** What someone typed or pasted as an amount: "₹32,000", "32000.00" → "32000". Null when it isn't one. */
export function readRupees(raw: string): string | null {
  const text = raw.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "").replace(/\.0+$/, "");
  if (text === "" || text === "-" || text === "–") return "";
  return /^\d{1,7}$/.test(text) ? String(Number(text)) : null;
}

export type PayTarget = { kind: "month" | "opening"; id: string; staffId: string; name: string; month: string | null; left: string };

/** One amount shared over what is owed, oldest first. Targets come oldest first already. */
export function spread(targets: readonly PayTarget[], amount: bigint): { target: PayTarget; amount: bigint }[] {
  let rest = amount;
  const out: { target: PayTarget; amount: bigint }[] = [];
  for (const target of targets) {
    if (rest <= ZERO) break;
    const left = toPaise(target.left);
    const part = left < rest ? left : rest;
    if (part > ZERO) out.push({ target, amount: part });
    rest -= part;
  }
  return out;
}

/** "Ritika, Arjun and 10 more" without ever listing a whole school. */
export function firstNames(names: readonly string[], show = 6): { names: string; more: number } {
  const unique = [...new Set(names)];
  return { names: unique.slice(0, show).join(", "), more: Math.max(0, unique.length - show) };
}

/** How long an advance takes to come back at a monthly amount. */
export function monthsToReturn(amount: bigint, monthly: bigint): number {
  return monthly > ZERO ? Number((amount + monthly - 1n) / monthly) : 0;
}

// ── The setup grid ─────────────────────────────────────────────────────────

export const GRID_COLS = ["kind", "amount", "pf", "tax", "advance", "back", "owed", "last"] as const;
export type GridCol = (typeof GRID_COLS)[number];
export type GridRow = { kind: "monthly" | "daily" | "none"; amount: string; pf: string; tax: string; advance: string; back: string; owed: string; last: string; why?: string };
export type Grid = Record<string, GridRow>;
export const EMPTY_ROW: GridRow = { kind: "monthly", amount: "", pf: "", tax: "", advance: "", back: "", owed: "", last: "" };

function readKind(raw: string): GridRow["kind"] | null {
  const text = raw.trim().toLowerCase();
  if (/^(month|monthly|m)/.test(text)) return "monthly";
  if (/^(day|daily|d)/.test(text)) return "daily";
  if (/^(none|not|no|n)/.test(text)) return "none";
  return null;
}

/**
 * Paste a block of cells from Excel. The cell clicked is the top left; what
 * runs off the edge is dropped, and text that isn't an amount leaves the cell
 * as it was. `locked` rows (the typist's own) are stepped over, not skipped,
 * so the names still line up.
 */
export function pasteInto(
  grid: Grid,
  order: readonly string[],
  at: { staffId: string; col: GridCol },
  text: string,
  locked: ReadonlySet<string> = new Set(),
): { grid: Grid; cells: number } {
  const next = { ...grid };
  const top = order.indexOf(at.staffId);
  const left = GRID_COLS.indexOf(at.col);
  let cells = 0;
  text
    .replace(/\r/g, "")
    .replace(/\n$/, "")
    .split("\n")
    .forEach((line, r) => {
      const staffId = order[top + r];
      if (!staffId || locked.has(staffId)) return;
      const row = { ...(next[staffId] ?? EMPTY_ROW) };
      line.split("\t").forEach((cell, c) => {
        const col = GRID_COLS[left + c];
        if (!col) return;
        if (col === "kind") {
          const kind = readKind(cell);
          if (kind) {
            row.kind = kind;
            cells += 1;
          }
          return;
        }
        const value = readRupees(cell);
        if (value === null) return;
        row[col] = value;
        cells += 1;
      });
      next[staffId] = row;
    });
  return { grid: next, cells };
}

const amountOf = (value: string) => toPaise(value || "0");

/**
 * What stops a row from being saved: more cut than is paid, more taken back
 * than is owed, or an old balance typed for someone with no salary (which
 * would otherwise be dropped without a word).
 */
export function rowProblem(row: GridRow): "cuts" | "back" | "salary" | null {
  if (!rowIsSet(row)) return amountOf(row.advance) > ZERO || amountOf(row.owed) > ZERO ? "salary" : null;
  if (row.kind === "monthly" && amountOf(row.pf) + amountOf(row.tax) > amountOf(row.amount)) return "cuts";
  return amountOf(row.back) > amountOf(row.advance) ? "back" : null;
}

/** Someone with a salary typed, or marked as not paid here. */
export const rowIsSet = (row: GridRow | undefined) => Boolean(row && (row.kind === "none" || amountOf(row.amount) > ZERO));

/**
 * A usual month here against what the school paid last month (rules G8, G9).
 * Paid by the day depends on the days worked, so it isn't compared. A reason
 * answers one exact difference: change a figure and it is asked again.
 */
export function lastCheck(row: GridRow | undefined): { state: "none" | "same" | "answered" | "open"; diff: bigint } {
  if (!row || row.kind !== "monthly" || !row.last || !rowIsSet(row)) return { state: "none", diff: ZERO };
  const diff = amountOf(row.amount) - amountOf(row.pf) - amountOf(row.tax) - amountOf(row.last);
  if (diff === ZERO) return { state: "same", diff };
  return { state: reasonOf(row, diff) ? "answered" : "open", diff };
}
export const reasonFor = (reason: string, diff: bigint): string => (reason ? `${diff}|${reason}` : "");
export const reasonOf = (row: GridRow, diff: bigint): string => (row.why?.startsWith(`${diff}|`) ? row.why.slice(String(diff).length + 1) : "");

export function gridTotals(grid: Grid, order: readonly string[]) {
  const rows = order.map((id) => grid[id]).filter((r): r is GridRow => Boolean(r));
  return {
    set: rows.filter((r) => rowIsSet(r)).length,
    daily: rows.filter((r) => r.kind === "daily" && rowIsSet(r)).length,
    monthly: fromPaise(rows.filter((r) => r.kind === "monthly").reduce((n, r) => n + amountOf(r.amount), ZERO)),
    wrong: rows.filter(rowProblem).length,
  };
}

// ── The year grid ──────────────────────────────────────────────────────────

export type YearSlip = {
  id: string;
  staffId: string;
  month: string;
  net: string;
  earned: string;
  pf: string;
  esi: string;
  professionalTax: string;
  tds: string;
  advance: string;
  change: string;
  left: string;
  held: boolean;
  detail: { unpaid: number; earnings: readonly { amount: string }[]; deductions: readonly { amount: string }[] } | null;
};
export type YearColumn = { kind: "month"; month: string } | { kind: "gap"; from: string; to: string; before: boolean };

/** The year's columns: a month each while payroll runs, and one narrow column for the months before it began and one for those to come. */
export function yearColumns(months: readonly string[], first: string, last: string): YearColumn[] {
  const gap = (run: string[], before: boolean): YearColumn[] => (run.length ? [{ kind: "gap", from: run[0]!, to: run.at(-1)!, before }] : []);
  return [
    ...gap(months.filter((m) => m < first), true),
    ...months.filter((m) => m >= first && m <= last).map((month): YearColumn => ({ kind: "month", month })),
    ...gap(months.filter((m) => m >= first && m > last), false),
  ];
}

export type YearView = "net" | "earned" | "cuts" | "unpaid";

/**
 * What a slip shows in the year grid. Earned and deductions always differ by
 * the net pay. Unpaid days come as half days, so they add up like money does.
 */
export function slipFigure(slip: Omit<YearSlip, "id">, view: YearView): bigint {
  const net = toPaise(slip.net);
  if (view === "unpaid") return BigInt(Math.round((slip.detail?.unpaid ?? 0) * 2));
  if (view === "net") return net;
  if (slip.detail) return sum((view === "earned" ? slip.detail.earnings : slip.detail.deductions).map((l) => l.amount));
  const up = !slip.change.startsWith("-");
  const change = toPaise(slip.change.replace("-", ""));
  const earned = toPaise(slip.earned) + (up ? change : ZERO);
  return view === "earned" ? earned : earned - net;
}

/** Signed wire money ("-2400.00") to paise. `toPaise` refuses a sign. */
export function signed(amount: string): bigint {
  return amount.startsWith("-") ? -toPaise(amount.slice(1)) : toPaise(amount);
}

export const sum = (amounts: readonly string[]): bigint => amounts.reduce((n, a) => n + signed(a), ZERO);

/** "18.5" → 18.5. Null when it isn't days in halves, up to `max`. */
export function readDays(raw: string, max: number): number | null {
  const text = raw.trim();
  if (!/^\d{1,2}(\.[05])?$|^\.5$/.test(text)) return null;
  const n = Number(text);
  return n <= max ? n : null;
}
