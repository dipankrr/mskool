import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "./env";
import * as schema from "./schema";

/**
 * `prepare: false` is REQUIRED against a transaction-mode pooler (Neon's
 * `-pooler` endpoint, Supabase's :6543, plain PgBouncer).
 *
 * postgres.js uses named prepared statements by default. Transaction pooling
 * hands each transaction whichever backend connection is free, so the prepare
 * and the execute can land on different backends — you get
 * `prepared statement "s1" already exists` or `does not exist`, intermittently
 * and only under concurrency. It looks like a flaky network, not a config bug,
 * which is why it is worth a comment this long.
 *
 * Neon's pooler does take them now, but it also remembers them: after a
 * migration changes a column's type, the old statement keeps failing with
 * "cached plan must not change result type", even once the API restarts.
 *
 * Without them, postgres.js spends TWO round trips on every query that has
 * values: one to ask their types, one to run it. `one_trip` is our patch
 * (patches/postgres@3.4.9.patch, ADR-122): it sends both at once, and lets the
 * queries of one transaction started with Promise.all go out together.
 */
const queryClient = postgres(env.DATABASE_URL, {
  prepare: false,
  one_trip: env.DB_ONE_TRIP === "true",
  max: env.DB_POOL_MAX ?? 20,
});

// `casing` must match drizzle.config.ts, or generated SQL and runtime
// queries will disagree about column names.
export const db = drizzle(queryClient, { schema, casing: "snake_case" });

export type Database = typeof db;
