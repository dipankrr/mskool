import {
  parentMessageSettingsSchema,
  resetParentMessageInput,
  saveParentMessageInput,
  setParentLanguageInput,
} from "@repo/contracts";
import { notificationTextService, parentMessageService } from "@repo/services";
import { z } from "zod";

import { branchListSchema, fromBranchInput, otherBranches, requireAt } from "../other-branch";
import { router, staffListProcedure, staffProcedure } from "../trpc";

/**
 * SETTINGS → WHATSAPP MESSAGES (ADR-102). `get` is for every staff member who
 * sees students, section teachers included: their WhatsApp buttons need the
 * text. It answers wording only, nothing about a student.
 */
const settings = () => staffProcedure("school_settings:update").input(z.object({ schoolId: z.uuid() }));
const ok = z.object({ ok: z.literal(true) });

export const parentMessageRouter = router({
  get: staffListProcedure("student:read")
    .output(parentMessageSettingsSchema)
    .query(({ ctx }) => parentMessageService.get(ctx.organizationId, ctx.schoolId)),

  save: settings()
    .input(saveParentMessageInput)
    .output(ok)
    .mutation(({ ctx, input }) => parentMessageService.save(ctx.scope, ctx.userId, input)),

  reset: settings()
    .input(resetParentMessageInput)
    .output(ok)
    .mutation(({ ctx, input }) => parentMessageService.reset(ctx.scope, input)),

  setLanguage: settings()
    .input(setParentLanguageInput)
    .output(ok)
    .mutation(({ ctx, input }) => parentMessageService.setLanguage(ctx.scope, input.language)),

  copySources: settings()
    .output(branchListSchema)
    .query(async ({ ctx, input }) =>
      notificationTextService.branches(ctx.organizationId, await otherBranches(ctx, input.schoolId, "school_settings:update")),
    ),

  copyFrom: settings()
    .input(fromBranchInput)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await requireAt(ctx, input.fromSchoolId, ["school_settings:update"]);
      return parentMessageService.copyFrom(ctx.scope, ctx.userId, input.fromSchoolId);
    }),
});
