/**
 * FEES ALREADY PAID (ADR-113): the rules both ends share. Plain TypeScript with
 * no imports: the web sheet works out every figure with this, and the server
 * works them out again the same way before it saves anything.
 *
 * A class's sheet has one row per student. What a row holds is RECEIPTS, because
 * that is what the school has on paper: one date, one way of paying, one number,
 * and the fees it paid. All money is in whole paise.
 *
 * Nothing here is real money until Start billing.
 */

/** The key a receipt uses for last year's due. Every other key is `head:period`. */
export const OLD_DUE_KEY = "old";

export type OldFeeMode = "cash" | "upi" | "card" | "neft_rtgs" | "cheque";
export const OLD_FEE_MODES: readonly OldFeeMode[] = ["cash", "upi", "card", "neft_rtgs", "cheque"];

export type OldFeeReceipt = {
  id: string;
  /** Null: the school doesn't know the day. */
  date: string | null;
  mode: OldFeeMode;
  /** The number on the paper receipt. */
  number?: string;
  chequeNo?: string;
  bank?: string;
  /** A cheque the bank hasn't cleared yet. */
  waiting?: boolean;
  /** What it paid, by due, in paise. */
  items: Record<string, number>;
  /** Money that was for something else: a paper late fee, a diary. */
  other?: { what: string; amount: number };
};

/** Why a student pays no plan fees. */
export type OldFeeFree = "rte" | "staff" | "other";

export type OldFeeRow = {
  receipts: OldFeeReceipt[];
  /** A part-paid fee whose rest is let off: this once, or the same every month from here. */
  off: Record<string, "once" | "monthly">;
  /** What the fee cost when it was marked, so a price changed since is noticed. */
  prices: Record<string, number>;
  /** Still unpaid from before this session. */
  oldDue: number;
  /** The answer to "new student?", when the records don't say. */
  isNew: boolean | null;
  free: OldFeeFree | null;
  /** Somebody looked, and they have paid nothing. */
  nothingPaid: boolean;
  /** Warnings somebody read and said are right. */
  ok: string[];
};

export const emptyOldFeeRow = (): OldFeeRow => ({
  receipts: [],
  off: {},
  prices: {},
  oldDue: 0,
  isNew: null,
  free: null,
  nothingPaid: false,
  ok: [],
});

/** One fee of one student, as the server sends it. */
export type OldFeeDue = {
  key: string;
  headId: string;
  head: string;
  /** What it says on a bill: "Tuition fee, 2027-01". */
  label: string;
  /** `YYYY-MM` for a monthly fee, else null. */
  month: string | null;
  dueDate: string;
  /** What is asked for, after concessions already given. */
  net: number;
  /** Paid in mskool already; can't be entered again. */
  paid: number;
  /** Waived or cancelled in mskool: nothing to enter. */
  closed: boolean;
  /** Bus and other services: concessions never cover them. */
  service: boolean;
  /** Falls due after this month, so it is only there to be paid ahead. */
  ahead: boolean;
  /** Only owed when the student is new, or only when they aren't. */
  only: "new" | "old" | null;
};

export type OldFeeStudent = {
  /** The records can't tell whether they are new this session. */
  newUnknown: boolean;
  /** What the records say, when they do. */
  isNew: boolean;
  billed: boolean;
  dues: OldFeeDue[];
  /** Last year's due already entered in mskool, still unpaid. Null when none was. */
  oldDueInApp: number | null;
};

export type OldFeeCell = {
  due: OldFeeDue;
  /** In this sheet. */
  marked: number;
  /** Let off in this sheet. */
  off: number;
  left: number;
  state: "unpaid" | "part" | "paid" | "in_app" | "closed";
};

/** Whether they are new this session; null when nobody has said. */
export function oldFeeIsNew(student: Pick<OldFeeStudent, "isNew" | "newUnknown" | "billed">, row: OldFeeRow): boolean | null {
  if (student.billed) return student.isNew;
  return row.isNew ?? (student.newUnknown ? null : student.isNew);
}

/** The fees this student is asked for. Until "new?" is answered, new-only fees stay out. */
export function oldFeeDues(student: OldFeeStudent, row: OldFeeRow): OldFeeDue[] {
  const isNew = oldFeeIsNew(student, row) ?? false;
  return student.dues.filter((d) => d.only === null || (d.only === "new") === isNew);
}

export const markedOn = (row: OldFeeRow, key: string): number =>
  row.receipts.reduce((sum, r) => sum + (r.items[key] ?? 0), 0);

export const receiptTotal = (r: OldFeeReceipt): number =>
  Object.values(r.items).reduce((sum, n) => sum + n, 0) + (r.other?.amount ?? 0);

/**
 * What is let off each month by "every month from here": the rest of the month it
 * was said on, taken off every later month of the same fee that isn't paid yet.
 */
export function monthlyOff(dues: OldFeeDue[], row: OldFeeRow): Map<string, number> {
  const out = new Map<string, number>();
  for (const anchor of dues) {
    if (row.off[anchor.key] !== "monthly" || !anchor.month || anchor.closed || anchor.service) continue;
    const marked = markedOn(row, anchor.key);
    const each = anchor.net - anchor.paid - marked;
    if (marked <= 0 || each <= 0) continue;
    for (const d of dues) {
      if (d.headId !== anchor.headId || !d.month || d.month < anchor.month || d.closed || d.paid > 0) continue;
      // That month says for itself what is let off; both together would count twice.
      if (row.off[d.key] === "once" && markedOn(row, d.key) > 0) {
        out.delete(d.key);
        continue;
      }
      // A later month paid in full stays in full: only what is unpaid can be let off.
      const off = Math.min(each, d.net - markedOn(row, d.key));
      if (off > 0) out.set(d.key, off);
      else out.delete(d.key);
    }
  }
  return out;
}

export function oldFeeCells(student: OldFeeStudent, row: OldFeeRow): OldFeeCell[] {
  const dues = oldFeeDues(student, row);
  const monthly = monthlyOff(dues, row);
  return dues.map((due) => {
    const marked = markedOn(row, due.key);
    const room = Math.max(0, due.net - due.paid);
    if (due.closed) return { due, marked, off: 0, left: 0, state: "closed" };
    let off = 0;
    // A concession can't touch a fee with money already on it in mskool.
    if (row.free && !due.service && due.paid === 0) off = Math.max(0, room - marked);
    else if (monthly.has(due.key)) off = Math.min(monthly.get(due.key)!, Math.max(0, room - marked));
    else if (row.off[due.key] === "once" && marked > 0) off = Math.max(0, room - marked);
    const left = Math.max(0, room - marked - off);
    const state = marked === 0 && off === 0 && due.paid > 0 && left === 0 ? "in_app" : left === 0 ? "paid" : marked + due.paid > 0 ? "part" : "unpaid";
    return { due, marked, off, left, state };
  });
}

export type OldFeeTotals = {
  /** Received on paper, everything in this sheet. */
  received: number;
  /** Of that, cheques the bank hasn't cleared. */
  waiting: number;
  off: number;
  /** Due today: this month and before, and last year's. */
  due: number;
  /** Last year's part of `due`. */
  oldDue: number;
};

export function oldFeeTotals(student: OldFeeStudent, row: OldFeeRow): OldFeeTotals {
  const cells = oldFeeCells(student, row);
  const oldDue = student.oldDueInApp === null ? row.oldDue : Math.max(0, student.oldDueInApp - markedOn(row, OLD_DUE_KEY));
  return {
    received: row.receipts.reduce((sum, r) => sum + receiptTotal(r), 0),
    waiting: row.receipts.reduce((sum, r) => sum + (r.mode === "cheque" && r.waiting ? receiptTotal(r) : 0), 0),
    // A month ahead nobody has paid isn't billed yet, so its let-off isn't money yet.
    off: cells.reduce((sum, c) => sum + (c.due.ahead && c.marked === 0 ? 0 : c.off), 0),
    due: oldDue + cells.reduce((sum, c) => sum + (c.due.ahead ? 0 : c.left), 0),
    oldDue,
  };
}

/** Whether anything has been entered for this student that Start would save. */
export const hasOldFees = (row: OldFeeRow): boolean =>
  row.receipts.some((r) => receiptTotal(r) > 0) || row.oldDue > 0 || row.free !== null;

/** Nobody has said anything about this student yet: not the same as "paid nothing". */
export const isUntouched = (row: OldFeeRow): boolean => !hasOldFees(row) && !row.nothingPaid;

export type OldFeeIssueCode =
  | "new_unknown"
  | "over"
  | "gone"
  | "date_future"
  | "date_early"
  | "cheque_details"
  | "free_paid"
  | "other_name"
  | "price_changed"
  | "gap";

export type OldFeeIssue = {
  code: OldFeeIssueCode;
  /** Must be put right before this student can be saved. */
  blocks: boolean;
  /** For `ok`, when somebody says it is right. */
  id: string;
  key?: string;
  receiptId?: string;
  /** The rest is for the sentence. */
  label?: string;
  other?: string;
  otherKey?: string;
  amount?: number;
  was?: number;
};

export type OldFeeDates = { today: string; earliest: string };

/**
 * What is wrong or odd in one row. Blocking ones stop only this student. The rest
 * are questions, and go away when the answer is "that's right".
 */
export function oldFeeIssues(student: OldFeeStudent, row: OldFeeRow, dates: OldFeeDates): OldFeeIssue[] {
  const out: OldFeeIssue[] = [];
  const cells = oldFeeCells(student, row);
  const cellOf = new Map(cells.map((c) => [c.due.key, c]));

  if (oldFeeIsNew(student, row) === null && student.dues.some((d) => d.only !== null)) {
    out.push({ code: "new_unknown", blocks: true, id: "new" });
  }

  for (const r of row.receipts) {
    if (receiptTotal(r) <= 0) continue;
    if (r.date && r.date > dates.today) out.push({ code: "date_future", blocks: true, id: `date:${r.id}`, receiptId: r.id });
    if (r.date && r.date < dates.earliest) out.push({ code: "date_early", blocks: true, id: `date:${r.id}`, receiptId: r.id });
    if (r.mode === "cheque" && r.waiting && !(r.chequeNo?.trim() && r.bank?.trim())) {
      out.push({ code: "cheque_details", blocks: true, id: `cheque:${r.id}`, receiptId: r.id });
    }
    if ((r.other?.amount ?? 0) > 0 && !r.other?.what.trim()) {
      out.push({ code: "other_name", blocks: true, id: `other:${r.id}`, receiptId: r.id, amount: r.other?.amount });
    }
  }

  const keys = new Set(row.receipts.flatMap((r) => Object.keys(r.items).filter((k) => (r.items[k] ?? 0) > 0)));
  for (const key of keys) {
    if (key === OLD_DUE_KEY) {
      if (student.oldDueInApp !== null && markedOn(row, key) > student.oldDueInApp) {
        out.push({ code: "over", blocks: true, id: "over:old", key, amount: markedOn(row, key), was: student.oldDueInApp });
      }
      continue;
    }
    const cell = cellOf.get(key);
    if (!cell || cell.due.closed) {
      const due = student.dues.find((d) => d.key === key);
      out.push({ code: "gone", blocks: true, id: `gone:${key}`, key, label: due?.label, amount: markedOn(row, key) });
      continue;
    }
    const room = cell.due.net - cell.due.paid;
    if (cell.marked > room) {
      out.push({ code: "over", blocks: true, id: `over:${key}`, key, label: cell.due.label, amount: cell.marked, was: room });
    }
    if (row.free && !cell.due.service) {
      out.push({ code: "free_paid", blocks: true, id: `free:${key}`, key, label: cell.due.label, amount: cell.marked });
    }
    const was = row.prices[key];
    if (was !== undefined && was !== cell.due.net) {
      out.push({ code: "price_changed", blocks: false, id: `price:${key}:${cell.due.net}`, key, label: cell.due.label, amount: cell.due.net, was });
    }
  }

  // A later month paid while an earlier one isn't: usually typed under the wrong month.
  const heads = new Set(cells.filter((c) => c.due.month).map((c) => c.due.headId));
  for (const headId of heads) {
    const months = cells.filter((c) => c.due.headId === headId && c.due.month && !c.due.closed).sort((a, b) => (a.due.month! < b.due.month! ? -1 : 1));
    const later = months.reduce((at, c, i) => (c.marked > 0 ? i : at), -1);
    const missed = months.slice(0, Math.max(0, later)).find((c) => c.left > 0 && c.marked === 0);
    if (missed) {
      const paid = months.slice(months.indexOf(missed)).find((c) => c.marked > 0)!;
      out.push({ code: "gap", blocks: false, id: `gap:${missed.due.key}`, key: paid.due.key, label: paid.due.label, other: missed.due.label, otherKey: missed.due.key });
    }
  }
  return out.filter((i) => i.blocks || !row.ok.includes(i.id));
}

/** The same paper number on two students: one receipt for a family, or a slip. */
export function sharedNumbers(rows: { studentId: string; row: OldFeeRow }[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { studentId, row } of rows) {
    for (const r of row.receipts) {
      const number = r.number?.trim().toLowerCase();
      if (!number || receiptTotal(r) <= 0) continue;
      const have = out.get(number) ?? [];
      if (!have.includes(studentId)) out.set(number, [...have, studentId]);
    }
  }
  return new Map([...out].filter(([, ids]) => ids.length > 1));
}

// ---------------------------------------------------------------------------
// Editing a row. Each returns a new row, so undo is keeping the old one.
// ---------------------------------------------------------------------------

export type OldFeeStamp = { date: string | null; mode: OldFeeMode };

const tidy = (row: OldFeeRow): OldFeeRow => ({
  ...row,
  receipts: row.receipts.filter((r) => receiptTotal(r) > 0 || r.number?.trim()),
});

/** Takes every mark off one fee. */
export function unmark(row: OldFeeRow, key: string): OldFeeRow {
  const { [key]: _off, ...off } = row.off;
  const { [key]: _price, ...prices } = row.prices;
  return tidy({
    ...row,
    off,
    prices,
    receipts: row.receipts.map((r) => {
      const { [key]: _gone, ...items } = r.items;
      return { ...r, items };
    }),
  });
}

/**
 * Ticks a fee as paid in full, on the receipt of that day if there is one: three
 * ticks for one day are one receipt, as they were on paper.
 */
export function markPaid(student: OldFeeStudent, row: OldFeeRow, key: string, stamp: OldFeeStamp, newId: string): OldFeeRow {
  const cell = oldFeeCells(student, row).find((c) => c.due.key === key);
  if (!cell || cell.due.closed || cell.left <= 0) return row;
  const same = row.receipts.findIndex((r) => r.date === stamp.date && r.mode === stamp.mode && stamp.mode !== "cheque");
  const receipts = same >= 0 ? [...row.receipts] : [...row.receipts, { id: newId, date: stamp.date, mode: stamp.mode, items: {} }];
  const at = same >= 0 ? same : receipts.length - 1;
  const r = receipts[at]!;
  receipts[at] = { ...r, items: { ...r.items, [key]: (r.items[key] ?? 0) + cell.left } };
  return { ...row, receipts, nothingPaid: false, prices: { ...row.prices, [key]: cell.due.net } };
}

/** Sets what a fee got on the day of the stamp, in place of whatever was marked on it. */
export function setAmount(student: OldFeeStudent, row: OldFeeRow, key: string, amount: number, stamp: OldFeeStamp, newId: string): OldFeeRow {
  const due = student.dues.find((d) => d.key === key);
  const on = row.receipts.filter((r) => (r.items[key] ?? 0) > 0);
  // Marked on one receipt: the amount changes there, its day and number stay.
  if (on.length === 1 && amount > 0) {
    return { ...row, receipts: row.receipts.map((r) => (r === on[0] ? { ...r, items: { ...r.items, [key]: amount } } : r)) };
  }
  const clear = unmark(row, key);
  if (amount <= 0) return clear;
  const same = clear.receipts.findIndex((r) => r.date === stamp.date && r.mode === stamp.mode && stamp.mode !== "cheque");
  const receipts = same >= 0 ? [...clear.receipts] : [...clear.receipts, { id: newId, date: stamp.date, mode: stamp.mode, items: {} }];
  const at = same >= 0 ? same : receipts.length - 1;
  receipts[at] = { ...receipts[at]!, items: { ...receipts[at]!.items, [key]: amount } };
  return { ...clear, receipts, nothingPaid: false, prices: due ? { ...clear.prices, [key]: due.net } : clear.prices };
}

/** Moves a fee's marks to another fee, for a month typed under the wrong one. */
export function moveMark(student: OldFeeStudent, row: OldFeeRow, from: string, to: string): OldFeeRow {
  const target = student.dues.find((d) => d.key === to);
  const { [from]: _off, ...off } = row.off;
  const { [from]: _price, ...prices } = row.prices;
  return {
    ...row,
    off,
    prices: target ? { ...prices, [to]: target.net } : prices,
    receipts: row.receipts.map((r) => {
      const { [from]: moved, ...items } = r.items;
      return moved === undefined ? r : { ...r, items: { ...items, [to]: (items[to] ?? 0) + moved } };
    }),
  };
}

/**
 * The whole of a receipt put on this student's fees, oldest first: "₹2,500 on
 * receipt 112" is often all the book says. What doesn't fit comes back as `over`.
 */
export function spread(student: OldFeeStudent, row: OldFeeRow, amount: number): { items: Record<string, number>; over: number } {
  const items: Record<string, number> = {};
  let rest = amount;
  const cells = oldFeeCells(student, row)
    .filter((c) => c.left > 0 && !c.due.closed)
    .sort((a, b) => a.due.dueDate.localeCompare(b.due.dueDate));
  for (const c of cells) {
    if (rest <= 0) break;
    const put = Math.min(rest, c.left);
    items[c.due.key] = put;
    rest -= put;
  }
  return { items, over: rest };
}

// ---------------------------------------------------------------------------
// Reading typed and pasted text
// ---------------------------------------------------------------------------

/** "2,500", "₹2500", "2500.50" → paise. Null when it isn't an amount. */
export function readRupees(text: string): number | null {
  const t = text.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "").replace(/\/-$/, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Day first, the Indian way: 28/12/26, 28-12-2026, 28 Dec 2026, 2026-12-28. */
export function readDay(text: string): string | null {
  const t = text.trim().toLowerCase();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const num = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/.exec(t);
  const word = /^(\d{1,2})(?:st|nd|rd|th)?[/.\- ]*([a-z]{3,9})[/.,\- ]*(\d{2}|\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (num) [d, m, y] = [Number(num[1]), Number(num[2]), Number(num[3])];
  else if (word) [d, m, y] = [Number(word[1]), MONTHS.indexOf(word[2]!.slice(0, 3)) + 1, Number(word[3])];
  else return null;
  if (y < 100) y += 2000;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}

export type PasteColumn = "name" | "admission" | "roll" | "date" | "number" | "mode" | "old" | "skip" | { dueKey: string };
export type PasteStudent = { studentId: string; name: string; admissionNumber: string; rollNumber: string | null };
export type PasteDueColumn = { key: string; head: string; month: string | null };
export type PastedRow = {
  line: number;
  name: string;
  admissionNumber: string;
  studentId: string | null;
  why: "matched" | "no_match" | "many";
  maybe: string[];
  /** A cell that couldn't be read, or isn't believable. */
  bad: { column: string; text: string; code: "amount" | "date" | "ten_times" }[];
  date: string | null;
  number: string | null;
  mode: OldFeeMode | null;
  oldDue: number | null;
  items: Record<string, number>;
};

const plain = (s: string) => s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

function readMode(text: string): OldFeeMode | null {
  const t = plain(text);
  if (!t) return null;
  if (/upi|gpay|google pay|phonepe|paytm|bhim/.test(t)) return "upi";
  if (/cheque|check|dd/.test(t)) return "cheque";
  if (/bank|neft|rtgs|imps|transfer/.test(t)) return "neft_rtgs";
  if (/card/.test(t)) return "card";
  return /cash/.test(t) ? "cash" : null;
}

/** Which column each heading is. A month alone means the main monthly fee. */
export function readHeadings(cells: string[], dues: PasteDueColumn[]): PasteColumn[] {
  const taken = new Set<string>();
  const monthly = dues.filter((d) => d.month);
  const main = monthly.find((d) => /tuition|monthly|school fee/i.test(d.head))?.head ?? monthly[0]?.head;
  return cells.map((cell): PasteColumn => {
    const t = plain(cell);
    if (!t) return "skip";
    const month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`).test(t));
    const words = t.split(" ").filter((w) => !["fee", "fees", "paid", "amount"].includes(w) && !MONTHS.includes(w.slice(0, 3)) && !/^\d+$/.test(w));
    const named = dues
      .filter((d) => !taken.has(d.key) && (month < 0 ? !d.month : d.month?.slice(5) === String(month + 1).padStart(2, "0")))
      .find((d) => (words.length === 0 ? d.head === main : words.every((w) => plain(d.head).split(" ").some((h) => h.startsWith(w) || w.startsWith(h)))));
    if (/\b(old|previous|last year|prev)\b/.test(t) && /due|balance|old/.test(t)) return "old";
    if (/\barrears?\b|\bopening (due|balance)\b|\bbrought forward\b|\b(due|balance|bal)\W*b\W?f\b/.test(t)) return "old";
    if (/\b(receipt|rcpt|bill)\b/.test(t)) return "number";
    if (/\b(date|paid on|day)\b/.test(t)) return "date";
    if (/\b(mode|how)\b/.test(t)) return "mode";
    if (named) {
      taken.add(named.key);
      return { dueKey: named.key };
    }
    if (/adm|\bid\b|reg/.test(t)) return "admission";
    if (/roll/.test(t)) return "roll";
    if (/name|student/.test(t)) return "name";
    return "skip";
  });
}

/** A block copied from a spreadsheet, matched to the class. Nothing is changed by reading it. */
export function readPaste(
  text: string,
  students: PasteStudent[],
  dues: PasteDueColumn[],
  priceOf: (studentId: string, key: string) => number | null,
  /** What somebody said the columns are, in place of the guess. */
  given?: PasteColumn[],
): { columns: PasteColumn[]; headings: string[]; rows: PastedRow[] } | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.split("\t").map((c) => c.trim())).filter((l) => l.some(Boolean));
  const headings = lines[0];
  if (!headings || lines.length < 2) return null;
  const columns = given ?? readHeadings(headings, dues);
  if (!given && !columns.some((c) => c === "name" || c === "admission" || c === "roll")) return null;

  const rows = lines.slice(1).map((cells, i): PastedRow => {
    const row: PastedRow = { line: i + 2, name: "", admissionNumber: "", studentId: null, why: "no_match", maybe: [], bad: [], date: null, number: null, mode: null, oldDue: null, items: {} };
    let roll = "";
    columns.forEach((c, at) => {
      const cell = cells[at] ?? "";
      if (!cell) return;
      const bad = (code: PastedRow["bad"][number]["code"]) => row.bad.push({ column: headings[at] ?? "", text: cell, code });
      if (c === "name") row.name = cell;
      else if (c === "admission") row.admissionNumber = cell;
      else if (c === "roll") roll = cell;
      else if (c === "number") row.number = cell;
      else if (c === "mode") row.mode = readMode(cell);
      else if (c === "date") {
        row.date = readDay(cell);
        if (!row.date) bad("date");
      } else if (c === "old" || typeof c === "object") {
        if (/^(-|–|no|nil|na|n\/a|unpaid|due)$/i.test(cell)) return;
        const amount = readRupees(cell);
        if (amount === null) bad("amount");
        else if (c === "old") row.oldDue = amount;
        else if (amount > 0) row.items[c.dueKey] = amount;
      }
    });
    const byAdmission = row.admissionNumber ? students.filter((s) => plain(s.admissionNumber) === plain(row.admissionNumber)) : [];
    const name = plain(row.name);
    let found = byAdmission;
    if (found.length !== 1 && name) found = students.filter((s) => plain(s.name) === name);
    if (found.length !== 1 && roll) {
      const byRoll = students.filter((s) => s.rollNumber && plain(s.rollNumber) === plain(roll));
      const both = byRoll.filter((s) => !name || plain(s.name).split(" ")[0] === name.split(" ")[0]);
      if (both.length === 1) found = both;
    }
    if (found.length === 1) [row.studentId, row.why] = [found[0]!.studentId, "matched"];
    else {
      const first = name.split(" ")[0];
      const near = found.length > 1 ? found : first ? students.filter((s) => plain(s.name).split(" ").some((w) => w === first)) : [];
      row.maybe = near.map((s) => s.studentId);
      row.why = near.length > 1 ? "many" : "no_match";
    }
    return row;
  });
  for (const row of rows) {
    if (!row.studentId) continue;
    for (const [key, amount] of Object.entries(row.items)) {
      const price = priceOf(row.studentId, key);
      if (price && amount === price * 10) {
        row.bad.push({ column: headings[columns.findIndex((c) => typeof c === "object" && c.dueKey === key)] ?? "", text: String(amount / 100), code: "ten_times" });
      }
    }
  }
  return { columns, headings, rows };
}
