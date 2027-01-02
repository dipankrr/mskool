import { db } from "@repo/db";
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Two names a person reads as one: "Class 5", "class 5" and "Class  5 ". The
 * unique indexes only stop an exact repeat, so these are compared here, inside
 * the save and under a lock (`lockNames`).
 */
export const nameKey = (name: string): string => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Name saves of one kind in one place (a branch, a class, a session) go one at a time. */
export async function lockNames(tx: Tx, kind: "class" | "section" | "subject" | "session", placeId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${kind}-name`}), hashtext(${placeId}))`);
}

/** Refuses when a wanted name is held already, or is wanted twice. */
export function assertNamesFree(
  held: readonly { name: string }[],
  wanted: readonly string[],
  message: (name: string) => string,
) {
  const taken = new Map(held.map((h) => [nameKey(h.name), h.name]));
  for (const name of wanted) {
    const key = nameKey(name);
    const holder = taken.get(key);
    if (holder !== undefined) throw refuse("CONFLICT", message(holder));
    taken.set(key, name.trim());
  }
}

/**
 * A roll number as a register reads it: "07", "7" and " 7 " are one number.
 * Roll clashes are compared with these two, in SQL and in code.
 */
export const rollKey = (roll: string | null | undefined): string =>
  (roll ?? "").trim().toLowerCase().replace(/^0+(?=.)/, "");

export const rollKeySql = (column: SQLWrapper): SQL<string> =>
  sql<string>`regexp_replace(lower(trim(${column})), '^0+(?=.)', '')`;
