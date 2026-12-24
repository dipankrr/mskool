import {
  homeAttendanceTodayInputSchema,
  homeAttendanceTodaySchema,
  homeFeesSchema,
  homeMyPapersInputSchema,
  homeMyPapersSchema,
  homeOrgInputSchema,
  homeOrgSchema,
  homeSchoolSchema,
  homeTimetableSchema,
} from "@repo/contracts";
import { feesDashboardService, homeDeskService, homeService } from "@repo/services";
import { z } from "zod";
import { orgListProcedure, protectedProcedure, router, staffListProcedure } from "../trpc";

/**
 * STAFF HOME (ADR-072). Home is assembled from the caller's assignments,
 * permissions and scope, and reuses every read another screen already has.
 * These are the three it was missing.
 */
export const homeRouter = router({
  /**
   * Every section the caller may see in the branch, with today's counts and
   * who marked it. Permissive list: a teacher sees her own sections, a
   * principal the whole branch (`wholeSchool` says which), with the same
   * no-widening scopes as `attendance.status`.
   */
  attendanceToday: staffListProcedure("attendance:read")
    .meta({ openapi: { method: "GET", path: "/home/attendance-today", tags: ["home"], summary: "Today's attendance for every section the caller may see", protect: true } })
    .input(homeAttendanceTodayInputSchema)
    .output(homeAttendanceTodaySchema)
    .query(({ ctx, input }) => homeService.attendanceToday(ctx.scopes, ctx.schoolId, input, ctx)),

  /**
   * The caller's own subject pairs against open exams: entered of students
   * per paper, and the papers still to be sat. No permission, like
   * `assignment.mine`: the caller's own work, found from the session's login.
   */
  myPapers: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/home/my-papers", tags: ["home"], summary: "The caller's own exam papers and how far marks have got", protect: true } })
    .input(homeMyPapersInputSchema)
    .output(homeMyPapersSchema)
    .query(({ ctx, input }) => homeService.myPapers(ctx.session.user.id, input)),

  /**
   * The All branches view: per branch, only what the caller may read there.
   * Org-wide on purpose (ADR-067 point 2), so it uses orgListProcedure.
   */
  org: orgListProcedure("school:read")
    .meta({ openapi: { method: "GET", path: "/home/org", tags: ["home"], summary: "Each branch's figures for the All branches view", protect: true } })
    .input(homeOrgInputSchema)
    .output(homeOrgSchema)
    .query(({ ctx, input }) => homeService.org(ctx.authCache, ctx.organizationId, ctx.scopes, input.date)),

  // ── The web desk's Home (ADR-106) ────────────────────────────────────────

  /** The published timetable on a date. `timetable.get` gives an editor the draft; Home never shows it. */
  timetable: staffListProcedure("timetable:read")
    .meta({ openapi: { method: "GET", path: "/home/timetable", tags: ["home"], summary: "The published timetable of every section on one date", protect: true } })
    .input(homeAttendanceTodayInputSchema)
    .output(homeTimetableSchema)
    .query(({ ctx, input }) =>
      homeDeskService.timetable({ organizationId: ctx.organizationId, schoolId: ctx.schoolId }, input, {
        userId: ctx.userId,
        seesAway: ctx.scopesFor("staff_attendance:read").some((s) => !s.classId && !s.sectionId),
      }),
    ),

  school: staffListProcedure("student:read")
    .meta({ openapi: { method: "GET", path: "/home/school", tags: ["home"], summary: "Students and staff of the branch in figures", protect: true } })
    .input(z.object({ academicYearId: z.uuid() }))
    .output(homeSchoolSchema)
    .query(({ ctx, input }) => homeDeskService.school(ctx.scopes, ctx.scopesFor("staff:read"), ctx.schoolId, input.academicYearId)),

  fees: staffListProcedure("fee_report:read")
    .meta({ openapi: { method: "GET", path: "/home/fees", tags: ["home"], summary: "Collections by day against last month, due dates, and this month by section", protect: true } })
    .input(z.object({ academicYearId: z.uuid() }))
    .output(homeFeesSchema.nullable())
    .query(({ ctx, input }) => feesDashboardService.home(ctx.scopes, input, ctx.canWithin("academic_year:read_history"))),
});
