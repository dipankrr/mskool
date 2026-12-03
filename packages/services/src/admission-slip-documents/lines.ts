/**
 * The fee table on an admission slip (ADR-083): which lines it has, and how they
 * fit on the paper. Nothing here reads the database.
 *
 * Fitting, in order, as agreed with the owner on 2026-12-03:
 *   1. shrink the fee table a step at a time, never below 8pt;
 *   2. still too long: group the fees still to come, one line per fee;
 *   3. still too long on half A4: that student gets a full page.
 * A full page that is still too long merges runs of equal months, then carries
 * on over a second page.
 */

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** One due on the slip: raised already, or still only in the fee plan. Money in paise. */
export type SlipFeeItem = {
  headName: string;
  /** "October", "Term 1", "Apr–Jun"; null for a fee charged once. */
  period: string | null;
  periodMonth: number | null;
  periodYear: number | null;
  /** Null for previous-session dues, which have no date of their own here. */
  dueDate: string | null;
  amount: bigint;
  paid: bigint;
  balance: bigint;
  waived: boolean;
  /** Brought forward from an earlier session. */
  previous: boolean;
};

export type SlipLine = {
  label: string;
  /** Small text after the label: "one time", "3 × ₹1,500". */
  note: string | null;
  dueDate: string | null;
  /** Set on a grouped line: the last due date it covers. */
  lastDueDate: string | null;
  amount: bigint;
  paid: bigint;
  balance: bigint;
  waived: boolean;
};

export type SlipFeeMode = "admission" | "instalments";

/** "2026-10" in a description prints "October"; the rest prints as written. */
export function periodOf(description: string | null, headName: string): string | null {
  const text = description?.trim();
  if (!text) return null;
  const parts = text.split(" — ");
  if (parts.length < 2) return text === headName ? null : text;
  const tail = parts.slice(1).join(" — ").trim();
  if (tail === "once") return null;
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(tail);
  if (month) return MONTHS_LONG[Number(month[2]) - 1] ?? tail;
  return tail;
}

function single(item: SlipFeeItem): SlipLine {
  return {
    label: item.previous ? item.headName : item.period ? `${item.headName}, ${item.period}` : item.headName,
    note: item.previous ? null : item.period ? null : "one time",
    dueDate: item.dueDate,
    lastDueDate: null,
    amount: item.amount,
    paid: item.paid,
    balance: item.balance,
    waived: item.waived,
  };
}

/** Indian grouping, no paise unless there are some: 150000 paise prints "1,500". */
export function plainAmount(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const digits = (abs / 100n).toString();
  const paise = abs % 100n;
  const last = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last}` : last;
  return `${negative ? "-" : ""}${grouped}${paise === 0n ? "" : `.${paise.toString().padStart(2, "0")}`}`;
}

/** Several dues of one fee as one line: "Tuition, Jan to Mar" with "3 × 1,500". */
function grouped(items: SlipFeeItem[]): SlipLine {
  if (items.length === 1) return single(items[0]!);
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const monthly = items.every((item) => item.periodMonth !== null);
  const span = monthly
    ? `${MONTHS_SHORT[first.periodMonth! - 1]} to ${MONTHS_SHORT[last.periodMonth! - 1]}`
    : first.period && last.period
      ? `${first.period} to ${last.period}`
      : `${items.length} more`;
  const same = items.every((item) => item.amount === first.amount);
  return {
    label: `${first.headName}, ${span}`,
    note: same ? `${items.length} × ${plainAmount(first.amount)}` : `${items.length} instalments`,
    dueDate: first.dueDate,
    lastDueDate: last.dueDate,
    amount: items.reduce((sum, item) => sum + item.amount, 0n),
    paid: items.reduce((sum, item) => sum + item.paid, 0n),
    balance: items.reduce((sum, item) => sum + item.balance, 0n),
    waived: items.every((item) => item.waived),
  };
}

const byDue = (a: SlipFeeItem, b: SlipFeeItem) =>
  a.previous !== b.previous
    ? a.previous
      ? -1
      : 1
    : (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || a.headName.localeCompare(b.headName);

/**
 * "instalments": every due on its own line. "admission": what is due by today,
 * previous dues and anything already paid on its own line; every other due
 * grouped by fee, in the order each fee first falls due.
 */
export function slipLines(items: readonly SlipFeeItem[], mode: SlipFeeMode, today: string): SlipLine[] {
  const sorted = [...items].sort(byDue);
  if (mode === "instalments") return sorted.map(single);

  const now: SlipFeeItem[] = [];
  const later = new Map<string, SlipFeeItem[]>();
  for (const item of sorted) {
    const isNow = item.previous || item.paid > 0n || item.waived || (item.dueDate !== null && item.dueDate <= today);
    if (isNow) now.push(item);
    else later.set(item.headName, [...(later.get(item.headName) ?? []), item]);
  }
  return [...now.map(single), ...[...later.values()].map(grouped)];
}

/**
 * For a full page that is still too long: neighbouring dues of the same fee,
 * amount and state merge ("Tuition, Apr to Nov · 8 × 1,500 · paid"). Paid and
 * owing months never merge together.
 */
export function mergeRuns(items: readonly SlipFeeItem[]): SlipLine[] {
  const sorted = [...items].sort((a, b) => byDue(a, b));
  const state = (item: SlipFeeItem) => (item.waived ? "w" : item.balance === 0n ? "p" : item.paid > 0n ? "x" : "o");
  const runs: SlipFeeItem[][] = [];
  for (const item of sorted) {
    const run = runs[runs.length - 1];
    const prev = run?.[run.length - 1];
    if (
      run &&
      prev &&
      !item.previous &&
      !prev.previous &&
      prev.headName === item.headName &&
      prev.amount === item.amount &&
      state(prev) === state(item) &&
      item.periodMonth !== null &&
      prev.periodMonth !== null
    ) {
      run.push(item);
    } else {
      runs.push([item]);
    }
  }
  return runs.map(grouped);
}

// ---------------------------------------------------------------------------
// Fitting
// ---------------------------------------------------------------------------

/**
 * The fee table's text size steps, largest first. The smallest is the floor:
 * older parents read this, and cheap mono lasers blur digits below it.
 */
export const FONT_STEPS = [10, 9.25, 8.5, 8] as const;
export type FontStep = (typeof FONT_STEPS)[number];

/**
 * How many table rows (the total row not counted) fit at each step. Measured
 * in a browser on 2026-12-03 against the rendered page, then one row taken off
 * for the phone's fonts. The half is the parent's half, which also carries the
 * app box. Change the layout in render.ts and these need measuring again.
 */
export const CAPACITY = {
  half: { 10: 6, 9.25: 7, 8.5: 8, 8: 8 },
  full: { 10: 21, 9.25: 22, 8.5: 24, 8: 25 },
  /** A continuation page: header, the rest of the table, signatures. */
  next: { 10: 31, 9.25: 32, 8.5: 34, 8: 35 },
} as const satisfies Record<string, Record<FontStep, number>>;

/** The largest step at which `count` rows fit, or null. */
export function fontFor(count: number, room: Record<FontStep, number>): FontStep | null {
  for (const step of FONT_STEPS) if (count <= room[step]) return step;
  return null;
}

export type SlipFit =
  | { paper: "half"; lines: SlipLine[]; font: FontStep }
  | { paper: "full"; pages: SlipLine[][]; font: FontStep };

/** Where one student's slip goes and at what size, for the layout asked for. */
export function fitSlip(
  items: readonly SlipFeeItem[],
  mode: SlipFeeMode | "none",
  layout: "two" | "one",
  today: string,
): SlipFit {
  if (mode === "none" || items.length === 0) {
    return layout === "two" ? { paper: "half", lines: [], font: 10 } : { paper: "full", pages: [[]], font: 10 };
  }

  if (layout === "two") {
    const own = slipLines(items, mode, today);
    const ownFont = fontFor(own.length, CAPACITY.half);
    if (ownFont) return { paper: "half", lines: own, font: ownFont };
    if (mode === "instalments") {
      const groupedLines = slipLines(items, "admission", today);
      const groupedFont = fontFor(groupedLines.length, CAPACITY.half);
      if (groupedFont) return { paper: "half", lines: groupedLines, font: groupedFont };
    }
  }

  const lines = slipLines(items, mode, today);
  const font = fontFor(lines.length, CAPACITY.full);
  if (font) return { paper: "full", pages: [lines], font };
  const merged = mode === "instalments" ? mergeRuns(items) : lines;
  const mergedFont = fontFor(merged.length, CAPACITY.full);
  if (mergedFont) return { paper: "full", pages: [merged], font: mergedFont };

  // Over a second page (and more, for a very long plan), at the smallest size.
  const pages: SlipLine[][] = [merged.slice(0, CAPACITY.full[8])];
  for (let at = CAPACITY.full[8]; at < merged.length; at += CAPACITY.next[8]) {
    pages.push(merged.slice(at, at + CAPACITY.next[8]));
  }
  return { paper: "full", pages, font: 8 };
}

/** What the phone needs before printing: line counts and whether half A4 holds them. */
export function slipFitSummary(items: readonly SlipFeeItem[], today: string) {
  const admission = slipLines(items, "admission", today).length;
  const instalments = slipLines(items, "instalments", today).length;
  return {
    lines: { admission, instalments },
    fitsHalf: {
      admission: items.length === 0 || fitSlip(items, "admission", "two", today).paper === "half",
      instalments: items.length === 0 || fitSlip(items, "instalments", "two", today).paper === "half",
    },
  };
}
