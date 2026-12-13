import { formatMoney, fromPaise, toPaise } from "@/lib/money";

export { hasMoney, longDate, shortDate, formatCount } from "@/features/students/desk-list/format";

/**
 * Display helpers for the Fees desk. Money stays a decimal string or BigInt
 * paise (lib/money); nothing here makes a float out of an amount.
 */

/** `₹9,100.00` → `₹9,100`; paise stay when there are any. */
export function rupees(amount: string | null | undefined): string {
  return formatMoney(amount).replace(/\.00$/, "");
}

/** BigInt paise → `₹9,100`, with a minus sign when below zero. */
export function rupeesOf(paise: bigint): string {
  return paise < 0n ? `−${rupees(fromPaise(-paise))}` : rupees(fromPaise(paise));
}

/** Decimal string → paise; anything absent or odd is 0. */
export function paise(amount: string | null | undefined): bigint {
  try {
    return amount ? toPaise(amount) : 0n;
  } catch {
    return 0n;
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** `2026-10` → `Oct`. */
export function monthShort(key: string): string {
  return MONTHS[Number(key.slice(5, 7)) - 1] ?? key;
}

/** `2026-10` → `October`. */
export function monthLong(key: string): string {
  return LONG[Number(key.slice(5, 7)) - 1] ?? key;
}

/** `2026-10` → `October 2026`. */
export function monthLongYear(key: string): string {
  return `${monthLong(key)} ${key.slice(0, 4)}`;
}

/**
 * Fee months a receipt paid for, as people say it: `Oct`, `Jul – Sep`,
 * `Apr, Jun`. Runs of next-door months join with a dash.
 */
export function monthSpan(keys: readonly string[]): string {
  const sorted = [...new Set(keys)].sort();
  if (sorted.length === 0) return "";
  const index = (k: string) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7));
  const runs: string[][] = [];
  for (const key of sorted) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (run && last && index(key) === index(last) + 1) run.push(key);
    else runs.push([key]);
  }
  return runs
    .map((run) => (run.length === 1 ? monthShort(run[0]!) : `${monthShort(run[0]!)} – ${monthShort(run.at(-1)!)}`))
    .join(", ");
}

export const MODE_LABEL: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  cheque: "Cheque",
  neft_rtgs: "Bank transfer",
  card: "Card",
  dd: "Demand draft",
  online_portal: "Online",
};

export function modeLabel(mode: string): string {
  return MODE_LABEL[mode] ?? mode.replace(/_/g, " ");
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/** Opens server-made HTML (receipt, statement, notice) in a new window and prints it. */
export function printHtml(html: string, onBlocked: () => void) {
  const win = window.open("", "_blank");
  if (!win) {
    onBlocked();
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  let printed = false;
  const go = () => {
    if (printed) return;
    printed = true;
    win.print();
  };
  win.addEventListener("load", go);
  setTimeout(go, 600);
}

/** CSV text, Excel-friendly (BOM, CRLF); a leading = + - @ can't run as a formula, while a plain minus figure stays a number. */
export function toCsv(header: readonly string[], lines: readonly (readonly string[])[]): string {
  const escape = (cell: string) => {
    const safe = /^[=+\-@]/.test(cell) && !/^-\d+(\.\d+)?$/.test(cell) ? `'${cell}` : cell;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `${String.fromCharCode(0xfeff)}${[header, ...lines].map((line) => line.map(escape).join(",")).join("\r\n")}\r\n`;
}

export { downloadText } from "@/features/students/desk-list/columns";
