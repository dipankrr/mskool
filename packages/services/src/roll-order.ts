import { asc, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * ORDER BY a roll number the way a register reads it: 1, 2, 10, 11 — not the
 * text order 1, 10, 11, 2 the varchar column gives (owner walk, 2026-11-20,
 * the class results list). Purely numeric rolls sort as numbers first; rolls
 * with letters ("12A") or none follow, by text; a missing roll goes last.
 */
export function byRoll(column: AnyPgColumn): SQL[] {
  return [
    sql`CASE WHEN ${column} ~ '^[0-9]{1,9}$' THEN ${column}::int END ASC NULLS LAST`,
    asc(column),
  ];
}
