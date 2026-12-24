import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { organizations, schools } from "./organization";
import { students } from "./people";

/**
 * NOTIFICATIONS — the inbox and Android push (plan of record:
 * .kilo/plans/2026-11-09-notifications.md).
 *
 *   event hook -> notification_events -> tick fan-out -> notifications (inbox)
 *                                                    -> push_deliveries -> Expo
 *
 * Nothing here is history: every table is trimmed by the tick (inbox 3 weeks,
 * events 7 days, deliveries 2 days). Hard rule 2 is about people and money,
 * not about "you have new homework".
 */

/** Doubles as the Android channel id, so a parent can mute one in phone settings. */
export const notificationCategoryEnum = pgEnum("notification_category", [
  "attendance",
  "homework",
  "fees",
  "results",
  "account",
  "school",
  "staff",
]);

export const notificationAudienceEnum = pgEnum("notification_audience", ["family", "staff"]);

export const notificationEventStatusEnum = pgEnum("notification_event_status", [
  "pending",
  "done",
  "cancelled",
  "failed",
]);

export const pushDeliveryStatusEnum = pgEnum("push_delivery_status", [
  // Waiting for its send time (quiet hours hold it here).
  "pending",
  // Expo accepted it; its receipt is not read yet.
  "sent",
  // Expo's receipt says Firebase took it.
  "delivered",
  "failed",
  // Not sent on purpose: sending is off on this server, or access ended.
  "skipped",
]);

/**
 * One row per THING THAT HAPPENED ("Riya marked absent on 20 Dec", "Maths
 * homework given to 7 A"), written by the caller's own transaction. The tick
 * works out who hears about it. `dedupeKey` stops a retried save or a
 * twice-run reminder from notifying twice; null means "no key needed".
 */
export const notificationEvents = pgTable(
  "notification_events",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid().references(() => schools.id),
    kind: varchar({ length: 64 }).notNull(),
    // The child it is about, when there is exactly one.
    studentId: uuid().references(() => students.id),
    // The staff member it is for, when there is exactly one.
    recipientUserId: text().references(() => user.id),
    // The record it is about (a homework, a payment, an exam): a plain id,
    // not a foreign key, because kinds point at different tables.
    sourceId: uuid(),
    params: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    dedupeKey: varchar({ length: 200 }),
    sendAfter: timestamp({ withTimezone: true }).notNull().defaultNow(),
    status: notificationEventStatusEnum().notNull().default("pending"),
    attempts: integer().notNull().default(0),
    lastError: text(),
    processedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notification_events_dedupe_uq").on(t.dedupeKey),
    index("notification_events_due_idx").on(t.sendAfter).where(sql`status = 'pending'`),
    index("notification_events_source_idx").on(t.kind, t.sourceId),
    index("notification_events_processed_idx").on(t.processedAt),
  ],
);

/**
 * The inbox. Family rows are one per CHILD (`studentId`), shared by every
 * login that covers that child, and read with a "seen up to" time
 * (`notification_seen`). Staff rows are one per USER (`userId`) with their
 * own `readAt`. Grouped rows are updated in place: `groupKey` finds today's
 * row, `count` and `items` grow, `updatedAt` moves it to the top.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid().references(() => schools.id),
    audience: notificationAudienceEnum().notNull(),
    studentId: uuid().references(() => students.id),
    userId: text().references(() => user.id),
    category: notificationCategoryEnum().notNull(),
    kind: varchar({ length: 64 }).notNull(),
    groupKey: varchar({ length: 200 }),
    count: integer().notNull().default(1),
    // What the grouped row is made of, so a withdrawn item (homework Undo)
    // can be taken back out: [{ sourceId, label }].
    items: jsonb().$type<{ sourceId: string; label: string; link?: string | null }[]>().notNull().default([]),
    title: varchar({ length: 200 }).notNull(),
    body: varchar({ length: 500 }).notNull(),
    // An app path, e.g. /family/homework/<id>.
    link: varchar({ length: 300 }),
    // Staff only; family rows use notification_seen.
    readAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notifications_student_idx")
      .on(t.studentId, t.updatedAt.desc())
      .where(sql`audience = 'family'`),
    index("notifications_user_idx").on(t.userId, t.updatedAt.desc()).where(sql`audience = 'staff'`),
    uniqueIndex("notifications_family_group_uq")
      .on(t.studentId, t.groupKey)
      .where(sql`audience = 'family' AND group_key IS NOT NULL`),
    uniqueIndex("notifications_staff_group_uq")
      .on(t.userId, t.groupKey)
      .where(sql`audience = 'staff' AND group_key IS NOT NULL`),
    index("notifications_updated_idx").on(t.updatedAt),
  ],
);

/** A family login's "seen up to" time: opening the inbox moves it to now. */
export const notificationSeen = pgTable(
  "notification_seen",
  {
    userId: text()
      .notNull()
      .references(() => user.id),
    seenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId] })],
);

/**
 * A phone that can receive pushes. One token belongs to the LATEST login that
 * registered it (a handed-over phone moves), and sign-out switches it off. Not
 * tied to the session: an expired family session still gets pushes, and the
 * tap leads to sign-in.
 */
export const pushDevices = pgTable(
  "push_devices",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    userId: text()
      .notNull()
      .references(() => user.id),
    token: varchar({ length: 255 }).notNull(),
    platform: varchar({ length: 16 }).notNull(),
    appVersion: varchar({ length: 32 }),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    disabledAt: timestamp({ withTimezone: true }),
    // signed_out | app_removed | moved | not_seen
    disabledReason: varchar({ length: 32 }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("push_devices_token_uq").on(t.token),
    index("push_devices_user_idx").on(t.userId).where(sql`disabled_at IS NULL`),
  ],
);

/** One push to one phone for one inbox row. */
export const pushDeliveries = pgTable(
  "push_deliveries",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    notificationId: uuid()
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    deviceId: uuid()
      .notNull()
      .references(() => pushDevices.id, { onDelete: "cascade" }),
    userId: text().notNull(),
    // Checked again just before sending: access may have ended meanwhile.
    studentId: uuid(),
    category: notificationCategoryEnum().notNull(),
    title: varchar({ length: 200 }).notNull(),
    body: varchar({ length: 500 }).notNull(),
    data: jsonb().$type<Record<string, string>>().notNull().default({}),
    sendAfter: timestamp({ withTimezone: true }).notNull().defaultNow(),
    status: pushDeliveryStatusEnum().notNull().default("pending"),
    ticketId: varchar({ length: 100 }),
    error: varchar({ length: 200 }),
    sentAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("push_deliveries_due_idx").on(t.sendAfter).where(sql`status = 'pending'`),
    index("push_deliveries_receipt_idx").on(t.sentAt).where(sql`status = 'sent'`),
    index("push_deliveries_created_idx").on(t.createdAt),
  ],
);

/**
 * A school's own words for a notification (Settings → Notifications). One row
 * per kind and case ("homework.given" / "many"); no row means the built-in
 * English text. Fill-ins are checked against the kind's list on save, and
 * the text is used at fan-out, so a change reaches the next notification,
 * never ones already sent. Plain settings, not history: Reset deletes the row.
 */
export const notificationTemplates = pgTable(
  "notification_templates",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),
    kind: varchar({ length: 64 }).notNull(),
    textCase: varchar({ length: 32 }).notNull(),
    title: varchar({ length: 200 }).notNull(),
    body: varchar({ length: 500 }).notNull(),
    updatedBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("notification_templates_uq").on(t.schoolId, t.kind, t.textCase)],
);

/**
 * A BRANCH'S OWN WHATSAPP MESSAGES TO PARENTS (Settings → WhatsApp messages,
 * ADR-102). One row per message kind and language; no row means the built-in
 * text in @repo/contracts/parent-messages. mskool sends nothing: this is only
 * the text a staff member's WhatsApp opens with. Reset deletes the row.
 */
export const parentMessageTemplates = pgTable(
  "parent_message_templates",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),
    kind: varchar({ length: 32 }).notNull(),
    language: varchar({ length: 2 }).notNull(),
    body: varchar({ length: 1000 }).notNull(),
    updatedBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("parent_message_templates_uq").on(t.schoolId, t.kind, t.language)],
);
