import { z } from "zod";

import { setupModuleKeySchema, setupStepStateSchema } from "./setup.contract";

/**
 * THE PLATFORM OWNER'S DASHBOARD (ADR-135): every school on mskool, for the
 * person who runs it. Read-only, and worked out when asked; nothing is stored.
 */

const money = z.string();
const count = z.number().int();
/** A moment as ISO text: the browser gets text either way, so the type says so. */
const moment = z.string();

export const platformSchoolSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  organizationName: z.string(),
  name: z.string(),
  city: z.string().nullable(),
  phone: z.string().nullable(),
  /** The day it was added to mskool, in India. */
  joinedOn: z.string(),
  sessionName: z.string().nullable(),

  /** In a class and section in the school's current session. What a school is billed on. */
  studying: count,
  /** Every child marked as with the school. */
  active: count,
  /** Enrolled in the current session, with or without a section. */
  thisSession: count,
  /** Active, but with no class or no section in the current session. */
  notInClass: count,
  addedThisMonth: count,
  leftThisMonth: count,

  /** Sections with students, and how many have today's attendance. */
  sections: count,
  sectionsMarkedToday: count,
  /** Today on the school's calendar; null when the calendar doesn't say. */
  dayType: z.enum(["working", "holiday", "half_day", "weekend", "exam_day"]).nullable(),

  collectedToday: money,
  collectedThisMonth: money,

  /** Open problems the fee check found. */
  feeAlerts: count,
  /** Newest sign of staff at work: a sign-in, attendance, a payment, a student. */
  lastActiveAt: moment.nullable(),
  staffActiveWeek: count,
  familiesActiveWeek: count,
  /** Active students whose family can sign in. */
  familiesJoined: count,
});
export type PlatformSchool = z.infer<typeof platformSchoolSchema>;

export const platformOverviewSchema = z.object({
  today: z.string(),
  schools: z.array(platformSchoolSchema),
  collectedToday: money,
  collectedThisMonth: money,
  /** The last six months, oldest first. */
  months: z.array(z.object({ month: z.string(), collected: money, studentsAdded: count })),
  failedPushesWeek: count,
  databaseBytes: z.number(),
});
export type PlatformOverview = z.infer<typeof platformOverviewSchema>;

export const platformSetupSchema = z.object({
  schoolId: z.uuid(),
  done: count,
  total: count,
  skipped: count,
  /** The step to help with first: the one holding up the most others. Null when nothing is left. */
  stuckOn: z.object({ key: z.string(), title: z.string(), fact: z.string(), /** Steps that can't start until it is done. */ holdsUp: count }).nullable(),
});
export type PlatformSetup = z.infer<typeof platformSetupSchema>;

export const platformModuleKeySchema = z.enum([
  "attendance",
  "fees",
  "exams",
  "homework",
  "notices",
  "timetable",
  "staffAttendance",
  "payroll",
  "website",
]);
export type PlatformModuleKey = z.infer<typeof platformModuleKeySchema>;

export const platformSchoolDetailSchema = z.object({
  school: platformSchoolSchema,
  address: z.string().nullable(),
  email: z.string().nullable(),
  principalName: z.string().nullable(),
  setup: platformSetupSchema,
  steps: z.array(
    z.object({
      key: z.string(),
      module: setupModuleKeySchema,
      title: z.string(),
      state: setupStepStateSchema,
      fact: z.string(),
      waitsOn: z.string().nullable(),
      optional: z.boolean(),
      skipReason: z.string().nullable(),
    }),
  ),
  modules: z.array(z.object({ key: platformModuleKeySchema, lastUsedAt: moment.nullable() })),
  classes: z.array(z.object({ id: z.uuid(), name: z.string(), studying: count, sections: count })),
  /** The last 14 days, oldest first. */
  attendance: z.array(
    z.object({
      date: z.string(),
      sectionsMarked: count,
      dayType: platformSchoolSchema.shape.dayType,
    }),
  ),
  /** Staff with a login, newest visit first. */
  people: z.array(z.object({ id: z.uuid(), name: z.string(), designation: z.string().nullable(), lastSeenAt: moment.nullable() })),
  staffTotal: count,
  staffWithLogin: count,
  feeAlerts: z.array(z.object({ id: z.uuid(), message: z.string(), firstSeenAt: moment })),
  /** Null before the school has a session. */
  fees: z.object({ due: money, studentsWithDue: count, studentsBilled: count }).nullable(),
});
export type PlatformSchoolDetail = z.infer<typeof platformSchoolDetailSchema>;
