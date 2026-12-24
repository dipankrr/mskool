import { getRedis } from "@repo/authz";
import { db } from "@repo/db";
import { feeAlerts, schools, students } from "@repo/db/schema";
import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { env } from "./env";
import type { FeeRuleBreak } from "./fees-integrity.service";

/** The same problem found again, whatever its amounts are by then. */
export const sameProblemKey = (b: FeeRuleBreak) =>
  `${b.rule}|${b.studentId ?? ""}|${b.message.replace(/₹-?[\d.]+/g, "₹")}`;

const LAST_JOB_KEY = "fees-cron:last-run";
const JOB_STOPPED_AFTER_MS = 3 * 60 * 60 * 1000;
const LOOK_EVERY_MS = 30 * 60 * 1000;
/** Lines in one mail. The rest are counted, and all of them are in `fee_alerts`. */
const MOST_IN_A_MAIL = 40;

/**
 * Money alerts, for whoever runs mskool. Never shown to a school and never
 * thrown: an alert that can't be written must not fail the payment it is about.
 */
export class FeesAlertService {
  private lastLook = 0;

  /** From a save: records what it found and mails it, without keeping the cashier waiting for the mail. */
  async report(schoolId: string, foundBy: string, breaks: FeeRuleBreak[], checkError?: string): Promise<void> {
    const found = checkError ? [...breaks, checkDidNotRun(checkError)] : breaks;
    for (const b of found) console.error(`[fees-check] ${foundBy}: ${b.rule} school ${schoolId} student ${b.studentId}: ${b.message}`);
    try {
      await this.record(schoolId, foundBy, found);
      void this.tell().catch((error) => console.error("[fees-check] could not mail:", error));
    } catch (error) {
      console.error("[fees-check] could not record:", error);
    }
  }

  /**
   * One open row per problem. `complete` is the daily check: it read the whole
   * school, so an open problem it didn't find is over.
   */
  async record(schoolId: string, foundBy: string, found: FeeRuleBreak[], options: { complete?: boolean } = {}): Promise<void> {
    const byKey = new Map(found.map((b) => [sameProblemKey(b), b]));
    if (byKey.size > 0) {
      const [school] = await db.select({ organizationId: schools.organizationId }).from(schools).where(eq(schools.id, schoolId));
      if (!school) return;
      const rows = [...byKey].map(([problemKey, b]) => ({
        organizationId: school.organizationId,
        schoolId,
        studentId: b.studentId,
        rule: b.rule,
        problemKey,
        message: b.message,
        foundBy,
      }));
      for (let i = 0; i < rows.length; i += 1000) {
        await db
          .insert(feeAlerts)
          .values(rows.slice(i, i + 1000))
          .onConflictDoUpdate({
            target: [feeAlerts.schoolId, feeAlerts.problemKey],
            targetWhere: sql`resolved_at IS NULL`,
            set: { lastSeenAt: sql`now()`, message: sql`excluded.message` },
          });
      }
    }
    if (options.complete) {
      await db
        .update(feeAlerts)
        .set({ resolvedAt: sql`now()` })
        .where(
          and(
            eq(feeAlerts.schoolId, schoolId),
            isNull(feeAlerts.resolvedAt),
            byKey.size > 0 ? notInArray(feeAlerts.problemKey, [...byKey.keys()]) : undefined,
          ),
        );
    }
  }

  /**
   * Mails every open alert nobody was told about, in one mail. Claimed first, so
   * two servers don't both send it, and given back if the mail doesn't go.
   */
  async tell(): Promise<{ sent: number; waiting: number }> {
    if (!mailIsSet()) {
      const waiting = await db.$count(feeAlerts, and(isNull(feeAlerts.toldAt), isNull(feeAlerts.resolvedAt)));
      return { sent: 0, waiting };
    }
    const claimed = await db
      .update(feeAlerts)
      .set({ toldAt: sql`now()` })
      .where(and(isNull(feeAlerts.toldAt), isNull(feeAlerts.resolvedAt)))
      .returning({ id: feeAlerts.id });
    if (claimed.length === 0) return { sent: 0, waiting: 0 };
    const ids = claimed.map((r) => r.id);
    try {
      const rows = await db
        .select({
          school: schools.name,
          first: students.firstName,
          last: students.lastName,
          admission: students.admissionNumber,
          rule: feeAlerts.rule,
          message: feeAlerts.message,
          foundBy: feeAlerts.foundBy,
        })
        .from(feeAlerts)
        .innerJoin(schools, eq(schools.id, feeAlerts.schoolId))
        .leftJoin(students, eq(students.id, feeAlerts.studentId))
        .where(inArray(feeAlerts.id, ids.slice(0, MOST_IN_A_MAIL)))
        .orderBy(asc(schools.name), asc(feeAlerts.firstSeenAt));
      const lines = rows.map((r) => {
        const who = r.admission ? `${[r.first, r.last].filter(Boolean).join(" ")} (${r.admission})` : "whole school";
        return `${r.school}\n  ${who}\n  ${r.message}\n  Rule ${r.rule}. Found: ${r.foundBy}.`;
      });
      const more = ids.length - rows.length;
      await sendMail(
        `mskool money check: ${ids.length} problem${ids.length === 1 ? "" : "s"}`,
        [...lines, ...(more > 0 ? [`And ${more} more, in the fee_alerts table.`] : [])].join("\n\n"),
      );
      return { sent: ids.length, waiting: 0 };
    } catch (error) {
      await db.update(feeAlerts).set({ toldAt: null }).where(inArray(feeAlerts.id, ids));
      throw error;
    }
  }

  /** The hourly fees job says it ran. */
  async jobRan(): Promise<void> {
    await getRedis().set(LAST_JOB_KEY, String(Date.now())).catch(() => undefined);
  }

  /**
   * Nobody notices a job that no longer runs, so ordinary use of the app does:
   * now and then a request looks at when it last did. Silent where it has never
   * run (it isn't switched on there), and at most one mail a day.
   */
  noticeStoppedJob(): void {
    if (Date.now() - this.lastLook < LOOK_EVERY_MS) return;
    this.lastLook = Date.now();
    void (async () => {
      const redis = getRedis();
      const last = Number(await redis.get(LAST_JOB_KEY));
      if (!last || Date.now() - last < JOB_STOPPED_AFTER_MS) return;
      if ((await redis.set("fees-cron:stopped-told", "1", "EX", 86_400, "NX")) !== "OK") return;
      const text = `The hourly fees job last ran at ${new Date(last).toISOString()}. Monthly dues and the daily money check stop without it.`;
      console.error(`[fees-check] ${text}`);
      if (mailIsSet()) await sendMail("mskool: the hourly fees job has stopped", text);
    })().catch((error) => console.error("[fees-check] could not look at the job:", error));
  }
}

const checkDidNotRun = (error: string): FeeRuleBreak => ({
  rule: "CHECK",
  studentId: null,
  message: `The money check did not run after a save (the save itself went through): ${error.slice(0, 300)}`,
});

/** Where alerts go. Changed only by tests. */
export const alertMail = { key: env.RESEND_API_KEY, to: env.ALERT_EMAIL_TO, from: env.ALERT_EMAIL_FROM };

const mailIsSet = () => Boolean(alertMail.key && alertMail.to);

async function sendMail(subject: string, text: string): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${alertMail.key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: alertMail.from, to: [alertMail.to], subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Resend answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
}

export const feesAlertService = new FeesAlertService();
