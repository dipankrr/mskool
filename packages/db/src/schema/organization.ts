import { relations, sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * The tenant. An Organization is a Trust or Society that owns one or more
 * schools — NOT the school itself (ADR-001). Everything else in the system
 * hangs off this, directly or through `schools`.
 */
export const organizations = pgTable(
  "organizations",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),

    name: varchar({ length: 255 }).notNull(),
    // The registered legal entity — "Saraswati Educational Trust". Appears on
    // legal documents, which is why it is distinct from the display name.
    legalName: varchar({ length: 255 }).notNull(),
    // URL-safe tenant identifier. Immutable once issued: it may appear in
    // subdomains and external integrations.
    slug: varchar({ length: 100 }).notNull(),

    registrationNumber: varchar({ length: 100 }),
    panNumber: varchar({ length: 10 }),

    email: varchar({ length: 255 }),
    phone: varchar({ length: 20 }),
    addressLine1: varchar({ length: 255 }),
    addressLine2: varchar({ length: 255 }),
    city: varchar({ length: 100 }),
    state: varchar({ length: 100 }),
    pincode: varchar({ length: 10 }),

    // Never hard-deleted (hard rule 2) — deactivation is a status change, so
    // that historical records keep resolving.
    isActive: boolean().notNull().default(true),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("organizations_slug_uq").on(t.slug)],
);

export const boardTypeEnum = pgEnum("board_type", [
  "cbse",
  "icse",
  "state",
  "ib",
  "unaffiliated",
]);

/**
 * Who adds each new month's dues (ADR-058). Billing creates dues up to the
 * current month either way. `monthly_auto` adds the rest through the API's
 * sweep; `monthly_manual` is "Pause automatic", where staff add them. Creating
 * the whole session is a one-time action, not a mode.
 */
export const feeGenerationModeEnum = pgEnum("fee_generation_mode", [
  "monthly_auto",
  "monthly_manual",
]);

/**
 * A school is a BRANCH under an organization, not a tenant. `schoolId` is the
 * tenancy key on nearly every operational table (hard rule 1).
 *
 * Creating a school MUST also insert its scope_nodes row in the same
 * transaction (hard rule 12) — see SchoolService.
 */
export const schools = pgTable(
  "schools",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),

    name: varchar({ length: 255 }).notNull(),
    // Snapshotted onto certificates and TCs at generation time, never
    // live-joined — a rename must not rewrite documents already issued.
    legalName: varchar({ length: 255 }).notNull(),
    code: varchar({ length: 50 }).notNull(),

    board: boardTypeEnum().notNull().default("cbse"),
    affiliationNumber: varchar({ length: 100 }),
    // Government school code — required for UDISE+ reporting.
    udiseCode: varchar({ length: 20 }),

    email: varchar({ length: 255 }),
    phone: varchar({ length: 20 }),
    addressLine1: varchar({ length: 255 }),
    addressLine2: varchar({ length: 255 }),
    city: varchar({ length: 100 }),
    state: varchar({ length: 100 }),
    pincode: varchar({ length: 10 }),

    principalName: varchar({ length: 255 }),
    establishedOn: date(),
    logoUrl: text(),

    feeGenerationMode: feeGenerationModeEnum().notNull().default("monthly_auto"),

    // ADR-068: whether sections here have a class teacher. Off by default:
    // many schools only use subject teachers, and with this off the class
    // teacher slot and its gap warnings disappear.
    classTeachersEnabled: boolean().notNull().default(false),

    // ADR-078: whether new exams ask for a second person to check marks
    // before Results open. Off by default; each exam can change it.
    checkMarksDefault: boolean().notNull().default(false),

    // Admission numbers. `admissionNumberAuto` off: the admit form leaves the
    // number for the desk to type. On, the next number follows the school's
    // format when `admissionNumberDigits` is set (prefix + zero-padded count,
    // never below `admissionNumberStart`), else it follows the last number
    // typed. A child's number never changes once given.
    admissionNumberAuto: boolean().notNull().default(true),
    admissionNumberPrefix: varchar({ length: 20 }).notNull().default(""),
    admissionNumberDigits: smallint(),
    admissionNumberStart: integer(),

    // Notifications (Settings → Notifications). Bangla dates: the school's OWN
    // notification text writes dates, counts and "and 3 more" in Bangla; the
    // built-in English text is unchanged. Kinds listed in
    // `notificationsOff` are never sent to this branch.
    notificationBanglaDates: boolean().notNull().default(false),
    notificationsOff: text().array().notNull().default(sql`'{}'::text[]`),
    // Night hours: no push between these times, as minutes after midnight in
    // India (ADR-129). The same value twice turns them off.
    notificationNightFrom: smallint().notNull().default(1320),
    notificationNightTo: smallint().notNull().default(420),
    // The language staff WhatsApp parents in, "en" or "bn" (ADR-102).
    parentMessageLanguage: varchar({ length: 2 }).notNull().default("en"),

    // ADR-119: a notice from someone who may write but not publish (a teacher)
    // waits for a principal. Off by default: it goes straight out.
    noticeApproval: boolean().notNull().default(false),

    isActive: boolean().notNull().default(true),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // School codes are unique per org, not globally — two trusts may both
    // have a "MAIN" branch.
    uniqueIndex("schools_org_code_uq").on(t.organizationId, t.code),
    index("schools_org_idx").on(t.organizationId),
  ],
);

export const organizationRelations = relations(organizations, ({ many }) => ({
  schools: many(schools),
}));

export const schoolRelations = relations(schools, ({ one }) => ({
  organization: one(organizations, {
    fields: [schools.organizationId],
    references: [organizations.id],
  }),
}));
