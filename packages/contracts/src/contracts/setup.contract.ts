import { z } from "zod";

/**
 * SCHOOL SETUP (ADR-087). The setup hub's one read and its few writes.
 *
 * A step's state is worked out from the school's records every time; only
 * the day-one answers and skips are stored.
 */

export const setupStepStateSchema = z.enum([
  "done", // the records say it is done
  "next", // the first step to do (one per school)
  "todo",
  "wait", // waits on another step
  "def", // a sensible default covers it; not counted
  "skip", // skipped on purpose
]);
export type SetupStepState = z.infer<typeof setupStepStateSchema>;

export const setupModuleKeySchema = z.enum(["school", "session", "people", "fees", "exams", "golive", "before", "staffAttendance", "payroll"]);
export type SetupModuleKey = z.infer<typeof setupModuleKeySchema>;

export const setupStepSchema = z.object({
  key: z.string(),
  module: setupModuleKeySchema,
  state: setupStepStateSchema,
  /** A plain fact from the records ("12 classes · 3 without sections"). */
  fact: z.string(),
  /** The fact needs attention (shown amber). */
  warn: z.boolean(),
  /** Title of the first step this one waits on, when state is "wait". */
  waitsOn: z.string().nullable(),
  /** Steps for joining partway are tagged. */
  midYear: z.boolean(),
  optional: z.boolean(),
  /** The school can run without it for now: listed so it isn't forgotten. */
  later: z.boolean(),
  /** Counted in "N of M done". Defaults are not. */
  counted: z.boolean(),
});
export type SetupStep = z.infer<typeof setupStepSchema>;

export const setupAnswersSchema = z.object({
  oldDues: z.enum(["yes", "no", "unsure"]).optional(),
  feesCollected: z.enum(["yes", "no"]).optional(),
  paidAhead: z.enum(["yes", "no"]).optional(),
  // "mark" is an old answer, no longer offered; it reads as "later".
  attendanceBefore: z.enum(["import", "totals", "leave", "later", "mark"]).optional(),
  examHeld: z.enum(["yes", "no"]).optional(),
  termOneMarks: z.enum(["now", "later", "never"]).optional(),
  template: z.string().max(40).optional(),
});
export type SetupAnswersInput = z.infer<typeof setupAnswersSchema>;

export const setupStatusOutputSchema = z.object({
  session: z
    .object({
      id: z.uuid(),
      name: z.string(),
      startDate: z.string(),
      endDate: z.string(),
      onMskoolFrom: z.string().nullable(),
    })
    .nullable(),
  /** The first-login questions were answered. */
  answered: z.boolean(),
  /** The school already marks attendance or bills in this session. */
  live: z.boolean(),
  /** At least one class is billing, so fees can be collected. */
  collecting: z.boolean(),
  answers: setupAnswersSchema,
  hidden: z.boolean(),
  /** The school joined partway through the session (first day after the session start). */
  midYear: z.boolean(),
  /** Start over is refused once a student or a payment exists. */
  canStartOver: z.boolean(),
  steps: z.array(setupStepSchema),
  done: z.number().int(),
  total: z.number().int(),
});
export type SetupStatusOutput = z.infer<typeof setupStatusOutputSchema>;

export const saveSetupAnswersInput = z.object({
  answers: setupAnswersSchema,
  /** The first day on mskool in the running session; null = the session start. */
  onMskoolFrom: z.iso.date().nullable().optional(),
});

export const setupSkipInput = z.object({
  step: z.string().min(1).max(60),
  reason: z.string().trim().max(255).optional(),
});
