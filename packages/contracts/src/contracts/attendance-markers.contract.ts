import { attendanceWhoMarksEnum } from "@repo/db/schema";
import { z } from "zod";

/**
 * WHO MARKS A SECTION'S ATTENDANCE (ADR-105): the school's choice, the
 * teachers named for a section, someone else for some days, and requests.
 */

const isoDate = z.iso.date();

export const whoMarksSchema = z.enum(attendanceWhoMarksEnum.enumValues);
export type WhoMarks = z.infer<typeof whoMarksSchema>;

const range = { fromDate: isoDate, toDate: isoDate };
const inOrder = (v: { fromDate: string; toDate: string }) => v.fromDate <= v.toDate;
const ORDER = { message: "The last day is before the first day.", path: ["toDate"] };

const personSchema = z.object({
  staffId: z.uuid(),
  name: z.string(),
  /** Has a login, so can mark at all. */
  joined: z.boolean(),
});

/** Who marks one section on one day. */
export const sectionMarkersSchema = z.object({
  /** Any teacher of the branch may; `usual` is then empty. */
  anyTeacher: z.boolean(),
  /** Who the school's choice gives. */
  usual: z.array(personSchema),
  /** The choice had nobody for this section, so its teachers mark it. */
  fallback: z.boolean(),
  /** Someone else named for this day. */
  covers: z.array(personSchema),
});
export type SectionMarkers = z.infer<typeof sectionMarkersSchema>;

export const markerSectionsInputSchema = z.object({ academicYearId: z.uuid(), date: isoDate });

const myRequestSchema = z.object({ id: z.uuid(), ...range, status: z.enum(["requested", "declined"]) });

/** One section as the caller sees it in the section chooser. */
export const markerSectionSchema = z.object({
  sectionId: z.uuid(),
  sectionName: z.string(),
  classId: z.uuid(),
  className: z.string(),
  canMark: z.boolean(),
  /** May open the section's attendance without marking it. */
  canView: z.boolean(),
  /** The caller marks it for some days only: the last of them. */
  coverUntil: isoDate.nullable(),
  markers: sectionMarkersSchema,
  request: myRequestSchema.nullable(),
});
export type MarkerSection = z.infer<typeof markerSectionSchema>;

export const markerSectionsSchema = z.object({
  whoMarks: whoMarksSchema,
  /** The caller marks any section, whatever the choice. */
  office: z.boolean(),
  sections: z.array(markerSectionSchema),
});
export type MarkerSections = z.infer<typeof markerSectionsSchema>;

export const markerRowSchema = z.object({
  id: z.uuid(),
  sectionId: z.uuid(),
  sectionName: z.string(),
  className: z.string(),
  staffId: z.uuid(),
  staffName: z.string(),
  ...range,
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type MarkerRow = z.infer<typeof markerRowSchema>;

export const markerOverviewInputSchema = z.object({
  academicYearId: z.uuid(),
  date: isoDate,
  /** Shows who would mark under another choice, before it is saved. */
  preview: whoMarksSchema.optional(),
});

export const markerOverviewSchema = z.object({
  whoMarks: whoMarksSchema,
  requests: z.array(markerRowSchema),
  /** Someone else, today or later. */
  covers: z.array(markerRowSchema),
  sections: z.array(
    z.object({
      sectionId: z.uuid(),
      sectionName: z.string(),
      classId: z.uuid(),
      className: z.string(),
      /** The teachers picked for it, whatever the choice is now. */
      chosen: z.array(personSchema),
      markers: sectionMarkersSchema,
    }),
  ),
});
export type MarkerOverview = z.infer<typeof markerOverviewSchema>;

/** `ready`: may be named. The rest say why not yet. */
export const markerCandidateSchema = z.object({
  staffId: z.uuid(),
  name: z.string(),
  designation: z.string().nullable(),
  state: z.enum(["ready", "office", "no_login", "no_classes"]),
});
export type MarkerCandidate = z.infer<typeof markerCandidateSchema>;

/** The section sits inside `data` so the gate judges the branch, not the section. */
export const giveCoverSchema = z.object({ sectionId: z.uuid(), staffId: z.uuid(), ...range }).refine(inOrder, ORDER);
export type GiveCoverInput = z.infer<typeof giveCoverSchema>;

export const setChosenSchema = z.object({ sectionId: z.uuid(), staffIds: z.array(z.uuid()).max(50) });
export type SetChosenInput = z.infer<typeof setChosenSchema>;

export const requestMarkingSchema = z
  .object({ sectionId: z.uuid(), ...range, note: z.string().trim().max(200).optional() })
  .refine(inOrder, ORDER);
export type RequestMarkingInput = z.infer<typeof requestMarkingSchema>;

/** The names a marker needs, and nothing else about the student. */
export const attendanceRosterRowSchema = z.object({
  enrollment: z.object({
    sectionId: z.uuid(),
    rollNumber: z.string().nullable(),
    enrollmentStatus: z.string(),
    enrollmentDate: z.string().nullable(),
    leftOn: z.string().nullable(),
  }),
  student: z.object({ id: z.uuid(), firstName: z.string(), middleName: z.string().nullable(), lastName: z.string().nullable() }),
});
export type AttendanceRosterRow = z.infer<typeof attendanceRosterRowSchema>;
