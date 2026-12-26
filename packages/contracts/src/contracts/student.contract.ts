import { attendanceStatusSchema } from "./attendance.contract";
import { enrollmentSelectSchema } from "./enrollment.contract";
import { addGuardianInput, guardianViewSchema } from "./guardian.contract";
import { imageRefSchema } from "./storage.contract";
import { students } from "@repo/db/schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

/**
 * STUDENTS — the identity registry. Written once at admission, read through
 * the year anchor (enrollments) everywhere else: a student's class, section,
 * and roll number live on `student_enrollments`, never here.
 *
 * Same derivation as the academic contracts: schemas come from the Drizzle
 * table via drizzle-zod, so a column change surfaces as a validation-type
 * error rather than drifting silently (the type chain in AGENTS.md).
 */

/**
 * Drizzle's `date()` yields a `string`, not a `Date` — a calendar date has no
 * time or zone to preserve. Validated as ISO `YYYY-MM-DD`. (Shared with
 * academic.contract.ts, which owns the rationale.)
 */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.");

export const studentSelectSchema = createSelectSchema(students);
export type Student = z.infer<typeof studentSelectSchema>;

export const createStudentSchema = createInsertSchema(students, {
  // School-issued, permanent, never reused — and unique per school
  // (`students_school_admission_number_uq`, refused by the database per
  // ADR-022, not pre-checked here).
  admissionNumber: z.string().min(1).max(50),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  dateOfBirth: isoDate,
  admissionDate: isoDate.optional(),
  // Contact shape is real: z.email() validates only when the school records one.
  email: z.email().nullish(),
})
  .omit({
    id: true,
    // Both come from the authenticated scope, never from the client. Accepting
    // them as input would let a caller write into another tenant.
    organizationId: true,
    schoolId: true,
    // The life-cycle state is the enrollment/TC flow's job (hard rule 2:
    // leaving students become inactive/transferred_out, never deleted).
    // Creation is always an admission.
    status: true,
    createdAt: true,
    updatedAt: true,
  });
export type CreateStudentInput = z.infer<typeof createStudentSchema>;

/**
 * The Students tab's read (ADR-057). One view of the register at a time, a page
 * at a time, with each student's class and photo already attached.
 */
export const studentRosterViews = ["current", "notPlaced", "left", "alumni", "all"] as const;
export type StudentRosterView = (typeof studentRosterViews)[number];

/** `match` is for a search: names starting with it, then names holding it, then the rest. */
export const studentRosterSorts = ["class", "name", "newest", "match"] as const;
export type StudentRosterSort = (typeof studentRosterSorts)[number];

const rosterFilters = {
  academicYearId: z.uuid(),
  /**
   * A name part, a full name or an admission number. Four or more digits also
   * match the student's phone and their current guardians' phones.
   */
  q: z.string().min(1).max(100).optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  /** The selected year's roll number, whole: "7" finds "7" and "07", never "17". */
  rollNumber: z.string().trim().min(1).max(20).optional(),
  gender: z.enum(["male", "female", "other"]).optional(),
  admissionYear: z.number().int().min(1900).max(2200).optional(),
  noSection: z.boolean().optional(),
  noGuardian: z.boolean().optional(),
  noPhoto: z.boolean().optional(),
  /**
   * Web desk list (2026-12). Only students with fees due now (unpaid up to the
   * end of this month). Ignored without a fee read: the server never filters on
   * figures the caller may not see.
   */
  hasDues: z.boolean().optional(),
  /** Admitted on or after this day (the "New this month" view). */
  admittedFrom: isoDate.optional(),
  /** Attendance this session below this percent. Ignored without `attendance:read`. */
  attendanceBelow: z.number().int().min(1).max(100).optional(),
  /** One student only: the profile prints just their card through the list's path. */
  studentId: z.uuid().optional(),
};

export const studentRosterInput = z.object({
  ...rosterFilters,
  view: z.enum(studentRosterViews),
  sort: z.enum(studentRosterSorts),
  limit: z.number().int().min(1).max(100).optional(),
  /** Rows to skip: how far this list has already been read. */
  cursor: z.number().int().min(0).optional(),
});
export type StudentRosterInput = z.infer<typeof studentRosterInput>;

export const studentRosterRow = z.object({
  id: z.uuid(),
  firstName: z.string(),
  middleName: z.string().nullable(),
  lastName: z.string(),
  admissionNumber: z.string(),
  status: z.enum(["active", "inactive"]),
  /** This year's enrollment, or the latest one if there is none this year. */
  enrollmentStatus: z.string().nullable(),
  leftOn: z.string().nullable(),
  /** The selected year's enrollment, never an older one. Null if there is none. */
  enrollmentId: z.uuid().nullable(),
  classId: z.uuid().nullable(),
  className: z.string().nullable(),
  sectionId: z.uuid().nullable(),
  sectionName: z.string().nullable(),
  rollNumber: z.string().nullable(),
  /** The student's photo, ready to show (ADR-063). */
  photo: imageRefSchema.nullable(),
  hasGuardian: z.boolean(),
  /**
   * Web desk list (2026-12). The primary guardian, for the Guardian column.
   * Null when the student has none. Rides on `student:read`, like `hasGuardian`.
   */
  guardian: z
    .object({
      name: z.string(),
      relation: z.string().nullable(),
      phone: z.string().nullable(),
      /** The ten digits to WhatsApp them on, or null (ADR-096). */
      whatsapp: z.string().nullable(),
    })
    .nullable(),
  /** Admission day, for "New" marks. */
  admissionDate: isoDate.nullable(),
  /**
   * Attendance this session, 0–100, rounded. Null when the caller lacks
   * `attendance:read` or no day has been marked for the student yet.
   */
  attendancePercent: z.number().int().min(0).max(100).nullable(),
  /**
   * Days marked this session and how many of them the student came, for telling a
   * parent: `attendancePercent` also counts working days nobody marked.
   */
  attendanceDays: z.object({ attended: z.number().int(), marked: z.number().int() }).nullable(),
  /**
   * Today's mark (India's date), from the day-level status. Null when not
   * marked, not enrolled in the selected year, today is outside that session,
   * or the caller lacks `attendance:read` for the student.
   */
  todayStatus: attendanceStatusSchema.nullable(),
  /**
   * Fees due now: unpaid up to the end of this month (the fee matrix's
   * `dueNowAmount`), with the oldest unpaid due day. Null when the caller holds
   * no fee read; amount "0.00" and no oldest day when nothing is due. `held`:
   * the class's earlier payments are still being added, so nobody asks yet (ADR-113).
   */
  dues: z.object({ amount: z.string(), oldestDueDate: isoDate.nullable(), held: z.boolean() }).nullable(),
  /**
   * Web desk list columns (2026-12). The stored record's own fields, for the
   * Columns menu and Export. Ride on `student:read`. Aadhaar never leaves the
   * server whole: only its last four digits, as `XXXX XXXX 1234`.
   */
  dateOfBirth: isoDate.nullable(),
  gender: z.enum(["male", "female", "other"]).nullable(),
  bloodGroup: z.string().nullable(),
  religion: z.string().nullable(),
  category: z.string().nullable(),
  motherTongue: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  aadhaarMasked: z.string().nullable(),
  medicalConditions: z.string().nullable(),
});
export type StudentRosterRow = z.infer<typeof studentRosterRow>;

export const studentRosterOutput = z.object({
  rows: z.array(studentRosterRow),
  nextCursor: z.number().int().nullable(),
});
export type StudentRosterOutput = z.infer<typeof studentRosterOutput>;

export const studentRosterSummaryInput = z.object({
  academicYearId: z.uuid(),
  /** Narrow `attention` only. Every other figure stays whole-school. */
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
});
export type StudentRosterSummaryInput = z.infer<typeof studentRosterSummaryInput>;

export const studentPhotoCoverageInput = z.object({ academicYearId: z.uuid() });

export const studentRosterSummaryOutput = z.object({
  counts: z.object({
    current: z.number().int(),
    notPlaced: z.number().int(),
    left: z.number().int(),
    alumni: z.number().int(),
    all: z.number().int(),
  }),
  /** Current students still missing something, in `classId`/`sectionId` if given. */
  attention: z.object({
    noSection: z.number().int(),
    noGuardian: z.number().int(),
    noPhoto: z.number().int(),
  }),
  /**
   * Web desk list (2026-12). Current students with fees due now (null without
   * a fee read) and those admitted since the first of this month.
   */
  withDues: z.number().int().nullable(),
  newThisMonth: z.number().int(),
  /** Years this caller's students were admitted in, newest first, for the filter. */
  admissionYears: z.array(z.number().int()),
  /**
   * Current students per class and section this year. `sectionId` is null for
   * those not placed in a section yet. Empty sections are not listed.
   */
  sections: z.array(
    z.object({
      classId: z.uuid(),
      sectionId: z.uuid().nullable(),
      count: z.number().int(),
    }),
  ),
});
export type StudentRosterSummary = z.infer<typeof studentRosterSummaryOutput>;

/**
 * Demographics and contact details are correctable; identity is not.
 *
 * `admissionNumber` is deliberately absent — school-issued and permanent, and
 * every document the school ever printed references it. `status` is
 * deliberately absent — a student leaving is a life-cycle transition owned by
 * the enrollment/TC flow (and the `deactivate` operation), not a free-form
 * field edit (hard rule 2).
 */
export const updateStudentSchema = createInsertSchema(students, {
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  dateOfBirth: isoDate,
  admissionDate: isoDate,
  email: z.email().nullish(),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    admissionNumber: true,
    status: true,
    createdAt: true,
    updatedAt: true,
  })
  .partial();
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;

/**
 * BULK PHOTO MATCHER (the review grid's read): active students whose
 * admission number is in the uploaded set, WITH their current enrollment
 * facts (class, section, roll) so the review grid can show who each file
 * is about. The zip itself never reaches the server — the browser matches
 * filenames against this read, and each confirmed photo goes through the
 * ordinary photo upload (`photoUpload`, then `setPhoto`). Capped at 500 names per call; a bigger
 * zip is matched in pages.
 */
/** Per section: current students and how many have a photo (the photo workbench). */
export const studentPhotoCoverageOutput = z.array(
  z.object({
    sectionId: z.uuid(),
    total: z.number().int(),
    withPhoto: z.number().int(),
  }),
);
export type StudentPhotoCoverage = z.infer<typeof studentPhotoCoverageOutput>;

export const studentsByAdmissionsInput = z.object({
  academicYearId: z.uuid(),
  admissions: z.array(z.string().min(1).max(40)).min(1).max(500),
});
export const studentsByAdmissionsRow = z.object({
  student: studentSelectSchema,
  rollNumber: z.string().nullable(),
  className: z.string().nullable(),
  sectionName: z.string().nullable(),
});
export const studentsByAdmissionsOutput = z.array(studentsByAdmissionsRow);
export type StudentsByAdmissionsInput = z.infer<typeof studentsByAdmissionsInput>;
export type StudentsByAdmissionsRow = z.infer<typeof studentsByAdmissionsRow>;
export type StudentsByAdmissionsOutput = z.infer<typeof studentsByAdmissionsOutput>;

/**
 * ADMIT (one save): the student, their place in a session, and their family,
 * written in one transaction (`admissionService.admit`), so a refusal anywhere
 * leaves nothing half-saved. The photo and anything else optional follow it.
 *
 * The admission number may be left blank: the server gives the next one in
 * the school's sequence (see `student.nextAdmissionNumber`). A typed number is
 * still checked unique by the database.
 */
export const admitStudentInput = z.object({
  student: createStudentSchema.extend({
    admissionNumber: z.string().trim().max(50).optional(),
  }),
  /** Omitted: the student is admitted without a class yet. */
  enrollment: z
    .object({
      academicYearId: z.uuid(),
      classId: z.uuid(),
      sectionId: z.uuid().nullish(),
      rollNumber: z.string().trim().min(1).max(20).nullish(),
      isNewAdmission: z.boolean().nullish(),
    })
    .optional(),
  /** Each one is a `guardian.add` body. */
  guardians: z.array(addGuardianInput).max(6).default([]),
});
export type AdmitStudentInput = z.input<typeof admitStudentInput>;

export const admitStudentOutput = z.object({
  student: studentSelectSchema,
  enrollment: enrollmentSelectSchema.nullable(),
  guardians: z.array(guardianViewSchema),
});
export type AdmitStudentOutput = z.infer<typeof admitStudentOutput>;

/**
 * What the admit form fills the admission number with: the next in sequence,
 * or null when the school types its numbers by hand (`auto` off).
 */
export const nextAdmissionNumberOutput = z.object({
  auto: z.boolean(),
  admissionNumber: z.string().nullable(),
});

/**
 * How a school gives admission numbers. `digits` null: no set format, the
 * next number follows the last one typed. `digits` set: prefix + the count
 * padded to that many digits, never below `start`.
 */
export const admissionNumberSettingsSchema = z
  .object({
    auto: z.boolean(),
    prefix: z
      .string()
      .trim()
      .max(20)
      .regex(/^[A-Za-z0-9/\-_. ]*$/, "Use letters, numbers, / - _ . or spaces.")
      .refine((p) => !/[0-9]$/.test(p), "End the prefix with a letter or symbol, not a number."),
    digits: z.number().int().min(1).max(8).nullable(),
    start: z.number().int().min(1).max(99_999_999).nullable(),
  })
  .refine((s) => s.digits !== null || (s.prefix === "" && s.start === null), {
    message: "Choose how many digits the number has.",
    path: ["digits"],
  });
export type AdmissionNumberSettings = z.infer<typeof admissionNumberSettingsSchema>;

export const admissionNumberSettingsOutput = z.object({
  settings: admissionNumberSettingsSchema,
  /** The number the next admission would get with these settings (null when auto is off). */
  next: z.string().nullable(),
});

/** Active students with the same name and birth date: a caution, never a block. */
export const possibleDuplicatesInput = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  dateOfBirth: isoDate,
});
export const possibleDuplicatesOutput = z.array(
  z.object({
    id: z.uuid(),
    firstName: z.string(),
    middleName: z.string().nullable(),
    lastName: z.string(),
    admissionNumber: z.string(),
    dateOfBirth: z.string(),
  }),
);
export type PossibleDuplicate = z.infer<typeof possibleDuplicatesOutput>[number];
