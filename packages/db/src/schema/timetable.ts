import { sql } from "drizzle-orm";
import { check, date, index, integer, jsonb, pgEnum, pgTable, smallint, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { academicYears, sections, subjects } from "./academic";
import { user } from "./auth";
import { organizations, schools } from "./organization";
import { staff } from "./people";

/**
 * TIMETABLE (ADR-104). A branch's session has one draft and any number of
 * published versions. Publishing copies the draft whole, so what ran in
 * September stays answerable and a new timetable can wait for its date.
 *
 * The version that runs on a day is the published one with the latest
 * `effective_from` on or before it (the later `published_at` wins a tie).
 */
export const timetableStatusEnum = pgEnum("timetable_status", ["draft", "published"]);

/** Mirrors `TimetableSetup` in "@repo/contracts/timetable", which is the shape's one writer. */
type Day = { start: number; rows: ({ k: "P"; min: number } | { k: "B"; name: string; min: number })[] };
export type TimetableSetupJson = {
  timings: { id: string; name: string; days: (Day | null)[] }[];
  sectionTimings: Record<string, string>;
  exceptions: { sectionId: string; weekday: number; day: Day | null }[];
  groups: { id: string; sectionIds: string[]; from: string; to: string }[];
};

export const timetables = pgTable(
  "timetables",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid().notNull().references(() => organizations.id),
    schoolId: uuid().notNull().references(() => schools.id),
    academicYearId: uuid().notNull().references(() => academicYears.id),
    status: timetableStatusEnum().notNull(),
    /** School timings, one section's own days, and sections that sit together. */
    setup: jsonb().$type<TimetableSetupJson>().notNull(),
    /**
     * Draft: goes up with every save, and a save names the one it was made on.
     * Published: the draft's revision it was copied from.
     */
    revision: integer().notNull().default(0),
    /** Draft only: the revision last published, so "not published" can be shown. */
    publishedRevision: integer(),
    /** Draft only: the last save's id, so its retry after a lost reply succeeds. */
    lastSaveId: uuid(),
    effectiveFrom: date(),
    publishedAt: timestamp({ withTimezone: true }),
    publishedBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("timetables_one_draft_uq").on(t.schoolId, t.academicYearId).where(sql`${t.status} = 'draft'`),
    index("timetables_running_idx").on(t.schoolId, t.academicYearId, t.effectiveFrom).where(sql`${t.status} = 'published'`),
    index("timetables_org_idx").on(t.organizationId),
    check("timetables_published_has_date", sql`(${t.status} = 'published') = (${t.effectiveFrom} IS NOT NULL AND ${t.publishedAt} IS NOT NULL)`),
  ],
);

/** One cell of one version's grid. Weekday 0 is Monday; period 0 is P1. */
export const timetableLessons = pgTable(
  "timetable_lessons",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid().notNull().references(() => organizations.id),
    schoolId: uuid().notNull().references(() => schools.id),
    timetableId: uuid().notNull().references(() => timetables.id, { onDelete: "cascade" }),
    /** Whose grid: a section, or a group in `setup.groups` (sections sitting together). */
    sectionId: uuid().references(() => sections.id),
    groupId: uuid(),
    weekday: smallint().notNull(),
    period: smallint().notNull(),
    subjectId: uuid().references(() => subjects.id),
    label: varchar({ length: 40 }),
    staffId: uuid().references(() => staff.id),
    staff2Id: uuid().references(() => staff.id),
    /** Shared by lessons of different sections that are one lesson. */
    jointId: uuid(),
  },
  (t) => [
    uniqueIndex("timetable_lessons_section_cell_uq").on(t.timetableId, t.sectionId, t.weekday, t.period).where(sql`${t.sectionId} IS NOT NULL`),
    uniqueIndex("timetable_lessons_group_cell_uq").on(t.timetableId, t.groupId, t.weekday, t.period).where(sql`${t.groupId} IS NOT NULL`),
    index("timetable_lessons_staff_idx").on(t.staffId),
    index("timetable_lessons_staff2_idx").on(t.staff2Id),
    index("timetable_lessons_section_idx").on(t.sectionId),
    index("timetable_lessons_school_idx").on(t.schoolId),
    index("timetable_lessons_org_idx").on(t.organizationId),
    check("timetable_lessons_one_owner", sql`(${t.sectionId} IS NULL) <> (${t.groupId} IS NULL)`),
    check("timetable_lessons_subject_or_label", sql`(${t.subjectId} IS NULL) <> (${t.label} IS NULL)`),
    check("timetable_lessons_cell", sql`${t.weekday} BETWEEN 0 AND 6 AND ${t.period} BETWEEN 0 AND 23`),
  ],
);

/**
 * ONE-DAY COVER (ADR-109): who takes one period on one date in place of the
 * teacher who is away. Laid over the running timetable when a day is read;
 * the timetable never changes. The rows go when their session closes.
 */
export const timetableCovers = pgTable(
  "timetable_covers",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid().notNull().references(() => organizations.id),
    schoolId: uuid().notNull().references(() => schools.id),
    academicYearId: uuid().notNull().references(() => academicYears.id),
    date: date().notNull(),
    /** Whose grid, as in the timetable: a section, or a group sitting together (which has no table). */
    ownerId: uuid().notNull(),
    period: smallint().notNull(),
    awayStaffId: uuid().notNull().references(() => staff.id, { onDelete: "cascade" }),
    staffId: uuid().notNull().references(() => staff.id, { onDelete: "cascade" }),
    createdBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("timetable_covers_lesson_uq").on(t.schoolId, t.date, t.ownerId, t.period, t.awayStaffId),
    index("timetable_covers_org_idx").on(t.organizationId),
    index("timetable_covers_year_idx").on(t.academicYearId),
    index("timetable_covers_staff_idx").on(t.staffId),
    index("timetable_covers_away_idx").on(t.awayStaffId),
    check("timetable_covers_someone_else", sql`${t.staffId} <> ${t.awayStaffId}`),
    check("timetable_covers_period", sql`${t.period} BETWEEN 0 AND 23`),
  ],
);
