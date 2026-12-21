import {
  academicCalendar,
  attendancePolicies,
  attendanceSummary,
  dailyAttendanceStatus,
  periods,
} from "@repo/db/schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

/**
 * ATTENDANCE — Phase 3. This file grows with the phase: C2 owns the calendar,
 * policy, and period schemas; C5 adds the marking/status/summary shapes.
 *
 * The calendar is attendance-namespaced even though the reference files it
 * under academic structure — its only v1 consumer is marking, and the routers
 * serve it under `attendance.calendar.*`.
 *
 * Same derivation as every contract here: schemas come from the Drizzle table
 * via drizzle-zod, so a column change surfaces as a validation-type error
 * rather than drifting silently (the type chain in AGENTS.md).
 */

/**
 * Drizzle's `date()` yields a `string`, not a `Date` — a calendar date has no
 * time or zone to preserve. Validated as ISO `YYYY-MM-DD`, which is what
 * Postgres accepts and what the client sends. (Shared with term.contract.ts,
 * which owns the rationale.)
 */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.");

/**
 * Drizzle's `time()` also yields a string. Accepted as `HH:MM` or `HH:MM:SS`
 * — Postgres stores both the same way, and a school typing "08:30" should not
 * be forced to pad it. Range-checked here so "25:99" fails with a field-level
 * message rather than a Postgres internal one.
 */
const timeOfDay = z
  .string()
  .regex(
    /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/,
    "Use a 24-hour time: HH:MM or HH:MM:SS.",
  );

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export const calendarDaySelectSchema = createSelectSchema(academicCalendar);
export type CalendarDay = z.infer<typeof calendarDaySelectSchema>;

/**
 * One calendar date, created or overridden. `dayType` and `date` are the
 * identity; `reason` is optional and nullable — omitting it on an override
 * PRESERVES the existing reason (the don't-wipe rule the service implements),
 * sending `null` clears it.
 */
export const upsertCalendarDaySchema = z.object({
  academicYearId: z.uuid(),
  date: isoDate,
  dayType: calendarDaySelectSchema.shape.dayType,
  reason: z.string().min(1).max(255).nullish(),
});
export type UpsertCalendarDayInput = z.infer<typeof upsertCalendarDaySchema>;

/**
 * Weekday convention: 0 = Sunday … 6 = Saturday — JS `Date.getUTCDay()`, so
 * the service's date walk and this input speak the same numbers.
 */
export const weekdaySchema = z.number().int().min(0).max(6);

/**
 * The bulk generator's input: one year plus the days a week is actually in
 * session. `workingWeekdays` is the full set of in-session days; the optional
 * `halfDayWeekdays` SUBSET marks which of those are half days — many Indian
 * schools run Saturday as a half day every week, and generating those as
 * working days would leave ~40 manual edits. Everything NOT in
 * `workingWeekdays` is generated as `weekend`; holidays are then set
 * per-date with `upsertCalendarDay`. At least one working weekday — a
 * school with none is not a school.
 */
export const generateCalendarSchema = z
  .object({
    academicYearId: z.uuid(),
    workingWeekdays: z.array(weekdaySchema).min(1).max(7),
    halfDayWeekdays: z.array(weekdaySchema).max(7).optional(),
    // The school's first day on the app, for a school joining mid-session:
    // earlier days get no row, so they don't count as working days.
    startFrom: isoDate.optional(),
  })
  .refine(
    (v) =>
      !v.halfDayWeekdays ||
      v.halfDayWeekdays.every((day) => v.workingWeekdays.includes(day)),
    {
      message: "Half-day weekdays must be among the working weekdays.",
      path: ["halfDayWeekdays"],
    },
  );
export type GenerateCalendarInput = z.infer<typeof generateCalendarSchema>;

/**
 * A session's normal week (ADR-069): seven entries, index = weekday
 * (0 = Sunday … 6 = Saturday, the same numbers as `weekdaySchema`).
 */
export const weekPatternDaySchema = z.enum(["working", "half_day", "weekend"]);
export const weekPatternSchema = z
  .array(weekPatternDaySchema)
  .length(7)
  .refine((days) => days.some((day) => day !== "weekend"), {
    message: "Pick at least one day the school is open.",
  });
export type WeekPattern = z.infer<typeof weekPatternSchema>;

/** One session, named. The calendar reads that take nothing else. */
export const calendarYearSchema = z.object({ academicYearId: z.uuid() });
export type CalendarYearInput = z.infer<typeof calendarYearSchema>;

/** A from–to run of days with one type and name: a break, an exam week. */
export const calendarEntrySchema = z
  .object({
    from: isoDate,
    to: isoDate,
    dayType: calendarDaySelectSchema.shape.dayType,
    reason: z.string().trim().min(1).max(255).nullish(),
  })
  .refine((v) => v.from <= v.to, { message: "A range must end on or after it starts.", path: ["to"] });
export type CalendarEntryInput = z.infer<typeof calendarEntrySchema>;

/**
 * The guided set-up (ADR-069): the normal week, an optional first day for a
 * school joining mid-session, and the holidays / exam days to lay on top.
 * One call, one transaction.
 */
export const setupCalendarSchema = z.object({
  academicYearId: z.uuid(),
  weekdays: weekPatternSchema,
  startFrom: isoDate.optional(),
  entries: z.array(calendarEntrySchema).max(200),
});
export type SetupCalendarInput = z.infer<typeof setupCalendarSchema>;

/**
 * A new normal week from a date on (ADR-069): "from December, Saturdays are
 * off". Only days that still follow the week change — named entries
 * (holidays, exams, named half days) and days with attendance stay. `dryRun`
 * returns the counts without writing.
 */
export const changePatternSchema = z.object({
  academicYearId: z.uuid(),
  weekdays: weekPatternSchema,
  from: isoDate,
  /** Last day of the change; the end of the session when left out. */
  to: isoDate.optional(),
  dryRun: z.boolean().optional(),
});
export type ChangePatternInput = z.infer<typeof changePatternSchema>;

/** Removes the week structure that starts on `from`; its days go back. */
export const removePatternRangeSchema = z.object({
  academicYearId: z.uuid(),
  from: isoDate,
  dryRun: z.boolean().optional(),
});
export type RemovePatternRangeInput = z.infer<typeof removePatternRangeSchema>;

/** Several dates set to one type and name at once (multi-select, ranges). */
export const setCalendarDaysSchema = z.object({
  academicYearId: z.uuid(),
  dates: z.array(isoDate).min(1).max(370),
  dayType: calendarDaySelectSchema.shape.dayType,
  reason: z.string().trim().min(1).max(255).nullish(),
});
export type SetCalendarDaysInput = z.infer<typeof setCalendarDaysSchema>;

/** Which sections already have attendance on these dates. */
export const calendarUsageSchema = z.object({
  academicYearId: z.uuid(),
  dates: z.array(isoDate).min(1).max(370),
});
export type CalendarUsageInput = z.infer<typeof calendarUsageSchema>;

/** What changing a session's dates would do to its calendar (preview). */
export const sessionDatesPreviewSchema = z.object({
  academicYearId: z.uuid(),
  startDate: isoDate,
  endDate: isoDate,
});
export type SessionDatesPreviewInput = z.infer<typeof sessionDatesPreviewSchema>;

export const listCalendarSchema = z.object({
  academicYearId: z.uuid(),
  month: z.number().int().min(1).max(12).optional(),
});
export type ListCalendarInput = z.infer<typeof listCalendarSchema>;

// ---------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------

export const attendancePolicySelectSchema = createSelectSchema(attendancePolicies);
export type AttendancePolicy = z.infer<typeof attendancePolicySelectSchema>;

/**
 * The school's marking configuration, created on first upsert. `updatedBy`
 * comes from the caller's identity, never the payload.
 *
 * The refine keeps a period-wise school from saving an unusable rule: a
 * `threshold_percentage` policy with no threshold cannot derive a daily
 * status in C5's marking flow. A `daily`-mode school may carry any rule —
 * it is never consulted while mode is daily.
 */
export const upsertPolicySchema = createInsertSchema(attendancePolicies)
  .omit({
    id: true,
    // Both come from the authenticated scope, never from the client.
    organizationId: true,
    schoolId: true,
    updatedBy: true,
    createdAt: true,
    updatedAt: true,
  })
  .refine(
    (v) =>
      v.dailyStatusRule !== "threshold_percentage" ||
      v.thresholdPercentage != null,
    {
      message:
        "A threshold_percentage rule needs a threshold percentage (1-100).",
      path: ["thresholdPercentage"],
    },
  );
export type UpsertPolicyInput = z.infer<typeof upsertPolicySchema>;

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

export const periodSelectSchema = createSelectSchema(periods);
export type Period = z.infer<typeof periodSelectSchema>;

/**
 * A period of ONE section in ONE year. `academicYearId` is in the create
 * input for the same reason it is on the assignment layer: the service
 * verifies it equals the section's own year (the STA year-consistency
 * pattern), so a period can never be filed under a year its section does not
 * belong to.
 */
export const createPeriodSchema = createInsertSchema(periods, {
  name: z.string().min(1).max(50),
  // Every section restarts at Period 1; uniqueness with (section, year) is
  // the database's (`periods_section_year_sequence_uq`), not pre-checked
  // here — a check between our SELECT and our INSERT would still race.
  sequenceNumber: z.number().int().min(1).max(30),
  startTime: timeOfDay.nullish(),
  endTime: timeOfDay.nullish(),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    // The section is addressed by the router as the explicit parent (B5),
    // not carried in the body.
    sectionId: true,
    createdAt: true,
    updatedAt: true,
  })
  .refine(
    (v) => !v.startTime || !v.endTime || v.endTime > v.startTime,
    {
      message: "A period cannot end before it starts.",
      path: ["endTime"],
    },
  );
export type CreatePeriodInput = z.infer<typeof createPeriodSchema>;

/**
 * Rename, re-sequence, re-time, re-point the subject or teacher. The section
 * and year are NOT patchable: moving a period between sections or years would
 * orphan the attendance rows already marked against it. A period in the wrong
 * section is deleted-and-recreated while it is childless.
 */
export const updatePeriodSchema = createInsertSchema(periods, {
  name: z.string().min(1).max(50),
  sequenceNumber: z.number().int().min(1).max(30),
  startTime: timeOfDay.nullish(),
  endTime: timeOfDay.nullish(),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    sectionId: true,
    academicYearId: true,
    createdAt: true,
    updatedAt: true,
  })
  .partial()
  .refine(
    (v) => !v.startTime || !v.endTime || v.endTime > v.startTime,
    {
      message: "A period cannot end before it starts.",
      path: ["endTime"],
    },
  );
export type UpdatePeriodInput = z.infer<typeof updatePeriodSchema>;

// ---------------------------------------------------------------------------
// Marking (C5) — the flow the calendar gates
// ---------------------------------------------------------------------------

export const dailyAttendanceStatusSelectSchema = createSelectSchema(
  dailyAttendanceStatus,
);
export type DailyAttendanceStatus = z.infer<
  typeof dailyAttendanceStatusSelectSchema
>;

/** The five markable statuses — shared by records and the daily layer. */
export const attendanceStatusSchema =
  dailyAttendanceStatusSelectSchema.shape.status;

/**
 * One student's mark. `correctionReason` is the owner's design (ADR-030): the
 * FRONTEND asks for a reason when editing a PAST date and does not ask on
 * same-day marking — the backend stores what it receives and never requires
 * it. An update sent WITHOUT a reason preserves the stored one.
 */
export const attendanceEntrySchema = z.object({
  studentId: z.uuid(),
  status: attendanceStatusSchema,
  correctionReason: z.string().min(1).max(500).optional(),
});
export type AttendanceEntry = z.infer<typeof attendanceEntrySchema>;

/**
 * One marking submission for a section on a date. `periodId` is present only
 * for period-wise schools — a daily-mode school marking with a period named
 * is a service refusal, not a silent reinterpretation. The date must be
 * calendar-valid (working, half day, or exam day): that is the marking
 * gate's job in the service, not a schema rule, because the answer lives in
 * another table.
 */
export const markAttendanceSchema = z.object({
  sectionId: z.uuid(),
  date: isoDate,
  periodId: z.uuid().optional(),
  entries: z.array(attendanceEntrySchema).min(1),
});
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;

// ---------------------------------------------------------------------------
// Attendance before mskool (ADR-087, release 2): a paper register month read
// by the school's own chatbot, or monthly totals typed by hand.
// ---------------------------------------------------------------------------

const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month: YYYY-MM.");

/**
 * One section's month from the paper register, checked on the preview. Marks
 * already in mskool are kept unless `replace` is set. Every date must be a
 * school day of that month inside the session.
 */
export const importRegisterMonthSchema = z.object({
  sectionId: z.uuid(),
  month: monthKey,
  replace: z.boolean().default(false),
  rows: z
    .array(
      z.object({
        studentId: z.uuid(),
        marks: z.array(z.object({ date: isoDate, status: attendanceStatusSchema })).max(31),
      }),
    )
    .min(1)
    .max(200),
});
export type ImportRegisterMonthInput = z.infer<typeof importRegisterMonthSchema>;

export const importRegisterMonthOutputSchema = z.object({
  /** Days written. */
  saved: z.number().int(),
  /** Days that already had a mark and were left as they were. */
  kept: z.number().int(),
});

/** The section's months that totals can fill: before the first day on mskool (or today). */
export const totalsSheetSchema = z.object({ sectionId: z.uuid() });

export const totalsSheetOutputSchema = z.object({
  /** The last day totals can fill. Null when there is no day to fill. */
  lastDay: isoDate.nullable(),
  months: z.array(z.object({ month: monthKey, schoolDays: z.number().int() })),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      months: z.array(
        z.object({
          month: monthKey,
          /** School days they were on the books, up to `lastDay`. */
          days: z.number().int(),
          /** Days already marked or imported, which totals never touch. */
          marked: z.number().int(),
          /** Days already filled from totals, with how many were present. */
          filled: z.number().int(),
          present: z.number().int().nullable(),
        }),
      ),
    }),
  ),
});
export type TotalsSheet = z.infer<typeof totalsSheetOutputSchema>;

/** Days present per student per month; mskool picks which days. */
export const fillFromTotalsSchema = z.object({
  sectionId: z.uuid(),
  rows: z
    .array(z.object({ studentId: z.uuid(), month: monthKey, present: z.number().int().min(0).max(31) }))
    .min(1)
    .max(3000),
});
export type FillFromTotalsInput = z.infer<typeof fillFromTotalsSchema>;

/** Which section's day to read, and which day. */
export const getDailyStatusSchema = z.object({
  sectionId: z.uuid(),
  date: isoDate,
});
export type GetDailyStatusInput = z.infer<typeof getDailyStatusSchema>;

/**
 * A section's authoritative status rows for an inclusive date range. Mark uses
 * it for the recent-day strip and the day picker's marked dates; the Summary
 * student map asks one month at a time. It is a bounded read of the same
 * `daily_attendance_status` layer as `status`, never `attendance_records`.
 * The range is capped at 45 days: the register glance is recent history, and
 * an unbounded request would be a report, which belongs on Summary.
 */
export const getStatusHistorySchema = z
  .object({
    sectionId: z.uuid(),
    fromDate: isoDate,
    toDate: isoDate,
  })
  .refine((v) => v.fromDate <= v.toDate, {
    message: "The history range must start on or before it ends.",
    path: ["toDate"],
  })
  .refine(
    (v) =>
      (Date.parse(`${v.toDate}T00:00:00Z`) -
        Date.parse(`${v.fromDate}T00:00:00Z`)) /
        86_400_000 <=
      45,
    {
      message: "Attendance history is limited to a 45-day range.",
      path: ["fromDate"],
    },
  );
export type GetStatusHistoryInput = z.infer<typeof getStatusHistorySchema>;

/**
 * Which summaries to read. `sectionId` and `studentId` narrow an otherwise
 * school-wide read; the caller's scope narrows it further regardless — the
 * service scopes through the enrollment JOIN, so a section teacher gets her
 * section's students' rows even without naming the section.
 */
export const listSummariesSchema = z.object({
  academicYearId: z.uuid(),
  sectionId: z.uuid().optional(),
  studentId: z.uuid().optional(),
});
export type ListSummariesInput = z.infer<typeof listSummariesSchema>;

export const attendanceSummarySelectSchema = createSelectSchema(attendanceSummary);
export type AttendanceSummary = z.infer<typeof attendanceSummarySelectSchema>;

/** A stored row covers its whole period; `soFar` stops at today. Only when one student is asked for. */
export const attendanceSummaryRowSchema = attendanceSummarySelectSchema.extend({
  soFar: z.object({ workingDays: z.number().int(), percentage: z.string() }).nullable().optional(),
});

// ---------------------------------------------------------------------------
// Office reads for the web desk (ADR-086): who was where on a day, the recent
// trend, and each section month by month. All read the authoritative
// `daily_attendance_status` layer or the counted `attendance_summary` rows,
// never `attendance_records` (hard rule 5).
// ---------------------------------------------------------------------------

const MAX_DAY_LIST_DAYS = 31;

/**
 * Every student's mark for each day in a range — Today's absent list, the
 * printed day lists and the daily absentees report. `awayOnly` drops the
 * students marked present. Capped at 31 days: longer spans are a report the
 * summary rows answer.
 */
export const attendanceDayListSchema = z
  .object({
    academicYearId: z.uuid(),
    from: isoDate,
    to: isoDate,
    awayOnly: z.boolean().optional(),
  })
  .refine((v) => v.from <= v.to, { message: "The range must start on or before it ends.", path: ["to"] })
  .refine(
    (v) =>
      (Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) / 86_400_000 < MAX_DAY_LIST_DAYS,
    { message: "Day lists are limited to 31 days.", path: ["from"] },
  );
export type AttendanceDayListInput = z.infer<typeof attendanceDayListSchema>;

export const attendanceDayListRowSchema = z.object({
  date: isoDate,
  studentId: z.uuid(),
  name: z.string(),
  admissionNumber: z.string(),
  rollNumber: z.string().nullable(),
  classId: z.uuid(),
  className: z.string(),
  sectionId: z.uuid(),
  sectionName: z.string(),
  status: attendanceStatusSchema,
  /**
   * For an absence: how many marked days in a row the student has been
   * absent, ending on this date (1 = only this day). Counted back at most 30
   * days. Null for every other status.
   */
  absentRun: z.number().int().nullable(),
  /** The main parent, for a call or a WhatsApp from the follow-up list (ADR-096). */
  parent: z
    .object({ name: z.string(), phone: z.string().nullable(), whatsapp: z.string().nullable() })
    .nullable(),
});
export type AttendanceDayListRow = z.infer<typeof attendanceDayListRowSchema>;

/** Whole-branch attendance for each marked day, the most recent `days` of them up to `to`. */
export const attendanceTrendSchema = z.object({
  academicYearId: z.uuid(),
  to: isoDate,
  days: z.number().int().min(1).max(30).default(14),
});
export type AttendanceTrendInput = z.infer<typeof attendanceTrendSchema>;

export const attendanceTrendRowSchema = z.object({
  date: isoDate,
  /** Students with a mark that day. */
  marked: z.number().int(),
  /** Marked present, or late where the school counts late as present. */
  attended: z.number().int(),
});
export type AttendanceTrendRow = z.infer<typeof attendanceTrendRowSchema>;

/**
 * Each section's month-by-month figures for a session, over the days marked
 * so far (the stored monthly summaries count the whole month, future days
 * included, so a month in progress would read low).
 */
export const attendanceMonthlySchema = z.object({ academicYearId: z.uuid() });
export type AttendanceMonthlyInput = z.infer<typeof attendanceMonthlySchema>;

export const attendanceMonthlyRowSchema = z.object({
  sectionId: z.uuid(),
  year: z.number().int(),
  month: z.number().int(),
  /** Student-days marked. */
  marked: z.number().int(),
  /** Student-days attended (late counted as the policy says). */
  attended: z.number().int(),
  /** Students in the section below 75% for the month's marked days. */
  below75: z.number().int(),
});
export type AttendanceMonthlyRow = z.infer<typeof attendanceMonthlyRowSchema>;
