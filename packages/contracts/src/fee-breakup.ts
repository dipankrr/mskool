/**
 * Typing a fee's breakup (ADR-133), the same on the web and the phone. The
 * parts make the fee's amount: nobody types a total beside them, so the two
 * can't disagree. Money is counted in paise, never as a float.
 */
export type BreakupRow = { name: string; amount: string };

const paiseOf = (text: string): bigint | null => {
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return m ? BigInt(m[1]!) * 100n + BigInt((m[2] ?? "").padEnd(2, "0")) : null;
};

const isBlank = (row: BreakupRow) => row.name.trim() === "" && row.amount.trim() === "";

/** Rows to show: what is there, then always an empty one to type in, up to the most a fee can have. */
export const MAX_PARTS = 30;
export function withBlank(rows: BreakupRow[]): BreakupRow[] {
  const last = rows.at(-1);
  return rows.length < MAX_PARTS && (!last || !isBlank(last)) ? [...rows, { name: "", amount: "" }] : rows;
}

export type TypedBreakup = {
  /** What to save; empty rows are left out. */
  parts: BreakupRow[];
  /** The fee's amount, as the server takes it. */
  total: string;
  /** What is wrong, worst first; null when it can be saved. */
  problem: "empty" | "name" | "amount" | "twice" | null;
};

export function readBreakup(rows: readonly BreakupRow[]): TypedBreakup {
  const typed = rows.filter((row) => !isBlank(row)).map((row) => ({ name: row.name.trim(), amount: row.amount.trim() }));
  const sum = typed.reduce((n, row) => n + (paiseOf(row.amount) ?? 0n), 0n);
  const names = typed.map((row) => row.name.toLowerCase());
  const problem =
    typed.length === 0
      ? "empty"
      : names.includes("")
        ? "name"
        : typed.some((row) => !paiseOf(row.amount))
          ? "amount"
          : new Set(names).size < names.length
            ? "twice"
            : null;
  return { parts: typed, total: `${sum / 100n}.${(sum % 100n).toString().padStart(2, "0")}`, problem };
}
