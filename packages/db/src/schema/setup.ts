import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { academicYears } from "./academic";
import { user } from "./auth";
import { organizations, schools } from "./organization";

/**
 * SCHOOL SETUP (ADR-087). The setup hub works out almost everything from real
 * data (a class with no fee plan, no teachers yet…). Only two things cannot be
 * read back from the school's records, so they live here:
 *
 * - the day-one answers (does anyone owe money from before mskool, were fees
 *   already collected, what happens to attendance before the first day), which
 *   decide which mid-year steps the hub shows;
 * - steps the school skipped on purpose ("we don't run a bus").
 */
export type SetupAnswers = {
  oldDues?: "yes" | "no" | "unsure";
  feesCollected?: "yes" | "no";
  paidAhead?: "yes" | "no";
  attendanceBefore?: "import" | "totals" | "leave" | "later" | "mark";
  examHeld?: "yes" | "no";
  termOneMarks?: "now" | "later" | "never";
  template?: string;
};

export const schoolSetup = pgTable(
  "school_setup",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),
    // The session the answers were given for.
    academicYearId: uuid().references(() => academicYears.id),
    answers: jsonb().$type<SetupAnswers>().notNull().default({}),
    // The first-login questions were answered (the hub replaces them after this).
    answeredAt: timestamp({ withTimezone: true }),
    answeredBy: text().references(() => user.id),
    // The admin hid setup from the sidebar.
    hiddenAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("school_setup_school_uq").on(t.schoolId), index("school_setup_org_idx").on(t.organizationId)],
);

/** A setup step the school marked "not something we do". Undo deletes the row. */
export const setupStepSkips = pgTable(
  "setup_step_skips",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),
    // The session it was skipped in: next year's terms and plans are asked again.
    academicYearId: uuid().references(() => academicYears.id),
    step: varchar({ length: 60 }).notNull(),
    reason: varchar({ length: 255 }),
    skippedBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("setup_step_skips_school_step_uq").on(t.schoolId, t.step)],
);
