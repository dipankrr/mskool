import {
  saveSetupAnswersInput,
  setupSkipInput,
  setupStatusOutputSchema,
} from "@repo/contracts";
import { can, loadScopeNode, type Permission } from "@repo/authz";
import {
  applyFeesOutputSchema,
  applyTemplateOutputSchema,
  copyDraftOutputSchema,
  copySourceSchema,
  templateDraftSchema,
} from "@repo/contracts/setup-template";
import { organizationService, setupCopyService, setupFeesService, setupService, setupTemplateService } from "@repo/services";
import { TRPCError } from "@trpc/server";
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

/**
 * Copying reads a SECOND branch, which the builder (it checks the addressed
 * one) knows nothing about: check the caller's right there too.
 */
type Caller = { authCache: Parameters<typeof can>[0]; organizationId: string };

async function mayAt(ctx: Caller, schoolId: string, permission: Permission): Promise<boolean> {
  const { organizationId } = ctx;
  const node = await loadScopeNode(schoolId, organizationId);
  return Boolean(node && node.type === "school" && can(ctx.authCache, permission, { organizationId, nodeId: schoolId, node }));
}

async function requireAt(ctx: Caller, schoolId: string, permissions: Permission[]) {
  for (const p of permissions) {
    if (!(await mayAt(ctx, schoolId, p))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You can't copy from that branch." });
    }
  }
}

const fromBranch = z.object({ ...atSchool, fromSchoolId: z.uuid() });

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

  /** Other branches this person sets up too, with what each has to copy. */
  copySources: staffProcedure("school_settings:update")
    .input(z.object(atSchool))
    .output(z.array(copySourceSchema))
    .query(async ({ ctx, input }) => {
      const ids = (await organizationService.schoolIds(ctx.organizationId)).filter((id) => id !== input.schoolId);
      const allowed = await Promise.all(ids.map((id) => mayAt(ctx, id, "academic_year:create")));
      return setupCopyService.listSources(ctx.organizationId, ids.filter((_, i) => allowed[i]));
    }),

  /** The draft's fee types and plans, with the amounts typed or copied. Billing is not started. */
  applyFees: staffProcedure("fee_structure:create")
    .input(z.object({ ...atSchool, draft: templateDraftSchema }))
    .output(applyFeesOutputSchema)
    .mutation(({ ctx, input }) => setupFeesService.applyFees(ctx.scope, ctx.userId, input.draft)),

  /** Another branch's whole setup as a draft to check; its fees too, if the caller may see them there. */
  copyDraft: staffProcedure("school_settings:update")
    .input(fromBranch)
    .output(copyDraftOutputSchema)
    .query(async ({ ctx, input }) => {
      await requireAt(ctx, input.fromSchoolId, ["academic_year:create"]);
      const withFees = await mayAt(ctx, input.fromSchoolId, "fee_structure:read");
      return { draft: await setupCopyService.draftFrom(ctx.scope, input.fromSchoolId, withFees) };
    }),

  startOver: staffProcedure("school_settings:update")
    .input(z.object(atSchool))
    .output(ok)
    .mutation(({ ctx }) => setupService.startOver(ctx.scope)),
});
