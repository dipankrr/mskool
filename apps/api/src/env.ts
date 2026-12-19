import { createEnv } from "@repo/env";
import { z } from "zod";

export const env = createEnv({
  PORT: z.coerce.number().default(4000),
  // The API's public origin. Better Auth owns the name, and the OpenAPI
  // document reuses it so hosted docs never advertise localhost.
  BETTER_AUTH_URL: z.url(),
  CORS_ORIGIN: z.string().min(1),
  // REDIS_URL is consumed by @repo/authz directly via its own env.ts,
  // but listed here too so turbo's cache key is aware of it for this app.
  REDIS_URL: z.url(),
  /**
   * ADR-009: the fee webhook is authorized by an HMAC signature over the raw
   * body, not a session. It is optional until a gateway is connected; without
   * it the route returns 404. Once connected, it must be a strong value shared
   * with the provider and rotated in lockstep with that provider.
   */
  FEE_WEBHOOK_SECRET: z.string().min(16).optional(),
  /**
   * Fee rules R28/R29: the outside scheduler calls POST /api/cron/fees with
   * `Authorization: Bearer <this>` to create monthly dues and run the money
   * check. Unset, the route answers 404.
   */
  CRON_SECRET: z.string().min(24).optional(),
  /**
   * Testing escape hatch for the express-rate-limit middlewares in server.ts.
   * Default keeps production protected; set DISABLE_RATE_LIMIT=true in the
   * root .env (plus a restart) to turn both limiters off locally while
   * running smoke/integration/e2e suites that sign in and burst requests.
   */
  DISABLE_RATE_LIMIT: z.enum(["true", "false"]).default("false"),
  /**
   * ADR-040 — the homework sweeper (Missing after effective_close_at,
   * scheduled publishing). This is a kill switch: missing/false means RUN;
   * tests and hosts without reliable background processes explicitly set true.
   */
  HOMEWORK_WORKER_DISABLED: z.enum(["true", "false"]).default("false"),
  HOMEWORK_WORKER_TICK_SECONDS: z.coerce.number().int().min(5).max(3600).default(60),
  // Scheduled-publish transactions per tick — a burst after downtime drains
  // at this cap per tick instead of one unbounded loop.
  HOMEWORK_WORKER_PUBLISH_BATCH: z.coerce.number().int().min(1).max(500).default(50),
  /**
   * ADR-051 — the monthly fees sweep for `monthly_auto` schools. This is also
   * a kill switch: missing/false means RUN. Hourly is plenty when hosted on an
   * always-on process; hosts that suspend idle apps must schedule it elsewhere.
   */
  FEES_WORKER_DISABLED: z.enum(["true", "false"]).default("false"),
  FEES_WORKER_TICK_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
  /**
   * ADR-063 — the storage sweeper (abandoned uploads, unattached files, files
   * marked deleted, the weekly bucket check). A kill switch like the others:
   * missing/false means RUN. Cleanup is never urgent, so a suspended host only
   * delays it.
   */
  STORAGE_WORKER_DISABLED: z.enum(["true", "false"]).default("false"),
  STORAGE_WORKER_TICK_SECONDS: z.coerce.number().int().min(60).max(86400).default(600),
  // Files removed per step per tick; a backlog drains over a few ticks.
  STORAGE_WORKER_BATCH: z.coerce.number().int().min(1).max(1000).default(200),
});
