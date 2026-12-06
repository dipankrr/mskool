import {
  draftApplyInput,
  draftBoardInput,
  draftBoardSchema,
  draftReadFileInput,
  draftReadFileOutput,
  draftSaveInput,
  draftSaveOutput,
  draftSheetSchema,
  draftTargetInput,
  draftTemplateOutput,
  savedSheetInput,
  savedSheetSchema,
  savedUpdateInput,
  savedUpdateOutput,
} from "@repo/contracts";
import { can, loadScopeNode, type Permission } from "@repo/authz";
import { studentDraftService } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { router, staffProcedure } from "../trpc";

/**
 * ADD MANY STUDENTS (ADR-084) — a draft sheet per section, saved through the
 * admit flow's one save. Branch-level: the board and drafts are
 * `student:create`; saving also needs what admitting needs (placing in a
 * class, adding family); bulk edits of saved students are `student:update`.
 */
async function requireAlso(
  ctx: { authCache: Parameters<typeof can>[0]; organizationId: string },
  schoolId: string,
  permission: Permission,
  message: string,
) {
  const node = await loadScopeNode(schoolId, ctx.organizationId);
  const ok =
    node && can(ctx.authCache, permission, { organizationId: ctx.organizationId, nodeId: schoolId, node });
  if (!ok) throw new TRPCError({ code: "FORBIDDEN", message });
}

const atSchool = { schoolId: z.uuid() };

export const studentDraftRouter = router({
  board: staffProcedure("student:create")
    .input(draftBoardInput.extend(atSchool))
    .output(draftBoardSchema)
    .query(({ ctx, input }) => studentDraftService.board(ctx.scope, input.academicYearId)),

  sheet: staffProcedure("student:create")
    .input(draftTargetInput.extend(atSchool))
    .output(draftSheetSchema)
    .query(({ ctx, input }) => studentDraftService.sheet(ctx.scope, input)),

  /** Our Excel template for the class or section (mockup D3). */
  template: staffProcedure("student:create")
    .input(draftTargetInput.extend(atSchool))
    .output(draftTemplateOutput)
    .query(({ ctx, input }) => studentDraftService.template(ctx.scope, input)),

  /** Reads a filled .xlsx or .csv; a mutation because the file rides in the body. */
  readFile: staffProcedure("student:create")
    .input(draftReadFileInput.extend(atSchool))
    .output(draftReadFileOutput)
    .mutation(({ ctx, input }) => studentDraftService.readFile(ctx.scope, input)),

  edit: staffProcedure("student:create")
    .input(draftApplyInput.extend(atSchool))
    .output(draftSheetSchema)
    .mutation(({ ctx, input }) => studentDraftService.apply(ctx.scope, ctx.userId, input)),

  save: staffProcedure("student:create")
    .input(draftSaveInput.extend(atSchool))
    .output(draftSaveOutput)
    .mutation(async ({ ctx, input }) => {
      await requireAlso(ctx, input.schoolId, "enrollment:create", "You can't place students in a class.");
      await requireAlso(ctx, input.schoolId, "student:update", "You can't add family details.");
      return studentDraftService.save(ctx.scope, ctx.userId, input);
    }),

  savedSheet: staffProcedure("student:update")
    .input(savedSheetInput.extend(atSchool))
    .output(savedSheetSchema)
    .query(({ ctx, input }) =>
      studentDraftService.savedSheet(ctx.scope, input.academicYearId, input.sectionId),
    ),

  updateSaved: staffProcedure("student:update")
    .input(savedUpdateInput.extend(atSchool))
    .output(savedUpdateOutput)
    .mutation(async ({ ctx, input }) => {
      if ((input.added ?? []).length > 0) {
        await requireAlso(ctx, input.schoolId, "student:create", "You can't admit students.");
        await requireAlso(ctx, input.schoolId, "enrollment:create", "You can't place students in a class.");
      }
      if ((input.changes ?? []).some((c) => "rollNumber" in c.values)) {
        await requireAlso(ctx, input.schoolId, "enrollment:update", "You can't change roll numbers.");
      }
      return studentDraftService.updateSaved(ctx.scope, ctx.userId, input);
    }),
});
