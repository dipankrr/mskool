import { z } from "zod";
import { imageRefSchema } from "./storage.contract";

/**
 * FAMILY READS (ADR-062): the narrow shapes a parent or student sees on the
 * `portalAttendance.*`, `portalFees.*` and `portalExam.schedule.*` routes.
 *
 * Hand-written on purpose, never derived from a table or a staff schema:
 * each field here is one the family is meant to see, and a new column on a
 * staff table must not reach a family by default. Parent and student logins
 * get exactly the same shapes.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.");
const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month: YYYY-MM.");
/** Two decimals, as the percentage is shown everywhere ("92.50"). */
const percent = z.string();

// ---------------------------------------------------------------------------
// Inputs shared by every per-child read
// ---------------------------------------------------------------------------

export const portalChildInputSchema = z.object({
  studentId: z.uuid(),
  /** Default: the child's current session, else the latest one. */
  academicYearId: z.uuid().optional(),
});

// ---------------------------------------------------------------------------
// Children: the switcher
// ---------------------------------------------------------------------------

/** One owned child, for the family app’s child switcher and headers. */
export const portalChildSummarySchema = z.object({
  studentId: z.uuid(),
  firstName: z.string(),
  name: z.string(),
  schoolName: z.string(),
  schoolLogo: imageRefSchema.nullable(),
  /** The child's own photo. */
  photo: imageRefSchema.nullable(),
  className: z.string(),
  sectionName: z.string().nullable(),
  rollNumber: z.string().nullable(),
  academicYear: z.object({ id: z.uuid(), name: z.string(), isCurrent: z.boolean() }),
});
export type PortalChildSummary = z.infer<typeof portalChildSummarySchema>;

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export const portalAttendanceCountsSchema = z.object({
  workingDays: z.number().int(),
  daysPresent: z.number().int(),
  daysAbsent: z.number().int(),
  daysLate: z.number().int(),
  daysHalfDay: z.number().int(),
  daysOnLeave: z.number().int(),
  /** Present, plus late when the school counts late as present. */
  daysAttended: z.number().int(),
  percentage: percent,
});

export const portalAttendanceMonthInputSchema = portalChildInputSchema.extend({
  month: monthKey,
});

export const portalAttendanceDayStatusSchema = z.enum([
  "present",
  "absent",
  "late",
  "half_day",
  "on_leave",
  "not_marked",
]);

/** One calendar date as the family sees it. */
export const portalAttendanceDaySchema = z.object({
  date: isoDate,
  dayType: z.enum(["working", "holiday", "half_day", "weekend", "exam_day"]).nullable(),
  /** The holiday's name, on non-working days only. */
  label: z.string().nullable(),
  enrolled: z.boolean(),
  status: portalAttendanceDayStatusSchema.nullable(),
});

export const portalAttendanceMonthSchema = z.object({
  month: monthKey,
  /** Counts stop at this day (today, IST). */
  asOf: isoDate,
  lateCountsAsPresent: z.boolean(),
  days: z.array(portalAttendanceDaySchema),
  /** Null when nothing is marked yet this month. */
  counts: portalAttendanceCountsSchema.nullable(),
});

export const portalAttendanceTermSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  startDate: isoDate,
  endDate: isoDate,
  counts: portalAttendanceCountsSchema.nullable(),
});

export const portalAttendanceOverviewSchema = z.object({
  academicYear: z.object({ id: z.uuid(), name: z.string(), isCurrent: z.boolean() }),
  asOf: isoDate,
  lateCountsAsPresent: z.boolean(),
  /** This month; null outside the session's dates. */
  month: z.object({ month: monthKey, counts: portalAttendanceCountsSchema.nullable() }).nullable(),
  terms: z.array(portalAttendanceTermSchema),
  year: portalAttendanceCountsSchema.nullable(),
});

/** The whole session up to the end of this month, in one read. */
export const portalAttendanceSessionSchema = z.object({
  academicYear: z.object({
    id: z.uuid(),
    name: z.string(),
    startDate: isoDate,
    endDate: isoDate,
    isCurrent: z.boolean(),
  }),
  /** Counts stop at this day (today, IST). */
  asOf: isoDate,
  lateCountsAsPresent: z.boolean(),
  /** Every date from the session's start to the end of the month holding
   *  today (or the session's end); empty before the session starts. */
  days: z.array(portalAttendanceDaySchema),
  /** One per month in that span, oldest first. */
  months: z.array(z.object({ month: monthKey, counts: portalAttendanceCountsSchema.nullable() })),
  terms: z.array(portalAttendanceTermSchema),
  year: portalAttendanceCountsSchema.nullable(),
});

/** Flat, so it travels as plain query parameters: `month` goes with
 *  period=month, `termId` with period=term. */
export const portalAttendanceRankingInputSchema = portalChildInputSchema
  .extend({
    period: z.enum(["month", "term", "year"]),
    month: monthKey.optional(),
    termId: z.uuid().optional(),
  })
  .refine((v) => v.period !== "month" || v.month != null, {
    message: "Pick a month.",
    path: ["month"],
  })
  .refine((v) => v.period !== "term" || v.termId != null, {
    message: "Pick a term.",
    path: ["termId"],
  });

export const portalAttendanceRankingSchema = z.object({
  period: z.object({
    kind: z.enum(["month", "term", "year"]),
    month: monthKey.optional(),
    termId: z.uuid().optional(),
    from: isoDate,
    to: isoDate,
    isRunning: z.boolean(),
  }),
  /** The school's switch: off means the top list is empty. */
  topVisible: z.boolean(),
  /** Ranked 10th or better; more than 10 when ties straddle 10th. */
  top: z.array(
    z.object({
      rank: z.number().int(),
      name: z.string(),
      percentage: percent,
      isYou: z.boolean(),
      photo: imageRefSchema.nullable(),
    }),
  ),
  you: z.object({
    rank: z.number().int().nullable(),
    percentage: percent.nullable(),
    workingDays: z.number().int(),
    daysAttended: z.number().int(),
    /** Why there is no rank; null when ranked. */
    reason: z
      .enum(["no_section", "not_enrolled", "not_started", "no_marks", "too_few_days"])
      .nullable(),
  }),
  rankedCount: z.number().int(),
  sectionSize: z.number().int(),
  /** Counted working days needed to be ranked in this period. */
  minWorkingDays: z.number().int().nullable(),
});

export type PortalAttendanceMonth = z.infer<typeof portalAttendanceMonthSchema>;
export type PortalAttendanceOverview = z.infer<typeof portalAttendanceOverviewSchema>;
export type PortalAttendanceRanking = z.infer<typeof portalAttendanceRankingSchema>;
export type PortalAttendanceSession = z.infer<typeof portalAttendanceSessionSchema>;

// ---------------------------------------------------------------------------
// Timetable
// ---------------------------------------------------------------------------

export const portalChildDetailsInputSchema = z.object({ studentId: z.uuid() });

/**
 * What the family Profile adds to the child's summary: the facts on an ID
 * card, the class teacher, and how to reach the school. Each guardian of a
 * child sees the same, so nothing here is about another guardian.
 */
export const portalChildDetailsSchema = z.object({
  admissionNumber: z.string(),
  dateOfBirth: isoDate,
  /** "O+" */
  bloodGroup: z.string().nullable(),
  /** Null when the school does not use class teachers, or none is set. */
  classTeacher: z.object({ name: z.string(), photo: imageRefSchema.nullable() }).nullable(),
  school: z.object({ phone: z.string().nullable(), address: z.string().nullable() }),
});
export type PortalChildDetails = z.infer<typeof portalChildDetailsSchema>;

export const portalTimetableInputSchema = z.object({ studentId: z.uuid() });

/** Minutes after midnight. */
const clock = z.number().int();

/**
 * The child's classes from today on, with each day's covers in place. A day
 * with no classes is left out; holidays are the attendance read's to say.
 */
export const portalTimetableSchema = z.object({
  /** Today, IST. */
  from: isoDate,
  /** Each teacher once; a lesson points here by position. */
  teachers: z.array(z.object({ name: z.string(), photo: imageRefSchema.nullable() })),
  days: z.array(
    z.object({
      date: isoDate,
      /** The first and last bell. */
      starts: clock,
      ends: clock,
      rows: z.array(
        z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("break"), name: z.string(), starts: clock, ends: clock }),
          z.object({
            kind: z.literal("lesson"),
            name: z.string(),
            /** False for a plain label such as "Assembly". */
            isSubject: z.boolean(),
            starts: clock,
            ends: clock,
            teachers: z.array(z.number().int()),
          }),
        ]),
      ),
    }),
  ),
});
export type PortalTimetable = z.infer<typeof portalTimetableSchema>;

// ---------------------------------------------------------------------------
// Fees
// ---------------------------------------------------------------------------

/** Rupees as the database stores them: "1250.00". */
const money = z.string();

export const portalFeePaymentStatusSchema = z.enum([
  "pending",
  "cleared",
  "bounced",
  "reversed",
  "cancelled",
]);

export const portalFeePaymentRowSchema = z.object({
  id: z.uuid(),
  receiptNumber: z.string(),
  paymentDate: isoDate,
  paymentMode: z.string(),
  amount: money,
  lateFeeAmount: money,
  totalAmount: money,
  status: portalFeePaymentStatusSchema,
  refundedAmount: money,
});

/** A payment with what it paid for. */
export const portalFeePaymentSchema = portalFeePaymentRowSchema.extend({
  allocations: z.array(
    z.object({
      feeHeadName: z.string(),
      description: z.string().nullable(),
      periodKey: z.string(),
      dueDate: isoDate,
      amount: money,
      lateFeeAmount: money,
    }),
  ),
  previousDues: z.array(
    z.object({
      label: z.string().nullable(),
      originAcademicYearName: z.string().nullable(),
      amount: money,
    }),
  ),
});

export const portalFeeSummarySchema = z.object({
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    className: z.string().nullable(),
    sectionName: z.string().nullable(),
    rollNumber: z.string().nullable(),
  }),
  academicYear: z.object({ id: z.uuid(), name: z.string(), isCurrent: z.boolean() }),
  /** False until the school assigns a fee structure to the child. */
  feeAssigned: z.boolean(),
  /**
   * The school has just joined and is still adding what was paid before. The
   * amounts would be wrong, so they are all empty: show a message, not a number.
   */
  settling: z.boolean(),
  totals: z.object({
    dueNow: money,
    /** The late fee the office would add if everything late were paid today. Not in `dueNow`. */
    lateFeeNow: money,
    thisMonth: money,
    overdue: money,
    previousDues: money,
    /** Still to come this session, whether its dues are made yet or not. */
    later: money,
    paid: money,
    concession: money,
    discount: money,
  }),
  /** The same months the admin student fee page shows (owner F1). */
  months: z.array(
    z.object({
      month: z.string(),
      label: z.string(),
      net: money,
      paid: money,
      balance: money,
      state: z.enum(["overdue", "due", "upcoming", "paid", "none"]),
    }),
  ),
  dues: z.array(
    z.object({
      id: z.uuid(),
      feeHeadName: z.string(),
      description: z.string().nullable(),
      periodKey: z.string(),
      dueDate: isoDate,
      amount: money,
      concessionAmount: money,
      discountAmount: money,
      lateFeeAmount: money,
      netAmount: money,
      paidAmount: money,
      balance: money,
      status: z.enum(["unpaid", "partial", "paid", "waived", "cancelled"]),
    }),
  ),
  previousDues: z.array(
    z.object({
      id: z.uuid(),
      label: z.string().nullable(),
      amount: money,
      paidAmount: money,
      balance: money,
      status: z.enum(["unpaid", "partial", "paid", "waived", "cancelled"]),
    }),
  ),
  /** Type and amount only, never the reason (owner F2). */
  concessions: z.array(z.object({ concessionType: z.string(), amount: money })),
  /** Every payment this session, newest first, bounced and cancelled too (F3). */
  payments: z.array(portalFeePaymentSchema),
});

export const portalFeePaymentInputSchema = z.object({
  studentId: z.uuid(),
  paymentId: z.uuid(),
});

/** Finished HTML the phone prints or shares as a PDF (ADR-059). */
export const portalFeeDocumentSchema = z.object({
  html: z.string(),
  fileName: z.string(),
  width: z.number(),
  height: z.number(),
});

export type PortalFeeSummary = z.infer<typeof portalFeeSummarySchema>;
export type PortalFeePayment = z.infer<typeof portalFeePaymentSchema>;

// ---------------------------------------------------------------------------
// Exams: the date sheet
// ---------------------------------------------------------------------------

/** What the family is told about where an exam stands. */
export const portalExamStateSchema = z.enum([
  "upcoming",
  "ongoing",
  "marks_being_checked",
  "results_out",
]);

const portalExamBase = z.object({
  id: z.uuid(),
  name: z.string(),
  examType: z.enum(["regular", "supplementary", "improvement", "mock", "test"]),
  term: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  firstDate: isoDate.nullable(),
  lastDate: isoDate.nullable(),
  state: portalExamStateSchema,
});

export const portalExamListSchema = z.array(
  portalExamBase.extend({ paperCount: z.number().int() }),
);

export const portalExamDetailInputSchema = portalChildInputSchema.extend({
  examId: z.uuid(),
});

export const portalExamDetailSchema = portalExamBase.extend({
  papers: z.array(
    z.object({
      subjectName: z.string(),
      subjectCode: z.string().nullable(),
      examDate: isoDate,
      /** "09:30" */
      startTime: z.string(),
      durationMinutes: z.number().int(),
      venue: z.string().nullable(),
      /** Theory 80, Practical 20. */
      parts: z.array(z.object({ name: z.string(), maxMarks: money })),
      /** Sum of the parts; null when no parts are set yet. */
      maxMarks: money.nullable(),
    }),
  ),
});

export type PortalExamListItem = z.infer<typeof portalExamListSchema>[number];
export type PortalExamDetail = z.infer<typeof portalExamDetailSchema>;

// ---------------------------------------------------------------------------
// Exams: published results
// ---------------------------------------------------------------------------

/** Marks and percentages as decimal strings ("72.50"). */
const mark = z.string();

/**
 * One subject on the child's published card. `marks` and `grade` both null:
 * absent when `absent` says so, otherwise the subject was not marked for
 * this child (exempted, or no paper for them).
 */
const portalResultSubjectSchema = z.object({
  subjectId: z.uuid(),
  name: z.string(),
  marks: mark.nullable(),
  fullMarks: mark.nullable(),
  percent: mark.nullable(),
  grade: z.string().nullable(),
  absent: z.boolean(),
  /** Null: no pass mark applies. */
  passed: z.boolean().nullable(),
  /** Adds to the total. A subject given only a grade usually does not. */
  counts: z.boolean(),
  /** The whole class, every section. Null when fewer than two students have marks. */
  classHighest: mark.nullable(),
  classAverage: mark.nullable(),
  /** Written 38 of 40; in a term or final, each exam behind it. */
  parts: z.array(
    z.object({
      name: z.string(),
      marks: mark.nullable(),
      fullMarks: mark.nullable(),
      grade: z.string().nullable(),
      absent: z.boolean(),
    }),
  ),
});

const portalResultBase = z.object({
  /** The card: a corrected card is a new version with a new id. */
  id: z.uuid(),
  kind: z.enum(["exam", "term", "final"]),
  /** Set on an exam's result; the same id as in the date sheet. */
  examId: z.uuid().nullable(),
  termId: z.uuid().nullable(),
  label: z.string(),
});

export const portalResultSchema = z.discriminatedUnion("state", [
  portalResultBase.extend({
    state: z.literal("published"),
    publishedAt: z.iso.datetime(),
    version: z.number().int(),
    total: mark.nullable(),
    fullMarks: mark.nullable(),
    percent: mark.nullable(),
    grade: z.string().nullable(),
    passed: z.boolean().nullable(),
    /** A final result's decision; null on an exam or a term. */
    outcome: z.string().nullable(),
    remark: z.string().nullable(),
    /** `since`: the school began marking on mskool part way through. */
    attendance: z
      .object({ attended: z.number().int(), working: z.number().int(), since: isoDate.nullable() })
      .nullable(),
    /** The child's own place only, and only where the school shows ranks. */
    rank: z.object({ place: z.number().int(), of: z.number().int() }).nullable(),
    classHighest: mark.nullable(),
    classAverage: mark.nullable(),
    subjects: z.array(portalResultSubjectSchema),
    /** What a term or final is made of: "Unit test 1", "Half-yearly". */
    madeOf: z.array(z.string()),
    gradeKey: z.array(z.object({ label: z.string(), min: mark, max: mark })),
  }),
  /** The school is holding it. Nothing else is said: no marks, no reason. */
  portalResultBase.extend({ state: z.literal("withheld") }),
]);

export const portalResultsSchema = z.object({
  academicYear: z.object({ id: z.uuid(), name: z.string() }),
  student: z.object({
    name: z.string(),
    className: z.string(),
    sectionName: z.string().nullable(),
    rollNumber: z.string().nullable(),
    admissionNumber: z.string(),
  }),
  /** Latest published first. */
  results: z.array(portalResultSchema),
});

export const portalResultDocumentInputSchema = portalChildInputSchema.extend({
  cardId: z.uuid(),
});

/** Finished HTML the phone turns into a PDF, like a fee receipt. */
export const portalExamDocumentSchema = z.object({
  html: z.string(),
  fileName: z.string(),
  width: z.number(),
  height: z.number(),
});

export type PortalResults = z.infer<typeof portalResultsSchema>;
export type PortalResult = z.infer<typeof portalResultSchema>;
