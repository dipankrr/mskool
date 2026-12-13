import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response } from "express";
import { academicService, feesBillingService, feesIntegrityService, payrollService } from "@repo/services";
import { env } from "./env";

/**
 * THE FEES CRON ENTRY POINT — POST /api/cron/fees (fee rules R28, R29).
 *
 * Hostinger stops an idle Node process, so an in-process timer can't be
 * trusted to create each month's dues. An outside scheduler (cron-job.org or
 * the host's own cron) calls this route instead, with
 * `Authorization: Bearer <CRON_SECRET>`. Without the secret configured the
 * route does not exist.
 *
 * One call does three jobs:
 *   1. the monthly sweep: every automatic school's dues up to this month
 *      (idempotent, so calling it hourly or daily is fine);
 *   2. the money check: every fee rule that can be read from stored rows, for
 *      every school with fee data;
 *   3. payroll's month: salaries whose day has come are added as due (ADR-088).
 *
 * It answers 500 when anything failed or any rule is broken, so the
 * scheduler's "notify on failure" email is the alert. The body says what.
 */
export const feesCronRouter: express.Router = express.Router();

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

feesCronRouter.post("/api/cron/fees", async (req: Request, res: Response) => {
  if (!env.CRON_SECRET) {
    res.status(404).end();
    return;
  }
  if (!authorized(req.header("authorization"))) {
    res.status(401).json({ error: "Not allowed." });
    return;
  }
  try {
    // A running session whose first day has come becomes active first, so the
    // sweep and the checks see it as it is.
    const sessions = await academicService.activateStartedSessions();
    const sweep = await feesBillingService.runMonthlySweep();
    const check = await feesIntegrityService.checkAll();
    const payroll = await payrollService.runDueSweep();
    feesCronHealth.lastRunAt = new Date();
    feesCronHealth.lastSweep = sweep.summary;
    feesCronHealth.lastBreakCount = check.breaks.length;
    const ok = sweep.failed === 0 && payroll.failed === 0 && check.breaks.length === 0;
    if (!ok) {
      console.error(
        `[fees-cron] ${sweep.summary}; ${check.breaks.length} fee rule break(s) across ${check.schools} school(s)`,
      );
      for (const b of check.breaks.slice(0, 50)) {
        console.error(`[fees-cron] ${b.rule} school ${b.schoolId} student ${b.studentId}: ${b.message}`);
      }
    }
    res.status(ok ? 200 : 500).json({
      ok,
      sweep: sweep.summary,
      payroll: payroll.summary,
      sessionsActivated: sessions.activated,
      schoolsChecked: check.schools,
      breakCount: check.breaks.length,
      breaks: check.breaks.slice(0, 50),
    });
  } catch (err) {
    console.error("[fees-cron] run failed:", err);
    res.status(500).json({ ok: false, error: "The fees run failed. See the server log." });
  }
});
