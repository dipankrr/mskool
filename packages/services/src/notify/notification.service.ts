import { db } from "@repo/db";
import {
  notificationEvents,
  notificationSeen,
  notifications,
  pushDeliveries,
  pushDevices,
  studentPortalAccess,
  students,
} from "@repo/db/schema";
import { getRedis } from "@repo/authz";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { env } from "../env";
import { refuse } from "../service-error";
import { expoReceipts, isExpoToken, sendToExpo, type ExpoMessage } from "./expo";
import { kindDef, renderKind, type EventRow, type KindDef, type NotificationKind, type Target } from "./kinds";
import { schoolText } from "./school-text";
import type { SchoolText } from "./text";
import { DEFAULT_NIGHT, pushTimeFor, type NightHours } from "./time";

/**
 * NOTIFICATIONS (plan of record: .kilo/plans/2026-11-09-notifications.md).
 *
 *   emit()  — one line inside the caller's save; writes an event row under a
 *             savepoint, so a failure here never fails the save.
 *   tick()  — the clock (POST /api/cron/tick): fan-out, send, receipts, cleanup.
 *   reads   — the family inbox (by child, "seen up to") and the staff inbox
 *             (by user, read marks).
 *
 * The database is the queue. Events and deliveries are claimed with
 * FOR UPDATE SKIP LOCKED, so two ticks never handle the same row; the Redis
 * lease only keeps ticks from overlapping wastefully (this Postgres sits
 * behind a transaction pooler, so no advisory locks).
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_INBOX_MS = 21 * DAY_MS;
const KEEP_EVENTS_MS = 7 * DAY_MS;
const KEEP_DELIVERIES_MS = 2 * DAY_MS;
const DEVICE_STALE_MS = 60 * DAY_MS;
const MAX_ATTEMPTS = 5;
// Leaves most of the 10-connection pool for the requests the API is serving.
const EVENT_WORKERS = 4;
const INSERT_CHUNK = 1000;
/** How far back a gap between buzzes can reach. */
const LONGEST_GAP_MS = 30 * 60_000;
const TICK_LEASE_KEY = "lock:notify-tick";
const TICK_LEASE_TTL_MS = 90_000;

export type EmitInput = {
  kind: NotificationKind;
  organizationId: string;
  schoolId?: string | null;
  studentId?: string | null;
  recipientUserId?: string | null;
  sourceId?: string | null;
  params?: Record<string, unknown>;
  /** Stops a retried save or a twice-run job from notifying twice. */
  dedupeKey?: string | null;
  /** Not before this time (a notice set for tomorrow). */
  sendAt?: Date | null;
};

export type TickSummary = {
  events: number;
  cancelled: number;
  failed: number;
  pushed: number;
  skipped: number;
  receipts: number;
  cleaned: number;
  homework?: string;
  summary: string;
};

function* chunks<T>(list: T[], size: number): Generator<T[]> {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

type Item = { sourceId: string; label: string; link?: string | null; notDone?: boolean };

/** What earlier events put in a grouped row, plus this one's. The same thing again takes its new state. */
function joinItems(before: Item[], targets: Target[]): Item[] {
  const items = [...before];
  for (const t of targets) {
    if (!t.item) continue;
    const next: Item = { ...t.item, link: t.link ?? null };
    const i = items.findIndex((x) => x.sourceId === next.sourceId);
    if (i < 0) items.push(next);
    else if (Boolean(items[i]!.notDone) !== Boolean(next.notDone)) items[i] = next;
  }
  return items;
}

const wordsOf = (items: Item[]) => ({
  labels: items.map((i) => i.label),
  notDone: items.filter((i) => i.notDone).map((i) => i.label),
});

const groupLinkOf = (def: KindDef, ev: EventRow, items: Item[]) =>
  typeof def.groupLink === "function" ? def.groupLink(ev, items) : def.groupLink;

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err, i = 0; e && i < 4; e = (e as { cause?: unknown }).cause, i++) {
    if ((e as { code?: string }).code === "23505") return true;
  }
  return false;
}

/** Runs `fn` under a savepoint when inside a transaction; never throws. */
async function guarded(ex: Executor, label: string, fn: (sp: Executor) => Promise<void>): Promise<void> {
  try {
    if (ex === db) await fn(db);
    else await (ex as Tx).transaction(async (sp) => fn(sp));
  } catch (err) {
    console.error(`[notify] ${label} failed:`, err);
  }
}

function eventValues(input: EmitInput, now: number) {
  const def = kindDef(input.kind);
  if (!def) throw new Error(`Unknown notification kind ${input.kind}.`);
  return {
    organizationId: input.organizationId,
    schoolId: input.schoolId ?? null,
    kind: input.kind,
    studentId: input.studentId ?? null,
    recipientUserId: input.recipientUserId ?? null,
    sourceId: input.sourceId ?? null,
    params: input.params ?? {},
    dedupeKey: input.dedupeKey ?? null,
    sendAfter: new Date(Math.max(now + def.delayMs, input.sendAt?.getTime() ?? 0)),
  };
}

/** Plain `UPDATE ... FROM (VALUES ...)` for grouped inbox rows: one round trip. */
async function updateRows(
  tx: Tx,
  rows: { id: string; count: number; items: unknown; title: string; body: string; link: string | null }[],
  staff: boolean,
) {
  if (rows.length === 0) return;
  await tx.execute(sql`
    UPDATE notifications AS n SET
      count = v.count::int,
      items = v.items::jsonb,
      title = v.title,
      body = v.body,
      link = v.link,
      updated_at = now()
      ${staff ? sql`, read_at = NULL` : sql``}
    FROM (VALUES ${sql.join(
      rows.map((r) => sql`(${r.id}::uuid, ${r.count}::text, ${JSON.stringify(r.items)}::text, ${r.title}::text, ${r.body}::text, ${r.link}::text)`),
      sql`, `,
    )}) AS v(id, count, items, title, body, link)
    WHERE n.id = v.id
  `);
}

export class NotificationService {
  // ── Emitting ──────────────────────────────────────────────────────────────

  /** One event, written inside the caller's transaction (or on its own). Never throws. */
  async emit(ex: Executor, input: EmitInput): Promise<void> {
    await this.emitMany(ex, [input]);
  }

  async emitMany(ex: Executor, inputs: EmitInput[]): Promise<void> {
    if (inputs.length === 0) return;
    const now = Date.now();
    await guarded(ex, `emit ${inputs[0]!.kind}`, async (sp) => {
      await sp
        .insert(notificationEvents)
        .values(inputs.map((i) => eventValues(i, now)))
        .onConflictDoNothing();
    });
  }

  /**
   * Takes a thing back (homework Undo): pending events are cancelled and the
   * item leaves any inbox row it joined. A push already sent cannot be
   * recalled; its tap opens a "withdrawn" screen. Never throws.
   */
  async retract(ex: Executor, kind: NotificationKind, sourceId: string): Promise<void> {
    await this.takeBack(ex, kind, [sourceId]);
  }

  /** The same for several items of these children (their results, reopened). */
  async retractFor(ex: Executor, kind: NotificationKind, sourceIds: string[], studentIds: string[]): Promise<void> {
    if (sourceIds.length && studentIds.length) await this.takeBack(ex, kind, sourceIds, studentIds);
  }

  private async takeBack(ex: Executor, kind: NotificationKind, sourceIds: string[], studentIds?: string[]): Promise<void> {
    await guarded(ex, `retract ${kind}`, async (sp) => {
      await sp
        .update(notificationEvents)
        .set({ status: "cancelled", processedAt: new Date() })
        .where(and(eq(notificationEvents.kind, kind), inArray(notificationEvents.sourceId, sourceIds), eq(notificationEvents.status, "pending")));

      const gone = new Set(sourceIds);
      const def = kindDef(kind)!;
      const rows = await sp
        .select({ n: notifications, firstName: students.firstName })
        .from(notifications)
        .leftJoin(students, eq(students.id, notifications.studentId))
        .where(
          and(
            eq(notifications.kind, kind),
            studentIds
              ? and(
                  inArray(notifications.studentId, studentIds),
                  sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${notifications.items}) AS i(x) WHERE i.x->>'sourceId' IN (${sql.join(sourceIds.map((id) => sql`${id}`), sql`, `)}))`,
                )
              : sql`${notifications.items} @> ${JSON.stringify([{ sourceId: sourceIds[0] }])}::jsonb`,
          ),
        );
      for (const { n, firstName } of rows) {
        const items = n.items.filter((i) => !gone.has(i.sourceId));
        if (items.length === 0) {
          await sp.delete(notifications).where(eq(notifications.id, n.id));
          continue;
        }
        const own = n.schoolId ? await schoolText(sp, n.schoolId) : null;
        const text = renderKind(kind, def, { name: firstName ?? "", count: items.length, ...wordsOf(items), params: {} }, own);
        // Back to one item: the row opens that item again, not the group's list.
        const link = items.length > 1 && typeof def.groupLink === "string" ? def.groupLink : (items[0]?.link ?? n.link);
        await sp
          .update(notifications)
          .set({ items, count: items.length, title: text.title, body: text.body, link })
          .where(eq(notifications.id, n.id));
        await sp
          .update(pushDeliveries)
          .set({
            title: text.title,
            body: text.body,
            data: sql`CASE WHEN ${link}::text IS NULL THEN ${pushDeliveries.data} - 'link' ELSE jsonb_set(${pushDeliveries.data}, '{link}', to_jsonb(${link}::text)) END`,
          })
          .where(and(eq(pushDeliveries.notificationId, n.id), eq(pushDeliveries.status, "pending")));
      }
    });
  }

  /**
   * New words for something already announced (a notice edited after it went
   * out): events still waiting, inbox rows and pushes not yet sent all change,
   * nothing is announced again. Only for kinds that never group. Never throws.
   */
  async reword(ex: Executor, kind: NotificationKind, sourceId: string, params: Record<string, unknown>): Promise<void> {
    await guarded(ex, `reword ${kind}`, async (sp) => {
      await sp
        .update(notificationEvents)
        .set({ params })
        .where(and(eq(notificationEvents.kind, kind), eq(notificationEvents.sourceId, sourceId), eq(notificationEvents.status, "pending")));
      const def = kindDef(kind)!;
      const rows = await sp
        .select({ id: notifications.id, schoolId: notifications.schoolId, firstName: students.firstName })
        .from(notifications)
        .leftJoin(students, eq(students.id, notifications.studentId))
        .where(and(eq(notifications.kind, kind), sql`${notifications.items} @> ${JSON.stringify([{ sourceId }])}::jsonb`));
      const schoolId = rows[0]?.schoolId;
      const own = schoolId ? await schoolText(sp, schoolId) : null;
      for (const part of chunks(rows, INSERT_CHUNK)) {
        const values = sql.join(
          part.map((r) => {
            const text = renderKind(kind, def, { name: r.firstName ?? "", count: 1, labels: [], params }, own);
            return sql`(${r.id}::uuid, ${text.title}::text, ${text.body}::text)`;
          }),
          sql`, `,
        );
        await sp.execute(sql`UPDATE notifications AS n SET title = v.title, body = v.body FROM (VALUES ${values}) AS v(id, title, body) WHERE n.id = v.id`);
        await sp.execute(sql`UPDATE push_deliveries AS d SET title = v.title, body = v.body FROM (VALUES ${values}) AS v(id, title, body) WHERE d.notification_id = v.id AND d.status = 'pending'`);
      }
    });
  }

  // ── The tick ──────────────────────────────────────────────────────────────

  /**
   * One run of the clock. Stops starting new work after `budgetMs`, so one
   * HTTP call from the outside scheduler never runs into its timeout; the
   * rest waits for the next tick.
   */
  async tick(opts: { budgetMs?: number } = {}): Promise<TickSummary> {
    const budgetEnd = Date.now() + (opts.budgetMs ?? 20_000);
    const holder = randomUUID();
    const redis = getRedis();
    let leased = true;
    try {
      leased = (await redis.set(TICK_LEASE_KEY, holder, "PX", TICK_LEASE_TTL_MS, "NX")) === "OK";
    } catch (err) {
      // Redis down: carry on. Row claims keep two ticks from doing the same work.
      console.warn("[notify] tick lease unavailable:", err);
    }
    const out: TickSummary = { events: 0, cancelled: 0, failed: 0, pushed: 0, skipped: 0, receipts: 0, cleaned: 0, summary: "" };
    if (!leased) {
      out.summary = "another tick is running";
      return out;
    }
    try {
      const ev = await this.processDueEvents(budgetEnd);
      Object.assign(out, ev);
      const sent = await this.sendDuePushes(budgetEnd);
      out.pushed = sent.pushed;
      out.skipped = sent.skipped;
      if (Date.now() < budgetEnd) out.receipts = await this.readReceipts();
      if (Date.now() < budgetEnd) out.cleaned = await this.cleanup();
    } finally {
      try {
        if ((await redis.get(TICK_LEASE_KEY)) === holder) await redis.del(TICK_LEASE_KEY);
      } catch {
        // The lease lapses on its own.
      }
    }
    out.summary = `${out.events} events (${out.cancelled} no longer needed, ${out.failed} failed), ${out.pushed} pushed, ${out.skipped} skipped, ${out.receipts} receipts, ${out.cleaned} old rows removed`;
    return out;
  }

  /**
   * Fans out due events, each in its own transaction, on a few workers at once:
   * against a remote database one event costs ~10 round trips (~2 s), so one
   * worker would let a morning of absences queue for minutes. SKIP LOCKED keeps
   * workers off each other's rows. Two workers growing the same grouped row at
   * the same instant hit its unique index; the loser retries a minute later
   * and merges then.
   */
  async processDueEvents(budgetEnd: number, workers = EVENT_WORKERS): Promise<{ events: number; cancelled: number; failed: number }> {
    const out = { events: 0, cancelled: 0, failed: 0 };
    await Promise.all(Array.from({ length: workers }, () => this.eventWorker(budgetEnd, out)));
    return out;
  }

  private async eventWorker(budgetEnd: number, out: { events: number; cancelled: number; failed: number }) {
    while (Date.now() < budgetEnd) {
      let claimedId: string | null = null;
      try {
        const result = await db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(notificationEvents)
            .where(and(eq(notificationEvents.status, "pending"), lte(notificationEvents.sendAfter, new Date())))
            .orderBy(notificationEvents.sendAfter)
            .limit(1)
            .for("update", { skipLocked: true });
          if (!row) return null;
          claimedId = row.id;
          const made = await this.fanOut(tx, row);
          await tx
            .update(notificationEvents)
            .set({ status: made > 0 ? "done" : "cancelled", processedAt: new Date(), attempts: row.attempts + 1 })
            .where(eq(notificationEvents.id, row.id));
          return made;
        });
        if (result === null) break;
        out.events += 1;
        if (result === 0) out.cancelled += 1;
      } catch (err) {
        if (!claimedId) throw err;
        // Another worker made the same grouped row a moment ago: its row is
        // visible now, so the next pass merges into it. No backoff needed.
        if (isUniqueViolation(err)) continue;
        out.failed += 1;
        console.error(`[notify] event ${claimedId} failed:`, err);
        // Back off and retry a few times, then give up on it.
        await db
          .update(notificationEvents)
          .set({
            attempts: sql`${notificationEvents.attempts} + 1`,
            lastError: String(err instanceof Error ? err.message : err).slice(0, 500),
            sendAfter: sql`now() + (interval '1 minute' * power(2, ${notificationEvents.attempts}))`,
            status: sql`CASE WHEN ${notificationEvents.attempts} + 1 >= ${MAX_ATTEMPTS} THEN 'failed'::notification_event_status ELSE 'pending'::notification_event_status END`,
            processedAt: sql`CASE WHEN ${notificationEvents.attempts} + 1 >= ${MAX_ATTEMPTS} THEN now() ELSE NULL END`,
          })
          .where(eq(notificationEvents.id, claimedId));
      }
    }
  }

  /** Writes the inbox rows and push rows for one event. Returns how many inbox rows it made or grew. */
  async fanOut(tx: Tx, row: typeof notificationEvents.$inferSelect): Promise<number> {
    const def = kindDef(row.kind);
    if (!def) throw new Error(`Unknown notification kind ${row.kind}.`);
    const ev: EventRow = { ...row, params: row.params ?? {} };
    // The school's own words, and whether it has turned this kind off.
    const own = ev.schoolId ? await schoolText(tx, ev.schoolId) : null;
    if (own?.off.has(row.kind)) return 0;

    let targets: Target[] = def.targets
      ? await def.targets(tx, ev)
      : def.audience === "family"
        ? ev.studentId
          ? [{ studentId: ev.studentId }]
          : []
        : ev.recipientUserId
          ? [{ userId: ev.recipientUserId }]
          : [];
    if (def.stillValid && targets.length) targets = await def.stillValid(tx, ev, targets);
    if (targets.length === 0) return 0;

    return def.audience === "family" ? this.fanOutFamily(tx, def, ev, targets, own) : this.fanOutStaff(tx, def, ev, targets, own);
  }

  private async fanOutFamily(tx: Tx, def: KindDef, ev: EventRow, targets: Target[], own: SchoolText | null): Promise<number> {
    const byStudent = new Map<string, Target[]>();
    for (const t of targets) if (t.studentId) byStudent.set(t.studentId, [...(byStudent.get(t.studentId) ?? []), t]);
    const studentIds = [...byStudent.keys()];
    if (studentIds.length === 0) return 0;

    // Only children someone can read about (decision: no rows for children with no family login).
    const links = await tx
      .select({ userId: studentPortalAccess.userId, studentId: studentPortalAccess.studentId })
      .from(studentPortalAccess)
      .where(and(inArray(studentPortalAccess.studentId, studentIds), eq(studentPortalAccess.isActive, true)));
    const usersOf = new Map<string, string[]>();
    for (const l of links) usersOf.set(l.studentId, [...(usersOf.get(l.studentId) ?? []), l.userId]);
    const reachable = studentIds.filter((id) => usersOf.has(id));
    if (reachable.length === 0) return 0;

    const names = new Map(
      (
        await tx.select({ id: students.id, firstName: students.firstName }).from(students).where(inArray(students.id, reachable))
      ).map((s) => [s.id, s.firstName]),
    );

    const groupKey = def.groupKey?.(ev) ?? null;
    const existing = groupKey
      ? await tx
          .select()
          .from(notifications)
          .where(and(eq(notifications.audience, "family"), eq(notifications.groupKey, groupKey), inArray(notifications.studentId, reachable)))
      : [];
    const existingByStudent = new Map(existing.map((n) => [n.studentId!, n]));

    type Made = { id?: string; studentId: string; title: string; body: string; link: string | null };
    const toInsert: (typeof notifications.$inferInsert)[] = [];
    const toUpdate: { id: string; count: number; items: unknown; title: string; body: string; link: string | null }[] = [];
    const made: Made[] = [];

    for (const studentId of reachable) {
      const theirs = byStudent.get(studentId)!;
      const t = theirs[0]!;
      const prev = existingByStudent.get(studentId);
      const items = joinItems(def.fresh ? [] : (prev?.items ?? []), theirs);
      const count = t.item ? items.length : (prev?.count ?? 0) + 1;
      const text = renderKind(ev.kind, def, { name: names.get(studentId) ?? "", count, ...wordsOf(items), params: ev.params }, own);
      const link = (count > 1 ? groupLinkOf(def, ev, items) : null) ?? def.link(ev, t);
      if (prev) {
        toUpdate.push({ id: prev.id, count, items, title: text.title, body: text.body, link });
        made.push({ id: prev.id, studentId, title: text.title, body: text.body, link });
      } else {
        toInsert.push({
          organizationId: ev.organizationId,
          schoolId: ev.schoolId,
          audience: "family",
          studentId,
          category: def.category,
          kind: ev.kind,
          groupKey,
          count,
          items,
          title: text.title,
          body: text.body,
          link,
        });
        made.push({ studentId, title: text.title, body: text.body, link });
      }
    }

    await updateRows(tx, toUpdate, false);
    if (toInsert.length) {
      const idOf = new Map<string, string>();
      // In parts: a whole branch at once would pass Postgres's limit on values per query.
      for (const part of chunks(toInsert, INSERT_CHUNK)) {
        const inserted = await tx
          .insert(notifications)
          .values(part)
          .returning({ id: notifications.id, studentId: notifications.studentId });
        for (const r of inserted) idOf.set(r.studentId!, r.id);
      }
      for (const m of made) if (!m.id) m.id = idOf.get(m.studentId);
    }

    const pushes = made.flatMap((m) =>
      (usersOf.get(m.studentId) ?? []).map((userId) => ({
        notificationId: m.id!,
        userId,
        studentId: m.studentId,
        title: m.title,
        body: m.body,
        link: m.link,
      })),
    );
    const buzzed = new Set<string>();
    await this.queuePushes(
      tx,
      def,
      def.pushAt?.(ev, own?.night ?? DEFAULT_NIGHT) ?? null,
      own?.night ?? DEFAULT_NIGHT,
      def.onePushPerLogin ? pushes.filter((p) => !buzzed.has(p.userId) && buzzed.add(p.userId)) : pushes,
    );
    return made.length;
  }

  private async fanOutStaff(tx: Tx, def: KindDef, ev: EventRow, targets: Target[], own: SchoolText | null): Promise<number> {
    const userIds = [...new Set(targets.map((t) => t.userId).filter((u): u is string => Boolean(u)))];
    if (userIds.length === 0) return 0;
    const groupKey = def.groupKey?.(ev) ?? null;
    const existing = groupKey
      ? await tx
          .select()
          .from(notifications)
          .where(and(eq(notifications.audience, "staff"), eq(notifications.groupKey, groupKey), inArray(notifications.userId, userIds)))
      : [];
    const existingByUser = new Map(existing.map((n) => [n.userId!, n]));

    const made: { id?: string; userId: string; title: string; body: string; link: string | null }[] = [];
    const toInsert: (typeof notifications.$inferInsert)[] = [];
    const toUpdate: { id: string; count: number; items: unknown; title: string; body: string; link: string | null }[] = [];
    for (const userId of userIds) {
      const theirs = targets.filter((x) => x.userId === userId);
      const t = theirs[0]!;
      const prev = existingByUser.get(userId);
      const items = joinItems(def.fresh ? [] : (prev?.items ?? []), theirs);
      const count = t.item ? items.length : (prev?.count ?? 0) + 1;
      const text = renderKind(ev.kind, def, { name: "", count, ...wordsOf(items), params: ev.params }, own);
      const link = (count > 1 ? groupLinkOf(def, ev, items) : null) ?? def.link(ev, t);
      if (prev) {
        toUpdate.push({ id: prev.id, count, items, title: text.title, body: text.body, link });
        made.push({ id: prev.id, userId, title: text.title, body: text.body, link });
      } else {
        toInsert.push({
          organizationId: ev.organizationId,
          schoolId: ev.schoolId,
          audience: "staff",
          userId,
          category: def.category,
          kind: ev.kind,
          groupKey,
          count,
          items,
          title: text.title,
          body: text.body,
          link,
        });
        made.push({ userId, title: text.title, body: text.body, link });
      }
    }
    await updateRows(tx, toUpdate, true);
    if (toInsert.length) {
      const inserted = await tx.insert(notifications).values(toInsert).returning({ id: notifications.id, userId: notifications.userId });
      const idOf = new Map(inserted.map((r) => [r.userId!, r.id]));
      for (const m of made) if (!m.id) m.id = idOf.get(m.userId);
    }
    await this.queuePushes(
      tx,
      def,
      def.pushAt?.(ev, own?.night ?? DEFAULT_NIGHT) ?? null,
      own?.night ?? DEFAULT_NIGHT,
      made.map((m) => ({ notificationId: m.id!, userId: m.userId, studentId: null, title: m.title, body: m.body, link: m.link })),
    );
    return made.length;
  }

  /**
   * One push row per phone. A row still waiting (the grouping delay, quiet
   * hours, its turn after the last buzz) is updated instead, so three homework
   * make one push. `notBefore` is a kind that waits (the evening's results).
   */
  private async queuePushes(
    tx: Tx,
    { category, push }: KindDef,
    notBefore: Date | null,
    night: NightHours,
    rows: { notificationId: string; userId: string; studentId: string | null; title: string; body: string; link: string | null }[],
  ) {
    if (rows.length === 0 || push === false) return;
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const devices = await tx
      .select({ id: pushDevices.id, userId: pushDevices.userId })
      .from(pushDevices)
      .where(and(inArray(pushDevices.userId, userIds), isNull(pushDevices.disabledAt)));
    if (devices.length === 0) return;
    const devicesOf = new Map<string, string[]>();
    for (const d of devices) devicesOf.set(d.userId, [...(devicesOf.get(d.userId) ?? []), d.id]);

    const notificationIds = [...new Set(rows.map((r) => r.notificationId))];
    const waiting = await tx
      .select({ id: pushDeliveries.id, notificationId: pushDeliveries.notificationId, deviceId: pushDeliveries.deviceId })
      .from(pushDeliveries)
      .where(and(inArray(pushDeliveries.notificationId, notificationIds), eq(pushDeliveries.status, "pending")));
    const waitingKey = new Map(waiting.map((w) => [`${w.notificationId}:${w.deviceId}`, w.id]));

    const now = new Date();
    const sendAfter = pushTimeFor(notBefore && notBefore > now ? notBefore : now, night);
    const inserts: (typeof pushDeliveries.$inferInsert)[] = [];
    for (const r of rows) {
      const data: Record<string, string> = { notificationId: r.notificationId, category };
      if (r.link) data.link = r.link;
      if (r.studentId) data.studentId = r.studentId;
      for (const deviceId of devicesOf.get(r.userId) ?? []) {
        const pendingId = waitingKey.get(`${r.notificationId}:${deviceId}`);
        if (pendingId) {
          await tx.update(pushDeliveries).set({ title: r.title, body: r.body, data }).where(eq(pushDeliveries.id, pendingId));
        } else {
          inserts.push({
            notificationId: r.notificationId,
            deviceId,
            userId: r.userId,
            studentId: r.studentId,
            category,
            title: r.title,
            body: r.body,
            data,
            sendAfter,
          });
        }
      }
    }
    for (const part of chunks(inserts, INSERT_CHUNK)) await tx.insert(pushDeliveries).values(part);
  }

  /**
   * Pushes that must wait because the same phone buzzed for the same child a
   * moment ago (ADR-129): the ids to hold and until when. They stay pending, so
   * whatever comes meanwhile joins them instead of making another buzz. Decided
   * here, at sending, because ticks never overlap; two events fanned out at the
   * same moment could not see each other's push.
   */
  private async tooSoon(
    tx: Tx,
    rows: { id: string; deviceId: string; studentId: string | null; kind: string; category: string; schoolId: string | null }[],
  ): Promise<Map<string, Date>> {
    const held = new Map<string, Date>();
    const gapOf = (r: { kind: string; category: string; deviceId: string; studentId: string | null }) => {
      const gap = kindDef(r.kind)?.gap;
      if (!gap) return null;
      return { ms: gap.minutes * 60_000, key: `${r.deviceId}:${r.studentId ?? ""}:${gap.across === "kind" ? r.kind : r.category}` };
    };
    const limited = rows.filter((r) => gapOf(r));
    if (limited.length === 0) return held;
    const now = Date.now();
    const last = new Map<string, number>();
    const recent = await tx
      .select({
        deviceId: pushDeliveries.deviceId,
        studentId: pushDeliveries.studentId,
        category: pushDeliveries.category,
        kind: notifications.kind,
        sentAt: pushDeliveries.sentAt,
      })
      .from(pushDeliveries)
      .innerJoin(notifications, eq(notifications.id, pushDeliveries.notificationId))
      .where(
        and(
          eq(pushDeliveries.status, "sent"),
          gt(pushDeliveries.sentAt, new Date(now - LONGEST_GAP_MS)),
          inArray(pushDeliveries.deviceId, [...new Set(limited.map((r) => r.deviceId))]),
        ),
      );
    for (const r of recent) {
      const g = gapOf(r);
      if (g && r.sentAt) last.set(g.key, Math.max(last.get(g.key) ?? 0, r.sentAt.getTime()));
    }
    for (const r of limited) {
      const g = gapOf(r)!;
      const before = last.get(g.key);
      if (before !== undefined && now - before < g.ms) {
        const night = r.schoolId ? (await schoolText(tx, r.schoolId)).night : DEFAULT_NIGHT;
        const turn = new Date(before + g.ms);
        held.set(r.id, pushTimeFor(turn, night));
        // The next one waits behind this one, not beside it.
        last.set(g.key, turn.getTime());
      } else {
        last.set(g.key, now);
      }
    }
    return held;
  }

  /** Sends waiting pushes in batches of 100. Access is checked again here. */
  async sendDuePushes(budgetEnd: number): Promise<{ pushed: number; skipped: number }> {
    const out = { pushed: 0, skipped: 0 };
    while (Date.now() < budgetEnd) {
      const claimed = await db.transaction(async (tx) => {
        const rows = await tx
          .select({
            d: pushDeliveries,
            token: pushDevices.token,
            deviceOff: pushDevices.disabledAt,
            deviceUser: pushDevices.userId,
            kind: notifications.kind,
            schoolId: notifications.schoolId,
          })
          .from(pushDeliveries)
          .innerJoin(pushDevices, eq(pushDevices.id, pushDeliveries.deviceId))
          .innerJoin(notifications, eq(notifications.id, pushDeliveries.notificationId))
          .where(and(eq(pushDeliveries.status, "pending"), lte(pushDeliveries.sendAfter, new Date())))
          .orderBy(pushDeliveries.sendAfter)
          .limit(100)
          .for("update", { of: pushDeliveries, skipLocked: true });
        if (rows.length === 0) return null;

        // A parent whose access ended since the fan-out gets nothing.
        const pairs = rows.filter((r) => r.d.studentId);
        const live = new Set<string>();
        if (pairs.length) {
          const ok = await tx
            .select({ userId: studentPortalAccess.userId, studentId: studentPortalAccess.studentId })
            .from(studentPortalAccess)
            .where(
              and(
                eq(studentPortalAccess.isActive, true),
                inArray(studentPortalAccess.userId, [...new Set(pairs.map((p) => p.d.userId))]),
                inArray(studentPortalAccess.studentId, [...new Set(pairs.map((p) => p.d.studentId!))]),
              ),
            );
          for (const o of ok) live.add(`${o.userId}:${o.studentId}`);
        }
        // A phone that moved to another login since the fan-out (registerDevice
        // hands the token over) must not get the old login's push.
        const able = rows.filter(
          (r) =>
            env.PUSH_ENABLED === "true" &&
            !r.deviceOff &&
            r.deviceUser === r.d.userId &&
            (!r.d.studentId || live.has(`${r.d.userId}:${r.d.studentId}`)),
        );
        const ableIds = new Set(able.map((r) => r.d.id));
        const skipIds = rows.filter((r) => !ableIds.has(r.d.id)).map((r) => r.d.id);
        const held = await this.tooSoon(
          tx,
          able.map((r) => ({ id: r.d.id, deviceId: r.d.deviceId, studentId: r.d.studentId, kind: r.kind, category: r.d.category, schoolId: r.schoolId })),
        );
        for (const [id, until] of held) {
          await tx.update(pushDeliveries).set({ sendAfter: until }).where(eq(pushDeliveries.id, id));
        }
        const go = able.filter((r) => !held.has(r.d.id));
        const goIds = new Set(go.map((r) => r.d.id));
        if (skipIds.length) {
          await tx
            .update(pushDeliveries)
            .set({ status: "skipped", error: env.PUSH_ENABLED === "true" ? "no access or phone off" : "sending is off here" })
            .where(inArray(pushDeliveries.id, skipIds));
        }
        if (go.length) {
          await tx.update(pushDeliveries).set({ status: "sent", sentAt: new Date() }).where(inArray(pushDeliveries.id, [...goIds]));
        }
        return { go, skipped: skipIds.length };
      });
      if (!claimed) break;
      out.skipped += claimed.skipped;
      if (claimed.go.length === 0) continue;

      const messages: ExpoMessage[] = claimed.go.map((r) => ({
        to: r.token,
        title: r.d.title,
        body: r.d.body,
        data: r.d.data,
        channelId: r.d.category,
        priority: "high",
        sound: "default",
      }));
      try {
        const tickets = await sendToExpo(messages);
        const okRows: { id: string; ticket: string }[] = [];
        for (let i = 0; i < claimed.go.length; i++) {
          const r = claimed.go[i]!;
          const t = tickets[i];
          if (t?.status === "ok") {
            okRows.push({ id: r.d.id, ticket: t.id });
            continue;
          }
          const code = t?.details?.error ?? "unknown";
          await db
            .update(pushDeliveries)
            .set({ status: "failed", error: `${code}: ${t?.message ?? ""}`.slice(0, 200) })
            .where(eq(pushDeliveries.id, r.d.id));
          if (code === "DeviceNotRegistered") await this.switchOffDevice(r.d.deviceId, "app_removed");
        }
        if (okRows.length) {
          await db.execute(sql`
            UPDATE push_deliveries AS d SET ticket_id = v.ticket
            FROM (VALUES ${sql.join(okRows.map((o) => sql`(${o.id}::uuid, ${o.ticket}::text)`), sql`, `)}) AS v(id, ticket)
            WHERE d.id = v.id
          `);
        }
        out.pushed += okRows.length;
      } catch (err) {
        // Expo unreachable: put them back for the next tick, unless they are a day old.
        console.error("[notify] Expo send failed:", err);
        const ids = claimed.go.map((r) => r.d.id);
        await db
          .update(pushDeliveries)
          .set({
            status: sql`CASE WHEN ${pushDeliveries.createdAt} < now() - interval '1 day' THEN 'failed'::push_delivery_status ELSE 'pending'::push_delivery_status END`,
            sendAfter: sql`now() + interval '2 minutes'`,
            sentAt: null,
            error: "Expo unreachable",
          })
          .where(inArray(pushDeliveries.id, ids));
        break;
      }
    }
    return out;
  }

  /** Expo's delivery reports, read 15 minutes after sending. */
  async readReceipts(): Promise<number> {
    if (env.PUSH_ENABLED !== "true") return 0;
    const rows = await db
      .select({ id: pushDeliveries.id, ticketId: pushDeliveries.ticketId, deviceId: pushDeliveries.deviceId })
      .from(pushDeliveries)
      .where(
        and(
          eq(pushDeliveries.status, "sent"),
          isNotNull(pushDeliveries.ticketId),
          lt(pushDeliveries.sentAt, new Date(Date.now() - 15 * 60_000)),
        ),
      )
      .limit(1000);
    if (rows.length === 0) return 0;
    let receipts: Awaited<ReturnType<typeof expoReceipts>>;
    try {
      receipts = await expoReceipts(rows.map((r) => r.ticketId!));
    } catch (err) {
      console.error("[notify] Expo receipts failed:", err);
      return 0;
    }
    const delivered: string[] = [];
    for (const r of rows) {
      const receipt = receipts[r.ticketId!];
      if (!receipt) continue;
      if (receipt.status === "ok") {
        delivered.push(r.id);
        continue;
      }
      const code = receipt.details?.error ?? "unknown";
      await db
        .update(pushDeliveries)
        .set({ status: "failed", error: `${code}: ${receipt.message ?? ""}`.slice(0, 200) })
        .where(eq(pushDeliveries.id, r.id));
      if (code === "DeviceNotRegistered") await this.switchOffDevice(r.deviceId, "app_removed");
    }
    if (delivered.length) await db.update(pushDeliveries).set({ status: "delivered" }).where(inArray(pushDeliveries.id, delivered));
    return Object.keys(receipts).length;
  }

  private async switchOffDevice(deviceId: string, reason: string) {
    await db
      .update(pushDevices)
      .set({ disabledAt: new Date(), disabledReason: reason })
      .where(and(eq(pushDevices.id, deviceId), isNull(pushDevices.disabledAt)));
  }

  /** Trims every table in small batches, so a backlog never locks anything for long. */
  async cleanup(batch = 2000): Promise<number> {
    const now = Date.now();
    const inbox = await db.execute(sql`
      DELETE FROM notifications WHERE id IN (
        SELECT id FROM notifications WHERE updated_at < ${new Date(now - KEEP_INBOX_MS).toISOString()}::timestamptz LIMIT ${batch})`);
    const events = await db.execute(sql`
      DELETE FROM notification_events WHERE id IN (
        SELECT id FROM notification_events WHERE processed_at < ${new Date(now - KEEP_EVENTS_MS).toISOString()}::timestamptz LIMIT ${batch})`);
    const deliveries = await db.execute(sql`
      DELETE FROM push_deliveries WHERE id IN (
        SELECT id FROM push_deliveries WHERE created_at < ${new Date(now - KEEP_DELIVERIES_MS).toISOString()}::timestamptz AND status <> 'pending' LIMIT ${batch})`);
    await db
      .update(pushDevices)
      .set({ disabledAt: new Date(), disabledReason: "not_seen" })
      .where(and(isNull(pushDevices.disabledAt), lt(pushDevices.lastSeenAt, new Date(now - DEVICE_STALE_MS))));
    // postgres.js reports affected rows as `count` (node-postgres: `rowCount`).
    const n = (r: unknown) => Number((r as { count?: number | null; rowCount?: number | null }).count ?? (r as { rowCount?: number | null }).rowCount ?? 0);
    return n(inbox) + n(events) + n(deliveries);
  }

  // ── Phones ────────────────────────────────────────────────────────────────

  /** Saves this phone for this login. A phone handed to someone else moves to them. */
  async registerDevice(userId: string, input: { token: string; platform: string; appVersion?: string | null }) {
    if (!isExpoToken(input.token)) throw refuse("BAD_REQUEST", "That is not an Expo push token.");
    await db
      .insert(pushDevices)
      .values({ userId, token: input.token, platform: input.platform, appVersion: input.appVersion ?? null })
      .onConflictDoUpdate({
        target: pushDevices.token,
        set: {
          userId,
          platform: input.platform,
          appVersion: input.appVersion ?? null,
          lastSeenAt: new Date(),
          disabledAt: null,
          disabledReason: null,
        },
      });
    return { ok: true as const };
  }

  /** Sign-out: this phone stops getting this login's pushes. */
  async unregisterDevice(userId: string, token: string) {
    await db
      .update(pushDevices)
      .set({ disabledAt: new Date(), disabledReason: "signed_out" })
      .where(and(eq(pushDevices.token, token), eq(pushDevices.userId, userId)));
    return { ok: true as const };
  }

  // ── Family inbox (one row per child, "seen up to") ────────────────────────

  async familyList(userId: string, studentIds: readonly string[], input: { before?: { updatedAt: string; id: string }; limit?: number }) {
    const limit = Math.min(input.limit ?? 30, 50);
    if (studentIds.length === 0) return { items: [], seenAt: null as string | null, next: null };
    const rows = await db
      .select({
        id: notifications.id,
        studentId: notifications.studentId,
        firstName: students.firstName,
        category: notifications.category,
        kind: notifications.kind,
        count: notifications.count,
        title: notifications.title,
        body: notifications.body,
        link: notifications.link,
        updatedAt: notifications.updatedAt,
      })
      .from(notifications)
      .innerJoin(students, eq(students.id, notifications.studentId))
      .where(
        and(
          eq(notifications.audience, "family"),
          inArray(notifications.studentId, [...studentIds]),
          input.before
            ? or(
                lt(notifications.updatedAt, new Date(input.before.updatedAt)),
                and(eq(notifications.updatedAt, new Date(input.before.updatedAt)), lt(notifications.id, input.before.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(notifications.updatedAt), desc(notifications.id))
      .limit(limit + 1);
    const [seen] = await db.select().from(notificationSeen).where(eq(notificationSeen.userId, userId));
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })),
      seenAt: seen?.seenAt.toISOString() ?? null,
      next: rows.length > limit && last ? { updatedAt: last.updatedAt.toISOString(), id: last.id } : null,
    };
  }

  async familyUnseenCount(userId: string, studentIds: readonly string[]): Promise<number> {
    if (studentIds.length === 0) return 0;
    const [seen] = await db.select().from(notificationSeen).where(eq(notificationSeen.userId, userId));
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(
        db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.audience, "family"),
              inArray(notifications.studentId, [...studentIds]),
              seen ? gt(notifications.updatedAt, seen.seenAt) : undefined,
            ),
          )
          .limit(99)
          .as("unseen"),
      );
    return row?.n ?? 0;
  }

  async familyMarkSeen(userId: string) {
    await db
      .insert(notificationSeen)
      // The database's clock, the same one that stamps notifications.updated_at:
      // an app clock ahead of it would hide rows made just after this.
      .values({ userId, seenAt: sql`now()` })
      .onConflictDoUpdate({ target: notificationSeen.userId, set: { seenAt: sql`now()` } });
    return { ok: true as const };
  }

  // ── Staff inbox (one row per user, read marks) ────────────────────────────

  async staffList(userId: string, input: { before?: { updatedAt: string; id: string }; limit?: number }) {
    const limit = Math.min(input.limit ?? 30, 50);
    const rows = await db
      .select({
        id: notifications.id,
        category: notifications.category,
        kind: notifications.kind,
        count: notifications.count,
        title: notifications.title,
        body: notifications.body,
        link: notifications.link,
        readAt: notifications.readAt,
        updatedAt: notifications.updatedAt,
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.audience, "staff"),
          eq(notifications.userId, userId),
          input.before
            ? or(
                lt(notifications.updatedAt, new Date(input.before.updatedAt)),
                and(eq(notifications.updatedAt, new Date(input.before.updatedAt)), lt(notifications.id, input.before.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(notifications.updatedAt), desc(notifications.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((r) => ({ ...r, readAt: r.readAt?.toISOString() ?? null, updatedAt: r.updatedAt.toISOString() })),
      next: rows.length > limit && last ? { updatedAt: last.updatedAt.toISOString(), id: last.id } : null,
    };
  }

  async staffUnreadCount(userId: string): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(
        db
          .select({ id: notifications.id })
          .from(notifications)
          .where(and(eq(notifications.audience, "staff"), eq(notifications.userId, userId), isNull(notifications.readAt)))
          .limit(99)
          .as("unread"),
      );
    return row?.n ?? 0;
  }

  async staffMarkRead(userId: string, ids: string[]) {
    if (ids.length === 0) return { ok: true as const };
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.audience, "staff"), eq(notifications.userId, userId), inArray(notifications.id, ids), isNull(notifications.readAt)));
    return { ok: true as const };
  }

  async staffMarkAllRead(userId: string) {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.audience, "staff"), eq(notifications.userId, userId), isNull(notifications.readAt)));
    return { ok: true as const };
  }
}

export const notificationService = new NotificationService();
