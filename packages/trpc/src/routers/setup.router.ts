import {
  saveSetupAnswersInput,
  setupSkipInput,
  setupStatusOutputSchema,
} from "@repo/contracts";
import { applyTemplateOutputSchema, templateDraftSchema } from "@repo/contracts/setup-template";
import { setupService, setupTemplateService } from "@repo/services";
import { z } from "zod";
import { router, staffProcedure } from "../trpc";

/**
 * SCHOOL SETUP (ADR-087): the setup hub. Thin: validate, call the service.
 *
 * Reading is gated on `academic_year:create`, the same as the old setup card:
 * whoever can create a session is setting the school up. Writes need
 * `school_settings:update`.
 */
const atSchool = { schoolId: z.uuid() };
const ok = z.object({ ok: z.literal(true) });

export const setupRouter = router({
  status: staffProcedure("academic_year:create")
    .input(z.object(atSchool))
    .output(setupStatusOutputSchema)
    .query(({ ctx }) => setupService.getStatus(ctx.scope)),

  saveAnswers: staffProcedure("school_settings:update")
    .input(saveSetupAnswersInput.extend(atSchool))
    .output(ok)
    .mutation(({ ctx, input }) => setupService.saveAnswers(ctx.scope, ctx.userId, input)),

  setHidden: staffProcedure("school_settings:update")
    .input(z.object({ ...atSchool, hidden: z.boolean() }))
    .output(ok)
    .mutation(({ ctx, input }) => setupService.setHidden(ctx.scope, input.hidden)),

  skip: staffProcedure("school_settings:update")
    .input(setupSkipInput.extend(atSchool))
    .output(ok)
    .mutation(({ ctx, input }) => setupService.skip(ctx.scope, ctx.userId, input)),

  unskip: staffProcedure("school_settings:update")
    .input(z.object({ ...atSchool, step: z.string().min(1).max(60) }))
    .output(ok)
    .mutation(({ ctx, input }) => setupService.unskip(ctx.scope, input)),

  /** Create all of it: the checked template draft, merged into what exists. */
  applyTemplate: staffProcedure("school_settings:update")
    .input(z.object({ ...atSchool, draft: templateDraftSchema }))
    .output(applyTemplateOutputSchema)
    .mutation(({ ctx, input }) => setupTemplateService.applyTemplate(ctx.scope, ctx.userId, input.draft)),

  startOver: staffProcedure("school_settings:update")
    .input(z.object(atSchool))
    .output(ok)
    .mutation(({ ctx }) => setupService.startOver(ctx.scope)),
});
