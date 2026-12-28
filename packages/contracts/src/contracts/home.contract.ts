import { z } from "zod";

/**
 * STAFF HOME READS (ADR-072). Home is put together from the caller's
 * assignments, permissions and scope; these are the three reads that no other
 * screen already had. Everything else on Home reuses an existing read.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const calendarDayKindSchema = z.enum(["working", "holiday", "half_day", "weekend", "exam_day"]);
export type CalendarDayKind = z.infer<typeof calendarDayKindSchema>;

// ---------------------------------------------------------------------------
// home.attendanceToday
// ---------------------------------------------------------------------------

export const homeAttendanceTodayInputSchema = z.object({
  academicYearId: z.uuid(),
  /** The day to read, in the school's time (IST). */
  date: isoDate,
});
export type HomeAttendanceTodayInput = z.infer<typeof homeAttendanceTodayInputSchema>;

export const homeSectionDaySchema = z.object({
  sectionId: z.uuid(),
  sectionName: z.string(),
  classId: z.uuid(),
  className: z.string(),
  /** Students enrolled in the section this session (admitted, studying). */
  students: z.number().int(),
  /** Students with a status for the day. 0 = not marked. */
  marked: z.number().int(),
  /** Present, late or half day. */
  present: z.number().int(),
  /** The day's marks by status. All zero while unmarked. */
  counts: z.object({
    present: z.number().int(),
    late: z.number().int(),
    absent: z.number().int(),
    onLeave: z.number().int(),
    halfDay: z.number().int(),
  }),
  /** Who first marked this section today, and when. Null while unmarked. */
  markedBy: z.object({ userId: z.string(), name: z.string(), at: z.string() }).nullable(),
  /** The caller may mark it that day (ADR-105). */
  canMark: z.boolean(),
  /** It is the caller's own job that day, not only something they may do. */
  mine: z.boolean(),
  /** Someone else named for the day, else whoever the school's choice gives. */
  markers: z.array(z.string()),
  /** The names in `markers` are someone else named for the day. */
  covered: z.boolean(),
});
export type HomeSectionDay = z.infer<typeof homeSectionDaySchema>;

export const homeAttendanceTodaySchema = z.object({
  date: isoDate,
  /** What the calendar says today is; null when the day isn't on it. */
  day: z
    .object({
      kind: calendarDayKindSchema,
      reason: z.string().nullable(),
      /** The day is before the school's first day here, or after the session: nobody is waiting to be marked. */
      outside: z.object({ when: z.enum(["before", "after"]), day: isoDate }).optional(),
    })
    .nullable(),
  /** True when one of the caller's grants covers the whole branch. */
  wholeSchool: z.boolean(),
  sections: z.array(homeSectionDaySchema),
  /** The next days that aren't ordinary school days, up to 30 days ahead. */
  upcoming: z.array(z.object({ date: isoDate, kind: calendarDayKindSchema, reason: z.string().nullable() })),
});
export type HomeAttendanceToday = z.infer<typeof homeAttendanceTodaySchema>;

// ---------------------------------------------------------------------------
// home.myPapers
// ---------------------------------------------------------------------------

export const homeMyPapersInputSchema = z.object({
  organizationId: z.uuid(),
  schoolId: z.uuid(),
  date: isoDate,
});
export type HomeMyPapersInput = z.infer<typeof homeMyPapersInputSchema>;

export const homePaperSchema = z.object({
  examId: z.uuid(),
  examName: z.string(),
  scheduleId: z.uuid(),
  sectionId: z.uuid(),
  sectionName: z.string(),
  className: z.string(),
  subjectId: z.uuid(),
  subjectName: z.string(),
  examDate: isoDate,
  /** Students in the section who sit this paper. */
  students: z.number().int(),
  /** Of those, how many have every part of the paper entered. */
  entered: z.number().int(),
});
export type HomePaper = z.infer<typeof homePaperSchema>;

export const homeMyPapersSchema = z.object({
  /** Papers of exams open for marks, on the caller's own subject pairs. */
  open: z.array(homePaperSchema),
  /** The caller's papers still to be sat, from the date sheet, next 30 days. */
  upcoming: z.array(
    z.object({
      examName: z.string(),
      examDate: isoDate,
      sectionName: z.string(),
      className: z.string(),
      subjectName: z.string(),
    }),
  ),
});
export type HomeMyPapers = z.infer<typeof homeMyPapersSchema>;

// ---------------------------------------------------------------------------
// home.org — the All branches view
// ---------------------------------------------------------------------------

export const homeOrgInputSchema = z.object({ date: isoDate });
export type HomeOrgInput = z.infer<typeof homeOrgInputSchema>;

export const homeBranchSchema = z.object({
  schoolId: z.uuid(),
  name: z.string(),
  /** The branch's running session; branches can run different sessions. */
  session: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** Each part is null when the caller may not read it at this branch. */
  students: z.number().int().nullable(),
  attendance: z
    .object({
      present: z.number().int(),
      marked: z.number().int(),
      sectionsMarked: z.number().int(),
      sections: z.number().int(),
    })
    .nullable(),
  fees: z
    .object({
      collectedToday: z.string(),
      receiptsToday: z.number().int(),
      collectedThisMonth: z.string(),
      billedThisMonth: z.string(),
      paidOnThisMonth: z.string(),
    })
    .nullable(),
  staff: z.object({ total: z.number().int(), notJoined: z.number().int() }).nullable(),
});
export type HomeBranch = z.infer<typeof homeBranchSchema>;

export const homeOrgSchema = z.object({ branches: z.array(homeBranchSchema) });
export type HomeOrg = z.infer<typeof homeOrgSchema>;

// ---------------------------------------------------------------------------
// The web desk's Home (ADR-106)
// ---------------------------------------------------------------------------

/** One section's lesson at one time. Times are minutes after midnight. */
export const homeLessonSchema = z.object({
  period: z.number().int(),
  a: z.number().int(),
  b: z.number().int(),
  /** The subject, or a plain label such as "Assembly". Null when nothing is planned. */
  what: z.string().nullable(),
  teachers: z.array(
    z.object({
      staffId: z.uuid(),
      name: z.string(),
      /** On leave or absent then. Always false without `staff_attendance:read`. */
      away: z.boolean(),
      isMe: z.boolean(),
      /** Takes this period today in place of someone (ADR-109). */
      coverFor: z.string().nullable(),
    }),
  ),
});
export type HomeLesson = z.infer<typeof homeLessonSchema>;

/** The published timetable on one date, never the draft. */
export const homeTimetableSchema = z.object({
  date: isoDate,
  /** A timetable has been published and is running on this date. */
  published: z.boolean(),
  sections: z.array(
    z.object({
      sectionId: z.uuid(),
      sectionName: z.string(),
      className: z.string(),
      lessons: z.array(homeLessonSchema),
      breaks: z.array(z.object({ name: z.string(), a: z.number().int(), b: z.number().int() })),
    }),
  ),
});
export type HomeTimetable = z.infer<typeof homeTimetableSchema>;

/** Who is at the school. Each figure is about today, or the end of a past month. */
export const homeSchoolSchema = z.object({
  students: z.object({ total: z.number().int(), boys: z.number().int(), girls: z.number().int(), other: z.number().int() }),
  /** On the roll at each month's end this session, up to the last one that has started. */
  byMonth: z.array(z.object({ month: z.string(), students: z.number().int() })),
  left: z.number().int(),
  sections: z.array(
    z.object({ sectionId: z.uuid(), sectionName: z.string(), classId: z.uuid(), className: z.string(), students: z.number().int() }),
  ),
  admitted: z.array(z.object({ studentId: z.uuid(), name: z.string(), className: z.string(), sectionName: z.string().nullable(), at: z.string() })),
  /** Null without `staff:read`. */
  staff: z.object({ teaching: z.number().int(), office: z.number().int(), notJoined: z.number().int() }).nullable(),
});
export type HomeSchool = z.infer<typeof homeSchoolSchema>;

/** What Home shows about fees beyond the Fees overview. */
export const homeFeesSchema = z.object({
  /** The month being read, `YYYY-MM`. */
  month: z.string(),
  previousMonth: z.string().nullable(),
  /** Money kept each day, both months: cleared, less refunds. Can be below zero on a refund day. */
  daily: z.array(z.object({ date: isoDate, amount: z.string() })),
  /** Every due date in the session with what was billed for it. */
  dueDates: z.array(z.object({ date: isoDate, amount: z.string(), students: z.number().int() })),
  /** This month's fee, section by section. */
  sections: z.array(z.object({ sectionId: z.uuid(), billed: z.string(), paid: z.string() })),
  /** Of what each class owes now, the part that is this month's fee. */
  classes: z.array(z.object({ classId: z.uuid(), thisMonth: z.string() })),
});
export type HomeFees = z.infer<typeof homeFeesSchema>;
