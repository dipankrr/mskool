import express, { type Request } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { toNodeHandler } from "better-auth/node";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createOpenApiExpressMiddleware } from "trpc-to-openapi";
import { apiReference } from "@scalar/express-api-reference";
import { auth } from "@repo/auth";
import { appRouter } from "@repo/trpc";
import { createContext } from "@repo/trpc";
import { feesAlertService } from "@repo/services";
import { openApiDocument } from "./openapi";
import { feesWebhookRouter } from "./fees-webhook";
import { mountPortalJoin } from "./portal-join";
import { mountStaffJoin } from "./staff-join";
import { homeworkWorkerHealth } from "./homework-worker";
import { feesWorkerHealth } from "./fees-worker";
import { feesCronHealth, feesCronRouter } from "./fees-cron";
import { notifyCronHealth, notifyCronRouter } from "./notify-cron";
import { storageWorkerHealth } from "./storage-worker";
import { env } from "./env";

type Server = import("express").Application;

const corsOrigins = env.CORS_ORIGIN.split(",").map((origin) => origin.trim());

/**
 * Every better-auth email/password signup route. `sign-up/email` is the only
 * one today, but the prefix covers any sibling a future better-auth version
 * adds, so an upgrade cannot quietly reopen registration.
 */
const SIGN_UP_PATH = /^\/api\/auth\/sign-up(\/|$)/;

/**
 * Credential stuffing and password spraying target sign-in specifically. The
 * window is generous for a human mistyping a password three times, hostile to
 * a script trying two hundred. better-auth has its own limiter, but it is
 * in-memory and NODE_ENV-dependent; this one is deterministic at the edge
 * regardless of how the process is deployed.
 */
const SIGN_IN_PATH = /^\/api\/auth\/sign-in(\/|$)/;

/**
 * Sign-in limits count FAILED attempts only, so a whole staff room signing in
 * on one school Wi-Fi (one public IP, and Indian carriers share IPs too) is
 * never blocked by its own successes.
 *
 * - Per account: 10 wrong tries in 15 minutes locks that one login, from
 *   anywhere. This is the brute-force guard.
 * - Per IP: 40 wrong tries in 15 minutes, a looser net for someone spraying
 *   many accounts from one address.
 */
const signInIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

/** The login the request names: a staff/family username, or an email. */
function signInAccount(req: Request): string | null {
  const body = req.body as { username?: unknown; email?: unknown } | undefined;
  const name = typeof body?.username === "string" ? body.username : body?.email;
  return typeof name === "string" && name.trim() ? name.trim().toLowerCase() : null;
}

const signInAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  // Requests that name no account are left to the per-IP limit.
  skip: (req) => signInAccount(req) === null,
  keyGenerator: (req) => `account:${signInAccount(req)}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many wrong passwords for this login. Try again in 15 minutes." },
});

/**
 * Parses a sign-in body early so the account limiter can read it. better-auth's
 * node adapter accepts an already-parsed body (it re-serialises it), so this is
 * safe for these JSON routes only; every other better-auth route still gets
 * its raw body.
 */
const signInBody = express.json({ limit: "16kb" });

/**
 * A ceiling on everything else: legitimate clients batch, poll, and retry,
 * but no browser session needs hundreds of requests a minute today.
 */
const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many requests." },
});


export function createServer(): Server {
  const app = express();

  /**
   * Behind one reverse-proxy hop (nginx / a cloud load balancer), Express
   * must trust X-Forwarded-For or every client shares the proxy's IP — which
   * would make the limiters below lock out ALL users because of one attacker.
   * Set to the number of trusted hops in the actual deployment topology; if a
   * second proxy is ever added, this must change with it.
   */
  app.set("trust proxy", 1);

  // Security headers. The API reference page needs inline scripts/styles and
  // bundled assets that the strict default CSP refuses, so a narrower policy
  // is layered on just for the documentation surface below; every other route
  // keeps the strict one.
  app.use(helmet());
  const docsHeaders = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://cdn.jsdelivr.net"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdn.jsdelivr.net"],
        imgSrc: ["'self'", "data:", "https://cdn.jsdelivr.net"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'", "blob:"],
      },
    },
  });
  app.use("/docs", docsHeaders);
  app.use("/openapi.json", docsHeaders);

  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin || corsOrigins.includes(requestOrigin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );

  // Rate limits sit above everything stateful, including better-auth: a
  // flooded endpoint must never reach session verification at all.
  // Gated by DISABLE_RATE_LIMIT for local test runs (smoke/integration/e2e
  // burst sign-ins and requests); production keeps the default "false".
  const rateLimitDisabled = env.DISABLE_RATE_LIMIT === "true";
  if (!rateLimitDisabled) {
    app.use(generalLimiter);
  }

  /**
   * Mounted as a PREDICATE, deliberately. Express 4 silently skips
   * `app.use(/regex/, middleware)` mounts — verified empirically while wiring
   * this up: the regex never matched, the limiter never ran, and nothing
   * warned. The same path test that works for the sign-up block below,
   * applied as an ordinary middleware that always executes.
   */
  if (!rateLimitDisabled) {
    app.use((req, res, next) => {
      if (SIGN_IN_PATH.test(req.originalUrl)) {
        signInIpLimiter(req, res, (ipError?: unknown) => {
          if (ipError) return next(ipError);
          signInBody(req, res, (parseError?: unknown) => {
            if (parseError) return next(parseError);
            signInAccountLimiter(req, res, next);
          });
        });
        return;
      }
      next();
    });
  }

  /**
   * Self-registration is closed (ADR-021).
   *
   * mskool is multi-tenant: an account is meaningful only once an org has
   * granted it a role. A stranger signing up gets a real row in `user` with no
   * role_assignments — invisible to authorization, but a real credential
   * against a system holding other schools' student data. Staff are provisioned
   * by their organization (ADR-007).
   *
   * This blocks at the HTTP edge rather than setting
   * `emailAndPassword.disableSignUp`, because that flag is checked *inside* the
   * route handler that `auth.api.signUpEmail()` also runs — it would disable
   * server-side provisioning too, forcing the seed (and the future staff-invite
   * flow) to hand-roll password hashing in breach of hard rule 9. The intent is
   * "no signup from the network", not "no signup ever", and this expresses
   * exactly that.
   *
   * MUST stay above the better-auth mount: Express matches in order, and
   * whichever handler is registered first wins.
   *
   * Written as a path test rather than `app.all("/api/auth/sign-up", ...)`
   * because Express 5 changed its path matching, and a pattern that silently
   * fails to match would leave the endpoint open while looking closed.
   * Comparing `req.path` cannot mis-parse.
   */
  app.use((req, res, next) => {
    if (SIGN_UP_PATH.test(req.path)) {
      // Deliberately indistinguishable from a route that does not exist. A 403
      // would confirm the endpoint is there and merely switched off.
      res.status(404).json({ error: "Not found" });
      return;
    }
    next();
  });


  // better-auth mounts its own routes (sign-in, session, etc.) at /api/auth/* —
  // it needs the RAW body, so it's mounted BEFORE express.json().
  //
  // `trust proxy` above has already resolved the real client from the hosting
  // proxy's X-Forwarded-For. Copy that into a header we own and better-auth
  // reads (advanced.ipAddress), overwriting any client-supplied value: its
  // limiter otherwise ignores a multi-hop XFF chain and puts every user in one
  // shared bucket. See packages/auth/src/index.ts.
  const authHandler = toNodeHandler(auth);
  app.all("/api/auth/*", (req, res) => {
    req.headers["x-client-ip"] = req.ip ?? req.socket.remoteAddress ?? "";
    return authHandler(req, res);
  });

  /**
   * The fee gateway webhook (ADR-009) also needs the RAW body — its HMAC
   * signature is computed over the bytes the provider sent, and
   * express.json()'s parse-restringify round trip would break the comparison.
   * Mounted with its own express.raw parser, before express.json(), so the
   * signature covers exactly what the provider signed.
   */
  app.use(feesWebhookRouter);

  // The outside scheduler's entry for monthly dues and the money check.
  app.use(feesCronRouter);
  // The minute tick: notifications and the homework sweeper.
  app.use(notifyCronRouter);


  // An explicit ceiling: JSON payloads beyond this are malformed by
  // definition today (no file uploads yet), and an unbounded body parser is
  // a memory-exhaustion vector.
  // One exception: Add many's filled Excel file rides in the body (ADR-084).
  app.use("/trpc/studentDraft.readFile", express.json({ limit: "6mb" }));
  app.use(express.json({ limit: "1mb" }));

  // Public family claim (ADR-037): phone + admission-no + DOB → sets (or
  // re-sets) the password. Mounted here, not in tRPC, because routers/ must
  // stay gated (check-builders). Own hourly limiter; uniform refusals.
  mountPortalJoin(app);
  // Public staff sign-in (ADR-068): account status + join with a code.
  mountStaffJoin(app);

  // The hourly fees job can't say that it stopped, so ordinary requests look.
  app.use("/trpc", (_req, _res, next) => {
    feesAlertService.noticeStoppedJob();
    next();
  });

  // Native tRPC endpoint — this is what apps/web's httpBatchLink talks
  // to (full type inference, batched calls, no REST/JSON-schema layer
  // in between).
  app.use("/trpc", (_req, res, next) => {
    // Queries travel as GET (httpBatchLink) and are per-session, cache-
    // invalidated data. Expo's fetch keeps a disk HTTP cache
    // (`cache/http-cache`) and without an explicit no-store a refetch after a
    // mutation replays the cached body — screens keep showing the old row.
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use("/trpc", createExpressMiddleware({ router: appRouter, createContext }));

  // REST-over-tRPC: every procedure with `.meta({ openapi: {...} })`
  // becomes a plain JSON REST endpoint here too, e.g. POST /api/exams.
  // Same routers, same validation — just a second transport for
  // anything that isn't a tRPC client (mobile apps, partner
  // integrations, curl).
  app.use("/api", createOpenApiExpressMiddleware({ router: appRouter, createContext }));

  // Interactive API docs (Scalar) reading the generated OpenAPI doc.
  app.get("/openapi.json", (_req, res) => res.json(openApiDocument));
  app.use(
    "/docs",
    apiReference({
      spec: { url: "/openapi.json" },
    }),
  );

  // Liveness + the sweeper's heartbeat (ADR-040): a worker that silently
  // stops is worse than no worker, so /health carries when it last swept.
  // The `ok` field is unchanged — existing consumers keep working.
  app.get("/health", (_req, res) =>
    res.json({
      ok: true,
      homeworkSweeper: {
        enabled: env.HOMEWORK_WORKER_DISABLED !== "true",
        startedAt: homeworkWorkerHealth.startedAt,
        lastSweepAt: homeworkWorkerHealth.lastSweepAt,
        lastSummary: homeworkWorkerHealth.lastSummary,
      },
      feesSweeper: {
        enabled: env.FEES_WORKER_DISABLED !== "true",
        startedAt: feesWorkerHealth.startedAt,
        lastSweepAt: feesWorkerHealth.lastSweepAt,
        lastSummary: feesWorkerHealth.lastSummary,
      },
      feesCron: {
        enabled: Boolean(env.CRON_SECRET),
        lastRunAt: feesCronHealth.lastRunAt,
        lastSweep: feesCronHealth.lastSweep,
        lastBreakCount: feesCronHealth.lastBreakCount,
      },
      tickCron: {
        enabled: Boolean(env.CRON_SECRET),
        lastRunAt: notifyCronHealth.lastRunAt,
        lastSummary: notifyCronHealth.lastSummary,
      },
      storageSweeper: {
        enabled: env.STORAGE_WORKER_DISABLED !== "true",
        startedAt: storageWorkerHealth.startedAt,
        lastSweepAt: storageWorkerHealth.lastSweepAt,
        lastSummary: storageWorkerHealth.lastSummary,
      },
    }),
  );

  return app;
}
