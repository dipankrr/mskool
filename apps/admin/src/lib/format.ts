/** Display only. Amounts arrive as decimal strings and are never added up here. */

const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 60 * 60 * 1000;

export const count = (n: number) => n.toLocaleString("en-IN");
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

export function rupees(amount: string): string {
  const [whole = "0", paise = ""] = amount.replace("-", "").split(".");
  const tail = /[1-9]/.test(paise) ? `.${paise.padEnd(2, "0")}` : "";
  return `${amount.startsWith("-") ? "-" : ""}₹${BigInt(whole).toLocaleString("en-IN")}${tail}`;
}

/** ₹4.2L: for a chart label, where the full amount is in the tooltip. */
export const rupeesShort = (amount: string) => `₹${Number(amount).toLocaleString("en-IN", { notation: "compact", maximumFractionDigits: 1 })}`;

const indiaDay = (d: Date) => Math.floor((d.getTime() + IST_MS) / DAY_MS);

/** Whole days from then to now, by the calendar in India. */
/** `at` is a day (2027-01-02) or a moment (2027-01-02T06:00:00.000Z). */
export const daysSince = (at: string, now = new Date()) => indiaDay(now) - indiaDay(new Date(at.length === 10 ? `${at}T00:00:00+05:30` : at));

export function ago(at: string, now = new Date()): string {
  const days = daysSince(at, now);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 60) return `${days} days ago`;
  return days < 365 ? `${Math.floor(days / 30)} months ago` : `over ${plural(Math.floor(days / 365), "year")} ago`;
}

export const dayMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
export const monthShort = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
export const clock = (at: number) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function bytes(n: number): string {
  return n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`;
}

/** Ten digits with India's code, for tel: and wa.me. Null when it isn't a mobile or landline we can dial. */
export function dialable(phone: string | null): string | null {
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);
  return digits.length === 10 ? `91${digits}` : null;
}
