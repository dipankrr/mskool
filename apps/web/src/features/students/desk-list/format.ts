import { intlLocale, monthStyle } from "@/lib/i18n";
import { compareMoney, formatMoney } from "@/lib/money";
import { todayIso } from "@/lib/format";

/**
 * Display helpers for the desk list. Money goes through `lib/money` (exact
 * paise, Indian grouping); dates stay ISO strings until shown, and are shown
 * through Intl with the zone pinned to UTC so a calendar day never slips.
 */

const COUNT = new Intl.NumberFormat(intlLocale);
const DAY_MONTH = new Intl.DateTimeFormat(intlLocale, {
  day: "numeric",
  month: monthStyle,
  timeZone: "UTC",
});
const DAY_MONTH_YEAR = new Intl.DateTimeFormat(intlLocale, {
  day: "numeric",
  month: monthStyle,
  year: "numeric",
  timeZone: "UTC",
});
const MONTH_YEAR = new Intl.DateTimeFormat(intlLocale, {
  month: monthStyle,
  year: "numeric",
  timeZone: "UTC",
});

export function formatCount(value: number): string {
  return COUNT.format(value);
}

function isoToUtc(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

/** `2026-10-10` → `10 Oct`. */
export function shortDate(iso: string | null | undefined): string {
  const date = iso ? isoToUtc(iso) : null;
  return date ? DAY_MONTH.format(date) : "—";
}

/** `2026-10-10` → `10 Oct 2026`. */
export function longDate(iso: string | null | undefined): string {
  const date = iso ? isoToUtc(iso) : null;
  return date ? DAY_MONTH_YEAR.format(date) : "—";
}

/** `2026-10-10` → `Oct 2026`. */
export function monthYear(iso: string | null | undefined): string {
  const date = iso ? isoToUtc(iso) : null;
  return date ? MONTH_YEAR.format(date) : "—";
}

/** `₹9,100.00` → `₹9,100`; paise stay when there are any. */
export function rupees(amount: string | null | undefined): string {
  return formatMoney(amount).replace(/\.00$/, "");
}

export function hasMoney(amount: string | null | undefined): boolean {
  return typeof amount === "string" && compareMoney(amount, "0.00") > 0;
}

export function firstOfThisMonth(): string {
  return `${todayIso().slice(0, 8)}01`;
}

export function shiftIsoDays(iso: string, days: number): string {
  const date = isoToUtc(iso) ?? new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function fullName(row: {
  firstName: string;
  middleName: string | null;
  lastName: string;
}): string {
  return [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .slice(0, 2)
    .join("");
}

/** The mockup's seven avatar hues, chosen by the name so a child keeps hers. */
const HUES = [
  "bg-area-students-tint text-area-students",
  "bg-area-staff-tint text-area-staff",
  "bg-area-exams-tint text-area-exams",
  "bg-area-fees-tint text-area-fees",
  "bg-[#FBEAF7] text-[#9E3C8E]",
  "bg-primary-tint text-primary-strong",
  "bg-area-classes-tint text-area-classes",
] as const;

export function avatarHue(name: string): string {
  let sum = 0;
  for (const char of name) sum += char.charCodeAt(0);
  return HUES[sum % HUES.length] ?? HUES[0];
}

/** Bar colour by the mockup's thresholds: under 80 red, under 90 amber. */
export function attendanceTone(percent: number): string {
  if (percent < 80) return "bg-absent";
  if (percent < 90) return "bg-late";
  return "bg-present";
}

/** "Class 6" → "6" for the picker tiles; anything else stays as named. */
export function classTileLabel(name: string): string {
  return name.replace(/^class\s+/i, "");
}

/** `father` → `Father`, for stored enum-like words shown as labels. */
export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).replace(/_/g, " ");
}
