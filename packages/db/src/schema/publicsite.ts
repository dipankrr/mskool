import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { organizations } from "./organization";
import { storageObjects } from "./storage";

/**
 * The public website of an organization, served at `{org-slug}.mskool.in`.
 * ADR-041: the tenant owns the site (ADR-001); a school is CONTENT inside it
 * (the campuses section), never a site of its own.
 *
 * Content shape (sections, blocks, theme) is defined and validated by
 * `@repo/contracts` (public_site.contract) — this column stays jsonb because
 * the schema dependency must flow db → contracts, never backwards.
 *
 * The draft/published split is the public-side analogue of hard rule 8: the
 * anonymous visitor reads `published_content` ONLY, and publish REPLACES it
 * wholesale from the draft, so a half-edited state is unrepresentable on the
 * public path.
 */
export const orgPublicSites = pgTable(
  "org_public_sites",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),

    // Which stock preset renders this site ("ujjwal-kids" is the first).
    // Presets are code-side defaults; the row carries the org's own content
    // and theme overrides.
    preset: varchar({ length: 50 }).notNull().default("ujjwal-kids"),

    // The template version stamped at creation. Template updates are offered
    // to existing rows opt-in (never automatic) by comparing this with the
    // catalog — a new sample section must never rewrite a school's words.
    presetVersion: integer().notNull().default(1),

    // What the staff editor edits. { theme, sections: [{key, content}] }.
    draftContent: jsonb().notNull(),
    // What `{slug}.mskool.in` serves. Null until the first publish — an
    // unpublished site is not reachable on the public host at all.
    publishedContent: jsonb(),
    publishedAt: timestamp({ withTimezone: true }),

    // Never hard-deleted (hard rule 2): taking a site down is
    // isActive=false, and the public host answers "site not found".
    isActive: boolean().notNull().default(true),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // One site per organization — the subdomain namespace is the org slug.
    uniqueIndex("org_public_sites_org_uq").on(t.organizationId),
  ],
);

/**
 * The images a site uses (ADR-063). Content keeps them as `storage:{id}`
 * tokens inside JSON, which a foreign key cannot see; this table is what lets
 * the database refuse to delete a file the draft or the published site still
 * uses. The site service keeps it in step on every save and publish.
 */
export const publicSiteMedia = pgTable(
  "public_site_media",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    siteId: uuid()
      .notNull()
      .references(() => orgPublicSites.id),
    objectId: uuid()
      .notNull()
      .references(() => storageObjects.id, { onDelete: "restrict" }),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("public_site_media_uq").on(t.siteId, t.objectId),
    index("public_site_media_object_idx").on(t.objectId),
  ],
);

export const siteEnquiryStatusEnum = pgEnum("site_enquiry_status", [
  "new",
  "contacted",
  "visited",
  "admitted",
  "closed",
]);

/**
 * Admission enquiries sent from the school's website (ADR-101). Written by an
 * anonymous visitor, so nothing here is trusted and nothing links to a
 * student: a child becomes a student only through the admission form. Never
 * hard-deleted; a finished one is `closed`.
 */
export const siteEnquiries = pgTable(
  "site_enquiries",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    siteId: uuid()
      .notNull()
      .references(() => orgPublicSites.id),

    parentName: varchar({ length: 120 }).notNull(),
    // Ten digits, already checked.
    phone: varchar({ length: 20 }).notNull(),
    childName: varchar({ length: 120 }),
    // What the visitor picked or typed. Free text: it is not a class id.
    className: varchar({ length: 60 }),
    message: varchar({ length: 1000 }),

    status: siteEnquiryStatusEnum().notNull().default("new"),
    note: varchar({ length: 1000 }),
    updatedBy: text().references(() => user.id),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("site_enquiries_org_idx").on(t.organizationId, t.createdAt),
    index("site_enquiries_phone_idx").on(t.organizationId, t.phone, t.createdAt),
  ],
);
