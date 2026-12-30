import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response } from "express";
import { homeworkWorkerService, notificationService, runHomeworkClock, runReminders } from "@repo/services";
import { env } from "./env";

/**
 * THE MINUTE TICK — POST /api/cron/tick.
 *
 * Hostinger stops an idle Node process, so the clock lives outside: an
 * outside scheduler (cron-job.org) calls this every minute with
 * `Authorization: Bearer <CRON_SECRET>`. Without the secret the route does
 * not exist.
 *
 * One call:
 *   1. notifications: due events fanned out, pushes sent, Expo receipts read,
 *      old rows trimmed (its own time budget, so the call stays short);
 *   2. the homework sweeper: scheduled homework given, missing work marked —
 *      it had no way to run on Hostinger before this route;
 *   3. timed reminders (birthdays, fees due, attendance not marked, homework
 *      due tomorrow): each once a day inside its India-time window.
 */
export const notifyCronRouter: express.Router = express.Router();

export const notifyCronHealth = {
  lastRunAt: null as Date | null,
  lastSummary: null as string | null,
};

function authorized(header: string | undefined): boolean {
  const secret = env.CRON_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7), "utf8");
  const b = Buffer.from(secret, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

notifyCronRouter.post("/api/cron/tick", async (req: Request, res: Response) => {
  if (!env.CRON_SECRET) {
    res.status(404).end();
    return;
  }
  if (!authorized(req.header("authorization"))) {
    res.status(401).json({ error: "Not allowed." });
    return;
  }
  const failures: string[] = [];
  let homework: string | null = null;
  try {
    homework = (await homeworkWorkerService.runSweep({ publishBatch: env.HOMEWORK_WORKER_PUBLISH_BATCH })).summary;
  } catch (err) {
    console.error("[tick] homework sweep failed:", err);
    failures.push("homework");
  }
  let reminders: string | null = null;
  try {
    reminders = [await runReminders(), await runHomeworkClock()].filter(Boolean).join(", ") || null;
  } catch (err) {
    console.error("[tick] reminders failed:", err);
    failures.push("reminders");
  }
  if (reminders) console.log(`[tick] reminders: ${reminders}`);
  let notify: Awaited<ReturnType<typeof notificationService.tick>> | null = null;
  try {
    notify = await notificationService.tick({ budgetMs: 20_000 });
  } catch (err) {
    console.error("[tick] notifications failed:", err);
    failures.push("notifications");
  }
  notifyCronHealth.lastRunAt = new Date();
  notifyCronHealth.lastSummary = notify?.summary ?? null;
  if (notify && (notify.events || notify.pushed || notify.failed)) console.log(`[tick] ${notify.summary}`);
  res.status(failures.length ? 500 : 200).json({ ok: failures.length === 0, failures, homework, reminders, notifications: notify });
});
