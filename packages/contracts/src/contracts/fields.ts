import { z } from "zod";

/**
 * FIELDS — input rules shared by the domain contracts.
 */

/** Whether `YYYY-MM-DD` names a day that exists (30 February doesn't). */
export function isRealDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Drizzle's `date()` yields `YYYY-MM-DD` as a string. Accepted as a string, not
 * a Date: a school's date has no time or timezone, and round-tripping it
 * through `Date` is how 1 April becomes 31 March for a client west of UTC. A
 * day that doesn't exist is refused here, not by Postgres as a 500.
 */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.")
  .refine(isRealDate, "That date does not exist.");

/** Text that must say something: spaces around it are dropped, spaces alone are blank. */
export const requiredText = (max: number, min = 1) => z.string().trim().min(min).max(max);

/** Aadhaar: 12 digits, typed with or without spaces. Blank means not recorded. */
export const aadhaarField = z
  .string()
  .transform((v) => v.replace(/\s/g, "") || null)
  .refine((v) => v === null || /^\d{12}$/.test(v), "Aadhaar numbers are 12 digits.")
  .nullish();
