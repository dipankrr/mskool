import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { academicYears, classes, sections } from "./academic";
import { user } from "./auth";
import { organizations, schools } from "./organization";
import { students } from "./people";
import { storageObjects } from "./storage";

/**
 * NOTICES (ADR-119): what a school writes to families and staff in its own
 * words. The notice is the record and stays; the inbox row and the push that
 * announce it are the notification system's and are trimmed after 3 weeks.
 *
 * Who a notice reaches is worked out when it is read, from the child's
 * enrolment in the notice's session, so a child admitted in July can read
 * what was sent in April and nothing is copied per child.
 */
export const noticeStatusEnum = pgEnum("notice_status", [
  // Written by someone who needs approval (schools.notice_approval).
  "waiting",
  // Sent back by the approver with a note; the writer can change and resend it.
  "returned",
  // Sent, or going out by itself once `publish_at` comes.
  "live",
  // Taken back. Families and staff no longer see it.
  "taken_back",
]);

export const notices = pgTable(
  "notices",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),
    // The session whose classes it goes to. Empty for a notice to staff only.
    academicYearId: uuid().references(() => academicYears.id),

    // Made by the app once per written notice, so a Send retried on a bad
    // network can never send it twice.
    clientKey: uuid().notNull(),

    // One of NOTICE_TAGS in @repo/contracts; text, so a tag can be added
    // without rebuilding a type.
    tag: varchar({ length: 24 }).notNull(),
    title: varchar({ length: 120 }).notNull(),
    body: text().notNull(),

    toFamilies: boolean().notNull(),
    toStaff: boolean().notNull(),
    // Families of the whole branch; else `notice_targets` says which classes.
    wholeSchool: boolean().notNull(),
    repliesOn: boolean().notNull().default(true),

    status: noticeStatusEnum().notNull(),
    // When it goes (or went) out. Empty: as soon as it is approved.
    publishAt: timestamp({ withTimezone: true }),

    createdBy: text()
      .notNull()
      .references(() => user.id),
    decidedBy: text().references(() => user.id),
    decidedAt: timestamp({ withTimezone: true }),
    returnNote: varchar({ length: 500 }),
    takenBackBy: text().references(() => user.id),
    takenBackAt: timestamp({ withTimezone: true }),
    // Set when the words, tag or files change after it went out.
    editedAt: timestamp({ withTimezone: true }),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("notices_client_key_uq").on(t.organizationId, t.clientKey),
    index("notices_school_idx").on(t.schoolId, t.publishAt.desc()),
    index("notices_year_idx").on(t.academicYearId, t.publishAt.desc()).where(sql`status = 'live' AND to_families`),
    index("notices_author_idx").on(t.createdBy),
    check("notices_someone_chk", sql`${t.toFamilies} OR ${t.toStaff}`),
    check("notices_live_has_time_chk", sql`${t.status} <> 'live' OR ${t.publishAt} IS NOT NULL`),
    check("notices_families_have_year_chk", sql`NOT ${t.toFamilies} OR ${t.academicYearId} IS NOT NULL`),
  ],
);

/** A class or one section of it. `classId` is always filled, so a class filter needs no join. */
export const noticeTargets = pgTable(
  "notice_targets",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    noticeId: uuid()
      .notNull()
      .references(() => notices.id, { onDelete: "cascade" }),
    classId: uuid()
      .notNull()
      .references(() => classes.id),
    sectionId: uuid().references(() => sections.id),
  },
  (t) => [
    uniqueIndex("notice_targets_class_uq").on(t.noticeId, t.classId).where(sql`section_id IS NULL`),
    uniqueIndex("notice_targets_section_uq").on(t.noticeId, t.sectionId).where(sql`section_id IS NOT NULL`),
    index("notice_targets_class_idx").on(t.classId),
    index("notice_targets_section_idx").on(t.sectionId),
  ],
);

/** Photos and PDFs on a notice, in the order the writer put them. */
export const noticeFiles = pgTable(
  "notice_files",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    noticeId: uuid()
      .notNull()
      .references(() => notices.id, { onDelete: "cascade" }),
    objectId: uuid()
      .notNull()
      .references(() => storageObjects.id, { onDelete: "restrict" }),
    name: varchar({ length: 160 }).notNull(),
    position: smallint().notNull(),
  },
  (t) => [
    uniqueIndex("notice_files_object_uq").on(t.objectId),
    index("notice_files_notice_idx").on(t.noticeId),
  ],
);

/**
 * One private conversation about a notice: a child's family with the school
 * (`studentId`, shared by every login of that child), or one staff member
 * with the school (`userId`). Nobody else who got the notice can see it.
 */
export const noticeThreads = pgTable(
  "notice_threads",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    noticeId: uuid()
      .notNull()
      .references(() => notices.id, { onDelete: "cascade" }),
    studentId: uuid().references(() => students.id),
    userId: text().references(() => user.id),
    lastMessageAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // The last word is theirs: the school still has to look at it.
    needsAnswer: boolean().notNull().default(true),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notice_threads_student_uq").on(t.noticeId, t.studentId).where(sql`student_id IS NOT NULL`),
    uniqueIndex("notice_threads_user_uq").on(t.noticeId, t.userId).where(sql`user_id IS NOT NULL`),
    index("notice_threads_student_idx").on(t.studentId),
    check("notice_threads_one_side_chk", sql`(${t.studentId} IS NULL) <> (${t.userId} IS NULL)`),
  ],
);

export const noticeMessages = pgTable(
  "notice_messages",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    threadId: uuid()
      .notNull()
      .references(() => noticeThreads.id, { onDelete: "cascade" }),
    // Same purpose as notices.client_key: one message per tap on Send.
    clientKey: uuid().notNull(),
    fromSchool: boolean().notNull(),
    authorUserId: text()
      .notNull()
      .references(() => user.id),
    body: varchar({ length: 1000 }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notice_messages_client_key_uq").on(t.threadId, t.clientKey),
    index("notice_messages_thread_idx").on(t.threadId, t.createdAt),
  ],
);
