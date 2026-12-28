import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response } from "express";
import { academicService, feesAlertService, feesBillingService, feesIntegrityService, payrollService } from "@repo/services";
import { env } from "./env";

/**
 * THE FEES CRON ENTRY POINT — POST /api/cron/fees (fee rules R28, R29).
 *
 * Hostinger stops an idle Node process, so an in-process timer can't be
 * trusted to create each month's dues. An outside scheduler (cron-job.org or
 * the host's own cron) calls this route every hour instead, with
 * `Authorization: Bearer <CRON_SECRET>`. Without the secret configured the
 * route does not exist.
 *
 * One call does three jobs:
 *   1. the monthly sweep: every automatic school's dues up to this month
 *      (idempotent, so calling it hourly is fine);
 *   2. payroll's month: salaries whose day has come are added as due (ADR-088);
 *   3. the money check, once a day, for every school with fee data: do the books
 *      agree, and is each due one that should exist at the right price. What it
 *      finds is kept in `fee_alerts` and mailed (`FeesAlertService`).
 *
 * It answers 500 when anything failed or any rule is broken, so the
 * scheduler's "notify on failure" email is the alert. The body says what.
 *
 * Schedulers and the host both give up on a slow request, so the caller is
 * never kept longer than `ANSWER_WITHIN_MS`: it gets 202 and the work goes on.
 * A failure found after that is told to the next caller. If the process is
 * stopped halfway nothing is lost, since the next call fills what is missing.
 */
export const feesCronRouter: express.Router = express.Router();

const ANSWER_WITHIN_MS = 20_000;

export const feesCronHealth = {
  lastRunAt: null as Date | null,
  lastSweep: null as string | null,
  lastBreakCount: null as number | null,
};

function authorized(header: string | undefined): boolean {
  const secret = env.CRON_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7), "utf8");
  const b = Buffer.from(secret, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

type Outcome = { ok: boolean; body: Record<string, unknown> };

async function run(): Promise<Outcome> {
  try {
    // One job failing must not stop the ones after it: least of all the money
    // check, which would then be silent exactly when something is wrong.
    const stopped: string[] = [];
    const job = async <T>(name: string, work: () => Promise<T>, otherwise: T): Promise<T> => {
      try {
        return await work();
      } catch (error) {
        console.error(`[fees-cron] ${name} failed:`, error);
        stopped.push(name);
        return otherwise;
      }
    };
    // A running session whose first day has come becomes active first, so the
    // sweep and the checks see it as it is.
    const sessions = await job("starting sessions", () => academicService.activateStartedSessions(), { activated: 0 });
    const sweep = await job("monthly dues", () => feesBillingService.runMonthlySweep(), { schools: 0, inserted: 0, failed: 1, summary: "failed" });
    feesCronHealth.lastSweep = sweep.summary;
    const payroll = await job("salaries", () => payrollService.runDueSweep(), { added: 0, failed: 1, summary: "failed" });
    const check = await feesIntegrityService.checkAllDaily();
    if (check) feesCronHealth.lastBreakCount = check.breaks.length;
    feesCronHealth.lastRunAt = new Date();
    await feesAlertService.jobRan();
    // Every hour, so a mail that didn't go is tried again.
    const mail = await feesAlertService.tell().catch((error: unknown) => {
      console.error("[fees-cron] could not mail the alerts:", error);
      return { sent: 0, waiting: 1 };
    });
    const breaks = check?.breaks ?? [];
    // An alert nobody could be mailed fails one call a day, not every hour: a
    // scheduler switches off a job that keeps failing, and the dues with it.
    const ok = stopped.length === 0 && sweep.failed === 0 && payroll.failed === 0 && breaks.length === 0 && !(check && mail.waiting > 0);
    if (!ok) {
      console.error(`[fees-cron] ${sweep.summary}; ${breaks.length} fee rule break(s) across ${check?.schools ?? 0} school(s)`);
      for (const b of breaks.slice(0, 50)) {
        console.error(`[fees-cron] ${b.rule} school ${b.schoolId} student ${b.studentId}: ${b.message}`);
      }
    }
    return {
      ok,
      body: {
        ok,
        stopped,
        sweep: sweep.summary,
        payroll: payroll.summary,
        sessionsActivated: sessions.activated,
        moneyCheck: check ? "done" : "already done or running",
        schoolsChecked: check?.schools ?? 0,
        breakCount: breaks.length,
        alertsMailed: mail.sent,
        alertsNotMailed: mail.waiting,
        breaks: breaks.slice(0, 50),
      },
    };
  } catch (err) {
    console.error("[fees-cron] run failed:", err);
    return { ok: false, body: { ok: false, error: "The fees run failed. See the server log." } };
  }
}

let running: Promise<Outcome> | null = null;
/** A failure that finished after its caller had gone. */
let untold: Outcome | null = null;

feesCronRouter.post("/api/cron/fees", async (req: Request, res: Response) => {
  if (!env.CRON_SECRET) {
    res.status(404).end();
    return;
  }
  if (!authorized(req.header("authorization"))) {
    res.status(401).json({ error: "Not allowed." });
    return;
  }
  // A call that comes while one is still going waits for that one.
  running ??= run().finally(() => {
    running = null;
  });
  const mine = running;
  let timer: NodeJS.Timeout | undefined;
  const outcome = await Promise.race([
    mine,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ANSWER_WITHIN_MS);
    }),
  ]);
  clearTimeout(timer);

  const earlier = untold;
  untold = null;
  if (!outcome) {
    void mine.then((late) => {
      if (!late.ok) untold = late;
    });
  }
  const ok = (outcome?.ok ?? true) && !earlier;
  res.status(!ok ? 500 : outcome ? 200 : 202).json({
    ...(outcome?.body ?? { stillRunning: true }),
    ok,
    ...(earlier ? { earlierRun: earlier.body } : {}),
  });
});
