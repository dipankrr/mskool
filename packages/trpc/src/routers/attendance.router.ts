import {
  attendanceDayListRowSchema,
  attendanceDayListSchema,
  attendanceMonthlyRowSchema,
  attendanceMonthlySchema,
  attendanceTrendRowSchema,
  attendanceTrendSchema,
  attendancePolicySelectSchema,
  attendanceSummaryRowSchema,
  attendanceRosterRowSchema,
  giveCoverSchema,
  markerCandidateSchema,
  markerOverviewInputSchema,
  markerOverviewSchema,
  markerRowSchema,
  markerSectionsInputSchema,
  markerSectionsSchema,
  requestMarkingSchema,
  setChosenSchema,
  calendarDaySelectSchema,
  calendarUsageSchema,
  changePatternSchema,
  removePatternRangeSchema,
  calendarYearSchema,
  sessionDatesPreviewSchema,
  setCalendarDaysSchema,
  setupCalendarSchema,
  weekPatternDaySchema,
  dailyAttendanceStatusSelectSchema,
  generateCalendarSchema,
  getDailyStatusSchema,
  getStatusHistorySchema,
  listCalendarSchema,
  listSummariesSchema,
  importRegisterMonthSchema,
  importRegisterMonthOutputSchema,
  totalsSheetSchema,
  totalsSheetOutputSchema,
  fillFromTotalsSchema,
  markAttendanceSchema,
  periodSelectSchema,
  createPeriodSchema,
  updatePeriodSchema,
  upsertCalendarDaySchema,
  upsertPolicySchema,
} from "@repo/contracts";
import { attendanceMarkersService, attendanceService, requireSchoolId } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  router,
  sectionDayProcedure,
  staffListProcedure,
  staffProcedure,
  type OwnerResolver,
} from "../trpc";

/**
 * ATTENDANCE — Phase 3, configuration surface (C3). The marking, status, and
 * summary procedures join this router in C6.
 *
 * **Gate choices, recorded here as the plan requires: `attendance:update`
 * gates every CONFIGURATION surface on this router — calendar generate and
 * day upsert, policy upsert, and period create/update. `attendance:create` is
 * RESERVED for the marking flow (C6's `mark`)**, whose authorization question
 * ("may you record attendance?") is a different one from "may you configure
 * it?" — and the default matrix pins them differently: subject_teacher holds
 * `create` but not `update`, so she can mark yet not rewrite the calendar or
 * the periods. Reads everywhere are `attendance:read`.
 *
 * NOT subject-gated (the plan's hard context): attendance is SECTION-scoped,
 * not subject-scoped — there is no subjectGate on any procedure here, and
 * `SUBJECT_GATED_WRITES` does not name these permissions.
 *
 * Scope levels, per entity (the reasoning lives on the service):
 *   - Calendar and policy are SCHOOL-level facts — a section-scoped teacher
 *     reads them through the permissive track's `atSchoolLevel` widening,
 *     which is legitimate here because neither table has a class dimension.
 *   - Periods are section-attached configuration on the assignment layer's
 *     pattern: the parent is named in the input (B5), reads are permissive
 *     lists and B7 overlap byId, mutations cover (ADR-017 strict).
 *
 * No `scope_nodes` writes — none of these tables is in the authorization
 * tree (hard rule 12 names school/class/section only).
 */

const READ_HISTORY = "academic_year:read_history" as const;

const resolvePeriodOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await attendanceService.getPeriodOwnerId(organizationId, id);
  if (!schoolId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Period not found." });
  }
  return { type: "school", id: schoolId };
};

// ---------------------------------------------------------------------------
// Calendar — the marking gate
// ---------------------------------------------------------------------------

const calendarRouter = router({
  // Permissive list (ADR-017): a section-scoped teacher must read the
  // calendar to know which days are markable, and a day is a day for the
  // whole branch. `includeHistory` composes as the terms list's does (ADR-024).
  list: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/calendar",
        tags: ["attendance"],
        summary: "List one academic year's calendar, optionally one month",
        protect: true,
      },
    })
    .input(listCalendarSchema)
    .output(z.array(calendarDaySelectSchema))
    .query(async ({ ctx, input }) =>
      attendanceService.listCalendar(
        ctx.scopes,
        input,
        ctx.canWithin(READ_HISTORY),
      ),
    ),

  // B5: the school is named in the endpoint's own input, so the scope
  // resolves to the school node and requireSchoolId never guesses. Strict
  // cover — configuring a calendar is a school-management act.
  generate: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/generate",
        tags: ["attendance"],
        summary:
          "Generate a year's calendar from working weekdays (idempotent, fills missing dates)",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: generateCalendarSchema }))
    .output(z.object({ generated: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.generateYearCalendar(ctx.scope, input.data, ctx.userId),
    ),

  // The single-date override — how a holiday, exam day, or half day enters
  // the calendar. Same B5 shape as generate.
  upsert: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/days",
        tags: ["attendance"],
        summary: "Set or override one calendar date's day type",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: upsertCalendarDaySchema }))
    .output(calendarDaySelectSchema)
    .mutation(async ({ ctx, input }) =>
      attendanceService.upsertCalendarDay(ctx.scope, input.data, ctx.userId),
    ),

  // ADR-069: the calendar at a glance — saved week, totals, missing dates.
  overview: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/calendar/overview",
        tags: ["attendance"],
        summary: "A session's calendar totals, saved weekly pattern and missing dates",
        protect: true,
      },
    })
    .input(calendarYearSchema)
    .output(
      z.object({
        startDate: z.string(),
        endDate: z.string(),
        weekdays: z.array(weekPatternDaySchema).nullable(),
        ranges: z.array(
          z.object({ from: z.string(), to: z.string(), weekdays: z.array(weekPatternDaySchema) }),
        ),
        entries: z.number().int(),
        counts: z.object({
          working: z.number().int(),
          half_day: z.number().int(),
          exam_day: z.number().int(),
          holiday: z.number().int(),
          weekend: z.number().int(),
        }),
        schoolDays: z.number().int(),
        missing: z.array(z.string()),
      }),
    )
    .query(async ({ ctx, input }) =>
      attendanceService.calendarOverview(ctx.scopes, input, ctx.canWithin(READ_HISTORY)),
    ),

  // ADR-069: the guided set-up — week, gap fill, holidays — in one call.
  setup: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/setup",
        tags: ["attendance"],
        summary: "Set up a session's calendar: weekly pattern plus holidays",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: setupCalendarSchema }))
    .output(z.object({ generated: z.number().int(), set: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.setupCalendar(ctx.scope, input.data, ctx.userId),
    ),

  // ADR-069: several dates to one type at once.
  setDays: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/days/bulk",
        tags: ["attendance"],
        summary: "Set several calendar dates to one day type",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: setCalendarDaysSchema }))
    .output(z.object({ set: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.setCalendarDays(ctx.scope, input.data, ctx.userId),
    ),

  // ADR-069: a new normal week from a date on.
  changePattern: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/pattern",
        tags: ["attendance"],
        summary: "Change a session's weekly pattern from a date on",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: changePatternSchema }))
    .output(z.object({ changed: z.number().int(), skipped: z.number().int(), schoolDelta: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.changeWeekPattern(ctx.scope, input.data, ctx.userId),
    ),

  // ADR-069: remove one week structure; its days go back.
  removePatternRange: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/pattern/remove",
        tags: ["attendance"],
        summary: "Remove one of a session's week structures",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: removePatternRangeSchema }))
    .output(z.object({ changed: z.number().int(), skipped: z.number().int(), schoolDelta: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.removeWeekRange(ctx.scope, input.data, ctx.userId),
    ),

  // ADR-069: fill missing dates from the saved week.
  fillGaps: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/calendar/fill-gaps",
        tags: ["attendance"],
        summary: "Fill a session's missing calendar dates from its weekly pattern",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: calendarYearSchema }))
    .output(z.object({ generated: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.fillCalendarGaps(ctx.scope, input.data, ctx.userId),
    ),

  // ADR-069: which sections have attendance on these dates.
  usage: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/calendar/usage",
        tags: ["attendance"],
        summary: "Sections with saved attendance on the given dates",
        protect: true,
      },
    })
    .input(calendarUsageSchema)
    .output(
      z.array(
        z.object({
          date: z.string(),
          sectionId: z.string(),
          label: z.string(),
          students: z.number().int(),
        }),
      ),
    )
    .query(async ({ ctx, input }) => attendanceService.calendarUsage(ctx.scopes, input)),

  // ADR-069: last session's holidays moved into this one (set-up draft).
  previousEntries: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/calendar/previous-entries",
        tags: ["attendance"],
        summary: "Last session's holidays and exam days, moved into this session",
        protect: true,
      },
    })
    .input(calendarYearSchema.extend({ schoolId: z.uuid() }))
    .output(
      z.object({
        from: z.string().nullable(),
        entries: z.array(
          z.object({
            date: z.string(),
            dayType: calendarDaySelectSchema.shape.dayType,
            reason: z.string().nullable(),
            check: z.boolean(),
          }),
        ),
      }),
    )
    .query(async ({ ctx, input }) =>
      attendanceService.previousSessionEntries(ctx.scope, input),
    ),

  // ADR-069: what new session dates would do to the calendar.
  sessionPreview: staffProcedure("academic_year:update")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/calendar/session-preview",
        tags: ["attendance"],
        summary: "Preview how new session dates change the calendar",
        protect: true,
      },
    })
    .input(sessionDatesPreviewSchema.extend({ schoolId: z.uuid() }))
    .output(
      z.object({
        hasCalendar: z.boolean(),
        weekdays: z.array(weekPatternDaySchema).nullable(),
        added: z.number().int(),
        addedFrom: z.string().nullable(),
        addedTo: z.string().nullable(),
        addedSchoolDays: z.number().int(),
        removed: z.number().int(),
        removedFrom: z.string().nullable(),
        removedTo: z.string().nullable(),
        removedSchoolDays: z.number().int(),
        blocked: z.array(z.object({ date: z.string(), sections: z.number().int() })),
        schoolDaysBefore: z.number().int(),
        schoolDaysAfter: z.number().int(),
      }),
    )
    .query(async ({ ctx, input }) =>
      attendanceService.previewSessionDates(ctx.scope, input),
    ),
});

// ---------------------------------------------------------------------------
// Policy — one per school
// ---------------------------------------------------------------------------

const policyRouter = router({
  // Permissive read, singleton result: the marking screen needs the policy's
  // late-arrival and threshold hints as much as the principal's config
  // screen does, and a section-scoped teacher does not COVER the school she
  // marks in. Null before the first upsert — the caller sees "no policy yet",
  // not an error.
  get: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/policy",
        tags: ["attendance"],
        summary: "Get a school's attendance marking policy (null before first upsert)",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid() }))
    .output(attendancePolicySelectSchema.nullable())
    .query(async ({ ctx, input }) =>
      attendanceService.getPolicyForSchool(ctx.scopes, input.schoolId),
    ),

  // First upsert creates the school's one row, the rest update — keyed on
  // `attendance_policies_school_uq`. Strict cover, like every mutation.
  upsert: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/policy",
        tags: ["attendance"],
        summary: "Create or update the school's attendance marking policy",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), data: upsertPolicySchema }))
    .output(attendancePolicySelectSchema)
    .mutation(async ({ ctx, input }) =>
      attendanceService.upsertPolicy(ctx.scope, input.data, ctx.userId),
    ),
});

// ---------------------------------------------------------------------------
// Who marks (ADR-105)
// ---------------------------------------------------------------------------

const branchOf = (ctx: { scope: Parameters<typeof requireSchoolId>[0] }) => ({
  organizationId: ctx.scope.organizationId,
  schoolId: requireSchoolId(ctx.scope),
});
const doneSchema = z.object({ removed: z.boolean() });
const inBranch = z.object({ schoolId: z.uuid() });

const markersRouter = router({
  // Every section by name, so a teacher can ask for one that isn't theirs.
  sections: staffListProcedure("attendance:read")
    .meta({ openapi: { method: "GET", path: "/attendance/markers/sections", tags: ["attendance"], summary: "Sections the caller may mark on a date, and who marks the others", protect: true } })
    .input(markerSectionsInputSchema)
    .output(markerSectionsSchema)
    .query(({ ctx, input }) =>
      attendanceMarkersService.sections(ctx.authCache, ctx.userId, { organizationId: ctx.organizationId, schoolId: ctx.schoolId }, input.academicYearId, input.date),
    ),

  // The caller's own request, about themself: any staff of the branch who
  // reads attendance somewhere in it. It gives no access until the office says yes.
  request: staffListProcedure("attendance:read")
    .meta({ openapi: { method: "POST", path: "/attendance/markers/request", tags: ["attendance"], summary: "Ask to mark a section for a day or some days", protect: true } })
    .input(z.object({ data: requestMarkingSchema }))
    .output(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) =>
      attendanceMarkersService.request(ctx.authCache, ctx.userId, { organizationId: ctx.organizationId, schoolId: ctx.schoolId }, input.data),
    ),

  cancelRequest: staffListProcedure("attendance:read")
    .meta({ openapi: { method: "POST", path: "/attendance/markers/cancel-request", tags: ["attendance"], summary: "Take back the caller's own request, or clear its answer", protect: true } })
    .input(z.object({ requestId: z.uuid() }))
    .output(doneSchema)
    .mutation(({ ctx, input }) =>
      attendanceMarkersService.cancelRequest({ organizationId: ctx.organizationId, schoolId: ctx.schoolId }, ctx.userId, input.requestId),
    ),

  // The office's side. The branch is the addressed node: the section travels
  // inside `data`, so a class teacher's own section grant can't pass this gate.
  overview: staffProcedure("attendance:update")
    .meta({ openapi: { method: "GET", path: "/attendance/markers/overview", tags: ["attendance"], summary: "Requests, who else is marking, and who marks each section", protect: true } })
    .input(inBranch.extend(markerOverviewInputSchema.shape))
    .output(markerOverviewSchema)
    .query(({ ctx, input }) => attendanceMarkersService.overview(branchOf(ctx), input.academicYearId, input.date, input.preview)),

  candidates: staffProcedure("attendance:update")
    .meta({ openapi: { method: "GET", path: "/attendance/markers/candidates", tags: ["attendance"], summary: "Staff who can be named to mark attendance", protect: true } })
    .input(inBranch)
    .output(z.array(markerCandidateSchema))
    .query(({ ctx }) => attendanceMarkersService.candidates(branchOf(ctx))),

  giveCover: staffProcedure("attendance:update")
    .meta({ openapi: { method: "POST", path: "/attendance/markers/cover", tags: ["attendance"], summary: "Name someone else to mark a section for a day or some days", protect: true } })
    .input(inBranch.extend({ data: giveCoverSchema }))
    .output(markerRowSchema)
    .mutation(({ ctx, input }) => attendanceMarkersService.giveCover(branchOf(ctx), input.data, ctx.userId)),

  removeCover: staffProcedure("attendance:update")
    .meta({ openapi: { method: "POST", path: "/attendance/markers/remove-cover", tags: ["attendance"], summary: "Take back days given to someone else", protect: true } })
    .input(inBranch.extend({ coverId: z.uuid() }))
    .output(doneSchema)
    .mutation(({ ctx, input }) => attendanceMarkersService.removeCover(branchOf(ctx), input.coverId, ctx.userId)),

  setChosen: staffProcedure("attendance:update")
    .meta({ openapi: { method: "POST", path: "/attendance/markers/chosen", tags: ["attendance"], summary: "Set the teachers picked to mark a section", protect: true } })
    .input(inBranch.extend({ data: setChosenSchema }))
    .output(z.object({ staffIds: z.array(z.uuid()) }))
    .mutation(({ ctx, input }) => attendanceMarkersService.setChosen(branchOf(ctx), input.data, ctx.userId)),

  decide: staffProcedure("attendance:update")
    .meta({ openapi: { method: "POST", path: "/attendance/markers/decide", tags: ["attendance"], summary: "Allow or refuse a request to mark a section", protect: true } })
    .input(inBranch.extend({ requestId: z.uuid(), allow: z.boolean() }))
    .output(z.object({ allowed: z.boolean() }))
    .mutation(({ ctx, input }) => attendanceMarkersService.decide(branchOf(ctx), input.requestId, input.allow, ctx.userId)),
});

// ---------------------------------------------------------------------------
// Periods — section-attached configuration (period-wise schools)
// ---------------------------------------------------------------------------

const periodRouter = router({
  // Permissive list: a section teacher reads her own section's periods the
  // same way she reads her assignments. ctx.scopes is clipped to the
  // addressed subtree.
  list: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/periods",
        tags: ["attendance"],
        summary: "List a section's periods in timetable order",
        protect: true,
      },
    })
    .input(z.object({ sectionId: z.uuid() }))
    .output(z.array(periodSelectSchema))
    .query(async ({ ctx, input }) =>
      attendanceService.listPeriods(ctx.scopes, input.sectionId),
    ),

  // B7 (ADR-028): overlap read — the period belongs to a school the caller
  // may reach into without covering.
  byId: staffProcedure("attendance:read", {
    resolveOwner: resolvePeriodOwner,
    gate: "overlap",
  })
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/periods/{id}",
        tags: ["attendance"],
        summary: "Get one period",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid() }))
    .output(periodSelectSchema)
    .query(async ({ ctx, input }) => {
      const period = await attendanceService.getPeriodById(ctx.scope, input.id);
      if (!period) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Period not found." });
      }
      return period;
    }),

  // B5: the section is named in the input; the service verifies it belongs
  // to the caller's school and that the input's year equals the section's.
  create: staffProcedure("attendance:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/periods",
        tags: ["attendance"],
        summary: "Create a period for a section",
        protect: true,
      },
    })
    .input(z.object({ sectionId: z.uuid(), data: createPeriodSchema }))
    .output(periodSelectSchema)
    .mutation(async ({ ctx, input }) =>
      attendanceService.createPeriod(
        ctx.scope,
        input.sectionId,
        input.data,
        ctx.userId,
      ),
    ),

  // B6 owner-resolved, cover gate (ADR-017 strict — mutations always cover).
  // Section and year are not patchable; a colliding sequence is the
  // database's `periods_section_year_sequence_uq`, worded by translateErrors.
  update: staffProcedure("attendance:update", {
    resolveOwner: resolvePeriodOwner,
  })
    .meta({
      openapi: {
        method: "PATCH",
        path: "/attendance/periods/{id}",
        tags: ["attendance"],
        summary: "Update a period (name, sequence, times, subject, teacher)",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid(), data: updatePeriodSchema }))
    .output(periodSelectSchema)
    .mutation(async ({ ctx, input }) => {
      const period = await attendanceService.updatePeriod(
        ctx.scope,
        input.id,
        input.data,
      );
      if (!period) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Period not found." });
      }
      return period;
    }),
});

/**
 * Namespaced `attendance.*` (AGENTS.md: staff routers are `<domain>.*`);
 * sub-routers are flat so the tRPC namespace reads attendance.calendar.*,
 * attendance.policy.*, attendance.period.*. Wired under `attendance`;
 * REST paths are `/attendance/*`.
 *
 * The marking surface (C6) sits as FLAT procedures beside the sub-routers —
 * `attendance.mark`, `attendance.status`, `attendance.statusHistory`,
 * `attendance.summary` are single actions with no sub-resource to group, so a
 * second nesting level would only duplicate the name (the enrollment router's
 * flat precedent).
 *
 * **`attendance.create` is spent here, as reserved in C3**: `mark` is the
 * one endpoint that records attendance. It is a section-addressed write
 * (B5 — the sectionId inside the mark payload IS the addressed node, so the
 * scope resolves to the section being marked), cover-gated like every
 * mutation. `status` is the permissive read of the authoritative layer —
 * the no-widening crown: the service filters on the status table's own four
 * scope columns, so a section teacher sees exactly her section's day even
 * when she addresses the school node. `summary` reads through the
 * ENROLLMENT join — the summary table has no class/section columns, so the
 * scope rides the join instead of widening, and a section teacher gets her
 * section's students' rows whether or not she names the section.
 */
export const attendanceRouter = router({
  // The section's periods for marking a day, when the caller marks a section
  // they don't teach (`period.list` needs a grant on the section).
  dayPeriods: sectionDayProcedure("read")
    .meta({ openapi: { method: "GET", path: "/attendance/day-periods", tags: ["attendance"], summary: "One section's periods, for marking a date", protect: true } })
    .output(z.array(periodSelectSchema))
    .query(({ ctx, input }) => attendanceService.listPeriods([ctx.scope], input.sectionId)),

  markers: markersRouter,
  calendar: calendarRouter,
  policy: policyRouter,
  period: periodRouter,

  // The one endpoint that records attendance. Who may is the school's choice
  // (ADR-105), judged for this section and date by the builder. The whole service flow (calendar gate, roster check, records,
  // daily status, summary recompute) runs in one transaction per call.
  mark: sectionDayProcedure("mark")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/mark",
        tags: ["attendance"],
        summary:
          "Mark attendance for a section on a date (daily or one period; calendar-gated)",
        protect: true,
      },
    })
    .input(markAttendanceSchema)
    .output(z.object({ marked: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      attendanceService.markAttendance(ctx.scope, input, ctx.userId),
    ),

  // Attendance before mskool (ADR-087, release 2): a register month read by
  // the school's own chatbot, or typed monthly totals. Same right as marking.
  importRegisterMonth: staffProcedure("attendance:create")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/import-register-month",
        tags: ["attendance"],
        summary: "Bring in one section's month from the paper register",
        protect: true,
      },
    })
    .input(importRegisterMonthSchema)
    .output(importRegisterMonthOutputSchema)
    .mutation(async ({ ctx, input }) => attendanceService.importRegisterMonth(ctx.scope, input, ctx.userId)),

  totalsSheet: staffProcedure("attendance:create")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/totals-sheet",
        tags: ["attendance"],
        summary: "A section's months before mskool, for typing monthly totals",
        protect: true,
      },
    })
    .input(totalsSheetSchema)
    .output(totalsSheetOutputSchema)
    .query(async ({ ctx, input }) => attendanceService.totalsSheet(ctx.scope, input.sectionId)),

  fillFromTotals: staffProcedure("attendance:create")
    .meta({
      openapi: {
        method: "POST",
        path: "/attendance/fill-from-totals",
        tags: ["attendance"],
        summary: "Fill a section's days before mskool from typed monthly totals",
        protect: true,
      },
    })
    .input(fillFromTotalsSchema)
    .output(importRegisterMonthOutputSchema)
    .mutation(async ({ ctx, input }) => attendanceService.fillFromTotals(ctx.scope, input, ctx.userId)),

  // One section's day from the authoritative layer (hard rule 5's only read
  // surface), for whoever may read the section or mark it that day.
  status: sectionDayProcedure("read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/status",
        tags: ["attendance"],
        summary: "One section's daily attendance statuses for one date",
        protect: true,
      },
    })
    .input(getDailyStatusSchema)
    .output(z.array(dailyAttendanceStatusSelectSchema))
    .query(async ({ ctx, input }) =>
      attendanceService.getDailyStatus([ctx.scope], input),
    ),

  // The names for marking, when the caller marks a section they don't teach:
  // names and rolls only, never the rest of the student (ADR-105).
  roster: sectionDayProcedure("read")
    .meta({
      openapi: { method: "GET", path: "/attendance/roster", tags: ["attendance"], summary: "One section's students, for marking a date", protect: true },
    })
    .output(z.array(attendanceRosterRowSchema))
    .query(async ({ ctx, input }) => attendanceMarkersService.roster({ organizationId: ctx.organizationId, schoolId: ctx.schoolId }, input.sectionId)),

  // The recent-register strip's read: a bounded range from the authoritative
  // layer. Same permission and no-widening scope as `status`; the contract
  // caps the window at 45 days so this stays a glance, not a report.
  statusHistory: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/status-history",
        tags: ["attendance"],
        summary: "One section's daily attendance statuses across a date range",
        protect: true,
      },
    })
    .input(getStatusHistorySchema)
    .output(z.array(dailyAttendanceStatusSelectSchema))
    .query(async ({ ctx, input }) =>
      attendanceService.getStatusHistory(ctx.scopes, input),
    ),

  // Summary rows for a year — the read-model report cards and fee fines
  // will consume. Scoped through the enrollment join (see the service).
  summary: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/summary",
        tags: ["attendance"],
        summary: "Attendance summaries for a year (optionally one section or student)",
        protect: true,
      },
    })
    .input(listSummariesSchema)
    .output(z.array(attendanceSummaryRowSchema))
    .query(async ({ ctx, input }) =>
      attendanceService.listSummaries(ctx.scopes, input),
    ),

  // The office desk's reads (ADR-086). Same permission and no-widening scope
  // as `status`; each names its branch like every staff list (ADR-067).
  dayList: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/day-list",
        tags: ["attendance"],
        summary: "Every student's daily mark across a date range (up to 31 days), with absence runs",
        protect: true,
      },
    })
    .input(attendanceDayListSchema)
    .output(z.array(attendanceDayListRowSchema))
    .query(async ({ ctx, input }) => attendanceService.dayList(ctx.scopes, ctx.schoolId, input)),

  trend: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/trend",
        tags: ["attendance"],
        summary: "Students marked and attended for each recent marked day",
        protect: true,
      },
    })
    .input(attendanceTrendSchema)
    .output(z.array(attendanceTrendRowSchema))
    .query(async ({ ctx, input }) => attendanceService.trend(ctx.scopes, ctx.schoolId, input)),

  monthly: staffListProcedure("attendance:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/attendance/monthly",
        tags: ["attendance"],
        summary: "Each section's attendance month by month for a session",
        protect: true,
      },
    })
    .input(attendanceMonthlySchema)
    .output(z.array(attendanceMonthlyRowSchema))
    .query(async ({ ctx, input }) => attendanceService.monthly(ctx.scopes, ctx.schoolId, input)),
});
