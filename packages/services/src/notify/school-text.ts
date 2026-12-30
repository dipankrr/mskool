import { db } from "@repo/db";
import { notificationTemplates, schools } from "@repo/db/schema";
import { eq } from "drizzle-orm";
import type { SchoolText } from "./text";
import { DEFAULT_NIGHT } from "./time";

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A school's own notification text, read once a minute at most per API
 * process: the fan-out asks for it on every event, and a school changes it
 * rarely. A save on this process forgets it at once; another process picks
 * the change up within the minute.
 */
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; text: SchoolText }>();

export async function schoolText(ex: Executor, schoolId: string): Promise<SchoolText> {
  const hit = cache.get(schoolId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.text;
  const [school] = await ex
    .select({ bangla: schools.notificationBanglaDates, off: schools.notificationsOff, nightFrom: schools.notificationNightFrom, nightTo: schools.notificationNightTo })
    .from(schools)
    .where(eq(schools.id, schoolId));
  const rows = await ex
    .select({ kind: notificationTemplates.kind, textCase: notificationTemplates.textCase, title: notificationTemplates.title, body: notificationTemplates.body })
    .from(notificationTemplates)
    .where(eq(notificationTemplates.schoolId, schoolId));
  const text: SchoolText = {
    lang: school?.bangla ? "bn" : "en",
    custom: new Map(rows.map((r) => [`${r.kind}:${r.textCase}`, { title: r.title, body: r.body }])),
    off: new Set(school?.off ?? []),
    night: school ? { from: school.nightFrom, to: school.nightTo } : DEFAULT_NIGHT,
  };
  cache.set(schoolId, { at: Date.now(), text });
  return text;
}

export function forgetSchoolText(schoolId?: string) {
  if (schoolId) cache.delete(schoolId);
  else cache.clear();
}
