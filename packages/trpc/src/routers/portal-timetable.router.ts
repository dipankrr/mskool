import { portalTimetableInputSchema, portalTimetableSchema } from "@repo/contracts";
import { portalTimetableService } from "@repo/services";

import { router, studentProcedure } from "../trpc";

/**
 * A CHILD'S CLASSES (ADR-115) — `portalTimetable.*`. Ownership only, never
 * can(): the service refuses a child outside `ctx.studentIds` with NOT_FOUND
 * and reads the school, session and section from the child.
 */
export const portalTimetableRouter = router({
  days: studentProcedure
    .meta({ openapi: { method: "GET", path: "/portal/timetable/days", tags: ["portal"], summary: "A child's classes today and in the days that follow", protect: true } })
    .input(portalTimetableInputSchema)
    .output(portalTimetableSchema)
    .query(({ ctx, input }) => portalTimetableService.days(ctx.studentIds, input)),
});
