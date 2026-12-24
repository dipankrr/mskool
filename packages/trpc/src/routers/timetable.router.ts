import {
  publishTimetableResultSchema,
  publishTimetableSchema,
  saveTimetableResultSchema,
  saveTimetableSchema,
  timetableBundleSchema,
  timetablePublishCheckSchema,
  timetableUsageSchema,
} from "@repo/contracts";
import { timetableService } from "@repo/services";
import { z } from "zod";
import { router, staffListProcedure, staffProcedure } from "../trpc";

/**
 * THE TIMETABLE (ADR-104): one draft per branch session, dated published
 * versions, and Teaching kept in step at publish.
 *
 * The timetable belongs to the whole branch, so every write addresses the
 * school and the service refuses a narrower scope. Reads are permissive like
 * `assignment.overview`: a section's teacher sees the branch's live timetable.
 */
export const timetableRouter = router({
  /**
   * The draft for people who may edit; for everyone else only what is running
   * today. An editor can also ask for what is running (Home), or for what was
   * last published, which is what the draft's changes are counted against.
   */
  get: staffListProcedure("timetable:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/timetable",
        tags: ["timetable"],
        summary: "The branch's timetable: the draft for editors, the running one for everyone else",
        protect: true,
      },
    })
    .input(z.object({ academicYearId: z.uuid(), version: z.enum(["draft", "running", "published"]).default("draft") }))
    .output(timetableBundleSchema)
    .query(({ ctx, input }) => {
      // Editing is a branch power: a grant on one class must not open the draft.
      const mayEdit = ctx.scopesFor("timetable:update").some((s) => !s.classId && !s.sectionId);
      return timetableService.get(
        { organizationId: ctx.organizationId, schoolId: ctx.schoolId },
        input.academicYearId,
        { userId: ctx.userId, mayEdit },
        input.version,
      );
    }),

  save: staffProcedure("timetable:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/timetable/save",
        tags: ["timetable"],
        summary: "Save changes to the draft timetable",
        protect: true,
      },
    })
    .input(saveTimetableSchema)
    .output(saveTimetableResultSchema)
    .mutation(({ ctx, input }) => timetableService.save(ctx.scope, input)),

  /** What publishing on this date would run into and do. */
  publishCheck: staffProcedure("timetable:update")
    .meta({
      openapi: {
        method: "GET",
        path: "/timetable/publish-check",
        tags: ["timetable"],
        summary: "Check the draft before publishing it from a date",
        protect: true,
      },
    })
    .input(z.object({ academicYearId: z.uuid(), effectiveFrom: z.iso.date() }))
    .output(timetablePublishCheckSchema)
    .query(({ ctx, input }) =>
      timetableService.publishCheck(ctx.scope, input.academicYearId, input.effectiveFrom),
    ),

  publish: staffProcedure("timetable:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/timetable/publish",
        tags: ["timetable"],
        summary: "Publish the draft from a date and bring Teaching in step",
        protect: true,
      },
    })
    .input(publishTimetableSchema)
    .output(publishTimetableResultSchema)
    .mutation(({ ctx, input }) => timetableService.publish(ctx.scope, input, ctx.userId)),

  /** Puts the draft back to what was last published. */
  discardDraft: staffProcedure("timetable:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/timetable/discard-draft",
        tags: ["timetable"],
        summary: "Put the draft back to the published timetable",
        protect: true,
      },
    })
    .input(z.object({ academicYearId: z.uuid(), revision: z.number().int() }))
    .output(saveTimetableResultSchema)
    .mutation(({ ctx, input }) =>
      timetableService.discardDraft(ctx.scope, input.academicYearId, input.revision),
    ),

  // Addressed by branch, not by owner lookup: the service finds the version
  // inside the branch the gate just checked, so another branch's id is NOT_FOUND.
  cancelUpcoming: staffProcedure("timetable:update")
    .meta({
      openapi: {
        method: "POST",
        path: "/timetable/cancel-upcoming",
        tags: ["timetable"],
        summary: "Cancel a published timetable that has not started",
        protect: true,
      },
    })
    .input(z.object({ versionId: z.uuid() }))
    .output(z.object({ ok: z.literal(true) }))
    .mutation(async ({ ctx, input }) => {
      await timetableService.cancelUpcoming(ctx.scope, input.versionId);
      return { ok: true as const };
    }),

  /** How many running periods an assignment has, asked before ending it. */
  usage: staffListProcedure("teacher_assignment:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/timetable/usage",
        tags: ["timetable"],
        summary: "Periods a week a teaching assignment has in the running timetable",
        protect: true,
      },
    })
    .input(z.object({ assignmentId: z.uuid() }))
    .output(timetableUsageSchema)
    .query(({ ctx, input }) =>
      timetableService.usage(
        { organizationId: ctx.organizationId, schoolId: ctx.schoolId },
        input.assignmentId,
      ),
    ),
});
