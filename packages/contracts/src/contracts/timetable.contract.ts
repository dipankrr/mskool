import { z } from "zod";

import { MAX_ROWS } from "../timetable";

/**
 * The timetable's wire shapes (ADR-104). The rules live in
 * "@repo/contracts/timetable", which imports nothing and is shared with the web.
 */

const isoDate = z.iso.date();
const weekday = z.number().int().min(0).max(6);
const period = z.number().int().min(0).max(MAX_ROWS - 1);
const minutes = z.number().int().min(5).max(240);

export const timetableDaySchema = z
  .object({
    start: z.number().int().min(0).max(1439),
    rows: z
      .array(
        z.discriminatedUnion("k", [
          z.object({ k: z.literal("P"), min: minutes }),
          z.object({ k: z.literal("B"), name: z.string().trim().min(1).max(30), min: minutes }),
        ]),
      )
      .min(1)
      .max(MAX_ROWS),
  })
  .refine((d) => d.rows.some((r) => r.k === "P"), "A school day needs at least one period.")
  .refine((d) => d.start + d.rows.reduce((n, r) => n + r.min, 0) <= 1440, "The day runs past midnight.");

export const timetableSetupSchema = z.object({
  timings: z.array(z.object({ id: z.uuid(), name: z.string().trim().min(1).max(40), days: z.array(timetableDaySchema.nullable()).length(7) })).max(20),
  sectionTimings: z.record(z.uuid(), z.uuid()),
  exceptions: z.array(z.object({ sectionId: z.uuid(), weekday, day: timetableDaySchema.nullable() })).max(1000),
  groups: z.array(z.object({ id: z.uuid(), sectionIds: z.array(z.uuid()).min(2).max(10), from: isoDate, to: isoDate })).max(100),
});

const lessonBody = {
  subjectId: z.uuid().nullable(),
  label: z.string().trim().min(1).max(40).nullable(),
  staffId: z.uuid().nullable(),
  staff2Id: z.uuid().nullable(),
  jointId: z.uuid().nullable(),
};
const lessonPlace = { ownerId: z.uuid(), weekday, period };

export const timetableLessonSchema = z.object({ ...lessonPlace, ...lessonBody });

/** One cell of a save: its new lesson, or null to empty it. */
export const timetableCellSchema = z.object({
  ...lessonPlace,
  lesson: z
    .object(lessonBody)
    .refine((l) => (l.subjectId === null) !== (l.label === null), "A lesson is a subject or a label.")
    .refine((l) => l.staffId !== null || l.staff2Id === null, "A second teacher needs a first.")
    .refine((l) => l.staffId === null || l.staffId !== l.staff2Id, "The two teachers are the same person.")
    .nullable(),
});
export type TimetableCell = z.infer<typeof timetableCellSchema>;

export const timetableVersionSchema = z.object({
  id: z.uuid(),
  effectiveFrom: isoDate,
  publishedAt: z.coerce.date(),
  publishedBy: z.string().nullable(),
});

/** Everything the timetable screens need, in one read. */
export const timetableBundleSchema = z.object({
  /** `draft` for people who may edit, `live` for everyone else. */
  mode: z.enum(["draft", "live"]),
  /** Goes up by one with every save; 0 before the first. */
  revision: z.number().int(),
  /** The draft differs from what was last published. */
  dirty: z.boolean(),
  setup: timetableSetupSchema,
  lessons: z.array(timetableLessonSchema),
  live: timetableVersionSchema.nullable(),
  upcoming: z.array(timetableVersionSchema),
  session: z.object({ id: z.uuid(), startDate: isoDate, endDate: isoDate }),
  sections: z.array(z.object({ id: z.uuid(), name: z.string(), classId: z.uuid(), className: z.string(), classTeacherId: z.uuid().nullable() })),
  subjects: z.array(z.object({ classId: z.uuid(), subjectId: z.uuid(), name: z.string(), shortName: z.string().nullable() })),
  teachers: z.array(z.object({ staffId: z.uuid(), name: z.string(), teachesClasses: z.boolean(), active: z.boolean(), isMe: z.boolean() })),
  assignments: z.array(z.object({ assignmentId: z.uuid(), sectionId: z.uuid(), subjectId: z.uuid(), staffId: z.uuid(), effectiveTo: isoDate.nullable() })),
});
export type TimetableBundle = z.infer<typeof timetableBundleSchema>;

export const saveTimetableSchema = z.object({
  academicYearId: z.uuid(),
  /** Made once per save and kept on a retry, so a lost reply is not a conflict. */
  saveId: z.uuid(),
  baseRevision: z.number().int().min(0),
  setup: timetableSetupSchema.optional(),
  cells: z.array(timetableCellSchema).max(5000),
});
export type SaveTimetableInput = z.infer<typeof saveTimetableSchema>;
export const saveTimetableResultSchema = z.object({ revision: z.number().int(), dirty: z.boolean() });

const teachingFact = z.object({ sectionId: z.uuid(), subjectId: z.uuid(), staffId: z.uuid() });
const assignmentFact = teachingFact.extend({ assignmentId: z.uuid() });

export const timetablePublishCheckSchema = z.object({
  clashes: z.number().int(),
  emptyPeriods: z.number().int(),
  blankSectionIds: z.array(z.uuid()),
  /** Sentences for the office: things that must be put right first. */
  blockers: z.array(z.string()),
  /** Assigned in Teaching by publishing. */
  add: z.array(teachingFact),
  /** Had periods before and has none now: ask whether to end it. */
  left: z.array(assignmentFact),
  /** Assigned, with no periods. Shown, never blocking. */
  idle: z.array(assignmentFact),
});
export type TimetablePublishCheck = z.infer<typeof timetablePublishCheckSchema>;

export const publishTimetableSchema = z.object({
  academicYearId: z.uuid(),
  revision: z.number().int(),
  effectiveFrom: isoDate,
  /** Of the check's `left`, the ones the office chose to end. */
  endAssignmentIds: z.array(z.uuid()).max(2000),
});
export type PublishTimetableInput = z.infer<typeof publishTimetableSchema>;
export const publishTimetableResultSchema = z.object({ version: timetableVersionSchema, assigned: z.number().int(), ended: z.number().int() });

/** How many running periods an assignment has, asked before it is ended in Teaching. */
export const timetableUsageSchema = z.object({ periods: z.number().int() });
