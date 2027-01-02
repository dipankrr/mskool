import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { organizations, schools } from "./organization";
import { staff } from "./people";

/**
 * STAFF ATTENDANCE (ADR-089): who came to work, who was on leave, and which
 * days were working days for them.
 *
 * Only FACTS are stored: a mark somebody made, a leave somebody recorded, a
 * day the office changed, a working week from a date. Everything else (a day
 * off, "not marked", paid or unpaid leave, days left) is worked out from these
 * when it is read, in `staff-attendance-maths.ts`. So a holiday added late
 * corrects every page at once and there is nothing to recount.
 *
 * Nothing here is student attendance, and nothing here changes it.
 */
const stamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
const tenant = {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  organizationId: uuid()
    .notNull()
    .references(() => organizations.id),
  schoolId: uuid()
    .notNull()
    .references(() => schools.id),
};

export const staffGroupEnum = pgEnum("staff_group", ["teaching", "office"]);
export const staffMarkStatusEnum = pgEnum("staff_mark_status", ["present", "late", "absent", "on_duty", "worked_off"]);
/** What someone gets for working on a day off. */
export const dayOffChoiceEnum = pgEnum("staff_day_off_choice", ["pay", "off", "note"]);
export const leaveHalfEnum = pgEnum("staff_leave_half", ["first", "second"]);
export const leaveTypeKindEnum = pgEnum("staff_leave_type_kind", ["normal", "earned", "unpaid"]);
/** Which days off inside a leave are counted as leave. */
export const leaveDaysOffEnum = pgEnum("staff_leave_days_off", ["none", "inside", "all"]);

/** Off: the office marks everyone. Auto: a check-in counts by itself. Office: it counts once the office approves it. */
export const checkInWayEnum = pgEnum("staff_check_in_way", ["off", "auto", "office"]);
/**
 * counted: saved by itself. waiting: the office has to answer. approved,
 * refused: its answer. noted: the office had already marked the day, or marked
 * it while this waited, so the time is only shown.
 */
export const checkInStateEnum = pgEnum("staff_check_in_state", ["counted", "waiting", "approved", "refused", "noted"]);

/** What said when someone was due (ADR-137): their own time, the timetable, or their group's time. */
export const staffStartFromEnum = pgEnum("staff_start_from", ["own", "timetable", "group"]);
/** Start times by weekday, "HH:MM", 0 = Sunday. Null in a day = the usual time. */
type DayStarts = (string | null)[];

/** One row per branch once staff attendance is started. No row means not started. */
export const staffAttendanceSettings = pgTable(
  "staff_attendance_settings",
  {
    ...tenant,
    /** Days before this are blank, never absent. */
    startsOn: date().notNull(),
    /** "Sandwich leave": count the days off in the middle of a leave. New leaves only. */
    countDaysOffInLeave: boolean().notNull().default(false),
    /** What "worked on a day off" starts as. */
    dayOffChoice: dayOffChoiceEnum().notNull().default("pay"),
    startedBy: text().references(() => user.id),
    /** Staff checking in on their own phone (rules K1 to K20). */
    checkInWay: checkInWayEnum().notNull().default("off"),
    /** The day it was last turned on. Days before it are marked by the office alone. */
    checkInSince: date(),
    placeLat: doublePrecision(),
    placeLng: doublePrecision(),
    /** Metres around the place that count as being at school. */
    placeRadius: integer().notNull().default(150),
    teachingStartsAt: time().notNull().default("09:00"),
    officeStartsAt: time().notNull().default("09:00"),
    /** Weekdays that start at another time. Null = every day the same. */
    teachingDayStarts: jsonb().$type<DayStarts>(),
    officeDayStarts: jsonb().$type<DayStarts>(),
    /** Teachers are due when the shift they teach in starts, from the running timetable. */
    teachersFromTimetable: boolean().notNull().default(true),
    /** Minutes after the start that still count as on time. */
    spareMinutes: integer().notNull().default(10),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_attendance_settings_school_uq").on(t.schoolId),
    index("staff_attendance_settings_org_idx").on(t.organizationId),
    check("staff_attendance_settings_place", sql`${t.checkInWay} = 'off' or (${t.placeLat} is not null and ${t.placeLng} is not null)`),
    check("staff_attendance_settings_radius", sql`${t.placeRadius} between 50 and 1000`),
    check("staff_attendance_settings_spare", sql`${t.spareMinutes} between 0 and 120`),
  ],
);

/**
 * A group's working week from a date on. Seven entries, index 0 = Sunday. A new
 * week never rewrites the days before it.
 */
export const staffGroupWeeks = pgTable(
  "staff_group_weeks",
  {
    ...tenant,
    group: staffGroupEnum().notNull(),
    effectiveFrom: date().notNull(),
    weekdays: boolean().array().notNull(),
    setBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_group_weeks_school_group_from_uq").on(t.schoolId, t.group, t.effectiveFrom),
    index("staff_group_weeks_org_idx").on(t.organizationId),
    check("staff_group_weeks_seven", sql`cardinality(${t.weekdays}) = 7`),
  ],
);

/**
 * How one person differs, from a date on: the group they are in (null = from
 * "Teaches classes"), their own working week (null = their group's) and their
 * own start times.
 */
export const staffWorkProfiles = pgTable(
  "staff_work_profiles",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    effectiveFrom: date().notNull(),
    group: staffGroupEnum(),
    weekdays: boolean().array(),
    /** When they are due, for the days that differ from everyone else's. */
    starts: jsonb().$type<DayStarts>(),
    setBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_work_profiles_staff_from_uq").on(t.staffId, t.effectiveFrom),
    index("staff_work_profiles_school_idx").on(t.schoolId),
    index("staff_work_profiles_org_idx").on(t.organizationId),
    check("staff_work_profiles_seven", sql`${t.weekdays} is null or cardinality(${t.weekdays}) = 7`),
  ],
);

/** A date the office decided for a group, on top of the school calendar. `removedAt` set = back to normal. */
export const staffCalendarChanges = pgTable(
  "staff_calendar_changes",
  {
    ...tenant,
    date: date().notNull(),
    group: staffGroupEnum().notNull(),
    working: boolean().notNull(),
    name: varchar({ length: 100 }),
    setBy: text().references(() => user.id),
    removedAt: timestamp({ withTimezone: true }),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_calendar_changes_live_uq")
      .on(t.schoolId, t.date, t.group)
      .where(sql`${t.removedAt} is null`),
    index("staff_calendar_changes_org_idx").on(t.organizationId),
  ],
);

/** The current mark for one person on one date. `status` null = the mark was taken back. */
export const staffAttendanceMarks = pgTable(
  "staff_attendance_marks",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    date: date().notNull(),
    status: staffMarkStatusEnum(),
    lateMinutes: integer(),
    dayOffChoice: dayOffChoiceEnum(),
    markedBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    // One per person per date in the whole organisation, so someone who moves
    // branch is never marked twice for one day.
    uniqueIndex("staff_attendance_marks_staff_date_uq").on(t.staffId, t.date),
    index("staff_attendance_marks_school_date_idx").on(t.schoolId, t.date),
    index("staff_attendance_marks_org_idx").on(t.organizationId),
    check("staff_attendance_marks_minutes", sql`${t.lateMinutes} is null or (${t.lateMinutes} between 1 and 600 and ${t.status} = 'late')`),
    check("staff_attendance_marks_choice", sql`(${t.status} = 'worked_off') is not true or ${t.dayOffChoice} is not null`),
  ],
);

/** Every mark ever saved, oldest kept. Rows are only added. */
export const staffAttendanceHistory = pgTable(
  "staff_attendance_history",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    date: date().notNull(),
    status: staffMarkStatusEnum(),
    lateMinutes: integer(),
    dayOffChoice: dayOffChoiceEnum(),
    markedBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("staff_attendance_history_staff_date_idx").on(t.staffId, t.date),
    index("staff_attendance_history_school_idx").on(t.schoolId),
    index("staff_attendance_history_org_idx").on(t.organizationId),
  ],
);

export const staffLeaveTypes = pgTable(
  "staff_leave_types",
  {
    ...tenant,
    name: varchar({ length: 40 }).notNull(),
    kind: leaveTypeKindEnum().notNull().default("normal"),
    /** Days for a full leave year, April to March. Null = no limit. */
    daysPerYear: numeric({ precision: 5, scale: 1 }),
    halfDays: boolean().notNull().default(true),
    /** Long leave (maternity): every calendar day counts, days off too. */
    everyDay: boolean().notNull().default(false),
    /** Unused days carried into the next leave year, at most. */
    carryLimit: numeric({ precision: 5, scale: 1 }).notNull().default("0"),
    position: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_leave_types_school_name_uq")
      .on(t.schoolId, sql`lower(${t.name})`)
      .where(sql`${t.archivedAt} is null`),
    index("staff_leave_types_org_idx").on(t.organizationId),
    check("staff_leave_types_days", sql`${t.daysPerYear} is null or ${t.daysPerYear} between 0 and 366`),
  ],
);

/**
 * A leave. A change cancels the row and writes a new one, so the history of a
 * leave is its rows. How it is counted is fixed when it is recorded.
 */
export const staffLeaves = pgTable(
  "staff_leaves",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    typeId: uuid()
      .notNull()
      .references(() => staffLeaveTypes.id),
    fromDate: date().notNull(),
    toDate: date().notNull(),
    /** Set for a half day: which half they are away. One date only. */
    half: leaveHalfEnum(),
    daysOff: leaveDaysOffEnum().notNull().default("none"),
    note: varchar({ length: 255 }),
    createdBy: text().references(() => user.id),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelledBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    index("staff_leaves_staff_idx").on(t.staffId, t.fromDate),
    index("staff_leaves_school_idx").on(t.schoolId, t.fromDate),
    index("staff_leaves_org_idx").on(t.organizationId),
    check("staff_leaves_dates", sql`${t.toDate} >= ${t.fromDate}`),
    check("staff_leaves_half_one_day", sql`${t.half} is null or ${t.fromDate} = ${t.toDate}`),
  ],
);

/** One person's own figures for a type in one leave year: days already taken before mskool, or days of their own. */
export const staffLeaveBalances = pgTable(
  "staff_leave_balances",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    typeId: uuid()
      .notNull()
      .references(() => staffLeaveTypes.id),
    /** The year April starts in. */
    leaveYear: integer().notNull(),
    takenBefore: numeric({ precision: 5, scale: 1 }).notNull().default("0"),
    /** Replaces the type's days for this person and year. Null = the type's, less if they joined part-way. */
    allowance: numeric({ precision: 5, scale: 1 }),
    setBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_leave_balances_uq").on(t.staffId, t.typeId, t.leaveYear),
    index("staff_leave_balances_school_idx").on(t.schoolId),
    index("staff_leave_balances_org_idx").on(t.organizationId),
  ],
);

/**
 * Somebody tapped "I'm here". The time, how far from the school and which phone
 * are kept; where they were is not. A check-in is never edited, only answered.
 * The mark it leads to is an ordinary one in `staff_attendance_marks`.
 */
export const staffCheckIns = pgTable(
  "staff_check_ins",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    date: date().notNull(),
    /** When they tapped: the server's clock, or the phone's for one sent later. */
    tappedAt: timestamp({ withTimezone: true }).notNull(),
    /** One id per tap, so a retry on a bad network is one check-in. */
    tapId: uuid().notNull(),
    distance: integer().notNull(),
    accuracy: integer().notNull(),
    phoneId: varchar({ length: 64 }).notNull(),
    phoneName: varchar({ length: 80 }),
    /** Somebody else's phone, when it is one the school already knows. */
    phoneOwnerId: uuid().references(() => staff.id),
    /** Why the office has to look at it. Empty = nothing is odd. */
    reasons: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    note: varchar({ length: 255 }),
    lateMinutes: integer(),
    /** When they were due, and what said so, as it stood at the tap. */
    startsAt: time(),
    startsFrom: staffStartFromEnum(),
    state: checkInStateEnum().notNull(),
    decidedBy: text().references(() => user.id),
    decidedAt: timestamp({ withTimezone: true }),
    refusal: varchar({ length: 255 }),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_check_ins_tap_uq").on(t.tapId),
    // After a no they may try again; otherwise one a day.
    uniqueIndex("staff_check_ins_live_uq")
      .on(t.staffId, t.date)
      .where(sql`${t.state} <> 'refused'`),
    index("staff_check_ins_school_date_idx").on(t.schoolId, t.date),
    index("staff_check_ins_waiting_idx")
      .on(t.schoolId)
      .where(sql`${t.state} = 'waiting'`),
    index("staff_check_ins_org_idx").on(t.organizationId),
  ],
);

/** The one phone each person checks in from (K6). A new one replaces it when the office approves it. */
export const staffPhones = pgTable(
  "staff_phones",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    phoneId: varchar({ length: 64 }).notNull(),
    phoneName: varchar({ length: 80 }),
    replacedAt: timestamp({ withTimezone: true }),
    ...stamps,
  },
  (t) => [
    uniqueIndex("staff_phones_live_uq")
      .on(t.staffId)
      .where(sql`${t.replacedAt} is null`),
    index("staff_phones_phone_idx").on(t.organizationId, t.phoneId),
  ],
);
